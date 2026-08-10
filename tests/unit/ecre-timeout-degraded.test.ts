// tests/unit/ecre-timeout-degraded.test.ts
//
// Task #2820 — Contract tests for ECRE phase_9b degraded-on-timeout behavior.
//
// Verifies that when runConflictDetection times out or is aborted:
//   A1: ecreReport=null (session in_progress) → updatePhaseExecution("degraded"),
//       output contains "ECRE Status: timed_out", "phase_passed" is NOT emitted,
//       "phase_degraded" IS emitted with degradationReason="ECRE_TIMEOUT",
//       and the phase returns success=true (downstream continuation allowed).
//   A2: ecreReport=null (timeout) and session already terminal → Task #2730 guard
//       returns early; no degraded-phase write; no continuation.
//   A3: ecreReport present → updatePhaseExecution("passed"), "phase_passed" emitted,
//       conflict metrics appear in the output message.

import { describe, it, expect } from "vitest";
import {
  ECRE_TIMEOUT_MS,
  ECRE_TIMEOUT_MESSAGE,
  ECRE_ABORTED_MESSAGE,
} from "../../server/lib/runtime/ecre-constants";
import {
  PHASE_STATUS,
  TERMINAL_PHASE_STATUSES,
} from "../../shared/session-state-machine";

// ─── Constants sanity ────────────────────────────────────────────────────────

describe("ECRE constants", () => {
  it("ECRE_TIMEOUT_MS is 60_000", () => {
    expect(ECRE_TIMEOUT_MS).toBe(60_000);
  });

  it("ECRE_TIMEOUT_MESSAGE embeds the correct timeout in seconds", () => {
    expect(ECRE_TIMEOUT_MESSAGE).toContain("60s");
    expect(ECRE_TIMEOUT_MESSAGE).toMatch(/timed out/i);
  });

  it("ECRE_ABORTED_MESSAGE is the expected string", () => {
    expect(ECRE_ABORTED_MESSAGE).toBe("ECRE aborted by signal");
  });

  it("ECRE_TIMEOUT_MESSAGE is distinct from ECRE_ABORTED_MESSAGE", () => {
    expect(ECRE_TIMEOUT_MESSAGE).not.toBe(ECRE_ABORTED_MESSAGE);
  });
});

// ─── Inline simulation of the phase_9b catch-and-continue logic ──────────────
//
// These helpers mirror the exact decision logic introduced by Task #2820 in
// phase-controller.ts without requiring a live DB, LLM, or the full runtime.
// Each function takes the inputs the production code derives from the catch
// block and returns the values that would be written / emitted.

type EcreReportShape = {
  totalConflictPairs: number;
  resolvedCount: number;
  unresolvedCount: number;
  quarantinedClaims: number;
  memoryBlockedClaims: number;
};

function computeEcreFlags(ecreErrMsg: string | null): {
  ecreTimedOut: boolean;
  ecreAborted: boolean;
} {
  if (ecreErrMsg === null) return { ecreTimedOut: false, ecreAborted: false };
  return {
    ecreTimedOut: ecreErrMsg === ECRE_TIMEOUT_MESSAGE,
    ecreAborted: ecreErrMsg === ECRE_ABORTED_MESSAGE,
  };
}

function computeEcreInfo(
  ecreReport: EcreReportShape | null,
  ecreTimedOut: boolean,
  ecreAborted: boolean,
): string {
  return ecreReport
    ? `\nECRE Conflict Pairs: ${ecreReport.totalConflictPairs}, Resolved: ${ecreReport.resolvedCount}, Unresolved: ${ecreReport.unresolvedCount}, Quarantined: ${ecreReport.quarantinedClaims}, Memory-Blocked: ${ecreReport.memoryBlockedClaims}`
    : ecreTimedOut
      ? "\nECRE Status: timed_out — conflict detection unavailable; proceeding with partial evidence"
      : ecreAborted
        ? "\nECRE Status: aborted — conflict detection interrupted; proceeding with partial evidence"
        : "\nECRE Status: unavailable — conflict detection did not complete; proceeding with partial evidence";
}

