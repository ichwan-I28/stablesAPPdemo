import { prisma } from "@/lib/db";
import { seedAccounts } from "@/lib/seed-accounts";

/**
 * Wipes every table and re-seeds the accounts. TRUNCATE (not DELETE) because
 * the ledger's append-only trigger blocks DELETE on LedgerEntry, on purpose.
 */
export async function resetDatabase(): Promise<void> {
  if (!process.env.DATABASE_URL?.includes("_test")) {
    throw new Error("Refusing to reset a database whose name doesn't contain _test.");
  }
  await prisma.$executeRawUnsafe(
    'TRUNCATE "LedgerEntry", "Transaction", "WebhookEvent", "Account", "User" CASCADE',
  );
  await seedAccounts(prisma);
}
