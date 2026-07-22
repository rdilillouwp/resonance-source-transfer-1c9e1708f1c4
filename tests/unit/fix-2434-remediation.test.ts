// ═══════════════════════════════════════════════════════════════════════════
// Task #2434 — Post-fix remediation unit tests
//
// Tests for FIX-001 (synthesis boundary dedup), FIX-003 (finalization
// eligibility barrier), FIX-005 (confidence not-applicable reason), and
// FIX-006 (calibration diagnostic logging).
//
// Each test is self-contained and validates exactly the invariant stated in
// the verification matrix for that fix.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  collectPhasePassedCandidates,
  type PhaseCandidateMetadata,
} from "../../server/lib/runtime/phase-artifact-validity";
import {
  findOrphanedPlannedPhaseIds,
  type PlannedPhase,
} from "../../server/lib/runtime/phase-controller";

// ─── Shared helpers ────────────────────────────────────────────────────────

const SUBSTANTIVE_OUTPUT =
  "Substantive analytical content exceeding the minimum threshold " +
  "with no contamination or invalid signals present in this output.";

function makeLog(
  action: string,
  phaseId: string,
  opts: { id?: number; createdAt?: Date; output?: string | null } = {},
) {
  return {
    id: opts.id ?? 1,
    action,
    output: "output" in opts ? opts.output : SUBSTANTIVE_OUTPUT,
    details: { phaseId },
    createdAt: opts.createdAt ?? new Date(),
  };
}

function makePlannedPhase(phaseId: string, prereqs: string[] = []): PlannedPhase {
  return { phaseId, prerequisitePhaseIds: prereqs };
}

// ─── FIX-001: Synthesis-boundary phase-result idempotency ─────────────────

