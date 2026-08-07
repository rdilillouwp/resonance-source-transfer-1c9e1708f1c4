// ═══════════════════════════════════════════════════════════════════════════
// G4 — Receipt re-verification never fabricates.
//
// User-visible claim: the public verification surface re-checks the stored
// proof against stored phase rows; missing or malformed proof content yields
// an explicit failure, never a fabricated pass.
//
// P1 (causal production): recomputeAndVerifySessionProof reads the session's
//     REAL persisted phase-execution rows and recomputes every hash from
//     their stored content — a pass is only producible from matching rows.
// P2 (receipt provability): every degenerate receipt (missing session,
//     missing hashes, mixed proof versions, missing timestamps, tampered
//     hashes) returns valid=false with an explicit reason. There is no code
//     path that returns valid=true without stored content that re-hashes.
//
// The storage module is mocked ONLY to supply the stored rows — the seam
// under test (the verifier) runs its real implementation.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getPhaseExecutions: vi.fn(),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import { storage } from "../../../server/storage";
import { recomputeAndVerifySessionProof } from "../../../server/lib/runtime/proof/verify-proof";
import { buildCanonicalProofChain } from "../../../server/lib/runtime/proof/step-hash";
import type { Session, PhaseExecution } from "../../../shared/schema";

const getSession = vi.mocked(storage.getSession);
const getPhaseExecutions = vi.mocked(storage.getPhaseExecutions);

const SESSION_ID = 77;

function mockSession(overrides: Record<string, unknown> = {}): Session {
  return {
    id: SESSION_ID,
    protocolVersion: "1.1",
    executionVersion: "legacy",
    ...overrides,
  } as unknown as Session;
}

interface RowSeed {
  phaseId: string;
  stepHash: string | null;
  phaseInputHash: string | null;
  phaseOutputHash: string | null;
  stepHashTimestamp: string | null;
  proofVersion: number | null;
  providerUsed: string | null;
}

function mockRow(seed: RowSeed, idx: number): PhaseExecution {
  return {
    id: idx + 1,
    sessionId: SESSION_ID,
    ...seed,
  } as unknown as PhaseExecution;
}

/** Three v3 rows whose stored stepHash values are genuinely recomputable
 *  from their stored input/output hashes — a REAL receipt. */
function validV3Rows(): PhaseExecution[] {
  const steps = [
    { phaseId: "phase_1", phaseInputHash: "in1".padEnd(64, "a"), phaseOutputHash: "out1".padEnd(64, "b"), timestamp: 1751400000000, provider: "openai" },
    { phaseId: "phase_8", phaseInputHash: "in2".padEnd(64, "c"), phaseOutputHash: "out2".padEnd(64, "d"), timestamp: 1751400001000, provider: "openai" },
    { phaseId: "phase_24", phaseInputHash: "in3".padEnd(64, "e"), phaseOutputHash: "out3".padEnd(64, "f"), timestamp: 1751400002000, provider: "anthropic" },
  ];
  const { chain } = buildCanonicalProofChain(steps);
  return steps.map((s, i) =>
    mockRow(
      {
        phaseId: s.phaseId,
        stepHash: chain[i],
        phaseInputHash: s.phaseInputHash,
        phaseOutputHash: s.phaseOutputHash,
        stepHashTimestamp: String(s.timestamp),
        proofVersion: 3,
        providerUsed: s.provider,
      },
      i,
    ),
  );
}

beforeEach(() => {
  getSession.mockReset();
  getPhaseExecutions.mockReset();
});

describe("G4/P1 — a pass is only producible from real matching rows", () => {
  it("a genuine receipt (stored hashes recomputable from stored content) verifies valid=true", async () => {
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(validV3Rows());
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(true);
    expect(res.stepCount).toBe(3);
    expect(res.failedAtStep).toBeNull();
  });

  it("tampering ONE stored step hash flips the verdict to valid=false at that step", async () => {
    const rows = validV3Rows();
    (rows[1] as unknown as Record<string, unknown>).stepHash = "0123456789abcdef".repeat(4);
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.failedAtStep).toBe(2);
    expect(res.reason).toBeTruthy();
  });

  it("tampering stored phase OUTPUT content (not the hash) also fails — content and hash must agree", async () => {
    const rows = validV3Rows();
    (rows[2] as unknown as Record<string, unknown>).phaseOutputHash = "swapped".padEnd(64, "9");
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.failedAtStep).toBe(3);
  });
});

describe("G4/P2 — degenerate receipts fail closed with explicit reasons (no fabricated pass)", () => {
  it("missing session → valid=false with explicit reason", async () => {
    getSession.mockResolvedValue(undefined as unknown as Session);
    getPhaseExecutions.mockResolvedValue([]);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it("no proof-bearing rows at all → valid=false, never a vacuous pass", async () => {
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue([]);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it("rows with stepHash but NO proofVersion → valid=false (malformed receipt is not trusted)", async () => {
    const rows = validV3Rows().map((r) => {
      (r as unknown as Record<string, unknown>).proofVersion = null;
      return r;
    });
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it("rows missing phaseInputHash → valid=false (cannot recompute means cannot pass)", async () => {
    const rows = validV3Rows();
    (rows[0] as unknown as Record<string, unknown>).phaseInputHash = null;
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it("v3 rows missing their timestamp → valid=false (timestamp is hash input for legacy versions)", async () => {
    const rows = validV3Rows();
    (rows[1] as unknown as Record<string, unknown>).stepHashTimestamp = null;
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it("mixed proof versions across rows → valid=false (a receipt must be internally consistent)", async () => {
    const rows = validV3Rows();
    (rows[2] as unknown as Record<string, unknown>).proofVersion = 2;
    getSession.mockResolvedValue(mockSession());
    getPhaseExecutions.mockResolvedValue(rows);
    const res = await recomputeAndVerifySessionProof(SESSION_ID);
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });
});
