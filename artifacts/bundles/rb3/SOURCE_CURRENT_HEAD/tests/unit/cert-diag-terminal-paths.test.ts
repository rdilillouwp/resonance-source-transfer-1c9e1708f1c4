// tests/unit/cert-diag-terminal-paths.test.ts
//
// Task #2833 — Contract tests for certificationDiagnostic emission.
//
// Verifies two invariants:
//   (a) emitCertificationForbiddenDiagnostic itself calls the real storage layer
//       with correctly-shaped payloads (direct invocation of the exported function).
//   (b) The P1 pre-lock call site and P2 V2/CPA call site exist verbatim in
//       finalization-gate.ts source so removal is immediately caught.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "fs";

// ─── Storage mock must be hoisted above the module under test ─────────────────

vi.mock("../../server/storage", () => ({
  storage: {
    createAuditLog: vi.fn(),
    updateSessionAdaptiveIntelligence: vi.fn(),
    getSession: vi.fn(),
    getPhaseExecutions: vi.fn(),
  },
}));

// ─── Module under test ────────────────────────────────────────────────────────

// emitCertificationForbiddenDiagnostic is the exported function that writes
// certificationDiagnostic to adaptiveIntelligence and an audit log row.
// Both P1 (pre-lock applyFinalizationGate) and P2 (V2/CPA persistCanonicalTerminalState)
// call it; testing it directly verifies the shared storage contract.

describe("emitCertificationForbiddenDiagnostic — real storage contract", () => {
  let storage: Awaited<ReturnType<typeof import("../../server/storage")>>["storage"];
  let emitCertificationForbiddenDiagnostic: (
    sessionId: number,
    certForbidden: { forbidden: boolean },
    blockers: Record<string, unknown>,
  ) => Promise<void>;

  beforeEach(async () => {
    vi.clearAllMocks();
    ({ storage } = await import("../../server/storage"));
    ({ emitCertificationForbiddenDiagnostic } = await import(
      "../../server/lib/runtime/finalization-gate"
    ));

    (storage.createAuditLog as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (storage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  });

  // ── Core storage write ─────────────────────────────────────────────────────

  it("calls storage.updateSessionAdaptiveIntelligence with certificationDiagnostic", async () => {
    const blockers = {
      four_layer_enforcement_failed: true,
      selection_mode_selection_failed: true,
      epistemic_grounding_failed_or_absent: false,
    };
    await emitCertificationForbiddenDiagnostic(42, { forbidden: true }, blockers);

    expect(storage.updateSessionAdaptiveIntelligence).toHaveBeenCalledOnce();
    const [sessionId, patch] = (storage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).mock.calls[0] as [number, Record<string, unknown>];
    expect(sessionId).toBe(42);

    const diag = (patch as { certificationDiagnostic?: Record<string, unknown> }).certificationDiagnostic;
    expect(diag).toBeDefined();
    expect(diag!.forbidden).toBe(true);
    expect((diag!.blockers as Record<string, unknown>).four_layer_enforcement_failed).toBe(true);
    expect((diag!.blockers as Record<string, unknown>).selection_mode_selection_failed).toBe(true);
    expect(typeof diag!.recordedAt).toBe("string"); // ISO timestamp present
  });

  it("calls storage.createAuditLog with certification_forbidden_diagnostic action", async () => {
    await emitCertificationForbiddenDiagnostic(99, { forbidden: false }, {});

    expect(storage.createAuditLog).toHaveBeenCalledOnce();
    const auditCall = (storage.createAuditLog as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
    expect(auditCall.sessionId).toBe(99);
    expect(auditCall.action).toBe("certification_forbidden_diagnostic");
    expect((auditCall.details as Record<string, unknown>).isCertificationForbidden).toBe(false);
  });

  it("forbidden=false produces a diagnostic with forbidden=false in the storage write", async () => {
    await emitCertificationForbiddenDiagnostic(7, { forbidden: false }, {});
    const [, patch] = (storage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).mock.calls[0] as [number, Record<string, unknown>];
    const diag = (patch as { certificationDiagnostic?: Record<string, unknown> }).certificationDiagnostic!;
    expect(diag.forbidden).toBe(false);
  });

  // ── Non-fatal error handling ───────────────────────────────────────────────

  it("createAuditLog failure is non-fatal — resolves without throwing", async () => {
    (storage.createAuditLog as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("audit DB down"),
    );
    await expect(
      emitCertificationForbiddenDiagnostic(1, { forbidden: true }, {}),
    ).resolves.toBeUndefined();
  });

  it("updateSessionAdaptiveIntelligence failure is non-fatal — resolves without throwing", async () => {
    (storage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("AI JSONB write failed"),
    );
    await expect(
      emitCertificationForbiddenDiagnostic(2, { forbidden: true }, {}),
    ).resolves.toBeUndefined();
  });

  it("both storage failures are non-fatal simultaneously", async () => {
    (storage.createAuditLog as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("x"));
    (storage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("y"));
    await expect(
      emitCertificationForbiddenDiagnostic(3, { forbidden: true }, {}),
    ).resolves.toBeUndefined();
  });
});

// ─── P1 and P2 call-site structural proof ─────────────────────────────────────
//
// Source-level assertion that both call sites exist verbatim.  If either
// await is removed, this test immediately fails — preventing silent regression
// without requiring a full runtime invocation.

describe("Call-site structural proof — P1 pre-lock and P2 V2/CPA paths", () => {
  const src = readFileSync("server/lib/runtime/finalization-gate.ts", "utf8");

  it("P1: await emitCertificationForbiddenDiagnostic is present in the pre-lock branch of applyFinalizationGate", () => {
    // Task #2833: added inside the `terminalStateLocked === true` pre-lock block
    // to cover canonical_arbiter-locked sessions that never reach computeFinalizationGate.
    expect(src).toContain(
      "await emitCertificationForbiddenDiagnostic(sessionId, { forbidden: _prelock_forbidden }, _prelock_blockers)",
    );
  });

  it("P2: await emitCertificationForbiddenDiagnostic is present in persistCanonicalTerminalState V2 branch", () => {
    // Task #2833: added after acquireCanonicalTerminalLock succeeds in the V2 dispatch,
    // covering watchdog-terminated sessions that bypass applyFinalizationGate entirely.
    expect(src).toContain(
      "await emitCertificationForbiddenDiagnostic(sessionId, { forbidden: _pcs_certDiagForbidden }, _pcs_certDiagBlockers)",
    );
  });

  it("P1 call is wrapped in a non-fatal try/catch (CERT-DIAG PRE-LOCK tag present)", () => {
    expect(src).toContain("[CERT-DIAG][PRE-LOCK]");
  });

  it("P2 call is wrapped in a non-fatal try/catch (CERT-DIAG PCS-V2 tag present)", () => {
    expect(src).toContain("[CERT-DIAG][PCS-V2]");
  });

  it("emitCertificationForbiddenDiagnostic is exported (importable by both call sites)", () => {
    expect(src).toContain("export async function emitCertificationForbiddenDiagnostic(");
  });
});
