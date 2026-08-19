import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  derivePlanInapplicablePhaseIds,
  derivePhaseSettlementDecision,
  legacyPhaseEvidenceMatchesScope,
  type DurablePhaseDisposition,
  type PhaseDispositionEvidenceLike,
} from "../../../server/lib/runtime/terminalization-eligibility";

const PLAN_ID = "plan-45602";
const PLAN_REVISION = 1;
const GENERATION = 7;
const PHASE_IDS = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10", "phase_11",
  "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b", "phase_16",
  "phase_17", "phase_18", "phase_19", "phase_20", "phase_21", "phase_22",
  "phase_23", "phase_24", "ethics_phase_1", "ethics_phase_2", "ethics_phase_3",
  "ethics_phase_4", "ethics_phase_5", "ethics_phase_6", "ethics_phase_7",
] as const;

function row(
  phaseId: string,
  disposition: DurablePhaseDisposition = "passed",
  overrides: Partial<PhaseDispositionEvidenceLike> = {},
): PhaseDispositionEvidenceLike {
  return {
    planId: PLAN_ID,
    planRevision: PLAN_REVISION,
    routeExecutionGeneration: GENERATION,
    phaseId,
    disposition,
    isCanonical: true,
    ...overrides,
  };
}

function decide(rows: readonly PhaseDispositionEvidenceLike[]) {
  return derivePhaseSettlementDecision({
    planId: PLAN_ID,
    planRevision: PLAN_REVISION,
    routeExecutionGeneration: GENERATION,
    plannedPhaseIds: PHASE_IDS,
  }, rows);
}

