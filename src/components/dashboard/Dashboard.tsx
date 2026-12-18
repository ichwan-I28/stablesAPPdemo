"use client";

import { useEffect, useState } from "react";
import { formatIdr, formatUsdc, usdcToChartNumber } from "@/lib/money";
import type { RangeKey } from "./api";
import { ChartPanel } from "./ChartPanel";
import { FlowsChart, FlowsLegend } from "./chart/FlowsChart";
import { LevelChart } from "./chart/LevelChart";
import { RANGE_SPAN_MS, bucketLabel, timeAgo } from "./format";
import { HealthPanel } from "./HealthPanel";
import { Kpis } from "./Kpis";
import { LedgerTable } from "./LedgerTable";
import { LiveFlow } from "./LiveFlow";
import { OrderTicket } from "./OrderTicket";
import { PendingQueue } from "./PendingQueue";
import { RailPanel } from "./RailPanel";
import { Toasts, useToasts } from "./Toasts";
import { useDashboard } from "./useDashboard";
import panel from "./Panel.module.css";
import styles from "./Dashboard.module.css";

const RANGES: { key: RangeKey; label: string }[] = [
  { key: "24h", label: "24H" },
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
];

/** Re-render once a second so "12s ago" labels stay fresh. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function Dashboard() {
  const [range, setRange] = useState<RangeKey>("30d");
  const { data, refreshing, loadError, pulses, refresh } = useDashboard(range);
  const { toasts, notify } = useToasts();
  const now = useNow();

  const rate = data ? BigInt(data.me.rateIdrPerUsdc) : null;
  const balance = data ? BigInt(data.me.balanceUsdc) : null;
  const buckets = data?.series.buckets ?? [];
  const stride = data?.series.stride ?? "1 day";
  const xLabels = buckets.map((b) => bucketLabel(b.bucket, stride));
  const since = now - RANGE_SPAN_MS[range];
  const inRange = (data?.transactions ?? []).filter(
    (t) => t.type !== "POOL_FUNDING" && new Date(t.createdAt).getTime() >= since,
  );
  const pending = (data?.transactions ?? []).filter((t) => t.status === "PENDING");

  return (
    <div className={styles.app}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <svg viewBox="0 0 24 24" className={styles.logo} aria-hidden>
            <path d="M3 9c3-3.5 6-3.5 9 0s6 3.5 9 0" />
            <path d="M3 15c3-3.5 6-3.5 9 0s6 3.5 9 0" />
          </svg>
          <span className={styles.wordmark}>arus</span>
          <span className={styles.product}>Rails analytics</span>
        </div>
        <nav className={styles.nav} aria-label="Sections">
          <a href="#overview">Overview</a>
          <a href="#flows">Flows</a>
          <a href="#liquidity">Liquidity</a>
          <a href="#ledger">Transfers</a>
          <a href="/api/reconcile" target="_blank" rel="noreferrer">
            API
          </a>
        </nav>
        <div className={styles.status}>
          <span className={styles.live}>
            <span className={styles.liveDot} />
            {data ? `Live · ${timeAgo(data.loadedAt, now)}` : "Connecting…"}
          </span>
          <span className={`${styles.chip} ${styles.rateChip}`}>
            <span className={styles.chipLabel}>USDC/IDR</span>
            {rate ? formatIdr(rate).replace("Rp", "") : "…"}
          </span>
          <span className={styles.chip}>
            <span className={styles.chipLabel}>Wallet</span>
            {balance !== null ? formatUsdc(balance, 2, 2) : "…"}
          </span>
          <span className={styles.demo}>Demo</span>
        </div>
      </header>

      {loadError && (
        <div className={styles.error}>
          Can’t reach the API: {loadError} Is Postgres running (<code>docker compose up -d</code>)?
        </div>
      )}

      <div className={styles.layout}>
        <main className={styles.main} id="overview">
          <div className={styles.pageHead}>
            <div>
              <h1 className={styles.h1}>IDR ⇄ USDC rail</h1>
              <p className={styles.lede}>
                Fiat on/off-ramp settled against a 250,000 USDC liquidity pool. Every figure is computed from a
                double-entry ledger in Postgres.
              </p>
            </div>
            <div className={styles.filters}>
              <span className={styles.filterLabel}>Range</span>
              <div className={panel.tabs} role="tablist" aria-label="Time range">
                {RANGES.map((r) => (
                  <button
                    key={r.key}
                    role="tab"
                    aria-selected={range === r.key}
                    className={`${panel.tab} ${range === r.key ? panel.tabActive : ""}`}
                    onClick={() => setRange(r.key)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {data && (
            <>
              <div className={refreshing ? panel.refreshing : undefined}>
                <Kpis data={data} range={range} />
              </div>

              <ChartPanel
                id="flows"
                title="Net flows"
                subtitle={`IDR in and out per ${stride.replace(/^1 /, "")}, settled transfers only`}
                legend={<FlowsLegend />}
                refreshing={refreshing}
                sql={data.series.sql}
                chart={<FlowsChart buckets={buckets} stride={stride} />}
                table={
                  <div className={panel.tableWrap}>
                    <table className={panel.table}>
                      <thead>
                        <tr>
                          <th>Period</th>
                          <th className={panel.num}>Inflow</th>
                          <th className={panel.num}>Outflow</th>
                          <th className={panel.num}>Deposits</th>
                          <th className={panel.num}>Payouts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {buckets.map((b, i) => (
                          <tr key={b.bucket}>
                            <td>{xLabels[i]}</td>
                            <td className={panel.num}>{formatIdr(BigInt(b.inflowIdr))}</td>
                            <td className={panel.num}>{formatIdr(BigInt(b.outflowIdr))}</td>
                            <td className={panel.num}>{b.deposits}</td>
                            <td className={panel.num}>{b.withdrawals}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                }
              />

              <div className={styles.twoUp} id="liquidity">
                <ChartPanel
                  title="Pool liquidity"
                  subtitle="USDC held in the on-chain pool at the end of each period"
                  refreshing={refreshing}
                  sql={data.series.sql}
                  chart={
                    <LevelChart
                      values={buckets.map((b) => usdcToChartNumber(BigInt(b.poolUsdc)))}
                      exact={buckets.map((b) => `${formatUsdc(BigInt(b.poolUsdc), 0, 0)} USDC`)}
                      xLabels={xLabels}
                      tooltipLabels={xLabels}
                      color="var(--pool)"
                      seriesName="Pool"
                      reference={{
                        value: usdcToChartNumber(BigInt(data.recon.pool.capacity)),
                        label: `Capacity ${formatUsdc(BigInt(data.recon.pool.capacity), 0, 0)}`,
                      }}
                    />
                  }
                  table={
                    <LevelTable
                      labels={xLabels}
                      values={buckets.map((b) => `${formatUsdc(BigInt(b.poolUsdc), 2, 2)} USDC`)}
                      name="Pool balance"
                    />
                  }
                />
                <ChartPanel
                  title="USDC supply"
                  subtitle="Issued USDC outside the pool: wallets, fees and holds"
                  refreshing={refreshing}
                  sql={data.series.sql}
                  chart={
                    <LevelChart
                      values={buckets.map((b) => usdcToChartNumber(BigInt(b.supplyUsdc)))}
                      exact={buckets.map((b) => `${formatUsdc(BigInt(b.supplyUsdc), 0, 0)} USDC`)}
                      xLabels={xLabels}
                      tooltipLabels={xLabels}
                      color="var(--supply)"
                      seriesName="Supply"
                    />
                  }
                  table={
                    <LevelTable
                      labels={xLabels}
                      values={buckets.map((b) => `${formatUsdc(BigInt(b.supplyUsdc), 2, 2)} USDC`)}
                      name="Supply"
                    />
                  }
                />
              </div>

              <LedgerTable transactions={inRange} now={now} refreshing={refreshing} />
            </>
          )}
        </main>

        <aside className={styles.rail} aria-label="Operations">
          <RailPanel title="Live flow" aside={<span className={styles.railHint}>animates on settlement</span>}>
            <LiveFlow pulses={pulses} />
          </RailPanel>
          <OrderTicket
            rate={rate}
            balance={balance}
            poolAvailable={data ? BigInt(data.recon.pool.available) : null}
            onDone={refresh}
            notify={notify}
          />
          <PendingQueue pending={pending} now={now} onDone={refresh} notify={notify} />
          {data && <HealthPanel recon={data.recon} now={now} />}
        </aside>
      </div>

      <footer className={styles.footer}>
        Arus Rails is a portfolio demo. No real money, banks or blockchains are involved; the payment provider is
        simulated. Lifetime: {data ? formatIdr(BigInt(data.recon.lifetimeInflowIdr)) : "…"} in,{" "}
        {data ? formatIdr(BigInt(data.recon.lifetimeOutflowIdr)) : "…"} out.
      </footer>

      <Toasts toasts={toasts} />
    </div>
  );
}

function LevelTable({ labels, values, name }: { labels: string[]; values: string[]; name: string }) {
  return (
    <div className={panel.tableWrap}>
      <table className={panel.table}>
        <thead>
          <tr>
            <th>Period</th>
            <th className={panel.num}>{name}</th>
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={`${l}-${i}`}>
              <td>{l}</td>
              <td className={panel.num}>{values[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

