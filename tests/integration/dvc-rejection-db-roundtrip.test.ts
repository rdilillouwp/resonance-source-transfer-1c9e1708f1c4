/**
 * Task #2566 — DVC rejection DB round-trip guard.
 *
 * Proves the full persistence round-trip: a session whose adaptiveIntelligence
 * blob is stored with decisionValidation.allPassed=false must surface
 * publicationState="advisory" after runCanonicalPublicationForSession and
 * must NEVER be promoted to "certified".
 *
 * What Task #2541's resolver unit test cannot catch:
 *   A future refactor of the persistence layer, the JSONB merger, or the
 *   AI-blob serialiser could re-introduce the certified-badge gap without
 *   touching the resolver. This test exercises the full chain:
 *
 *     createSession()
 *       → updateSessionSynthesizedOutput()        [candidate written to DB]
 *       → updateSessionAdaptiveIntelligence()     [DVC rejection written to JSONB column]
 *       → runCanonicalPublicationForSession()     [reads from DB, decides, persists back]
 *       → getSession()                            [reads persisted columns]
 *       → assert publicationState !== "certified"
 *
 * A second assertion exercises the output-level path that the public-response
 * endpoint uses, confirming the persisted AI blob yields the specific
 * ADVISORY_DVC_NOT_CERTIFIED reason code when fed to resolveCanonicalPublication.
 *
 * TWO-PATH COVERAGE
 * ─────────────────
 * Path A — CPA (terminal-outcome level): runCanonicalPublicationForSession
 *   Calls decideCanonicalPublication, which selects the best candidate from
 *   the candidate inventory without consulting trust signals directly.
 *   A synthesized_output candidate has semanticClass="substantive", so
 *   decideCanonicalPublication returns publicationState="advisory" (step 2
 *   of the CPA decision tree; "certified" requires semanticClass="certified").
 *   mapToV2ReasonCode maps all advisory CPA outcomes to the v2 code
 *   ADVISORY_VERIFIED_PHASE_RESCUE (the CPA's advisory bucket code).
 *   This path proves the DB write cannot produce "certified".
 *
 * Path B — output resolver (used by public-response endpoint):
 *   resolveCanonicalPublication reads the AI blob directly, invokes
 *   extractTrustInputsFromAI → isCertificationForbidden → dvc_not_certified,
 *   and produces the specific reason code ADVISORY_DVC_NOT_CERTIFIED.
 *   This path proves the DVC signal survives the JSONB round-trip intact
 *   and feeds the correct gate in the output resolver.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { runCanonicalPublicationForSession } from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import {
  resolveCanonicalPublication,
  type CanonicalPublicationInputs,
} from "../../server/lib/runtime/output/canonical-publication-decision";
import type { ExecutionCoverage } from "../../server/lib/runtime/phase-classification";

// ── Constants ─────────────────────────────────────────────────────────────────

/**
 * 320-char body — above the 300-char CPA "safe substantive" threshold so
 * decideCanonicalPublication hits step 2 (substantive candidate) and the
 * candidate's semanticClass drives the advisory/certified split.
 */
const SUBSTANTIVE_OUTPUT =
  "## Decision\nProceed with option A.\n\n## Why\n" +
  "Three converging signals support this conclusion across the analytic core " +
  "(grounding, consequence, adversarial). Confidence is bounded but adequate " +
  "for release in this advisory window.\n\n## Next action\nExecute step 1 within 24 hours.";

/**
 * Execution coverage fixture that satisfies the isCertificationForbidden
 * coverage axis used by the output-level resolver.
 */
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

/**
 * Minimal AI blob that satisfies isCognitionGradeRun (so extractTrustInputsFromAI
 * returns a real TrustInputs object) but carries decisionValidation.allPassed=false
 * — the four-stage constraint validator explicitly rejected the output.
 *
 * This is the SAME structure as dvcNotCertifiedAi() in the unit suite
 * (canonical-publication-decision.test.ts).
 */
