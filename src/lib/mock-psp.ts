// A stand-in for the payment provider. It builds and signs events exactly like a
// real PSP would, then delivers them over HTTP to the real webhook endpoint.
// The webhook handler has no idea it's talking to a mock.
import { randomUUID } from "node:crypto";
import { getWebhookSecret } from "./config";
import { signPayload, type PspEvent } from "./webhooks";

type EventData<T extends PspEvent["type"]> = Extract<PspEvent, { type: T }>["data"];

export function buildEvent<T extends PspEvent["type"]>(type: T, data: EventData<T>): PspEvent {
  return { eventId: `evt_${randomUUID()}`, type, createdAt: new Date().toISOString(), data } as PspEvent;
}

export function signEvent(event: PspEvent): { body: string; signature: string } {
  const body = JSON.stringify(event);
  return { body, signature: signPayload(body, getWebhookSecret()) };
}

export async function deliverEvent(
  baseUrl: string,
  event: PspEvent,
): Promise<{ status: number; response: unknown }> {
  const { body, signature } = signEvent(event);
  const res = await fetch(new URL("/api/webhooks/psp", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json", "x-psp-signature": signature },
    body,
  });
  return { status: res.status, response: await res.json().catch(() => null) };
}
