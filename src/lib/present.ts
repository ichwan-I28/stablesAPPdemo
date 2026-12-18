import type { Transaction } from "@prisma/client";

/** What clients may see of a transaction: the idempotency key and request hash stay internal. */
export function presentTransaction<T extends Transaction>(txn: T): Omit<T, "requestHash" | "idempotencyKey"> {
  const { requestHash: _hash, idempotencyKey: _key, ...visible } = txn;
  return visible;
}
