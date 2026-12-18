// Integration tests against a real Postgres (DATABASE_URL_TEST).
// The database is wiped and re-seeded before every test.
import { TxStatus } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_USER_ID, SYSTEM_ACCOUNTS as SYS, userUsdcAccountCode } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import { createDeposit } from "@/lib/deposits";
import { AppError } from "@/lib/errors";
import { UnbalancedPostingError, getBalance, postEntries } from "@/lib/ledger";
import { buildEvent } from "@/lib/mock-psp";
import { reconcile } from "@/lib/reconcile";
import { getFlowSeries } from "@/lib/analytics";
import { POOL_SIZE_USDC, getPoolLiquidity } from "@/lib/liquidity";
import { seedAccounts } from "@/lib/seed-accounts";
import { handlePspEvent } from "@/lib/webhooks";
import { createWithdrawal } from "@/lib/withdrawals";
import { resetDatabase } from "./helpers/db";

const WALLET = userUsdcAccountCode(DEMO_USER_ID);

const balance = (code: string) => getBalance(prisma, code);

async function balances() {
  return {
    world: await balance(SYS.worldIdr),
    treasuryIdr: await balance(SYS.treasuryIdr),
    treasuryUsdc: await balance(SYS.treasuryUsdc),
    pool: await balance(SYS.poolUsdc),
    fees: await balance(SYS.feesUsdc),
    pending: await balance(SYS.pendingPayoutUsdc),
    wallet: await balance(WALLET),
  };
}

// The seed's pool funding is itself a transaction with ledger entries,
// so "nothing moved" means nothing beyond that baseline.
const depositEntries = () => prisma.ledgerEntry.count({ where: { transaction: { type: "DEPOSIT" } } });
const depositCount = () => prisma.transaction.count({ where: { type: "DEPOSIT" } });

let keyCounter = 0;
const newKey = () => `test-key-${++keyCounter}`;

/** Deposit Rp1.600.000 and settle it: the wallet ends at 99.5 USDC. */
async function fundWallet() {
  const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
  await handlePspEvent(buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1600000" }));
  return transaction;
}

function withdraw(amountUsdc: bigint, idempotencyKey = newKey()) {
  return createWithdrawal({ userId: DEMO_USER_ID, amountUsdc, bankAccount: "1234567890", idempotencyKey });
}

beforeEach(resetDatabase);

describe("postEntries", () => {
  it("throws on an unbalanced posting and writes nothing", async () => {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
    await expect(
      postEntries(prisma, transaction.id, [
        { accountCode: SYS.worldIdr, amount: -100n },
        { accountCode: SYS.treasuryIdr, amount: 99n },
      ]),
    ).rejects.toThrow(UnbalancedPostingError);
    expect(await depositEntries()).toBe(0);
  });

  it("balances per currency, not in total", async () => {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
    // Sums to zero overall, but -100 IDR and +100 USDC are different money.
    await expect(
      postEntries(prisma, transaction.id, [
        { accountCode: SYS.worldIdr, amount: -100n },
        { accountCode: SYS.feesUsdc, amount: 100n },
      ]),
    ).rejects.toThrow(/IDR/);
  });
});

describe("deposit", () => {
  it("posts nothing until the PSP confirms, then gives exact balances", async () => {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
    expect(transaction.status).toBe(TxStatus.PENDING);
    expect(transaction.rateIdrPerUsdc).toBe(16_000n);
    expect(await depositEntries()).toBe(0);

    const outcome = await handlePspEvent(
      buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1600000" }),
    );

    expect(outcome).toBe("processed");
    expect(await balances()).toEqual({
      world: -1_600_000n,
      treasuryIdr: 1_600_000n,
      treasuryUsdc: -POOL_SIZE_USDC, // only the one-off pool funding
      pool: POOL_SIZE_USDC - 100_000_000n, // gross USDC left the pool
      fees: 500_000n,
      pending: 0n,
      wallet: 99_500_000n,
    });
    const report = await reconcile();
    expect(report.unbalancedTransactions).toEqual([]);
    expect(report.usdcInCirculation).toBe(100_000_000n);
    expect(report.backingRatio).toBe("100.00%");
  });

  it("fails on a wrong paid amount and posts nothing", async () => {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
    await handlePspEvent(buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1500000" }));

    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
    expect(after.status).toBe(TxStatus.FAILED);
    expect(after.failureReason).toMatch(/expected Rp1\.600\.000/);
    expect(await depositEntries()).toBe(0);
  });

  it("treats a duplicate webhook as a no-op", async () => {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: newKey() });
    const event = buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1600000" });

    expect(await handlePspEvent(event)).toBe("processed");
    expect(await handlePspEvent(event)).toBe("duplicate");
    expect(await balance(WALLET)).toBe(99_500_000n);
    expect(await prisma.webhookEvent.count()).toBe(1);
  });

  it("ignores a second, different event for a deposit that is no longer PENDING", async () => {
    const transaction = await fundWallet();
    const again = buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1600000" });
    expect(await handlePspEvent(again)).toBe("ignored");
    expect(await balance(WALLET)).toBe(99_500_000n);
  });

  it("creates one transaction for the same idempotency key, even concurrently", async () => {
    const input = { userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: "same-key" };
    const [a, b] = await Promise.all([createDeposit(input), createDeposit(input)]);
    const c = await createDeposit(input);

    expect(new Set([a.transaction.id, b.transaction.id, c.transaction.id]).size).toBe(1);
    expect([a.created, b.created, c.created].filter(Boolean)).toHaveLength(1);
    expect(await depositCount()).toBe(1);
  });

  it("rejects the same idempotency key with a different body (409)", async () => {
    await createDeposit({ userId: DEMO_USER_ID, amountIdr: 1_600_000n, idempotencyKey: "k" });
    await expect(createDeposit({ userId: DEMO_USER_ID, amountIdr: 2_000_000n, idempotencyKey: "k" })).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
  });
});