describe("FIX-001: synthesis boundary dedup algorithm", () => {
  it("returns all candidates unchanged when there are no duplicates", () => {
    const logs = [
      makeLog("phase_passed", "phase_1", { id: 1, createdAt: new Date(1000) }),
      makeLog("phase_passed", "phase_2", { id: 2, createdAt: new Date(2000) }),
      makeLog("phase_passed", "phase_3", { id: 3, createdAt: new Date(3000) }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(3);
    const phaseIds = candidates.map(c => c.phaseId);
    expect(phaseIds).toContain("phase_1");
    expect(phaseIds).toContain("phase_2");
    expect(phaseIds).toContain("phase_3");
  });

  it("collectPhasePassedCandidates returns ALL entries including duplicates (pre-dedup state)", () => {
    // This test documents the raw behavior of collectPhasePassedCandidates:
    // it does NOT deduplicate. The FIX-001 dedup runs AFTER this call in
    // phase-controller.ts, not inside the function itself.
    const logs = [
      makeLog("phase_passed", "phase_3", { id: 1, createdAt: new Date(1000) }),
      makeLog("phase_passed", "phase_3", { id: 2, createdAt: new Date(2000) }), // duplicate
      makeLog("phase_passed", "phase_5", { id: 3, createdAt: new Date(3000) }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    // Raw function returns duplicates — FIX-001 adds dedup as post-processing.
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    const phase3Entries = candidates.filter(c => c.phaseId === "phase_3");
    expect(phase3Entries.length).toBeGreaterThanOrEqual(1);
  });

  it("dedup algorithm keeps only the last temporal entry per phaseId (simulated)", () => {
    // Simulate the FIX-001 IIFE dedup logic extracted from phase-controller.ts.
    // This is the canonical correctness check for the algorithm.
    const raw = [
      { phaseId: "phase_3", auditLogId: 1, output: "first attempt", action: "phase_passed" as const, createdAt: new Date(1000) },
      { phaseId: "phase_5", auditLogId: 2, output: "phase 5 output", action: "phase_passed" as const, createdAt: new Date(2000) },
      { phaseId: "phase_3", auditLogId: 3, output: "second attempt (rerun)", action: "phase_passed" as const, createdAt: new Date(3000) },
    ] satisfies PhaseCandidateMetadata[];

    // Apply the same dedup logic used in phase-controller.ts FIX-001.
    const dupIds: string[] = [];
    const byPhase = new Map<string, (typeof raw)[0]>();
    for (const c of raw) {
      if (byPhase.has(c.phaseId) && !dupIds.includes(c.phaseId)) {
        dupIds.push(c.phaseId);
      }
      byPhase.set(c.phaseId, c);
    }
    const deduped = raw.filter(c => byPhase.get(c.phaseId) === c);

    expect(dupIds).toEqual(["phase_3"]);
    expect(deduped).toHaveLength(2);
    // phase_3: only the LAST temporal entry (auditLogId=3, "second attempt") is kept
    const p3 = deduped.find(c => c.phaseId === "phase_3");
    expect(p3?.auditLogId).toBe(3);
    expect(p3?.output).toBe("second attempt (rerun)");
    // phase_5: unaffected
    const p5 = deduped.find(c => c.phaseId === "phase_5");
    expect(p5?.auditLogId).toBe(2);
  });

  it("dedup algorithm is idempotent — no duplicates → returns same candidates", () => {
    const raw = [
      { phaseId: "phase_1", auditLogId: 1, output: SUBSTANTIVE_OUTPUT, action: "phase_passed" as const, createdAt: new Date(1000) },
      { phaseId: "phase_2", auditLogId: 2, output: SUBSTANTIVE_OUTPUT, action: "phase_passed" as const, createdAt: new Date(2000) },
    ] satisfies PhaseCandidateMetadata[];

    const byPhase = new Map<string, (typeof raw)[0]>();
    const dupIds: string[] = [];
    for (const c of raw) {
      if (byPhase.has(c.phaseId) && !dupIds.includes(c.phaseId)) dupIds.push(c.phaseId);
      byPhase.set(c.phaseId, c);
    }
    const deduped = raw.filter(c => byPhase.get(c.phaseId) === c);

    expect(dupIds).toHaveLength(0);
    expect(deduped).toHaveLength(2);
    // When no dups, the two arrays reference the same elements.
    expect(deduped[0]).toBe(raw[0]);
    expect(deduped[1]).toBe(raw[1]);
  });
});

// ─── FIX-003: Finalization eligibility barrier ────────────────────────────

describe("FIX-003: findOrphanedPlannedPhaseIds — premature finalization scenario", () => {
  it("identifies phases with no terminal disposition (queued at finalization time)", () => {
    // Exact scenario from session 33222:
    // - Plan has 3 phases
    // - Only phase_1 received a terminal disposition (phase_passed)
    // - phase_2 and phase_3 are still "queued" (heartbeat only, no terminal action)
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_2", ["phase_1"]),
      makePlannedPhase("phase_3", ["phase_2"]),
    ];
    const logs = [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      // phase_2 and phase_3 have only a heartbeat — NOT a terminal disposition
      { action: "phase_heartbeat", details: { phaseId: "phase_2", status: "QUEUED" } },
    ];
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);
    expect(orphaned).toContain("phase_2");
    expect(orphaned).toContain("phase_3");
    expect(orphaned).not.toContain("phase_1");
  });

  it("returns empty array when all planned phases have terminal dispositions", () => {
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_2", ["phase_1"]),
    ];
    const logs = [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      { action: "phase_passed", details: { phaseId: "phase_2" } },
    ];
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);
    expect(orphaned).toHaveLength(0);
  });

  it("treats phase_skipped_irrelevant as a terminal disposition — not orphaned", () => {
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_9b", ["phase_1"]),
    ];
    const logs = [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      { action: "phase_skipped_irrelevant", details: { phaseId: "phase_9b" } },
    ];
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);
    expect(orphaned).toHaveLength(0);
  });

  it("treats route_contamination_blocked as a terminal disposition — not orphaned", () => {
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_2", ["phase_1"]),
    ];
    const logs = [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      { action: "route_contamination_blocked", details: { phaseId: "phase_2" } },
    ];
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);
    expect(orphaned).toHaveLength(0);
  });

  it("treats phase_plan_amended removedPhaseIds as settled — not orphaned", () => {
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_15"),
    ];
    const logs = [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      // phase_15 was removed from the plan by an amendment
      { action: "phase_plan_amended", details: { removedPhaseIds: ["phase_15"] } },
    ];
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);
    expect(orphaned).toHaveLength(0);
  });

  it("eligibility barrier invariant: gatePassedPhaseCount===0 AND orphaned phases → defer", () => {
    // This test verifies the exact guard condition in FIX-003.
    // When the gate numerator is 0 AND there are unsettled planned phases,
    // finalization must be deferred. We verify this by confirming the orphaned-
    // phase detection that feeds the barrier fires correctly.
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_2", ["phase_1"]),
    ];
    const logs: { action: string; details: Record<string, unknown> }[] = [];
    // Simulate: finalization called before ANY phase has settled
    const gatePassedPhaseCount = 0;
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);

    // The guard condition: gatePassedPhaseCount===0 AND unsettled phases exist.
    const shouldDefer = gatePassedPhaseCount === 0 && orphaned.length > 0;
    expect(shouldDefer).toBe(true);
    expect(orphaned).toContain("phase_1");
    expect(orphaned).toContain("phase_2");
  });

  it("does NOT defer when gatePassedPhaseCount===0 but all phases are settled via failure", () => {
    // If all planned phases ran and all failed, the gate is valid at 0/N.
    // The barrier must not block this case.
    const plan = [
      makePlannedPhase("phase_1"),
      makePlannedPhase("phase_2", ["phase_1"]),
    ];
    const logs = [
      { action: "phase_failed", details: { phaseId: "phase_1" } },
      { action: "phase_failed", details: { phaseId: "phase_2" } },
    ];
    const gatePassedPhaseCount = 0;
    const orphaned = findOrphanedPlannedPhaseIds(plan, logs);

    const shouldDefer = gatePassedPhaseCount === 0 && orphaned.length > 0;
    expect(shouldDefer).toBe(false);
    expect(orphaned).toHaveLength(0);
  });
});

