import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// Vitest doesn't read .env on its own; Next.js does that for the app.
const env = loadEnv("", process.cwd(), "");

// Two projects so unit tests never need a database:
//   npm test                 -> unit only (pure functions, signature checks)
//   npm run test:integration -> tests that talk to a real Postgres
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    env: {
      PSP_WEBHOOK_SECRET: "test-secret",
      FX_RATE_IDR_PER_USDC: "16000",
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/**/*.int.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/**/*.int.test.ts"],
          // Point the app's Prisma client at the throwaway test database.
          env: { DATABASE_URL: env.DATABASE_URL_TEST ?? "" },
          globalSetup: ["tests/helpers/migrate-test-db.ts"],
          // Integration tests share one database, so run files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
