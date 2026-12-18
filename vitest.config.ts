import { defineConfig } from "vitest/config";
import path from "node:path";

// Two projects so unit tests never need a database:
//   npm test                 -> unit only (pure functions, e.g. money.ts)
//   npm run test:integration -> tests that talk to a real Postgres
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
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
          // Integration tests share one database, so run files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