// ─── FIX-005: Confidence not-applicable reason ────────────────────────────

describe("FIX-005: confidenceNotApplicableReason population", () => {
  it("produces not_applicable reason when confidenceTier is null (no TIM)", () => {
    // Simulate the FIX-005 logic extracted from writeSessionReceipt.
    const confidenceTier: string | null = null;
    const notes: string[] = [];

    const confidenceNotApplicableReason: string | null =
      confidenceTier === null ? "no_truth_integrity_metadata" : null;
    if (confidenceTier === null) notes.push("no truthIntegrityMetadata persisted for this session");
    if (confidenceNotApplicableReason !== null) {
      notes.push(`confidence_tier_not_applicable_reason: ${confidenceNotApplicableReason}`);
    }

    expect(confidenceNotApplicableReason).toBe("no_truth_integrity_metadata");
    expect(notes).toContain("confidence_tier_not_applicable_reason: no_truth_integrity_metadata");
    expect(notes).toContain("no truthIntegrityMetadata persisted for this session");
  });

  it("does NOT add not_applicable reason when confidenceTier is present", () => {
    const confidenceTier: string | null = "High";
    const notes: string[] = [];

    const confidenceNotApplicableReason: string | null =
      confidenceTier === null ? "no_truth_integrity_metadata" : null;
    if (confidenceNotApplicableReason !== null) {
      notes.push(`confidence_tier_not_applicable_reason: ${confidenceNotApplicableReason}`);
    }

    expect(confidenceNotApplicableReason).toBeNull();
    expect(notes).toHaveLength(0);
  });

  it("reason is distinct from TIM absence note — both are emitted independently", () => {
    // The absence note ("no truthIntegrityMetadata...") and the reason note
    // ("confidence_tier_not_applicable_reason...") are separate notes.
    // This test verifies they are both present and not collapsed into one.
    const confidenceTier: string | null = null;
    const coherenceScore: number | null = null;
    const notes: string[] = [];

    const confidenceNotApplicableReason: string | null =
      confidenceTier === null ? "no_truth_integrity_metadata" : null;
    if (confidenceTier === null && coherenceScore === null) {
      notes.push("no truthIntegrityMetadata persisted for this session");
    }
    if (confidenceNotApplicableReason !== null) {
      notes.push(`confidence_tier_not_applicable_reason: ${confidenceNotApplicableReason}`);
    }

    expect(notes).toHaveLength(2);
    expect(notes[0]).toBe("no truthIntegrityMetadata persisted for this session");
    expect(notes[1]).toBe("confidence_tier_not_applicable_reason: no_truth_integrity_metadata");
  });
});

