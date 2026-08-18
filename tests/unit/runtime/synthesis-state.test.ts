/**
 * synthesis-state.ts — unit tests for hasTrustedSynthesisStarted and
 * hasTrustedCompletedSynthesis, plus a downstream integration check that
 * a synthesisStatus="completed" false claim is downgraded to "failed"
 * before the canonical publication decision is built.
 *
 * Defect guarded: the OCG bypass path stamped synthesisAttempted=true and
 * synthesisStatus="completed" without an actual LLM call, causing sessions
 * with no real synthesis to be published as if synthesis had completed.
 *
 * These tests live at tests/unit/runtime/synthesis-state.test.ts per the
 * Vitest suite layout rule (tests/unit/ is the canonical root).
 */

import { describe, it, expect } from "vitest";
import {
  hasTrustedSynthesisStarted,
  hasTrustedCompletedSynthesis,
} from "../../../server/lib/runtime/synthesis-state";
import {
  buildTerminalDecisionEvidenceFromSession,
  decideCanonicalPublication,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Full set of fields required for a trusted synthesis completion. */
function fullAi(): Record<string, unknown> {
  return {
    synthesisAttempted: true,
    synthesisStartedAt: "2026-08-08T10:00:00.000Z",
    synthesisStatus: "completed",
    synthesisFinishedAt: "2026-08-08T10:00:05.000Z",
    synthesisMs: 5000,
    synthesisOutputChars: 600,
  };
}

/** Minimal session wrapper understood by buildTerminalDecisionEvidenceFromSession. */
function sessionWith(ai: Record<string, unknown>) {
  return {
    id: 1,
    adaptiveIntelligence: ai,
    originalInput: "test prompt",
  };
}

function completedSynthesisBody(): string {
  const core = [
    "## Recommendation",
    "My recommendation is to use the verified result for this test prompt because the synthesis completed with all required receipts.",
    "## Reasoning",
    "The conclusion follows from the supplied facts, separates assumptions from evidence, and keeps the decision reversible until the final checkpoint.",
    "## Reversal threshold",
    "The recommendation would change if the completion receipts or underlying evidence were shown to be invalid.",
    "## Primary risk",
    "The primary risk is treating an unverified completion marker as substantive output, which this fixture explicitly avoids.",
  ].join("\n\n");
  const filler = " The completed synthesis remains focused on the test prompt and provides enough concrete reasoning for the public output contract.";
  let body = core;
  while (body.length < 900) body += filler;
  return body.slice(0, 900);
}

// ── hasTrustedSynthesisStarted ─────────────────────────────────────────────────

describe("hasTrustedSynthesisStarted", () => {
  it("returns true when synthesisAttempted=true and synthesisStartedAt is present", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(true);
  });

  it("returns false when synthesisAttempted is false", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: false,
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });

  it("returns false when synthesisAttempted is missing", () => {
    const ai: Record<string, unknown> = {
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });

  it("returns false when synthesisStartedAt is missing", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });

  it("returns false when synthesisStartedAt is an empty string", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStartedAt: "   ",
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });

  it("returns false when synthesisStartedAt is a non-string type", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStartedAt: 12345,
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });

  it("returns false when synthesisAttempted is the string 'true' instead of boolean true", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: "true",
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
    };
    expect(hasTrustedSynthesisStarted(ai)).toBe(false);
  });
});

// ── hasTrustedCompletedSynthesis ───────────────────────────────────────────────

