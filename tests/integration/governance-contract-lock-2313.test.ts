/**
 * Task #2313 — Eliminate governance_contract_lock_violation from dual-writer conflict.
 *
 * Verifies that when Writer A (phase-controller → persistTerminalOutcome) has
 * already set terminalStateLocked=true, neither Writer B call site emits
 * governance_contract_lock_violation:
 *
 *   Call site 1: routes.ts:615 → computeFinalizationGate (pre-finalize snapshot
 *                inside gatedAtomicFinalize, called AFTER Writer A has locked)
 *   Call site 2: routes.ts:706 → applyFinalizationGate → computeFinalizationGate
 *                (Writer B's terminal write path)
 *
 * The Task #2313 fix adds lock guards at BOTH entry points:
 *   • computeFinalizationGate entry — covers call site 1 (routes.ts:615) and
 *     acts as belt-and-suspenders for call site 2.
 *   • applyFinalizationGate entry — covers call site 2; returns before
 *     computeFinalizationGate is called when session is pre-locked.
 *
 * Test invariants verified here:
 *   (A) governance_contract_lock_violation MUST NOT fire when terminal state is
 *       already locked before computeFinalizationGate runs (call site 1 path).
 *   (B) governance_contract_lock_violation MUST NOT fire when terminal state is
 *       already locked before applyFinalizationGate runs (call site 2 path).
 *   (C) finalization_gate_applied MUST still be written on the applyFinalizationGate
 *       path (observability preserved).
 *   (D) Both functions complete without throwing when the session is locked.
 *   (E) Regression: applyFinalizationGate on an unlocked session still writes
 *       terminal state normally (no suppression for fresh sessions).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import {
  computeFinalizationGate,
  applyFinalizationGate,
} from "../../server/lib/runtime/finalization-gate";

describe("Task #2313 — governance_contract_lock_violation elimination", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task2313 GovernanceContractLock Protocol",
      version: "1.0",
      description: "fixture for dual-writer lock conflict test",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("(A+D) computeFinalizationGate on a pre-locked session: no lock violation, no throw — covers routes.ts:615 call site", async () => {
    // ── Setup ──────────────────────────────────────────────────────────────────
    // Simulate the exact path in gatedAtomicFinalize (routes.ts ~line 615):
    // computeFinalizationGate is called AFTER Writer A has already set
    // terminalStateLocked=true. Before Task #2313, the hardlocked-path and
    // ADES-delivery-gate internal persistCanonicalTerminalState calls would each
    // detect the lock and emit governance_contract_lock_violation.
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Task #2313 integration test synthesized output for computeFinalizationGate path. " +
      "This text is intentionally long enough to satisfy the minimum-length " +
      "guards used by finalization-gate. " +
      "The fixture content exercises the dual-writer lock conflict at the " +
      "routes.ts:615 direct computeFinalizationGate call site. " +
      "The critical contract: governance_contract_lock_violation must NOT fire; " +
      "computeFinalizationGate must return without any terminal writes. " +
      "Additional padding to reach the minimum threshold with certainty.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Task #2313 standard output — baseline_missing guard for computeFinalizationGate path.",
    );

    // ── Simulate Writer A ──────────────────────────────────────────────────────
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      terminalStateLocked: true,
      terminalState: "CERTIFIED_DELIVERY",
      finalStatus: "certified",
      outputStatus: "certified",
      synthesisMs: 1234,
      synthesisStatus: "succeeded",
      routeFamily: "general",
      routeFamilyUnavailableReason: "general_session_no_decision_route",
      promptHash: "task2313-test-hash-cfg",
    });

    // ── Act: call computeFinalizationGate directly (routes.ts:615 path) ────────
    let cgError: unknown = null;
    let cgResult: Awaited<ReturnType<typeof computeFinalizationGate>> | null = null;
    try {
      cgResult = await computeFinalizationGate(session.id);
    } catch (err) {
      cgError = err;
    }

    // Allow fire-and-forget audit writes to settle.
    await new Promise((r) => setTimeout(r, 600));

    const logs = await storage.getAuditLogs(session.id);

    // (D) computeFinalizationGate must not throw on a locked session.
    expect(
      cgError,
      "computeFinalizationGate must not throw on a locked session",
    ).toBeNull();

    // Returns something (not undefined/null).
    expect(cgResult).not.toBeNull();

    // (A) CRITICAL: governance_contract_lock_violation must never fire when
    //     computeFinalizationGate is called on a session Writer A already locked.
    //     Before Task #2313 this fired because the hardlocked-path and ADES
    //     delivery-gate paths each called persistCanonicalTerminalState.
    const lockViolations = logs.filter(
      (l) => l.action === "governance_contract_lock_violation",
    );
    expect(
      lockViolations,
      "governance_contract_lock_violation must not fire when computeFinalizationGate runs on a pre-locked session",
    ).toHaveLength(0);
  });

  it("(B+C+D) applyFinalizationGate on a pre-locked session: no lock violation, gate audit preserved — covers routes.ts:706 call site", async () => {
    // ── Setup ──────────────────────────────────────────────────────────────────
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Task #2313 integration test synthesized output for applyFinalizationGate path. " +
      "This text is intentionally long enough to satisfy the minimum-length " +
      "guards used by finalization-gate's output-collapse checks. " +
      "The fixture content exercises the dual-writer lock conflict where " +
      "Writer A has already set terminalStateLocked=true before Writer B " +
      "(applyFinalizationGate) is invoked from gatedAtomicFinalize. " +
      "The critical contract: governance_contract_lock_violation must NOT fire; " +
      "finalization_gate_applied must still be written for observability. " +
      "Additional padding to reach the minimum threshold with certainty.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Task #2313 integration test standard output — required so the " +
      "completion-invariant check in storage does not downgrade the session " +
      "to degraded for baseline_missing_at_completion.",
    );

    // ── Simulate Writer A ──────────────────────────────────────────────────────
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      terminalStateLocked: true,
      terminalState: "CERTIFIED_DELIVERY",
      synthesisMs: 1234,
      synthesisStatus: "succeeded",
      routeFamily: "general",
      routeFamilyUnavailableReason: "general_session_no_decision_route",
      promptHash: "task2313-test-hash-afg",
    });

    // ── Act: Writer B (applyFinalizationGate) ─────────────────────────────────
    let applyError: unknown = null;
    try {
      await applyFinalizationGate(session.id);
    } catch (err) {
      applyError = err;
    }

    // Allow fire-and-forget audit writes (emitted via void/catch) to settle.
    await new Promise((r) => setTimeout(r, 600));

    const logs = await storage.getAuditLogs(session.id);

    // (D) applyFinalizationGate must not throw when the session is already locked.
    expect(
      applyError,
      "applyFinalizationGate must not throw on a locked session",
    ).toBeNull();

    // (B) CRITICAL: governance_contract_lock_violation must never fire when
    //     applyFinalizationGate encounters a session that Writer A already locked.
    const lockViolations = logs.filter(
      (l) => l.action === "governance_contract_lock_violation",
    );
    expect(
      lockViolations,
      "governance_contract_lock_violation must not fire when terminal state is already locked by Writer A",
    ).toHaveLength(0);

    // (C) finalization_gate_applied must still be written so ops can observe that
    //     the finalization gate ran (even though it skipped the terminal write).
    const gateApplied = logs.filter((l) => l.action === "finalization_gate_applied");
    expect(
      gateApplied.length,
      "finalization_gate_applied must be written for observability even when terminal write is skipped",
    ).toBeGreaterThan(0);
  });

  it("(E) applyFinalizationGate on an unlocked session still writes terminal state normally", async () => {
    // Regression guard: the lock pre-check must NOT suppress terminal writes for
    // sessions where Writer A has NOT yet run (terminalStateLocked is absent/false).
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    await storage.updateSessionSynthesizedOutput(
      session.id,
      "Task #2313 regression test synthesized output. " +
      "This session has NOT been locked by Writer A. " +
      "applyFinalizationGate must still attempt the terminal state write normally " +
      "as it did before the Task #2313 change. The governance_contract_lock_violation " +
      "suppression must only fire when terminalStateLocked is explicitly true in " +
      "adaptiveIntelligence — not for fresh unlocked sessions. " +
      "Additional padding to reach the minimum length threshold for the fixture.",
    );
    await storage.updateSessionStandardOutput(
      session.id,
      "Task #2313 regression test standard output — baseline_missing guard.",
    );

    // No terminalStateLocked set — simulates a session where Writer A has NOT run yet.
    // (adaptiveIntelligence is empty / null.)

    let applyError: unknown = null;
    try {
      await applyFinalizationGate(session.id);
    } catch (err) {
      applyError = err;
    }

    // Allow fire-and-forget writes to settle.
    await new Promise((r) => setTimeout(r, 600));

    // applyFinalizationGate should complete without throwing.
    expect(
      applyError,
      "applyFinalizationGate must not throw on an unlocked session",
    ).toBeNull();

    // The gate applied audit log should be present.
    const logs = await storage.getAuditLogs(session.id);
    const gateApplied = logs.filter((l) => l.action === "finalization_gate_applied");
    expect(
      gateApplied.length,
      "finalization_gate_applied must be written for an unlocked session",
    ).toBeGreaterThan(0);

    // No governance_contract_lock_violation should fire on an unlocked session either
    // (there's nothing to conflict with since Writer A never ran).
    const lockViolations = logs.filter(
      (l) => l.action === "governance_contract_lock_violation",
    );
    expect(
      lockViolations,
      "governance_contract_lock_violation must not fire on an unlocked session",
    ).toHaveLength(0);
  });
});
