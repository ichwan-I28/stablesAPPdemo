"use client";

import { useCallback, useState } from "react";
import styles from "./Toasts.module.css";

export type ToastTone = "in" | "out" | "info" | "error";
export type Notify = (message: string, tone?: ToastTone) => void;
type Toast = { id: number; message: string; tone: ToastTone };

let nextId = 1;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const notify = useCallback<Notify>((message, tone = "info") => {
    const id = nextId++;
    setToasts((t) => [...t.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return { toasts, notify };
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className={styles.stack} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.tone]}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}
