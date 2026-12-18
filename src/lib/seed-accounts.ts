import { Currency, TxStatus, TxType, type PrismaClient } from "@prisma/client";
import { DEMO_USER_ID, PLATFORM_OWNER_ID, SYSTEM_ACCOUNTS, userUsdcAccountCode } from "./accounts";
import { getCurrentRate } from "./config";
import { postEntries } from "./ledger";
import { POOL_SIZE_USDC } from "./liquidity";
import { poolFundingEntries } from "./postings";

const systemAccounts: { code: string; currency: Currency }[] = [
  { code: SYSTEM_ACCOUNTS.worldIdr, currency: Currency.IDR },
  { code: SYSTEM_ACCOUNTS.treasuryIdr, currency: Currency.IDR },
  { code: SYSTEM_ACCOUNTS.treasuryUsdc, currency: Currency.USDC },
  { code: SYSTEM_ACCOUNTS.poolUsdc, currency: Currency.USDC },
  { code: SYSTEM_ACCOUNTS.feesUsdc, currency: Currency.USDC },
  { code: SYSTEM_ACCOUNTS.pendingPayoutUsdc, currency: Currency.USDC },
];

const POOL_FUNDING_KEY = "seed:pool-funding";

/**
 * Creates the system accounts, the demo user and their wallet, and funds the
 * liquidity pool once. Safe to run any number of times: accounts are upserted
 * and the funding is keyed by a fixed idempotency key.
 * Shared by prisma/seed.ts and the integration tests.
 */
export async function seedAccounts(prisma: PrismaClient): Promise<void> {
  for (const account of systemAccounts) {
    await prisma.account.upsert({ where: { code: account.code }, update: {}, create: account });
  }
  await prisma.user.upsert({
    where: { id: DEMO_USER_ID },
    update: {},
    create: { id: DEMO_USER_ID, name: "Demo User" },
  });
  await prisma.account.upsert({
    where: { code: userUsdcAccountCode(DEMO_USER_ID) },
    update: {},
    create: { code: userUsdcAccountCode(DEMO_USER_ID), currency: Currency.USDC, userId: DEMO_USER_ID },
  });

  const alreadyFunded = await prisma.transaction.findUnique({ where: { idempotencyKey: POOL_FUNDING_KEY } });
  if (alreadyFunded) return;
  await prisma.$transaction(async (tx) => {
    const funding = await tx.transaction.create({
      data: {
        type: TxType.POOL_FUNDING,
        status: TxStatus.COMPLETED,
        userId: PLATFORM_OWNER_ID,
        idempotencyKey: POOL_FUNDING_KEY,
        requestHash: "seed",
        amountIdr: 0n,
        amountUsdc: POOL_SIZE_USDC,
        feeUsdc: 0n,
        rateIdrPerUsdc: getCurrentRate(),
      },
    });
    await postEntries(tx, funding.id, poolFundingEntries(POOL_SIZE_USDC));
  });
}
