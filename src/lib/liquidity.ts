// The on-chain liquidity pool. Deposits don't mint USDC: they hand it out of a
// fixed inventory (pool:USDC), so the platform can only accept as much inflow
// as the pool can cover.
import { SYSTEM_ACCOUNTS as SYS } from "./accounts";
import type { Db } from "./ledger";

export const POOL_SIZE_USDC = 250_000_000_000n; // 250,000 USDC, funded once by the seed

export type PoolLiquidity = {
  balance: bigint; // USDC sitting in the pool right now
  reserved: bigint; // promised to deposits that are PENDING (money not arrived yet)
  available: bigint; // what a new deposit may still claim
  capacity: bigint; // total ever funded into the pool
};

/**
 * Pending deposits RESERVE their gross USDC. Without that, two Rp1.8bn
 * deposits could both be accepted against the same 100,000 USDC, and the second
 * one would have nothing to pay out when the bank transfer lands.
 */
export async function getPoolLiquidity(db: Db): Promise<PoolLiquidity> {
  const [row] = await db.$queryRaw<PoolLiquidity[]>`
    WITH pool AS (
      SELECT COALESCE(SUM(e.amount), 0) AS v
      FROM "LedgerEntry" e
      JOIN "Account" a ON a.id = e."accountId"
      WHERE a.code = ${SYS.poolUsdc}
    ),
    reserved AS (                                   -- uses the (status, createdAt) index
      SELECT COALESCE(SUM("amountUsdc"), 0) AS v
      FROM "Transaction"
      WHERE type = 'DEPOSIT' AND status = 'PENDING'
    ),
    funded AS (
      SELECT COALESCE(SUM("amountUsdc"), 0) AS v
      FROM "Transaction"
      WHERE type = 'POOL_FUNDING' AND status = 'COMPLETED'
    )
    SELECT pool.v::bigint                            AS balance,
           reserved.v::bigint                        AS reserved,
           GREATEST(pool.v - reserved.v, 0)::bigint  AS available,
           funded.v::bigint                          AS capacity
    FROM pool, reserved, funded
  `;
  return row;
}

/**
 * Serialises everything that changes pool liquidity. Two deposits that each fit
 * alone but not together would otherwise both read the same "available" and both
 * pass. With the pool account row locked, the second waits for the first to
 * commit and then sees its reservation.
 */
export async function lockPool(db: Db): Promise<void> {
  await db.$queryRaw`SELECT id FROM "Account" WHERE code = ${SYS.poolUsdc} FOR UPDATE`;
}
