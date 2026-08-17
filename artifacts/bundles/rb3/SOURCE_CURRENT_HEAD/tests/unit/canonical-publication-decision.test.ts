// ═══════════════════════════════════════════════════════════════════════════
// Task #1017 — Behavioral lock for resolveCanonicalPublication.
//
// Drives the resolver directly with fixture AI blobs and pins the full
// canonical decision table — every (publicationState, finalStatus,
// outputStatus) tuple — plus a parameterised cross-case invariant:
// no fixture that triggers a trust-degradation signal may resolve to
// publication_state='certified'.
//
// The locked tuples (from canonical contract):
//   Clean certified              → (certified, certified, delivered)
//   Advisory recovery delivered  → (advisory,  certified, advisory)
//   Trust-degraded substantive   → (advisory,  degraded,  delivered)
//   Trust-degraded no-substantive→ (withheld,  certified, withheld)
//   Resolver-forced withhold     → (withheld,  certified, withheld)
//
// Plus the publication-state engine's own already-tested branches:
//   Infrastructure failed        → (withheld,  certified, withheld)
//   R6 only, core fields present → (advisory,  certified, advisory)
//   R6 only, core fields missing → (withheld,  certified, withheld)
//
// Note: quality_gate_degraded and the coverage axis were removed from
// isCertificationForbidden in Jun 2026 (audit-approved scope-creep
// remediations — timing races make LLM-based and async checks non-deterministic
// certification gates). Fixtures 04 and 08 below reflect the post-removal
// behavior. See phase-classification.ts for detailed rationale.
//
// And Task #1017's fail-closed contract:
//   Trust-extraction failure     → (advisory,  degraded,  delivered)  [substantive]
//                                → (withheld,  certified, withheld)   [no substantive]
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import {
  resolveCanonicalPublication,
  type CanonicalPublicationInputs,
} from "../../server/lib/runtime/output/canonical-publication-decision";
import { buildTerminalDecisionEvidenceFromSession } from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import type { ExecutionCoverage } from "../../server/lib/runtime/phase-classification";

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// ─── Helpers ────────────────────────────────────────────────────────────────

/** A 240-character body — comfortably above MIN_SUBSTANTIVE_OUTPUT_LEN=200. */
const SUBSTANTIVE_OUTPUT =
  "## Decision\nProceed with action A.\n\n## Why\nThree converging signals support this conclusion across the analytic core (grounding, consequence, adversarial). Confidence is bounded but adequate for release in this advisory window.\n\n## Next action\nExecute step 1 within 24 hours.";

/** Below the 200-char substantive threshold — forces no-output branch. */
const SHORT_OUTPUT = "Short.";

