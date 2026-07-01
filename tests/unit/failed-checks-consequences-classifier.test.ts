/**
 * Task #2230 (WS4) — "Failed checks have consequences".
 *
 * Unit coverage for the transient-vs-real error classifier that turns a caught
 * error inside a guarantee-affecting check into a defined failure action on the
 * ladder retry → degrade → withhold. The core guarantee under test: a failed
 * check NEVER classifies as a clean pass, and a provider hiccup is NEVER
 * mislabeled as a quality failure.
 */

import { describe, test, expect } from "vitest";
import {
  classifyCheckError,
  isTransientProviderError,
  runCheckWithTransientRetry,
} from "../../server/lib/runtime/transient-error-classifier";

function errWith(message: string, status?: number): Error {
  const e = new Error(message);
  if (status !== undefined) (e as unknown as Record<string, unknown>).status = status;
  return e;
}

describe("classifyCheckError — failed-check decision ladder", () => {
  test("parse failure of a received response → real, degrade (never a pass)", () => {
    const c = classifyCheckError(new Error("unexpected token in JSON"), { parseFailure: true });
    expect(c.errorClass).toBe("real");
    expect(c.isTransient).toBe(false);
    expect(c.recommendedAction).toBe("degrade");
    expect(c.reason).toBe("evaluator_response_unparseable");
  });

  test("credits exhausted → real, degrade (never retried)", () => {
    const c = classifyCheckError(errWith("Your credit balance is too low", 400));
    expect(c.errorClass).toBe("real");
    expect(c.isTransient).toBe(false);
    expect(c.recommendedAction).toBe("degrade");
    expect(c.reason).toBe("provider_credits_exhausted");
  });

  test("auth failure (401) → real, degrade (never retried)", () => {
    const c = classifyCheckError(errWith("Unauthorized", 401));
    expect(c.errorClass).toBe("real");
    expect(c.recommendedAction).toBe("degrade");
    expect(c.reason).toBe("provider_auth_failure");
  });

  test("rate limit (429) → transient, retry", () => {
    const c = classifyCheckError(errWith("Rate limit exceeded", 429));
    expect(c.errorClass).toBe("transient");
    expect(c.isTransient).toBe(true);
    expect(c.recommendedAction).toBe("retry");
    expect(c.reason).toBe("provider_rate_limited");
  });

  test("network error → transient, retry", () => {
    const c = classifyCheckError(new Error("fetch failed"));
    expect(c.errorClass).toBe("transient");
    expect(c.recommendedAction).toBe("retry");
    expect(c.reason).toBe("provider_network_error");
  });

  test("5xx → transient, retry", () => {
    const c = classifyCheckError(errWith("Internal Server Error", 503));
    expect(c.errorClass).toBe("transient");
    expect(c.recommendedAction).toBe("retry");
    expect(c.reason).toBe("provider_transient_error");
  });

  test("unrecognized error → indeterminate, degrade (fails toward caution, NOT pass)", () => {
    const c = classifyCheckError(new Error("something unexpected happened"));
    expect(c.errorClass).toBe("indeterminate");
    expect(c.isTransient).toBe(false);
    expect(c.recommendedAction).toBe("degrade");
    expect(c.reason).toBe("unclassified_error");
  });

  test("isTransientProviderError mirrors the transient boolean", () => {
    expect(isTransientProviderError(errWith("Rate limit exceeded", 429))).toBe(true);
    expect(isTransientProviderError(errWith("Unauthorized", 401))).toBe(false);
  });
});

describe("runCheckWithTransientRetry — bounded foreground retry", () => {
  test("returns the value on first-attempt success", async () => {
    const out = await runCheckWithTransientRetry(async () => "ok");
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.value).toBe("ok");
      expect(out.attempts).toBe(1);
    }
  });

  test("retries a transient error, then succeeds", async () => {
    let calls = 0;
    const out = await runCheckWithTransientRetry(async () => {
      calls += 1;
      if (calls === 1) throw errWith("Internal Server Error", 503);
      return "recovered";
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.value).toBe("recovered");
      expect(out.attempts).toBe(2);
    }
    expect(calls).toBe(2);
  });

  test("does NOT retry a non-transient error; surfaces the classification (never a pass)", async () => {
    let calls = 0;
    const out = await runCheckWithTransientRetry(async () => {
      calls += 1;
      throw errWith("Unauthorized", 401);
    });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.attempts).toBe(1);
      expect(out.classification.recommendedAction).toBe("degrade");
    }
    expect(calls).toBe(1);
  });

  test("exhausts bounded attempts on a persistent transient error, then surfaces failure", async () => {
    let calls = 0;
    const out = await runCheckWithTransientRetry(
      async () => {
        calls += 1;
        throw errWith("Internal Server Error", 503);
      },
      { maxAttempts: 2 },
    );
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.attempts).toBe(2);
      expect(out.classification.isTransient).toBe(true);
    }
    expect(calls).toBe(2);
  });
});
