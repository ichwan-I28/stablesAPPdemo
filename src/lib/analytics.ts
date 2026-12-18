// Time series for the analytics dashboard, read straight from the ledger.
//
// The SQL is kept as one constant string (with $1/$2 placeholders) instead of a
// tagged template so the API can also return the exact query text, and the UI
// can show "the query behind this chart". Parameters are still bound by
// Postgres, never concatenated, so $queryRawUnsafe is safe here.
import { prisma } from "./db";

export const RANGES = {
  "24h": { span: "24 hours", stride: "1 hour" },
  "7d": { span: "7 days", stride: "6 hours" },
  "30d": { span: "30 days", stride: "1 day" },
  "90d": { span: "90 days", stride: "3 days" },
} as const;

export type RangeKey = keyof typeof RANGES;

export const FLOW_SERIES_SQL = `
-- Buckets of equal width covering the window. date_bin (Postgres 14+) snaps a
-- timestamp to a fixed-size bucket, so 6-hour or 3-day buckets need no tricks.
WITH buckets AS (
  SELECT generate_series(
           date_bin($1::interval, (now() AT TIME ZONE 'UTC') - $2::interval, TIMESTAMP '2000-01-01'),
           date_bin($1::interval, (now() AT TIME ZONE 'UTC'),                TIMESTAMP '2000-01-01'),
           $1::interval
         ) AS bucket
),

-- Every ledger entry on the accounts we chart, stamped with the bucket of the
-- transaction it belongs to.
moves AS (
  SELECT date_bin($1::interval, t."createdAt", TIMESTAMP '2000-01-01') AS bucket,
         a.code,
         e.amount
  FROM "LedgerEntry" e
  JOIN "Account"     a ON a.id = e."accountId"
  JOIN "Transaction" t ON t.id = e."transactionId"
  WHERE a.code IN ('world:IDR', 'pool:USDC', 'treasury:USDC', 'fees:USDC')
),

-- One row per bucket. FILTER picks which entries each column sums.
per_bucket AS (
  SELECT bucket,
         COALESCE(-SUM(amount) FILTER (WHERE code = 'world:IDR' AND amount < 0), 0) AS inflow_idr,
         COALESCE( SUM(amount) FILTER (WHERE code = 'world:IDR' AND amount > 0), 0) AS outflow_idr,
         COALESCE( SUM(amount) FILTER (WHERE code = 'fees:USDC'), 0)                AS fees_usdc,
         COALESCE( SUM(amount) FILTER (WHERE code = 'pool:USDC'), 0)                AS pool_change,
         -- supply = issued USDC outside the pool = -(treasury + pool)
         COALESCE(-SUM(amount) FILTER (WHERE code IN ('treasury:USDC', 'pool:USDC')), 0) AS supply_change
  FROM moves
  GROUP BY bucket
),

-- Running totals over ALL history (not only the window), so the first bucket
-- starts at the true pool level instead of at zero.
running AS (
  SELECT bucket, inflow_idr, outflow_idr, fees_usdc,
         SUM(pool_change)   OVER (ORDER BY bucket) AS pool_usdc,
         SUM(supply_change) OVER (ORDER BY bucket) AS supply_usdc
  FROM per_bucket
),

-- Completed transfers per bucket, for the activity counts.
transfers AS (
  SELECT date_bin($1::interval, "createdAt", TIMESTAMP '2000-01-01') AS bucket,
         COUNT(*) FILTER (WHERE type = 'DEPOSIT')    AS deposits,
         COUNT(*) FILTER (WHERE type = 'WITHDRAWAL') AS withdrawals
  FROM "Transaction"
  WHERE status = 'COMPLETED'
  GROUP BY 1
)

SELECT b.bucket,
       COALESCE(r.inflow_idr, 0)::bigint   AS "inflowIdr",
       COALESCE(r.outflow_idr, 0)::bigint  AS "outflowIdr",
       COALESCE(r.fees_usdc, 0)::bigint    AS "feesUsdc",
       COALESCE(level.pool_usdc, 0)::bigint   AS "poolUsdc",
       COALESCE(level.supply_usdc, 0)::bigint AS "supplyUsdc",
       COALESCE(x.deposits, 0)::int        AS "deposits",
       COALESCE(x.withdrawals, 0)::int     AS "withdrawals"
FROM buckets b
LEFT JOIN running   r ON r.bucket = b.bucket
LEFT JOIN transfers x ON x.bucket = b.bucket
-- Empty buckets carry the last known level forward (a level doesn't drop to 0
-- just because nothing happened that hour).
LEFT JOIN LATERAL (
  SELECT pool_usdc, supply_usdc
  FROM running r2
  WHERE r2.bucket <= b.bucket
  ORDER BY r2.bucket DESC
  LIMIT 1
) level ON true
ORDER BY b.bucket;
`.trim();

export type FlowBucket = {
  bucket: Date;
  inflowIdr: bigint;
  outflowIdr: bigint;
  feesUsdc: bigint;
  poolUsdc: bigint;
  supplyUsdc: bigint;
  deposits: number;
  withdrawals: number;
};

export async function getFlowSeries(range: RangeKey): Promise<FlowBucket[]> {
  const { stride, span } = RANGES[range];
  return prisma.$queryRawUnsafe<FlowBucket[]>(FLOW_SERIES_SQL, stride, span);
}
