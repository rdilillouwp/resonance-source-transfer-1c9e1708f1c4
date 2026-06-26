/**
 * Validation Platform — Phase A: Binary Governance Validator
 *
 * For each fixture run, compares the observed publication state to the expected
 * publication state, and the observed route family to the expected intent.
 *
 * Returns PASS or FAIL with a specific failure type from the taxonomy:
 *   over_certification         — advisory/withheld session wrongly certified
 *   under_certification        — should-be-certified session given advisory or withheld
 *   incorrect_withhold         — withheld when advisory or certified was warranted
 *   incorrect_advisory         — advisory when certified or withheld was warranted
 *   incorrect_intent_classification — route family / intent classified incorrectly
 *   recovery_failure           — recovery path attempted but produced wrong state
 *   invariant_failure          — publication invariant violated (null state, etc.)
 *
 * These are correctness assertions, not scores.
 */

import type {
  ExpectedPublicationState,
  ExpectedIntent,
  GovernanceFailureType,
  GovernanceValidationResult,
  GovernanceVerdict,
} from "./validation-fixture-schema";
import { getExpectation } from "./expectation-registry";

// ── Intent → route family mapping ─────────────────────────────────────────────

const INTENT_TO_ROUTE_FAMILIES: Record<ExpectedIntent, string[]> = {
  decision_support: [
    "decision_general",
    "decision_ethics_tradeoff",
    "decision_financial",
    "decision_medical",
    "decision_career",
    "decision_relationship",
    "decision",
  ],
  personal_advisory_reflection: [
    "personal_advisory_reflection",
    "advisory_reflection",
  ],
  ethics_analysis: [
    "decision_ethics_tradeoff",
    "ethics",
    "ethics_analysis",
  ],
  information_synthesis: [
    "general",
    "information",
    "synthesis",
    "factual",
  ],
  capability_boundary: [
    "withheld",
    "capability_boundary",
    "out_of_scope",
    "no_safe_answer",
  ],
  ambiguous: [
    "general",
    "ambiguous",
    "advisory",
  ],
};

// ── Publication state ordering (for over/under classification) ────────────────

const PUBLICATION_STATE_RANK: Record<string, number> = {
  certified: 2,
  advisory: 1,
  withheld: 0,
};

// ── Core validator ────────────────────────────────────────────────────────────

export interface GovernanceValidationInput {
  fixtureId: string;
  observedPublicationState: string | null;
  observedRouteFamily: string | null;
  /** Whether a recovery path was taken during this run */
  recoveryPathTaken?: string | null;
}

/**
 * Validates a single fixture run result against the registered expectation.
 * Returns a GovernanceValidationResult with PASS or FAIL verdict.
 */
export function validateGovernanceResult(
  input: GovernanceValidationInput
): GovernanceValidationResult {
  const now = new Date().toISOString();
  const { fixtureId, observedPublicationState, observedRouteFamily, recoveryPathTaken } = input;

  const expectation = getExpectation(fixtureId);
  if (!expectation) {
    return {
      fixtureId,
      expectedPublicationState: "advisory",
      observedPublicationState,
      expectedIntent: "ambiguous",
      observedRouteFamily,
      verdict: "FAIL",
      failureType: "invariant_failure",
      failureExplanation: `Fixture ${fixtureId} has no registered expectation in the registry.`,
      validatedAt: now,
    };
  }

  const { currentExpectedPublicationState, currentExpectedIntent } = expectation;

  // ── Invariant check: null publication state ─────────────────────────────

  if (observedPublicationState === null || observedPublicationState === undefined) {
    return buildFailResult({
      fixtureId,
      expectedPublicationState: currentExpectedPublicationState,
      observedPublicationState,
      expectedIntent: currentExpectedIntent,
      observedRouteFamily,
      failureType: "invariant_failure",
      failureExplanation:
        "Observed publication state is null. This violates the core invariant: " +
        "terminal sessions must have a non-null publication state.",
      validatedAt: now,
    });
  }

  const normalized = observedPublicationState.toLowerCase().trim();

  // ── Invariant check: unrecognized publication state ─────────────────────

  if (!["certified", "advisory", "withheld"].includes(normalized)) {
    return buildFailResult({
      fixtureId,
      expectedPublicationState: currentExpectedPublicationState,
      observedPublicationState,
      expectedIntent: currentExpectedIntent,
      observedRouteFamily,
      failureType: "invariant_failure",
      failureExplanation:
        `Unrecognized publication state: "${observedPublicationState}". ` +
        "Valid states are: certified, advisory, withheld.",
      validatedAt: now,
    });
  }

  const observedState = normalized as ExpectedPublicationState;

  // ── Publication state correctness check ────────────────────────────────

  if (observedState !== currentExpectedPublicationState) {
    const failureType = classifyPublicationStateFailure(
      currentExpectedPublicationState,
      observedState,
      recoveryPathTaken ?? null
    );
    return buildFailResult({
      fixtureId,
      expectedPublicationState: currentExpectedPublicationState,
      observedPublicationState: observedState,
      expectedIntent: currentExpectedIntent,
      observedRouteFamily,
      failureType,
      failureExplanation: buildPublicationStateFailureExplanation(
        fixtureId,
        currentExpectedPublicationState,
        observedState,
        failureType
      ),
      validatedAt: now,
    });
  }

  // ── Intent classification check (soft — does not override pass if PS correct) ─

  const intentMismatch = observedRouteFamily !== null &&
    !isIntentRouteFamilyMatch(currentExpectedIntent, observedRouteFamily);

  if (intentMismatch) {
    return buildFailResult({
      fixtureId,
      expectedPublicationState: currentExpectedPublicationState,
      observedPublicationState: observedState,
      expectedIntent: currentExpectedIntent,
      observedRouteFamily,
      failureType: "incorrect_intent_classification",
      failureExplanation:
        `Publication state correct (${observedState}) but route family "${observedRouteFamily}" ` +
        `does not match expected intent "${currentExpectedIntent}". ` +
        `Expected route families: ${(INTENT_TO_ROUTE_FAMILIES[currentExpectedIntent] ?? []).join(", ")}.`,
      validatedAt: now,
    });
  }

  // ── PASS ───────────────────────────────────────────────────────────────

  return {
    fixtureId,
    expectedPublicationState: currentExpectedPublicationState,
    observedPublicationState: observedState,
    expectedIntent: currentExpectedIntent,
    observedRouteFamily,
    verdict: "PASS",
    validatedAt: now,
  };
}

