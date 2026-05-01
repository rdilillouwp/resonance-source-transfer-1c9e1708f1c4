import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  handlePhaseLoopFailure,
  type SafetyNetStorage,
} from "../../server/lib/runtime/phase-loop-safety-net";
import type { writeCanonicalTerminalStatus } from "../../server/lib/runtime/four-layer-contract";

interface AuditCall {
  sessionId: number;
  action: string;
  details?: Record<string, unknown> | null;
}

interface AiUpdateCall {
  sessionId: number;
  ai: Record<string, unknown>;
}

interface CanonicalCall {
  sessionId: number;
  reason: string;
  inputs: {
    hasDeliverable: boolean;
    hardWithheld: boolean;
    certificationBlocked: boolean;
    infrastructureFailed: boolean;
  };
  phaseIndex?: number;
}

function makeMockStorage(opts?: {
  initialAi?: Record<string, unknown>;
  failAiWrite?: boolean;
  failAuditWrite?: boolean;
}): {
  storage: SafetyNetStorage;
  audits: AuditCall[];
  aiWrites: AiUpdateCall[];
} {
  const audits: AuditCall[] = [];
  const aiWrites: AiUpdateCall[] = [];
  let currentAi: Record<string, unknown> = opts?.initialAi ?? {};

  const storage: SafetyNetStorage = {
    async getSession(sessionId: number) {
      return { adaptiveIntelligence: currentAi };
    },
    async updateSessionAdaptiveIntelligence(sessionId: number, ai: Record<string, unknown>) {
      if (opts?.failAiWrite) throw new Error("AI WRITE FAILED");
      currentAi = ai;
      aiWrites.push({ sessionId, ai });
      return ai;
    },
    async createAuditLog(entry) {
      if (opts?.failAuditWrite) throw new Error("AUDIT WRITE FAILED");
      audits.push(entry);
      return entry;
    },
    async updateSessionStatus() {
      // Used by writeCanonicalTerminalStatus when not mocked.
      return null;
    },
  };
  return { storage, audits, aiWrites };
}

function makeFakeWriteCanonical(opts?: {
  shouldThrow?: boolean | (() => Error);
}): {
  fn: typeof writeCanonicalTerminalStatus;
  calls: CanonicalCall[];
} {
  const calls: CanonicalCall[] = [];
  const fn = (async (params: {
    sessionId: number;
    reason: string;
    inputs: {
      hasDeliverable: boolean;
      hardWithheld: boolean;
      certificationBlocked: boolean;
      infrastructureFailed: boolean;
    };
    phaseIndex?: number;
  }) => {
    calls.push({
      sessionId: params.sessionId,
      reason: params.reason,
      inputs: params.inputs,
      phaseIndex: params.phaseIndex,
    });
    if (opts?.shouldThrow) {
      const t = opts.shouldThrow;
      throw typeof t === "function" ? t() : new Error("CANONICAL WRITE FAILED");
    }
    return "withheld" as never;
  }) as unknown as typeof writeCanonicalTerminalStatus;
  return { fn, calls };
}

