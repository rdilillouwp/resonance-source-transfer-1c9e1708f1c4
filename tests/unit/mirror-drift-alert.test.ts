// Task #1033 — pin the mirror-drift on-call alert helper.
//
// The helper composes an operator alert from a publication-state drift
// observation, dispatches via the shared sendOpsAlert pipeline, dedupes
// per (session, kind), records a dispatch audit row, and never throws.

import { describe, it, expect, beforeEach, vi } from "vitest";

import {
  dispatchMirrorDriftAlert,
  maybeDispatchMirrorDriftSpikeAlert,
  MIRROR_DRIFT_ALERT_AUDIT_ACTION,
  MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION,
  DEFAULT_MIRROR_DRIFT_SPIKE_THRESHOLD,
  __resetMirrorDriftAlertDedupForTests,
  __resetMirrorDriftSpikeAlertDedupForTests,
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
      // Disable piggy-back spike check by default so the existing first-hit
      // suite can assert on sendOpsAlert call counts without spike noise.
      // The spike alerter has its own dedicated suite below.
      spike: { skip: true },
    },
  };
}

beforeEach(() => {
  __resetMirrorDriftAlertDedupForTests();
  __resetMirrorDriftSpikeAlertDedupForTests();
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

// ---------------------------------------------------------------------------
// Task #1040 — spike alerter: pages on-call when a single session keeps
// tripping the mirror-drift guard after the first-hit page already fired.
// ---------------------------------------------------------------------------

function makeSpikeDeps(overrides?: {
  sendOpsAlert?: ReturnType<typeof vi.fn>;
  createAuditLog?: ReturnType<typeof vi.fn>;
  countRecentMirrorDriftsForSession?: ReturnType<typeof vi.fn>;
  dedupSet?: Set<string>;
  disabled?: boolean;
  threshold?: number;
  windowMs?: number;
  now?: () => number;
}) {
  const sendOpsAlert =
    overrides?.sendOpsAlert ??
    vi.fn().mockResolvedValue({ sent: true, email: "ops@example.com" });
  const createAuditLog =
    overrides?.createAuditLog ?? vi.fn().mockResolvedValue(undefined);
  const countRecentMirrorDriftsForSession =
    overrides?.countRecentMirrorDriftsForSession ??
    vi.fn().mockResolvedValue(0);
  return {
    sendOpsAlert,
    createAuditLog,
    countRecentMirrorDriftsForSession,
    deps: {
      sendOpsAlert,
      storage: { createAuditLog },
      countRecentMirrorDriftsForSession,
      dedupSet: overrides?.dedupSet ?? new Set<string>(),
      disabled: overrides?.disabled,
      threshold: overrides?.threshold,
      windowMs: overrides?.windowMs,
      now: overrides?.now,
    },
  };
}

describe("maybeDispatchMirrorDriftSpikeAlert", () => {
  it("does NOT dispatch when the recent count is at or below the threshold", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(25),
      threshold: 25,
    });
    const result = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 7 },
      deps,
    );
    expect(result.spiked).toBe(false);
    expect(result.dispatched).toBe(false);
    expect(result.recentCount).toBe(25);
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(createAuditLog).not.toHaveBeenCalled();
  });

  it("dispatches a spike alert and writes a spike audit row when the count exceeds the threshold", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(42),
      threshold: 25,
      windowMs: 60 * 60 * 1000,
    });
    const result = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 99, latestKind: "publication_state_view_drift_observed" },
      deps,
    );

    expect(result.spiked).toBe(true);
    expect(result.dispatched).toBe(true);
    expect(result.recentCount).toBe(42);
    expect(result.threshold).toBe(25);
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const opts = sendOpsAlert.mock.calls[0][0];
    expect(opts.subject).toContain("SPIKE");
    expect(opts.subject).toContain("session #99");
    expect(opts.subject).toContain("42 trips");
    expect(opts.textBody).toContain("Recent trips:     42");
    expect(opts.textBody).toContain("Threshold:        25");

    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.action).toBe(MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION);
    expect(row.sessionId).toBe(99);
    expect(row.details.dispatched).toBe(true);
    expect(row.details.recentCount).toBe(42);
    expect(row.details.threshold).toBe(25);
    expect(row.details.latestKind).toBe(
      "publication_state_view_drift_observed",
    );
  });

  it("dedupes per (sessionId, hour bucket) — repeat spikes within the same hour do not re-page", async () => {
    const fixedNow = 1_700_000_000_000; // arbitrary fixed wall-clock
    const { sendOpsAlert, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(100),
      threshold: 25,
      now: () => fixedNow,
    });
    const r1 = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 5 },
      deps,
    );
    const r2 = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 5 },
      deps,
    );
    expect(r1.dispatched).toBe(true);
    expect(r2.dispatched).toBe(false);
    expect(r2.deduped).toBe(true);
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
  });

  it("re-pages when the hour bucket rolls over and the spike persists", async () => {
    let now = 1_700_000_000_000;
    const { sendOpsAlert, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(100),
      threshold: 25,
      now: () => now,
    });
    await maybeDispatchMirrorDriftSpikeAlert({ sessionId: 8 }, deps);
    now += 60 * 60 * 1000 + 1; // advance one hour and a millisecond
    await maybeDispatchMirrorDriftSpikeAlert({ sessionId: 8 }, deps);
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
  });

  it("respects the disabled kill switch — no dispatch but still writes a suppressed audit row", async () => {
    const { sendOpsAlert, createAuditLog, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(100),
      threshold: 25,
      disabled: true,
    });
    const result = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 12 },
      deps,
    );
    expect(result.spiked).toBe(true);
    expect(result.dispatched).toBe(false);
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0][0];
    expect(row.action).toBe(MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION);
    expect(row.details.dispatched).toBe(false);
    expect(row.details.reason).toMatch(/disabled/i);
  });

  it("absorbs counter-query failures without throwing", async () => {
    const { sendOpsAlert, deps } = makeSpikeDeps({
      countRecentMirrorDriftsForSession: vi
        .fn()
        .mockRejectedValue(new Error("db unreachable")),
      threshold: 25,
    });
    const result = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 3 },
      deps,
    );
    expect(result.spiked).toBe(false);
    expect(result.dispatched).toBe(false);
    expect(result.reason).toMatch(/count query failed/i);
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("absorbs sendOpsAlert failures and records the failure in the audit row", async () => {
    const sendOpsAlert = vi.fn().mockRejectedValue(new Error("smtp boom"));
    const { createAuditLog, deps } = makeSpikeDeps({
      sendOpsAlert,
      countRecentMirrorDriftsForSession: vi.fn().mockResolvedValue(100),
      threshold: 25,
    });
    const result = await maybeDispatchMirrorDriftSpikeAlert(
      { sessionId: 4 },
      deps,
    );
    expect(result.spiked).toBe(true);
    expect(result.dispatched).toBe(false);
    expect(result.reason).toContain("smtp boom");
    const row = createAuditLog.mock.calls[0][0];
    expect(row.details.dispatched).toBe(false);
    expect(row.details.reason).toContain("smtp boom");
  });

  it("uses the documented default threshold (25 trips) when no override is provided", () => {
    expect(DEFAULT_MIRROR_DRIFT_SPIKE_THRESHOLD).toBe(25);
  });
});

