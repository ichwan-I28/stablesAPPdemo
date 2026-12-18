import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleErrors, parseJsonBody } from "@/lib/http";
import { buildEvent, deliverEvent } from "@/lib/mock-psp";
import { parseIdr } from "@/lib/money";
import { jsonResponse } from "@/lib/serialize";

const bodySchema = z.object({
  transactionId: z.string().min(1),
  amountIdr: z.string().optional(), // payment.succeeded only: simulate paying a wrong amount
  reason: z.string().max(500).optional(), // payout.failed only
});

// Demo-only helper behind the "Simulate" buttons. It plays the PSP: builds a
// signed event and POSTs it to our real webhook endpoint over HTTP.
export function POST(request: NextRequest, { params }: { params: Promise<{ event: string }> }) {
  return handleErrors(async () => {
    const { event: type } = await params;
    const body = await parseJsonBody(request, bodySchema);

    const txn = await prisma.transaction.findUnique({ where: { id: body.transactionId } });
    if (!txn) throw new AppError(404, "NOT_FOUND", "Transaction not found.");

    let event;
    if (type === "payment.succeeded") {
      const paid = body.amountIdr ? parseIdr(body.amountIdr) : txn.amountIdr;
      event = buildEvent("payment.succeeded", { transactionId: txn.id, amountIdr: paid.toString() });
    } else if (type === "payout.succeeded") {
      event = buildEvent("payout.succeeded", { transactionId: txn.id });
    } else if (type === "payout.failed") {
      event = buildEvent("payout.failed", {
        transactionId: txn.id,
        reason: body.reason ?? "Beneficiary bank rejected the transfer (demo).",
      });
    } else {
      throw new AppError(404, "UNKNOWN_EVENT", `Unknown event "${type}".`);
    }

    const delivery = await deliverEvent(request.nextUrl.origin, event);
    return jsonResponse({ event, delivery });
  });
}
