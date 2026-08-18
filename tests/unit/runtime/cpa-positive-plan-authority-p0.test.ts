import { describe, expect, it, vi } from "vitest";

import {
  runCanonicalPublicationForSession,
  verifyCurrentPositivePublicationPlanAuthority,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { buildAndSealExecutionPlan } from "../../../server/lib/runtime/session-execution-plan";
import { buildCollectivePhasePlan } from "../../../server/lib/runtime/collective-phase-plan";
import { createCollectivePlanSeal } from "../../../server/lib/runtime/collective-plan-authority";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../server/lib/runtime/session-execution-abort", () => ({
  abortSessionExecution: vi.fn().mockReturnValue(0),
}));

const SESSION_ID = 88101;
const GENERATION = 4;
const PROMPT =
  "Should the board reject this contract? Make the call, name the dominant obligation, and give the reversal threshold.";
function paragraph(seed: string): string {
  return (
    `${seed} The board contract creates a direct conflict between the existing commitment and the proposed transaction. ` +
    "The record supports a concrete decision because the controlling facts are stable, the affected parties are identified, " +
    "and the material downside is reversible only before execution. The reasoning below is bounded to those verified facts. "
  );
}

const ANSWER = [
  "## Recommendation",
  `My recommendation is to reject the board contract in its current form and renegotiate before signing. ${paragraph("recommendation")}`,
  "## Dominant obligation",
  `The dominant obligation is the existing duty to avoid transferring uncompensated risk to the represented stakeholders. ${paragraph("obligation")}`,
  "## Reversal threshold",
  `The reversal threshold is a written risk allocation that fully protects those stakeholders; the recommendation would change if that protection becomes enforceable. ${paragraph("threshold")}`,
  "## Primary risk",
  `The primary risk is an irreversible transfer of liability without matching control or compensation. ${paragraph("risk")}`,
].join("\n\n");

function buildAuthorityFixture() {
  const collectivePlan = buildCollectivePhasePlan({ input: PROMPT });
  const collectivePlanSeal = createCollectivePlanSeal(collectivePlan, "session_creation");
  const phaseEligibility = collectivePlan.phaseIds.map((phaseId) => ({
    phaseId,
    eligibility: "required" as const,
    prerequisitePhaseIds: [] as string[],
  }));
  const executionPlan = buildAndSealExecutionPlan({
    sessionId: SESSION_ID,
    lockedRouteFamily: "decision_ethics_tradeoff",
    effectiveFamily: "decision_ethics_tradeoff",
    isDecisionRoute: true,
    isPersonalAdvisory: false,
    routeAuthoritySource: "test",
    phaseRoute: collectivePlan.phaseIds,
    phaseEligibility,
    collectivePlanApplied: true,
  });
  const dispositions = phaseEligibility.map((phase, index) => ({
    id: index + 1,
    sessionId: SESSION_ID,
    planId: executionPlan.planId,
    planRevision: executionPlan.planRevision ?? 1,
    routeExecutionGeneration: GENERATION,
    phaseId: phase.phaseId,
    disposition: "passed",
    isCanonical: true,
    attemptId: `attempt-${index + 1}`,
    attemptOrdinal: 1,
    source: "phase_execution_terminal",
  }));
  const session = {
    id: SESSION_ID,
    phaseRoute: [...collectivePlan.phaseIds],
    routeExecutionGeneration: GENERATION,
    adaptiveIntelligence: {
      executionPlan,
      collectivePlanRequired: true,
      collectivePlanId: collectivePlanSeal.planId,
      collectivePhasePlan: collectivePlan,
      collectivePlanSeal,
    },
  };
  return { collectivePlan, collectivePlanSeal, executionPlan, phaseEligibility, dispositions, session };
}