describe("withdrawal", () => {
  it("holds the funds immediately", async () => {
    await fundWallet();
    const { transaction } = await withdraw(50_000_000n);

    expect(transaction.amountIdr).toBe(796_000n);
    expect(await balance(WALLET)).toBe(49_500_000n);
    expect(await balance(SYS.pendingPayoutUsdc)).toBe(50_000_000n);
  });

  it("on payout success burns USDC and pays IDR out", async () => {
    await fundWallet();
    const { transaction } = await withdraw(50_000_000n);
    await handlePspEvent(buildEvent("payout.succeeded", { transactionId: transaction.id }));

    expect(await balances()).toEqual({
      world: -1_600_000n + 796_000n,
      treasuryIdr: 1_600_000n - 796_000n,
      treasuryUsdc: -POOL_SIZE_USDC,
      pool: POOL_SIZE_USDC - 100_000_000n + 49_750_000n, // net USDC returned to the pool
      fees: 500_000n + 250_000n,
      pending: 0n,
      wallet: 49_500_000n,
    });
    expect((await reconcile()).backingRatio).toBe("100.00%");
  });

  it("on payout failure releases the hold back to the user", async () => {
    await fundWallet();
    const { transaction } = await withdraw(50_000_000n);
    await handlePspEvent(buildEvent("payout.failed", { transactionId: transaction.id, reason: "closed account" }));

    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
    expect(after.status).toBe(TxStatus.FAILED);
    expect(await balance(WALLET)).toBe(99_500_000n);
    expect(await balance(SYS.pendingPayoutUsdc)).toBe(0n);
    expect(await balance(SYS.feesUsdc)).toBe(500_000n); // no fee on a failed payout
  });

  it("refuses to overspend", async () => {
    await fundWallet();
    await expect(withdraw(100_000_000n)).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
  });

  it("two parallel withdrawals cannot overspend", async () => {
    await fundWallet(); // 99.5 USDC
    // Each alone would fit; together they would not.
    const results = await Promise.allSettled([withdraw(60_000_000n), withdraw(60_000_000n)]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AppError);
    expect(rejected[0].reason.code).toBe("INSUFFICIENT_FUNDS");
    expect(await balance(WALLET)).toBe(39_500_000n);
  });
});

