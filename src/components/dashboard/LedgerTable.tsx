"use client";

import { Fragment, useState } from "react";
import { DEMO_USER_ID, userUsdcAccountCode } from "@/lib/accounts";
import { formatIdr, formatUsdc } from "@/lib/money";
import type { TransactionView } from "./api";
import { formatAmount, fullTime, groupDigits, shortId, timeAgo } from "./format";
import panel from "./Panel.module.css";
import styles from "./Ledger.module.css";

type Filter = "all" | "in" | "out" | "failed";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "in", label: "Inflow" },
  { key: "out", label: "Outflow" },
  { key: "failed", label: "Failed" },
];
const PAGE = 15;

function matches(t: TransactionView, f: Filter) {
  if (f === "in") return t.type === "DEPOSIT";
  if (f === "out") return t.type === "WITHDRAWAL";
  if (f === "failed") return t.status === "FAILED";
  return true;
}

/** Where the money came from and went to, in ledger account terms. */
function Route({ t }: { t: TransactionView }) {
  const wallet = userUsdcAccountCode(DEMO_USER_ID); // the demo has one user
  const bank = t.type === "DEPOSIT" ? `VA ${groupDigits(t.virtualAccount ?? "").slice(0, 9)}…` : `Bank ${t.bankAccount}`;
  const [from, to] = t.type === "DEPOSIT" ? [bank, wallet] : [wallet, bank];
  return (
    <span className={styles.route}>
      <span className={panel.mono}>{from}</span>
      <span className={styles.arrow}>→</span>
      <span className={panel.mono}>{to}</span>
    </span>
  );
}

function Detail({ t }: { t: TransactionView }) {
  return (
    <div className={styles.detailInner}>
      <dl className={styles.facts}>
        <div>
          <dt>Transaction</dt>
          <dd className={panel.mono}>{t.id}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{fullTime(t.createdAt)}</dd>
        </div>
        <div>
          <dt>Rate (locked)</dt>
          <dd>1 USDC = {formatIdr(BigInt(t.rateIdrPerUsdc))}</dd>
        </div>
        <div>
          <dt>Gross / fee</dt>
          <dd>
            {formatUsdc(BigInt(t.amountUsdc))} / {formatUsdc(BigInt(t.feeUsdc))} USDC
          </dd>
        </div>
      </dl>
      <div>
        {t.failureReason && <p className={styles.failure}>{t.failureReason}</p>}
        {t.entries.length === 0 ? (
          <p className={panel.muted} style={{ margin: 0, fontSize: 12 }}>
            No ledger entries: no money moved for this transaction.
          </p>
        ) : (
          <table className={styles.entries}>
            <thead>
              <tr>
                <th>Account</th>
                <th className={panel.num}>Debit / credit</th>
              </tr>
            </thead>
            <tbody>
              {t.entries.map((e) => (
                <tr key={e.id}>
                  <td className={panel.mono}>{e.account.code}</td>
                  <td className={`${panel.num} ${e.amount.startsWith("-") ? styles.neg : styles.pos}`}>
                    {formatAmount(e.amount, e.account.currency, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function LedgerTable({ transactions, now, refreshing }: { transactions: TransactionView[]; now: number; refreshing: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  const rows = transactions.filter((t) => matches(t, filter));

  return (
    <section id="ledger" className={panel.panel}>
      <header className={panel.header}>
        <div className={panel.titleBlock}>
          <h2 className={panel.title}>Transfers</h2>
          <p className={panel.subtitle}>Every deposit and payout in the selected range, with its double-entry postings</p>
        </div>
        <div className={styles.toolbar}>
          <span className={styles.count}>{rows.length} transfers</span>
          <div className={panel.tabs} role="tablist" aria-label="Filter transfers">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                role="tab"
                aria-selected={filter === f.key}
                className={`${panel.tab} ${filter === f.key ? panel.tabActive : ""}`}
                onClick={() => {
                  setFilter(f.key);
                  setShown(PAGE);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className={`${panel.body} ${refreshing ? panel.refreshing : ""}`}>
        <div className={panel.tableWrap} style={{ maxHeight: "none" }}>
          <table className={panel.table}>
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>From → to</th>
                <th className={panel.num}>IDR</th>
                <th className={panel.num}>USDC</th>
                <th>Status</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className={styles.emptyRow}>
                    No transfers in this range.
                  </td>
                </tr>
              )}
              {rows.slice(0, shown).map((t) => {
                const isOpen = open === t.id;
                const usdc = BigInt(t.amountUsdc); // gross: converted before the 0.5% fee
                return (
                  <Fragment key={t.id}>
                    <tr
                      className={`${styles.row} ${isOpen ? styles.rowOpen : ""}`}
                      onClick={() => setOpen(isOpen ? null : t.id)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(isOpen ? null : t.id)}
                      tabIndex={0}
                      aria-expanded={isOpen}
                    >
                      <td className={panel.muted} title={fullTime(t.createdAt)}>
                        {timeAgo(t.createdAt, now)}
                      </td>
                      <td>
                        <span className={styles.type}>
                          <span
                            className={styles.typeDot}
                            style={{ background: t.type === "DEPOSIT" ? "var(--in)" : "var(--out)" }}
                          />
                          {t.type === "DEPOSIT" ? "Inflow" : "Outflow"}
                        </span>
                      </td>
                      <td>
                        <Route t={t} />
                      </td>
                      <td className={panel.num}>{formatIdr(BigInt(t.amountIdr))}</td>
                      <td className={panel.num}>{formatUsdc(usdc, 2, 2)}</td>
                      <td>
                        <span className={`${styles.badge} ${styles[t.status.toLowerCase()]}`}>
                          {t.status[0] + t.status.slice(1).toLowerCase()}
                        </span>
                      </td>
                      <td className={`${panel.mono} ${panel.muted}`}>{shortId(t.id)}</td>
                    </tr>
                    {isOpen && (
                      <tr className={styles.detail}>
                        <td colSpan={7}>
                          <Detail t={t} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > shown && (
          <button className={styles.more} onClick={() => setShown((n) => n + PAGE)}>
            Show {Math.min(PAGE, rows.length - shown)} more
          </button>
        )}
      </div>
    </section>
  );
}
