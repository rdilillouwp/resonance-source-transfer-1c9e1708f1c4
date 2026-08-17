/**
 * tests/unit/gemini-receipt-attestation.test.ts
 *
 * Task #857 — Gemini content-bound receipts must be independently
 * re-verifiable by re-hashing the persisted raw response body.
 *
 * Covers:
 *   1. callGemini surfaces the raw response body when no upstream header
 *      request id is returned (so the receipt is `gemini:resp-sha256:<hex>`).
 *   2. callGemini does NOT surface the body when the upstream header IS
 *      returned (the receipt is `gemini:req:<id>` and is self-attesting).
 *   3. The receipt's hex suffix equals sha256(body), so an auditor who
 *      re-hashes the persisted body recovers the receipt exactly.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { callGemini } from "../../server/lib/runtime/providers/gemini";

const ORIGINAL_FETCH = globalThis.fetch;

function mockGeminiResponse(body: object, headers: Record<string, string> = {}): void {
  const bodyText = JSON.stringify(body);
  globalThis.fetch = vi.fn(async () =>
    new Response(bodyText, {
      status: 200,
      headers: { "content-type": "application/json", ...headers },
    }),
  ) as unknown as typeof fetch;
}

describe("Gemini content-bound receipt attestation (#857)", () => {
  beforeEach(() => {
    globalThis.fetch = ORIGINAL_FETCH;
  });

  it("returns the raw response body when no upstream request id header is present", async () => {
    const respBody = {
      candidates: [
        { content: { parts: [{ text: "hello world" }] }, finishReason: "STOP" },
      ],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 },
    };
    mockGeminiResponse(respBody);

    const result = await callGemini([{ role: "user", content: "hi" }], "test-key");

    expect(result.providerRequestId).toMatch(/^gemini:resp-sha256:[0-9a-f]{64}$/);
    expect(result.providerResponseBody).toBe(JSON.stringify(respBody));

    // Auditor's re-verification: hex suffix of receipt MUST equal
    // sha256(persistedBody). This is the cryptographic attestation.
    const expectedHex = result.providerRequestId!.split(":")[2];
    const computedHex = createHash("sha256")
      .update(result.providerResponseBody!)
      .digest("hex");
    expect(computedHex).toBe(expectedHex);
  });

  it("does NOT return the raw body when an upstream header request id IS present", async () => {
    const respBody = {
      candidates: [
        { content: { parts: [{ text: "hello" }] }, finishReason: "STOP" },
      ],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
    };
    mockGeminiResponse(respBody, { "x-goog-request-id": "abc-123" });

    const result = await callGemini([{ role: "user", content: "hi" }], "test-key");

    expect(result.providerRequestId).toBe("gemini:req:abc-123");
    // No body needed — receipt is self-attesting via Google's logs.
    expect(result.providerResponseBody).toBeUndefined();
  });
});
