// Tiny liveness check so we can confirm the API layer is wired up.
export function GET() {
  return Response.json({ ok: true });
}
