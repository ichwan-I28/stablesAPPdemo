import { randomInt } from "node:crypto";
import { TxType } from "@prisma/client";
import { getCurrentRate } from "./config";
import { prisma } from "./db";
import { AppError } from "./errors";
import { hashRequest, runIdempotent, type IdempotentResult } from "./idempotency";
import { getPoolLiquidity, lockPool } from "./liquidity";
import { formatUsdc, quoteDeposit } from "./money";

export const MIN_DEPOSIT_IDR = 10_000n;
// A sanity cap per transfer. The real limit is the pool's free liquidity.
export const MAX_DEPOSIT_IDR = 5_000_000_000n;

/** A fake virtual account number. Real ones come from the PSP. */
function fakeVirtualAccount(): string {
  let digits = "8808";
  for (let i = 0; i < 12; i++) digits += randomInt(0, 10).toString();
  return digits;
}

/**
 * Step 1 of an inflow: record what we expect to receive, at a locked rate, and
 * reserve the USDC it will need from the liquidity pool. No ledger entries yet:
 * nothing has moved until the PSP says the money arrived.
 */
export async function createDeposit(input: {
  userId: string;
  amountIdr: bigint;
  idempotencyKey: string;
}): Promise<IdempotentResult> {
  const { userId, amountIdr, idempotencyKey } = input;
  if (amountIdr < MIN_DEPOSIT_IDR || amountIdr > MAX_DEPOSIT_IDR) {
    throw new AppError(422, "AMOUNT_OUT_OF_RANGE", "Deposit must be between Rp10.000 and Rp5.000.000.000.");
  }

  const requestHash = hashRequest({ amountIdr: amountIdr.toString() });

  return runIdempotent(prisma, idempotencyKey, requestHash, () =>
    prisma.$transaction(async (tx) => {
      const rate = getCurrentRate(); // read once, stored on the row, never re-read
      const quote = quoteDeposit(amountIdr, rate);

      // Lock, then check: see lockPool() for why the order matters.
      await lockPool(tx);
      const pool = await getPoolLiquidity(tx);
      if (quote.grossUsdc > pool.available) {
        throw new AppError(
          422,
          "INSUFFICIENT_LIQUIDITY",
          `The liquidity pool has ${formatUsdc(pool.available)} USDC available; this deposit needs ${formatUsdc(quote.grossUsdc)} USDC.`,
        );
      }

      // Creating the PENDING row is what reserves the liquidity (see getPoolLiquidity).
      return tx.transaction.create({
        data: {
          type: TxType.DEPOSIT,
          userId,
          idempotencyKey,
          requestHash,
          amountIdr,
          amountUsdc: quote.grossUsdc,
          feeUsdc: quote.feeUsdc,
          rateIdrPerUsdc: rate,
          virtualAccount: fakeVirtualAccount(),
        },
      });
    }),
  );
}
