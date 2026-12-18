import type { Currency, Prisma } from "@prisma/client";

// Works with the global client or inside prisma.$transaction(async (tx) => ...).
export type Db = Prisma.TransactionClient;

export type EntryInput = { accountCode: string; amount: bigint };

export class UnbalancedPostingError extends Error {}

/**
 * The only way money moves. Writes a set of signed entries for one transaction,
 * after checking they sum to zero per currency (double-entry).
 *
 * Call it inside the same prisma.$transaction as the status change it belongs to,
 * so the state change and the ledger can never disagree.
 */
export async function postEntries(db: Db, transactionId: string, entries: EntryInput[]): Promise<void> {
  if (entries.length === 0) throw new UnbalancedPostingError("A posting needs at least one entry.");

  const codes = [...new Set(entries.map((e) => e.accountCode))];
  const accounts = await db.account.findMany({ where: { code: { in: codes } } });
  const byCode = new Map(accounts.map((a) => [a.code, a]));

  const totals = new Map<Currency, bigint>();
  for (const entry of entries) {
    const account = byCode.get(entry.accountCode);
    if (!account) throw new UnbalancedPostingError(`Unknown account "${entry.accountCode}".`);
    if (entry.amount === 0n) throw new UnbalancedPostingError(`Zero entry on "${entry.accountCode}".`);
    totals.set(account.currency, (totals.get(account.currency) ?? 0n) + entry.amount);
  }

  // Check every currency BEFORE writing anything.
  for (const [currency, total] of totals) {
    if (total !== 0n) {
      throw new UnbalancedPostingError(`Entries do not balance in ${currency}: off by ${total}.`);
    }
  }

  await db.ledgerEntry.createMany({
    data: entries.map((e) => ({
      transactionId,
      accountId: byCode.get(e.accountCode)!.id,
      amount: e.amount,
    })),
  });
}

/** An account's balance is the sum of its entries. Nothing is cached. */
export async function getBalance(db: Db, accountCode: string): Promise<bigint> {
  const result = await db.ledgerEntry.aggregate({
    where: { account: { code: accountCode } },
    _sum: { amount: true },
  });
  return result._sum.amount ?? 0n;
}
