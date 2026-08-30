import { describe, expect, it } from "vitest";
import {
  handlePhaseLoopFailure,
  type SafetyNetStorage,
} from "../../server/lib/runtime/phase-loop-safety-net";
import { createHash } from "node:crypto";

const EMPTY_BODY_SHA256 = createHash("sha256").update("", "utf8").digest("hex");

interface AuditCall {
  sessionId: number;
  action: string;
  details?: Record<string, unknown> | null;
}

interface AiUpdateCall {
  sessionId: number;
  ai: Record<string, unknown>;
}

function makeMockStorage(opts?: {
  initialAi?: Record<string, unknown>;
  failAiWrite?: boolean;
  failAuditWrite?: boolean;
  terminalWriteError?: Error;
  terminalWriteErrors?: Array<Error | null>;
  failGetSessionAfterCalls?: number;
}): {
  storage: SafetyNetStorage;
  audits: AuditCall[];
  aiWrites: AiUpdateCall[];
  terminalAttempts: Array<Record<string, unknown>>;
} {
  const audits: AuditCall[] = [];
  const aiWrites: AiUpdateCall[] = [];
  let currentAi: Record<string, unknown> = opts?.initialAi ?? {};
  let currentStatus = "in_progress";
  let currentPublicationState: string | null = null;
  let currentDecisionId: string | null = null;
  let currentBodySha256: string | null = null;
  let getSessionCalls = 0;
  const terminalAttempts: Array<Record<string, unknown>> = [];

  const storage: SafetyNetStorage = {
    async getSession(sessionId: number) {
      getSessionCalls++;
      if (
        opts?.failGetSessionAfterCalls !== undefined &&
        getSessionCalls > opts.failGetSessionAfterCalls
      ) {
        throw new Error("DIAGNOSTIC SESSION READ FAILED");
      }
      return {
        status: currentStatus,
        publicationState: currentPublicationState,
        terminalDecisionId: currentDecisionId,
        terminalDecisionBodySha256: currentBodySha256,
        adaptiveIntelligence: currentAi,
      };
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
    async updateSessionStatus() { return null; },
    async persistNonDeliveryTerminalDecision(args) {
      terminalAttempts.push(args as unknown as Record<string, unknown>);
      const attemptError = opts?.terminalWriteErrors?.[terminalAttempts.length - 1];
      if (attemptError) throw attemptError;
      if (opts?.terminalWriteError) throw opts.terminalWriteError;
      currentStatus = args.terminalClass === "hardlocked"
        ? "hardlocked"
        : args.terminalClass === "hardlocked_reviewable"
          ? "hardlocked_reviewable"
          : args.terminalClass === "knowledge_gap"
            ? "knowledge_gap"
            : "failed";
      currentPublicationState = args.publicationState;
      currentDecisionId = `safety-net-${args.sessionId}-${args.terminalClass ?? "failed"}`;
      currentBodySha256 = EMPTY_BODY_SHA256;
      return {
        disposition: "committed",
        committed: true,
        sessionId: args.sessionId,
        canonicalPublicationDecisionId: currentDecisionId,
        selectedBodySha256: currentBodySha256,
        terminalCommittedAt: "2026-08-18T00:00:00.000Z",
        routeExecutionGeneration: 1,
      };
    },
  };
  return { storage, audits, aiWrites, terminalAttempts };
}

describe("phase-loop-safety-net (Task #1226 — behavior tests)", () => {
  const SESSION_ID = 9001;
  const PHASE_ID = "decision_ethics";
  const PHASE_INDEX = 7;

  it("ROUTE branch: a known phase exception writes a canonical hard_withhold envelope and returns action='route_withhold'", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();

    const err = new Error("synthesis returned undefined for candidate index 0") as Error & {
      routeFailureClass?: string;
      issues?: Array<Record<string, unknown>>;
    };
    err.routeFailureClass = "REQUIRED_PHASE_CONTRACT_VALIDATION";
    err.issues = [{
      category: "cross_field",
      code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
      path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
      message: "Downstream phase requests require applicable medium/high materiality",
    }];

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_route_case",
      storage,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.classification.class).toBe("route");

    expect(outcome.terminalReceiptConfirmed).toBe(true);

    // Route audit emitted, infra metadata NOT persisted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_route_withhold");
    expect(audits[0].sessionId).toBe(SESSION_ID);
    expect(audits[0].details).toMatchObject({ contractIssues: err.issues });
    expect(aiWrites).toHaveLength(0);
  });

  it("INFRA branch: a DatabaseError (no route marker) yields action='failed_status' and persists infraFailure metadata on adaptiveIntelligence", async () => {
    const { storage, audits, aiWrites } = makeMockStorage({ initialAi: { existing: "value" } });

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
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.errorClassName).toBe("DatabaseError");

    // Infra metadata persisted under adaptiveIntelligence.infraFailure.
    expect(aiWrites.length).toBeGreaterThanOrEqual(1);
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
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
    expect(outcome.terminalReceiptConfirmed).toBe(true);
  });

  it("INFRA branch: a vanilla Error with no markers defaults to infra (policy: route is allow-list)", async () => {
    const { storage, audits, aiWrites } = makeMockStorage();

    const err = new Error("something unexpected went wrong in phase loop");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_default_infra",
      storage,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.matchedMarker).toBe("default_no_route_marker_matched");
    expect(aiWrites.length).toBeGreaterThanOrEqual(1);
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
    expect(outcome.terminalReceiptConfirmed).toBe(true);
  });

  it("CANONICAL-WRITE FAILURE: preserves the route failure as primary evidence and appends the write failure", async () => {
    // Make the canonical write itself blow up with a clearly different
    // error class so we can verify the persisted attribution points at
    // canonErr, not at the original route exception.
    const canonicalFailure = new Error("DB write failed during terminal status persistence");
    canonicalFailure.name = "DrizzleQueryError";
    const { storage, audits, aiWrites } = makeMockStorage({ terminalWriteError: canonicalFailure });

    const originalErr = new Error("synthesis candidate selection returned []") as Error & {
      routeFailureClass?: string;
    };
    originalErr.name = "SynthesisCandidateMissingError";
    originalErr.routeFailureClass = "COMPOSITION_INTEGRITY_FAILURE";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err: originalErr,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_canon_failure",
      storage,
    });

    // Canonical write was attempted (route classification fired) but
    // failed, so the helper falls through to the failed-status path.
    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");

    // The persisted attribution must point at the canonical-write
    // failure, NOT the original SynthesisCandidateMissingError.
    expect(outcome.classification.errorClassName).toBe("DrizzleQueryError");
    expect(outcome.classification.matchedMarker).toMatch(/^canonical_write_failure:/);
    expect(outcome.classification.errorMessage).toMatch(/^canonical_withhold_write_failed:/);
    expect(outcome.primaryClassification).toMatchObject({
      class: "route",
      errorClassName: "SynthesisCandidateMissingError",
      matchedMarker: "explicit_routeFailureClass=COMPOSITION_INTEGRITY_FAILURE",
    });
    expect(outcome.secondaryCauses[0]).toMatchObject({
      stage: "persistence",
      errorClassName: "DrizzleQueryError",
      errorMessage: expect.stringContaining("DB write failed"),
    });
    expect(outcome.secondaryCauses.length).toBeLessThanOrEqual(8);

    expect(aiWrites.length).toBeGreaterThanOrEqual(1);
    const persisted = aiWrites[0].ai.infraFailure as Record<string, unknown>;
    expect(persisted.errorClassName).toBe("DrizzleQueryError");
    expect(String(persisted.infraFailureClass)).toMatch(/^canonical_write_failure:/);
    expect(String(persisted.errorMessage)).toMatch(/^canonical_withhold_write_failed:/);
    expect(persisted.primaryFailure).toMatchObject({
      class: "route",
      errorClassName: "SynthesisCandidateMissingError",
    });
    expect(
      (aiWrites.at(-1)?.ai.failureAuthority as { secondaryCauses?: unknown[] } | undefined)
        ?.secondaryCauses,
    ).toEqual(outcome.secondaryCauses);
    expect(outcome.terminalReceiptConfirmed).toBe(false);
  });

  it("retries the exact withheld/hardlocked tuple after the first canonical write fails", async () => {
    const firstWriteFailure = Object.assign(
      new Error("temporary terminal persistence failure"),
      { name: "DrizzleQueryError" },
    );
    const { storage, terminalAttempts } = makeMockStorage({
      terminalWriteErrors: [firstWriteFailure, null],
    });
    const err = Object.assign(
      new Error("required cognitive assessment remained invalid"),
      {
        routeFailureClass: "REQUIRED_PHASE_CONTRACT_VALIDATION",
        issues: [{ code: "UNKNOWN_PHASE_ID", path: "$.requestedPhaseIds[0]" }],
      },
    );

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_preserve_withhold_retry",
      storage,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.terminalReceiptConfirmed).toBe(true);
    expect(outcome.failureAuthority.terminal).toEqual({
      publicationState: "withheld",
      terminalClass: "hardlocked",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
    });
    expect(terminalAttempts).toHaveLength(2);
    for (const attempt of terminalAttempts) {
      expect(attempt).toMatchObject({
        publicationState: "withheld",
        terminalClass: "hardlocked",
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        failureReason: "required cognitive assessment remained invalid",
      });
    }
  });

  it("does not throw when the audit-log write itself fails (audit failure must not poison the safety net)", async () => {
    const { storage, aiWrites } = makeMockStorage({ failAuditWrite: true });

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
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    // Infra metadata still persisted even though audit write failed.
    expect(aiWrites.length).toBeGreaterThanOrEqual(1);
  });

  it("appends a route-audit failure without changing the primary route cause or terminal digest", async () => {
    const { storage } = makeMockStorage({ failAuditWrite: true });
    const issue = {
      category: "cross_field" as const,
      code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
      path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
      message: "Downstream phase requests require applicable medium/high materiality",
    };
    const err = new Error("required assessment remained invalid") as Error & {
      routeFailureClass: string;
      issues: typeof issue[];
    };
    err.routeFailureClass = "REQUIRED_PHASE_CONTRACT_VALIDATION";
    err.issues = [issue];

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_route_audit_failure",
      storage,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.terminalReceiptConfirmed).toBe(true);
    expect(outcome.primaryClassification).toMatchObject({
      class: "route",
      matchedMarker: "explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION",
    });
    expect(outcome.classification).toEqual(outcome.primaryClassification);
    expect(outcome.secondaryCauses).toEqual([
      expect.objectContaining({
        stage: "audit",
        errorClassName: "Error",
        errorMessage: "AUDIT WRITE FAILED",
      }),
    ]);
    const durable = await storage.getSession(SESSION_ID);
    expect(durable?.terminalDecisionBodySha256).toBe(EMPTY_BODY_SHA256);
  });

  it("preserves an upstream evidence-write failure as secondary to the required contract stop", async () => {
    const { storage } = makeMockStorage();
    const err = Object.assign(
      new Error("required assessment remained invalid"),
      {
        routeFailureClass: "REQUIRED_PHASE_CONTRACT_VALIDATION",
        secondaryCauses: [{
          stage: "persistence" as const,
          errorClassName: "DrizzleQueryError",
          errorMessage: "phase disposition write failed",
        }],
      },
    );

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_required_boundary_write_failure",
      storage,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.primaryClassification.class).toBe("route");
    expect(outcome.classification).toEqual(outcome.primaryClassification);
    expect(outcome.failureAuthority.terminal.publicationReasonCode).toBe(
      "WITHHELD_VALIDATOR_BLOCKING",
    );
    expect(outcome.secondaryCauses).toEqual([
      expect.objectContaining({
        stage: "persistence",
        errorClassName: "DrizzleQueryError",
      }),
    ]);
  });

  it("keeps a confirmed route hardlock primary when post-audit diagnostic read also fails", async () => {
    const { storage } = makeMockStorage({
      failAuditWrite: true,
      // First read confirms the durable terminal receipt; the second is only
      // the best-effort diagnostic mirror refresh after the audit failure.
      failGetSessionAfterCalls: 1,
    });
    const err = Object.assign(
      new Error("required cognitive assessment remained invalid"),
      { routeFailureClass: "REQUIRED_PHASE_CONTRACT_VALIDATION" },
    );

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_route_diagnostic_read_failure",
      storage,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.terminalReceiptConfirmed).toBe(true);
    expect(outcome.classification).toEqual(outcome.primaryClassification);
    expect(outcome.primaryClassification.class).toBe("route");
    expect(outcome.failureAuthority.terminal).toEqual({
      publicationState: "withheld",
      terminalClass: "hardlocked",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
    });
    expect(outcome.secondaryCauses).toEqual([
      expect.objectContaining({ stage: "audit", errorMessage: "AUDIT WRITE FAILED" }),
      expect.objectContaining({
        stage: "diagnostic",
        errorMessage: "DIAGNOSTIC SESSION READ FAILED",
      }),
    ]);
  });

  it.each([
    ["heartbeat", Object.assign(new Error("heartbeat persistence failed"), { name: "HeartbeatWriteError" })],
    ["persistence", Object.assign(new Error("terminal persistence failed"), { name: "DrizzleQueryError" })],
    ["lease", Object.assign(new Error("finalization lease lost"), { name: "FinalizationLeaseLostError" })],
  ])(
    "keeps the contract failure primary when secondary %s work blocks terminal persistence",
    async (_stage, terminalWriteError) => {
      const { storage } = makeMockStorage({ terminalWriteError });
      const err = new Error("required cognitive assessment failed") as Error & {
        routeFailureClass: string;
      };
      err.routeFailureClass = "REQUIRED_PHASE_CONTRACT_VALIDATION";

      const outcome = await handlePhaseLoopFailure({
        sessionId: SESSION_ID,
        err,
        lastPhaseIndex: PHASE_INDEX,
        lastPhaseId: PHASE_ID,
        source: "test_secondary_terminal_failure",
        storage,
      });

      expect(outcome.primaryClassification).toMatchObject({
        class: "route",
        matchedMarker: "explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION",
      });
      expect(outcome.secondaryCauses[0]).toMatchObject({
        stage: _stage,
        errorClassName: terminalWriteError.name,
        errorMessage: terminalWriteError.message,
      });
      expect(outcome.terminalReceiptConfirmed).toBe(false);
    },
  );

  it("does not throw when the AI metadata write fails (infra persistence failure must not poison the safety net)", async () => {
    const { storage, audits } = makeMockStorage({ failAiWrite: true });

    const err = new Error("DatabaseError happened");
    err.name = "DatabaseError";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_ai_write_failure",
      storage,
    });

    expect(outcome.action).toBe("failed_status");
    // Audit still emitted.
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
  });

  it("preserves existing adaptiveIntelligence keys when persisting infraFailure (does not clobber)", async () => {
    const { storage, aiWrites } = makeMockStorage({
      initialAi: {
        truthIntegrityMetadata: { withholdReasonCode: "X" },
        topTwoCandidates: ["a", "b"],
        someOtherKey: 42,
      },
    });
    const err = new Error("ENOMEM: out of memory");

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_preserve_ai",
      storage,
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

    const err = new Error("upstream timeout");
    (err as Error & { infraFailureClass?: string }).infraFailureClass = "OPENAI_OUTAGE";

    const outcome = await handlePhaseLoopFailure({
      sessionId: SESSION_ID,
      err,
      lastPhaseIndex: PHASE_INDEX,
      lastPhaseId: PHASE_ID,
      source: "test_explicit_tag",
      storage,
    });

    expect(outcome.action).toBe("failed_status");
    expect(outcome.classification.class).toBe("infra");
    expect(outcome.classification.matchedMarker).toBe("explicit_infraFailureClass=OPENAI_OUTAGE");
    expect(aiWrites).toHaveLength(1);
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
  });
});

