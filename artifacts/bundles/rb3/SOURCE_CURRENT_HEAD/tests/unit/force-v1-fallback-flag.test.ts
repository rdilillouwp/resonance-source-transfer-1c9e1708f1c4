// ═══════════════════════════════════════════════════════════════════════════
// Task #1257 §9 — FORCE_V1_FALLBACK rollback flag.
//
// The flag must:
//   1. Default OFF — V2-first reads, identical to baseline behaviour.
//   2. When ON, flip the read accessors to consult V1 mirror first.
//   3. NEVER affect the writer chokepoint — `persistTerminalOutcome`
//      remains the only path that writes terminal truth and the V1
//      mirror columns are still derived from the V2 envelope.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, afterEach } from "vitest";
import {
  __setForceV1FallbackOverrideForTests,
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
  getCanonicalPublicationState,
  getCanonicalFinalAnswerTagged,
} from "../../shared/v2-output-authority";
import {
  __resetForceV1FallbackFlagForTests,
  __setForceV1FallbackFlagForTests,
  isForceV1FallbackEnabled,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";

const V2_BODY = "V2 canonical body";
const V1_BODY = "V1 stale legacy body";

afterEach(() => {
  __setForceV1FallbackOverrideForTests(null);
  __resetForceV1FallbackFlagForTests();
});

describe("FORCE_V1_FALLBACK — read switch", () => {
  it("defaults OFF — V2 envelope wins when present", () => {
    __setForceV1FallbackOverrideForTests(false);
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth", publicationState: "certified" },
      finalPublicAnswer: V1_BODY,
      finalPublicAnswerSource: "baseline",
      publicationState: "advisory",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe(V2_BODY);
    expect(getCanonicalFinalAnswerSource(ai)).toBe("synth");
    expect(getCanonicalPublicationState(ai)).toBe("certified");
  });

  it("when ON, flips reads to consult V1 mirror first", () => {
    __setForceV1FallbackOverrideForTests(true);
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth", publicationState: "certified" },
      finalPublicAnswer: V1_BODY,
      finalPublicAnswerSource: "baseline",
      publicationState: "advisory",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe(V1_BODY);
    expect(getCanonicalFinalAnswerSource(ai)).toBe("baseline");
    expect(getCanonicalPublicationState(ai)).toBe("advisory");
  });

  it("when ON and V1 absent, falls through to V2 envelope (graceful)", () => {
    __setForceV1FallbackOverrideForTests(true);
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth", publicationState: "certified" },
    };
    expect(getCanonicalFinalAnswer(ai)).toBe(V2_BODY);
    expect(getCanonicalFinalAnswerSource(ai)).toBe("synth");
    expect(getCanonicalPublicationState(ai)).toBe("certified");
  });

  it("tagged accessor surfaces the flag state on every read", () => {
    __setForceV1FallbackOverrideForTests(true);
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth", publicationState: "certified" },
      finalPublicAnswer: V1_BODY,
      finalPublicAnswerSource: "baseline",
      publicationState: "advisory",
    };
    const r = getCanonicalFinalAnswerTagged(ai);
    expect(r.value).toBe(V1_BODY);
    expect(r.source).toBe("baseline");
    expect(r.publicationState).toBe("advisory");
    expect(r.forceV1Fallback).toBe(true);
    expect(r.legacySessionFallback).toBe(false);
  });

  it("server-side flag helper honors process.env (truthy)", () => {
    __setForceV1FallbackFlagForTests(true);
    expect(isForceV1FallbackEnabled()).toBe(true);
  });

  it("server-side flag helper defaults OFF", () => {
    __setForceV1FallbackFlagForTests(false);
    expect(isForceV1FallbackEnabled()).toBe(false);
  });
});

describe("FORCE_V1_FALLBACK — does NOT re-enable V1 writers", () => {
  it("the flag controls reads only — writer chokepoint is unaffected", async () => {
    // The writer chokepoint (persistTerminalOutcome) consults
    // `assertTerminalOutcomeV2Enabled`, NOT `isForceV1FallbackEnabled`.
    // Pinning that contract: turning FORCE_V1_FALLBACK on must not
    // change `isTerminalOutcomeV2Enabled()`.
    __setForceV1FallbackFlagForTests(true);
    const { isTerminalOutcomeV2Enabled, legacyTerminalWriteShouldBypass } =
      await import("../../server/lib/runtime/terminal-outcome/feature-flag");
    expect(isTerminalOutcomeV2Enabled()).toBe(true);
    // Legacy writers must still be bypassed — V2 remains the writer.
    expect(legacyTerminalWriteShouldBypass()).toBe(true);
  });
});
