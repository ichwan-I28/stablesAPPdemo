import { z } from "zod";
import { DEMO_USER_ID } from "@/lib/accounts";
import { handleErrors, parseJsonBody, requireIdempotencyKey } from "@/lib/http";
import { parseUsdc } from "@/lib/money";
import { presentTransaction } from "@/lib/present";
import { jsonResponse } from "@/lib/serialize";
import { createWithdrawal } from "@/lib/withdrawals";

const bodySchema = z.object({
  amountUsdc: z.string().max(30),
  bankAccount: z.string().trim().regex(/^\d{6,20}$/, "must be 6 to 20 digits"),
});

export function POST(request: Request) {
  return handleErrors(async () => {
    const idempotencyKey = requireIdempotencyKey(request);
    const body = await parseJsonBody(request, bodySchema);
    const { transaction, created } = await createWithdrawal({
      userId: DEMO_USER_ID,
      amountUsdc: parseUsdc(body.amountUsdc),
      bankAccount: body.bankAccount,
      idempotencyKey,
    });
    return jsonResponse({ transaction: presentTransaction(transaction) }, created ? 201 : 200);
  });
}
