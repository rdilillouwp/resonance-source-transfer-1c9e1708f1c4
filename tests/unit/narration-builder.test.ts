import { describe, it, expect } from "vitest";
import {
  buildNarrationEntries,
  pushRuntimeNarration,
  NARRATION_AUDIT_ACTIONS,
} from "../../server/lib/runtime/narration-builder";
import type { NarrationEntry } from "../../shared/canonical-types";
import type { Session, AuditLog } from "../../shared/schema";

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 1,
    createdAt: new Date("2025-01-01T00:00:00Z"),
    updatedAt: new Date("2025-01-01T00:05:00Z"),
    status: "completed",
    input: "Test input",
    standardOutput: "baseline output",
    synthesizedOutput: "synth output",
    adaptiveIntelligence: {},
    currentPhaseIndex: 0,
    completedPhases: [],
    provider: "openai",
    analysisType: null,
    executionMode: "standard",
    userId: null,
    inviteCodeId: null,
    publicSessionId: null,
    verificationId: null,
    routeProfile: null,
    executedPhaseCount: null,
    routePhaseCount: null,
    imageData: null,
    inputContentType: null,
    outputStatus: null,
    publicDecisionOutput: null,
    outputBundle: null,
    publicSynthesizedOutput: null,
    ...overrides,
  } as Session;
}

function makeAuditLog(overrides: Partial<AuditLog> = {}): AuditLog {
  return {
    id: 100,
    sessionId: 1,
    action: "phase_passed",
    details: {},
    output: null,
    createdAt: new Date("2025-01-01T00:01:00Z"),
    ...overrides,
  } as AuditLog;
}

