// Ledger account codes. Every place that needs an account looks it up by one of
// these codes, so a typo becomes a compile error instead of a missing account.

export const SYSTEM_ACCOUNTS = {
  worldIdr: "world:IDR", // the outside banking system
  treasuryIdr: "treasury:IDR", // IDR reserves held by the platform
  treasuryUsdc: "treasury:USDC", // issuer; negative balance = USDC in circulation
  feesUsdc: "fees:USDC", // fee revenue
  pendingPayoutUsdc: "pending_payout:USDC", // funds on hold during a payout
} as const;

export function userUsdcAccountCode(userId: string): string {
  return `user:${userId}:USDC`;
}

// The app has no auth: there is exactly one seeded user. A fixed id keeps the
// seed re-runnable and lets the API find the user without a login.
export const DEMO_USER_ID = "demo_user";
