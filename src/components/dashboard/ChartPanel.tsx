"use client";

import { useState, type ReactNode } from "react";
import { SqlView } from "./SqlView";
import styles from "./Panel.module.css";

type View = "chart" | "table" | "sql";

type Props = {
  id?: string;
  title: string;
  subtitle: string;
  legend?: ReactNode;
  chart: ReactNode;
  table: ReactNode;
  sql: string;
  refreshing?: boolean;
};

/** A dashboard panel whose chart can also be read as a table, or as the SQL behind it. */
export function ChartPanel({ id, title, subtitle, legend, chart, table, sql, refreshing }: Props) {
  const [view, setView] = useState<View>("chart");
  return (
    <section id={id} className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>{title}</h2>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
        <div className={styles.tabs} role="tablist" aria-label={`${title} view`}>
          {(["chart", "table", "sql"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              className={`${styles.tab} ${view === v ? styles.tabActive : ""}`}
              onClick={() => setView(v)}
            >
              {v === "sql" ? "SQL" : v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </header>
      {legend && view === "chart" && <div className={styles.legendRow}>{legend}</div>}
      <div className={`${styles.body} ${refreshing ? styles.refreshing : ""}`}>
        {view === "chart" ? chart : view === "table" ? table : <SqlView sql={sql} />}
      </div>
    </section>
  );
}