describe("narration-builder", () => {
  describe("buildNarrationEntries — pre_scan from audit logs", () => {
    it("builds a pre_scan entry when pre_scan_completed log exists", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "pre_scan_completed",
          details: { questions: ["q1", "q2"], questionCount: 2 },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const preScan = entries.find((e) => e.kind === "pre_scan");
      expect(preScan).toBeDefined();
      expect(preScan!.summary).toContain("2 clarification");
    });

    it("produces skipped summary when pre_scan has skipped=true", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "pre_scan_completed",
          details: { skipped: true },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const preScan = entries.find((e) => e.kind === "pre_scan");
      expect(preScan).toBeDefined();
      expect(preScan!.summary).toContain("no contradictions");
    });
  });

  describe("buildNarrationEntries — self_correction from audit logs", () => {
    it("builds a self_correction entry for auto-corrected sessions", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "self_correction",
          details: { auto_corrected: true, recovery_reason: "missing sections" },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const sc = entries.find((e) => e.kind === "self_correction");
      expect(sc).toBeDefined();
      expect(sc!.summary.length).toBeGreaterThan(0);
    });

    it("does not emit self_correction when auto_corrected is false", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "self_correction",
          details: { auto_corrected: false },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      expect(entries.find((e) => e.kind === "self_correction")).toBeUndefined();
    });
  });

  describe("buildNarrationEntries — inevitability from AI", () => {
    it("emits inevitability entry when gate ran and decision was inevitable", () => {
      const session = makeSession({
        adaptiveIntelligence: {
          inevitabilityGateRan: true,
          decisionInevitable: true,
          inevitabilityReason: "single option available",
        },
      });
      const entries = buildNarrationEntries(session, []);
      const inv = entries.find((e) => e.kind === "inevitability");
      expect(inv).toBeDefined();
      expect(inv!.summary).toContain("already locked");
    });

    it("emits full-analysis confirmation when gate ran but decision was not inevitable", () => {
      const session = makeSession({
        adaptiveIntelligence: {
          inevitabilityGateRan: true,
          decisionInevitable: false,
        },
      });
      const entries = buildNarrationEntries(session, []);
      const inv = entries.find((e) => e.kind === "inevitability");
      expect(inv).toBeDefined();
      expect(inv!.summary).toContain("full analysis");
    });
  });

  describe("buildNarrationEntries — constraint_extraction from decisionState", () => {
    it("emits constraint_extraction when decisionState has constraintSelection", () => {
      const session = makeSession({
        adaptiveIntelligence: {
          decisionState: {
            constraintSelection: {
              candidates: ["a", "b", "c"],
              eliminations: ["round1"],
              dominant: "a",
              selectionReason: "causal dominance",
              tieBreakUsed: false,
              crossValidationPassed: true,
            },
          },
        },
      });
      const entries = buildNarrationEntries(session, []);
      const ce = entries.find((e) => e.kind === "constraint_extraction");
      expect(ce).toBeDefined();
      expect(ce!.summary).toContain("3 candidate");
      expect(ce!.summary).toContain("1 elimination");
    });
  });

  describe("buildNarrationEntries — evidence_grounding from audit logs", () => {
    it("emits evidence_grounding entry with claim count", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "evidence_grounding",
          details: { claimCount: 5 },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const eg = entries.find((e) => e.kind === "evidence_grounding");
      expect(eg).toBeDefined();
      expect(eg!.summary).toContain("5 claim");
    });
  });

  describe("buildNarrationEntries — fallback entries", () => {
    it("emits fallback entry for emergency_fallback_generated", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({ action: "emergency_fallback_generated", details: {} }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const fb = entries.find((e) => e.kind === "fallback");
      expect(fb).toBeDefined();
      expect(fb!.summary).toContain("emergency fallback");
    });

    it("emits fallback entry for synthesis retries", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({ id: 1, action: "synthesis_retry_initiated" }),
        makeAuditLog({ id: 2, action: "synthesis_retry_initiated" }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const fb = entries.find((e) => e.kind === "fallback");
      expect(fb).toBeDefined();
      expect(fb!.summary).toContain("retried 2 time");
    });
  });

  describe("buildNarrationEntries — confidence_backing from decisionState", () => {
    it("emits confidence_backing when stability data is present", () => {
      const session = makeSession({
        adaptiveIntelligence: {
          decisionState: {
            stability: {
              confidenceScore: 0.85,
              stabilityVerdict: "stable",
              reversalThreshold: "30% shift",
              volatilityLevel: "low",
              contradictionCount: 0,
            },
          },
        },
      });
      const entries = buildNarrationEntries(session, []);
      const cb = entries.find((e) => e.kind === "confidence_backing");
      expect(cb).toBeDefined();
      expect(cb!.summary).toContain("0.85");
      expect(cb!.summary).toContain("stable");
    });
  });

  describe("buildNarrationEntries — admin vs non-admin detail", () => {
    it("includes detail for admin, null for non-admin", () => {
      const session = makeSession();
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "pre_scan_completed",
          details: { questions: ["q1"], questionCount: 1 },
        }),
      ];
      const adminEntries = buildNarrationEntries(session, logs, { admin: true });
      const publicEntries = buildNarrationEntries(session, logs, { admin: false });
      const adminPS = adminEntries.find((e) => e.kind === "pre_scan");
      const publicPS = publicEntries.find((e) => e.kind === "pre_scan");
      expect(adminPS!.detail).not.toBeNull();
      expect(publicPS!.detail).toBeNull();
    });
  });

  describe("buildNarrationEntries — runtime narration takes precedence", () => {
    it("uses runtime narration and skips log reconstruction for covered kinds", () => {
      const runtimeEntry: NarrationEntry = {
        id: "runtime_pre_scan_1",
        kind: "pre_scan",
        phase: null,
        summary: "Runtime pre-scan result",
        detail: "internal detail",
        timestamp: new Date().toISOString(),
      };
      const session = makeSession({
        adaptiveIntelligence: {
          decisionState: {
            runtimeNarration: [runtimeEntry],
          },
        },
      });
      const logs: AuditLog[] = [
        makeAuditLog({
          action: "pre_scan_completed",
          details: { questions: ["q1"] },
        }),
      ];
      const entries = buildNarrationEntries(session, logs);
      const preScans = entries.filter((e) => e.kind === "pre_scan");
      expect(preScans).toHaveLength(1);
      expect(preScans[0].summary).toBe("Runtime pre-scan result");
    });
  });

  describe("pushRuntimeNarration", () => {
    it("appends entries to the runtime narration buffer", () => {
      const ds: any = {};
      pushRuntimeNarration(ds, {
        id: "test_1",
        kind: "pre_scan",
        phase: null,
        summary: "test",
        detail: null,
        timestamp: new Date().toISOString(),
      });
      expect(ds.runtimeNarration).toHaveLength(1);
      pushRuntimeNarration(ds, {
        id: "test_2",
        kind: "fallback",
        phase: null,
        summary: "test2",
        detail: null,
        timestamp: new Date().toISOString(),
      });
      expect(ds.runtimeNarration).toHaveLength(2);
    });

    it("does nothing when decisionState is null", () => {
      expect(() =>
        pushRuntimeNarration(null, {
          id: "x",
          kind: "pre_scan",
          phase: null,
          summary: "x",
          detail: null,
          timestamp: "",
        }),
      ).not.toThrow();
    });
  });

  describe("NARRATION_AUDIT_ACTIONS constant", () => {
    it("contains the expected canonical actions", () => {
      expect(NARRATION_AUDIT_ACTIONS).toContain("pre_scan_completed");
      expect(NARRATION_AUDIT_ACTIONS).toContain("self_correction");
      expect(NARRATION_AUDIT_ACTIONS).toContain("evidence_grounding");
      expect(NARRATION_AUDIT_ACTIONS).toContain("emergency_fallback_generated");
      expect(NARRATION_AUDIT_ACTIONS).toContain("synthesis_retry_initiated");
    });
  });
});
