import { linear } from "./scale";
import styles from "./Chart.module.css";

/** A tiny trend line for a stat tile. Decorative: the tile's number is the data. */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const W = 100;
  const H = 34;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const y = linear([min, max === min ? min + 1 : max], [H - 3, 3]);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const d = `M${values.map((v, i) => `${x(i)},${y(v)}`).join(" L")}`;
  return (
    <svg className={styles.spark} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={`${d} L${W},${H} L0,${H} Z`} fill={color} opacity={0.1} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
