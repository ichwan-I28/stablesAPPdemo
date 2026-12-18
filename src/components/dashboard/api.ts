// Browser-side API client. Amounts arrive as strings; convert with BigInt() before
// handing them to money.ts. Never parseFloat an amount.

export type TxType = "DEPOSIT" | "WITHDRAWAL" | "POOL_FUNDING";
export type TxStatus = "PENDING" | "COMPLETED" | "FAILED";
export type RangeKey = "24h" | "7d" | "30d" | "90d";

export type LedgerEntryView = {
  id: string;
  amount: string;
  account: { code: string; currency: "IDR" | "USDC" };
};

export type TransactionView = {
  id: string;
  type: TxType;
  status: TxStatus;
  amountIdr: string;
  amountUsdc: string;
  feeUsdc: string;
  rateIdrPerUsdc: string;
  virtualAccount: string | null;
  bankAccount: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  entries: LedgerEntryView[];
};

export type MeView = {
  user: { id: string; name: string };
  balanceUsdc: string;
  rateIdrPerUsdc: string;
  feeBps: string;
};

export type ReconcileView = {
  unbalancedTransactions: { transactionId: string; currency: string; total: string }[];
  usdcInCirculation: string;
  idrReserves: string;
  backingRatio: string | null;
  feeRevenueUsdc: string;
  pendingPayoutUsdc: string;
  stuckPayouts: { id: string; amountUsdc: string; createdAt: string }[];
  pool: { balance: string; reserved: string; available: string; capacity: string };
  lifetimeInflowIdr: string;
  lifetimeOutflowIdr: string;
  checkedAt: string;
};

export type FlowBucketView = {
  bucket: string;
  inflowIdr: string;
  outflowIdr: string;
  feesUsdc: string;
  poolUsdc: string;
  supplyUsdc: string;
  deposits: number;
  withdrawals: number;
};

export type FlowSeriesView = { range: RangeKey; stride: string; buckets: FlowBucketView[]; sql: string };

export type SimulatedEvent = "payment.succeeded" | "payout.succeeded" | "payout.failed";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? `Request failed (${res.status}).`);
  return body as T;
}

function postJson<T>(path: string, body: unknown, idempotent = false): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  // A fresh key per form submission: a double-click or network retry of the
  // same submission would reuse it, a new submission gets a new one.
  if (idempotent) headers["Idempotency-Key"] = crypto.randomUUID();
  return request<T>(path, { method: "POST", headers, body: JSON.stringify(body) });
}

export const api = {
  me: () => request<MeView>("/api/me"),
  transactions: () => request<{ transactions: TransactionView[] }>("/api/transactions?limit=150"),
  reconcile: () => request<ReconcileView>("/api/reconcile"),
  flows: (range: RangeKey) => request<FlowSeriesView>(`/api/analytics/flows?range=${range}`),
  deposit: (amountIdr: string) =>
    postJson<{ transaction: TransactionView }>("/api/deposits", { amountIdr }, true),
  withdraw: (amountUsdc: string, bankAccount: string) =>
    postJson<{ transaction: TransactionView }>("/api/withdrawals", { amountUsdc, bankAccount }, true),
  simulate: (event: SimulatedEvent, body: { transactionId: string; amountIdr?: string }) =>
    postJson<{ delivery: { status: number; response: { outcome?: string } | null } }>(
      `/api/mock-psp/${event}`,
      body,
    ),
};
