// The ledger entries for each step of each flow, one function per table in CLAUDE.md.
// Each reads amounts from the stored Transaction (rate already locked), never live data.
import type { Transaction } from "@prisma/client";
import { SYSTEM_ACCOUNTS as SYS, userUsdcAccountCode } from "./accounts";
import type { EntryInput } from "./ledger";

type TxAmounts = Pick<Transaction, "userId" | "amountIdr" | "amountUsdc" | "feeUsdc">;

/** One-off: move issued USDC into the on-chain liquidity pool. */
export function poolFundingEntries(amountUsdc: bigint): EntryInput[] {
  return [
    { accountCode: SYS.treasuryUsdc, amount: -amountUsdc },
    { accountCode: SYS.poolUsdc, amount: amountUsdc },
  ];
}

/** Deposit settled: IDR comes in from the world, USDC leaves the pool to the user (minus fee). */
export function depositCompletedEntries(tx: TxAmounts): EntryInput[] {
  return [
    { accountCode: SYS.worldIdr, amount: -tx.amountIdr },
    { accountCode: SYS.treasuryIdr, amount: tx.amountIdr },
    { accountCode: SYS.poolUsdc, amount: -tx.amountUsdc },
    { accountCode: userUsdcAccountCode(tx.userId), amount: tx.amountUsdc - tx.feeUsdc },
    { accountCode: SYS.feesUsdc, amount: tx.feeUsdc },
  ];
}

/** Withdrawal requested: move the user's USDC onto hold so it can't be spent twice. */
export function withdrawalHoldEntries(tx: TxAmounts): EntryInput[] {
  return [
    { accountCode: userUsdcAccountCode(tx.userId), amount: -tx.amountUsdc },
    { accountCode: SYS.pendingPayoutUsdc, amount: tx.amountUsdc },
  ];
}

/** Payout succeeded: return the net USDC to the pool, keep the fee, pay IDR out to the world. */
export function withdrawalSettledEntries(tx: TxAmounts): EntryInput[] {
  return [
    { accountCode: SYS.pendingPayoutUsdc, amount: -tx.amountUsdc },
    { accountCode: SYS.poolUsdc, amount: tx.amountUsdc - tx.feeUsdc },
    { accountCode: SYS.feesUsdc, amount: tx.feeUsdc },
    { accountCode: SYS.treasuryIdr, amount: -tx.amountIdr },
    { accountCode: SYS.worldIdr, amount: tx.amountIdr },
  ];
}

/** Payout failed: release the hold back to the user. Nothing else moved. */
export function withdrawalReleasedEntries(tx: TxAmounts): EntryInput[] {
  return [
    { accountCode: SYS.pendingPayoutUsdc, amount: -tx.amountUsdc },
    { accountCode: userUsdcAccountCode(tx.userId), amount: tx.amountUsdc },
  ];
}
