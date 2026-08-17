/**
 * Task #1073 — defense-in-depth contract test.
 *
 * Task #1072 added a `callError` field to `PhaseExecutionResult` capturing
 * provider-side failure metadata (provider, model, error class, message,
 * attempt). That field is a strictly-internal diagnostic surface — it must
 * NEVER reach the public `/api/public/sessions/:id` view because (a) it
 * may contain raw upstream error text from third-party providers, and
 * (b) the public envelope is governed by an allow-list serializer
 * specifically to prevent admin-only fields from leaking.
 *
 * We assert two things here:
 *
 *   1. `SESSION_VIEW_ALLOWED_KEYS` does NOT contain "callError". Because
 *      the allow-list set is a private module constant we re-derive its
 *      effect by feeding a probe payload through the public serializer.
 *
 *   2. `serializeSessionViewForPublic({ callError: {...}, ...legitFields })`
 *      strips `callError` from the output while preserving the legitimate
 *      public fields. This guards against future refactors that switch
 *      from allow-list to deny-list semantics or accidentally widen the
 *      allow-list.
 */

import { describe, it, expect } from "vitest";
import { serializeSessionViewForPublic } from "../../server/lib/admin-access-control/public-serializers";

describe("public session-view serializer — callError leak guard (Task #1073)", () => {
  it("strips callError from a payload that contains it", () => {
    const payload = {
      sessionId: 12555,
      status: "completed",
      isAdmin: false,
      // Internal diagnostic field added by Task #1072. Must not leak.
      callError: {
        provider: "openai",
        model: "gpt-4o",
        errorClass: "RateLimitError",
        message: "Rate limit exceeded for org-foo",
        attempt: 2,
      },
      // A few legitimate public fields that SHOULD survive serialization.
      standardOutput: "the answer",
      proof: { hash: "abc", level: "L1" },
      certificationTier: "T1",
    };

    const out = serializeSessionViewForPublic(payload);

    expect(out).not.toHaveProperty("callError");
    expect(out.sessionId).toBe(12555);
    expect(out.status).toBe("completed");
    expect(out.standardOutput).toBe("the answer");
    expect(out.certificationTier).toBe("T1");
    expect(out.isAdmin).toBe(false);
  });

  it("strips callError even when it is a string (provider message form)", () => {
    const payload = {
      sessionId: 1,
      status: "failed",
      callError: "openai 429: Too Many Requests",
      standardOutput: "",
    } as Record<string, unknown>;

    const out = serializeSessionViewForPublic(payload);

    expect(out).not.toHaveProperty("callError");
    expect(out.sessionId).toBe(1);
    expect(out.status).toBe("failed");
  });

  it("strips callError when it is the only diagnostic field present", () => {
    const payload = {
      sessionId: 999,
      callError: { provider: "openai", message: "boom" },
    } as Record<string, unknown>;

    const out = serializeSessionViewForPublic(payload);

    expect(out).not.toHaveProperty("callError");
    expect(out.sessionId).toBe(999);
    expect(out.isAdmin).toBe(false);
  });

  it("does not leak any nested raw provider error keys via callError", () => {
    // Probe with an exhaustive set of plausible provider-error keys to
    // verify the allow-list serializer does not accidentally pass through
    // anything diagnostic.
    const payload = {
      sessionId: 42,
      status: "failed",
      callError: {
        provider: "anthropic",
        model: "claude-3.5-sonnet",
        errorClass: "OverloadedError",
        message: "Anthropic API overloaded — try again later",
        attempt: 3,
        rawProviderResponse: { type: "error", error: { message: "internal" } },
        stackTrace: "Error: Overloaded\n    at ...",
        apiKeyHint: "sk-ant-...REDACTED",
      },
    };

    const out = serializeSessionViewForPublic(payload);
    const serialized = JSON.stringify(out);

    expect(serialized).not.toMatch(/callError/i);
    expect(serialized).not.toMatch(/anthropic/i);
    expect(serialized).not.toMatch(/Overloaded/i);
    expect(serialized).not.toMatch(/sk-ant/i);
    expect(serialized).not.toMatch(/stackTrace/i);
    expect(serialized).not.toMatch(/rawProviderResponse/i);
  });

  it("forces isAdmin=false regardless of payload's isAdmin claim", () => {
    // Belt-and-suspenders: the serializer should not let a payload claim
    // admin status to a public consumer.
    const payload = {
      sessionId: 7,
      isAdmin: true,
      callError: { message: "leak attempt via admin spoof" },
    } as Record<string, unknown>;

    const out = serializeSessionViewForPublic(payload);
    expect(out).not.toHaveProperty("callError");
    expect(out.isAdmin).toBe(false);
  });
});