describe("liquidity pool", () => {
  // Test rate is 16,000. Rp2.4bn -> 150,000 USDC gross; two of those exceed the 250,000 pool.
  const BIG_IDR = 2_400_000_000n;
  const bigDeposit = (idempotencyKey = newKey()) =>
    createDeposit({ userId: DEMO_USER_ID, amountIdr: BIG_IDR, idempotencyKey });

  it("is funded once by the seed, even when the seed runs again", async () => {
    await seedAccounts(prisma);
    expect(await prisma.transaction.count({ where: { type: "POOL_FUNDING" } })).toBe(1);
    expect(await balance(SYS.poolUsdc)).toBe(POOL_SIZE_USDC);
  });

  it("accepts an inflow of over 100,000 USDC", async () => {
    const { transaction } = await bigDeposit();
    await handlePspEvent(
      buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: BIG_IDR.toString() }),
    );
    expect(await balance(WALLET)).toBe(149_250_000_000n); // 150,000 minus 0.5% fee
    expect(await balance(SYS.poolUsdc)).toBe(100_000_000_000n);
  });

  it("rejects a deposit larger than the pool", async () => {
    await expect(
      createDeposit({ userId: DEMO_USER_ID, amountIdr: 4_100_000_000n, idempotencyKey: newKey() }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_LIQUIDITY" });
    expect(await depositCount()).toBe(0);
  });

  it("pending deposits reserve liquidity before the money arrives", async () => {
    await bigDeposit();
    expect((await getPoolLiquidity(prisma)).reserved).toBe(150_000_000_000n);
    await expect(bigDeposit()).rejects.toMatchObject({ code: "INSUFFICIENT_LIQUIDITY" });
  });

  it("a failed deposit releases its reservation", async () => {
    const { transaction } = await bigDeposit();
    await handlePspEvent(buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: "1" }));
    expect((await getPoolLiquidity(prisma)).available).toBe(POOL_SIZE_USDC);
    await expect(bigDeposit()).resolves.toBeDefined();
  });

  it("two parallel deposits cannot over-reserve the pool", async () => {
    const results = await Promise.allSettled([bigDeposit(), bigDeposit()]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.code).toBe("INSUFFICIENT_LIQUIDITY");
    expect(await depositCount()).toBe(1);
  });

  it("withdrawals refill the pool", async () => {
    await fundWallet();
    const before = (await getPoolLiquidity(prisma)).available;
    const { transaction } = await withdraw(50_000_000n);
    await handlePspEvent(buildEvent("payout.succeeded", { transactionId: transaction.id }));
    expect((await getPoolLiquidity(prisma)).available).toBe(before + 49_750_000n);
  });
});

describe("analytics series", () => {
  it("agrees with the ledger and the reconciliation report", async () => {
    await fundWallet(); // Rp1.600.000 in
    const { transaction } = await withdraw(50_000_000n);
    await handlePspEvent(buildEvent("payout.succeeded", { transactionId: transaction.id }));

    const series = await getFlowSeries("24h");
    const sum = (pick: (b: (typeof series)[number]) => bigint) => series.reduce((t, b) => t + pick(b), 0n);
    const last = series[series.length - 1];
    const report = await reconcile();

    expect(sum((b) => b.inflowIdr)).toBe(1_600_000n);
    expect(sum((b) => b.outflowIdr)).toBe(transaction.amountIdr);
    expect(last.poolUsdc).toBe(await balance(SYS.poolUsdc));
    expect(last.supplyUsdc).toBe(report.usdcInCirculation);
    expect(series.reduce((n, b) => n + b.deposits, 0)).toBe(1);
  });

  it("carries the last level forward through empty buckets", async () => {
    // Pretend the pool was funded 3 days ago and nothing has happened since.
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000);
    await prisma.transaction.updateMany({ where: { type: "POOL_FUNDING" }, data: { createdAt: threeDaysAgo } });

    const series = await getFlowSeries("7d");
    const before = series.filter((b) => b.bucket < threeDaysAgo && b.bucket.getTime() < threeDaysAgo.getTime() - 6 * 3_600_000);
    const after = series.filter((b) => b.bucket >= threeDaysAgo);

    expect(before.every((b) => b.poolUsdc === 0n)).toBe(true); // nothing funded yet
    expect(after.length).toBeGreaterThan(5);
    expect(after.every((b) => b.poolUsdc === POOL_SIZE_USDC)).toBe(true); // held, not reset to 0
  });
});

describe("ledger immutability", () => {
  it("the database refuses to update or delete ledger entries", async () => {
    await fundWallet();
    await expect(prisma.ledgerEntry.updateMany({ data: { amount: 1n } })).rejects.toThrow(/append-only/);
    await expect(prisma.ledgerEntry.deleteMany()).rejects.toThrow(/append-only/);
  });
});
