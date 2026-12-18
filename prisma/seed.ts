import { Currency, PrismaClient } from "@prisma/client";
import { DEMO_USER_ID, SYSTEM_ACCOUNTS, userUsdcAccountCode } from "../src/lib/accounts";

const prisma = new PrismaClient();

const systemAccounts: { code: string; currency: Currency }[] = [
  { code: SYSTEM_ACCOUNTS.worldIdr, currency: Currency.IDR },
  { code: SYSTEM_ACCOUNTS.treasuryIdr, currency: Currency.IDR },
  { code: SYSTEM_ACCOUNTS.treasuryUsdc, currency: Currency.USDC },
  { code: SYSTEM_ACCOUNTS.feesUsdc, currency: Currency.USDC },
  { code: SYSTEM_ACCOUNTS.pendingPayoutUsdc, currency: Currency.USDC },
];

// Upserts make the seed safe to run any number of times.
// Note: it creates accounts only. Balances start at zero because a balance is
// just the sum of ledger entries, and a fresh ledger has none.
async function main() {
  for (const account of systemAccounts) {
    await prisma.account.upsert({
      where: { code: account.code },
      update: {},
      create: account,
    });
  }

  await prisma.user.upsert({
    where: { id: DEMO_USER_ID },
    update: {},
    create: { id: DEMO_USER_ID, name: "Demo User" },
  });

  await prisma.account.upsert({
    where: { code: userUsdcAccountCode(DEMO_USER_ID) },
    update: {},
    create: {
      code: userUsdcAccountCode(DEMO_USER_ID),
      currency: Currency.USDC,
      userId: DEMO_USER_ID,
    },
  });

  console.log(`Seeded ${systemAccounts.length} system accounts and the demo user's wallet.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