describe("CPA positive publication plan authority", () => {
  it("accepts only a hash-valid, seal-valid, route-identical, fully settled current scope", async () => {
    const fixture = buildAuthorityFixture();
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: fixture.dispositions,
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toMatchObject({
      valid: true,
      planId: fixture.executionPlan.planId,
      planRevision: 1,
      routeExecutionGeneration: GENERATION,
      plannedPhaseIds: fixture.collectivePlan.phaseIds,
    });
  });

  it("rejects a plan whose sealed hash no longer covers its current phase membership", async () => {
    const fixture = buildAuthorityFixture();
    const tamperedExecutionPlan = {
      ...fixture.executionPlan,
      phaseEligibility: fixture.executionPlan.phaseEligibility.slice(0, -1),
    };
    const storage = {
      getSession: vi.fn(async () => ({
        ...fixture.session,
        adaptiveIntelligence: {
          ...fixture.session.adaptiveIntelligence,
          executionPlan: tamperedExecutionPlan,
        },
      })),
      reconcilePhaseDispositionsForPlan: vi.fn(),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "execution_plan_hash_invalid",
    }));
    expect(storage.reconcilePhaseDispositionsForPlan).not.toHaveBeenCalled();
  });

  it("rejects an incomplete exact current disposition ledger", async () => {
    const fixture = buildAuthorityFixture();
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: fixture.dispositions.slice(0, -1),
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "phase_settlement_scope_or_cardinality_invalid",
    }));
  });

  it.each([
    "legacy_audit_reconciliation",
    "legacy_aggregate_skip_reconciliation",
    "canonical_phase_execution_reconciliation",
    "plan_revision_reconciliation",
  ])("rejects already-imported %s evidence even when reconciliation reports no new imports", async (source) => {
    const fixture = buildAuthorityFixture();
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: fixture.dispositions.map((row, index) => index === 0
          ? { ...row, source }
          : row),
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "phase_settlement_unverified_source",
    }));
  });

  it("rejects evidence imported during the authority check even if row sources appear direct", async () => {
    const fixture = buildAuthorityFixture();
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: fixture.dispositions,
        importedFromPriorPlan: 1,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "phase_settlement_imported_evidence",
    }));
  });

  it("rejects duplicate or foreign canonical rows instead of filtering them out", async () => {
    const fixture = buildAuthorityFixture();
    const duplicate = {
      ...fixture.dispositions[0],
      id: fixture.dispositions.length + 1,
      attemptId: "conflicting-attempt",
      attemptOrdinal: 2,
    };
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: [...fixture.dispositions, duplicate],
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "phase_settlement_scope_or_cardinality_invalid",
    }));
  });

  it("rejects a canonical row whose plan scope differs from the current sealed plan", async () => {
    const fixture = buildAuthorityFixture();
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: fixture.dispositions.map((row, index) => index === 0
          ? { ...row, planId: "foreign-plan" }
          : row),
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toEqual(expect.objectContaining({
      valid: false,
      reason: "phase_settlement_scope_or_cardinality_invalid",
    }));
  });

  it("accepts sealed-plan inapplicability as exact current-plan settlement", async () => {
    const fixture = buildAuthorityFixture();
    const sealedDisposition = {
      ...fixture.dispositions[0],
      disposition: "inapplicable",
      source: "sealed_execution_plan",
    };
    const storage = {
      getSession: vi.fn(async () => fixture.session),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions: [sealedDisposition, ...fixture.dispositions.slice(1)],
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
    };

    await expect(verifyCurrentPositivePublicationPlanAuthority(
      storage as never,
      SESSION_ID,
    )).resolves.toMatchObject({ valid: true });
  });

  it("blocks a positive candidate when the current session has no execution plan", async () => {
    const persist = vi.fn();
    const storage = {
      getSession: vi.fn(async () => ({
        id: SESSION_ID,
        createdAt: new Date("2026-08-18T00:00:00.000Z"),
        phaseRoute: ["phase_1", "phase_24"],
        routeExecutionGeneration: GENERATION,
        synthesizedOutput: ANSWER,
        adaptiveIntelligence: {
          synthesisAttempted: true,
          synthesisStatus: "completed",
          synthesisFinishedAt: "2026-08-18T00:01:00.000Z",
          synthesisMs: 1000,
          synthesisOutputChars: ANSWER.length,
          lockedRouteFamily: "decision_ethics_tradeoff",
        },
      })),
      getPhaseExecutions: vi.fn(async () => []),
      getAuditLogs: vi.fn(async () => []),
      updateSessionAdaptiveIntelligence: vi.fn(async () => undefined),
      persistTerminalTruthAtomic: persist,
    };

    await expect(runCanonicalPublicationForSession(
      storage as never,
      SESSION_ID,
      {
        userInput: PROMPT,
        extraCandidates: [{
          artifactId: "synth:complete",
          source: "synthesized_output",
          body: ANSWER,
          bodyLength: ANSWER.length,
          semanticClass: "substantive",
          deliveryEligible: true,
          exclusionReason: null,
          isSafetyCompatible: true,
          publicationRole: "final_answer",
        }],
      },
    )).rejects.toThrow("reason=execution_plan_missing");
    expect(persist).not.toHaveBeenCalled();
  });

  it("keeps explicit non-delivery emergency persistence independent of positive-plan authority", async () => {
    const source = await import("../../../server/lib/runtime/terminal-outcome/canonical-publication-decision");
    const storage = {
      persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => ({
        disposition: "committed" as const,
        committed: true,
        sessionId: SESSION_ID,
        canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
        selectedBodySha256: String(payload.selectedBodySha256),
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: GENERATION + 1,
      })),
    };

    await expect(source.forceCanonicalRuntimeFailureForSession(
      storage as never,
      SESSION_ID,
    )).resolves.toMatchObject({ persisted: true });
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledOnce();
  });
});
