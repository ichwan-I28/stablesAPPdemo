import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/webhooks/psp/route";
import { signPayload, verifySignature } from "@/lib/webhooks";

const secret = "test-secret"; // matches vitest.config.ts
const body = JSON.stringify({ eventId: "evt_1", type: "payout.succeeded", data: { transactionId: "tx_1" } });

describe("verifySignature", () => {
  it("accepts a valid signature", () => {
    expect(verifySignature(body, signPayload(body, secret), secret)).toBe(true);
  });

  it("rejects a signature made with another secret", () => {
    expect(verifySignature(body, signPayload(body, "wrong"), secret)).toBe(false);
  });

  it("rejects a tampered body", () => {
    const signature = signPayload(body, secret);
    expect(verifySignature(body.replace("tx_1", "tx_2"), signature, secret)).toBe(false);
  });

  it.each([null, "", "not-hex", "abcd"])("rejects a malformed signature %j", (signature) => {
    expect(verifySignature(body, signature, secret)).toBe(false);
  });
});

describe("POST /api/webhooks/psp", () => {
  it("returns 401 for a bad signature and never touches the database", async () => {
    const res = await POST(
      new Request("http://test/api/webhooks/psp", {
        method: "POST",
        headers: { "x-psp-signature": signPayload(body, "wrong") },
        body,
      }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "INVALID_SIGNATURE", message: "Webhook signature is missing or invalid." },
    });
  });
});
