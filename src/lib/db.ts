import { PrismaClient } from "@prisma/client";

// One PrismaClient per process. In `next dev`, modules are re-evaluated on every
// hot reload; without caching the client on globalThis we would open a new
// connection pool each time and eventually run out of Postgres connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