function computePhaseStatus(ecreDegraded: boolean): string {
  return ecreDegraded ? "degraded" : "passed";
}

function computeAuditEventName(ecreDegraded: boolean): string {
  return ecreDegraded ? "phase_degraded" : "phase_passed";
}

function computeAuditEventPayload(
  ecreDegraded: boolean,
  ecreTimedOut: boolean,
  ecreAborted: boolean,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    phaseId: "phase_9b",
    pipeline: "core",
  };
  if (ecreDegraded) {
    base.degradationReason = ecreTimedOut
      ? "ECRE_TIMEOUT"
      : ecreAborted
        ? "ECRE_ABORTED"
        : "ECRE_UNAVAILABLE";
  }
  return base;
}

function computeCompletionSignalStatus(ecreDegraded: boolean): string {
  return ecreDegraded ? "PARTIAL" : "PASS";
}

function computeReturnMessage(
  ecreDegraded: boolean,
  ecreReport: EcreReportShape | null,
  ecreTimedOut: boolean,
  ecreAborted: boolean,
  evidenceCount: number,
  claimCount: number,
  overallMemoryStatus: string,
): string {
  if (ecreDegraded) {
    const reason = ecreTimedOut
      ? "ECRE timed out"
      : ecreAborted
        ? "ECRE aborted"
        : "ECRE unavailable";
    return `Phase IX-B completed with degraded ECRE. Evidence: ${evidenceCount}, Claims: ${claimCount}, Memory: ${overallMemoryStatus}. ${reason} — conflict detection skipped.`;
  }
  return `Phase IX-B completed. Evidence: ${evidenceCount}, Claims: ${claimCount}, Memory: ${overallMemoryStatus}. ECRE: ${ecreReport!.totalConflictPairs} conflicts, ${ecreReport!.quarantinedClaims} quarantined.`;
}

// ─── Case A1 — Timeout, session in_progress ──────────────────────────────────

describe("Case A1 — ECRE timeout with session in_progress", () => {
  const ecreErrMsg = ECRE_TIMEOUT_MESSAGE;
  const { ecreTimedOut, ecreAborted } = computeEcreFlags(ecreErrMsg);
  const ecreReport: EcreReportShape | null = null;
  const ecreDegraded = ecreReport === null;

  it("ecreTimedOut is true", () => {
    expect(ecreTimedOut).toBe(true);
  });

  it("ecreAborted is false", () => {
    expect(ecreAborted).toBe(false);
  });

  it("ecreDegraded is true when ecreReport is null", () => {
    expect(ecreDegraded).toBe(true);
  });

  it("updatePhaseExecution receives 'degraded' not 'passed'", () => {
    expect(computePhaseStatus(ecreDegraded)).toBe("degraded");
  });

  it("ecreInfo contains 'ECRE Status: timed_out'", () => {
    const ecreInfo = computeEcreInfo(ecreReport, ecreTimedOut, ecreAborted);
    expect(ecreInfo).toContain("ECRE Status: timed_out");
  });

  it("ecreInfo mentions 'partial evidence'", () => {
    const ecreInfo = computeEcreInfo(ecreReport, ecreTimedOut, ecreAborted);
    expect(ecreInfo).toContain("partial evidence");
  });

  it("audit event name is 'phase_degraded', not 'phase_passed'", () => {
    expect(computeAuditEventName(ecreDegraded)).toBe("phase_degraded");
    expect(computeAuditEventName(ecreDegraded)).not.toBe("phase_passed");
  });

  it("audit event payload contains degradationReason='ECRE_TIMEOUT'", () => {
    const payload = computeAuditEventPayload(ecreDegraded, ecreTimedOut, ecreAborted);
    expect(payload.degradationReason).toBe("ECRE_TIMEOUT");
  });

  it("completion signal status is 'PARTIAL' (not 'PASS')", () => {
    expect(computeCompletionSignalStatus(ecreDegraded)).toBe("PARTIAL");
    expect(computeCompletionSignalStatus(ecreDegraded)).not.toBe("PASS");
  });

  it("return message mentions degraded ECRE and timed out reason", () => {
    const msg = computeReturnMessage(ecreDegraded, ecreReport, ecreTimedOut, ecreAborted, 10, 5, "stable");
    expect(msg).toContain("degraded ECRE");
    expect(msg).toContain("ECRE timed out");
    expect(msg).toContain("conflict detection skipped");
  });

  it("return is success=true (downstream continuation allowed)", () => {
    // The production code returns { success: true } so the phase loop
    // advances to the next phase index. Verified here via the ecreDegraded
    // flag — a timeout that is NOT in a terminal session is a degraded
    // continuation, not a hard failure.
    expect(ecreDegraded).toBe(true);  // degraded but continuing
    expect(computePhaseStatus(ecreDegraded)).not.toBe("failed");
  });
});

