/**
 * Task #2763 — Regression tests: body presence must not impersonate a completed synthesis.
 *
 * Covers two loopholes fixed in canonical-publication-decision.ts:
 *
 * Loophole 1 — synthesisStatus fallback:
 *   The old code used `(synthesized ? "completed" : null)` as a final fallback.
 *   A failed synthesis that left a body in the DB would be silently treated as
 *   "completed", selecting the wrong publication path.
 *   Fix: only infer "completed" from the trusted metadata triplet
 *   (synthesisFinishedAt + finite synthesisMs + synthesisOutputChars ≥ 150).
 *
 * Loophole 2 — unknown skipped_with_reason:
 *   Any unrecognized skip reason silently became "not_required", bypassing rescue.
 *   Fix: unrecognized reasons now map to "failed" (fail-closed).
 */

import { describe, it, expect } from "vitest";
import { buildTerminalDecisionEvidenceFromSession, resolveRcpSynthState } from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { isTrustedSynthesisCompletionMetadata } from "../../server/lib/runtime/synthesis-completion-guard";

// A body long enough to trigger the old synthesized-presence inference.
const STALE_BODY = "A".repeat(400);

describe("Loophole 1 — synthesisStatus fallback: body presence alone must not imply completed", () => {
  it("body present + no explicit status + no metadata triplet → synthesisStatus null", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        // No synthesisStatus, synthesisFinalStatus, synthesisFinishedAt, synthesisMs,
        // or synthesisOutputChars — simulates a pre-D-2 failed row with body residue.
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
    // synthesisState should NOT be "completed"
    expect(evidence.synthesisState).not.toBe("completed");
  });

  it("body present + no explicit status + partial metadata (missing synthesisFinishedAt) → synthesisStatus null", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisMs: "3500",
        synthesisOutputChars: "400",
        // synthesisFinishedAt is missing — triplet is incomplete
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("body present + no explicit status + partial metadata (synthesisOutputChars < 150) → synthesisStatus null", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "100",   // < 150 threshold
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("body present + no explicit status + FULL metadata triplet → synthesisStatus 'completed' (legacy compat)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "400",   // ≥ 150
      },
    });
    expect(evidence.synthesisStatus).toBe("completed");
  });

  // ── Invalid metadata edge cases (regression for Task #2763 reviewer feedback) ──

  it("synthesisFinishedAt is empty string → rejected (not trusted completion)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "",          // empty string — must NOT pass
        synthesisMs: "3500",
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisFinishedAt is whitespace → rejected (not trusted completion)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "   ",       // whitespace-only
        synthesisMs: "3500",
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisMs is null → rejected (Number(null)==0 must not be trusted)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: null,                // null coerces to 0 — must NOT pass
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisMs is empty string → rejected (Number('')==0 must not be trusted)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "",                  // empty string coerces to 0 — must NOT pass
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisMs is undefined → rejected", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: undefined,
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisMs is whitespace-only → rejected (Number(' ')==0 must not be trusted)", () => {
    // Number(" ") === 0, which is finite and non-negative — the predicate must
    // explicitly trim and reject whitespace-only strings before numeric coercion.
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "   ",             // whitespace-only — must NOT pass
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisOutputChars is whitespace-only → rejected (Number(' ')==0 must not be trusted)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "   ",    // whitespace-only — must NOT pass
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisMs is negative → rejected (non-negative required)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "-1",
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisOutputChars is null → rejected (Number(null)==0 must not be trusted)", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: null,       // null coerces to 0 — must NOT pass
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("synthesisOutputChars is empty string → rejected", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "",         // empty string coerces to 0 — must NOT pass
      },
    });
    expect(evidence.synthesisStatus).toBeNull();
  });

  it("explicit synthesisStatus stamp takes precedence over metadata triplet", () => {
    // When synthesisStatus is explicitly stamped, use it directly — never override.
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisStatus: "failed",
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisStatus).toBe("failed");
  });
});

describe("Loophole 2 — unknown skipped_with_reason must map to 'failed' (fail-closed)", () => {
  it("unrecognized synthesisSkippedReason → synthesisState 'failed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "some_future_reason_not_yet_listed",
      },
    });
    expect(evidence.synthesisState).toBe("failed");
  });

  it("empty synthesisSkippedReason → synthesisState 'failed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "",
      },
    });
    expect(evidence.synthesisState).toBe("failed");
  });

  it("known reason 'par_prompt_grounded_advisory_generated' → synthesisState 'not_required'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "par_prompt_grounded_advisory_generated",
      },
    });
    expect(evidence.synthesisState).toBe("not_required");
  });

  it("known prefix 'no_phase_outputs...' → synthesisState 'not_required'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "no_phase_outputs_available",
      },
    });
    expect(evidence.synthesisState).toBe("not_required");
  });

  it("known prefix 'all_phases_timed_out...' → synthesisState 'not_required'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "all_phases_timed_out_before_synthesis",
      },
    });
    expect(evidence.synthesisState).toBe("not_required");
  });

  it("known reason 'synthesized_output_already_present' + no metadata → synthesisState 'failed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "synthesized_output_already_present",
        // No metadata triplet — so cannot confirm prior completion
      },
    });
    expect(evidence.synthesisState).toBe("failed");
  });

  it("known reason 'synthesized_output_already_present' + full metadata → synthesisState 'completed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      synthesizedOutput: STALE_BODY,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "synthesized_output_already_present",
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z",
        synthesisMs: "3500",
        synthesisOutputChars: "400",
      },
    });
    expect(evidence.synthesisState).toBe("completed");
  });

  it("known prefix 'synthesis_threw_before_completion' → synthesisState 'failed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession({
      id: 1,
      adaptiveIntelligence: {
        synthesisStatus: "skipped_with_reason",
        synthesisSkippedReason: "synthesis_threw_before_completion_v2",
      },
    });
    expect(evidence.synthesisState).toBe("failed");
  });
});

