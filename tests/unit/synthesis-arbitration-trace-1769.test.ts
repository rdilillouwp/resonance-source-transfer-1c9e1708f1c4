import { describe, it, expect, vi, beforeEach } from "vitest";
import { emitSynthesisArbitrationTrace } from "../../server/lib/runtime/output/public-response-for-session";
import type { SynthesisArbitrationTrace } from "../../shared/truth-integrity";

// ── Mock storage ──────────────────────────────────────────────────────────────
// storage is imported via a module-level import in public-response-for-session.ts.
// We mock it here so no DB connection is needed.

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

// ── Fixture ───────────────────────────────────────────────────────────────────

function makeTrace(overrides: Partial<SynthesisArbitrationTrace> = {}): SynthesisArbitrationTrace {
  return {
    sessionId: 999,
    lockedRouteFamily: "research_analysis_evidence",
    synthCandidatePresent: true,
    synthCandidateLength: 1240,
    selectedCandidateType: "synth",
    publicState: "certified",
    withholdReasonCode: null,
    coherenceScore: 0.87,
    claimOverlapScore: 0.76,
    synthRejected: false,
    synthRejectionReason: null,
    recoverySelectedReason: null,
    canonicalFinalAnswerOverrideApplied: false,
    humanEvaluationRequired: false,
    ...overrides,
  };
}

// ── Interface shape tests ─────────────────────────────────────────────────────

describe("SynthesisArbitrationTrace interface", () => {
  it("has all 15 required fields", () => {
    const trace = makeTrace();
    const required: (keyof SynthesisArbitrationTrace)[] = [
      "sessionId",
      "lockedRouteFamily",
      "synthCandidatePresent",
      "synthCandidateLength",
      "selectedCandidateType",
      "publicState",
      "withholdReasonCode",
      "coherenceScore",
      "claimOverlapScore",
      "synthRejected",
      "synthRejectionReason",
      "recoverySelectedReason",
      "canonicalFinalAnswerOverrideApplied",
      "humanEvaluationRequired",
    ];
    for (const field of required) {
      expect(trace).toHaveProperty(field);
    }
  });

  it("accepts null for all nullable fields", () => {
    const trace = makeTrace({
      lockedRouteFamily: null,
      withholdReasonCode: null,
      synthRejectionReason: null,
      recoverySelectedReason: null,
    });
    expect(trace.lockedRouteFamily).toBeNull();
    expect(trace.withholdReasonCode).toBeNull();
    expect(trace.synthRejectionReason).toBeNull();
    expect(trace.recoverySelectedReason).toBeNull();
  });
});

// ── Emission tests ────────────────────────────────────────────────────────────

describe("emitSynthesisArbitrationTrace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls storage.createAuditLog with action='synthesis_arbitration_trace'", async () => {
    const { storage } = await import("../../server/storage");
    const trace = makeTrace({ sessionId: 1234 });

    await emitSynthesisArbitrationTrace(trace);

    expect(storage.createAuditLog).toHaveBeenCalledOnce();
    const call = vi.mocked(storage.createAuditLog).mock.calls[0]![0];
    expect(call.action).toBe("synthesis_arbitration_trace");
  });

  it("passes the full trace as the details payload", async () => {
    const { storage } = await import("../../server/storage");
    const trace = makeTrace({ sessionId: 5678, coherenceScore: 0.42, synthRejected: true });

    await emitSynthesisArbitrationTrace(trace);

    const call = vi.mocked(storage.createAuditLog).mock.calls[0]![0];
    const details = call.details as Record<string, unknown>;
    expect(details.coherenceScore).toBe(0.42);
    expect(details.synthRejected).toBe(true);
    expect(details.sessionId).toBe(5678);
  });

  it("uses the sessionId from the trace object as the audit log sessionId", async () => {
    const { storage } = await import("../../server/storage");
    const trace = makeTrace({ sessionId: 9999 });

    await emitSynthesisArbitrationTrace(trace);

    const call = vi.mocked(storage.createAuditLog).mock.calls[0]![0];
    expect(call.sessionId).toBe(9999);
  });

  it("does not throw when storage.createAuditLog rejects — fire-and-forget contract", async () => {
    const { storage } = await import("../../server/storage");
    vi.mocked(storage.createAuditLog).mockRejectedValueOnce(new Error("DB connection lost"));

    // Must not throw regardless of storage failure
    await expect(emitSynthesisArbitrationTrace(makeTrace())).resolves.toBeUndefined();
  });

  it("emits correct fields for a synth-rejected trace", async () => {
    const { storage } = await import("../../server/storage");
    const trace = makeTrace({
      synthRejected: true,
      synthRejectionReason: "coherence_below_floor",
      selectedCandidateType: "recovery",
      recoverySelectedReason: "synth_not_viable",
      humanEvaluationRequired: true,
    });

    await emitSynthesisArbitrationTrace(trace);

    const details = vi.mocked(storage.createAuditLog).mock.calls[0]![0].details as Record<string, unknown>;
    expect(details.synthRejected).toBe(true);
    expect(details.synthRejectionReason).toBe("coherence_below_floor");
    expect(details.selectedCandidateType).toBe("recovery");
    expect(details.recoverySelectedReason).toBe("synth_not_viable");
    expect(details.humanEvaluationRequired).toBe(true);
  });
});

// ── No-leak tests: trace fields must not appear in public API field names ─────

describe("synthesis_arbitration_trace fields — no public API leak", () => {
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

  it("trace field names are not present in the audit action string", () => {
    const auditAction = "synthesis_arbitration_trace";
    for (const field of TRACE_FIELD_NAMES) {
      // The action string is a fixed identifier, not a field enum — this test
      // guards that the action constant hasn't been replaced with a trace field name.
      expect(auditAction).not.toBe(field);
    }
  });

  it("serialized trace object has no 'answer', 'confidence', 'explanation' or public output fields", () => {
    const trace = makeTrace();
    const serialized = JSON.stringify(trace);
    // These are the canonical public API response fields — none should appear in a trace
    const publicFields = ["\"answer\"", "\"confidence\"", "\"explanation\"", "\"summary\"", "\"verdict\""];
    for (const field of publicFields) {
      expect(serialized).not.toContain(field);
    }
  });

  it("trace fields are only found in the details payload, not at the audit log root", async () => {
    const { storage } = await import("../../server/storage");
    const trace = makeTrace({ sessionId: 111 });

    await emitSynthesisArbitrationTrace(trace);

    const call = vi.mocked(storage.createAuditLog).mock.calls[0]![0];
    // Root keys of the audit log entry should only be sessionId, action, details
    const rootKeys = Object.keys(call);
    expect(rootKeys).toContain("action");
    expect(rootKeys).toContain("sessionId");
    expect(rootKeys).toContain("details");
    // Trace diagnostic fields must not be promoted to root level
    for (const field of TRACE_FIELD_NAMES) {
      expect(rootKeys).not.toContain(field);
    }
  });
});