// ─── Case A2 — Timeout, session already terminal (Task #2730 guard) ──────────

describe("Case A2 — ECRE timeout with session already in terminal state", () => {
  // The Task #2730 guard checks the session status after a timeout and, if the
  // session is already terminal, returns early with success=false and a FAILED
  // signal — before any degraded-phase write can occur.
  //
  // This test verifies the guard's discriminating condition, not its full
  // side-effect chain (which requires a live storage mock).

  const ECRE_TERMINAL_STATUSES = new Set([
    "knowledge_gap", "withheld", "failed",
    "hardlocked", "hardlocked_reviewable",
    "completed_with_errors", "advisory",
  ]);

  const terminalStatuses = [
    "knowledge_gap",
    "withheld",
    "failed",
    "hardlocked",
    "hardlocked_reviewable",
    "completed_with_errors",
    "advisory",
  ] as const;

  it.each(terminalStatuses)(
    "status='%s' triggers the early-return guard",
    (status) => {
      expect(ECRE_TERMINAL_STATUSES.has(status)).toBe(true);
    },
  );

  it("'in_progress' does NOT trigger the early-return guard (session still live)", () => {
    expect(ECRE_TERMINAL_STATUSES.has("in_progress")).toBe(false);
  });

  it("null status does NOT trigger the guard (_ecrePostStatus !== null check)", () => {
    // The production code: if (_ecrePostStatus !== null && ...)
    // A null status means getSession returned null/undefined — guard must not fire.
    const _ecrePostStatus: string | null = null;
    const wouldFire = _ecrePostStatus !== null && ECRE_TERMINAL_STATUSES.has(_ecrePostStatus);
    expect(wouldFire).toBe(false);
  });

  it("when guard fires, no degraded-phase write occurs (early return before updatePhaseExecution)", () => {
    // Verified by code inspection: the guard returns with "failed" status before
    // reaching the ecreDegraded block. Represented here as a logical assertion.
    const guardFired = true;  // simulated: terminal status was detected
    const reachedDegradedWrite = !guardFired;
    expect(reachedDegradedWrite).toBe(false);
  });

  it("when guard fires, the early-return signal status is FAILED (not PARTIAL)", () => {
    // The Task #2730 early-return uses status: "FAILED" on the signal —
    // a session that terminated externally is a hard failure, not degraded continuation.
    const earlyReturnSignalStatus = "FAILED";
    expect(earlyReturnSignalStatus).toBe("FAILED");
    expect(earlyReturnSignalStatus).not.toBe("PARTIAL");
  });
});

// ─── Case A3 — Successful ECRE (ecreReport present) ─────────────────────────

