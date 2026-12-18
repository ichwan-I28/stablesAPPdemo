"use client";

import { useState } from "react";
import { formatIdr, formatUsdc, groupIdr, parseIdr, quoteDeposit } from "@/lib/money";
import { api } from "./api";
import type { Notify } from "./Toasts";
import styles from "./Rail.module.css";

const MIN_IDR = 10_000n; // mirrors MIN_DEPOSIT_IDR on the server, for an early hint only
// Rp1.830.000.000 at 18,200 is just over 100,000 USDC to the user.
const PRESETS = [1_600_000n, 182_000_000n, 1_830_000_000n];

type Props = { rate: bigint | null; poolAvailable: bigint | null; onDone: () => Promise<void>; notify: Notify };

export function DepositForm({ rate, poolAvailable, onDone, notify }: Props) {
  const [digits, setDigits] = useState("1600000");
  const [busy, setBusy] = useState(false);

  const amount = digits ? parseIdr(digits) : 0n;
  const quote = rate && amount > 0n ? quoteDeposit(amount, rate) : null;
  const tooSmall = amount > 0n && amount < MIN_IDR;
  const overPool = quote !== null && poolAvailable !== null && quote.grossUsdc > poolAvailable;

  async function submit() {
    setBusy(true);
    try {
      await api.deposit(digits);
      notify(`Deposit of ${formatIdr(amount)} created. Waiting for the bank transfer.`, "info");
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
        <span className={styles.fieldLabel}>You send</span>
        <span className={styles.inputBox}>
          <span className={styles.affix}>Rp</span>
          <input
            className={styles.input}
            inputMode="numeric"
            value={digits ? groupIdr(BigInt(digits)) : ""}
            onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 10))}
            placeholder="0"
            aria-label="Deposit amount in rupiah"
          />
          <span className={styles.affix}>IDR</span>
        </span>
      </label>
      <div className={styles.chips}>
        {PRESETS.map((p) => (
          <button key={p.toString()} type="button" className={styles.chip} onClick={() => setDigits(p.toString())}>
            {formatIdr(p)}
          </button>
        ))}
      </div>

      <div className={styles.quote}>
        <div className={styles.quoteMain}>
          <span>You receive</span>
          <strong>{quote ? formatUsdc(quote.netUsdc) : "0.00"} USDC</strong>
        </div>
        <div className={styles.quoteRow}>
          <span>Converted</span>
          <b>{quote ? formatUsdc(quote.grossUsdc) : "0.00"} USDC</b>
        </div>
        <div className={styles.quoteRow}>
          <span>Fee (0.5%)</span>
          <b>{quote ? `−${formatUsdc(quote.feeUsdc)}` : "0.00"} USDC</b>
        </div>
        <div className={styles.quoteRow}>
          <span>Rate</span>
          <b>1 USDC = {rate ? formatIdr(rate) : "—"}</b>
        </div>
        <div className={styles.quoteRow}>
          <span>Pool free</span>
          <b>{poolAvailable !== null ? formatUsdc(poolAvailable, 0, 0) : "—"} USDC</b>
        </div>
      </div>

      {tooSmall && <p className={styles.hint}>Minimum deposit is {formatIdr(MIN_IDR)}.</p>}
      {overPool && <p className={styles.hint}>Exceeds the pool’s free liquidity.</p>}

      <button
        className={`${styles.submit} ${styles.submitIn}`}
        disabled={!quote || tooSmall || overPool || busy}
        onClick={submit}
      >
        {busy ? "Creating…" : "Create deposit"}
      </button>
    </div>
  );
}
