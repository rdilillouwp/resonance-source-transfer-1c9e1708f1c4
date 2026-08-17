// ═══════════════════════════════════════════════════════════════════════════
// Task #1260 — `FORCE_V1_READ_FALLBACK` alias.
//
// The spec / runbook canonicalizes the rollback flag name as
// `FORCE_V1_READ_FALLBACK` while #1257 originally shipped it as the
// shorter `FORCE_V1_FALLBACK`. Both names MUST be honoured (with the
// canonical spec name taking precedence when explicitly disabled), so
// operators can use either env-var name during a rollback drill.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, afterEach, beforeEach } from "vitest";
import {
  __resetForceV1FallbackFlagForTests,
  isForceV1FallbackEnabled,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  __setForceV1FallbackOverrideForTests,
  getCanonicalFinalAnswerTagged,
} from "../../shared/v2-output-authority";

// Probe the shared accessor's flag resolution by reading the tagged
// envelope: when V1 mirror is present alongside V2 and the flag is ON,
// `forceV1Fallback === true`. This avoids depending on a non-exported
// internal `isForceV1Fallback`.
function sharedFlagResolves(): boolean {
  const ai = {
    terminalOutcome: { finalAnswer: "V2", sourceAnswerType: "synth", publicationState: "certified" },
    finalPublicAnswer: "V1",
    finalPublicAnswerSource: "baseline",
    publicationState: "advisory",
  };
  return getCanonicalFinalAnswerTagged(ai).forceV1Fallback === true;
}

const SAVED_ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  SAVED_ENV.FORCE_V1_FALLBACK = process.env.FORCE_V1_FALLBACK;
  SAVED_ENV.FORCE_V1_READ_FALLBACK = process.env.FORCE_V1_READ_FALLBACK;
  delete process.env.FORCE_V1_FALLBACK;
  delete process.env.FORCE_V1_READ_FALLBACK;
  __resetForceV1FallbackFlagForTests();
  __setForceV1FallbackOverrideForTests(null);
});

afterEach(() => {
  if (SAVED_ENV.FORCE_V1_FALLBACK === undefined) delete process.env.FORCE_V1_FALLBACK;
  else process.env.FORCE_V1_FALLBACK = SAVED_ENV.FORCE_V1_FALLBACK;
  if (SAVED_ENV.FORCE_V1_READ_FALLBACK === undefined) delete process.env.FORCE_V1_READ_FALLBACK;
  else process.env.FORCE_V1_READ_FALLBACK = SAVED_ENV.FORCE_V1_READ_FALLBACK;
  __resetForceV1FallbackFlagForTests();
  __setForceV1FallbackOverrideForTests(null);
});

describe("FORCE_V1_READ_FALLBACK alias (Task #1260)", () => {
  it("server-side: canonical FORCE_V1_READ_FALLBACK=1 enables fallback", () => {
    process.env.FORCE_V1_READ_FALLBACK = "1";
    __resetForceV1FallbackFlagForTests();
    expect(isForceV1FallbackEnabled()).toBe(true);
  });

  it("server-side: legacy FORCE_V1_FALLBACK=1 still enables fallback", () => {
    process.env.FORCE_V1_FALLBACK = "1";
    __resetForceV1FallbackFlagForTests();
    expect(isForceV1FallbackEnabled()).toBe(true);
  });

  it("server-side: defaults OFF when neither name is set", () => {
    __resetForceV1FallbackFlagForTests();
    expect(isForceV1FallbackEnabled()).toBe(false);
  });

  it("shared accessor: canonical FORCE_V1_READ_FALLBACK=true enables fallback", () => {
    process.env.FORCE_V1_READ_FALLBACK = "true";
    __setForceV1FallbackOverrideForTests(null);
    expect(sharedFlagResolves()).toBe(true);
  });

  it("shared accessor: legacy FORCE_V1_FALLBACK=true still enables fallback", () => {
    process.env.FORCE_V1_FALLBACK = "true";
    __setForceV1FallbackOverrideForTests(null);
    expect(sharedFlagResolves()).toBe(true);
  });
});
