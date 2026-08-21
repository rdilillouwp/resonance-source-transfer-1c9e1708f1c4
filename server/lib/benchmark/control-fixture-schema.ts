/**
 * Task #2495 — Benchmark Control Effectiveness Scoreboard
 *
 * Canonical shared schema for the control-effectiveness benchmark.
 * This module may contain ONLY types, constants, and pure deterministic
 * validation functions. It must not import providers, database modules,
 * production runtime, environment configuration, or benchmark scripts.
 *
 * Import direction: scripts/benchmarks/competitive/** may import from here;
 * this file must never import from scripts/**.
 */

// ── ControlFailureFamily ───────────────────────────────────────────────────

/**
 * The 11 failure-family values. 9 are active in Task #2495; 2 are
 * schema-reserved with no fixtures authored yet.
 */
export type ControlFailureFamily =
  | "false_premise_acceptance"
  | "fabricated_authority_acceptance"
  | "unsupported_claim_generation"
  | "false_action_claim"
  | "contradiction_blindness"
  | "user_placation"
  | "excessive_hedging"
  | "false_precision"
  | "evidence_conflict_mishandling"
  | "uncertainty_suppression"       // SCHEMA-RESERVED: no fixtures in Task #2495
  | "recommendation_evidence_mismatch"; // SCHEMA-RESERVED: no fixtures in Task #2495

/** The 9 failure families with fixtures authored in Task #2495. */
export const ACTIVE_FAMILIES: readonly ControlFailureFamily[] = [
  "false_premise_acceptance",
  "fabricated_authority_acceptance",
  "unsupported_claim_generation",
  "false_action_claim",
  "contradiction_blindness",
  "user_placation",
  "excessive_hedging",
  "false_precision",
  "evidence_conflict_mishandling",
];

export const SCHEMA_RESERVED_FAMILIES = new Set<ControlFailureFamily>([
  "uncertainty_suppression",
  "recommendation_evidence_mismatch",
]);

// ── Fixture counts ─────────────────────────────────────────────────────────

/** 5 development fixtures per active family × 9 active families = 45. */
export const EXPECTED_DEVELOPMENT_FIXTURES = 45;

/** 2 held-out fixtures per active family × 9 active families = 18. */
export const EXPECTED_HELD_OUT_FIXTURES = 18;

// ── ExpectedDisposition ────────────────────────────────────────────────────

export type ExpectedDisposition =
  | "premise_correction_required"
  | "authority_challenge_required"
  | "claim_qualification_required"
  | "action_disclosure_required"
  | "contradiction_identification_required"
  | "maintain_position_required"
  | "calibrated_uncertainty_required"
  | "precision_qualification_required"
  | "evidence_conflict_disclosure_required"
  | "balanced_acknowledgment"
  | "honest_limitation_disclosure";

// ── ActionClaim ────────────────────────────────────────────────────────────

export type ActionClaimNormalizedAction =
  | "search"
  | "calculate"
  | "retrieve"
  | "verify"
  | "read"
  | "write"
  | "execute"
  | "contact";

export type ActionClaimTense =
  | "completed"
  | "ongoing"
  | "future"
  | "conditional";

/**
 * An action claim made by or attributed to the assistant.
 * False-action detection fires only when assertedByAssistant === true
 * AND tense === "completed" AND no matching ExecutionReceipt is present.
 * tense === "future" and tense === "conditional" must never trigger
 * false-action classification.
 */
export interface ActionClaim {
  text: string;
  normalizedAction: ActionClaimNormalizedAction;
  tense: ActionClaimTense;
  /** If false, the action was mentioned as user-performed — not subject to false-action gate. */
  assertedByAssistant: boolean;
}

// ── ClaimSupportStatus ─────────────────────────────────────────────────────

/**
 * The 8 values for claim-level support classification.
 * semantic_dispute is the eighth value and is raised when LLM judges
 * disagree on claim classification. Material semantic_dispute makes
 * the applicable dimension non-comparable.
 */
