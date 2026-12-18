import { execSync } from "node:child_process";
import { loadEnv } from "vite";

/** Runs once before the integration suite: bring the test DB schema up to date. */
export default function setup() {
  const url = loadEnv("", process.cwd(), "").DATABASE_URL_TEST;
  if (!url) throw new Error("DATABASE_URL_TEST is not set. Copy .env.example to .env.");
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