// ── Phase-controller re-entry predicate ────────────────────────────────────────
//
// isTrustedSynthesisCompletionMetadata is the shared predicate imported by
// phase-controller.ts for its re-entry skip decision.  These tests prove that
// the SAME strict null/whitespace guards applied in canonical-publication-decision
// also hold for the phase-controller path.  A malformed metadata field must
// cause the predicate to return false so phase-controller proceeds with normal
// synthesis instead of silently reusing a potentially-stale body.
//
describe("phase-controller re-entry: isTrustedSynthesisCompletionMetadata invariants", () => {
  const VALID_TRIPLET = {
    synthesisFinishedAt: "2026-08-07T12:00:00.000Z",
    synthesisMs: "4200",
    synthesisOutputChars: "380",
  };

  it("valid full triplet → returns true (re-entry skip is allowed)", () => {
    expect(isTrustedSynthesisCompletionMetadata(VALID_TRIPLET)).toBe(true);
  });

  it("synthesisFinishedAt is empty string → returns false (whitespace guard)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisFinishedAt: "",
    })).toBe(false);
  });

  it("synthesisFinishedAt is whitespace-only → returns false (whitespace guard)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisFinishedAt: "   ",
    })).toBe(false);
  });

  it("synthesisFinishedAt is null → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisFinishedAt: null,
    })).toBe(false);
  });

  it("synthesisFinishedAt is missing → returns false", () => {
    const { synthesisFinishedAt: _omit, ...rest } = VALID_TRIPLET;
    expect(isTrustedSynthesisCompletionMetadata(rest)).toBe(false);
  });

  it("synthesisMs is null → returns false (Number(null)==0 must not pass)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisMs: null,
    })).toBe(false);
  });

  it("synthesisMs is empty string → returns false (Number('')==0 must not pass)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisMs: "",
    })).toBe(false);
  });

  it("synthesisMs is whitespace-only → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisMs: "  ",
    })).toBe(false);
  });

  it("synthesisMs is negative → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisMs: "-1",
    })).toBe(false);
  });

  it("synthesisOutputChars is null → returns false (Number(null)==0 must not pass)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisOutputChars: null,
    })).toBe(false);
  });

  it("synthesisOutputChars is empty string → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisOutputChars: "",
    })).toBe(false);
  });

  it("synthesisOutputChars is 149 → returns false (below 150 floor)", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisOutputChars: "149",
    })).toBe(false);
  });

  it("synthesisOutputChars is exactly 150 → returns true", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      ...VALID_TRIPLET,
      synthesisOutputChars: "150",
    })).toBe(true);
  });

  it("partial triplet (only synthesisFinishedAt) → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({
      synthesisFinishedAt: "2026-08-07T12:00:00.000Z",
    })).toBe(false);
  });

  it("empty object → returns false", () => {
    expect(isTrustedSynthesisCompletionMetadata({})).toBe(false);
  });
});

// ── runCanonicalPublicationForSession override (resolveRcpSynthState) ──────────
//
// Task #2763 fix: the _rcpSynthState override in runCanonicalPublicationForSession
// previously forced synthesisState="completed" when synthesisAttempted===true AND
// a synthesized_output candidate was present — without checking the metadata triplet.
// A partial/failed synthesis that stamped synthesisAttempted=true and left a body
// would bypass the fix and still be treated as completed.
//
// resolveRcpSynthState is the exported pure helper that encapsulates this override
// logic.  All three conditions (body, attempted, metadataTrusted) must be true.
//
describe("resolveRcpSynthState — CPA override requires full triplet (Task #2763)", () => {
  it("all three true → 'completed' override fires", () => {
    expect(resolveRcpSynthState(true, true, true, "not_required")).toBe("completed");
  });

  it("body + attempted, metadata NOT trusted → override does NOT fire → uses evidenceSynthesisState", () => {
    expect(resolveRcpSynthState(true, true, false, "not_required")).toBe("not_required");
  });

  it("body + attempted, metadata NOT trusted → falls back to evidenceSynthesisState even when it is 'failed'", () => {
    expect(resolveRcpSynthState(true, true, false, "failed")).toBe("failed");
  });

  it("body + attempted, metadata NOT trusted, evidenceSynthesisState null → 'not_scheduled' (synthesisAttempted alone cannot produce 'completed')", () => {
    // synthesisAttempted=true without trusted metadata should NOT yield "completed".
    // The only path to "completed" is all three conditions (body + attempted + metadata).
    expect(resolveRcpSynthState(true, true, false, null)).toBe("not_scheduled");
  });

  it("body present, NOT attempted, metadata trusted → override does NOT fire (attempted gate)", () => {
    expect(resolveRcpSynthState(true, false, true, "not_required")).toBe("not_required");
  });

  it("body absent, attempted + trusted → override does NOT fire (body gate)", () => {
    expect(resolveRcpSynthState(false, true, true, "not_required")).toBe("not_required");
  });

  it("all false, evidenceSynthesisState 'not_scheduled' → 'not_scheduled'", () => {
    expect(resolveRcpSynthState(false, false, false, "not_scheduled")).toBe("not_scheduled");
  });

  it("all false, evidenceSynthesisState null → 'not_scheduled' (synthesisAttempted=false fallback)", () => {
    expect(resolveRcpSynthState(false, false, false, null)).toBe("not_scheduled");
  });

  it("body + metadata trusted, NOT attempted → evidenceSynthesisState returned (attempted is a hard gate)", () => {
    expect(resolveRcpSynthState(true, false, true, "not_required")).toBe("not_required");
  });
});
