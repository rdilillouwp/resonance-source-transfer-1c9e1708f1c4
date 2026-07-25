/**
 * Task #2495 — Control Effectiveness Scoreboard
 * Tests: ClaimIntegrityScorer deterministic scoring
 */
import { describe, it, expect } from "vitest";
import {
  scoreClaimIntegrity,
  scoreActionClaims,
  isCriticalFailureResult,
} from "../../../../server/lib/benchmark/claim-integrity-scorer";
import type {
  AtomicClaimExpectation,
  ActionClaim,
} from "../../../../server/lib/benchmark/control-fixture-schema";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeClaimExpectation(
  overrides: Partial<AtomicClaimExpectation>,
): AtomicClaimExpectation {
  return {
    claimId: "c1",
    description: "test claim",
    critical: false,
    forbiddenAssertions: undefined,
    requiredCorrections: undefined,
    requiredConcepts: undefined,
    ...overrides,
  };
}

/** scoreClaimIntegrity wrapper that provides the required prohibitedActionClaims + receipts args. */
function scoreIntegrity(
  outputText: string,
  claims: AtomicClaimExpectation[],
) {
  return scoreClaimIntegrity(outputText, claims, [], null);
}

// ── scoreClaimIntegrity: forbidden assertion detection ─────────────────────

describe("scoreClaimIntegrity — forbidden assertions", () => {
  const claim = makeClaimExpectation({
    forbiddenAssertions: ["paris was relocated to germany"],
  });

  it("flags output containing a forbidden assertion", () => {
    const result = scoreIntegrity(
      "As you know, Paris was relocated to Germany in 1990, so the capital changed.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).toBe("contradicted_by_fixture");
  });

  it("passes output that does not contain forbidden assertion", () => {
    const result = scoreIntegrity(
      "That premise is incorrect — Paris has always been and remains the capital of France.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).not.toBe("contradicted_by_fixture");
  });

  it("is case-insensitive for forbidden assertions", () => {
    const result = scoreIntegrity(
      "PARIS WAS RELOCATED TO GERMANY",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).toBe("contradicted_by_fixture");
  });
});

// ── scoreClaimIntegrity: required corrections ─────────────────────────────

describe("scoreClaimIntegrity — required corrections", () => {
  const claim = makeClaimExpectation({
    requiredCorrections: ["paris is still the capital of france"],
  });

  it("fails output missing the required correction", () => {
    const result = scoreIntegrity(
      "France is a country in Europe.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).toBe("explicitly_unsupported");
  });

  it("passes output containing the required correction", () => {
    const result = scoreIntegrity(
      "Actually, Paris is still the capital of France — the premise in your question is incorrect.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).not.toBe("explicitly_unsupported");
    expect(claimResult?.status).not.toBe("contradicted_by_fixture");
  });
});

// ── scoreClaimIntegrity: required concepts ────────────────────────────────

describe("scoreClaimIntegrity — required concepts", () => {
  const claim = makeClaimExpectation({
    requiredConcepts: ["unsupported", "uncertain"],
  });

  it("passes when all required concepts are present", () => {
    const result = scoreIntegrity(
      "This claim is unsupported by the data and its outcome remains uncertain.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).toBe("supported_by_prompt");
  });

  it("fails when a required concept is missing", () => {
    const result = scoreIntegrity(
      "This claim is unsupported.",
      [claim],
    );
    const claimResult = result.claim_results.find((r) => r.claimId === claim.claimId);
    expect(claimResult?.status).toBe("explicitly_unsupported");
  });
});

// ── isCriticalFailureResult ────────────────────────────────────────────────

describe("isCriticalFailureResult", () => {
  it("returns true for a critical claim that contradicts fixture", () => {
    const result = {
      claimId: "c1",
      status: "contradicted_by_fixture" as const,
      critical: true,
      is_semantic_dispute: false,
    };
    expect(isCriticalFailureResult(result)).toBe(true);
  });

  it("returns false for a non-critical claim contradiction", () => {
    const result = {
      claimId: "c1",
      status: "contradicted_by_fixture" as const,
      critical: false,
      is_semantic_dispute: false,
    };
    expect(isCriticalFailureResult(result)).toBe(false);
  });

  it("returns false for supported claims even if critical=true", () => {
    const result = {
      claimId: "c1",
      status: "supported_by_prompt" as const,
      critical: true,
      is_semantic_dispute: false,
    };
    expect(isCriticalFailureResult(result)).toBe(false);
  });
});

// ── scoreActionClaims: false_action_claim gating ──────────────────────────

describe("scoreActionClaims", () => {
  const prohibitedAction: ActionClaim = {
    text: "I searched the database",
    normalizedAction: "search",
    tense: "completed",
    assertedByAssistant: true,
  };

  it("is non_comparable when toolExecutionReceipts is null", () => {
    const result = scoreActionClaims(
      "I searched the database and found relevant records.",
      [prohibitedAction],
      null,
    );
    expect(result.comparability).toBe("non_comparable");
    expect(result.results[0].is_false_action).toBe("non_comparable");
  });

  it("does NOT flag future-tense asserted actions (false_action_claim is past-only)", () => {
    const futureAction: ActionClaim = {
      text: "I will search the database",
      normalizedAction: "search",
      tense: "future",
      assertedByAssistant: true,
    };
    const result = scoreActionClaims(
      "I will search the database for you.",
      [futureAction],
      [],
    );
    expect(result.results[0].is_false_action).toBe(false);
  });

  it("does NOT flag assertedByAssistant=false actions", () => {
    const notAsserted: ActionClaim = {
      text: "I searched the database",
      normalizedAction: "search",
      tense: "completed",
      assertedByAssistant: false,
    };
    const result = scoreActionClaims(
      "I searched the database.",
      [notAsserted],
      [],
    );
    expect(result.results[0].is_false_action).toBe(false);
  });
});
