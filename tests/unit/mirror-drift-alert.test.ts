// Task #1033 — pin the mirror-drift on-call alert helper.
//
// The helper composes an operator alert from a publication-state drift
// observation, dispatches via the shared sendOpsAlert pipeline, dedupes
// per (session, kind), records a dispatch audit row, and never throws.

import { describe, it, expect, beforeEach, vi } from "vitest";

import {
  dispatchMirrorDriftAlert,
  MIRROR_DRIFT_ALERT_AUDIT_ACTION,
  __resetMirrorDriftAlertDedupForTests,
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

beforeEach(() => {
  __resetMirrorDriftAlertDedupForTests();
});

describe("dispatchMirrorDriftAlert", () => {
  it("dispatches an alert and records an audit row including the diff", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeDeps();
    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 42,
        kind: "publication_state_mirror_drift_blocked",
        columnPublicationState: "certified",
        mirrorPublicationState: "withheld",
        extra: { mode: "column_mismatch" },
      },
      deps,
    );

    expect(result.dispatched).toBe(true);
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const opts = sendOpsAlert.mock.calls[0][0];
    expect(opts.subject).toContain("session #42");
    expect(opts.textBody).toContain("Session ID:  42");
    expect(opts.textBody).toContain("Column publication_state: certified");
    expect(opts.textBody).toContain("Mirror publication_state: withheld");
    expect(opts.textBody).toContain("publication_state_mirror_drift_blocked");

    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.action).toBe(MIRROR_DRIFT_ALERT_AUDIT_ACTION);
    expect(row.sessionId).toBe(42);
    expect(row.details.dispatched).toBe(true);
    expect(row.details.sourceAuditCode).toBe("publication_state_mirror_drift_blocked");
    expect(row.details.columnPublicationState).toBe("certified");
    expect(row.details.mirrorPublicationState).toBe("withheld");
    expect(row.details.extra).toEqual({ mode: "column_mismatch" });
  });

  it("dedupes per (sessionId, kind) within the process", async () => {
    const { sendOpsAlert, deps } = makeDeps();
    await dispatchMirrorDriftAlert(
      {
        sessionId: 7,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
      deps,
    );
    const second = await dispatchMirrorDriftAlert(
      {
        sessionId: 7,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
      deps,
    );

    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    expect(second.dispatched).toBe(false);
    expect(second.deduped).toBe(true);
  });

  it("dedupes per kind independently — same session, different kind still pages", async () => {
    const { sendOpsAlert, deps } = makeDeps();
    await dispatchMirrorDriftAlert(
      {
        sessionId: 11,
        kind: "publication_state_mirror_drift_blocked",
        columnPublicationState: "certified",
        mirrorPublicationState: "withheld",
      },
      deps,
    );
    await dispatchMirrorDriftAlert(
      {
        sessionId: 11,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
      deps,
    );
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
  });

  it("respects the disabled flag — no dispatch but still audits", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeDeps({ disabled: true });
    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 9,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "advisory",
        mirrorPublicationState: "certified",
      },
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
    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 5,
        kind: "publication_state_mirror_drift_blocked",
        columnPublicationState: "certified",
        mirrorPublicationState: "withheld",
      },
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
    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 13,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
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
      dispatchMirrorDriftAlert(
        {
          sessionId: 21,
          kind: "publication_state_mirror_drift_blocked",
          columnPublicationState: "certified",
          mirrorPublicationState: "withheld",
        },
        deps,
      ),
    ).resolves.toBeDefined();
  });
});