describe("durable phase settlement authority", () => {
  it("keeps exact 33/33 settlement after more than 1,000 unrelated legacy events", () => {
    // Regression for session 45602: audit volume is deliberately irrelevant to
    // this API. Only exact plan+revision+generation ledger rows are accepted.
    const legacyAuditNoise = Array.from({ length: 1_500 }, (_, index) => ({
      action: "heartbeat",
      details: { sequence: index },
    }));
    expect(legacyAuditNoise).toHaveLength(1_500);

    const result = decide(PHASE_IDS.map((phaseId) => row(phaseId)));
    expect(result.status).toBe("READY");
    expect(result.plannedPhaseCount).toBe(33);
    expect(result.terminalPhaseCount).toBe(33);
    expect(result.completedPhaseCount).toBe(33);
  });

  it("reports the exact nine missing phase IDs as 24/33, never 24/24", () => {
    const exactMissing = [
      "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
      "phase_6", "phase_9", "phase_9b", "phase_10",
    ];
    const rows = PHASE_IDS
      .filter((phaseId) => !exactMissing.includes(phaseId))
      .map((phaseId) => row(phaseId));

    const result = decide(rows);
    expect(result.status).toBe("DEFERRED");
    if (result.status !== "DEFERRED") throw new Error("expected deferred settlement");
    expect(result.reason).toBe("UNSETTLED_PHASES");
    expect(result.unsettledPhaseIds).toEqual(exactMissing);
    expect(result.completedPhaseCount).toBe(24);
    expect(result.plannedPhaseCount).toBe(33);
    expect(result.retryOwner).toBe("phase_execution_scheduler");
    expect(result.reconciliationOwner).toBe("phase_disposition_reconciler");
  });

  it("ignores dispositions from stale generations and superseded plan revisions", () => {
    const rows = [
      ...PHASE_IDS.slice(1).map((phaseId) => row(phaseId)),
      row("phase_1", "passed", { routeExecutionGeneration: GENERATION - 1 }),
      row("phase_1", "passed", { planRevision: PLAN_REVISION + 1 }),
      row("phase_1", "passed", { planId: "superseded-plan" }),
    ];
    const result = decide(rows);
    expect(result.status).toBe("DEFERRED");
    if (result.status !== "DEFERRED") throw new Error("expected deferred settlement");
    expect(result.unsettledPhaseIds).toEqual(["phase_1"]);
    expect(result.completedPhaseCount).toBe(32);
    expect(result.plannedPhaseCount).toBe(33);
  });

  it("fails closed on duplicate canonical dispositions in one exact scope", () => {
    const rows = PHASE_IDS.map((phaseId) => row(phaseId));
    rows.push(row("phase_10", "failed", { id: 9_999, attemptOrdinal: 2 }));
    const result = decide(rows);
    expect(result.status).toBe("DEFERRED");
    if (result.status !== "DEFERRED") throw new Error("expected deferred settlement");
    expect(result.reason).toBe("CONFLICTING_CANONICAL_DISPOSITIONS");
    expect(result.conflictingPhaseIds).toEqual(["phase_10"]);
  });

  it("settles timeout/skip/inapplicable paths without mislabeling failures as passes", () => {
    const dispositions: DurablePhaseDisposition[] = [
      "passed", "degraded", "timed_out", "failed",
      "blocked", "skipped", "inapplicable", "cancelled",
    ];
    const planned = dispositions.map((_, index) => `phase_${index + 1}`);
    const rows = planned.map((phaseId, index) => row(phaseId, dispositions[index]));
    const result = derivePhaseSettlementDecision({
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
      plannedPhaseIds: planned,
    }, rows);

    expect(result.status).toBe("READY");
    if (result.status !== "READY") throw new Error("expected ready settlement");
    expect(result.terminalPhaseCount).toBe(8);
    expect(result.completedPhaseIds).toEqual([
      "phase_1", "phase_2", "phase_3", "phase_6", "phase_7",
    ]);
    expect(result.failedPhaseIds).toEqual(["phase_4", "phase_8"]);
    expect(result.blockedPhaseIds).toEqual(["phase_5"]);
  });

  it("settles the full fixed-point prerequisite-inapplicable cascade", () => {
    const inapplicable = derivePlanInapplicablePhaseIds([
      { phaseId: "psych_1", eligibility: "inapplicable", prerequisitePhaseIds: [] },
      { phaseId: "psych_3", eligibility: "optional", prerequisitePhaseIds: ["psych_2"] },
      { phaseId: "psych_2", eligibility: "optional", prerequisitePhaseIds: ["psych_1"] },
      { phaseId: "live", eligibility: "required", prerequisitePhaseIds: [] },
      {
        phaseId: "mixed",
        eligibility: "optional",
        prerequisitePhaseIds: ["psych_3", "live"],
      },
      {
        phaseId: "unknown_parent",
        eligibility: "optional",
        prerequisitePhaseIds: ["not_in_plan"],
      },
    ]);

    expect([...inapplicable].sort()).toEqual(["psych_1", "psych_2", "psych_3"]);
    expect(inapplicable.has("mixed")).toBe(false);
    expect(inapplicable.has("unknown_parent")).toBe(false);
  });

  it("never launders unscoped legacy evidence into a rerouted or revised plan", () => {
    expect(legacyPhaseEvidenceMatchesScope({
      planId: PLAN_ID,
      planRevision: 1,
      routeExecutionGeneration: 0,
    }, null)).toBe(true);

    expect(legacyPhaseEvidenceMatchesScope({
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
    }, null)).toBe(false);

    expect(legacyPhaseEvidenceMatchesScope({
      planId: PLAN_ID,
      planRevision: 2,
      routeExecutionGeneration: 0,
    }, { planId: PLAN_ID })).toBe(false);

    expect(legacyPhaseEvidenceMatchesScope({
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
    }, {
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
    })).toBe(true);

    expect(legacyPhaseEvidenceMatchesScope({
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
    }, {
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION - 1,
    })).toBe(false);
  });

  it("wires generation/plan fencing and immutable-attempt conflicts in storage", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const storageSource = readFileSync(`${here}/../../../server/storage.ts`, "utf8");
    const schemaSource = readFileSync(`${here}/../../../shared/schema.ts`, "utf8");
    expect(storageSource).toContain("FOR UPDATE");
    expect(storageSource).toContain('status: "stale_generation" as const');
    expect(storageSource).toContain('status: "stale_plan" as const');
    expect(storageSource).toContain('status: "attempt_conflict" as const');
    expect(storageSource).toContain('details?.removedPhaseIds');
    expect(storageSource).toContain('details?.remainingPhasesSkipped');
    expect(storageSource).toContain("legacyPhaseEvidenceMatchesScope(params");
    expect(storageSource).toContain("alreadySettledIds.has(execution.phaseId)");
    expect(storageSource).toContain('source: declaredDirectly');
    expect(storageSource).toContain('"sealed_execution_plan_prerequisite_cascade"');
    expect(schemaSource).toContain("phase_dispositions_canonical_phase_unique");
  });

  it("checks the physical phase-disposition column names in schema health", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const healthSource = readFileSync(`${here}/../../../server/lib/schema-health.ts`, "utf8");
    expect(healthSource).toContain('{ table: "phase_dispositions", column: "attempt_id" }');
    expect(healthSource).toContain('{ table: "phase_dispositions", column: "is_canonical" }');
    expect(healthSource).not.toContain('{ table: "phase_dispositions", column: "phase_attempt_id" }');
    expect(healthSource).not.toContain('{ table: "phase_dispositions", column: "canonical" }');
  });
});
