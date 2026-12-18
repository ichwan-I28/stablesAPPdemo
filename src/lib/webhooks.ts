import { createHmac, timingSafeEqual } from "node:crypto";
import { TxStatus, TxType, type Transaction } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";
import { isUniqueViolation } from "./errors";
import { postEntries, type Db } from "./ledger";
import { getPoolLiquidity, lockPool } from "./liquidity";
import { formatIdr } from "./money";
import {
  depositCompletedEntries,
  withdrawalReleasedEntries,
  withdrawalSettledEntries,
} from "./postings";

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

export function signPayload(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

/**
 * HMAC over the RAW body bytes. Re-serialising parsed JSON could reorder keys or
 * change whitespace and break the signature, so we always verify the exact string
 * we received. timingSafeEqual stops an attacker from guessing the signature one
 * byte at a time by measuring how fast a comparison fails.
 */
export function verifySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signPayload(rawBody, secret), "hex");
  const received = Buffer.from(signature, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

const base = { eventId: z.string().min(1).max(200), createdAt: z.string().optional() };

export const pspEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("payment.succeeded"),
    data: z.object({ transactionId: z.string(), amountIdr: z.string().regex(/^\d+$/) }),
  }),
  z.object({ ...base, type: z.literal("payout.succeeded"), data: z.object({ transactionId: z.string() }) }),
  z.object({
    ...base,
    type: z.literal("payout.failed"),
    data: z.object({ transactionId: z.string(), reason: z.string().max(500).optional() }),
  }),
]);

export type PspEvent = z.infer<typeof pspEventSchema>;
export type PspEventType = PspEvent["type"];
export type WebhookOutcome = "processed" | "duplicate" | "ignored";

/**
 * Moves a transaction out of PENDING, at most once.
 * updateMany with `status: PENDING` in the WHERE is a compare-and-set: if anyone
 * else already moved it (or it was never PENDING), zero rows match and we back off.
 * This is how the only-allowed transitions (PENDING -> COMPLETED/FAILED) are enforced.
 */
async function leavePending(db: Db, id: string, status: TxStatus, failureReason?: string): Promise<boolean> {
  const { count } = await db.transaction.updateMany({
    where: { id, status: TxStatus.PENDING },
    data: { status, failureReason },
  });
  return count === 1;
}

function ignore(event: PspEvent, why: string): WebhookOutcome {
  console.warn(`[webhook] ignored ${event.type} ${event.eventId}: ${why}`);
  return "ignored";
}

async function applyEvent(db: Db, event: PspEvent, txn: Transaction): Promise<WebhookOutcome> {
  switch (event.type) {
    case "payment.succeeded": {
      if (txn.type !== TxType.DEPOSIT) return ignore(event, "not a deposit");
      const paid = BigInt(event.data.amountIdr);
      if (paid !== txn.amountIdr) {
        // Wrong amount: fail the deposit and post nothing. A real system would
        // route the received money to manual review for a refund.
        const reason = `Paid ${formatIdr(paid)}, expected ${formatIdr(txn.amountIdr)}.`;
        const moved = await leavePending(db, txn.id, TxStatus.FAILED, reason);
        return moved ? "processed" : ignore(event, `status is ${txn.status}`);
      }
      // The deposit reserved its USDC when it was created, so the pool should
      // always cover it. Check anyway: a ledger must never pay out USDC it doesn't hold.
      await lockPool(db);
      if ((await getPoolLiquidity(db)).balance < txn.amountUsdc) {
        const moved = await leavePending(db, txn.id, TxStatus.FAILED, "Liquidity pool could not cover this deposit.");
        return moved ? "processed" : ignore(event, `status is ${txn.status}`);
      }
      if (!(await leavePending(db, txn.id, TxStatus.COMPLETED))) return ignore(event, `status is ${txn.status}`);
      await postEntries(db, txn.id, depositCompletedEntries(txn));
      return "processed";
    }
    case "payout.succeeded": {
      if (txn.type !== TxType.WITHDRAWAL) return ignore(event, "not a withdrawal");
      if (!(await leavePending(db, txn.id, TxStatus.COMPLETED))) return ignore(event, `status is ${txn.status}`);
      await postEntries(db, txn.id, withdrawalSettledEntries(txn));
      return "processed";
    }
    case "payout.failed": {
      if (txn.type !== TxType.WITHDRAWAL) return ignore(event, "not a withdrawal");
      const reason = event.data.reason ?? "Payout failed at the bank.";
      if (!(await leavePending(db, txn.id, TxStatus.FAILED, reason))) return ignore(event, `status is ${txn.status}`);
      await postEntries(db, txn.id, withdrawalReleasedEntries(txn));
      return "processed";
    }
  }
}

/**
 * Records the event and applies it, all in one database transaction. If the
 * eventId was seen before, the insert hits the unique constraint, the whole
 * transaction rolls back, and we report a harmless duplicate.
 */
export async function handlePspEvent(event: PspEvent): Promise<WebhookOutcome> {
  try {
    return await prisma.$transaction(async (db) => {
      await db.webhookEvent.create({ data: { eventId: event.eventId, type: event.type, payload: event } });
      const txn = await db.transaction.findUnique({ where: { id: event.data.transactionId } });
      if (!txn) return ignore(event, "unknown transaction");
      return applyEvent(db, event, txn);
    });
  } catch (error) {
    if (isUniqueViolation(error, "eventId")) return "duplicate";
    throw error;
  }
}