/** Coverage map that satisfies isCertificationForbidden's coverage axis. */
const FULL_COVERAGE: ExecutionCoverage = {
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

/** Coverage map with a skipped REQUIRED phase — coverage-only forbidden. */
const COVERAGE_REQUIRED_SKIPPED: ExecutionCoverage = {
  total_expected_phases: 3,
  executed_phase_ids: ["P1", "P2"],
  skipped_phase_ids: ["P3"],
  skipped_required_phase_ids: ["P3"],
  skipped_optional_phase_ids: [],
  pre_route_skipped_phase_ids: [],
  coverage_ratio: 2 / 3,
  enforcement_coverage_ratio: 2 / 3,
  skip_records: [],
  route_required_enforcement_skipped: true,
};

/**
 * Minimal AI blob that passes `isCognitionGradeRun` (so the trust-input
 * extractor returns a real TrustInputs rather than `null`) AND yields ALL
 * trust signals as clean ⇒ publication-state engine can choose certified.
 */
function cleanTrustAi(): Record<string, unknown> {
  return {
    deterministicCognition: {
      selection_state: { selection_mode: "single_outcome" },
      trust_state: { trust_level: "high" },
      hypotheses: [{ adversarial_result: { verdict: "pass" }, scores: { assumption_fragility: 0 } }],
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

/** Same shape as cleanTrustAi but with qualityGate.passed=false → trips
 *  isCertificationForbidden via `quality_gate_degraded`. */
function trustDegradedAi(): Record<string, unknown> {
  const ai = cleanTrustAi();
  (ai.qualityGate as Record<string, unknown>).passed = false;
  return ai;
}

/**
 * Same shape as cleanTrustAi but with decisionValidation.allPassed=false —
 * simulates the four-stage constraint validator explicitly rejecting the output.
 * Task #898 / Task #2541: drives the ADVISORY_DVC_NOT_CERTIFIED path.
 */
function dvcNotCertifiedAi(): Record<string, unknown> {
  const ai = cleanTrustAi();
  ai.decisionValidation = { allPassed: false };
  return ai;
}

/** A throwing AI proxy — every property access raises. Used to drive the
 *  Task #1017 fail-closed branch in the resolver (trust-extraction failure). */
function throwingAi(): Record<string, unknown> {
  return new Proxy(
    {},
    {
      get() {
        throw new Error("simulated trust-extraction failure");
      },
      has() {
        return true;
      },
    },
  ) as Record<string, unknown>;
}

interface Expected {
  publicationState: "certified" | "advisory" | "withheld";
  finalStatus: "certified" | "degraded";
  outputStatus: "delivered" | "advisory" | "withheld";
  reasonCode?: string;
}

interface Fixture {
  name: string;
  inputs: CanonicalPublicationInputs;
  expected: Expected;
  /** True if this fixture exercises a trust-degradation signal. The
   *  cross-case invariant test below asserts NONE of these resolve to
   *  publication_state='certified'. */
  triggersTrustDegradation: boolean;
}

const FIXTURES: Fixture[] = [
  {
    name: "01 — clean certified",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "certified",
      finalStatus: "certified",
      outputStatus: "delivered",
      reasonCode: "CERTIFIED",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "02 — advisory recovery delivered",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "advisory_recovery",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "advisory",
      finalStatus: "certified",
      outputStatus: "advisory",
      reasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "03 — advisory recovery with no substantive output → withheld",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SHORT_OUTPUT,
      finalPublicAnswerSource: "advisory_recovery",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "04 — qualityGate fail (quality_gate_degraded removed from isCertificationForbidden, Jun 2026 audit-approved)",
    inputs: {
      ai: trustDegradedAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "certified",
      finalStatus: "certified",
      outputStatus: "delivered",
      reasonCode: "CERTIFIED",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "05 — trust-degraded no substantive → withheld",
    inputs: {
      ai: trustDegradedAi(),
      synthesizedOutput: SHORT_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
    },
    triggersTrustDegradation: true,
  },
  {
    name: "06 — resolver-forced withhold (integrity gate fired)",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: true,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
      reasonCode: "WITHHELD_CROSS_PHASE_CONTRADICTION",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "07 — infrastructure failed → withheld",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      infrastructureFailed: true,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
      reasonCode: "WITHHELD_INFRASTRUCTURE",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "08 — required phase skipped (coverage axis removed from isCertificationForbidden, Jun 2026 audit-approved Fix G-v2)",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: COVERAGE_REQUIRED_SKIPPED,
    },
    expected: {
      publicationState: "certified",
      finalStatus: "certified",
      outputStatus: "delivered",
      reasonCode: "CERTIFIED",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "09 — R6 only blocker, core fields present → advisory",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      certificateFields: { decision: "Proceed", why: "Strong evidence", next_action: "Execute" },
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "advisory",
      finalStatus: "certified",
      outputStatus: "advisory",
      reasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
    },
    triggersTrustDegradation: false,
  },
  {
    name: "10 — R6 only blocker, core fields missing → withheld",
    inputs: {
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      certificateFields: null,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "withheld",
      finalStatus: "certified",
      outputStatus: "withheld",
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
    },
    triggersTrustDegradation: false,
  },
  // Task #2541: DVC not_certified end-to-end integration case.
  // Primes the AI blob with decisionValidation.allPassed=false (the four-stage
  // constraint validator explicitly rejected the output). The full path is:
  //   extractTrustInputsFromAI → dvc_not_certified=true
  //   isCertificationForbidden → certificationForbidden=true ("dvc_not_certified")
  //   decidePublicationState(dvcNotCertified=true) → ADVISORY_DVC_NOT_CERTIFIED
  //   tupleFromDecision → (degraded, delivered)
  // The verified badge MUST NOT appear for this session.
  {
    name: "12 — DVC not_certified (decisionValidation.allPassed=false) → advisory + ADVISORY_DVC_NOT_CERTIFIED",
    inputs: {
      ai: dvcNotCertifiedAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "delivered",
      reasonCode: "ADVISORY_DVC_NOT_CERTIFIED",
    },
    triggersTrustDegradation: true,
  },
  {
    name: "11 — trust-extraction failure with substantive output → fail-closed advisory",
    inputs: {
      ai: throwingAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    },
    expected: {
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "delivered",
      reasonCode: "ADVISORY_TRUST_DEGRADED",
    },
    triggersTrustDegradation: true,
  },
];

// ─── Suite ──────────────────────────────────────────────────────────────────

describe("Task #1017 — resolveCanonicalPublication canonical decision table", () => {
  for (const fx of FIXTURES) {
    it(`${fx.name} → (${fx.expected.publicationState}, ${fx.expected.finalStatus}, ${fx.expected.outputStatus})`, () => {
      const out = resolveCanonicalPublication(fx.inputs);
      expect(out.decision.state).toBe(fx.expected.publicationState);
      expect(out.finalStatus).toBe(fx.expected.finalStatus);
      expect(out.outputStatus).toBe(fx.expected.outputStatus);
      if (fx.expected.reasonCode) {
        expect(out.decision.reasonCode).toBe(fx.expected.reasonCode);
      }
    });
  }

  it("invariant: NO fixture that triggers a trust-degradation signal resolves to publication_state='certified'", () => {
    const violations: string[] = [];
    for (const fx of FIXTURES) {
      if (!fx.triggersTrustDegradation) continue;
      const out = resolveCanonicalPublication(fx.inputs);
      if (out.decision.state === "certified") {
        violations.push(
          `${fx.name}: resolved to certified despite trust degradation (` +
            `reasonCode=${out.decision.reasonCode}, ` +
            `certForbidden=${out.trustSignals.certificationForbidden}, ` +
            `forceDegraded=${out.trustSignals.forceDegraded}, ` +
            `requiredDeg=${out.trustSignals.requiredPhaseDegradationPresent}, ` +
            `extractionFailed=${out.trustSignals.trustExtractionFailed})`,
        );
      }
    }
    expect(violations).toEqual([]);
  });

  it("Task #1017 fail-closed: trust-extraction failure surfaces error string and forces all three trust booleans true", () => {
    const out = resolveCanonicalPublication({
      ai: throwingAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    });
    expect(out.trustSignals.trustExtractionFailed).toBe(true);
    expect(out.trustSignals.trustExtractionError).toMatch(/simulated trust-extraction failure/);
    expect(out.trustSignals.certificationForbidden).toBe(true);
    expect(out.trustSignals.forceDegraded).toBe(true);
    expect(out.trustSignals.requiredPhaseDegradationPresent).toBe(true);
  });

  it("Task #1017 fail-closed: trust-extraction failure with no substantive output → withheld tuple", () => {
    const out = resolveCanonicalPublication({
      ai: throwingAi(),
      synthesizedOutput: SHORT_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    });
    expect(out.decision.state).toBe("withheld");
    expect(out.finalStatus).toBe("certified");
    expect(out.outputStatus).toBe("withheld");
  });

  it("Task #1017 coverage axis: coverageUnknown=true when no real coverage is supplied", () => {
    // No executionCoverage in inputs AND no `ai.executionCoverage` persisted.
    // Jun 2026 audit-approved Fix G-v2 removed the executionCoverage.route_required_enforcement_skipped
    // axis from isCertificationForbidden — unknown coverage no longer hard-blocks certification
    // (the timing-race removal applies equally here). coverageUnknown is preserved as an
    // observability flag for telemetry and audit logging.
    const out = resolveCanonicalPublication({
      ai: cleanTrustAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      // executionCoverage intentionally omitted.
    });
    expect(out.trustSignals.coverageUnknown).toBe(true);
  });

  it("Task #1017 coverage axis: real full coverage on AI persists and DOES allow certified", () => {
    const ai = cleanTrustAi();
    (ai as Record<string, unknown>).executionCoverage = FULL_COVERAGE;
    const out = resolveCanonicalPublication({
      ai,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      // Note: NOT passing executionCoverage in inputs — resolver must read
      // it from `ai.executionCoverage`.
    });
    expect(out.trustSignals.coverageUnknown).toBe(false);
    expect(out.decision.state).toBe("certified");
  });

  // ─── Task #1244 — verified-phase rescue source must surface as advisory ────
  // The MAIN-path delivery site routes through `resolveCanonicalPublication`,
  // and on the rescue path `synthesizedOutput` is empty by construction (the
  // rescue trigger). Without the `verifiedPhaseRescueDelivered` derivation
  // inside this helper the call would short-circuit to
  // WITHHELD_MISSING_CORE_OUTPUT — exactly the misclassification this rescue
  // exists to prevent. These two tests pin that the canonical helper now
  // propagates the source label into the publication-state engine.
  it("Task #1244: finalPublicAnswerSource=verified_phase_output → advisory + ADVISORY_VERIFIED_PHASE_RESCUE", () => {
    const out = resolveCanonicalPublication({
      ai: cleanTrustAi(),
      // Empty synthesizedOutput is the rescue precondition — the rung
      // delivers the body straight from the last phase_passed audit-log row.
      synthesizedOutput: "",
      finalPublicAnswerSource: "verified_phase_output",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    });
    expect(out.decision.state).toBe("advisory");
    expect(out.decision.reasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
    expect(out.decision.advisoryEligible).toBe(true);
    // Tuple maps to the canonical advisory release the rescue contract names.
    expect(out.outputStatus).toBe("advisory");
  });

  // Task #2541: explicit trust-signal assertions for the DVC not_certified path.
  // Guards against future refactors of extractTrustInputsFromAI or
  // patchAdaptiveIntelligence silently breaking the wire.
  it("Task #2541: DVC not_certified forces certificationForbidden=true and produces ADVISORY_DVC_NOT_CERTIFIED", () => {
    const out = resolveCanonicalPublication({
      ai: dvcNotCertifiedAi(),
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    });
    // Publication outcome must be advisory, never certified.
    expect(out.decision.state).toBe("advisory");
    expect(out.decision.reasonCode).toBe("ADVISORY_DVC_NOT_CERTIFIED");
    // Tuple: certifier rejection is a DEGRADED_DECISION.
    expect(out.finalStatus).toBe("degraded");
    expect(out.outputStatus).toBe("delivered");
    // Trust signals: certificationForbidden must be true so the verified badge
    // cannot appear regardless of how the publication-state engine routes.
    expect(out.trustSignals.certificationForbidden).toBe(true);
    expect(out.trustSignals.certificationForbiddenReasons).toContain("dvc_not_certified");
    // Extraction itself succeeded — dvc_not_certified is a deliberate signal,
    // not a failure of the trust-extraction layer.
    expect(out.trustSignals.trustExtractionFailed).toBe(false);
  });

  it("Task #1244: verified-phase rescue is overridden by infrastructureFailed → withheld", () => {
    // Infra failure must always win — the rescue body cannot be released
    // when the pipeline itself failed. Mirrors the parallel guard for
    // `advisoryRecoveryDelivered` in `decidePublicationState`.
    const out = resolveCanonicalPublication({
      ai: cleanTrustAi(),
      synthesizedOutput: "",
      finalPublicAnswerSource: "verified_phase_output",
      resolverFiredIntegrityGate: false,
      infrastructureFailed: true,
      executionCoverage: FULL_COVERAGE,
    });
    expect(out.decision.state).toBe("withheld");
    expect(out.decision.reasonCode).toBe("WITHHELD_INFRASTRUCTURE");
  });
});

// ─── Audit coverage: individual field-guard isolation tests ──────────────────
// canonical-publication-decision.ts guards six ai-field access points with
// separate try/catch blocks. Fixture #11 and the throwingAi() proxy cover the
// full-extraction-failure path (every property throws at once). The tests
// below exercise each remaining guard in isolation — one throwing getter, all
// others intact — so a future refactor that removes an individual guard will
// be caught even if the full-throw tests still pass.

describe("fail-closed: executionCoverage getter throws in isolation", () => {
  it("falls back to FAIL_CLOSED_COVERAGE (coverageUnknown=true) and does not crash", () => {
    // Proxy that throws ONLY on executionCoverage access. All other trust-
    // extraction properties resolve normally so the extraction path succeeds
    // and we isolate the specific coverage guard at lines 241–249.
    const baseAi = cleanTrustAi();
    const partialThrowAi = new Proxy(baseAi, {
      get(target: Record<string, unknown>, prop: string | symbol) {
        if (prop === "executionCoverage") {
          throw new Error("simulated executionCoverage getter failure");
        }
        return Reflect.get(target, prop);
      },
    }) as Record<string, unknown>;

    let out: ReturnType<typeof resolveCanonicalPublication> | undefined;
    expect(() => {
      out = resolveCanonicalPublication({
        ai: partialThrowAi,
        synthesizedOutput: SUBSTANTIVE_OUTPUT,
        finalPublicAnswerSource: "synthesizer",
        resolverFiredIntegrityGate: false,
        // executionCoverage intentionally omitted — forces the ai.executionCoverage
        // read path, which is then caught and replaced by FAIL_CLOSED_COVERAGE.
      });
    }).not.toThrow();

    // Coverage fell back → coverageUnknown must be true.
    expect(out?.trustSignals.coverageUnknown).toBe(true);

    // Trust extraction itself succeeded (only executionCoverage threw).
    expect(out?.trustSignals.trustExtractionFailed).toBe(false);

    // Jun 2026 audit-approved Fix G-v2 removed the coverage axis from
    // isCertificationForbidden: unknown coverage no longer hard-blocks
    // certification when all other trust signals are clean.
    expect(out?.decision.state).toBe("certified");
  });
});

describe("fail-closed: phaseDegradations getter throws → hasRequiredPhaseDegradation guard fires", () => {
  it("sets trustExtractionFailed=true and forces all three trust signals closed", () => {
    // hasRequiredPhaseDegradation(ai) calls getPhaseDegradations(ai) which
    // reads ai.phaseDegradations. A throwing getter there propagates back to
    // the try/catch at lines 308–317 in canonical-publication-decision.ts,
    // setting trustExtractionFailed and forcing all three trust booleans to
    // true. extractTrustInputsFromAI succeeds (it does not read phaseDegradations)
    // so isCertificationForbidden/shouldForceDegraded also complete normally;
    // only the hasRequiredPhaseDegradation call fails.
    const baseAi = cleanTrustAi();
    const partialThrowAi = new Proxy(baseAi, {
      get(target: Record<string, unknown>, prop: string | symbol) {
        if (prop === "phaseDegradations") {
          throw new Error("simulated phaseDegradations getter failure");
        }
        return Reflect.get(target, prop);
      },
    }) as Record<string, unknown>;

    let out: ReturnType<typeof resolveCanonicalPublication> | undefined;
    expect(() => {
      out = resolveCanonicalPublication({
        ai: partialThrowAi,
        synthesizedOutput: SUBSTANTIVE_OUTPUT,
        finalPublicAnswerSource: "synthesizer",
        resolverFiredIntegrityGate: false,
        executionCoverage: FULL_COVERAGE,
      });
    }).not.toThrow();

    // hasRequiredPhaseDegradation threw → trustExtractionFailed must be set.
    expect(out?.trustSignals.trustExtractionFailed).toBe(true);
    expect(out?.trustSignals.trustExtractionError).toMatch(
      /simulated phaseDegradations getter failure/,
    );

    // Fail-closed: all three trust booleans forced true.
    expect(out?.trustSignals.certificationForbidden).toBe(true);
    expect(out?.trustSignals.forceDegraded).toBe(true);
    expect(out?.trustSignals.requiredPhaseDegradationPresent).toBe(true);

    // With substantive output the fail-closed path resolves to advisory
    // (ADVISORY_TRUST_DEGRADED), never certified.
    expect(out?.decision.state).toBe("advisory");
    expect(out?.decision.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
    expect(out?.finalStatus).toBe("degraded");
    expect(out?.outputStatus).toBe("delivered");
  });

  it("phaseDegradations getter throws with no substantive output → withheld tuple", () => {
    const baseAi = cleanTrustAi();
    const partialThrowAi = new Proxy(baseAi, {
      get(target: Record<string, unknown>, prop: string | symbol) {
        if (prop === "phaseDegradations") {
          throw new Error("simulated phaseDegradations getter failure");
        }
        return Reflect.get(target, prop);
      },
    }) as Record<string, unknown>;

    const out = resolveCanonicalPublication({
      ai: partialThrowAi,
      synthesizedOutput: SHORT_OUTPUT,
      finalPublicAnswerSource: "synthesizer",
      resolverFiredIntegrityGate: false,
      executionCoverage: FULL_COVERAGE,
    });

    // No substantive output + fail-closed trust → withheld.
    expect(out.decision.state).toBe("withheld");
    expect(out.finalStatus).toBe("certified");
    expect(out.outputStatus).toBe("withheld");
  });
});

// ─── Regression: lockedRouteFamily throwing getter ───────────────────────────
// Previously the three reads of ai.lockedRouteFamily at the
// decidePublicationState(...) call site sat outside every try/catch, so a
// Proxy with a throwing lockedRouteFamily getter crashed the whole function.
// The fix pre-reads the value once under its own try/catch and falls back to
// null, consistent with the broader fail-closed contract.
describe("fail-closed: lockedRouteFamily getter throws", () => {
  it("degrades gracefully to null rather than crashing resolveCanonicalPublication", () => {
    // A Proxy that throws ONLY on lockedRouteFamily access. All other
    // trust-extraction properties resolve normally so the trust path
    // completes and we isolate the specific gap this fix closes.
    const baseAi = cleanTrustAi();
    const partialThrowingAi = new Proxy(baseAi, {
      get(target: Record<string, unknown>, prop: string | symbol) {
        if (prop === "lockedRouteFamily") {
          throw new Error("simulated lockedRouteFamily getter failure");
        }
        return Reflect.get(target, prop);
      },
    }) as Record<string, unknown>;

    let out: ReturnType<typeof resolveCanonicalPublication> | undefined;
    expect(() => {
      out = resolveCanonicalPublication({
        ai: partialThrowingAi,
        synthesizedOutput: SUBSTANTIVE_OUTPUT,
        finalPublicAnswerSource: "synthesizer",
        resolverFiredIntegrityGate: false,
        executionCoverage: FULL_COVERAGE,
      });
    }).not.toThrow();

    // lockedRouteFamily fell back to null — trust signals are otherwise clean
    // so publication still reaches certified (routing hints don't gate cert).
    expect(out?.decision.state).toBe("certified");
  });
});

// ─── Task #2766 — synthesisStatus derivation: body-only must NOT imply "completed" ──
//
// Task #2763 replaced the body-presence inference (`synthesized ? "completed" : null`)
// with a metadata-triplet check (synthesisFinishedAt + finite synthesisMs +
// synthesisOutputChars ≥ 150). These two tests lock that fix against regression:
//
//   Case A (pre-D-2 scenario): a row has a synthesized_output body in the DB but
//     NO explicit synthesisStatus stamp and NO completion metadata triplet.
//     Body presence alone must yield synthesisStatus === null, never "completed".
//
//   Case B (backward-compat): a row has the full metadata triplet but no explicit
//     status stamp. The triplet IS trusted — synthesisStatus === "completed".
describe("Task #2766 — buildTerminalDecisionEvidenceFromSession: synthesisStatus derivation", () => {
  it("Case A: body present with no status stamp and no metadata triplet → synthesisStatus is null", () => {
    // Constructs the exact pre-D-2 scenario: a session row with a long body
    // in synthesized_output but no synthesisStatus/synthesisFinalStatus stamp
    // and no synthesisFinishedAt/synthesisMs/synthesisOutputChars triplet.
    // A prior failed synthesis can leave a residual body — body presence alone
    // must never be promoted to "completed".
    const session = {
      id: 99001,
      synthesizedOutput: "A".repeat(300), // long body — clearly present
      adaptiveIntelligence: {
        synthesisStatus: null,
        synthesisFinalStatus: null,
        // triplet deliberately absent: no synthesisFinishedAt, synthesisMs, synthesisOutputChars
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session as unknown as Record<string, unknown>);

    expect(evidence.synthesisStatus).toBeNull();
  });

  it("Case B: full metadata triplet present with no explicit status stamp → synthesisStatus is 'completed'", () => {
    // The metadata triplet (synthesisFinishedAt + finite synthesisMs +
    // synthesisOutputChars ≥ 150) is the legacy fallback for sessions that
    // completed before an explicit synthesisStatus stamp was written.
    // When all three are present, synthesisStatus must resolve to "completed".
    const session = {
      id: 99002,
      synthesizedOutput: "A".repeat(300),
      adaptiveIntelligence: {
        synthesisStatus: null,       // no explicit stamp
        synthesisFinalStatus: null,  // no explicit stamp
        synthesisFinishedAt: "2026-08-07T00:00:00.000Z", // non-empty timestamp
        synthesisMs: 4200,           // finite, non-negative
        synthesisOutputChars: 300,   // ≥ 150 — meaningful output was produced
      },
    };

    const evidence = buildTerminalDecisionEvidenceFromSession(session as unknown as Record<string, unknown>);

    expect(evidence.synthesisStatus).toBe("completed");
  });
});
