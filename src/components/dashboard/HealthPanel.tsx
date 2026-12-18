import { formatIdr, formatUsdc } from "@/lib/money";
import type { ReconcileView } from "./api";
import { timeAgo } from "./format";
import { RailPanel } from "./RailPanel";
import styles from "./Rail.module.css";

/** Reconciliation at a glance. Status always pairs a word with the color. */
export function HealthPanel({ recon, now }: { recon: ReconcileView; now: number }) {
  const unbalanced = recon.unbalancedTransactions.length;
  const stuck = recon.stuckPayouts.length;
  return (
    <RailPanel
      id="treasury"
      title="Treasury health"
      aside={
        <span className={`${styles.status} ${unbalanced === 0 ? styles.good : styles.bad}`}>
          <span className={styles.statusDot} />
          {unbalanced === 0 ? "Ledger balanced" : `${unbalanced} unbalanced`}
        </span>
      }
    >
      <dl className={styles.healthList}>
        <div>
          <dt>Backing ratio</dt>
          <dd>{recon.backingRatio ?? "n/a"}</dd>
        </div>
        <div>
          <dt>IDR reserves</dt>
          <dd>{formatIdr(BigInt(recon.idrReserves))}</dd>
        </div>
        <div>
          <dt>Pool balance</dt>
          <dd>{formatUsdc(BigInt(recon.pool.balance), 2, 2)} USDC</dd>
        </div>
        <div>
          <dt>Reserved by pending deposits</dt>
          <dd>{formatUsdc(BigInt(recon.pool.reserved), 2, 2)} USDC</dd>
        </div>
        <div>
          <dt>On hold for payouts</dt>
          <dd>{formatUsdc(BigInt(recon.pendingPayoutUsdc), 2, 2)} USDC</dd>
        </div>
        <div>
          <dt>Fee revenue (all time)</dt>
          <dd>{formatUsdc(BigInt(recon.feeRevenueUsdc), 2, 2)} USDC</dd>
        </div>
        <div>
          <dt>Stuck payouts (&gt;10 min)</dt>
          <dd className={stuck > 0 ? styles.warn : undefined}>{stuck > 0 ? `${stuck} need review` : "None"}</dd>
        </div>
        <div>
          <dt>Last reconciled</dt>
          <dd>
            {timeAgo(recon.checkedAt, now)} ·{" "}
            <a href="/api/reconcile" target="_blank" rel="noreferrer">
              JSON
            </a>
          </dd>
        </div>
      </dl>
    </RailPanel>
  );
}
