"use client";

import { useState } from "react";
import styles from "./Panel.module.css";

const KEYWORDS =
  /^(WITH|AS|SELECT|FROM|JOIN|LEFT|ON|WHERE|AND|OR|IN|GROUP|BY|ORDER|DESC|ASC|LIMIT|FILTER|OVER|LATERAL|TRUE|TIMESTAMP|AT|TIME|ZONE|COALESCE|SUM|COUNT|generate_series|date_bin|now)$/i;
const FUNCTIONS = /^(COALESCE|SUM|COUNT|generate_series|date_bin|now)$/i;

/**
 * Light syntax highlighting built from React text nodes (no innerHTML), so the
 * query text can never inject markup.
 */
function highlight(sql: string) {
  return sql.split("\n").map((line, li) => {
    const commentAt = line.indexOf("--");
    const code = commentAt >= 0 ? line.slice(0, commentAt) : line;
    const comment = commentAt >= 0 ? line.slice(commentAt) : "";
    const parts = code.split(/(\s+|[(),;]|'[^']*')/).filter(Boolean);
    return (
      <span key={li}>
        {parts.map((p, i) =>
          p.startsWith("'") ? (
            <span key={i} className={styles.str}>{p}</span>
          ) : FUNCTIONS.test(p) ? (
            <span key={i} className={styles.fn}>{p}</span>
          ) : KEYWORDS.test(p) ? (
            <span key={i} className={styles.kw}>{p}</span>
          ) : (
            p
          ),
        )}
        {comment && <span className={styles.comment}>{comment}</span>}
        {"\n"}
      </span>
    );
  });
}

export function SqlView({ sql }: { sql: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.sql}>
      <pre className={styles.sqlPre}>
        <code>{highlight(sql)}</code>
      </pre>
      <button
        className={styles.copy}
        onClick={async () => {
          await navigator.clipboard.writeText(sql);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
