// BigInt cannot go through JSON.stringify, so every API response passes through
// here once, at the boundary. Amounts become strings ("99500000"), never numbers:
// a JS number silently loses precision above 2^53.
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export function toJson(value: unknown): Json {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  }
  if (value === undefined) return null;
  return value as Json;
}

export function jsonResponse(value: unknown, status = 200): Response {
  return Response.json(toJson(value), { status });
}
