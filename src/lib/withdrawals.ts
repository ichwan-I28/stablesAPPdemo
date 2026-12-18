import { TxType } from "@prisma/client";
import { userUsdcAccountCode } from "./accounts";
import { getCurrentRate } from "./config";
import { prisma } from "./db";
import { AppError } from "./errors";
import { hashRequest, runIdempotent, type IdempotentResult } from "./idempotency";
import { getBalance, postEntries } from "./ledger";
import { formatUsdc, quoteWithdrawal } from "./money";
import { withdrawalHoldEntries } from "./postings";

export const MIN_WITHDRAWAL_USDC = 1_000_000n; // 1 USDC

/**
 * Step 1 of an outflow: check the balance and put the funds on hold, atomically.
 *
 * Concurrency: two withdrawals could both read "balance = 100" and both pass the
 * check. To prevent that, we lock the user's account row with SELECT ... FOR
 * UPDATE first. A second withdrawal for the same user blocks on that lock until
 * the first commits, and then sees the balance *after* the first hold.
 */
export async function createWithdrawal(input: {
  userId: string;
  amountUsdc: bigint;
  bankAccount: string;
  idempotencyKey: string;
}): Promise<IdempotentResult> {
  const { userId, amountUsdc, bankAccount, idempotencyKey } = input;
  if (amountUsdc < MIN_WITHDRAWAL_USDC) {
    throw new AppError(422, "AMOUNT_OUT_OF_RANGE", "Minimum withdrawal is 1 USDC.");
  }

  const requestHash = hashRequest({ amountUsdc: amountUsdc.toString(), bankAccount });
  const walletCode = userUsdcAccountCode(userId);

  return runIdempotent(prisma, idempotencyKey, requestHash, () =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Account" WHERE code = ${walletCode} FOR UPDATE`;

      const balance = await getBalance(tx, walletCode);
      if (balance < amountUsdc) {
        throw new AppError(
          422,
          "INSUFFICIENT_FUNDS",
          `Balance is ${formatUsdc(balance)} USDC, tried to withdraw ${formatUsdc(amountUsdc)} USDC.`,
        );
      }

      const rate = getCurrentRate();
      const quote = quoteWithdrawal(amountUsdc, rate);
      const created = await tx.transaction.create({
        data: {
          type: TxType.WITHDRAWAL,
          userId,
          idempotencyKey,
          requestHash,
          amountIdr: quote.payoutIdr,
          amountUsdc,
          feeUsdc: quote.feeUsdc,
          rateIdrPerUsdc: rate,
          bankAccount,
        },
      });
      await postEntries(tx, created.id, withdrawalHoldEntries(created));
      return created;
    }),
  );
}