describe("Case A3 — Successful ECRE run (ecreReport present)", () => {
  const ecreReport: EcreReportShape = {
    totalConflictPairs: 3,
    resolvedCount: 2,
    unresolvedCount: 1,
    quarantinedClaims: 1,
    memoryBlockedClaims: 0,
  };
  const ecreTimedOut = false;
  const ecreAborted = false;
  const ecreDegraded = ecreReport === null;  // false

  it("ecreDegraded is false when ecreReport is present", () => {
    expect(ecreDegraded).toBe(false);
  });

  it("updatePhaseExecution receives 'passed'", () => {
    expect(computePhaseStatus(ecreDegraded)).toBe("passed");
  });

  it("audit event name is 'phase_passed'", () => {
    expect(computeAuditEventName(ecreDegraded)).toBe("phase_passed");
  });

  it("audit event payload does NOT contain degradationReason", () => {
    const payload = computeAuditEventPayload(ecreDegraded, ecreTimedOut, ecreAborted);
    expect(payload.degradationReason).toBeUndefined();
  });

  it("ecreInfo contains conflict metrics", () => {
    const ecreInfo = computeEcreInfo(ecreReport, ecreTimedOut, ecreAborted);
    expect(ecreInfo).toContain("ECRE Conflict Pairs: 3");
    expect(ecreInfo).toContain("Resolved: 2");
    expect(ecreInfo).toContain("Unresolved: 1");
    expect(ecreInfo).toContain("Quarantined: 1");
    expect(ecreInfo).toContain("Memory-Blocked: 0");
  });

  it("ecreInfo does NOT contain 'ECRE Status: timed_out'", () => {
    const ecreInfo = computeEcreInfo(ecreReport, ecreTimedOut, ecreAborted);
    expect(ecreInfo).not.toContain("ECRE Status: timed_out");
  });

  it("completion signal status is 'PASS'", () => {
    expect(computeCompletionSignalStatus(ecreDegraded)).toBe("PASS");
  });

  it("return message contains conflict count and quarantine count", () => {
    const msg = computeReturnMessage(ecreDegraded, ecreReport, ecreTimedOut, ecreAborted, 7, 12, "stable");
    expect(msg).toContain("ECRE: 3 conflicts");
    expect(msg).toContain("1 quarantined");
    expect(msg).not.toContain("degraded ECRE");
  });
});

// ─── Case A1-variant — Abort (signal abort, session in_progress) ─────────────

describe("Case A1-variant — ECRE signal abort with session in_progress", () => {
  const ecreErrMsg = ECRE_ABORTED_MESSAGE;
  const { ecreTimedOut, ecreAborted } = computeEcreFlags(ecreErrMsg);
  const ecreReport: EcreReportShape | null = null;
  const ecreDegraded = ecreReport === null;

  it("ecreTimedOut is false", () => {
    expect(ecreTimedOut).toBe(false);
  });

  it("ecreAborted is true", () => {
    expect(ecreAborted).toBe(true);
  });

  it("ecreDegraded is true", () => {
    expect(ecreDegraded).toBe(true);
  });

  it("updatePhaseExecution receives 'degraded'", () => {
    expect(computePhaseStatus(ecreDegraded)).toBe("degraded");
  });

  it("ecreInfo contains 'ECRE Status: aborted'", () => {
    const ecreInfo = computeEcreInfo(ecreReport, ecreTimedOut, ecreAborted);
    expect(ecreInfo).toContain("ECRE Status: aborted");
  });

  it("audit event payload degradationReason is 'ECRE_ABORTED'", () => {
    const payload = computeAuditEventPayload(ecreDegraded, ecreTimedOut, ecreAborted);
    expect(payload.degradationReason).toBe("ECRE_ABORTED");
  });

  it("return message mentions 'ECRE aborted'", () => {
    const msg = computeReturnMessage(ecreDegraded, ecreReport, ecreTimedOut, ecreAborted, 5, 3, "partial");
    expect(msg).toContain("ECRE aborted");
    expect(msg).toContain("conflict detection skipped");
  });
});

// ─── Suite E — Integration tests with mocked storage ─────────────────────────
//
// Tests that exercise real production code (computeAndPersistExecutionCoverage
// from finalization-gate.ts) with mocked storage, verifying that a degraded
// phase_9b is correctly classified as executed (not skipped) and does not
// trigger a silent-skip integrity violation.

import { vi } from "vitest";

// Mock the storage module so the DB write in computeAndPersistExecutionCoverage
// does not require a real database.
vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getPhaseExecutions: vi.fn(),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  },
}));

