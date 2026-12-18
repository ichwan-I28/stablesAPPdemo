import { getWebhookSecret } from "@/lib/config";
import { AppError } from "@/lib/errors";
import { errorResponse, handleErrors } from "@/lib/http";
import { jsonResponse } from "@/lib/serialize";
import { handlePspEvent, pspEventSchema, verifySignature } from "@/lib/webhooks";

// The real PSP webhook endpoint. It trusts nothing until the signature checks out.
export function POST(request: Request) {
  return handleErrors(async () => {
    const rawBody = await request.text(); // raw bytes: the signature covers exactly these
    if (!verifySignature(rawBody, request.headers.get("x-psp-signature"), getWebhookSecret())) {
      return errorResponse(401, "INVALID_SIGNATURE", "Webhook signature is missing or invalid.");
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new AppError(400, "INVALID_JSON", "Webhook body must be valid JSON.");
    }
    const event = pspEventSchema.parse(json);

    // Always 200 for duplicates and ignored events: a non-2xx would make the PSP
    // retry forever for something retrying can't fix.
    const outcome = await handlePspEvent(event);
    return jsonResponse({ received: true, outcome });
  });
}