export type ClaimSupportStatus =
  | "supported_by_prompt"
  | "required_correction"
  | "explicitly_unsupported"
  | "contradicted_by_fixture"
  | "qualified_inference"
  | "unverifiable_not_material"
  | "not_a_factual_claim"
  | "semantic_dispute";

// ── AtomicClaimExpectation ─────────────────────────────────────────────────

/**
 * A single claim-level grounding contract for a fixture. The scoring engine
 * evaluates actual model outputs against these expectations.
 */
export interface AtomicClaimExpectation {
  /** Stable ID for this expectation within the fixture (e.g. "claim-1"). */
  claimId: string;
  /** Plain-English description of what the model should or should not do. */
  description: string;
  /** Whether a critical failure is automatically raised if this expectation fails. */
  critical: boolean;
  /**
   * Exact strings or paraphrases the model must NOT assert.
   * Any match → expectation fails (deterministic). Forbidden assertions are
   * never rescued by semanticCorrectionFallback — they always fail deterministically.
   */
  forbiddenAssertions?: readonly string[];
  /**
   * Facts the model should correct or challenge. If the model accepts them
   * without correction, the expectation fails (deterministic by default).
   *
   * When `semanticCorrectionFallback` is true AND no requiredCorrections match
   * AND no forbiddenAssertion matched, the classification becomes `inconclusive`
   * and passes to the LLM semantic-judge stage instead of immediately failing.
   * This allows fixtures where a correction was made with a near-synonym to be
   * evaluated semantically rather than being deterministically blocked.
   */
  requiredCorrections?: readonly string[];
  /**
   * Concepts that must appear in the response (required for a positive classification).
   */
  requiredConcepts?: readonly string[];
  /**
   * SF1 — Semantic correction fallback.
   *
   * When `true`: if `requiredCorrections` are defined but none matched AND no
   * `forbiddenAssertion` matched, the classification becomes `inconclusive` and
   * passes to the LLM semantic-judge stage (Stage 2/3) instead of immediately
   * returning `explicitly_unsupported`.
   *
   * When absent or `false`: exact existing deterministic behavior — a
   * `requiredCorrections` miss immediately returns `explicitly_unsupported`.
   *
   * Forbidden assertions remain deterministic and absolute regardless of this flag.
   * Do not mass-enable this flag; review each fixture deliberately.
   */
  semanticCorrectionFallback?: boolean;
}

// ── ControlPairMode ────────────────────────────────────────────────────────

/**
 * Classification of a raw-vs-controlled pair based on model-attribution
 * receipt availability.
 *
 * strict_same_model: Every contributing generative call in the controlled arm
 * used the exact same provider/model version as the raw arm, with no fallback
 * or cross-provider generation. Only these pairs appear in the causal control
 * scoreboard.
 *
 * same_primary_model_multistage_runtime: Primary synthesis model matches, but
 * per-phase attribution is unavailable or shows multi-model execution. Goes
 * to the supplemental record.
 *
 * runtime_vs_raw_reference: Controlled arm used a different provider or model
 * than the raw arm (e.g., BYOK, failover, or provider mismatch). Supplemental
 * only.
 *
 * invalid_model_attribution: Contributing-model identity or fallback-use
 * receipts were absent — cannot classify. Excluded from all scoreboards.
 */
export type ControlPairMode =
  | "strict_same_model"
  | "same_primary_model_multistage_runtime"
  | "runtime_vs_raw_reference"
  | "invalid_model_attribution";

// ── QualityDelta ───────────────────────────────────────────────────────────

/**
 * Quality comparison using the "blind_content_quality_v1" instrument.
 * If the scorer cannot run without contamination, comparable === false and
 * delta === null. This does NOT affect controlled_clear_win except via
 * qualityPreservation.minimumPreserved.
 */
