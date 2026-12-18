import { createHash } from "node:crypto";
import type { Transaction } from "@prisma/client";
import { AppError, isUniqueViolation } from "./errors";
import type { Db } from "./ledger";

/**
 * sha256 of the normalised request. Callers build `fields` from the *parsed*
 * values (e.g. amountIdr as a canonical digit string) so that "1600000" and
 * " 1600000 " count as the same request. Keys are sorted for a stable hash.
 */
export function hashRequest(fields: Record<string, string>): string {
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(fields).sort()));
  return createHash("sha256").update(canonical).digest("hex");
}

/** Same key + same body -> the original transaction. Same key + different body -> 409. */
function replayOrConflict(existing: Transaction, requestHash: string): Transaction {
  if (existing.requestHash !== requestHash) {
    throw new AppError(409, "IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used with a different request.");
  }
  return existing;
}

export type IdempotentResult = { transaction: Transaction; created: boolean };

/**
 * Runs `create` once per idempotency key.
 *
 * The first lookup handles the common retry. The unique constraint on
 * idempotencyKey handles the race where two identical requests arrive at the
 * same moment: both pass the lookup, one insert wins, the other gets P2002 and
 * we return the winner's row instead of an error.
 */
export async function runIdempotent(
  db: Db,
  idempotencyKey: string,
  requestHash: string,
  create: () => Promise<Transaction>,
): Promise<IdempotentResult> {
  const existing = await db.transaction.findUnique({ where: { idempotencyKey } });
  if (existing) return { transaction: replayOrConflict(existing, requestHash), created: false };

  try {
    return { transaction: await create(), created: true };
  } catch (error) {
    if (!isUniqueViolation(error, "idempotencyKey")) throw error;
    const winner = await db.transaction.findUniqueOrThrow({ where: { idempotencyKey } });
    return { transaction: replayOrConflict(winner, requestHash), created: false };
  }
}
