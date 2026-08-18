import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DeletionSummary } from "../../server/storage";

// ---------------------------------------------------------------------------
// Minimal DB mock — isolates deleteSessionSafely logic without a real DB.
// ---------------------------------------------------------------------------

const mockExecute  = vi.fn();
const mockInsert   = vi.fn();
const mockDelete   = vi.fn();
const mockTxExecute = vi.fn();

const mockTx = {
  execute: mockTxExecute,
  insert: () => ({ values: mockInsert }),
  delete: () => ({ where: mockDelete }),
};

const mockDb = {
  execute:     mockExecute,
  transaction: vi.fn(async (fn: (tx: typeof mockTx) => Promise<void>) => fn(mockTx)),
};

vi.mock("../../server/db", () => ({ db: mockDb, retryQuery: vi.fn((f: () => unknown) => f()) }));
vi.mock("../../server/lib/output-sanitizer", () => ({
  stripInternalCritique:    (s: string) => s,
  containsInternalArtifacts: () => false,
  sanitizeProtocolOutput:   (s: string) => s,
}));
vi.mock("../../server/lib/runtime/output-tail-cleanup", () => ({ cleanOutputTail: (s: string) => s }));
vi.mock("../../server/lib/runtime/feature-flags",       () => ({ featureFlags: {} }));
vi.mock("../../server/lib/util/normalize-loop-bound",   () => ({ normalizeLoopBound: (n: number) => n }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCountRow(overrides: Partial<Record<string, number>> = {}): Record<string, number> {
  const zero: Record<string, number> = {
    phase_executions: 0, audit_logs: 0, feedback: 0, symbol_extractions: 0,
    generated_assets: 0, output_bundles: 0, executive_summaries: 0,
    behavioral_events: 0, research_citations: 0, behavioral_resonance_scores: 0,
    evidence_items: 0, evidence_objects: 0, evidence_claims: 0,
    credibility_dimension_scores: 0, evidence_conflicts: 0,
    claim_weight_adjustments: 0, evidence_quarantine: 0, broad_term_definitions: 0,
    evidence_decision_outcomes: 0, goal_validation_results: 0,
    session_snapshot_corrections: 0, auto_benchmark_cases: 0, session_replay: 0,
    runtime_attribution_records: 0, synthesis_attempts: 0, outcome_feedback: 0,
    session_guidance: 0, shared_records: 0, session_receipts: 0,
    phase_prerequisite_proxies: 0, publication_records: 0,
    pattern_evolution_log: 0, source_documents: 0, run_hardening_logs: 0,
    memory_entries: 0, adaptive_memory_entries: 0,
    cross_run_patterns_first: 0, cross_run_patterns_latest: 0,
    hardening_memory_entries: 0, user_reports: 0, nda_acceptance_events: 0,
    parse_runs: 0, benchmark_results: 0, evaluation_sets: 0,
    decision_proof_objects: 0, enterprise_audit_entries: 0,
    decision_certificates: 0, falsifiability_records: 0,
  };
  return { ...zero, ...overrides };
}

function setCountResult(row: Record<string, number>, financialRows: unknown[] = []): void {
  mockExecute.mockReset();
  mockExecute
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValue({ rows: financialRows });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("deleteSessionSafely", () => {
  let storage: Awaited<typeof import("../../server/storage")>["storage"];

  beforeEach(async () => {
    vi.clearAllMocks();
    setCountResult(makeCountRow());
    mockTxExecute.mockReset();
    mockTxExecute
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValue({ rows: [] });
    mockInsert.mockResolvedValue([]);
    mockDelete.mockResolvedValue([]);
    mockDb.transaction.mockImplementation(async (fn: (tx: typeof mockTx) => Promise<void>) => fn(mockTx));
    const mod = await import("../../server/storage");
    storage = mod.storage;
  });

  // ── Preview mode ────────────────────────────────────────────────────────

  it("preview=true returns a DeletionSummary with deleted=false and does not call db.transaction", async () => {
    setCountResult(makeCountRow({ phase_executions: 5, audit_logs: 12, source_documents: 3 }));

    const summary = await storage.deleteSessionSafely(42, { preview: true });

    expect(summary.sessionId).toBe(42);
    expect(summary.preview).toBe(true);
    expect(summary.deleted).toBe(false);
    expect(summary.counts.phaseExecutions).toBe(5);
    expect(summary.counts.auditLogs).toBe(12);
    expect(summary.counts.sourceDocuments).toBe(3);
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  it("preview mode returns no restrictedBy when all RESTRICT counts are zero", async () => {
    setCountResult(makeCountRow());
    const summary = await storage.deleteSessionSafely(1, { preview: true });
    expect(summary.restrictedBy).toBeUndefined();
  });

  // ── RESTRICT detection ───────────────────────────────────────────────────

  it("preview mode populates restrictedBy when decision_proof_objects > 0", async () => {
    setCountResult(makeCountRow({ decision_proof_objects: 2 }));
    const summary = await storage.deleteSessionSafely(99, { preview: true });
    expect(summary.restrictedBy).toContain("decision_proof_objects");
    expect(summary.counts.decisionProofObjects).toBe(2);
    expect(summary.deleted).toBe(false);
  });

  it("preview mode populates restrictedBy when multiple RESTRICT tables have rows", async () => {
    setCountResult(makeCountRow({
        decision_certificates: 1,
        enterprise_audit_entries: 3,
        falsifiability_records: 7,
      }));
    const summary = await storage.deleteSessionSafely(100, { preview: true });
    expect(summary.restrictedBy).toContain("decision_certificates");
    expect(summary.restrictedBy).toContain("enterprise_audit_entries");
    expect(summary.restrictedBy).toContain("falsifiability_records");
    expect(summary.restrictedBy).toHaveLength(3);
  });

  // ── Successful deletion ─────────────────────────────────────────────────

  it("actual delete (no preview) calls db.transaction and returns deleted=true", async () => {
    setCountResult(makeCountRow({ phase_executions: 3, output_bundles: 1 }));

    const summary = await storage.deleteSessionSafely(7);

    expect(summary.sessionId).toBe(7);
    expect(summary.preview).toBe(false);
    expect(summary.deleted).toBe(true);
    expect(summary.counts.phaseExecutions).toBe(3);
    expect(summary.counts.outputBundles).toBe(1);
    expect(mockDb.transaction).toHaveBeenCalledOnce();
  });

  it("actual delete emits an audit log row inside the transaction before the DELETE", async () => {
    setCountResult(makeCountRow());
    const callOrder: string[] = [];
    mockInsert.mockImplementation(async () => { callOrder.push("insert"); return []; });
    mockDelete.mockImplementation(async () => { callOrder.push("delete"); return []; });

    await storage.deleteSessionSafely(55);

    expect(callOrder[0]).toBe("insert");
    expect(callOrder[1]).toBe("delete");
  });

  it("actual delete preserves restrictedBy in summary even when deletion proceeds (non-blocking scenario)", async () => {
    setCountResult(makeCountRow({ decision_proof_objects: 1 }));
    const summary = await storage.deleteSessionSafely(200);
    expect(summary.restrictedBy).toContain("decision_proof_objects");
    expect(summary.deleted).toBe(true);
  });

  // ── Error propagation ───────────────────────────────────────────────────

  it("propagates FK violation from db.transaction (RESTRICT enforcement by DB)", async () => {
    setCountResult(makeCountRow());
    const fkError = Object.assign(new Error("foreign key violation"), { code: "23503" });
    mockDb.transaction.mockRejectedValueOnce(fkError);

    await expect(storage.deleteSessionSafely(300)).rejects.toMatchObject({ code: "23503" });
  });

  it("propagates unexpected errors from the count query", async () => {
    mockExecute.mockRejectedValueOnce(new Error("connection refused"));
    await expect(storage.deleteSessionSafely(400, { preview: true })).rejects.toThrow("connection refused");
  });

  // ── DeletionSummary shape ───────────────────────────────────────────────

  it("DeletionSummary counts include all 48 expected keys", async () => {
    setCountResult(makeCountRow());
    const summary = await storage.deleteSessionSafely(500, { preview: true });
    const keys = Object.keys(summary.counts);
    expect(keys).toHaveLength(48);
    expect(keys).toContain("phaseExecutions");
    expect(keys).toContain("auditLogs");
    expect(keys).toContain("sourceDocuments");
    expect(keys).toContain("decisionProofObjects");
    expect(keys).toContain("falsifiabilityRecords");
  });

  it("all count values default to 0 when DB returns nulls", async () => {
    setCountResult({});
    const summary = await storage.deleteSessionSafely(600, { preview: true });
    for (const val of Object.values(summary.counts)) {
      expect(val).toBe(0);
    }
  });
});
