// Task #2236 (WS8) — shared fixtures for the guarantee acceptance harness.
//
// All builders here construct REAL runtime shapes (TerminalOutcome,
// ExecutionCoverage, AI blobs) consumed directly by the seams under test.
// No runtime logic is duplicated — thresholds are imported from their
// single-source policy modules so the fixtures cannot drift.

import type { TerminalOutcome } from "../../../shared/terminal-outcome";
import type { ExecutionCoverage } from "../../../server/lib/runtime/phase-classification";
import {
  SUBSTANCE_FLOOR_ADVISORY,
  SUBSTANCE_FLOOR_CERTIFIED,
} from "../../../server/lib/runtime/output/publication-substance-policy";

// ─── Bodies ─────────────────────────────────────────────────────────────────

const PAD_SENTENCE =
  "The analysis weighs the grounding evidence, the consequence simulation, " +
  "and the adversarial challenge results before reaching its conclusion. ";

/** Deterministic prose of exactly `n` characters, ending on a non-space. */
export function proseOfLength(n: number): string {
  let s = "";
  while (s.length < n) s += PAD_SENTENCE;
  s = s.slice(0, n);
  if (s.endsWith(" ")) s = s.slice(0, n - 1) + ".";
  return s;
}

/** ≥ certified substance floor (750) — a valid released-analysis body. */
export const CERTIFIED_BODY = proseOfLength(SUBSTANCE_FLOOR_CERTIFIED + 150);

/** Between the advisory floor (300) and the certified floor (750) —
 *  the BREACH_OUTPUT_COLLAPSE stub band. */
export const COLLAPSED_BODY = proseOfLength(
  Math.floor((SUBSTANCE_FLOOR_ADVISORY + SUBSTANCE_FLOOR_CERTIFIED) / 2),
);

/** Below the advisory substance floor (300). */
export const TINY_BODY = proseOfLength(SUBSTANCE_FLOOR_ADVISORY - 50);

/** 240-character body — above the resolver's substantive threshold (200). */
export const SUBSTANTIVE_OUTPUT =
  "## Decision\nProceed with action A.\n\n## Why\nThree converging signals support this conclusion across the analytic core (grounding, consequence, adversarial). Confidence is bounded but adequate for release in this advisory window.\n\n## Next action\nExecute step 1 within 24 hours.";

/** Below the resolver's 200-char substantive threshold. */
export const SHORT_OUTPUT = "Short.";

// ─── Execution coverage ─────────────────────────────────────────────────────

export const FULL_COVERAGE: ExecutionCoverage = {
  total_expected_phases: 3,
  executed_phase_ids: ["P1", "P2", "P3"],
  skipped_phase_ids: [],
  skipped_required_phase_ids: [],
  skipped_optional_phase_ids: [],
  pre_route_skipped_phase_ids: [],
  coverage_ratio: 1,
  enforcement_coverage_ratio: 1,
  skip_records: [],
  route_required_enforcement_skipped: false,
};

// ─── AI blobs (resolver inputs) ─────────────────────────────────────────────

/** Minimal AI blob that passes cognition-grade detection with ALL trust
 *  signals clean ⇒ the publication engine can choose certified. */
export function cleanTrustAi(): Record<string, unknown> {
  return {
    deterministicCognition: {
      selection_state: { selection_mode: "single_outcome" },
      trust_state: { trust_level: "high" },
      hypotheses: [
        {
          adversarial_result: { verdict: "pass" },
          scores: { assumption_fragility: 0 },
        },
      ],
      uncertainty_map: { confidence_level: "low" },
    },
    selectionRecord: {
      selection_mode: "single_outcome",
      selection_competitors: [],
      selection_blockers: [],
    },
    cognitiveTrustAssessment: {
      certificationBlocked: false,
      adversarialSurvived: true,
      fourLayerEnforcement: {
        groundingPassed: true,
        knowledgeConfidencePassed: true,
        consequenceSimComplete: true,
        adversarialHardModePassed: true,
        allLayersPassed: true,
      },
    },
    qualityGate: { passed: true },
    semanticValidationResult: { passed: true, enforcement_verdict: "pass" },
    spineIntegrityResult: { passed: true, enforcement_verdict: "pass" },
    epistemicGrounding: { epistemicGroundingPassed: true },
    // Task #2273 ("Make certified mean verified"): the tri-state grounding
    // signal fed into isCertificationForbidden now sources from the
    // persisted terminalCertificationContract (Task #2238's
    // evaluateTerminalCertificationContract output), not the raw
    // epistemicGrounding field above. A "clean" fixture must carry a
    // genuinely-verified layer_1_grounding entry or grounding is treated as
    // never-evaluated and certification fails closed.
    terminalCertificationContract: {
      evaluations: [{ layer: "layer_1_grounding", status: "present" }],
    },
  };
}

/** A throwing AI proxy — property accesses on trust-signal fields raise,
 *  driving the resolver's fail-closed branch. Non-trust fields accessed
 *  outside the trust-extraction try/catch (lockedRouteFamily) return
 *  undefined so the resolver can reach decidePublicationState and apply
 *  the fail-closed certForbidden/forceDeg flags set by the catch blocks. */
export function throwingAi(): Record<string, unknown> {
  const NON_THROWING = new Set(["lockedRouteFamily"]);
  return new Proxy(
    {},
    {
      get(_target, prop: string | symbol) {
        if (typeof prop === "string" && NON_THROWING.has(prop)) return undefined;
        throw new Error("simulated trust-extraction failure (guarantees harness)");
      },
      has() {
        return true;
      },
    },
  ) as Record<string, unknown>;
}

// ─── TerminalOutcome (locked receipt) ───────────────────────────────────────

/** A fully valid certified V2 terminal outcome. Overrides let each test
 *  flip exactly the field(s) whose contradiction it is pinning. */
export function buildTerminalOutcome(
  overrides: Partial<TerminalOutcome> = {},
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 4242,
    status: "completed",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: CERTIFIED_BODY,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Analysis complete",
    userVisibleSummary: "Certified analysis delivered.",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: 92,
    routePhaseCount: 10,
    phasesCompleted: 10,
    proofHash: "a".repeat(64),
    debugTraceId: "trace-guarantees-harness",
    completedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}
