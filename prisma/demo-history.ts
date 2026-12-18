// Fills the dashboard with ~30 days of believable activity so the charts have
// something to show. Run once with `npm run db:history`.
//
// Every transaction goes through the REAL code paths (createDeposit, the webhook
// handler, createWithdrawal), so balances, holds, fees and the pool all behave
// exactly as in production. Afterwards we move each Transaction's createdAt back
// in time. Ledger entries keep their real insert time (they are append-only and
// the database refuses UPDATEs); the analytics bucket by the transaction's
// createdAt, which is the business time of the movement.
//
// This is demo data for a demo app. It must never run against a real ledger.
import { PrismaClient, TxType } from "@prisma/client";
import { DEMO_USER_ID } from "../src/lib/accounts";
import { createDeposit } from "../src/lib/deposits";
import { AppError } from "../src/lib/errors";
import { parseIdr, parseUsdc, shareOf, sumAmounts, toPlainUsdc } from "../src/lib/money";
import { buildEvent } from "../src/lib/mock-psp";
import { handlePspEvent } from "../src/lib/webhooks";
import { createWithdrawal } from "../src/lib/withdrawals";

const prisma = new PrismaClient();
const KEY_PREFIX = "history:";
const DAYS = 30;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Seeded PRNG (mulberry32): the same history every time, no Math.random surprises.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(1607);
const pick = (min: number, max: number) => min + rand() * (max - min);

/** A deposit size, typed like a user would: mostly Rp1–40jt, sometimes a large one. */
function depositIdr(): bigint {
  const whale = rand() < 0.04;
  const millions = whale ? pick(250, 700) : Math.exp(pick(Math.log(1), Math.log(40)));
  return parseIdr(`${Math.round(millions * 10)}00000`); // a whole multiple of Rp100.000
}

// The wallet balance as it was at the point in history we are replaying. We
// can't read the live balance: it already includes today's activity, and a
// withdrawal dated last week must not spend money that only arrived today.
let historicalWallet = 0n;

let keyCounter = 0;
const key = () => `${KEY_PREFIX}${++keyCounter}`;

async function backdate(id: string, at: Date, settledAfterMs: number) {
  await prisma.$executeRaw`
    UPDATE "Transaction"
    SET "createdAt" = ${at}, "updatedAt" = ${new Date(at.getTime() + settledAfterMs)}
    WHERE id = ${id}
  `;
}

async function oneDeposit(at: Date) {
  const amountIdr = depositIdr();
  try {
    const { transaction } = await createDeposit({ userId: DEMO_USER_ID, amountIdr, idempotencyKey: key() });
    // ~6% of transfers arrive with the wrong amount (a fresh random size) and fail.
    const paid = rand() < 0.06 ? depositIdr() : amountIdr;
    await handlePspEvent(
      buildEvent("payment.succeeded", { transactionId: transaction.id, amountIdr: paid.toString() }),
    );
    if (paid === amountIdr) {
      historicalWallet = sumAmounts([historicalWallet, transaction.amountUsdc, -transaction.feeUsdc]);
    }
    await backdate(transaction.id, at, pick(2, 40) * 60_000);
  } catch (error) {
    if (error instanceof AppError && error.code === "INSUFFICIENT_LIQUIDITY") return; // pool full: skip
    throw error;
  }
}

async function oneWithdrawal(at: Date) {
  // Redeem 5–35% of the wallet, cut down to whole USDC.
  const share = shareOf(historicalWallet, BigInt(Math.round(pick(5, 35))));
  const amountUsdc = parseUsdc(toPlainUsdc(share).split(".")[0]);
  if (amountUsdc < 1_000_000n) return;
  const { transaction } = await createWithdrawal({
    userId: DEMO_USER_ID,
    amountUsdc,
    bankAccount: String(1_000_000_000 + Math.floor(rand() * 8_999_999_999)),
    idempotencyKey: key(),
  });
  const ok = rand() > 0.08;
  await handlePspEvent(
    ok
      ? buildEvent("payout.succeeded", { transactionId: transaction.id })
      : buildEvent("payout.failed", { transactionId: transaction.id, reason: "Beneficiary bank rejected the transfer." }),
  );
  if (ok) historicalWallet = sumAmounts([historicalWallet, -amountUsdc]);
  await backdate(transaction.id, at, pick(5, 90) * 60_000);
}

async function main() {
  if (await prisma.transaction.count({ where: { idempotencyKey: { startsWith: KEY_PREFIX } } })) {
    console.log("Demo history already exists. Run `npx prisma migrate reset` first to rebuild it.");
    return;
  }

  // The pool must exist before the first historical deposit draws from it.
  const funding = await prisma.transaction.findFirstOrThrow({ where: { type: TxType.POOL_FUNDING } });
  const start = new Date(Date.now() - (DAYS + 1) * DAY);
  if (funding.createdAt > start) await backdate(funding.id, start, 0);

  // Build a time-ordered list of events, then replay them in order so every
  // balance check sees the balance as it was at that moment.
  const events: { at: Date; kind: "deposit" | "withdrawal" }[] = [];
  for (let d = DAYS; d >= 0; d--) {
    const dayStart = Date.now() - d * DAY;
    const busy = 0.6 + 0.8 * Math.sin((d / DAYS) * Math.PI); // quieter at the edges
    const deposits = Math.round(pick(1, 5) * busy);
    const withdrawals = Math.round(pick(0, 3) * busy);
    for (let i = 0; i < deposits; i++) events.push({ at: new Date(dayStart - pick(0, DAY)), kind: "deposit" });
    for (let i = 0; i < withdrawals; i++) events.push({ at: new Date(dayStart - pick(0, DAY)), kind: "withdrawal" });
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime());

  for (const event of events) {
    if (event.kind === "deposit") await oneDeposit(event.at);
    else await oneWithdrawal(event.at);
  }

  console.log(`Replayed ${events.length} historical events over ${DAYS} days.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
