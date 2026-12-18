"use client";

import { useEffect, useRef } from "react";
import type { Pulse } from "./useDashboard";
import styles from "./Rail.module.css";

// SVG user units (viewBox 400 x 150). Banks, the treasury/pool, the wallet.
// Inflow arcs over the top (left to right), outflow underneath (right to left).
const Y = 75;
const IN_PATHS = ["M 78 62 C 120 24, 160 24, 178 62", "M 222 62 C 240 24, 280 24, 322 62"];
const OUT_PATHS = ["M 322 88 C 280 126, 240 126, 222 88", "M 178 88 C 160 126, 120 126, 78 88"];
const IN_FULL = "M 78 62 C 120 24, 160 24, 178 62 L 222 62 C 240 24, 280 24, 322 62";
const OUT_FULL = "M 322 88 C 280 126, 240 126, 222 88 L 178 88 C 160 126, 120 126, 78 88";

/** A dot that runs a lane once. SMIL added after load must be started by hand. */
function Comet({ direction }: { direction: Pulse["direction"] }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  const fade = useRef<SVGAnimateElement>(null);
  useEffect(() => {
    motion.current?.beginElement();
    fade.current?.beginElement();
  }, []);
  return (
    <circle r="4.5" opacity="0" fill={direction === "in" ? "var(--in)" : "var(--out)"} filter="url(#lf-glow)">
      <animateMotion ref={motion} dur="1.4s" begin="indefinite" fill="freeze" path={direction === "in" ? IN_FULL : OUT_FULL} />
      <animate ref={fade} attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="1.4s" begin="indefinite" fill="freeze" />
    </circle>
  );
}

const ICONS = {
  bank: <path d="M -11 -4 L 0 -11 L 11 -4 Z M -8 -1 V 7 M -3 -1 V 7 M 3 -1 V 7 M 8 -1 V 7 M -12 10 H 12" />,
  pool: (
    <>
      <rect x="-11" y="-10" width="22" height="20" rx="4" />
      <circle r="5" />
    </>
  ),
  wallet: (
    <>
      <rect x="-12" y="-8" width="24" height="17" rx="4" />
      <path d="M -12 -3 H 8" />
      <rect x="3" y="-1" width="9" height="6" rx="3" />
    </>
  ),
};

function Node({ x, icon, label }: { x: number; icon: keyof typeof ICONS; label: string }) {
  return (
    <g transform={`translate(${x} ${Y})`}>
      <circle r="26" className={styles.node} />
      <g className={styles.nodeIcon}>{ICONS[icon]}</g>
      <text y="48" textAnchor="middle" className={styles.nodeLabel}>
        {label}
      </text>
    </g>
  );
}

export function LiveFlow({ pulses }: { pulses: Pulse[] }) {
  const flowingIn = pulses.some((p) => p.direction === "in");
  const flowingOut = pulses.some((p) => p.direction === "out");
  return (
    <svg viewBox="0 6 400 140" className={styles.flowSvg} role="img" aria-label="Live flow: IDR from banks into the treasury becomes USDC from the pool to the wallet; redemptions flow back.">
      <defs>
        <filter id="lf-glow" x="-300%" y="-300%" width="700%" height="700%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {IN_PATHS.map((d) => (
        <path key={d} d={d} className={`${styles.lane} ${styles.laneIn} ${flowingIn ? styles.laneActive : ""}`} />
      ))}
      {OUT_PATHS.map((d) => (
        <path key={d} d={d} className={`${styles.lane} ${styles.laneOut} ${flowingOut ? styles.laneActive : ""}`} />
      ))}
      {pulses.map((p) => (
        <Comet key={p.key} direction={p.direction} />
      ))}
      <Node x={50} icon="bank" label="Banks" />
      <Node x={200} icon="pool" label="Pool" />
      <Node x={350} icon="wallet" label="Wallet" />
    </svg>
  );
}