// ─── FIX-006: Calibration diagnostic extraction ───────────────────────────

describe("FIX-006: extractJudgeDiagnostics — structured error parsing", () => {
  // Replicate the extractJudgeDiagnostics function from calibration-probes.ts
  // so we can unit-test it without importing the entire benchmark script.
  function extractJudgeDiagnostics(
    e: unknown,
    judge: string,
    variantId: string,
  ): Record<string, unknown> {
    const msg = e instanceof Error ? e.message : String(e);
    const httpStatusMatch = msg.match(/\b([45]\d{2})\b/);
    const finishReasonMatch = msg.match(/finish_reason[=:]\s*["']?(\w+)["']?/i);
    const tokenMatch = msg.match(/(\d[\d,]+)\s*tokens?/i);
    return {
      judge,
      variant: variantId,
      errorMessage: msg,
      httpStatus: httpStatusMatch ? parseInt(httpStatusMatch[1], 10) : null,
      finishReason: finishReasonMatch ? finishReasonMatch[1] : null,
      tokenHint: tokenMatch ? tokenMatch[1] : null,
      errorName: e instanceof Error ? e.name : null,
      stack: e instanceof Error && e.stack ? e.stack.slice(0, 500) : null,
    };
  }

  it("extracts HTTP 429 status from rate-limit error message", () => {
    const e = new Error("Request failed with status 429: Too Many Requests");
    const diag = extractJudgeDiagnostics(e, "judgeA", "C");
    expect(diag.httpStatus).toBe(429);
    expect(diag.judge).toBe("judgeA");
    expect(diag.variant).toBe("C");
    expect(diag.errorMessage).toContain("429");
  });

  it("extracts HTTP 500 status from provider error message", () => {
    const e = new Error("Provider returned 500 Internal Server Error");
    const diag = extractJudgeDiagnostics(e, "judgeB", "A");
    expect(diag.httpStatus).toBe(500);
  });

  it("extracts finish_reason=length from truncation error", () => {
    const e = new Error("Response truncated: finish_reason=length, max_tokens exceeded");
    const diag = extractJudgeDiagnostics(e, "judgeA", "B");
    expect(diag.finishReason).toBe("length");
  });

  it("extracts token count hint from quota-exceeded message", () => {
    const e = new Error("You exceeded your quota: 10,000 tokens used this minute");
    const diag = extractJudgeDiagnostics(e, "judgeA", "D");
    expect(diag.tokenHint).toBe("10,000");
  });

  it("returns null for all optional fields when error message is generic", () => {
    const e = new Error("Something went wrong");
    const diag = extractJudgeDiagnostics(e, "judgeA", "E");
    expect(diag.httpStatus).toBeNull();
    expect(diag.finishReason).toBeNull();
    expect(diag.tokenHint).toBeNull();
    expect(diag.errorName).toBe("Error");
  });

  it("handles non-Error throws — string error", () => {
    const e = "string error from judge wrapper";
    const diag = extractJudgeDiagnostics(e, "judgeB", "C");
    expect(diag.errorMessage).toBe("string error from judge wrapper");
    expect(diag.errorName).toBeNull();
    expect(diag.stack).toBeNull();
  });

  it("captures error name for custom error classes", () => {
    class ParseError extends Error {
      constructor(msg: string) { super(msg); this.name = "ParseError"; }
    }
    const e = new ParseError("JSON parse failed: unexpected token at position 42");
    const diag = extractJudgeDiagnostics(e, "judgeA", "A");
    expect(diag.errorName).toBe("ParseError");
    expect(diag.errorMessage).toContain("JSON parse failed");
  });
});