describe("dispatchMirrorDriftAlert piggy-backed spike check", () => {
  it("runs the spike check after dispatching the first-hit alert and pages again on spike", async () => {
    const sendOpsAlert = vi
      .fn()
      .mockResolvedValue({ sent: true, email: "ops@example.com" });
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    const countRecentMirrorDriftsForSession = vi
      .fn()
      .mockResolvedValue(100);
    const deps = {
      sendOpsAlert,
      storage: { createAuditLog },
      dedupSet: new Set<string>(),
      spike: {
        countRecentMirrorDriftsForSession,
        dedupSet: new Set<string>(),
        threshold: 25,
      },
    };

    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 77,
        kind: "publication_state_mirror_drift_blocked",
        columnPublicationState: "certified",
        mirrorPublicationState: "withheld",
      },
      deps,
    );

    expect(result.dispatched).toBe(true);
    // One first-hit page + one spike page.
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
    const subjects = sendOpsAlert.mock.calls.map(
      (c) => (c[0] as { subject: string }).subject,
    );
    expect(subjects.some((s) => s.includes("publication-state drift detected"))).toBe(true);
    expect(subjects.some((s) => s.includes("SPIKE"))).toBe(true);

    const auditActions = createAuditLog.mock.calls.map(
      (c) => (c[0] as { action: string }).action,
    );
    expect(auditActions).toContain(MIRROR_DRIFT_ALERT_AUDIT_ACTION);
    expect(auditActions).toContain(MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION);
  });

  it("still runs the spike check on the deduped no-op path so persistent drift pages on-call", async () => {
    const sendOpsAlert = vi
      .fn()
      .mockResolvedValue({ sent: true, email: "ops@example.com" });
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    // Counter returns below-threshold for the first call (so the first-hit
    // alert fires alone) and above-threshold for the second call (a later
    // dedup'd repeat that should still page on-call via the spike path).
    const countRecentMirrorDriftsForSession = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(100);
    const sharedDriftDedup = new Set<string>();
    const sharedSpikeDedup = new Set<string>();
    const deps = {
      sendOpsAlert,
      storage: { createAuditLog },
      dedupSet: sharedDriftDedup,
      spike: {
        countRecentMirrorDriftsForSession,
        dedupSet: sharedSpikeDedup,
        threshold: 25,
      },
    };

    await dispatchMirrorDriftAlert(
      {
        sessionId: 88,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
      deps,
    );
    const second = await dispatchMirrorDriftAlert(
      {
        sessionId: 88,
        kind: "publication_state_view_drift_observed",
        columnPublicationState: "certified",
        mirrorPublicationState: "advisory",
      },
      deps,
    );

    expect(second.deduped).toBe(true);
    // First-hit page (call 1) + spike page on the deduped repeat (call 2).
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
    const subjects = sendOpsAlert.mock.calls.map(
      (c) => (c[0] as { subject: string }).subject,
    );
    expect(subjects[1]).toContain("SPIKE");
    expect(subjects[1]).toContain("session #88");
  });

  it("still runs the spike check when first-hit alerts are disabled — kill-switches are independent", async () => {
    const sendOpsAlert = vi
      .fn()
      .mockResolvedValue({ sent: true, email: "ops@example.com" });
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    const countRecentMirrorDriftsForSession = vi
      .fn()
      .mockResolvedValue(100);
    const deps = {
      sendOpsAlert,
      storage: { createAuditLog },
      dedupSet: new Set<string>(),
      // First-hit kill-switch ON — but spike kill-switch is independent and
      // remains OFF, so the spike alert must still fire on a sustained spike.
      disabled: true,
      spike: {
        countRecentMirrorDriftsForSession,
        dedupSet: new Set<string>(),
        threshold: 25,
        disabled: false,
      },
    };

    const result = await dispatchMirrorDriftAlert(
      {
        sessionId: 101,
        kind: "publication_state_mirror_drift_blocked",
        columnPublicationState: "certified",
        mirrorPublicationState: "withheld",
      },
      deps,
    );

    // First-hit page suppressed by its kill switch...
    expect(result.dispatched).toBe(false);
    expect(result.reason).toMatch(/disabled/i);
    // ...but the spike page still goes out (1 call total: the spike).
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const opts = sendOpsAlert.mock.calls[0][0] as { subject: string };
    expect(opts.subject).toContain("SPIKE");
    expect(opts.subject).toContain("session #101");

    const auditActions = createAuditLog.mock.calls.map(
      (c) => (c[0] as { action: string }).action,
    );
    // First-hit suppressed-audit row + spike dispatched-audit row.
    expect(auditActions).toContain(MIRROR_DRIFT_ALERT_AUDIT_ACTION);
    expect(auditActions).toContain(MIRROR_DRIFT_SPIKE_ALERT_AUDIT_ACTION);
  });
});
