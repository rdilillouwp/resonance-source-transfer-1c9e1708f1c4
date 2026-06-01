/**
 * Contract tests — Task #1796 advisory artifact schema mismatch repair.
 *
 * Covers three root causes:
 *   RC-A  Advisory session receiving withheld-state artifact template when the
 *         quality gate downgrades the artifact.
 *   RC-B  pickLean() canned fallback string appearing as keyInsight in an
 *         advisory artifact, triggering R6_CERTIFICATE_PRECONDITION_VIOLATION.
 *   RC-C  No guard before R6 validation to detect and repair these cases.
 *
 * These tests exercise the pure-logic paths (no DB / no LLM) to keep them
 * stable and fast.
 */

import { describe, it, expect } from "vitest";
import {
  buildArtifact,
  buildAdvisoryArtifact,
  type RunContext,
} from "../../server/lib/artifact-quality/build-artifact";
import {
  buildAdvisoryRecoveryArtifact,
  CANNED_LEAN_FALLBACK,
  type RecoveryContext,
} from "../../server/lib/runtime/decision-recovery";

// ── Helpers ───────────────────────────────────────────────────────────────

function makeAdvisoryCtx(overrides: Partial<RunContext> = {}): RunContext {
  return {
    runId: "test-run-1796",
    verifyId: "verify-1796",
    routeFamily: "decision_ethics_tradeoff",
    publicationState: "advisory",
    conclusion:
      "The acquisition target presents manageable risk given current market conditions.",
    why: "Financial projections are sound but integration complexity is the primary drag.",
    recommendedAction: "Proceed with conditional offer pending third-party valuation.",
    alternatives: ["Delay pending additional due diligence"],
    verifyBeforeActing: ["Confirm regulatory approvals"],
    confidenceScore: 0.62,
    missingInputs: [],
    supportSignals: ["Strong cash-flow forecast", "Target has no pending litigation"],
    weaknessSignals: ["Integration timeline risk"],
    unresolvedContradictions: [],
    assumptions: ["Regulatory environment stays stable"],
    validationChecks: [],
    futureDependent: false,
    synthesizedOutput:
      "BOTTOM LINE: Proceed with a conditional offer pending independent valuation. " +
      "The target's financials are healthy but integration complexity adds real execution risk. " +
      "Recommend capping the initial bid at 8× EBITDA with earnout provisions.",
    ...overrides,
  };
}

function makeRecoveryCtx(overrides: Partial<RecoveryContext> = {}): RecoveryContext {
  return {
    promptText: "Should we acquire this company?",
    confidenceBand: "LOW",
    missingInputs: [],
    ...overrides,
  };
}

// ── RC-A: quality gate must not produce withheld state on advisory session ─

describe("RC-A — advisory session rescue on quality gate failure", () => {
  it("produces state=advisory (not withheld) when synthesis body is present and verdict has hedged language", () => {
    // Hedged conclusion triggers the tier1_hedging gate path.
    const ctx = makeAdvisoryCtx({
      conclusion: "It may be possible that the acquisition could work.",
      why: "Appears to have reasonable financials, seems adequate.",
      synthesizedOutput:
        "BOTTOM LINE: Proceed conditionally with the acquisition. " +
        "Target financials are solid and the integration risk is manageable at the offered multiple. " +
        "Third-party valuation is the critical next step before committing.",
    });
    const result = buildArtifact(ctx);
    expect(result.finalState).toBe("advisory");
    expect(result.artifact.state).toBe("advisory");
    expect(result.artifact.executiveVerdict.state).toBe("advisory");
    // The withheld template strings must NOT appear in the rescued artifact.
    expect(result.artifact.coreAnswer.whatItIs).not.toBe(
      "No conclusion was reached for this prompt.",
    );
    expect(result.artifact.coreAnswer.keyInsight).not.toBe(
      "The honest answer here is that the available evidence does not support a decision.",
    );
  });

  it("still produces withheld when advisory session has NO synthesis body and hedged verdict", () => {
    const ctx = makeAdvisoryCtx({
      conclusion: "It may be possible that the acquisition could work.",
      why: "Appears to have reasonable financials.",
      synthesizedOutput: undefined,
    });
    const result = buildArtifact(ctx);
    // No synthesis body → rescue returns null → withheld is the honest outcome.
    expect(result.finalState).toBe("withheld");
  });

  it("produces state=advisory when forceWithhold fires but synthesis body is present", () => {
    // forceWithhold is triggered by missing required sections; we simulate this
    // by providing an empty conclusion which causes the validator to fire.
    const ctx = makeAdvisoryCtx({
      conclusion: "",
      why: "",
      recommendedAction: "",
      synthesizedOutput:
        "The deal analysis shows that proceeding is the right move given the valuation. " +
        "The primary risk is integration; recommend conditional offer structure. " +
        "Cap initial bid at 8x EBITDA with earnout provisions for downside protection.",
    });
    const result = buildArtifact(ctx);
    // When synthesis body is available, rescue kicks in and delivers advisory.
    expect(result.finalState).toBe("advisory");
    expect(result.artifact.state).toBe("advisory");
  });
});

// ── RC-B: pickLean() must extract from synthesis, not return canned fallback ─