function dvcRejectedAiBlob(): Record<string, unknown> {
  return {
    synthesisAttempted: true,
    // Stamp synthesis as completed so runCanonicalPublicationForSession does not
    // treat this as a session requiring re-synthesis ("synthesis_required_but_not_scheduled").
    synthesisStatus: "completed",
    synthesisMs: 3500,
    routeFamily: "qualitative-advisory",
    lockedRouteFamily: "qualitative-advisory",
    canonicalPublicationCompatibility: "legacy_or_resumed_session",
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
    terminalCertificationContract: {
      evaluations: [{ layer: "layer_1_grounding", status: "present" }],
    },
    executionCoverage: FULL_COVERAGE,
    // THE DVC REJECTION — the field under test.
    decisionValidation: { allPassed: false },
  };
}

// ── Suite ─────────────────────────────────────────────────────────────────────

describe("Task #2566 — DVC rejection DB round-trip: publicationState never certified", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task2566 DVC Rejection Round-Trip Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  // ── Path A: CPA terminal-outcome path ─────────────────────────────────────

  it(
    "Path A — runCanonicalPublicationForSession: publicationState='advisory', never 'certified'",
    async () => {
      // Step 1 — Create session.
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });
      const sessionId = session.id;

      // Step 2 — Write synthesized output so the candidate inventory is
      // non-empty and evaluateTerminalizationEligibility passes.
      await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_OUTPUT);

      // Step 3 — Persist the DVC-rejected AI blob via the standard JSONB
      // merge writer. This is the write site a future AI-blob refactor
      // would most likely change.
      await storage.updateSessionAdaptiveIntelligence(
        sessionId,
        dvcRejectedAiBlob() as Parameters<typeof storage.updateSessionAdaptiveIntelligence>[1],
      );

      // Step 4 — Run the canonical publication decision. This reads the
      // session + AI blob from the DB, decides, and persists back.
      const result = await runCanonicalPublicationForSession(storage, sessionId);

      // Step 5 — Assert on the return value.
      expect(
        result.persisted.publicationState,
        "CPA return value: publicationState must be advisory, never certified",
      ).toBe("advisory");
      expect(
        result.persisted.publicationState,
        "CPA return value: publicationState must not be certified",
      ).not.toBe("certified");

      // Step 6 — Read back from the DB and assert the persisted columns.
      const persisted = await storage.getSession(sessionId);
      expect(persisted, "session row must exist after finalization").toBeDefined();

      expect(
        persisted!.publicationState,
        "DB column sessions.publication_state: must be advisory, never certified",
      ).toBe("advisory");

      expect(
        persisted!.publicationState,
        "DB column sessions.publication_state: must not be certified (verified badge must stay hidden)",
      ).not.toBe("certified");

      // mapToV2ReasonCode now inspects evidence.dvcNotCertified and emits the
      // specific reason code ADVISORY_DVC_NOT_CERTIFIED rather than the generic
      // advisory bucket code ADVISORY_VERIFIED_PHASE_RESCUE, so DB telemetry
      // accurately records the DVC rejection cause.
      expect(
        persisted!.publicationReasonCode,
        "DB column publication_reason_code: must be ADVISORY_DVC_NOT_CERTIFIED for DVC-rejected sessions",
      ).toBe("ADVISORY_DVC_NOT_CERTIFIED");
      expect(
        persisted!.publicationReasonCode,
        "DB column publication_reason_code: must not be CERTIFIED",
      ).not.toBe("CERTIFIED");
    },
  );

  // ── Path B: output-level resolver path (public-response endpoint) ──────────

  it(
    "Path B — persisted AI blob feeds resolveCanonicalPublication → ADVISORY_DVC_NOT_CERTIFIED",
    async () => {
      // Step 1 — Create a fresh session and persist the DVC-rejected AI blob.
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });
      const sessionId = session.id;

      await storage.updateSessionAdaptiveIntelligence(
        sessionId,
        dvcRejectedAiBlob() as Parameters<typeof storage.updateSessionAdaptiveIntelligence>[1],
      );

      // Step 2 — Read the session back from the DB to get the round-tripped
      // JSONB blob. Any serialisation or merge bug would surface here.
      const persisted = await storage.getSession(sessionId);
      expect(persisted, "session row must exist").toBeDefined();

      const aiBlob =
        (persisted!.adaptiveIntelligence as Record<string, unknown>) ?? {};

      // Step 3 — Verify the DVC signal survived the DB round-trip.
      const dvc = aiBlob.decisionValidation as Record<string, unknown> | undefined;
      expect(
        dvc,
        "decisionValidation must survive JSONB serialization round-trip",
      ).toBeDefined();
      expect(
        dvc?.allPassed,
        "decisionValidation.allPassed must remain false after DB round-trip",
      ).toBe(false);

      // Step 4 — Feed the persisted AI blob to the output-level resolver
      // (the path the public-response endpoint uses).
      const inputs: CanonicalPublicationInputs = {
        ai: aiBlob,
        synthesizedOutput: SUBSTANTIVE_OUTPUT,
        finalPublicAnswerSource: "synthesizer",
        resolverFiredIntegrityGate: false,
        executionCoverage: FULL_COVERAGE,
      };
      const outcome = resolveCanonicalPublication(inputs);

      // Step 5 — The output resolver must detect the DVC rejection and
      // produce the specific reason code, never "certified".
      expect(
        outcome.decision.state,
        "output resolver: publicationState must be advisory when DVC rejected",
      ).toBe("advisory");
      expect(
        outcome.decision.reasonCode,
        "output resolver: reasonCode must be ADVISORY_DVC_NOT_CERTIFIED",
      ).toBe("ADVISORY_DVC_NOT_CERTIFIED");
      expect(
        outcome.trustSignals.certificationForbidden,
        "output resolver: certificationForbidden must be true when DVC rejected",
      ).toBe(true);
      expect(
        outcome.trustSignals.certificationForbiddenReasons,
        "output resolver: certificationForbiddenReasons must include dvc_not_certified",
      ).toContain("dvc_not_certified");
      expect(
        outcome.decision.state,
        "output resolver: must never return certified when DVC rejected",
      ).not.toBe("certified");
    },
  );

  // ── Cross-path invariant ───────────────────────────────────────────────────

  it(
    "invariant — both paths agree: publicationState is advisory, never certified",
    async () => {
      // One session; exercise both write paths so neither can produce "certified".
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });
      const sessionId = session.id;

      await storage.updateSessionSynthesizedOutput(sessionId, SUBSTANTIVE_OUTPUT);
      await storage.updateSessionAdaptiveIntelligence(
        sessionId,
        dvcRejectedAiBlob() as Parameters<typeof storage.updateSessionAdaptiveIntelligence>[1],
      );

      // CPA path.
      const cpaResult = await runCanonicalPublicationForSession(storage, sessionId);
      expect(cpaResult.persisted.publicationState).not.toBe("certified");

      // Read back from DB.
      const dbRow = await storage.getSession(sessionId);
      expect(dbRow!.publicationState).not.toBe("certified");

      // Output-resolver path on the persisted blob.
      const aiBlob =
        (dbRow!.adaptiveIntelligence as Record<string, unknown>) ?? {};
      const resolverOutcome = resolveCanonicalPublication({
        ai: aiBlob,
        synthesizedOutput: SUBSTANTIVE_OUTPUT,
        finalPublicAnswerSource: "synthesizer",
        resolverFiredIntegrityGate: false,
        executionCoverage: FULL_COVERAGE,
      });
      expect(resolverOutcome.decision.state).not.toBe("certified");

      // All three independently agree.
      expect(cpaResult.persisted.publicationState).toBe("advisory");
      expect(dbRow!.publicationState).toBe("advisory");
      expect(resolverOutcome.decision.state).toBe("advisory");
    },
  );
});