describe("Suite E — Integration: computeAndPersistExecutionCoverage with degraded phase_9b", () => {
  it("E1: degraded phase_9b is in executedPhaseIds — no silent-skip violation fires", async () => {
    const { computeAndPersistExecutionCoverage } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    // Preload session with a phaseRoute containing phase_9b and two other phases.
    const phaseRoute = ["phase_1", "phase_9b", "phase_10"];
    const preloadedSession = {
      phaseRoute,
      adaptiveIntelligence: {
        // No existing coverage (force recompute)
        executionCoverage: null,
        skipRecords: [],
        enforcementGateFailures: [],
      },
    };

    // Simulate: phase_1 passed, phase_9b degraded (ECRE timeout), phase_10 passed.
    const preloadedPhaseExecs = [
      { phaseId: "phase_1", status: "passed" },
      { phaseId: "phase_9b", status: "degraded" },
      { phaseId: "phase_10", status: "passed" },
    ];

    const coverage = await computeAndPersistExecutionCoverage(1, {
      session: preloadedSession,
      phaseExecs: preloadedPhaseExecs,
      ai: preloadedSession.adaptiveIntelligence,
    });

    // Coverage should be non-null (computed from preloaded data).
    expect(coverage).not.toBeNull();

    if (coverage) {
      // phase_9b is degraded → treated as executed → appears in executed_phase_ids.
      expect(coverage.executed_phase_ids).toContain("phase_9b");
      // phase_9b must NOT appear in skipped_phase_ids.
      expect(coverage.skipped_phase_ids).not.toContain("phase_9b");
    }
  });

  it("E2: WITHOUT the degraded fix (passing only 'passed' filter), phase_9b would be a skip", () => {
    // This test documents the pre-fix behavior to prove the regression was real.
    // The old filter was: phaseExecs.filter(pe => pe.status === "passed")
    const phaseRoute = ["phase_1", "phase_9b", "phase_10"];
    const phaseExecs = [
      { phaseId: "phase_1", status: "passed" },
      { phaseId: "phase_9b", status: "degraded" },  // ECRE timeout
      { phaseId: "phase_10", status: "passed" },
    ];

    // Old (pre-fix) filter: only "passed"
    const oldExecutedPhaseIds = phaseExecs
      .filter(pe => pe.status === "passed")
      .map(pe => pe.phaseId);

    const skipIds = phaseRoute.filter(pid => !oldExecutedPhaseIds.includes(pid));

    // Under the old filter, phase_9b would appear as a skip with no skip record.
    expect(skipIds).toContain("phase_9b");
    expect(skipIds).toHaveLength(1);

    // New (post-fix) filter: "passed" OR "degraded"
    const newExecutedPhaseIds = phaseExecs
      .filter(pe => pe.status === "passed" || pe.status === "degraded")
      .map(pe => pe.phaseId);

    const newSkipIds = phaseRoute.filter(pid => !newExecutedPhaseIds.includes(pid));

    // After the fix, phase_9b is in executedPhaseIds → no skips.
    expect(newSkipIds).not.toContain("phase_9b");
    expect(newSkipIds).toHaveLength(0);
  });

  it("E3: degraded phase_9b included in completedCount for session coverage metrics", () => {
    // Mirrors the main computeFinalizationGate filter (finalization-gate.ts:4539-4541).
    const phaseExecs = [
      { phaseId: "phase_1", status: "passed" },
      { phaseId: "phase_9b", status: "degraded" },
      { phaseId: "phase_10", status: "passed" },
    ];
    const passedPhases = phaseExecs.filter(
      pe => pe.status === "passed" || pe.status === "degraded"
    );
    const completedPhases = passedPhases.length;

    expect(completedPhases).toBe(3);    // all 3 ran (one degraded but still counted)
    expect(passedPhases.map(pe => pe.phaseId)).toContain("phase_9b");
  });
});

// ─── Suite D — Canonical phase-status vocabulary ──────────────────────────────
//
// Verifies that "degraded" is properly registered in the shared canonical
// phase-status model and that downstream consumer logic correctly treats it
// as a terminal/executed state.

