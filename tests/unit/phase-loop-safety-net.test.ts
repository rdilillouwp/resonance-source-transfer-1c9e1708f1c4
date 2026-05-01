import { describe, expect, it } from "vitest";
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

  it("INFRA branch: a DatabaseError throws action='failed_status' and persists infraFailure metadata on adaptiveIntelligence", async () => {
    const { storage, audits, aiWrites } = makeMockStorage({ initialAi: { existing: "value" } });
    const { fn: writeCanonical, calls: canonicalCalls } = makeFakeWriteCanonical();

    // Build an Error whose name is an INFRA marker (DatabaseError).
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
        infraFailureClass: expect.stringContaining("DatabaseError"),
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

  it("INFRA branch: ECONNREFUSED message classifies as infra even on a generic Error", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();
    const { fn: writeCanonical } = makeFakeWriteCanonical();

    const err = new Error("connect ECONNREFUSED 127.0.0.1:5432");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_econnrefused",
      storage,
      writeCanonicalTerminalStatusFn: writeCanonical,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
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
