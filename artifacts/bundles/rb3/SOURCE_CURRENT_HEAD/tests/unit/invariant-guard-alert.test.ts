// Task #1036 — pin the generalized invariant-guard on-call alert helper.
//
// dispatchInvariantGuardAlert is the sibling of dispatchMirrorDriftAlert that
// any "invariant guard tripped" audit code can opt in to. It composes an
// operator alert from the kind/diff/description triple, dispatches via the
// shared sendOpsAlert pipeline, dedupes per (session, kind), records an
// `invariant_guard_alert_dispatched` audit row, and never throws.

import { describe, it, expect, beforeEach, vi } from "vitest";

import {
  dispatchInvariantGuardAlert,
  INVARIANT_GUARD_ALERT_AUDIT_ACTION,
  __resetInvariantGuardAlertDedupForTests,
} from "../../server/lib/alerts/mirror-drift-alert";

function makeDeps(overrides?: {
  sendOpsAlert?: ReturnType<typeof vi.fn>;
  createAuditLog?: ReturnType<typeof vi.fn>;
  dedupSet?: Set<string>;
  disabled?: boolean;
}) {
  const sendOpsAlert =
    overrides?.sendOpsAlert ??
    vi.fn().mockResolvedValue({ sent: true, email: "ops@example.com" });
  const createAuditLog =
    overrides?.createAuditLog ?? vi.fn().mockResolvedValue(undefined);
  return {
    sendOpsAlert,
    createAuditLog,
    deps: {
      sendOpsAlert,
      storage: { createAuditLog },
      dedupSet: overrides?.dedupSet ?? new Set<string>(),
      disabled: overrides?.disabled,
    },
  };
}

const COVERAGE_INPUT = {
  sessionId: 101,
  kind: "coverage_overwrite_attempted",
  shortLabel: "executionCoverage overwrite rejected",
  description: "A divergent coverage payload was rejected.",
  consequence: "Canonical record preserved; upstream regression suspected.",
  runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
  diff: [
    { label: "Existing executionCoverage", value: '{"r":0.5}' },
    { label: "Rejected attempt",           value: '{"r":1.0}' },
  ],
  taskId: 1022,
  extra: { source: "test" },
} as const;

beforeEach(() => {
  __resetInvariantGuardAlertDedupForTests();
});

describe("dispatchInvariantGuardAlert", () => {
  it("dispatches an alert and records an audit row including the diff and source code", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeDeps();
    const result = await dispatchInvariantGuardAlert({ ...COVERAGE_INPUT }, deps);

    expect(result.dispatched).toBe(true);
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const opts = sendOpsAlert.mock.calls[0][0];
    expect(opts.subject).toContain("invariant guard tripped");
    expect(opts.subject).toContain("session #101");
    expect(opts.subject).toContain("executionCoverage overwrite rejected");
    expect(opts.textBody).toContain("Audit code:  coverage_overwrite_attempted");
    expect(opts.textBody).toContain("Session ID:  101");
    expect(opts.textBody).toContain("Existing executionCoverage:");
    expect(opts.textBody).toContain("Rejected attempt:");
    expect(opts.textBody).toContain("Runbook: docs/runbooks/publication-state-mirror-drift.md");

    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.action).toBe(INVARIANT_GUARD_ALERT_AUDIT_ACTION);
    expect(row.sessionId).toBe(101);
    expect(row.details.dispatched).toBe(true);
    expect(row.details.sourceAuditCode).toBe("coverage_overwrite_attempted");
    expect(row.details.task).toBe(1022);
    expect(row.details.extra).toEqual({ source: "test" });
    expect(row.details.diff).toEqual(COVERAGE_INPUT.diff);
  });

  it("dedupes per (sessionId, kind) within the process", async () => {
    const { sendOpsAlert, deps } = makeDeps();
    await dispatchInvariantGuardAlert({ ...COVERAGE_INPUT }, deps);
    const second = await dispatchInvariantGuardAlert({ ...COVERAGE_INPUT }, deps);

    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    expect(second.dispatched).toBe(false);
    expect(second.deduped).toBe(true);
  });

  it("dedupes per kind independently — same session, different kind still pages", async () => {
    const { sendOpsAlert, deps } = makeDeps();
    await dispatchInvariantGuardAlert(
      { ...COVERAGE_INPUT, sessionId: 55 },
      deps,
    );
    await dispatchInvariantGuardAlert(
      {
        ...COVERAGE_INPUT,
        sessionId: 55,
        kind: "route_lock_violation_attempted",
        shortLabel: "lockedRouteFamily mutation rejected",
        diff: [
          { label: "Existing locked routeFamily", value: "decision_ethics_tradeoff" },
          { label: "Rejected attempt",            value: "general" },
        ],
        taskId: 607,
      },
      deps,
    );
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
  });

  it("respects the disabled flag — no dispatch but still audits", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeDeps({ disabled: true });
    const result = await dispatchInvariantGuardAlert(
      { ...COVERAGE_INPUT, sessionId: 9 },
      deps,
    );
    expect(result.dispatched).toBe(false);
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.details.dispatched).toBe(false);
    expect(row.details.reason).toMatch(/disabled/i);
  });

  it("records dispatch failure when sendOpsAlert rejects (and never throws)", async () => {
    const sendOpsAlert = vi.fn().mockRejectedValue(new Error("smtp boom"));
    const { createAuditLog, deps } = makeDeps({ sendOpsAlert });
    const result = await dispatchInvariantGuardAlert(
      { ...COVERAGE_INPUT, sessionId: 5 },
      deps,
    );
    expect(result.dispatched).toBe(false);
    expect(result.reason).toContain("smtp boom");
    const row = createAuditLog.mock.calls[0][0];
    expect(row.details.dispatched).toBe(false);
    expect(row.details.reason).toContain("smtp boom");
  });

  it("records sent:false when no recipient is configured", async () => {
    const sendOpsAlert = vi.fn().mockResolvedValue({
      sent: false,
      reason: "No operator alert recipient configured",
    });
    const { createAuditLog, deps } = makeDeps({ sendOpsAlert });
    const result = await dispatchInvariantGuardAlert(
      { ...COVERAGE_INPUT, sessionId: 13 },
      deps,
    );
    expect(result.dispatched).toBe(false);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.details.dispatched).toBe(false);
    expect(row.details.reason).toMatch(/recipient/i);
  });

  it("does not throw when the audit-row write fails", async () => {
    const createAuditLog = vi.fn().mockRejectedValue(new Error("db down"));
    const { deps } = makeDeps({ createAuditLog });
    await expect(
      dispatchInvariantGuardAlert({ ...COVERAGE_INPUT, sessionId: 21 }, deps),
    ).resolves.toBeDefined();
  });

  it("renders <null> for null diff values without throwing", async () => {
    const { sendOpsAlert, deps } = makeDeps();
    await dispatchInvariantGuardAlert(
      {
        ...COVERAGE_INPUT,
        sessionId: 77,
        diff: [
          { label: "Existing", value: null },
          { label: "Rejected", value: "x" },
        ],
      },
      deps,
    );
    const opts = sendOpsAlert.mock.calls[0][0];
    expect(opts.textBody).toContain("Existing: <null>");
    expect(opts.textBody).toContain("Rejected: x");
  });
});