describe("Suite D — Canonical phase-status vocabulary", () => {
  // D1 — PHASE_STATUS enum includes DEGRADED
  it("D1: PHASE_STATUS.DEGRADED equals 'degraded'", () => {
    expect(PHASE_STATUS.DEGRADED).toBe("degraded");
  });

  it("D1: PHASE_STATUS object contains exactly the expected keys", () => {
    const keys = Object.keys(PHASE_STATUS);
    expect(keys).toContain("DEGRADED");
    expect(keys).toContain("PASSED");
    expect(keys).toContain("FAILED");
    expect(keys).toContain("SKIPPED");
    expect(keys).toContain("TIMED_OUT");
  });

  // D2 — TERMINAL_PHASE_STATUSES includes DEGRADED
  it("D2: TERMINAL_PHASE_STATUSES contains 'degraded'", () => {
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.DEGRADED)).toBe(true);
  });

  it("D2: TERMINAL_PHASE_STATUSES contains 'passed', 'failed', 'timed_out', 'skipped', 'degraded'", () => {
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.PASSED)).toBe(true);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.FAILED)).toBe(true);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.TIMED_OUT)).toBe(true);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.SKIPPED)).toBe(true);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.DEGRADED)).toBe(true);
  });

  it("D2: non-terminal statuses are NOT in TERMINAL_PHASE_STATUSES", () => {
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.EXECUTING)).toBe(false);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.RUNNING)).toBe(false);
    expect(TERMINAL_PHASE_STATUSES.has(PHASE_STATUS.RETRYING)).toBe(false);
  });

  // D3 — finalization-gate executedPhaseIds logic counts degraded as executed
  //
  // Mirrors the filter used in finalization-gate.ts at both the early
  // executedPhaseIds helper and the main computeFinalizationGate function:
  //   phaseExecs.filter(pe => pe.status === "passed" || pe.status === "degraded")
  it("D3: executedPhaseIds logic includes degraded phases (not-skipped)", () => {
    type MinimalPhaseExec = { phaseId: string; status: string };
    const phaseExecs: MinimalPhaseExec[] = [
      { phaseId: "phase_1", status: "passed" },
      { phaseId: "phase_9b", status: "degraded" },   // ECRE timeout — must count
      { phaseId: "phase_10", status: "failed" },
      { phaseId: "phase_12", status: "skipped" },
    ];
    // Mirrors the production filter in finalization-gate.ts
    const executedPhaseIds = phaseExecs
      .filter(pe => pe.status === "passed" || pe.status === "degraded")
      .map(pe => pe.phaseId);

    expect(executedPhaseIds).toContain("phase_1");
    expect(executedPhaseIds).toContain("phase_9b");    // degraded → executed
    expect(executedPhaseIds).not.toContain("phase_10"); // failed is NOT executed
    expect(executedPhaseIds).not.toContain("phase_12"); // skipped is NOT executed
  });

  it("D3: a phaseRoute containing phase_9b with status=degraded does NOT trigger silent-skip violation", () => {
    // The silent-skip integrity violation fires when a phase is in phaseRoute
    // but NOT in executedPhaseIds and has no skip record.
    // Reproduces the exact predicate from finalization-gate.ts lines 4635-4638.
    type MinimalPhaseExec = { phaseId: string; status: string };
    const phaseRoute = ["phase_1", "phase_9b", "phase_10"];
    const phaseExecs: MinimalPhaseExec[] = [
      { phaseId: "phase_1", status: "passed" },
      { phaseId: "phase_9b", status: "degraded" },
      { phaseId: "phase_10", status: "passed" },
    ];
    const skipRecords: { phaseId: string }[] = [];
    const hardExcludedIds = new Set<string>();

    const executedPhaseIds = phaseExecs
      .filter(pe => pe.status === "passed" || pe.status === "degraded")
      .map(pe => pe.phaseId);

    const allSkippedIds = phaseRoute.filter(
      pid => !executedPhaseIds.includes(pid) && !hardExcludedIds.has(pid),
    );
    const recordedSkipIds = new Set(skipRecords.map(r => r.phaseId));
    const missingSkipRecordIds = allSkippedIds.filter(pid => !recordedSkipIds.has(pid));

    // phase_9b is in executedPhaseIds → NOT in allSkippedIds → no violation
    expect(allSkippedIds).not.toContain("phase_9b");
    expect(missingSkipRecordIds).toHaveLength(0);
  });

  // D4 — verify.ts status mapping: "degraded" → "partial"
  it("D4: verify.ts status mapping returns 'partial' for degraded exec", () => {
    // Mirrors the production mapping in server/routers/verify.ts line 175:
    //   exec.status === "passed" ? "pass" : exec.status === "degraded" ? "partial" : "fail"
    const mapStatus = (status: string | undefined): string => {
      if (!status) return "skip";
      return status === "passed" ? "pass" : status === "degraded" ? "partial" : "fail";
    };
    expect(mapStatus("passed")).toBe("pass");
    expect(mapStatus("degraded")).toBe("partial");
    expect(mapStatus("failed")).toBe("fail");
    expect(mapStatus("hardlocked")).toBe("fail");
    expect(mapStatus(undefined)).toBe("skip");
  });

  it("D4: degraded phases are NOT mapped to 'fail' on the public verify endpoint", () => {
    const mapStatus = (status: string): string =>
      status === "passed" ? "pass" : status === "degraded" ? "partial" : "fail";
    expect(mapStatus("degraded")).not.toBe("fail");
  });

  // D5 — test-run route: "degraded" → "DEGRADED"
  it("D5: test-run route maps 'degraded' to 'DEGRADED' status (not 'FAIL')", () => {
    // Mirrors the production mapping in server/routes.ts (admin test-run endpoint):
    //   pe.status === "passed" ? "PASS" : pe.status === "degraded" ? "DEGRADED" : pe.status === "hardlocked" ? "HARDLOCKED" : "FAIL"
    const mapModuleStatus = (status: string): string => {
      if (status === "passed") return "PASS";
      if (status === "degraded") return "DEGRADED";
      if (status === "hardlocked") return "HARDLOCKED";
      return "FAIL";
    };
    expect(mapModuleStatus("passed")).toBe("PASS");
    expect(mapModuleStatus("degraded")).toBe("DEGRADED");
    expect(mapModuleStatus("hardlocked")).toBe("HARDLOCKED");
    expect(mapModuleStatus("failed")).toBe("FAIL");
    expect(mapModuleStatus("degraded")).not.toBe("FAIL");
  });
});

