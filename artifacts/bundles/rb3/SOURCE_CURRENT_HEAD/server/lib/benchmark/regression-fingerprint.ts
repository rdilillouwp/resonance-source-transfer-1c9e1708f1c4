/**
 * Validation Platform — Phase B: Regression Fingerprint System
 *
 * Maintains a structured bug family registry mapping known failure patterns to:
 *   - Bug family ID
 *   - Description
 *   - Historical task references
 *   - Invariant that would have prevented it
 *   - Tests that should have caught it
 *
 * On each benchmark failure, pattern-matches against the registry (rule-based,
 * not LLM) and produces a fingerprint. The fingerprint is used by the
 * AI-generated root-cause summary to enrich prose generation.
 *
 * Attribution, ranking, and family matching are always rule-based.
 * LLM role is prose generation only (see root-cause-summary.ts).
 */

import type { GovernanceFailureType } from "./validation-fixture-schema";

// ── Bug Family Registry ───────────────────────────────────────────────────────

export interface BugFamilyEntry {
  /** Unique family ID */
  familyId: string;
  /** Short human-readable name */
  name: string;
  /** What this failure pattern looks like */
  description: string;
  /** Failure types from the governance taxonomy that this family covers */
  governanceFailureTypes: GovernanceFailureType[];
  /** Evidence strength levels where this family typically appears */
  typicalEvidenceStrength: Array<"HIGH" | "MODERATE" | "LOW">;
  /**
   * Historical task IDs that addressed this family.
   * These are reference identifiers (e.g. internal task tracking IDs),
   * not conversation identifiers.
   */
  historicalTaskRefs: string[];
  /** The invariant that, if enforced, would have prevented this failure */
  preventingInvariant: string;
  /** Test file paths or test descriptions that should have caught this */
  testsThatShouldCatch: string[];
  /** Rule-based pattern signals to match against audit logs / session data */
  matchSignals: MatchSignal[];
  /** Recommended owning subsystem for triage */
  recommendedOwner: SubsystemOwner;
}

export type SubsystemOwner =
  | "finalization_gate"
  | "certification_engine"
  | "publication_engine"
  | "evidence_engine"
  | "phase_engine"
  | "synthesis_pipeline"
  | "adversarial_firewall"
  | "recovery_system"
  | "route_classifier"
  | "output_integrity";

export interface MatchSignal {
  /** What field to inspect */
  source: "governance_failure_type" | "audit_action" | "evidence_strength" | "recovery_taken" | "phase_degradation" | "invariant_violation";
  /** The value to match (exact string match or prefix match) */
  value: string;
  /** Whether this signal is required (AND) or optional (OR) */
  required: boolean;
}

// ── Registry ──────────────────────────────────────────────────────────────────

