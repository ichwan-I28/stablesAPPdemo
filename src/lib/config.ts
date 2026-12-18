import { AppError } from "./errors";

/** Current demo FX rate (IDR per 1 USDC). Read once per transaction, then locked on it. */
export function getCurrentRate(): bigint {
  const raw = process.env.FX_RATE_IDR_PER_USDC ?? "16000";
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new AppError(500, "BAD_CONFIG", "FX_RATE_IDR_PER_USDC must be a positive integer.");
  }
  return BigInt(raw);
}

export function getWebhookSecret(): string {
  const secret = process.env.PSP_WEBHOOK_SECRET;
  if (!secret) throw new AppError(500, "BAD_CONFIG", "PSP_WEBHOOK_SECRET is not set.");
  return secret;
}
