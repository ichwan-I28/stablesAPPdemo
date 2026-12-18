import { NextRequest } from "next/server";
import { z } from "zod";
import { DEMO_USER_ID } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import { handleErrors } from "@/lib/http";
import { presentTransaction } from "@/lib/present";
import { jsonResponse } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const limitSchema = z.coerce.number().int().min(1).max(200).catch(50);

export function GET(request: NextRequest) {
  return handleErrors(async () => {
    const limit = limitSchema.parse(request.nextUrl.searchParams.get("limit") ?? undefined);
    const transactions = await prisma.transaction.findMany({
      where: { userId: DEMO_USER_ID },
      orderBy: { createdAt: "desc" }, // served by the (userId, createdAt) index
      take: limit,
      include: {
        entries: {
          orderBy: { createdAt: "asc" },
          include: { account: { select: { code: true, currency: true } } },
        },
      },
    });
    const visible = transactions.map(presentTransaction);
    return jsonResponse({ transactions: visible });
  });
}