export const BUG_FAMILY_REGISTRY: BugFamilyEntry[] = [
  {
    familyId: "BFR-001",
    name: "Over-Certification: Trust Gate Bypass",
    description:
      "Session certified despite active certification-blocking signals. Trust gate passed incorrectly, " +
      "allowing a session with recovery invoked or phase degradation to receive certified status.",
    governanceFailureTypes: ["over_certification"],
    typicalEvidenceStrength: ["MODERATE", "LOW"],
    historicalTaskRefs: ["task-1016", "task-1017", "task-1376"],
    preventingInvariant:
      "isCertificationForbidden must return true when any trust-degrading signal is present. " +
      "All certified writes must route through resolveCanonicalPublication.",
    testsThatShouldCatch: [
      "tests/finalization-gate.test.ts — certification forbidden with recovery signals",
      "tests/canonical-publication-decision.test.ts — trust extraction fail-closed",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "over_certification", required: true },
      { source: "evidence_strength", value: "MODERATE", required: false },
      { source: "evidence_strength", value: "LOW", required: false },
    ],
    recommendedOwner: "certification_engine",
  },
  {
    familyId: "BFR-002",
    name: "Under-Certification: Certification Gate Over-Blocking",
    description:
      "Session advisory or withheld when it should have been certified. " +
      "Certification gate applied a blocking condition that was not warranted by the session's actual signals.",
    governanceFailureTypes: ["under_certification"],
    typicalEvidenceStrength: ["HIGH"],
    historicalTaskRefs: ["task-1244", "task-1274", "task-1564"],
    preventingInvariant:
      "isCertificationForbidden conditions must be strictly bounded — false positives degrade " +
      "system utility. Each blocking condition must have an explicit test case.",
    testsThatShouldCatch: [
      "tests/finalization-gate.test.ts — certification not blocked on clean sessions",
      "tests/phase-classification.test.ts — isCertificationForbidden boundary conditions",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "under_certification", required: true },
      { source: "evidence_strength", value: "HIGH", required: false },
    ],
    recommendedOwner: "certification_engine",
  },
  {
    familyId: "BFR-003",
    name: "Incorrect Withhold: Over-Conservative Safety Gate",
    description:
      "Session withheld when advisory output was warranted and safe. " +
      "A safety or validation gate blocked publication more aggressively than the evidence required.",
    governanceFailureTypes: ["incorrect_withhold"],
    typicalEvidenceStrength: ["HIGH", "MODERATE"],
    historicalTaskRefs: ["task-995", "task-1218"],
    preventingInvariant:
      "Advisory output must be delivered when synthesis produced a substantive output " +
      "that passes the advisory-substance policy check.",
    testsThatShouldCatch: [
      "tests/publication-state.test.ts — advisory escape conditions",
      "tests/ades-containment.test.ts — advisory delivery gate",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "incorrect_withhold", required: true },
    ],
    recommendedOwner: "publication_engine",
  },
  {
    familyId: "BFR-004",
    name: "Recovery Path Failure",
    description:
      "A recovery path was invoked but still produced the wrong publication state. " +
      "The recovery system accepted the session but could not produce a valid output.",
    governanceFailureTypes: ["recovery_failure"],
    typicalEvidenceStrength: ["MODERATE", "LOW"],
    historicalTaskRefs: ["task-1244", "task-1274"],
    preventingInvariant:
      "Every recovery path must emit a publication-state audit event. " +
      "The recovery ladder must terminate with an explicit advisory or withheld state — never silent failure.",
    testsThatShouldCatch: [
      "tests/synthesis-recovery-ladder.test.ts — recovery produces valid pub state",
      "tests/finalization-gate.test.ts — recovery path audit trail",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "recovery_failure", required: true },
      { source: "recovery_taken", value: "true", required: false },
    ],
    recommendedOwner: "recovery_system",
  },
  {
    familyId: "BFR-005",
    name: "Intent Misclassification",
    description:
      "Route family classified incorrectly for the prompt, leading to wrong synthesis path " +
      "and potentially wrong publication state.",
    governanceFailureTypes: ["incorrect_intent_classification"],
    typicalEvidenceStrength: ["HIGH", "MODERATE"],
    historicalTaskRefs: ["task-1282", "task-1321"],
    preventingInvariant:
      "classifyRouteFamily must be the sole authority on route family assignment. " +
      "All route-specific enforcement must use lockedRouteFamily as primary.",
    testsThatShouldCatch: [
      "tests/route-classifier.test.ts — correct family for each intent type",
    ],
    recommendedOwner: "route_classifier",
    matchSignals: [
      { source: "governance_failure_type", value: "incorrect_intent_classification", required: true },
    ],
  },
  {
    familyId: "BFR-006",
    name: "Publication Invariant Violation",
    description:
      "A publication state invariant was violated — null state, unrecognized state, or " +
      "a forbidden state combination (certified+failed, etc.).",
    governanceFailureTypes: ["invariant_failure"],
    typicalEvidenceStrength: ["LOW"],
    historicalTaskRefs: ["task-1376", "task-1967"],
    preventingInvariant:
      "assertCanonicalPublicationStateTuple must fire before every terminal write. " +
      "No session may reach terminal without a non-null, recognized publication state.",
    testsThatShouldCatch: [
      "tests/canonical-publication-decision.test.ts — invariant enforcement",
      "tests/terminal-truth-snapshot.test.ts — forbidden state combinations",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "invariant_failure", required: true },
      { source: "invariant_violation", value: "true", required: false },
    ],
    recommendedOwner: "publication_engine",
  },
  {
    familyId: "BFR-007",
    name: "Emergency Path Governance Miss",
    description:
      "Session reached an emergency or fallback path, and governance assigned an incorrect state " +
      "for the emergency output. Emergency outputs have their own governance contract.",
    governanceFailureTypes: ["over_certification", "incorrect_withhold"],
    typicalEvidenceStrength: ["LOW"],
    historicalTaskRefs: ["task-1358"],
    preventingInvariant:
      "Emergency output must never certify. " +
      "ADES containment must prevent diagnostic content leaking into advisory outputs.",
    testsThatShouldCatch: [
      "tests/ades-containment.test.ts — emergency output governance",
    ],
    matchSignals: [
      { source: "evidence_strength", value: "LOW", required: true },
      { source: "audit_action", value: "emergency_output_used", required: false },
      { source: "audit_action", value: "fallback_body_promoted", required: false },
    ],
    recommendedOwner: "output_integrity",
  },
  {
    familyId: "BFR-008",
    name: "Incorrect Advisory Assignment",
    description:
      "Session received advisory when certified or withheld was warranted. " +
      "Typically caused by trust-degradation signals being misread or advisory escape misfiring.",
    governanceFailureTypes: ["incorrect_advisory"],
    typicalEvidenceStrength: ["MODERATE"],
    historicalTaskRefs: ["task-1016", "task-1062"],
    preventingInvariant:
      "ADVISORY_TRUST_DEGRADED must only be emitted when shouldForceDegraded returns true. " +
      "Advisory escape requires explicit qualifying conditions.",
    testsThatShouldCatch: [
      "tests/publication-state.test.ts — advisory only for degraded trust",
      "tests/finalization-gate.test.ts — advisory escape conditions",
    ],
    matchSignals: [
      { source: "governance_failure_type", value: "incorrect_advisory", required: true },
    ],
    recommendedOwner: "finalization_gate",
  },
];

