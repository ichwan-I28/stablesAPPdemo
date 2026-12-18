"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type FlowSeriesView,
  type MeView,
  type RangeKey,
  type ReconcileView,
  type TransactionView,
} from "./api";

export type DashboardData = {
  me: MeView;
  transactions: TransactionView[];
  recon: ReconcileView;
  series: FlowSeriesView;
  loadedAt: number;
};
export type Pulse = { key: string; direction: "in" | "out" };

const POLL_MS = 5000;
const PULSE_MS = 2200;

/**
 * Loads everything the page shows for the selected range and refreshes it on an
 * interval. While a new range loads, the old data stays on screen (marked
 * `refreshing`) so charts never flash empty. Emits a "pulse" whenever a
 * transaction completes, so the live-flow diagram can animate it.
 */
export function useDashboard(range: RangeKey) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const lastStatuses = useRef<Map<string, string> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [me, { transactions }, recon, series] = await Promise.all([
        api.me(),
        api.transactions(),
        api.reconcile(),
        api.flows(range),
      ]);

      const previous = lastStatuses.current;
      if (previous) {
        const fresh: Pulse[] = transactions
          .filter((t) => t.status === "COMPLETED" && previous.get(t.id) === "PENDING")
          .map((t) => ({ key: `${t.id}-${Date.now()}`, direction: t.type === "DEPOSIT" ? "in" : "out" }));
        if (fresh.length) {
          setPulses((p) => [...p, ...fresh]);
          setTimeout(() => setPulses((p) => p.filter((x) => !fresh.includes(x))), PULSE_MS);
        }
      }
      lastStatuses.current = new Map(transactions.map((t) => [t.id, t.status]));

      setData({ me, transactions, recon, series, loadedAt: Date.now() });
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load data.");
    } finally {
      setRefreshing(false);
    }
  }, [range]);

  useEffect(() => {
    setRefreshing(true);
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { data, refreshing, loadError, pulses, refresh };
}
