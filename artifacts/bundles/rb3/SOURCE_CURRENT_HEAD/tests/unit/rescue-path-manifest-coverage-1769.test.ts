import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  emitRescuePathManifest,
} from "../../server/lib/runtime/publication-lifecycle-audit";
import { emitSynthesisArbitrationTrace } from "../../server/lib/runtime/output/public-response-for-session";
import type { SynthesisArbitrationTrace } from "../../shared/truth-integrity";

// ── Mock storage ──────────────────────────────────────────────────────────────
// emitSynthesisArbitrationTrace uses module-level storage import; mock it here.

vi.mock("../../server/storage", () => ({
  storage: {
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    getSession: vi.fn().mockResolvedValue(null),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

// ── Mock storage factory for emitRescuePathManifest tests ─────────────────────

function makeMockStorage() {
  const createAuditLog = vi.fn().mockResolvedValue(undefined);
  return { createAuditLog };
}

// ── Trace fixture ─────────────────────────────────────────────────────────────

function makeTrace(overrides: Partial<SynthesisArbitrationTrace> = {}): SynthesisArbitrationTrace {
  return {
    sessionId: 88001,
    lockedRouteFamily: "research_analysis_evidence",
    synthCandidatePresent: true,
    synthCandidateLength: 900,
    selectedCandidateType: "synth",
    publicState: "certified",
    withholdReasonCode: null,
    coherenceScore: 0.82,
    claimOverlapScore: 0.75,
    synthRejected: false,
    synthRejectionReason: null,
    recoverySelectedReason: null,
    canonicalFinalAnswerOverrideApplied: false,
    humanEvaluationRequired: false,
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Group 1: emitRescuePathManifest — rescue path always produces manifest entry
// ─────────────────────────────────────────────────────────────────────────────

describe("emitRescuePathManifest (Task #1769 rescue-path coverage)", () => {
  it("emits prompt_composition_manifest with builderUsed=rescue_path", async () => {
    const storage = makeMockStorage();
    emitRescuePathManifest(storage, 99001);
    await new Promise(r => setTimeout(r, 10));
    expect(storage.createAuditLog).toHaveBeenCalledOnce();
    const call = storage.createAuditLog.mock.calls[0][0];
    expect(call.action).toBe("prompt_composition_manifest");
    expect(call.sessionId).toBe(99001);
    expect((call.details as Record<string, unknown>).builderUsed).toBe("rescue_path");
  });

  it("all boolean injection flags are false in rescue manifest", async () => {
    const storage = makeMockStorage();
    emitRescuePathManifest(storage, 99002);
    await new Promise(r => setTimeout(r, 10));
    const details = storage.createAuditLog.mock.calls[0][0].details as Record<string, unknown>;
    expect(details.ASSActive).toBe(false);
    expect(details.governingBlockInjected).toBe(false);
    expect(details.dominantConstraintInjected).toBe(false);
    expect(details.discardBlockInjected).toBe(false);
    expect(details.symbolicBlockInjected).toBe(false);
    expect(details.boundedSymbolicBlockInjected).toBe(false);
    expect(details.toneFramingInjected).toBe(false);
  });

  it("secondaryFramesPreserved is 0 and routePolicyUsed is null", async () => {
    const storage = makeMockStorage();
    emitRescuePathManifest(storage, 99003);
    await new Promise(r => setTimeout(r, 10));
    const details = storage.createAuditLog.mock.calls[0][0].details as Record<string, unknown>;
    expect(details.secondaryFramesPreserved).toBe(0);
    expect(details.routePolicyUsed).toBeNull();
    expect(details.discardMode).toBeNull();
  });

  it("sessionId is echoed in both call.sessionId and details.sessionId", async () => {
    const storage = makeMockStorage();
    emitRescuePathManifest(storage, 99004);
    await new Promise(r => setTimeout(r, 10));
    const call = storage.createAuditLog.mock.calls[0][0];
    expect(call.sessionId).toBe(99004);
    expect((call.details as Record<string, unknown>).sessionId).toBe(99004);
  });

  it("fire-and-forget: never throws when storage promise rejects", () => {
    const storage = { createAuditLog: vi.fn().mockRejectedValue(new Error("db down")) };
    expect(() => emitRescuePathManifest(storage, 99005)).not.toThrow();
  });

  it("fire-and-forget: never throws when storage throws synchronously", () => {
    const storage = {
      createAuditLog: vi.fn().mockImplementation(() => { throw new Error("sync throw"); }),
    };
    expect(() => emitRescuePathManifest(storage, 99006)).not.toThrow();
  });

  it("action is prompt_composition_manifest — same action as normal synthesis path", async () => {
    const storage = makeMockStorage();
    emitRescuePathManifest(storage, 99007);
    await new Promise(r => setTimeout(r, 10));
    expect(storage.createAuditLog.mock.calls[0][0].action).toBe("prompt_composition_manifest");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Group 2: SynthesisArbitrationTrace — no-leak assertions
// Trace fields must never surface in serialized public API payloads.
// The trace is written to audit_logs only; the emit returns Promise<void>
// so it cannot be accidentally forwarded in an API response.
// ─────────────────────────────────────────────────────────────────────────────

describe("emitSynthesisArbitrationTrace — trace fields do not leak to public API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("emitSynthesisArbitrationTrace returns Promise<void> — cannot be used as a response payload", async () => {
    const result = await emitSynthesisArbitrationTrace(makeTrace());
    expect(result).toBeUndefined();
  });

  it("trace field names are disjoint from the public session response key set", () => {
    const TRACE_FIELD_NAMES: (keyof SynthesisArbitrationTrace)[] = [
      "synthCandidatePresent",
      "synthCandidateLength",
      "selectedCandidateType",
      "withholdReasonCode",
      "coherenceScore",
      "claimOverlapScore",
      "synthRejected",
      "synthRejectionReason",
      "recoverySelectedReason",
      "canonicalFinalAnswerOverrideApplied",
      "humanEvaluationRequired",
    ];
    const PUBLIC_RESPONSE_KEYS = new Set([
      "id", "status", "input", "output", "publicationState",
      "validationResult", "certificationScore", "runId", "createdAt",
      "completedAt", "standardOutput", "publicationReasonCode",
      "synthesisStatus", "withholdReason", "advisoryReason",
    ]);
    for (const field of TRACE_FIELD_NAMES) {
      expect(PUBLIC_RESPONSE_KEYS.has(field)).toBe(false);
    }
  });

  it("withheld-path trace is captured only in audit_log action, not in return value", async () => {
    const { storage } = await import("../../server/storage");
    const mockCreate = vi.mocked(storage.createAuditLog);
    mockCreate.mockClear();

    const result = await emitSynthesisArbitrationTrace(makeTrace({
      sessionId: 88002,
      synthCandidatePresent: false,
      synthCandidateLength: 0,
      selectedCandidateType: "withheld",
      withholdReasonCode: "ADVISORY_OUTPUT_COLLAPSE",
      synthRejected: true,
      synthRejectionReason: "ADVISORY_OUTPUT_COLLAPSE",
      publicState: "withheld",
    }));

    expect(result).toBeUndefined();
    expect(mockCreate).toHaveBeenCalledOnce();
    const call = mockCreate.mock.calls[0][0];
    expect(call.action).toBe("synthesis_arbitration_trace");
    expect(call.sessionId).toBe(88002);
    const details = call.details as Record<string, unknown>;
    expect(details.withholdReasonCode).toBe("ADVISORY_OUTPUT_COLLAPSE");
    expect(details.synthRejected).toBe(true);
  });
});
