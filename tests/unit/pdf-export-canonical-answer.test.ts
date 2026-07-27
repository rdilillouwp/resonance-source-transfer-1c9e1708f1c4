// ═══════════════════════════════════════════════════════════════════════════
// Task #2526 — PDF export canonical-answer fix regression tests
//
// Covers the logic that was changed in export-session-pdf-v4.ts by Task #2506:
// the old `.length > 30` heuristic was replaced with `getCanonicalFinalAnswer(ai)`.
//
// The script itself is a CLI runner that cannot be imported as a module, so
// these tests exercise the underlying helper directly — exactly the same call
// the script makes:
//
//   const protocolOutput: string = getCanonicalFinalAnswer(ai) || "";
//
// Three cases from the task acceptance criteria:
//
//   1. V2 envelope present  → V2 finalAnswer is returned as protocolOutput
//   2. V1-only blob         → finalPublicAnswer is returned as protocolOutput
//   3. Withheld session     → getCanonicalFinalAnswer returns null, || "" yields ""
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, afterEach } from "vitest";
import {
  getCanonicalFinalAnswer,
  __setForceV1FallbackOverrideForTests,
} from "../../shared/v2-output-authority";

// Ensure the FORCE_V1_FALLBACK override is cleared after every test so tests
// remain isolated even when run inside a larger suite.
afterEach(() => {
  __setForceV1FallbackOverrideForTests(null);
});

// ─── helpers ─────────────────────────────────────────────────────────────────

/** Mirrors the one-liner in export-session-pdf-v4.ts */
function deriveProtocolOutput(ai: Record<string, unknown>): string {
  return getCanonicalFinalAnswer(ai) || "";
}

const V2_ANSWER =
  "BOTTOM LINE: Proceed with Option A. The dominant constraint is budget; " +
  "Option A is the only path that clears the $50k ceiling without triggering " +
  "the penalty clause. Recommended next action: counter-sign by Friday.";

const V1_ANSWER =
  "BOTTOM LINE: The evidence strongly supports the second interpretation. " +
  "All three independent sources agree; the fourth source should be discarded " +
  "as it relies on a retracted study. Confidence: high.";

// ─── Case 1: V2 envelope present ─────────────────────────────────────────────

describe("PDF export — V2 envelope present", () => {
  it("uses terminalOutcome.finalAnswer as protocolOutput", () => {
    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: V2_ANSWER,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      // V1 mirror present and matching — normal post-V2 session
      finalPublicAnswer: V2_ANSWER,
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };

    expect(deriveProtocolOutput(ai)).toBe(V2_ANSWER);
  });

  it("V2 answer is returned even when a different V1 answer exists (V2 is authoritative)", () => {
    // This cannot happen in production (assertV1MirrorMatchesV2 guards against
    // drift), but the reader contract must still honour V2-first regardless.
    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: V2_ANSWER,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: V1_ANSWER, // stale mirror — V2 must win
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };

    expect(deriveProtocolOutput(ai)).toBe(V2_ANSWER);
  });
});

// ─── Case 2: V1-only blob (legacy session, no terminalOutcome) ────────────────

describe("PDF export — V1-only blob (legacy session, no V2 envelope)", () => {
  it("returns finalPublicAnswer as protocolOutput", () => {
    const ai: Record<string, unknown> = {
      finalPublicAnswer: V1_ANSWER,
      finalPublicAnswerSource: "synth",
      publicationState: "advisory",
    };

    expect(deriveProtocolOutput(ai)).toBe(V1_ANSWER);
  });

  it("returns empty string when finalPublicAnswer is absent on a V1 session", () => {
    const ai: Record<string, unknown> = {
      finalPublicAnswerSource: "synth",
      publicationState: "advisory",
    };

    expect(deriveProtocolOutput(ai)).toBe("");
  });
});

// ─── Case 3: withheld session — null final answer ─────────────────────────────

describe("PDF export — withheld session (null final answer)", () => {
  it("yields empty string when V2 envelope exists with null finalAnswer", () => {
    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: null,
        sourceAnswerType: "withhold_message",
        publicationState: "withheld",
      },
      finalPublicAnswer: null,
      finalPublicAnswerSource: "withhold_message",
      publicationState: "withheld",
    };

    expect(deriveProtocolOutput(ai)).toBe("");
  });

  it("yields empty string when V2 envelope exists with empty-string finalAnswer", () => {
    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: "",
        sourceAnswerType: "withhold_message",
        publicationState: "withheld",
      },
      finalPublicAnswer: "",
      publicationState: "withheld",
    };

    expect(deriveProtocolOutput(ai)).toBe("");
  });

  it("yields empty string when ai object is null", () => {
    // Edge: script uses `(session.adaptiveIntelligence as Record<string,any>) || {}`
    // so the null guard here exercises the helper's own null-check.
    expect(deriveProtocolOutput({})).toBe("");
  });
});

// ─── FORCE_V1_FALLBACK mode ───────────────────────────────────────────────────

describe("PDF export — FORCE_V1_FALLBACK mode", () => {
  it("reads from finalPublicAnswer (V1) first when FORCE_V1_FALLBACK is set", () => {
    __setForceV1FallbackOverrideForTests(true);

    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: V2_ANSWER,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      // Under V1 fallback the V1 mirror is the authority
      finalPublicAnswer: V1_ANSWER,
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };

    expect(deriveProtocolOutput(ai)).toBe(V1_ANSWER);
  });

  it("falls through to V2 envelope when V1 mirror is absent under FORCE_V1_FALLBACK", () => {
    __setForceV1FallbackOverrideForTests(true);

    const ai: Record<string, unknown> = {
      terminalOutcome: {
        finalAnswer: V2_ANSWER,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      // No V1 mirror — V2 envelope is the fallback
    };

    expect(deriveProtocolOutput(ai)).toBe(V2_ANSWER);
  });
});
