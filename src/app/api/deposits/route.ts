import { z } from "zod";
import { DEMO_USER_ID } from "@/lib/accounts";
import { createDeposit } from "@/lib/deposits";
import { handleErrors, parseJsonBody, requireIdempotencyKey } from "@/lib/http";
import { parseIdr } from "@/lib/money";
import { presentTransaction } from "@/lib/present";
import { jsonResponse } from "@/lib/serialize";

const bodySchema = z.object({ amountIdr: z.string().max(20) });

export function POST(request: Request) {
  return handleErrors(async () => {
    const idempotencyKey = requireIdempotencyKey(request);
    const body = await parseJsonBody(request, bodySchema);
    const { transaction, created } = await createDeposit({
      userId: DEMO_USER_ID,
      amountIdr: parseIdr(body.amountIdr),
      idempotencyKey,
    });
    // 201 for a new deposit, 200 when replaying a request we've already seen.
    return jsonResponse({ transaction: presentTransaction(transaction) }, created ? 201 : 200);
  });
}
