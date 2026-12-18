import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Arus Rails (demo)",
  description: "A mini stablecoin payment rail: IDR in, USDC out, on a double-entry ledger.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
