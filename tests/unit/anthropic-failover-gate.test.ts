// Task #1353 — Unit tests for the `setAnthropicFailoverEnabled` flag gate
// and its effect on `getFailoverProviders`.
//
// Guards against two regressions introduced in Task #1352:
//   (1) someone removes/replaces the `_anthropicFailoverEnabled` check,
//       causing Anthropic to remain in the failover chain even when its
//       health probe found no working model (burning retry budget on 404s);
//   (2) the flag being lost through a merge that doesn't thread it through,
//       causing Anthropic to be silently excluded when it should be available.
//
// Strategy:
//   * We set a fake Anthropic API key in process.env so that
//     resolveServerApiKey("anthropic") returns a truthy value — satisfying
//     the key-presence leg of isProviderAvailableAsFailover.
//   * We then toggle the flag and assert whether Anthropic appears or not.
//   * We clean up env and reset the flag after each test.
//
// Source:
//   server/lib/runtime/providers/index.ts — setAnthropicFailoverEnabled,
//                                            getFailoverProviders

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  setAnthropicFailoverEnabled,
  getFailoverProviders,
} from "../../server/lib/runtime/providers/index";

const FAKE_KEY = "sk-ant-test-key-1353";
const ENV_KEYS = ["Anthropic_API", "ANTHROPIC_API_KEY"] as const;

function installFakeAnthropicKey() {
  process.env.Anthropic_API = FAKE_KEY;
}

function removeFakeAnthropicKey() {
  for (const k of ENV_KEYS) {
    delete process.env[k];
  }
}

// Anthropic is NOT in the default failover chain — it requires both:
//   1. FAILOVER_PROVIDER_PRIORITY explicitly lists "anthropic"
//   2. _anthropicFailoverEnabled flag is true
//   3. A server API key is configured
// These helpers manage the explicit priority env var for tests that exercise
// the "emergency Anthropic" path.
function enableAnthropicInPriority() {
  process.env.FAILOVER_PROVIDER_PRIORITY = "openai,gemini,anthropic";
}

function clearAnthropicFromPriority() {
  delete process.env.FAILOVER_PROVIDER_PRIORITY;
}

beforeEach(() => {
  installFakeAnthropicKey();
  // Start from a known-good state: flag enabled (optimistic default).
  setAnthropicFailoverEnabled(true);
});

afterEach(() => {
  removeFakeAnthropicKey();
  clearAnthropicFromPriority();
  // Reset to the module default so other test files aren't affected.
  setAnthropicFailoverEnabled(true);
});

// ---------------------------------------------------------------------------
// Flag = false: Anthropic must NOT appear in any failover list
// ---------------------------------------------------------------------------

describe("setAnthropicFailoverEnabled(false)", () => {
  it("removes Anthropic from the failover list when primary is OpenAI", () => {
    setAnthropicFailoverEnabled(false);
    const providers = getFailoverProviders("openai");
    expect(providers).not.toContain("anthropic");
  });

  it("removes Anthropic from the failover list when primary is Gemini", () => {
    setAnthropicFailoverEnabled(false);
    const providers = getFailoverProviders("gemini");
    expect(providers).not.toContain("anthropic");
  });

  it("excludes Anthropic even though a server API key IS configured", () => {
    // This is the key regression guard: the env key alone must not be
    // sufficient — the flag must also be checked.
    setAnthropicFailoverEnabled(false);
    expect(process.env.Anthropic_API).toBe(FAKE_KEY); // key IS present
    const providers = getFailoverProviders("openai");
    expect(providers).not.toContain("anthropic");
  });
});

// ---------------------------------------------------------------------------
// Default chain: Anthropic IS included when flag=true and key present
// ---------------------------------------------------------------------------

describe("default failover chain (no FAILOVER_PROVIDER_PRIORITY set)", () => {
  it("includes Anthropic when flag=true and key is configured", () => {
    setAnthropicFailoverEnabled(true);
    // Default chain is ["openai", "gemini", "anthropic"] — Anthropic is last-resort
    // but included by default so sessions are not abandoned when primary fails.
    const providers = getFailoverProviders("openai");
    expect(providers).toContain("anthropic");
  });
});

// ---------------------------------------------------------------------------
// Flag = true + explicit priority: Anthropic MUST appear when configured
// ---------------------------------------------------------------------------

describe("setAnthropicFailoverEnabled(true) + explicit FAILOVER_PROVIDER_PRIORITY", () => {
  it("includes Anthropic in the failover list when primary is OpenAI and priority lists it", () => {
    enableAnthropicInPriority();
    setAnthropicFailoverEnabled(true);
    const providers = getFailoverProviders("openai");
    expect(providers).toContain("anthropic");
  });

  it("does NOT list the primary provider in the failover tail", () => {
    enableAnthropicInPriority();
    setAnthropicFailoverEnabled(true);
    const providers = getFailoverProviders("anthropic");
    // The primary appears only as the first entry; the tail must not
    // re-add it as a failover candidate.
    const tail = providers.slice(1);
    expect(tail).not.toContain("anthropic");
  });

  it("re-enables Anthropic after it was previously disabled", () => {
    enableAnthropicInPriority();
    setAnthropicFailoverEnabled(false);
    expect(getFailoverProviders("openai")).not.toContain("anthropic");

    setAnthropicFailoverEnabled(true);
    expect(getFailoverProviders("openai")).toContain("anthropic");
  });
});

// ---------------------------------------------------------------------------
// Edge: no server API key → Anthropic must be absent even when flag = true
// ---------------------------------------------------------------------------

describe("Anthropic key absent — flag irrelevant", () => {
  it("does not include Anthropic when no server key is set, regardless of flag or priority", () => {
    enableAnthropicInPriority();
    removeFakeAnthropicKey();
    setAnthropicFailoverEnabled(true);
    const providers = getFailoverProviders("openai");
    expect(providers).not.toContain("anthropic");
  });
});
