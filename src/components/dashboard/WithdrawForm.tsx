"use client";

import { useState } from "react";
import { MoneyParseError, formatIdr, formatUsdc, parseUsdc, quoteWithdrawal, toPlainUsdc } from "@/lib/money";
import { api } from "./api";
import type { Notify } from "./Toasts";
import styles from "./Rail.module.css";

const MIN_USDC = 1_000_000n; // mirrors MIN_WITHDRAWAL_USDC on the server, for an early hint only

type Props = { rate: bigint | null; balance: bigint | null; onDone: () => Promise<void>; notify: Notify };

/** Parse while the user types; an unfinished or invalid value is just "no amount yet". */
function tryParseUsdc(text: string): bigint | null {
  try {
    return text ? parseUsdc(text) : null;
  } catch (error) {
    if (error instanceof MoneyParseError) return null;
    throw error;
  }
}

export function WithdrawForm({ rate, balance, onDone, notify }: Props) {
  const [text, setText] = useState("");
  const [bankAccount, setBankAccount] = useState("1234567890");
  const [busy, setBusy] = useState(false);

  const amount = tryParseUsdc(text);
  const quote = rate && amount && amount > 0n ? quoteWithdrawal(amount, rate) : null;
  const insufficient = amount !== null && balance !== null && amount > balance;
  const tooSmall = amount !== null && amount > 0n && amount < MIN_USDC;
  const bankValid = /^\d{6,20}$/.test(bankAccount);

  async function submit() {
    setBusy(true);
    try {
      await api.withdraw(text, bankAccount);
      notify(`${formatUsdc(amount ?? 0n)} USDC is on hold while the bank pays out.`, "info");
      setText("");
      await onDone();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Something went wrong.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.form}>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>
          You redeem
          {balance !== null && (
            <button type="button" className={styles.max} onClick={() => setText(toPlainUsdc(balance))}>
              Max {formatUsdc(balance, 2, 2)}
            </button>
          )}
        </span>
        <span className={styles.inputBox}>
          <input
            className={styles.input}
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, "").slice(0, 16))}
            placeholder="0.00"
            aria-label="Withdrawal amount in USDC"
          />
          <span className={styles.affix}>USDC</span>
        </span>
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>To bank account (Demo Bank)</span>
        <span className={styles.inputBox}>
          <input
            className={`${styles.input} ${styles.inputMono}`}
            inputMode="numeric"
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, "").slice(0, 20))}
            aria-label="Bank account number"
          />
        </span>
      </label>

      <div className={styles.quote}>
        <div className={styles.quoteMain}>
          <span>Bank receives</span>
          <strong>{quote ? formatIdr(quote.payoutIdr) : "Rp0"}</strong>
        </div>
        <div className={styles.quoteRow}>
          <span>Fee (0.5%)</span>
          <b>{quote ? `−${formatUsdc(quote.feeUsdc)}` : "0.00"} USDC</b>
        </div>
        <div className={styles.quoteRow}>
          <span>Back to pool</span>
          <b>{quote ? formatUsdc(quote.netUsdc) : "0.00"} USDC</b>
        </div>
        <div className={styles.quoteRow}>
          <span>Rate</span>
          <b>1 USDC = {rate ? formatIdr(rate) : "—"}</b>
        </div>
      </div>

      {text && amount === null && <p className={styles.hint}>Use a number with up to 6 decimals.</p>}
      {insufficient && <p className={styles.hint}>That’s more than your balance.</p>}
      {tooSmall && <p className={styles.hint}>Minimum withdrawal is 1 USDC.</p>}
      {!bankValid && <p className={styles.hint}>Bank account must be 6 to 20 digits.</p>}

      <button
        className={`${styles.submit} ${styles.submitOut}`}
        disabled={!quote || insufficient || tooSmall || !bankValid || busy}
        onClick={submit}
      >
        {busy ? "Placing hold…" : "Withdraw"}
      </button>
    </div>
  );
}
