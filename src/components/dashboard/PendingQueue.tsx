"use client";

import { useState } from "react";
import { formatIdr, formatUsdc } from "@/lib/money";
import { api, type TransactionView } from "./api";
import { groupDigits, timeAgo } from "./format";
import { RailPanel } from "./RailPanel";
import type { Notify } from "./Toasts";
import styles from "./Rail.module.css";

type Props = { pending: TransactionView[]; now: number; onDone: () => Promise<void>; notify: Notify };

/** Transfers waiting on the (simulated) PSP, with the buttons that play the PSP's part. */
export function PendingQueue({ pending, now, onDone, notify }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<string>, tone: "in" | "out" | "error") {
    setBusy(id);
    try {
      const message = await action();
      notify(message, tone);
      await onDone();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Something went wrong.", "error");
    } finally {
      setBusy(null);
    }
  }

  const pay = (t: TransactionView, wrong: boolean) =>
    run(
      t.id,
      async () => {
        // Rp1 can never match a real deposit (the minimum is Rp10.000), so it always mismatches.
        await api.simulate("payment.succeeded", { transactionId: t.id, amountIdr: wrong ? "1" : undefined });
        return wrong ? "Wrong amount paid: deposit failed, nothing posted." : "Payment received. USDC sent from the pool.";
      },
      wrong ? "error" : "in",
    );

  const settle = (t: TransactionView, ok: boolean) =>
    run(
      t.id,
      async () => {
        await api.simulate(ok ? "payout.succeeded" : "payout.failed", { transactionId: t.id });
        return ok ? `Payout of ${formatIdr(BigInt(t.amountIdr))} sent.` : "Payout failed. Hold released to the wallet.";
      },
      ok ? "out" : "error",
    );

  return (
    <RailPanel id="pending" title={`Pending · ${pending.length}`}>
      {pending.length === 0 ? (
        <p className={styles.empty}>Nothing waiting. Create a deposit or withdrawal above.</p>
      ) : (
        <div className={styles.queue}>
          {pending.map((t) =>
            t.type === "DEPOSIT" ? (
              <div key={t.id} className={styles.queueItem}>
                <div className={styles.queueTop}>
                  <span className={styles.queueAmount}>Deposit {formatIdr(BigInt(t.amountIdr))}</span>
                  <span className={styles.queueMeta}>{timeAgo(t.createdAt, now)}</span>
                </div>
                <span className={styles.queueMeta}>
                  VA {groupDigits(t.virtualAccount ?? "")} · reserves {formatUsdc(BigInt(t.amountUsdc), 2, 2)} USDC
                </span>
                <div className={styles.queueActions}>
                  <button className={styles.btn} disabled={busy !== null} onClick={() => pay(t, false)}>
                    {busy === t.id ? "Sending…" : "Simulate bank payment"}
                  </button>
                  <button className={styles.btnGhost} disabled={busy !== null} onClick={() => pay(t, true)}>
                    Wrong amount
                  </button>
                </div>
              </div>
            ) : (
              <div key={t.id} className={styles.queueItem}>
                <div className={styles.queueTop}>
                  <span className={styles.queueAmount}>
                    Payout {formatUsdc(BigInt(t.amountUsdc), 2, 2)} USDC → {formatIdr(BigInt(t.amountIdr))}
                  </span>
                  <span className={styles.queueMeta}>{timeAgo(t.createdAt, now)}</span>
                </div>
                <span className={styles.queueMeta}>On hold · to account {t.bankAccount}</span>
                <div className={styles.queueActions}>
                  <button className={styles.btn} disabled={busy !== null} onClick={() => settle(t, true)}>
                    {busy === t.id ? "Sending…" : "Simulate success"}
                  </button>
                  <button className={styles.btnGhost} disabled={busy !== null} onClick={() => settle(t, false)}>
                    Simulate failure
                  </button>
                </div>
              </div>
            ),
          )}
        </div>
      )}
    </RailPanel>
  );
}
