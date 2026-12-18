import { DEMO_USER_ID, userUsdcAccountCode } from "@/lib/accounts";
import { getCurrentRate } from "@/lib/config";
import { prisma } from "@/lib/db";
import { handleErrors } from "@/lib/http";
import { getBalance } from "@/lib/ledger";
import { FEE_BPS } from "@/lib/money";
import { jsonResponse } from "@/lib/serialize";

export const dynamic = "force-dynamic";

// No auth in this demo: "me" is always the one seeded user.
export function GET() {
  return handleErrors(async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: DEMO_USER_ID } });
    const balanceUsdc = await getBalance(prisma, userUsdcAccountCode(user.id));
    return jsonResponse({ user, balanceUsdc, rateIdrPerUsdc: getCurrentRate(), feeBps: FEE_BPS });
  });
}
