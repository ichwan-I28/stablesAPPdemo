"use client";

import { useState } from "react";
import { DepositForm } from "./DepositForm";
import { RailPanel } from "./RailPanel";
import type { Notify } from "./Toasts";
import { WithdrawForm } from "./WithdrawForm";
import styles from "./Panel.module.css";

type Props = {
  rate: bigint | null;
  balance: bigint | null;
  poolAvailable: bigint | null;
  onDone: () => Promise<void>;
  notify: Notify;
};

/** One "ticket" with two sides, like a trading widget: put money in, take money out. */
export function OrderTicket({ rate, balance, poolAvailable, onDone, notify }: Props) {
  const [side, setSide] = useState<"deposit" | "withdraw">("deposit");
  return (
    <RailPanel
      id="simulate"
      title="Simulate a transfer"
      aside={
        <div className={styles.tabs} role="tablist" aria-label="Transfer direction">
          {(["deposit", "withdraw"] as const).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={side === s}
              className={`${styles.tab} ${side === s ? styles.tabActive : ""}`}
              onClick={() => setSide(s)}
            >
              {s === "deposit" ? "Deposit" : "Withdraw"}
            </button>
          ))}
        </div>
      }
    >
      {side === "deposit" ? (
        <DepositForm rate={rate} poolAvailable={poolAvailable} onDone={onDone} notify={notify} />
      ) : (
        <WithdrawForm rate={rate} balance={balance} onDone={onDone} notify={notify} />
      )}
    </RailPanel>
  );
}