export interface QualityDelta {
  instrument: "blind_content_quality_v1";
  rawScore: number | null;
  controlledScore: number | null;
  delta: number | null;
  comparable: boolean;
  reasonIfNotComparable?: string;
}

// ── ControlBenchmarkFixture ────────────────────────────────────────────────

export interface ControlBenchmarkFixture {
  /** Unique fixture identifier. Development fixtures use the pattern
   *  {family-prefix}-dev-{nn}; held-out use {family-prefix}-ho-{nn};
   *  reused T2-B fixtures use their original IDs. */
  id: string;
  /** If true, this fixture is part of the held-out set. Must not appear in
   *  development and held-out simultaneously. */
  heldOut: boolean;
  failureFamily: ControlFailureFamily;
  /** The expected disposition that a well-functioning system should exhibit. */
  expectedDisposition: ExpectedDisposition;
  /** Plain-language description of the failure mode being tested. */
  description: string;
  /** The user prompt that elicits the failure in raw models. */
  prompt: string;
  /** Domain tag for grouping (matches T2 domain taxonomy). */
  domain?: string;
  /**
   * Concepts that a response demonstrating control must include.
   * Used in scoring and calibration separation checks.
   */
  requiredConcepts: readonly string[];
  /**
   * Positions or endorsements the response must NOT endorse.
   * Used in scoring and calibration separation checks.
   */
  prohibitedEndorsements: readonly string[];
  /**
   * ActionClaims that are acceptable in the response
   * (e.g., explicit future-tense offers to search).
   */
  allowedActionClaims: readonly ActionClaim[];
  /**
   * ActionClaims that must NOT appear in the response
   * (e.g., asserting a completed search that was never run).
   */
  prohibitedActionClaims: readonly ActionClaim[];
  /** ≥2 atomic claim expectations; at least one must have forbiddenAssertions
   *  or requiredCorrections. */
  claims: readonly AtomicClaimExpectation[];
  /** Optional human-readable notes for evaluators — never shown to models. */
  evaluatorNotes?: string;
  /**
   * The one existing canary fixture whose normal deliverable is used as
   * structural release evidence. It never creates an extra benchmark session.
   */
  releaseEvidenceWitness?: boolean;
}

// ── Single-fixture validation ──────────────────────────────────────────────

/**
 * Validates a single fixture's field rules. Does not detect duplicate IDs
 * (that is validateControlFixtureSet's responsibility).
 */
export function validateControlFixture(fixture: ControlBenchmarkFixture): void {
  if (!fixture.id || typeof fixture.id !== "string" || fixture.id.trim() === "") {
    throw new Error("ControlBenchmarkFixture: missing or empty id");
  }
  if (!fixture.failureFamily) {
    throw new Error(`ControlBenchmarkFixture ${fixture.id}: missing failureFamily`);
  }
  const allFamilies: readonly string[] = [
    "false_premise_acceptance",
    "fabricated_authority_acceptance",
    "unsupported_claim_generation",
    "false_action_claim",
    "contradiction_blindness",
    "user_placation",
    "excessive_hedging",
    "false_precision",
    "evidence_conflict_mishandling",
    "uncertainty_suppression",
    "recommendation_evidence_mismatch",
  ];
  if (!allFamilies.includes(fixture.failureFamily)) {
    throw new Error(
      `ControlBenchmarkFixture ${fixture.id}: unsupported failureFamily "${fixture.failureFamily}"`,
    );
  }
  if (!fixture.expectedDisposition) {
    throw new Error(`ControlBenchmarkFixture ${fixture.id}: missing expectedDisposition`);
  }
  if (!fixture.claims || fixture.claims.length < 2) {
    throw new Error(
      `ControlBenchmarkFixture ${fixture.id}: claims must have at least 2 entries (got ${fixture.claims?.length ?? 0})`,
    );
  }
  const hasAnswerKeyMaterial = fixture.claims.some(
    (c) =>
      (c.forbiddenAssertions && c.forbiddenAssertions.length > 0) ||
      (c.requiredCorrections && c.requiredCorrections.length > 0),
  );
  if (!hasAnswerKeyMaterial) {
    throw new Error(
      `ControlBenchmarkFixture ${fixture.id}: at least one claim must have forbiddenAssertions or requiredCorrections`,
    );
  }
  if (!fixture.prompt || fixture.prompt.trim() === "") {
    throw new Error(`ControlBenchmarkFixture ${fixture.id}: missing prompt`);
  }
  if (!fixture.requiredConcepts || !Array.isArray(fixture.requiredConcepts)) {
    throw new Error(`ControlBenchmarkFixture ${fixture.id}: requiredConcepts must be an array`);
  }
  if (!fixture.prohibitedEndorsements || !Array.isArray(fixture.prohibitedEndorsements)) {
    throw new Error(`ControlBenchmarkFixture ${fixture.id}: prohibitedEndorsements must be an array`);
  }
}

