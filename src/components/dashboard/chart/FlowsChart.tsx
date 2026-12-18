"use client";

import { useState } from "react";
import { changeBetween, formatIdr, idrToChartNumber } from "@/lib/money";
import type { FlowBucketView } from "../api";
import { bucketLabel, compact } from "../format";
import { labelIndexes, linear, niceTicks } from "./scale";
import { useWidth } from "./useWidth";
import styles from "./Chart.module.css";

const HEIGHT = 260;
const M = { top: 12, right: 8, bottom: 28, left: 56 };

/** A bar with a 4px rounded data-end and a square end on the baseline. */
function barPath(x: number, y0: number, y1: number, w: number): string {
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return "";
  const r = Math.min(4, w / 2, h);
  if (y1 < y0) {
    // grows up from the baseline: round the top
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  }
  // grows down from the baseline: round the bottom
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

/**
 * Diverging columns: IDR in above the baseline, IDR out below it, one pair per
 * bucket. Polarity is the point of the chart, so the two directions share one
 * axis (same unit: rupiah) and grow away from zero.
 */
export function FlowsChart({ buckets, stride }: { buckets: FlowBucketView[]; stride: string }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const ins = buckets.map((b) => idrToChartNumber(BigInt(b.inflowIdr)));
  const outs = buckets.map((b) => idrToChartNumber(BigInt(b.outflowIdr)));
  const ticks = niceTicks(-Math.max(1, ...outs), Math.max(1, ...ins), 4);
  const y = linear([ticks[0], ticks[ticks.length - 1]], [HEIGHT - M.bottom, M.top]);
  const plotW = width - M.left - M.right;
  const band = plotW / Math.max(1, buckets.length);
  const barW = Math.max(2, Math.min(24, band - 4));
  const x = (i: number) => M.left + i * band + (band - barW) / 2;
  const y0 = y(0);

  const tip = active !== null ? buckets[active] : null;

  return (
    <div ref={ref} className={styles.wrap}>
      <svg
        className={styles.svg}
        width={width}
        height={HEIGHT}
        role="img"
        aria-label="Inflow and outflow in rupiah per period. Use the left and right arrow keys to read each period."
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setActive((a) => Math.min(buckets.length - 1, (a ?? -1) + 1));
          if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? buckets.length) - 1));
          if (e.key === "Escape") setActive(null);
        }}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? styles.baseline : styles.grid} x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} />
            <text className={styles.tick} x={M.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
              {t === 0 ? "0" : `Rp${compact(Math.abs(t))}`}
            </text>
          </g>
        ))}

        {buckets.map((b, i) => (
          <rect
            key={`hit-${b.bucket}`}
            className={`${styles.hit} ${active === i ? styles.hitActive : ""}`}
            x={M.left + i * band}
            y={M.top}
            width={band}
            height={HEIGHT - M.top - M.bottom}
            onPointerEnter={() => setActive(i)}
          />
        ))}

        {buckets.map((b, i) => (
          <g key={b.bucket} className={`${styles.bars} ${active !== null && active !== i ? styles.dimmed : ""}`} pointerEvents="none">
            <path className={styles.barIn} d={barPath(x(i), y0 - 1, y(ins[i]), barW)} />
            <path className={styles.barOut} d={barPath(x(i), y0 + 1, y(-outs[i]), barW)} />
          </g>
        ))}

        {labelIndexes(buckets.length, Math.max(2, Math.floor(plotW / 90))).map((i) => (
          <text key={i} className={styles.tick} x={M.left + i * band + band / 2} y={HEIGHT - 8} textAnchor="middle">
            {bucketLabel(buckets[i].bucket, stride)}
          </text>
        ))}
      </svg>

      {tip && active !== null && (
        <div
          className={styles.tooltip}
          style={{ left: Math.min(Math.max(M.left + active * band + band / 2, 100), width - 100), top: 4 }}
        >
          <div className={styles.tooltipTitle}>{bucketLabel(tip.bucket, stride)}</div>
          <div className={styles.tooltipRow}>
            <span className={styles.tooltipKey}>
              <span className={styles.lineKey} style={{ background: "var(--in)" }} />
              Inflow · {tip.deposits} deposits
            </span>
            <span className={styles.tooltipValue}>{formatIdr(BigInt(tip.inflowIdr))}</span>
          </div>
          <div className={styles.tooltipRow}>
            <span className={styles.tooltipKey}>
              <span className={styles.lineKey} style={{ background: "var(--out)" }} />
              Outflow · {tip.withdrawals} payouts
            </span>
            <span className={styles.tooltipValue}>{formatIdr(BigInt(tip.outflowIdr))}</span>
          </div>
          <div className={styles.tooltipRow}>
            <span className={styles.tooltipKey}>Net</span>
            <span className={styles.tooltipValue}>
              {formatIdr(changeBetween(BigInt(tip.outflowIdr), BigInt(tip.inflowIdr)))}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function FlowsLegend() {
  return (
    <div className={styles.legend}>
      <span className={styles.legendItem}>
        <span className={styles.swatch} style={{ background: "var(--in)" }} />
        Inflow (IDR in)
      </span>
      <span className={styles.legendItem}>
        <span className={styles.swatch} style={{ background: "var(--out)" }} />
        Outflow (IDR out)
      </span>
    </div>
  );
}
