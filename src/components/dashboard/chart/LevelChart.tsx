"use client";

import { useState } from "react";
import { labelIndexes, linear, niceTicks } from "./scale";
import { compact } from "../format";
import { useWidth } from "./useWidth";
import styles from "./Chart.module.css";

const HEIGHT = 220;
const M = { top: 16, right: 12, bottom: 28, left: 52 };

type Props = {
  /** Chart-space values (plain numbers, display only). */
  values: number[];
  /** Exact, formatted value for each point, for the tooltip and end label. */
  exact: string[];
  xLabels: string[];
  tooltipLabels: string[];
  color: string;
  seriesName: string;
  reference?: { value: number; label: string };
};

/** One series over time: a 2px line over a 10% wash, end-labelled, with a crosshair. */
export function LevelChart({ values, exact, xLabels, tooltipLabels, color, seriesName, reference }: Props) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const top = Math.max(1, ...values, reference?.value ?? 0);
  const ticks = niceTicks(0, top * 1.05, 4);
  const y = linear([0, ticks[ticks.length - 1]], [HEIGHT - M.bottom, M.top]);
  const plotW = width - M.left - M.right;
  const x = (i: number) => M.left + (values.length <= 1 ? plotW / 2 : (i / (values.length - 1)) * plotW);

  const points = values.map((v, i) => `${x(i)},${y(v)}`);
  const line = `M${points.join(" L")}`;
  const area = `${line} L${x(values.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const last = values.length - 1;

  function pick(clientX: number, target: SVGSVGElement) {
    const px = clientX - target.getBoundingClientRect().left;
    const i = Math.round(((px - M.left) / plotW) * (values.length - 1));
    setActive(Math.max(0, Math.min(last, i)));
  }

  return (
    <div ref={ref} className={styles.wrap}>
      <svg
        className={styles.svg}
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={`${seriesName} over time. Use the left and right arrow keys to read each point.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setActive((a) => Math.min(last, (a ?? -1) + 1));
          if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? values.length) - 1));
          if (e.key === "Escape") setActive(null);
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? styles.baseline : styles.grid} x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} />
            <text className={styles.tick} x={M.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
              {compact(t)}
            </text>
          </g>
        ))}

        {values.length > 0 && (
          <>
            <path d={area} className={styles.area} fill={color} />
            {reference && (
              <g>
                <line className={styles.reference} x1={M.left} x2={width - M.right} y1={y(reference.value)} y2={y(reference.value)} />
                <text className={styles.referenceLabel} x={width - M.right} y={y(reference.value) - 6} textAnchor="end">
                  {reference.label}
                </text>
              </g>
            )}
            <path d={line} className={styles.line} stroke={color} />
            <circle className={styles.endDot} cx={x(last)} cy={y(values[last])} r={4} fill={color} />
            {active === null && (
              <text className={styles.endLabel} x={x(last) - 8} y={y(values[last]) - 12} textAnchor="end">
                {exact[last]}
              </text>
            )}
          </>
        )}

        {active !== null && (
          <g pointerEvents="none">
            <line className={styles.crosshair} x1={x(active)} x2={x(active)} y1={M.top} y2={HEIGHT - M.bottom} />
            <circle className={styles.endDot} cx={x(active)} cy={y(values[active])} r={4} fill={color} />
          </g>
        )}

        {labelIndexes(values.length, Math.max(2, Math.floor(plotW / 90))).map((i) => (
          <text key={i} className={styles.tick} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}>
            {xLabels[i]}
          </text>
        ))}
      </svg>

      {active !== null && (
        <div className={styles.tooltip} style={{ left: Math.min(Math.max(x(active), 100), width - 100), top: 4 }}>
          <div className={styles.tooltipTitle}>{tooltipLabels[active]}</div>
          <div className={styles.tooltipRow}>
            <span className={styles.tooltipKey}>
              <span className={styles.lineKey} style={{ background: color }} />
              {seriesName}
            </span>
            <span className={styles.tooltipValue}>{exact[active]}</span>
          </div>
        </div>
      )}
    </div>
  );
}