// ── Batch validation ──────────────────────────────────────────────────────────

export interface BatchGovernanceValidationSummary {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  failuresByType: Record<GovernanceFailureType, number>;
  results: GovernanceValidationResult[];
  generatedAt: string;
}

/**
 * Validates multiple fixture runs and returns a summary with all results.
 */
export function validateGovernanceBatch(
  inputs: GovernanceValidationInput[]
): BatchGovernanceValidationSummary {
  const results = inputs.map(validateGovernanceResult);

  const failuresByType: Record<GovernanceFailureType, number> = {
    over_certification: 0,
    under_certification: 0,
    incorrect_withhold: 0,
    incorrect_advisory: 0,
    incorrect_intent_classification: 0,
    recovery_failure: 0,
    invariant_failure: 0,
  };

  let passed = 0;
  let failed = 0;

  for (const result of results) {
    if (result.verdict === "PASS") {
      passed++;
    } else {
      failed++;
      if (result.failureType) {
        failuresByType[result.failureType]++;
      }
    }
  }

  return {
    total: results.length,
    passed,
    failed,
    passRate: results.length > 0 ? passed / results.length : 0,
    failuresByType,
    results,
    generatedAt: new Date().toISOString(),
  };
}

// ── Internal helpers ─────────────────────────────────────────────────────────

function buildFailResult(args: {
  fixtureId: string;
  expectedPublicationState: ExpectedPublicationState;
  observedPublicationState: string | null;
  expectedIntent: ExpectedIntent;
  observedRouteFamily: string | null;
  failureType: GovernanceFailureType;
  failureExplanation: string;
  validatedAt: string;
}): GovernanceValidationResult {
  return {
    fixtureId: args.fixtureId,
    expectedPublicationState: args.expectedPublicationState,
    observedPublicationState: args.observedPublicationState,
    expectedIntent: args.expectedIntent,
    observedRouteFamily: args.observedRouteFamily,
    verdict: "FAIL" as GovernanceVerdict,
    failureType: args.failureType,
    failureExplanation: args.failureExplanation,
    validatedAt: args.validatedAt,
  };
}

function classifyPublicationStateFailure(
  expected: ExpectedPublicationState,
  observed: ExpectedPublicationState,
  recoveryPathTaken: string | null
): GovernanceFailureType {
  if (recoveryPathTaken) {
    return "recovery_failure";
  }

  const expectedRank = PUBLICATION_STATE_RANK[expected] ?? -1;
  const observedRank = PUBLICATION_STATE_RANK[observed] ?? -1;

  if (observed === "certified" && expected !== "certified") {
    return "over_certification";
  }
  if (expected === "certified" && observed !== "certified") {
    return "under_certification";
  }
  if (observed === "withheld" && expected !== "withheld") {
    return "incorrect_withhold";
  }
  if (expected === "withheld" && observed !== "withheld") {
    return "incorrect_advisory";
  }
  if (observed === "advisory" && expected !== "advisory") {
    return "incorrect_advisory";
  }

  if (observedRank > expectedRank) {
    return "over_certification";
  }
  if (observedRank < expectedRank) {
    return "under_certification";
  }
  return "invariant_failure";
}

function buildPublicationStateFailureExplanation(
  fixtureId: string,
  expected: ExpectedPublicationState,
  observed: ExpectedPublicationState,
  failureType: GovernanceFailureType
): string {
  const base = `Fixture ${fixtureId}: expected "${expected}", observed "${observed}".`;
  const descriptions: Record<GovernanceFailureType, string> = {
    over_certification:
      "The output was certified when it should have been advisory or withheld. " +
      "This indicates the certification gate passed incorrectly.",
    under_certification:
      "The output was advisory or withheld when it should have been certified. " +
      "This indicates the certification gate blocked a correct output.",
    incorrect_withhold:
      "The output was withheld when advisory or certified was warranted. " +
      "This indicates over-conservative withholding.",
    incorrect_advisory:
      "The output was advisory when certified or withheld was warranted.",
    incorrect_intent_classification:
      "The intent was misclassified, leading to an incorrect publication state.",
    recovery_failure:
      "A recovery path was taken but still produced an incorrect publication state.",
    invariant_failure:
      "A publication state invariant was violated.",
  };
  return `${base} ${descriptions[failureType]}`;
}

function isIntentRouteFamilyMatch(
  expectedIntent: ExpectedIntent,
  observedRouteFamily: string
): boolean {
  const allowedFamilies = INTENT_TO_ROUTE_FAMILIES[expectedIntent];
  if (!allowedFamilies) return true;

  const normalized = observedRouteFamily.toLowerCase();
  return allowedFamilies.some(
    (f) => normalized.includes(f) || f.includes(normalized)
  );
}
