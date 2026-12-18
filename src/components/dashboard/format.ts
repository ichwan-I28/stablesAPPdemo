// Display helpers for the UI. Amount formatting itself lives in money.ts.
import { formatIdr, formatUsdc } from "@/lib/money";

export function formatAmount(amount: string, currency: "IDR" | "USDC", signed = false): string {
  const value = BigInt(amount);
  const sign = signed && value > 0n ? "+" : "";
  return currency === "IDR" ? `${sign}${formatIdr(value)}` : `${sign}${formatUsdc(value)} USDC`;
}

const compactFormat = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** 1834000000 -> "1.8B". For axes and KPI tiles; exact values live in tooltips and tables. */
export function compact(value: number): string {
  return compactFormat.format(value);
}

export function timeAgo(iso: string | number, now = Date.now()): string {
  const t = typeof iso === "number" ? iso : new Date(iso).getTime();
  const seconds = Math.max(0, Math.round((now - t) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dateOnly = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const timeOnly = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Bucket label that matches the bucket width: "14:00", "12 Dec 18:00" or "12 Dec". */
export function bucketLabel(iso: string, stride: string): string {
  const d = new Date(iso);
  if (stride.includes("hour")) return stride.startsWith("1 ") ? timeOnly.format(d) : dateTime.format(d);
  return dateOnly.format(d);
}

export function fullTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** "8808204552689045" -> "8808 2045 5268 9045" */
export function groupDigits(value: string, size = 4): string {
  return value.replace(new RegExp(`(.{${size}})(?=.)`, "g"), "$1 ");
}

/** "cmxsifun50000c9jgrjgpvjra" -> "cmxs…pvjra", like a shortened hash. */
export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-5)}` : id;
}

export const RANGE_SPAN_MS: Record<string, number> = {
  "24h": 24 * 3_600_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
  "90d": 90 * 86_400_000,
};
