import {
  changeBetween,
  formatIdr,
  formatUsdc,
  idrToChartNumber,
  percentOf,
  sumAmounts,
  usdcToChartNumber,
} from "@/lib/money";
import type { DashboardData } from "./useDashboard";
import { compact } from "./format";
import { Sparkline } from "./chart/Sparkline";
import styles from "./Kpis.module.css";

const RANGE_NAME: Record<string, string> = { "24h": "24h", "7d": "7 days", "30d": "30 days", "90d": "90 days" };

/** "▲ 12.4%" / "▼ 3.1%": arrow + number, so direction never relies on color alone. */
function Delta({ start, end }: { start: bigint; end: bigint }) {
  if (start === 0n) return <span className={styles.flat}>new</span>;
  const change = changeBetween(start, end);
  const pct = percentOf(change < 0n ? -change : change, start);
  if (change === 0n) return <span className={styles.flat}>0.0%</span>;
  return change > 0n ? <span className={styles.up}>▲ {pct.toFixed(1)}%</span> : <span className={styles.down}>▼ {pct.toFixed(1)}%</span>;
}

export function Kpis({ data, range }: { data: DashboardData; range: string }) {
  const b = data.series.buckets;
  const total = (pick: (x: (typeof b)[number]) => string) => sumAmounts(b.map((x) => BigInt(pick(x))));

  const inflow = total((x) => x.inflowIdr);
  const outflow = total((x) => x.outflowIdr);
  const fees = total((x) => x.feesUsdc);
  const deposits = b.reduce((n, x) => n + x.deposits, 0);
  const payouts = b.reduce((n, x) => n + x.withdrawals, 0);
  const net = changeBetween(outflow, inflow);

  const supplyNow = BigInt(data.recon.usdcInCirculation);
  const supplyStart = b.length ? BigInt(b[0].supplyUsdc) : supplyNow;
  const pool = data.recon.pool;
  const poolShare = percentOf(BigInt(pool.available), BigInt(pool.capacity));
  const span = RANGE_NAME[range] ?? range;

  return (
    <section className={styles.grid} aria-label="Key figures">
      <div className={`${styles.tile} ${styles.hero}`}>
        <div>
          <div className={styles.label}>
            <span className={styles.dot} style={{ background: "var(--supply)" }} />
            USDC supply outside the pool
          </div>
          <div className={styles.heroValue} title={`${formatUsdc(supplyNow)} USDC`}>
            {formatUsdc(supplyNow, 0, 0)}
          </div>
          <div className={styles.meta}>
            <Delta start={supplyStart} end={supplyNow} /> vs {span} ago
          </div>
        </div>
        <div className={styles.heroSpark}>
          <Sparkline values={b.map((x) => usdcToChartNumber(BigInt(x.supplyUsdc)))} color="var(--supply)" />
        </div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>
          <span className={styles.dot} style={{ background: "var(--in)" }} />
          Inflow · {span}
        </div>
        <div className={styles.value} title={formatIdr(inflow)}>Rp{compact(idrToChartNumber(inflow))}</div>
        <div className={styles.meta}>{deposits} deposits settled</div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>
          <span className={styles.dot} style={{ background: "var(--out)" }} />
          Outflow · {span}
        </div>
        <div className={styles.value} title={formatIdr(outflow)}>Rp{compact(idrToChartNumber(outflow))}</div>
        <div className={styles.meta}>{payouts} payouts sent</div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>Net flow · {span}</div>
        <div className={styles.value} title={formatIdr(net)}>
          {net < 0n ? "−" : "+"}Rp{compact(Math.abs(idrToChartNumber(net)))}
        </div>
        <div className={styles.meta}>
          {net >= 0n ? <span className={styles.up}>▲ net in</span> : <span className={styles.down}>▼ net out</span>}
        </div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>
          <span className={styles.dot} style={{ background: "var(--pool)" }} />
          Pool liquidity free
        </div>
        <div className={styles.value}>
          {formatUsdc(BigInt(pool.available), 0, 0)}
          <span className={styles.unit}>USDC</span>
        </div>
        <div className={styles.meter} aria-label={`${poolShare}% of pool capacity free`}>
          <span style={{ width: `${poolShare}%` }} />
        </div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>Backing ratio</div>
        <div className={styles.value}>{data.recon.backingRatio ?? "n/a"}</div>
        <div className={styles.meta}>IDR reserves {formatIdr(BigInt(data.recon.idrReserves))}</div>
      </div>

      <div className={styles.tile}>
        <div className={styles.label}>Fee revenue · {span}</div>
        <div className={styles.value}>
          {formatUsdc(fees, 2, 2)}
          <span className={styles.unit}>USDC</span>
        </div>
        <div className={styles.meta}>0.5% on every conversion</div>
      </div>
    </section>
  );
}