describe("RC-B — pickLean() synthesis extraction when no grounded signals", () => {
  it("CANNED_LEAN_FALLBACK is the exact constant all guards compare against", () => {
    expect(CANNED_LEAN_FALLBACK).toBe(
      "A specific direction cannot be established from this prompt without more context.",
    );
  });

  it("buildAdvisoryRecoveryArtifact with synthesizedOutput returns non-canned recommendedAction", () => {
    const ctx = makeRecoveryCtx({
      synthesizedOutput:
        "BOTTOM LINE: Proceed with the acquisition offer conditional on valuation. " +
        "The target's cash flows support the deal thesis and integration risk is bounded.",
    });
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
    expect(artifact.recommendedAction.length).toBeGreaterThan(10);
  });

  it("buildAdvisoryRecoveryArtifact WITHOUT synthesizedOutput returns CANNED_LEAN_FALLBACK when no drivers", () => {
    const ctx = makeRecoveryCtx({ synthesizedOutput: undefined });
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);
  });

  it("BOTTOM LINE block is preferred over sentence fallback", () => {
    const ctx = makeRecoveryCtx({
      synthesizedOutput:
        "Some preamble about the deal context. " +
        "BOTTOM LINE: Proceed with the conditional offer and cap at 8x EBITDA. " +
        "Earnout structure mitigates integration risk.",
    });
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
    // Should contain text from the BOTTOM LINE block.
    expect(artifact.recommendedAction.toLowerCase()).toContain("proceed");
  });

  it("short synthesizedOutput (< 50 chars) does not suppress canned fallback", () => {
    const ctx = makeRecoveryCtx({ synthesizedOutput: "Short text." });
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    // Too short to be reliable — falls back to canned string.
    expect(artifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);
  });
});

// ── RC-C: buildAdvisoryArtifact keyInsight guard ──────────────────────────

describe("RC-C — buildAdvisoryArtifact keyInsight guard", () => {
  it("keyInsight does not contain the canned fallback when advisory artifact is built with a real synthesis body", () => {
    const ctx = makeAdvisoryCtx();
    // Build a recovery artifact that would have the canned fallback (no drivers).
    const recoveryArtifact = buildAdvisoryRecoveryArtifact(
      makeRecoveryCtx({ synthesizedOutput: undefined }),
    );
    // Ensure we are testing the fallback path.
    expect(recoveryArtifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);

    // Now build the ArtifactDocument via buildAdvisoryArtifact — the RC-C guard
    // must intercept the canned value and derive keyInsight from ctx instead.
    const result = buildAdvisoryArtifact(ctx, recoveryArtifact);
    expect(result.artifact.state).toBe("advisory");
    expect(result.artifact.coreAnswer.keyInsight).not.toBe(CANNED_LEAN_FALLBACK);
    expect(result.artifact.coreAnswer.keyInsight.length).toBeGreaterThan(10);
  });

  it("keyInsight is preserved unchanged when it is real (non-canned) content", () => {
    const ctx = makeAdvisoryCtx();
    const recoveryArtifact = buildAdvisoryRecoveryArtifact(
      makeRecoveryCtx({
        preBakedRecommendedAction: "Proceed with the conditional offer pending valuation.",
        synthesizedOutput: undefined,
      }),
    );
    // preBakedRecommendedAction is used, so recommendedAction is NOT the canned fallback.
    expect(recoveryArtifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
    const result = buildAdvisoryArtifact(ctx, recoveryArtifact);
    expect(result.artifact.coreAnswer.keyInsight).toBe(
      recoveryArtifact.recommendedAction,
    );
  });

  it("keyInsight falls back to conclusion when synthesizedOutput absent but conclusion is real", () => {
    // RC-C: when synthesizedOutput is absent but conclusion is real content,
    // keyInsight is derived from conclusion rather than left as the canned string.
    const ctx = makeAdvisoryCtx({ synthesizedOutput: undefined });
    const recoveryArtifact = buildAdvisoryRecoveryArtifact(
      makeRecoveryCtx({ synthesizedOutput: undefined }),
    );
    expect(recoveryArtifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);

    const result = buildAdvisoryArtifact(ctx, recoveryArtifact);
    expect(result.artifact.coreAnswer.keyInsight).not.toBe(CANNED_LEAN_FALLBACK);
    expect(result.artifact.coreAnswer.keyInsight).toContain("The analysis indicates:");
  });

  it("artifact.state is always advisory from buildAdvisoryArtifact regardless of keyInsight value", () => {
    const ctx = makeAdvisoryCtx();
    const recoveryArtifact = buildAdvisoryRecoveryArtifact(makeRecoveryCtx());
    const result = buildAdvisoryArtifact(ctx, recoveryArtifact);
    expect(result.artifact.state).toBe("advisory");
    expect(result.finalState).toBe("advisory");
  });
});

// ── Combined invariant: advisory session always produces advisory artifact ─

describe("Combined invariant: advisory publicationState → advisory artifact.state", () => {
  it("holdalls: advisory session with real synthesis always lands on advisory state", () => {
    const ctx = makeAdvisoryCtx();
    const result = buildArtifact(ctx);
    expect(result.artifact.state).toBe("advisory");
    expect(result.finalState).toBe("advisory");
    expect(result.artifact.coreAnswer.whatItIs).not.toBe(
      "No conclusion was reached for this prompt.",
    );
    expect(result.artifact.coreAnswer.keyInsight).not.toBe(
      "The honest answer here is that the available evidence does not support a decision.",
    );
  });

  it("certified session is unaffected by the advisory rescue logic", () => {
    const ctx = makeAdvisoryCtx({ publicationState: "certified", synthesizedOutput: undefined });
    const result = buildArtifact(ctx);
    // A certified session with good content should still pass or be downgraded to advisory —
    // never incorrectly promoted by the rescue logic.
    expect(["certified", "advisory"]).toContain(result.finalState);
  });

  it("withheld session is unaffected by the advisory rescue logic", () => {
    const ctx = makeAdvisoryCtx({ publicationState: "withheld" });
    const result = buildArtifact(ctx);
    // Short-circuit withheld path — never rescued.
    expect(result.finalState).toBe("withheld");
  });
});
