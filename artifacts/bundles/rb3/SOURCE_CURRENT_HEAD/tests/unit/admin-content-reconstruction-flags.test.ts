/**
 * Task #1244 — admin observability flags on `/api/admin/sessions/:id/content`.
 *
 * The admin endpoint reconstructs `finalOutput` from one of two sources:
 *   (a) `session.synthesizedOutput` — the persisted runtime candidate
 *   (b) `audit_logs[phase_passed]` — a viewing-time reconstruction
 *
 * Mis-classifying (b) as (a) is exactly what made the original Task #1238
 * pinpoint investigation misdiagnose session 138's withhold as "candidate
 * stored but resolver only checks synthesizedOutput". The two booleans
 * `auditLogReconstruction` and `runtimeCandidate` make the branch
 * unambiguous to any downstream viewer.
 *
 * This unit test does not boot Express; it asserts the branch logic with
 * the same shape the route handler computes inline.
 */

import { describe, test, expect } from "vitest";

interface SessionShape {
  synthesizedOutput?: string | null;
  phaseRoute?: string[] | null;
}
interface AuditLogShape {
  action: string;
  output: string | null;
  details?: { phaseId?: string } | null;
  createdAt: string;
}

function deriveAdminContentFlags(
  session: SessionShape | null,
  logs: AuditLogShape[],
): { auditLogReconstruction: boolean; runtimeCandidate: boolean; finalOutput: string | null } {
  const passedLogs = logs.filter(
    (l) => l.action === "phase_passed" && !!l.output,
  );
  let finalOutput: string | null = null;
  let auditLogReconstruction = false;
  let runtimeCandidate = false;

  if (session?.synthesizedOutput) {
    finalOutput = session.synthesizedOutput;
    runtimeCandidate = true;
    auditLogReconstruction = false;
  } else if (passedLogs.length > 0) {
    if (session?.phaseRoute && session.phaseRoute.length > 0) {
      const routeIndexMap = new Map(
        session.phaseRoute.map((pid, idx) => [pid, idx] as const),
      );
      const sortedByRoute = passedLogs
        .filter((l) => l.details?.phaseId && routeIndexMap.has(l.details.phaseId))
        .sort(
          (a, b) =>
            (routeIndexMap.get(a.details?.phaseId ?? "") ?? 0)
            - (routeIndexMap.get(b.details?.phaseId ?? "") ?? 0),
        );
      finalOutput = sortedByRoute.length > 0
        ? sortedByRoute[sortedByRoute.length - 1].output
        : passedLogs[0].output;
    } else {
      const sortedByTime = [...passedLogs].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
      finalOutput = sortedByTime[sortedByTime.length - 1].output;
    }
    auditLogReconstruction = true;
    runtimeCandidate = false;
  }

  return { auditLogReconstruction, runtimeCandidate, finalOutput };
}

describe("Task #1244 — admin /content reconstruction flags", () => {
  test("session.synthesizedOutput present → runtimeCandidate=true, auditLogReconstruction=false", () => {
    const session: SessionShape = {
      synthesizedOutput: "A persisted runtime synthesizer body.",
      phaseRoute: ["P1", "P2", "P3"],
    };
    const logs: AuditLogShape[] = [
      {
        action: "phase_passed",
        output: "Different audit-log body.",
        details: { phaseId: "P3" },
        createdAt: new Date().toISOString(),
      },
    ];
    const flags = deriveAdminContentFlags(session, logs);
    expect(flags.runtimeCandidate).toBe(true);
    expect(flags.auditLogReconstruction).toBe(false);
    expect(flags.finalOutput).toBe("A persisted runtime synthesizer body.");
  });

  test("synth empty + passedLogs → auditLogReconstruction=true, runtimeCandidate=false", () => {
    const session: SessionShape = {
      synthesizedOutput: null,
      phaseRoute: ["P1", "P2", "P3"],
    };
    const logs: AuditLogShape[] = [
      {
        action: "phase_passed",
        output: "P1 body",
        details: { phaseId: "P1" },
        createdAt: "2026-05-01T10:00:00Z",
      },
      {
        action: "phase_passed",
        output: "P3 body",
        details: { phaseId: "P3" },
        createdAt: "2026-05-01T10:02:00Z",
      },
    ];
    const flags = deriveAdminContentFlags(session, logs);
    expect(flags.runtimeCandidate).toBe(false);
    expect(flags.auditLogReconstruction).toBe(true);
    expect(flags.finalOutput).toBe("P3 body");
  });

  test("synth empty + no passedLogs → both flags false, finalOutput null", () => {
    const session: SessionShape = {
      synthesizedOutput: null,
      phaseRoute: ["P1"],
    };
    const flags = deriveAdminContentFlags(session, []);
    expect(flags.runtimeCandidate).toBe(false);
    expect(flags.auditLogReconstruction).toBe(false);
    expect(flags.finalOutput).toBeNull();
  });

  test("synth empty + passedLogs without phaseRoute → time-sort fallback, reconstruction flag set", () => {
    const session: SessionShape = {
      synthesizedOutput: null,
      phaseRoute: null,
    };
    const logs: AuditLogShape[] = [
      {
        action: "phase_passed",
        output: "older",
        details: null,
        createdAt: "2026-05-01T09:00:00Z",
      },
      {
        action: "phase_passed",
        output: "newer",
        details: null,
        createdAt: "2026-05-01T10:00:00Z",
      },
    ];
    const flags = deriveAdminContentFlags(session, logs);
    expect(flags.runtimeCandidate).toBe(false);
    expect(flags.auditLogReconstruction).toBe(true);
    expect(flags.finalOutput).toBe("newer");
  });
});
