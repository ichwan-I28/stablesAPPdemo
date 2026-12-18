// All money math lives here, as pure functions on BigInt minor units.
// Nothing else in the app may do arithmetic on amounts.
//
//   IDR:  0 decimals.            Rp1.600.000 -> 1600000n
//   USDC: 6 decimals ("micro").  99.5 USDC   -> 99500000n
//
// BigInt division truncates toward zero. Every amount here is non-negative, so
// truncation is the same as floor: rounding always goes down, and the leftover
// fraction stays with the house.
//
// This file must stay free of Node-only imports: the UI imports it for previews.

export const FEE_BPS = 50n; // 0.5%
const BPS_DENOMINATOR = 10_000n;
export const USDC_DECIMALS = 6;
const MICRO_PER_USDC = 1_000_000n;

export class MoneyParseError extends Error {}

/** "1600000" -> 1600000n. Whole rupiah, digits only. */
export function parseIdr(input: string): bigint {
  const s = input.trim();
  if (!/^\d+$/.test(s)) {
    throw new MoneyParseError(`Invalid IDR amount "${input}": use whole rupiah, digits only.`);
  }
  return BigInt(s);
}

/** "50.25" -> 50250000n. At most 6 decimals; more would need rounding, so we refuse. */
export function parseUsdc(input: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(input.trim());
  if (!match) {
    throw new MoneyParseError(`Invalid USDC amount "${input}": use digits with up to 6 decimals.`);
  }
  // Parse as two integers (whole part and fraction) so no float is ever involved.
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(USDC_DECIMALS, "0"));
  return whole * MICRO_PER_USDC + fraction;
}

function assertPositiveRate(rate: bigint): void {
  if (rate <= 0n) throw new RangeError("Rate must be positive.");
}

/** Fee in basis points of the gross amount: gross * 50 / 10000, floored. */
export function feeFor(grossMicro: bigint): bigint {
  return (grossMicro * FEE_BPS) / BPS_DENOMINATOR;
}

/** floor(idr * 1_000_000 / rate). Multiply before dividing to keep precision. */
export function idrToUsdcMicro(idr: bigint, rateIdrPerUsdc: bigint): bigint {
  assertPositiveRate(rateIdrPerUsdc);
  return (idr * MICRO_PER_USDC) / rateIdrPerUsdc;
}

/** floor(micro * rate / 1_000_000). */
export function usdcMicroToIdr(micro: bigint, rateIdrPerUsdc: bigint): bigint {
  assertPositiveRate(rateIdrPerUsdc);
  return (micro * rateIdrPerUsdc) / MICRO_PER_USDC;
}

export type DepositQuote = { grossUsdc: bigint; feeUsdc: bigint; netUsdc: bigint };

/** IDR in -> USDC minted. The user gets gross minus fee; the fee goes to fees:USDC. */
export function quoteDeposit(amountIdr: bigint, rateIdrPerUsdc: bigint): DepositQuote {
  const grossUsdc = idrToUsdcMicro(amountIdr, rateIdrPerUsdc);
  const feeUsdc = feeFor(grossUsdc);
  return { grossUsdc, feeUsdc, netUsdc: grossUsdc - feeUsdc };
}

export type WithdrawalQuote = { feeUsdc: bigint; netUsdc: bigint; payoutIdr: bigint };

/** USDC redeemed -> IDR paid out. The fee is taken in USDC before converting. */
export function quoteWithdrawal(amountUsdc: bigint, rateIdrPerUsdc: bigint): WithdrawalQuote {
  const feeUsdc = feeFor(amountUsdc);
  const netUsdc = amountUsdc - feeUsdc;
  return { feeUsdc, netUsdc, payoutIdr: usdcMicroToIdr(netUsdc, rateIdrPerUsdc) };
}

/**
 * IDR reserves / (USDC in circulation valued in IDR), as "100.00%".
 * Returns null when nothing is in circulation (the ratio is undefined).
 */
export function backingRatioPercent(
  idrReserves: bigint,
  usdcInCirculationMicro: bigint,
  rateIdrPerUsdc: bigint,
): string | null {
  if (usdcInCirculationMicro <= 0n) return null;
  assertPositiveRate(rateIdrPerUsdc);
  // Ratio in hundredths of a percent, all in one integer division:
  // reserves / (micro * rate / 1e6) * 10000  ==  reserves * 1e6 * 10000 / (micro * rate)
  const hundredthsOfPercent =
    (idrReserves * MICRO_PER_USDC * BPS_DENOMINATOR) / (usdcInCirculationMicro * rateIdrPerUsdc);
  const whole = hundredthsOfPercent / 100n;
  const fraction = (hundredthsOfPercent % 100n).toString().padStart(2, "0");
  return `${whole}.${fraction}%`;
}

/** Total of a list of amounts in the same unit. */
export function sumAmounts(amounts: bigint[]): bigint {
  return amounts.reduce((total, amount) => total + amount, 0n);
}

/** `percent`% of an amount, floored. */
export function shareOf(amount: bigint, percent: bigint): bigint {
  return (amount * percent) / 100n;
}

/** end - start, e.g. how much a balance moved over a period. */
export function changeBetween(start: bigint, end: bigint): bigint {
  return end - start;
}

/** part / whole as a percentage with 2 decimals, for gauges. 0 when whole is 0. */
export function percentOf(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10_000n) / whole) / 100;
}

// ---------------------------------------------------------------------------
// Chart geometry. Converts amounts to plain numbers for drawing ONLY: pixel
// positions may be fractional, money may not. Never feed these back into math.
// ---------------------------------------------------------------------------

export function idrToChartNumber(idr: bigint): number {
  return Number(idr);
}

export function usdcToChartNumber(micro: bigint): number {
  return Number(micro) / Number(MICRO_PER_USDC);
}

// ---------------------------------------------------------------------------
// Display formatting. Only the UI and human-readable messages should use these.
// ---------------------------------------------------------------------------

function abs(n: bigint): bigint {
  return n < 0n ? -n : n;
}

/** 1600000n -> "1.600.000" (Indonesian grouping uses dots). */
export function groupIdr(idr: bigint): string {
  return new Intl.NumberFormat("id-ID").format(abs(idr));
}

/** 1600000n -> "Rp1.600.000". */
export function formatIdr(idr: bigint): string {
  return `${idr < 0n ? "−" : ""}Rp${groupIdr(idr)}`;
}

/** 99500000n -> "99.5": no grouping, for putting a value back into an input field. */
export function toPlainUsdc(micro: bigint): string {
  const value = abs(micro);
  const fraction = (value % MICRO_PER_USDC).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${micro < 0n ? "-" : ""}${value / MICRO_PER_USDC}${fraction ? `.${fraction}` : ""}`;
}

/**
 * 99500000n -> "99.50". Shows at least `minDecimals`, trims trailing zeros beyond
 * that, and cuts (never rounds up) anything past `maxDecimals`. Display only.
 */
export function formatUsdc(micro: bigint, minDecimals = 2, maxDecimals = USDC_DECIMALS): string {
  const sign = micro < 0n ? "−" : "";
  const value = abs(micro);
  const whole = new Intl.NumberFormat("en-US").format(value / MICRO_PER_USDC);
  let fraction = (value % MICRO_PER_USDC).toString().padStart(USDC_DECIMALS, "0").slice(0, maxDecimals);
  while (fraction.length > minDecimals && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}