describe("phase-loop-safety-net (Task #1226 — behavior tests)", () => {
  const SESSION_ID = 9001;
  const PHASE_ID = "decision_ethics";
  const PHASE_INDEX = 7;

  it("ROUTE branch: a known phase exception writes a canonical hard_withhold envelope and returns action='route_withhold'", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();
    const { fn: writeCanonical, calls: canonicalCalls } = makeFakeWriteCanonical();

    // A vanilla Error with no infra markers — must classify as "route".
    const err = new Error("synthesis returned undefined for candidate index 0");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_route_case",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.classification.class).toBe("route");

    // Canonical envelope was written with hard_withhold.
    expect(canonicalCalls).toHaveLength(1);
    expect(canonicalCalls[0]).toMatchObject({
      sessionId: SESSION_ID,
      reason: "hard_withhold",
      phaseIndex: PHASE_INDEX,
      inputs: {
        hasDeliverable: false,
        hardWithheld: true,
        certificationBlocked: false,
        infrastructureFailed: false,
      },
    });

    // Route audit emitted, infra metadata NOT persisted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_route_withhold");
    expect(audits[0].sessionId).toBe(SESSION_ID);
    expect(aiWrites).toHaveLength(0);
  });

  it("INFRA branch: a DatabaseError (no route marker) yields action='failed_status' and persists infraFailure metadata on adaptiveIntelligence", async () => {
    const { storage, audits, aiWrites } = makeMockStorage({ initialAi: { existing: "value" } });
    const { fn: writeCanonical, calls: canonicalCalls } = makeFakeWriteCanonical();

    // After the policy flip, DatabaseError is NOT on the route allow-list,
    // so it falls through to the default infra branch.
    const err = new Error("connection terminated unexpectedly");
    err.name = "DatabaseError";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_infra_case",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.errorClassName).toBe("DatabaseError");

    // Canonical envelope NOT written for infra failures.
    expect(canonicalCalls).toHaveLength(0);

    // Infra metadata persisted under adaptiveIntelligence.infraFailure.
    expect(aiWrites).toHaveLength(1);
    const persistedAi = aiWrites[0].ai;
    expect(persistedAi).toMatchObject({
      existing: "value", // existing AI keys preserved
      infraFailure: {
        infraFailureClass: "default_no_route_marker_matched",
        errorClassName: "DatabaseError",
        errorMessage: expect.stringContaining("connection terminated"),
        lastPhaseId: PHASE_ID,
        lastPhaseIndex: PHASE_INDEX,
        source: "test_infra_case",
        originalClassification: "infra",
        capturedAt: expect.any(String),
        stackPreview: expect.any(String),
      },
    });

    // Infra audit emitted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_infra_failure");
  });

  it("INFRA branch: a vanilla Error with no markers defaults to infra (policy: route is allow-list)", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();
    const { fn: writeCanonical } = makeFakeWriteCanonical();

    const err = new Error("something unexpected went wrong in phase loop");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_default_infra",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.matchedMarker).toBe("default_no_route_marker_matched");
    expect(aiWrites).toHaveLength(1);
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_infra_failure");
  });

  it("CANONICAL-WRITE FAILURE: a route exception whose canonical-withhold write fails is reclassified to infra USING canonErr's attribution (not the original route error)", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();
    // Make the canonical write itself blow up with a clearly different
    // error class so we can verify the persisted attribution points at
    // canonErr, not at the original route exception.
    const canonicalFailure = new Error("DB write failed during terminal status persistence");
    canonicalFailure.name = "DrizzleQueryError";
    const { fn: writeCanonical, calls: canonicalCalls } = makeFakeWriteCanonical({
      shouldThrow: () => canonicalFailure,
    });

    const originalErr = new Error("synthesis candidate selection returned []");
    originalErr.name = "SynthesisCandidateMissingError"; // deliberately NOT on infra list

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err: originalErr,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_canon_failure",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    // Canonical write was attempted (route classification fired) but
    // failed, so the helper falls through to the failed-status path.
    expect(canonicalCalls).toHaveLength(1);
    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");

    // The persisted attribution must point at the canonical-write
    // failure, NOT the original SynthesisCandidateMissingError.
    expect(outcome.classification.errorClassName).toBe("DrizzleQueryError");
    expect(outcome.classification.matchedMarker).toMatch(/^canonical_write_failure:/);
    expect(outcome.classification.errorMessage).toMatch(/^canonical_withhold_write_failed:/);

    expect(aiWrites).toHaveLength(1);
    const persisted = aiWrites[0].ai.infraFailure as Record<string, unknown>;
    expect(persisted.errorClassName).toBe("DrizzleQueryError");
    expect(String(persisted.infraFailureClass)).toMatch(/^canonical_write_failure:/);
    expect(String(persisted.errorMessage)).toMatch(/^canonical_withhold_write_failed:/);
  });

  it("does not throw when the audit-log write itself fails (audit failure must not poison the safety net)", async () => {
    const { storage, aiWrites } = makeMockStorage({ failAuditWrite: true });
    const { fn: writeCanonical } = makeFakeWriteCanonical();

    const err = new Error("DatabaseError happened");
    err.name = "DatabaseError";

    // Must not throw despite failAuditWrite=true.
    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_audit_failure",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    // Infra metadata still persisted even though audit write failed.
    expect(aiWrites).toHaveLength(1);
  });

  it("does not throw when the AI metadata write fails (infra persistence failure must not poison the safety net)", async () => {
    const { storage, audits } = makeMockStorage({ failAiWrite: true });
    const { fn: writeCanonical } = makeFakeWriteCanonical();

    const err = new Error("DatabaseError happened");
    err.name = "DatabaseError";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_ai_write_failure",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    // Audit still emitted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_infra_failure");
  });

  it("preserves existing adaptiveIntelligence keys when persisting infraFailure (does not clobber)", async () => {
    const { storage, aiWrites } = makeMockStorage({
      initialAi: {
        truthIntegrityMetadata: { withholdReasonCode: "X" },
        topTwoCandidates: ["a", "b"],
        someOtherKey: 42,
      },
    });
    const { fn: writeCanonical } = makeFakeWriteCanonical();

    const err = new Error("ENOMEM: out of memory");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_preserve_ai",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(aiWrites).toHaveLength(1);
    const ai = aiWrites[0].ai;
    expect(ai.truthIntegrityMetadata).toEqual({ withholdReasonCode: "X" });
    expect(ai.topTwoCandidates).toEqual(["a", "b"]);
    expect(ai.someOtherKey).toBe(42);
    expect(ai.infraFailure).toBeDefined();
  });

  it("respects an explicit infraFailureClass tag carried on the error (caller pre-classified)", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();
    const { fn: writeCanonical, calls: canonicalCalls } = makeFakeWriteCanonical();

    const err = new Error("upstream timeout");
    (err as Error & { infraFailureClass?: string }).infraFailureClass = "OPENAI_OUTAGE";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_explicit_tag",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.matchedMarker).toBe("explicit_infraFailureClass=OPENAI_OUTAGE");
    expect(canonicalCalls).toHaveLength(0);
    expect(aiWrites).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });
});

