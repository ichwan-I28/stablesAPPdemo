import styles from "./page.module.css";

// Placeholder page for milestone 1. The real UI comes in milestone 8.
export default function Home() {
  return (
    <main className={styles.main}>
      <span className={styles.badge}>Demo mode</span>
      <h1>Arus Rails</h1>
      <p className={styles.lead}>
        A mini stablecoin payment rail. IDR flows in and becomes USDC; USDC flows out and becomes
        IDR. Every movement is recorded on a double-entry ledger.
      </p>
    </main>
  );
}
