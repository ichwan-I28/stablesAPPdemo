import { describe, expect, it } from "vitest";
import {
  MoneyParseError,
  backingRatioPercent,
  feeFor,
  formatIdr,
  formatUsdc,
  idrToUsdcMicro,
  parseIdr,
  parseUsdc,
  quoteDeposit,
  quoteWithdrawal,
  changeBetween,
  percentOf,
  shareOf,
  sumAmounts,
  usdcToChartNumber,
  toPlainUsdc,
  usdcMicroToIdr,
} from "@/lib/money";

describe("parsing", () => {
  it("parses whole rupiah", () => {
    expect(parseIdr("1600000")).toBe(1_600_000n);
    expect(parseIdr(" 42 ")).toBe(42n);
  });

  it("parses USDC into micro units without floats", () => {
    expect(parseUsdc("50")).toBe(50_000_000n);
    expect(parseUsdc("50.25")).toBe(50_250_000n);
    expect(parseUsdc("0.000001")).toBe(1n);
    // 0.1 + 0.2 style float bugs can't happen: digits are parsed as integers.
    expect(parseUsdc("0.3")).toBe(300_000n);
  });

  it.each(["", "abc", "-5", "1.5", "1,000", "1e6", "Rp100"])("rejects bad IDR %j", (input) => {
    expect(() => parseIdr(input)).toThrow(MoneyParseError);
  });

  it.each(["", "abc", "-1", "1.1234567", "1.", ".5", "1,5", "1e3"])("rejects bad USDC %j", (input) => {
    expect(() => parseUsdc(input)).toThrow(MoneyParseError);
  });
});

describe("conversions round down", () => {
  it("IDR -> USDC floors to the micro", () => {
    expect(idrToUsdcMicro(1_600_000n, 16_000n)).toBe(100_000_000n);
    // Rp1 at 16000 is 62.5 micro; the half micro stays with the house.
    expect(idrToUsdcMicro(1n, 16_000n)).toBe(62n);
  });

  it("USDC -> IDR floors to the rupiah", () => {
    expect(usdcMicroToIdr(49_750_000n, 16_000n)).toBe(796_000n);
    // 0.0001 USDC = Rp1.6, pay Rp1.
    expect(usdcMicroToIdr(100n, 16_000n)).toBe(1n);
  });

  it("rejects a non-positive rate", () => {
    expect(() => idrToUsdcMicro(1n, 0n)).toThrow(RangeError);
  });
});

describe("fees", () => {
  it("is 50 bps, floored", () => {
    expect(feeFor(100_000_000n)).toBe(500_000n);
    expect(feeFor(199n)).toBe(0n); // 0.995 micro floors to 0
  });
});

describe("worked examples from CLAUDE.md", () => {
  it("deposit Rp1.600.000 at 16000 -> 99.5 USDC to the user, 0.5 fee", () => {
    expect(quoteDeposit(1_600_000n, 16_000n)).toEqual({
      grossUsdc: 100_000_000n,
      feeUsdc: 500_000n,
      netUsdc: 99_500_000n,
    });
  });

  it("withdraw 50 USDC at 16000 -> 0.25 fee, 49.75 net, Rp796.000 payout", () => {
    expect(quoteWithdrawal(50_000_000n, 16_000n)).toEqual({
      feeUsdc: 250_000n,
      netUsdc: 49_750_000n,
      payoutIdr: 796_000n,
    });
  });
});

describe("backing ratio", () => {
  it("is 100% when reserves exactly cover circulation", () => {
    expect(backingRatioPercent(804_000n, 50_250_000n, 16_000n)).toBe("100.00%");
  });
  it("is null when nothing is in circulation", () => {
    expect(backingRatioPercent(0n, 0n, 16_000n)).toBeNull();
  });
});

describe("aggregation helpers", () => {
  it("sums amounts exactly, with no float drift", () => {
    expect(sumAmounts([100_000_001n, 200_000_002n, -1n])).toBe(300_000_002n);
    expect(sumAmounts([])).toBe(0n);
  });
  it("measures change between two balances", () => {
    expect(changeBetween(100n, 250n)).toBe(150n);
    expect(changeBetween(250n, 100n)).toBe(-150n);
  });
  it("takes a floored percentage share", () => {
    expect(shareOf(99_500_001n, 10n)).toBe(9_950_000n);
  });
  it("converts micro USDC to a plain number for chart geometry only", () => {
    expect(usdcToChartNumber(99_500_000n)).toBe(99.5);
  });
});

describe("percentOf", () => {
  it("gives a 2-decimal percentage for gauges", () => {
    expect(percentOf(149_900_000_000n, 250_000_000_000n)).toBe(59.96);
    expect(percentOf(1n, 0n)).toBe(0);
  });
});

describe("formatting", () => {
  it("formats IDR with Indonesian grouping", () => {
    expect(formatIdr(1_600_000n)).toBe("Rp1.600.000");
    expect(formatIdr(-796_000n)).toBe("−Rp796.000");
  });
  it("formats USDC with at least two decimals", () => {
    expect(formatUsdc(99_500_000n)).toBe("99.50");
    expect(formatUsdc(1_234_567_891n)).toBe("1,234.567891");
    expect(formatUsdc(-250_000n)).toBe("−0.25");
    expect(formatUsdc(100_076_203_297n, 2, 2)).toBe("100,076.20"); // cut, not rounded
    expect(formatUsdc(149_138_049_451n, 0, 0)).toBe("149,138");
  });
  it("round-trips plain USDC for inputs", () => {
    expect(toPlainUsdc(99_500_000n)).toBe("99.5");
    expect(parseUsdc(toPlainUsdc(123_456_789n))).toBe(123_456_789n);
  });
});