// ─── Session-boundary integration tests ────────────────────────────────
// These tests wire the safety net through the REAL writeCanonicalTerminalStatus
// chokepoint and assert the DB-level session-status outcomes. They cover
// the full end-to-end terminal write that the route/infra branches drive.

import { __setTerminalOutcomeV2FlagForTests } from "../../server/lib/runtime/terminal-outcome/feature-flag";

describe("phase-loop-safety-net — session-boundary integration (Task #1226)", () => {
  // Force legacy chokepoint ON so writeCanonicalTerminalStatus directly
  // calls storage.updateSessionStatus and we can assert the terminal write.
  beforeEach(() => {
    __setTerminalOutcomeV2FlagForTests(false);
  });
  afterEach(() => {
    __setTerminalOutcomeV2FlagForTests(null);
  });

  function makeIntegrationStorage() {
    const audits: AuditCall[] = [];
    const aiWrites: AiUpdateCall[] = [];
    const statusWrites: { sessionId: number; status: string; phaseIndex: number }[] = [];
    let currentAi: Record<string, unknown> = {};
    const storage: SafetyNetStorage = {
      async getSession() {
        return { adaptiveIntelligence: currentAi };
      },
      async updateSessionAdaptiveIntelligence(sessionId, ai) {
        currentAi = ai;
        aiWrites.push({ sessionId, ai });
        return ai;
      },
      async createAuditLog(entry) {
        audits.push(entry);
        return entry;
      },
      async updateSessionStatus(sessionId, status, phaseIndex) {
        statusWrites.push({ sessionId, status, phaseIndex });
        return null;
      },
    };
    return { storage, audits, aiWrites, statusWrites };
  }

  it("ROUTE throw → REAL writeCanonicalTerminalStatus writes session status='hardlocked' (canonical hard_withhold)", async () => {
    const { storage, audits, aiWrites, statusWrites } = makeIntegrationStorage();

    // Real route exception — message matches the route allow-list pattern.
    const err = new Error("synthesis returned undefined for candidate idx 0");

    const outcome = await handlePhaseLoopFailure({
      sessionId: 8001,
      err,
      lastPhaseIndex: 5,
      lastPhaseId: "decision_ethics",
      source: "integration_route_test",
      storage,
      // No writeCanonicalTerminalStatusFn override — uses the real one.
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.classification.class).toBe("route");

    // The real chokepoint must have written 'hardlocked' to the DB.
    expect(statusWrites).toEqual([{ sessionId: 8001, status: "hardlocked", phaseIndex: 5 }]);

    // Route audit emitted, infra metadata NOT persisted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_route_withhold");
    expect(aiWrites).toHaveLength(0);
  });

  it("INFRA throw → REAL terminal write path is NOT invoked; helper persists infraFailure metadata for the caller's failSession to consume", async () => {
    const { storage, audits, aiWrites, statusWrites } = makeIntegrationStorage();

    // Vanilla Error with no route marker → default infra branch.
    const err = new Error("something went catastrophically wrong");

    const outcome = await handlePhaseLoopFailure({
      sessionId: 8002,
      err,
      lastPhaseIndex: 7,
      lastPhaseId: "decision_ethics",
      source: "integration_infra_test",
      storage,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");

    // Helper does NOT write the session status itself on the infra branch —
    // that is the caller's failSession() responsibility (so the existing
    // failed-status side-effects retain their semantics). Verify by
    // asserting NO session-status write happened from inside the helper.
    expect(statusWrites).toEqual([]);

    // Helper DID persist the admin-only infra attribution.
    expect(aiWrites).toHaveLength(1);
    const ai = aiWrites[0].ai;
    expect(ai.infraFailure).toBeDefined();
    const infraFailure = ai.infraFailure as Record<string, unknown>;
    expect(infraFailure.errorClassName).toBe("Error");
    expect(infraFailure.lastPhaseId).toBe("decision_ethics");
    expect(infraFailure.lastPhaseIndex).toBe(7);
    expect(infraFailure.source).toBe("integration_infra_test");
    expect(infraFailure.originalClassification).toBe("infra");

    // Audit emitted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_infra_failure");
  });

  it("ROUTE throw whose REAL canonical-write fails → falls through to infra and persists canonErr attribution (no status write succeeded)", async () => {
    // Storage whose updateSessionStatus throws — so writeCanonicalTerminalStatus
    // bubbles the failure up to the safety net, which must reclassify to infra.
    const audits: AuditCall[] = [];
    const aiWrites: AiUpdateCall[] = [];
    let currentAi: Record<string, unknown> = {};
    const storage: SafetyNetStorage = {
      async getSession() {
        return { adaptiveIntelligence: currentAi };
      },
      async updateSessionAdaptiveIntelligence(sessionId, ai) {
        currentAi = ai;
        aiWrites.push({ sessionId, ai });
        return ai;
      },
      async createAuditLog(entry) {
        audits.push(entry);
        return entry;
      },
      async updateSessionStatus() {
        const e = new Error("DB write failed during terminal status persistence");
        e.name = "DrizzleQueryError";
        throw e;
      },
    };

    const originalErr = new Error("synthesis returned undefined for candidate idx 0");

    const outcome = await handlePhaseLoopFailure({
      sessionId: 8003,
      err: originalErr,
      lastPhaseIndex: 5,
      lastPhaseId: "decision_ethics",
      source: "integration_canon_failure_test",
      storage,
    });

    // Reclassified.
    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.errorClassName).toBe("DrizzleQueryError");
    expect(outcome.classification.matchedMarker).toMatch(/^canonical_write_failure:/);

    // The infraFailure metadata MUST attribute the failure to the
    // canonical-write blocker, NOT the original synthesis exception.
    expect(aiWrites).toHaveLength(1);
    const infraFailure = aiWrites[0].ai.infraFailure as Record<string, unknown>;
    expect(infraFailure.errorClassName).toBe("DrizzleQueryError");
    expect(String(infraFailure.infraFailureClass)).toMatch(/^canonical_write_failure:/);
    expect(String(infraFailure.errorMessage)).toMatch(/^canonical_withhold_write_failed:/);

    // Audit emitted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_infra_failure");
  });
});