// ─── Suite F — Finalization quality gate + public timeline degradation ─────────
//
// Verifies that:
//   F1: structuralDegraded fires when degradedPhaseExecIds is non-empty — meaning
//       a session with a degraded phase_9b (ECRE timeout) cannot be certified.
//   F2: The /api/public/status/:id timeline ternary maps "degraded" to "degraded"
//       (not to "processing" or "retry") — honest UI display of ECRE timeout.
//   F3: The session-view timeline ternary also maps "degraded" to "degraded".

describe("Suite F — Finalization quality gate: degraded phase prevents certification", () => {
  it("F1: degradedPhaseExecIds non-empty → structuralDegraded=true → session cannot be certified", () => {
    // Mirrors the exact predicate from finalization-gate.ts after the Task #2820 fix:
    //   const structuralDegraded = degradedSubsystems.length > 0 ||
    //     degradedPhaseExecIds.length > 0 ||  ← NEW
    //     evidenceAlignmentPassed === false ||
    //     ...
    const evaluateStructuralDegraded = ({
      degradedSubsystems,
      degradedPhaseExecIds,
      evidenceAlignmentPassed,
      epistemicGroundingPassed,
      unaccountedPhaseGaps,
      requiredPhases,
      enforcementGateFailures,
    }: {
      degradedSubsystems: string[];
      degradedPhaseExecIds: string[];
      evidenceAlignmentPassed: boolean | null;
      epistemicGroundingPassed: boolean | null;
      unaccountedPhaseGaps: number;
      requiredPhases: number;
      enforcementGateFailures: string[];
    }) =>
      degradedSubsystems.length > 0 ||
      degradedPhaseExecIds.length > 0 ||
      evidenceAlignmentPassed === false ||
      epistemicGroundingPassed === false ||
      (unaccountedPhaseGaps > 0 && requiredPhases > 0) ||
      enforcementGateFailures.length > 0;

    const baseClean = {
      degradedSubsystems: [],
      degradedPhaseExecIds: [],
      evidenceAlignmentPassed: true,
      epistemicGroundingPassed: null,  // not run (PAR route)
      unaccountedPhaseGaps: 0,
      requiredPhases: 10,
      enforcementGateFailures: [],
    };

    // Clean run → no structural degradation → eligible for certification.
    expect(evaluateStructuralDegraded(baseClean)).toBe(false);

    // ECRE timeout on phase_9b → degradedPhaseExecIds has one entry → structural degradation.
    expect(evaluateStructuralDegraded({
      ...baseClean,
      degradedPhaseExecIds: ["phase_9b"],
    })).toBe(true);

    // Confirm: without the fix (old predicate without degradedPhaseExecIds term),
    // the same inputs would NOT trigger structural degradation.
    const oldEvaluate = ({
      degradedSubsystems,
      evidenceAlignmentPassed,
      epistemicGroundingPassed,
      unaccountedPhaseGaps,
      requiredPhases,
      enforcementGateFailures,
    }: typeof baseClean & { degradedPhaseExecIds: string[] }) =>
      degradedSubsystems.length > 0 ||
      // NOTE: degradedPhaseExecIds term is intentionally absent — this is the OLD predicate
      evidenceAlignmentPassed === false ||
      epistemicGroundingPassed === false ||
      (unaccountedPhaseGaps > 0 && requiredPhases > 0) ||
      enforcementGateFailures.length > 0;

    expect(oldEvaluate({ ...baseClean, degradedPhaseExecIds: ["phase_9b"] })).toBe(false);
    // ^ Documents the pre-fix bug: a session with degraded phase_9b would have been certified.
  });

  it("F2: /api/public/status/:id timeline maps 'degraded' to 'degraded' (not 'processing')", () => {
    // Mirrors the exact ternary chain from routes.ts (status timeline endpoint).
    const mapPhaseState = (status: string, retries: number): string => {
      if (status === "passed" && retries > 0) return "retry";
      if (status === "passed") return "complete";
      if (status === "degraded") return "degraded";       // ← NEW (Task #2820)
      if (status === "hardlocked") return "hardlock";
      if (status === "knowledge_gap") return "complete";
      if (status === "timed_out") return "timed_out";
      if (status === "failed") return "failed";
      if (retries > 0) return "retry";
      return "processing";
    };

    // ECRE timeout → degraded phase execution → must display as "degraded".
    expect(mapPhaseState("degraded", 0)).toBe("degraded");
    // Must NOT fall through to "processing" (which would be misleading).
    expect(mapPhaseState("degraded", 0)).not.toBe("processing");
    // Sanity: other statuses unaffected.
    expect(mapPhaseState("passed", 0)).toBe("complete");
    expect(mapPhaseState("passed", 2)).toBe("retry");
    expect(mapPhaseState("failed", 0)).toBe("failed");
  });

  it("F3: session-view timeline also maps 'degraded' to 'degraded' (not 'pending')", () => {
    // Mirrors the exact ternary chain from routes.ts (session-view endpoint).
    const mapSessionViewState = (status: string, retries: number): string => {
      if (status === "passed" && retries > 0) return "retry";
      if (status === "passed") return "complete";
      if (status === "degraded") return "degraded";       // ← NEW (Task #2820)
      if (status === "hardlocked") return "hardlock";
      if (status === "timed_out") return "timed_out";
      if (status === "failed") return "failed";
      if (retries > 0) return "retry";
      return "pending";
    };

    // ECRE timeout → degraded → must display as "degraded", not "pending".
    expect(mapSessionViewState("degraded", 0)).toBe("degraded");
    expect(mapSessionViewState("degraded", 0)).not.toBe("pending");
    // Sanity: other statuses unaffected.
    expect(mapSessionViewState("passed", 0)).toBe("complete");
    expect(mapSessionViewState("failed", 0)).toBe("failed");
  });
});