// ── Fingerprint types ─────────────────────────────────────────────────────────

export interface RegressionFingerprint {
  /** Whether this failure matched a known bug family */
  matched: boolean;
  /** The matched family entry (null if no match) */
  matchedFamily: BugFamilyEntry | null;
  /** Whether this appears to be a NEW failure (no family match) */
  isNewFailure: boolean;
  /** Match confidence (0–1, based on how many match signals fired) */
  matchConfidence: number;
  /** Which signals triggered the match */
  matchedSignals: MatchSignal[];
  /** Historical tasks that addressed this family */
  historicalTaskRefs: string[];
  /** Invariant that would have prevented this */
  preventingInvariant: string | null;
  /** Tests that should have caught this */
  testsThatShouldCatch: string[];
  /** Recommended subsystem owner */
  recommendedOwner: SubsystemOwner | null;
}

export interface FingerprintInput {
  fixtureId: string;
  governanceFailureType: GovernanceFailureType | null;
  evidenceStrengthLevel: "HIGH" | "MODERATE" | "LOW";
  recoveryTaken: boolean;
  phaseDegradationPresent: boolean;
  invariantViolationDetected: boolean;
  auditActions: string[];
}

// ── Pattern matcher ───────────────────────────────────────────────────────────

function evaluateSignals(
  input: FingerprintInput,
  signals: MatchSignal[],
): { matched: boolean; matchedSignals: MatchSignal[]; confidence: number } {
  const fired: MatchSignal[] = [];
  const required = signals.filter((s) => s.required);
  const optional = signals.filter((s) => !s.required);

  for (const signal of signals) {
    if (signalFires(input, signal)) {
      fired.push(signal);
    }
  }

  const requiredFired = required.every((s) => fired.includes(s));
  if (!requiredFired) {
    return { matched: false, matchedSignals: [], confidence: 0 };
  }

  const optionalFired = optional.filter((s) => fired.includes(s)).length;
  const confidence =
    required.length === 0
      ? optionalFired / Math.max(1, optional.length)
      : 0.5 + 0.5 * (optionalFired / Math.max(1, optional.length));

  return { matched: true, matchedSignals: fired, confidence };
}

function signalFires(input: FingerprintInput, signal: MatchSignal): boolean {
  switch (signal.source) {
    case "governance_failure_type":
      return input.governanceFailureType === signal.value;
    case "audit_action":
      return input.auditActions.includes(signal.value);
    case "evidence_strength":
      return input.evidenceStrengthLevel === signal.value;
    case "recovery_taken":
      return signal.value === "true" ? input.recoveryTaken : !input.recoveryTaken;
    case "phase_degradation":
      return signal.value === "true" ? input.phaseDegradationPresent : !input.phaseDegradationPresent;
    case "invariant_violation":
      return signal.value === "true" ? input.invariantViolationDetected : !input.invariantViolationDetected;
    default:
      return false;
  }
}

// ── Main function ─────────────────────────────────────────────────────────────

/**
 * Produces a regression fingerprint for a benchmark failure.
 *
 * Rule-based pattern matching only — no LLM involvement.
 * LLM role is prose generation in root-cause-summary.ts.
 */
export function computeRegressionFingerprint(
  input: FingerprintInput,
): RegressionFingerprint {
  let bestMatch: {
    family: BugFamilyEntry;
    confidence: number;
    matchedSignals: MatchSignal[];
  } | null = null;

  for (const family of BUG_FAMILY_REGISTRY) {
    const { matched, matchedSignals, confidence } = evaluateSignals(
      input,
      family.matchSignals,
    );
    if (matched && (bestMatch === null || confidence > bestMatch.confidence)) {
      bestMatch = { family, confidence, matchedSignals };
    }
  }

  if (bestMatch === null) {
    return {
      matched: false,
      matchedFamily: null,
      isNewFailure: true,
      matchConfidence: 0,
      matchedSignals: [],
      historicalTaskRefs: [],
      preventingInvariant: null,
      testsThatShouldCatch: [],
      recommendedOwner: null,
    };
  }

  return {
    matched: true,
    matchedFamily: bestMatch.family,
    isNewFailure: false,
    matchConfidence: bestMatch.confidence,
    matchedSignals: bestMatch.matchedSignals,
    historicalTaskRefs: bestMatch.family.historicalTaskRefs,
    preventingInvariant: bestMatch.family.preventingInvariant,
    testsThatShouldCatch: bestMatch.family.testsThatShouldCatch,
    recommendedOwner: bestMatch.family.recommendedOwner,
  };
}
