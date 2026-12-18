// Treasury and integrity checks, written in raw SQL on purpose: these are the
// questions an auditor or an on-call engineer would ask the database directly.
import { SYSTEM_ACCOUNTS as SYS } from "./accounts";
import { getCurrentRate } from "./config";
import { prisma } from "./db";
import type { Db } from "./ledger";
import { getPoolLiquidity } from "./liquidity";
import { backingRatioPercent } from "./money";

type UnbalancedRow = { transactionId: string; currency: string; total: bigint };
type BalanceRow = { code: string; balance: bigint };
type StuckRow = { id: string; amountUsdc: bigint; bankAccount: string | null; createdAt: Date };
type FlowRow = { inflowIdr: bigint; outflowIdr: bigint };

/**
 * Double-entry invariant: within one transaction, each currency's entries sum to 0.
 * Group entries by (transaction, currency) and keep any group that doesn't.
 * postEntries() makes this impossible through the app; this query proves it.
 */
async function findUnbalancedTransactions(db: Db): Promise<UnbalancedRow[]> {
  return db.$queryRaw<UnbalancedRow[]>`
    SELECT e."transactionId",
           a.currency::text          AS currency,
           SUM(e.amount)::bigint     AS total      -- SUM(bigint) is numeric; cast back
    FROM "LedgerEntry" e
    JOIN "Account" a ON a.id = e."accountId"
    GROUP BY e."transactionId", a.currency
    HAVING SUM(e.amount) <> 0
  `;
}

/** Balances of the system accounts. LEFT JOIN so an account with no entries shows 0. */
async function systemBalances(db: Db): Promise<Map<string, bigint>> {
  const codes = Object.values(SYS);
  const rows = await db.$queryRaw<BalanceRow[]>`
    SELECT a.code,
           COALESCE(SUM(e.amount), 0)::bigint AS balance
    FROM "Account" a
    LEFT JOIN "LedgerEntry" e ON e."accountId" = a.id
    WHERE a.code = ANY(${codes})
    GROUP BY a.code
  `;
  return new Map(rows.map((r) => [r.code, r.balance]));
}

/** Withdrawals still waiting on the PSP after 10 minutes: someone should look at these. */
async function findStuckPayouts(db: Db): Promise<StuckRow[]> {
  return db.$queryRaw<StuckRow[]>`
    SELECT id, "amountUsdc", "bankAccount", "createdAt"
    FROM "Transaction"
    WHERE type = 'WITHDRAWAL'
      AND status = 'PENDING'
      AND "createdAt" < now() - interval '10 minutes'   -- uses the (status, createdAt) index
    ORDER BY "createdAt"
  `;
}

/**
 * Lifetime IDR that crossed the border of the platform, read from world:IDR.
 * Money arriving makes world:IDR go negative; money paid out makes it go positive.
 */
async function lifetimeFlows(db: Db): Promise<FlowRow> {
  const [row] = await db.$queryRaw<FlowRow[]>`
    SELECT COALESCE(-SUM(e.amount) FILTER (WHERE e.amount < 0), 0)::bigint AS "inflowIdr",
           COALESCE( SUM(e.amount) FILTER (WHERE e.amount > 0), 0)::bigint AS "outflowIdr"
    FROM "LedgerEntry" e
    JOIN "Account" a ON a.id = e."accountId"
    WHERE a.code = ${SYS.worldIdr}
  `;
  return row;
}

export async function reconcile() {
  // REPEATABLE READ: every query below sees the same snapshot of the ledger,
  // so reserves and circulation can't be read "between" two postings.
  return prisma.$transaction(
    async (db) => {
      const [unbalanced, balances, stuckPayouts, flows, pool] = await Promise.all([
        findUnbalancedTransactions(db),
        systemBalances(db),
        findStuckPayouts(db),
        lifetimeFlows(db),
        getPoolLiquidity(db),
      ]);
      const rate = getCurrentRate();
      const balanceOf = (code: string) => balances.get(code) ?? 0n;
      // Issued USDC that has left the pool: held by users, fees, or on hold.
      // USDC still in the pool is the platform's own inventory, not a liability.
      const usdcInCirculation = -(balanceOf(SYS.treasuryUsdc) + balanceOf(SYS.poolUsdc));
      const idrReserves = balanceOf(SYS.treasuryIdr);

      return {
        unbalancedTransactions: unbalanced,
        usdcInCirculation,
        idrReserves,
        backingRatio: backingRatioPercent(idrReserves, usdcInCirculation, rate),
        feeRevenueUsdc: balanceOf(SYS.feesUsdc),
        pendingPayoutUsdc: balanceOf(SYS.pendingPayoutUsdc),
        stuckPayouts,
        pool,
        lifetimeInflowIdr: flows.inflowIdr,
        lifetimeOutflowIdr: flows.outflowIdr,
        rateIdrPerUsdc: rate,
        checkedAt: new Date(),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