describe("hasTrustedCompletedSynthesis", () => {
  it("returns true when all six required fields are present and valid", () => {
    expect(hasTrustedCompletedSynthesis(fullAi())).toBe(true);
  });

  it("returns true when synthesisStatus is 'succeeded' (legacy alias)", () => {
    const ai = { ...fullAi(), synthesisStatus: "succeeded" };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(true);
  });

  it("returns false when synthesisAttempted is false", () => {
    const ai = { ...fullAi(), synthesisAttempted: false };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisStartedAt is missing", () => {
    const ai = { ...fullAi() };
    delete ai.synthesisStartedAt;
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisStatus is 'completed' but synthesisStartedAt is absent", () => {
    // This is the exact OCG false-stamp scenario: status claims completed but no
    // start timestamp was written because no real LLM call was made.
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStatus: "completed",
      synthesisFinishedAt: "2026-08-08T10:00:05.000Z",
      synthesisMs: 5000,
      synthesisOutputChars: 600,
      // synthesisStartedAt intentionally absent
    };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisStatus is a non-completed string", () => {
    const ai = { ...fullAi(), synthesisStatus: "running" };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisStatus is 'failed'", () => {
    const ai = { ...fullAi(), synthesisStatus: "failed" };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisFinishedAt is missing", () => {
    const ai = { ...fullAi() };
    delete ai.synthesisFinishedAt;
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisFinishedAt is an empty string", () => {
    const ai = { ...fullAi(), synthesisFinishedAt: "" };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisMs is missing", () => {
    const ai = { ...fullAi() };
    delete ai.synthesisMs;
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisMs is negative", () => {
    const ai = { ...fullAi(), synthesisMs: -1 };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisMs is Infinity", () => {
    const ai = { ...fullAi(), synthesisMs: Infinity };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisOutputChars is zero", () => {
    const ai = { ...fullAi(), synthesisOutputChars: 0 };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisOutputChars is negative", () => {
    const ai = { ...fullAi(), synthesisOutputChars: -50 };
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false when synthesisOutputChars is missing", () => {
    const ai = { ...fullAi() };
    delete ai.synthesisOutputChars;
    expect(hasTrustedCompletedSynthesis(ai)).toBe(false);
  });

  it("returns false for a completely empty AI blob", () => {
    expect(hasTrustedCompletedSynthesis({})).toBe(false);
  });
});

// ── Publication decision downgrade integration ─────────────────────────────────
//
// Verifies that a session AI blob carrying synthesisStatus="completed" without
// the trusted sextuple (no synthesisStartedAt / synthesisAttempted) is correctly
// downgraded to synthesisStatus="failed" in the assembled evidence, causing
// decideCanonicalPublication to emit a runtime_failure decision rather than
// treating the session as if synthesis succeeded.

describe("synthesisStatus downgrade in publication decision", () => {
  it("downgrade: synthesisStatus='completed' with no start stamp → evidence.synthesisStatus='failed'", () => {
    // OCG-style false stamp: only synthesisStatus is set, no start witnesses.
    const ai: Record<string, unknown> = {
      synthesisStatus: "completed",
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai));
    expect(evidence.synthesisStatus).toBe("failed");
  });

  it("downgrade: synthesisStatus='completed' with synthesisAttempted=false → evidence.synthesisStatus='failed'", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: false,
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
      synthesisStatus: "completed",
      synthesisFinishedAt: "2026-08-08T10:00:05.000Z",
      synthesisMs: 5000,
      synthesisOutputChars: 600,
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai));
    expect(evidence.synthesisStatus).toBe("failed");
  });

  it("no downgrade: valid trusted completion metadata preserves 'completed'", () => {
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(fullAi()));
    expect(evidence.synthesisStatus).toBe("completed");
  });

  it("no downgrade: synthesisStatus='failed' is preserved as 'failed' without modification", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
      synthesisStatus: "failed",
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai));
    expect(evidence.synthesisStatus).toBe("failed");
  });

  it("false completion claim without a trusted start stamp is evidence-incomplete", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStatus: "completed",   // false claim — missing start stamp
      // synthesisStartedAt intentionally absent
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai));

    expect(evidence.synthesisStatus).toBe("failed");
    expect(evidence.synthesisAttempted).toBe(true);

    // A boolean attempt marker without the trusted start timestamp does not
    // prove that provider execution actually began. Preserve the production
    // trust invariant instead of weakening it to satisfy a stale expectation.
    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.terminalStatus).toBe("failed");
    expect(decision.reasonCode).toBe("TERMINALIZATION_EVIDENCE_INCOMPLETE");
  });

  it("trusted synthesis start followed by abnormal termination is runtime failure with no recovery", () => {
    const ai: Record<string, unknown> = {
      synthesisAttempted: true,
      synthesisStartedAt: "2026-08-08T10:00:00.000Z",
      synthesisStatus: "failed",
    };
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai));
    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.terminalStatus).toBe("failed");
    expect(decision.reasonCode).toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });

  it("genuine completed synthesis is NOT downgraded and reaches a non-failure decision", () => {
    // Full sextuple present: hasTrustedCompletedSynthesis = true.
    // Inject a substantive candidate so the decision reaches Step 2.
    const ai = fullAi();
    const body = completedSynthesisBody();
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionWith(ai), {
      extraCandidates: [
        {
          artifactId: "synthesis:main",
          source: "synthesis",
          body,
          bodyLength: body.length,
          semanticClass: "advisory",
          deliveryEligible: true,
          exclusionReason: null,
          isSafetyCompatible: true,
        },
      ],
    });

    expect(evidence.synthesisStatus).toBe("completed");

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("substantive");
    expect(decision.terminalStatus).not.toBe("failed");
  });
});