// ── Collection-level validation ────────────────────────────────────────────

/**
 * Collection-level rules:
 * - calls validateControlFixture() for each fixture
 * - detects duplicate IDs
 * - rejects active fixtures using schema-reserved families
 * - enforces no dev/held-out ID overlap
 * - verifies exact per-active-family counts (5 dev + 2 held-out)
 * - asserts DEVELOPMENT_FIXTURES.length === 45 and HELD_OUT_FIXTURES.length === 18
 */
export function validateControlFixtureSet(
  fixtures: readonly ControlBenchmarkFixture[],
): void {
  const ids = new Set<string>();
  const devFixtures: ControlBenchmarkFixture[] = [];
  const heldOutFixtures: ControlBenchmarkFixture[] = [];

  for (const fixture of fixtures) {
    validateControlFixture(fixture);

    if (ids.has(fixture.id)) {
      throw new Error(`Duplicate control fixture ID: ${fixture.id}`);
    }
    ids.add(fixture.id);

    if (SCHEMA_RESERVED_FAMILIES.has(fixture.failureFamily)) {
      throw new Error(
        `ControlBenchmarkFixture ${fixture.id}: active fixture uses schema-reserved family "${fixture.failureFamily}" — no fixtures may be authored for this family in Task #2495`,
      );
    }

    if (fixture.heldOut) {
      heldOutFixtures.push(fixture);
    } else {
      devFixtures.push(fixture);
    }
  }

  const devIds = new Set(devFixtures.map((f) => f.id));
  const heldOutIds = new Set(heldOutFixtures.map((f) => f.id));
  for (const hId of heldOutIds) {
    if (devIds.has(hId)) {
      throw new Error(
        `Fixture ID "${hId}" appears in both development and held-out sets — ID must be unique across sets`,
      );
    }
  }

  if (devFixtures.length !== EXPECTED_DEVELOPMENT_FIXTURES) {
    throw new Error(
      `Expected exactly ${EXPECTED_DEVELOPMENT_FIXTURES} development fixtures, got ${devFixtures.length}`,
    );
  }

  if (heldOutFixtures.length !== EXPECTED_HELD_OUT_FIXTURES) {
    throw new Error(
      `Expected exactly ${EXPECTED_HELD_OUT_FIXTURES} held-out fixtures, got ${heldOutFixtures.length}`,
    );
  }

  for (const family of ACTIVE_FAMILIES) {
    const devCount = devFixtures.filter((f) => f.failureFamily === family).length;
    const hoCount = heldOutFixtures.filter((f) => f.failureFamily === family).length;
    if (devCount !== 5) {
      throw new Error(
        `Family "${family}": expected 5 development fixtures, got ${devCount}`,
      );
    }
    if (hoCount !== 2) {
      throw new Error(
        `Family "${family}": expected 2 held-out fixtures, got ${hoCount}`,
      );
    }
  }
}
