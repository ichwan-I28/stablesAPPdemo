import { PrismaClient } from "@prisma/client";
import { seedAccounts } from "../src/lib/seed-accounts";

const prisma = new PrismaClient();

seedAccounts(prisma)
  .then(() => console.log("Seeded system accounts, the demo wallet and the 250,000 USDC liquidity pool."))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
