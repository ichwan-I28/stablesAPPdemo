import { ZodError, type ZodType } from "zod";
import { AppError } from "./errors";
import { MoneyParseError } from "./money";
import { jsonResponse } from "./serialize";

export function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status);
}

/** Wraps a route handler so every failure leaves as `{ error: { code, message } }`. */
export async function handleErrors(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError) return errorResponse(error.status, error.code, error.message);
    if (error instanceof MoneyParseError) return errorResponse(400, "INVALID_AMOUNT", error.message);
    if (error instanceof ZodError) {
      const message = error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      return errorResponse(400, "INVALID_REQUEST", message);
    }
    console.error(error);
    return errorResponse(500, "INTERNAL", "Something went wrong.");
  }
}

export async function parseJsonBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  return schema.parse(body);
}

export function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key) throw new AppError(400, "MISSING_IDEMPOTENCY_KEY", "Idempotency-Key header is required.");
  if (key.length > 200) throw new AppError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key is too long.");
  return key;
}