// ─── Session-boundary integration tests ────────────────────────────────
// These tests assert the DB-level non-delivery receipt outcomes produced by
// the real safety-net control flow.

describe("phase-loop-safety-net — session-boundary integration (Task #1226)", () => {
  function makeIntegrationStorage() {
    const audits: AuditCall[] = [];
    const aiWrites: AiUpdateCall[] = [];
    const statusWrites: { sessionId: number; status: string; phaseIndex: number }[] = [];
    const terminalWrites: Array<{ sessionId: number; terminalClass: string | undefined; publicationState: string }> = [];
    let currentAi: Record<string, unknown> = {};
    let currentStatus = "in_progress";
    let currentPublicationState: string | null = null;
    let currentDecisionId: string | null = null;
    let currentBodySha256: string | null = null;
    const storage: SafetyNetStorage = {
      async getSession() {
        return {
          status: currentStatus,
          publicationState: currentPublicationState,
          terminalDecisionId: currentDecisionId,
          terminalDecisionBodySha256: currentBodySha256,
          adaptiveIntelligence: currentAi,
        };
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
      async persistNonDeliveryTerminalDecision(args) {
        terminalWrites.push({
          sessionId: args.sessionId,
          terminalClass: args.terminalClass,
          publicationState: args.publicationState,
        });
        currentStatus = args.terminalClass === "hardlocked" ? "hardlocked" : "failed";
        currentPublicationState = args.publicationState;
        currentDecisionId = `integration-${args.sessionId}-${args.terminalClass ?? "failed"}`;
        currentBodySha256 = EMPTY_BODY_SHA256;
        return {
          disposition: "committed",
          committed: true,
          sessionId: args.sessionId,
          canonicalPublicationDecisionId: currentDecisionId,
          selectedBodySha256: currentBodySha256,
          terminalCommittedAt: "2026-08-18T00:00:00.000Z",
          routeExecutionGeneration: 1,
        };
      },
    };
    return { storage, audits, aiWrites, statusWrites, terminalWrites };
  }

  it("ROUTE throw → canonical non-delivery receipt writes hardlocked/withheld", async () => {
    const { storage, audits, aiWrites, statusWrites, terminalWrites } = makeIntegrationStorage();

    const err = new Error("synthesis returned undefined for candidate idx 0") as Error & {
      routeFailureClass?: string;
    };
    err.routeFailureClass = "REQUIRED_PHASE_CONTRACT_VALIDATION";

    const outcome = await handlePhaseLoopFailure({
      sessionId: 8001,
      err,
      lastPhaseIndex: 5,
      lastPhaseId: "decision_ethics",
      source: "integration_route_test",
      storage,
    });

    expect(outcome.action).toBe("route_withhold");
    expect(outcome.classification.class).toBe("route");

    expect(statusWrites).toEqual([]);
    expect(terminalWrites).toEqual([{
      sessionId: 8001,
      terminalClass: "hardlocked",
      publicationState: "withheld",
    }]);
    expect(outcome.terminalReceiptConfirmed).toBe(true);

    // Route audit emitted, infra metadata NOT persisted.
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("phase_loop_safety_net_route_withhold");
    expect(aiWrites).toHaveLength(0);
  });

  it("INFRA throw → canonical failed receipt is committed after infra metadata", async () => {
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

    // No generic status writer is used; canonical terminal closure owns the tuple.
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
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
    expect(outcome.terminalReceiptConfirmed).toBe(true);
  });

  it("ROUTE throw whose REAL canonical-write fails → falls through to infra and persists canonErr attribution (no status write succeeded)", async () => {
    // Storage whose canonical non-delivery writer throws, which must reclassify
    // to infra without reporting a confirmed terminal receipt.
    const audits: AuditCall[] = [];
    const aiWrites: AiUpdateCall[] = [];
    let currentAi: Record<string, unknown> = {};
    const storage: SafetyNetStorage = {
      async getSession() {
        return {
          status: "in_progress",
          publicationState: null,
          terminalDecisionId: null,
          terminalDecisionBodySha256: null,
          adaptiveIntelligence: currentAi,
        };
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
      async persistNonDeliveryTerminalDecision() {
        const e = new Error("DB write failed during terminal status persistence");
        e.name = "DrizzleQueryError";
        throw e;
      },
    };

    const originalErr = new Error("synthesis returned undefined for candidate idx 0") as Error & {
      routeFailureClass?: string;
    };
    originalErr.routeFailureClass = "COMPOSITION_INTEGRITY_FAILURE";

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
    expect(aiWrites.length).toBeGreaterThanOrEqual(1);
    const infraFailure = aiWrites[0].ai.infraFailure as Record<string, unknown>;
    expect(infraFailure.errorClassName).toBe("DrizzleQueryError");
    expect(String(infraFailure.infraFailureClass)).toMatch(/^canonical_write_failure:/);
    expect(String(infraFailure.errorMessage)).toMatch(/^canonical_withhold_write_failed:/);

    // Audit emitted.
    expect(audits.filter(a => a.action === "phase_loop_safety_net_infra_failure")).toHaveLength(1);
    expect(outcome.terminalReceiptConfirmed).toBe(false);
  });
});
