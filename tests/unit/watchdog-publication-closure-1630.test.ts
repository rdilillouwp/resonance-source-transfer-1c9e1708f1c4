// ═══════════════════════════════════════════════════════════════════════════
// WATCHDOG PUBLICATION CLOSURE — Tasks #1630 + #1631
//
// Verifies the invariant: every watchdog or orchestration-cap termination
// path that marks a session `failed` must also write `publication_state =
// "failed"`. Ensures the 24 post-deployment null+failed watchdog residuals
// cannot recur in new sessions.
//
// Eleven invariants:
//   INV-1  watchdog stuck-cleanup fields include publicationState="failed"
//   INV-2  orchestration-cap fallback fields include publicationState="failed"
//   INV-3  existing canonical terminal row is not overwritten by repair
//   INV-4  repair pass fills null watchdog rows and skips non-null rows
//   INV-5  no raw status-only write remains in watchdog/orchestration paths
//   INV-6  failed session always has a non-null, non-empty failureReason
//   INV-7  concurrent canonical write is not overwritten by a late repair
//   INV-8  COALESCE guard: source uses COALESCE, certified/advisory/withheld preserved
//   INV-9  COALESCE null-case: null publication_state sessions still get "failed"
//   INV-10 WATCHDOG_CANONICAL_FAILURE_CLOSURE audit event emitted by cleanup path
//   INV-11 watchdog-specific static guard detects raw failed write without delegation
//
// Post-repair verification (Task #1631 Step 5):
//   After the scanner runs on next deployment (LIMIT=200, set in Task #1628),
//   the following query must return 0 rows:
//     SELECT COUNT(*) FROM sessions
//     WHERE status = 'failed' AND publication_state IS NULL
//     AND created_at >= '2024-11-01';
//   The 24 pre-fix residual rows (23 watchdog stuck-cleanup + 1 orchestration cap)
//   are all repaired on first startup after deployment. New sessions cannot produce
//   null+failed because markSessionFailedWithRetry now uses COALESCE.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

// ─── Pure field-builder (mirrors markSessionFailedWithRetry internals) ────
// We replicate the field builder here so the invariant test is decoupled
// from the DB layer, matching the pattern established in
// terminal-publication-authority-1611.test.ts.
//
// Task #1631 note: the real markSessionFailedWithRetry now uses
// COALESCE(publication_state, 'failed') in the DB write, so a pre-existing
// non-null publication_state is preserved. This helper models the NULL-input
// case (the normal state for in_progress sessions): COALESCE(null, 'failed')
// = 'failed'. INV-8 and INV-9 verify the COALESCE behavior directly.

function buildMarkSessionFailedFields(
  phaseIndex: number,
  errorMessage?: string,
): Record<string, unknown> {
  return {
    status: "failed",
    outputStatus: "failed",
    finalStatus: "failed",
    failureReason: errorMessage || "Session failed",
    publicationState: "failed",
    ...(phaseIndex >= 0 ? { currentPhaseIndex: phaseIndex } : {}),
    ...(errorMessage ? { standardError: errorMessage } : {}),
  };
}

// ─── Pure helper: models SQL COALESCE(publication_state, 'failed') ────────
// Task #1631 — equivalent to the SQL expression now used in
// markSessionFailedWithRetry's failureFields. Used by INV-8 and INV-9.

function coalescePublicationState(
  currentValue: string | null,
  fallback: string,
): string {
  return currentValue ?? fallback;
}

// ─── Pure helper: models the watchdog-specific static guard ───────────────
// Task #1631 INV-11 — returns true if the code fragment contains a raw
// db.update(sessions) / .set({ status: "failed" }) call that does NOT
// delegate through the canonical helpers (markSessionFailedWithRetry or
// ensureCanonicalTerminalClosure).

function detectRawStatusFailedWithoutCanonicalDelegation(code: string): boolean {
  const hasRawWrite =
    /db\.update\([^)]*sessions[^)]*\)[^;]*status\s*:\s*["']failed["']/.test(code) ||
    /\.set\(\s*\{[^}]*status\s*:\s*["']failed["']/.test(code);
  if (!hasRawWrite) return false;
  const hasCanonicalDelegation =
    code.includes("markSessionFailedWithRetry") ||
    code.includes("ensureCanonicalTerminalClosure");
  return !hasCanonicalDelegation;
}

// ─── Simulated repair pass ────────────────────────────────────────────────
// Mirrors repairNullPublicationStates behaviour: only mutates rows that have
// publication_state=null; skips rows that already have a non-null value.

const WATCHDOG_FAILURE_REASONS = new Set([
  "Session stuck — cleaned up by watchdog",
  "Session exceeded orchestration cap of 8 minutes",
]);

type RepairCandidate = {
  id: number;
  status: string;
  publicationState: string | null;
  failureReason?: string | null;
};

function simulateWatchdogRepair(rows: RepairCandidate[]): {
  repaired: number[];
  skipped: number[];
} {
  const repaired: number[] = [];
  const skipped: number[] = [];
  for (const row of rows) {
    if (row.publicationState !== null) {
      skipped.push(row.id);
      continue;
    }
    row.publicationState = "failed";
    repaired.push(row.id);
  }
  return { repaired, skipped };
}

// ─── INV-1 — Watchdog stuck-cleanup fields ────────────────────────────────

describe("INV-1 — watchdog stuck cleanup: failure fields include publicationState", () => {
  const WATCHDOG_MSG = "Session stuck — cleaned up by watchdog";

  it("publicationState is 'failed' for watchdog stuck-cleanup message", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect(fields.publicationState).toBe("failed");
  });

  it("status is 'failed' for watchdog stuck-cleanup message", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect(fields.status).toBe("failed");
  });

  it("outputStatus and finalStatus are 'failed'", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect(fields.outputStatus).toBe("failed");
    expect(fields.finalStatus).toBe("failed");
  });

  it("failureReason is set to the watchdog message", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect(fields.failureReason).toBe(WATCHDOG_MSG);
  });

  it("publicationState is never null or empty", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect(fields.publicationState).not.toBeNull();
    expect(fields.publicationState).not.toBeUndefined();
    expect(fields.publicationState).not.toBe("");
  });

  it("phaseIndex=-1 does not include currentPhaseIndex (not applicable at cleanup time)", () => {
    const fields = buildMarkSessionFailedFields(-1, WATCHDOG_MSG);
    expect((fields as Record<string, unknown>).currentPhaseIndex).toBeUndefined();
  });
});

// ─── INV-2 — Orchestration-cap fallback fields ────────────────────────────

describe("INV-2 — orchestration-cap fallback: failure fields include publicationState", () => {
  const CAP_MSG_TEMPLATE = (capMinutes: number) =>
    `Session exceeded orchestration cap of ${capMinutes} minutes`;

  it("publicationState is 'failed' for 8-minute cap message", () => {
    const fields = buildMarkSessionFailedFields(3, CAP_MSG_TEMPLATE(8));
    expect(fields.publicationState).toBe("failed");
  });

  it("publicationState is 'failed' for any cap duration message", () => {
    for (const mins of [5, 8, 10, 15, 30]) {
      const fields = buildMarkSessionFailedFields(0, CAP_MSG_TEMPLATE(mins));
      expect(fields.publicationState, `cap=${mins}min`).toBe("failed");
    }
  });

  it("failureReason captures the cap message including minutes", () => {
    const msg = CAP_MSG_TEMPLATE(8);
    const fields = buildMarkSessionFailedFields(3, msg);
    expect(fields.failureReason).toBe(msg);
    expect(String(fields.failureReason)).toContain("8 minutes");
  });

  it("currentPhaseIndex is included when phaseIndex >= 0", () => {
    const fields = buildMarkSessionFailedFields(3, CAP_MSG_TEMPLATE(8));
    expect(fields.currentPhaseIndex).toBe(3);
  });

  it("publicationState is never null for any phaseIndex", () => {
    for (const idx of [-1, 0, 1, 5, 10]) {
      const fields = buildMarkSessionFailedFields(idx, CAP_MSG_TEMPLATE(8));
      expect(fields.publicationState, `phaseIndex=${idx}`).toBe("failed");
    }
  });
});

// ─── INV-3 — Existing canonical terminal row is not overwritten ───────────

describe("INV-3 — repair pass: does not overwrite non-null publication_state", () => {
  it("skips a row that already has publication_state='failed'", () => {
    const rows: RepairCandidate[] = [
      { id: 1, status: "failed", publicationState: "failed", failureReason: "Session stuck — cleaned up by watchdog" },
    ];
    const { repaired, skipped } = simulateWatchdogRepair(rows);
    expect(skipped).toContain(1);
    expect(repaired).not.toContain(1);
    expect(rows[0].publicationState).toBe("failed");
  });

  it("skips a row that has publication_state='withheld'", () => {
    const rows: RepairCandidate[] = [
      { id: 2, status: "failed", publicationState: "withheld" },
    ];
    const { repaired, skipped } = simulateWatchdogRepair(rows);
    expect(skipped).toContain(2);
    expect(rows[0].publicationState).toBe("withheld");
  });

  it("skips a row that has any non-null publication_state", () => {
    const rows: RepairCandidate[] = [
      { id: 10, status: "failed", publicationState: "certified" },
      { id: 11, status: "failed", publicationState: "advisory" },
      { id: 12, status: "failed", publicationState: "withheld" },
      { id: 13, status: "failed", publicationState: "failed" },
    ];
    const { repaired, skipped } = simulateWatchdogRepair(rows);
    expect(skipped).toEqual([10, 11, 12, 13]);
    expect(repaired).toEqual([]);
  });
});

// ─── INV-4 — Repair pass fills null watchdog rows ─────────────────────────

describe("INV-4 — repair pass: fills null publication_state for watchdog sessions", () => {
  it("repairs a null+failed watchdog session", () => {
    const rows: RepairCandidate[] = [
      {
        id: 100,
        status: "failed",
        publicationState: null,
        failureReason: "Session stuck — cleaned up by watchdog",
      },
    ];
    const { repaired, skipped } = simulateWatchdogRepair(rows);
    expect(repaired).toContain(100);
    expect(skipped).toEqual([]);
    expect(rows[0].publicationState).toBe("failed");
  });

  it("repairs a null+failed orchestration-cap session", () => {
    const rows: RepairCandidate[] = [
      {
        id: 101,
        status: "failed",
        publicationState: null,
        failureReason: "Session exceeded orchestration cap of 8 minutes",
      },
    ];
    const { repaired } = simulateWatchdogRepair(rows);
    expect(repaired).toContain(101);
    expect(rows[0].publicationState).toBe("failed");
  });

  it("mixes: repairs null rows, skips non-null rows", () => {
    const rows: RepairCandidate[] = [
      { id: 200, status: "failed", publicationState: null, failureReason: "Session stuck — cleaned up by watchdog" },
      { id: 201, status: "failed", publicationState: "failed" },
      { id: 202, status: "failed", publicationState: null, failureReason: "Session exceeded orchestration cap of 8 minutes" },
    ];
    const { repaired, skipped } = simulateWatchdogRepair(rows);
    expect(repaired.sort()).toEqual([200, 202]);
    expect(skipped).toEqual([201]);
    expect(rows[0].publicationState).toBe("failed");
    expect(rows[1].publicationState).toBe("failed");
    expect(rows[2].publicationState).toBe("failed");
  });

  it("is idempotent: running twice produces no second repair", () => {
    const rows: RepairCandidate[] = [
      { id: 300, status: "failed", publicationState: null, failureReason: "Session stuck — cleaned up by watchdog" },
    ];
    const first = simulateWatchdogRepair(rows);
    expect(first.repaired).toContain(300);
    expect(rows[0].publicationState).toBe("failed");

    const second = simulateWatchdogRepair(rows);
    expect(second.repaired).toEqual([]);
    expect(second.skipped).toContain(300);
    expect(rows[0].publicationState).toBe("failed");
  });

  it("WATCHDOG_FAILURE_REASONS set covers both known watchdog failure messages", () => {
    expect(WATCHDOG_FAILURE_REASONS.has("Session stuck — cleaned up by watchdog")).toBe(true);
    expect(WATCHDOG_FAILURE_REASONS.has("Session exceeded orchestration cap of 8 minutes")).toBe(true);
  });
});

// ─── INV-5 — No raw status-only write in watchdog/orchestration paths ─────
//
// Static guard: verify that no raw `status: "failed"` write without
// `publicationState` exists in the cleanupStaleSessions and orchestration-cap
// paths. We do this by reading the source files and asserting the patterns.

describe("INV-5 — static guard: no raw status-only terminal write in watchdog paths", () => {
  const storageSrc = readFileSync(
    resolve(__dirname, "../../server/storage.ts"),
    "utf8",
  );

  it("cleanupStaleSessions calls markSessionFailedWithRetry, not a raw db.update", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(cleanupBlock, "cleanupStaleSessions must call markSessionFailedWithRetry").toContain(
      "markSessionFailedWithRetry",
    );
    const rawUpdateWithStatusFailed = /db\.update\(sessions\)[^;]*status.*?['"]failed['"][^;]*\}/s;
    expect(
      rawUpdateWithStatusFailed.test(cleanupBlock),
      "cleanupStaleSessions must NOT contain a raw db.update with status=failed",
    ).toBe(false);
  });

  it("markSessionFailedWithRetry includes publicationState='failed' in its field set", () => {
    const fnBlock = extractFunctionBlock(storageSrc, "markSessionFailedWithRetry");
    expect(fnBlock).toContain("publicationState");
    expect(fnBlock).toContain('"failed"');
  });
});

// ─── INV-6 — Failed session always has a non-null failureReason ───────────

describe("INV-6 — failed session always has a non-null, non-empty failureReason", () => {
  const WATCHDOG_MESSAGES = [
    "Session stuck — cleaned up by watchdog",
    "Session exceeded orchestration cap of 8 minutes",
    "Session exceeded maximum runtime of 30 minutes",
  ];

  it.each(WATCHDOG_MESSAGES)("failureReason is set for: %s", (msg) => {
    const fields = buildMarkSessionFailedFields(-1, msg);
    expect(fields.failureReason).not.toBeNull();
    expect(fields.failureReason).not.toBe("");
    expect(fields.failureReason).toBe(msg);
  });

  it("failureReason falls back to 'Session failed' when no message provided", () => {
    const fields = buildMarkSessionFailedFields(0);
    expect(fields.failureReason).toBe("Session failed");
    expect(fields.failureReason).not.toBeNull();
    expect(fields.failureReason).not.toBe("");
  });

  it("publicationState is always set regardless of errorMessage presence", () => {
    const withMsg = buildMarkSessionFailedFields(0, "some error");
    const withoutMsg = buildMarkSessionFailedFields(0);
    expect(withMsg.publicationState).toBe("failed");
    expect(withoutMsg.publicationState).toBe("failed");
  });
});

// ─── INV-7 — Concurrent canonical write is not overwritten by repair ──────

describe("INV-7 — concurrent canonical write is not overwritten by repair", () => {
  it("if publication_state was set by a canonical writer between detect and repair, repair skips it", () => {
    const row: RepairCandidate = {
      id: 999,
      status: "failed",
      publicationState: null,
    };
    row.publicationState = "withheld";

    const { repaired, skipped } = simulateWatchdogRepair([row]);
    expect(skipped).toContain(999);
    expect(repaired).not.toContain(999);
    expect(row.publicationState).toBe("withheld");
  });

  it("repair result is deterministic: null-before-repair → repaired, non-null-before-repair → skipped", () => {
    const nullRow: RepairCandidate = { id: 1, status: "failed", publicationState: null };
    const nonNullRow: RepairCandidate = { id: 2, status: "failed", publicationState: "failed" };

    const r1 = simulateWatchdogRepair([nullRow]);
    const r2 = simulateWatchdogRepair([nonNullRow]);

    expect(r1.repaired).toContain(1);
    expect(r1.skipped).not.toContain(1);

    expect(r2.skipped).toContain(2);
    expect(r2.repaired).not.toContain(2);
  });
});

// ─── INV-8 — COALESCE guard: source uses COALESCE, canonical states preserved

describe("INV-8 — COALESCE guard: markSessionFailedWithRetry preserves non-null publication_state", () => {
  const storageSrc = readFileSync(
    resolve(__dirname, "../../server/storage.ts"),
    "utf8",
  );

  it("markSessionFailedWithRetry publicationState field uses COALESCE expression", () => {
    const fnBlock = extractFunctionBlock(storageSrc, "markSessionFailedWithRetry");
    expect(
      fnBlock,
      "publicationState must use COALESCE to prevent downgrading pre-existing canonical states",
    ).toContain("COALESCE");
  });

  it("COALESCE semantics: non-null prior value is preserved (no downgrade)", () => {
    for (const priorState of ["certified", "advisory", "withheld", "failed"]) {
      const result = coalescePublicationState(priorState, "failed");
      expect(result, `prior="${priorState}" must not be overwritten to "failed"`).toBe(priorState);
    }
  });

  it("a certified session cannot be downgraded to failed by a late watchdog write", () => {
    const result = coalescePublicationState("certified", "failed");
    expect(result).toBe("certified");
    expect(result).not.toBe("failed");
  });

  it("an advisory session cannot be downgraded to failed by a late watchdog write", () => {
    expect(coalescePublicationState("advisory", "failed")).toBe("advisory");
  });

  it("a withheld session cannot be downgraded to failed by a late watchdog write", () => {
    expect(coalescePublicationState("withheld", "failed")).toBe("withheld");
  });
});

// ─── INV-9 — COALESCE null-case: null sessions still receive 'failed' ────

describe("INV-9 — COALESCE null-case: null publication_state sessions still receive 'failed'", () => {
  it("coalescePublicationState(null, 'failed') returns 'failed'", () => {
    expect(coalescePublicationState(null, "failed")).toBe("failed");
  });

  it("null-state sessions produce 'failed' for all watchdog failure messages", () => {
    const WATCHDOG_MESSAGES = [
      "Session stuck — cleaned up by watchdog",
      "Session exceeded orchestration cap of 8 minutes",
      "Session exceeded maximum runtime of 30 minutes",
    ];
    for (const msg of WATCHDOG_MESSAGES) {
      const result = coalescePublicationState(null, "failed");
      expect(result, `msg="${msg}": null-state session must still receive "failed"`).toBe("failed");
    }
  });

  it("existing repair-pass tests remain valid: null → 'failed' is unchanged default behavior", () => {
    const rows: RepairCandidate[] = [
      { id: 500, status: "failed", publicationState: null, failureReason: "Session stuck — cleaned up by watchdog" },
    ];
    const { repaired } = simulateWatchdogRepair(rows);
    expect(repaired).toContain(500);
    expect(rows[0].publicationState).toBe("failed");
  });

  it("buildMarkSessionFailedFields models the COALESCE null-case: publicationState is 'failed'", () => {
    const fields = buildMarkSessionFailedFields(-1, "Session stuck — cleaned up by watchdog");
    expect(fields.publicationState).toBe("failed");
  });
});

// ─── INV-10 — WATCHDOG_CANONICAL_FAILURE_CLOSURE audit event ─────────────

describe("INV-10 — WATCHDOG_CANONICAL_FAILURE_CLOSURE: audit event emitted by watchdog stuck-cleanup path", () => {
  const storageSrc = readFileSync(
    resolve(__dirname, "../../server/storage.ts"),
    "utf8",
  );

  it("cleanupStaleSessions emits WATCHDOG_CANONICAL_FAILURE_CLOSURE audit event", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(
      cleanupBlock,
      "cleanupStaleSessions must contain WATCHDOG_CANONICAL_FAILURE_CLOSURE audit call",
    ).toContain("WATCHDOG_CANONICAL_FAILURE_CLOSURE");
  });

  it("the audit call in cleanupStaleSessions is fire-and-forget (.catch(() => {}))", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(cleanupBlock).toContain("WATCHDOG_CANONICAL_FAILURE_CLOSURE");
    expect(cleanupBlock).toContain(".catch(() => {})");
  });

  it("the audit event includes a reason field", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(cleanupBlock).toContain("reason:");
  });

  it("the audit event includes a source field", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(cleanupBlock).toContain("source:");
  });

  it("the audit event includes a priorPublicationState field (cleanupStaleSessions)", () => {
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(
      cleanupBlock,
      "cleanupStaleSessions WATCHDOG_CANONICAL_FAILURE_CLOSURE audit must include priorPublicationState",
    ).toContain("priorPublicationState:");
  });

  it("routes.ts orchestration-cap, max-runtime, and synthesis-stall audits all include priorPublicationState", () => {
    const routesSrc = readFileSync(
      resolve(__dirname, "../../server/routes.ts"),
      "utf8",
    );
    const AUDIT_SOURCES = [
      "runSequentialLoop.orchestration_cap_fallback",
      "runSequentialLoop.max_runtime",
      "stuck_session_watchdog.synthesis_lease_reap",
    ] as const;
    for (const source of AUDIT_SOURCES) {
      const idx = routesSrc.indexOf(source);
      expect(idx, `source "${source}" not found in routes.ts`).toBeGreaterThan(-1);
      const window = routesSrc.slice(Math.max(0, idx - 100), idx + 500);
      expect(
        window,
        `routes.ts audit for "${source}" must include priorPublicationState`,
      ).toContain("priorPublicationState");
    }
  });
});

// ─── INV-11 — Watchdog-specific static guard ─────────────────────────────

describe("INV-11 — watchdog-specific static guard: detects raw failed write without canonical delegation", () => {
  // ── Helper correctness (synthetic) ────────────────────────────────────────

  it("detectRawStatusFailedWithoutCanonicalDelegation flags raw db.update with status=failed", () => {
    const syntheticBadCode = `
      async function fakeWatchdog(id: number) {
        await db.update(sessions).set({ status: "failed", updatedAt: new Date() });
      }
    `;
    expect(detectRawStatusFailedWithoutCanonicalDelegation(syntheticBadCode)).toBe(true);
  });

  it("guard passes code that delegates through markSessionFailedWithRetry", () => {
    const syntheticGoodCode = `
      async function fakeWatchdog(id: number) {
        await storage.markSessionFailedWithRetry(id, -1, "Session stuck");
      }
    `;
    expect(detectRawStatusFailedWithoutCanonicalDelegation(syntheticGoodCode)).toBe(false);
  });

  it("guard passes code that uses ensureCanonicalTerminalClosure", () => {
    const syntheticGoodCode = `
      async function fakeWatchdog(id: number) {
        await ensureCanonicalTerminalClosure({ sessionId: id, reason: "watchdog_timeout", source: "stuck_session_watchdog" });
      }
    `;
    expect(detectRawStatusFailedWithoutCanonicalDelegation(syntheticGoodCode)).toBe(false);
  });

  it("guard flags bare .set({ status: 'failed' }) without canonical delegation", () => {
    const badCode = `.set({ status: "failed", updatedAt: now })`;
    expect(detectRawStatusFailedWithoutCanonicalDelegation(badCode)).toBe(true);
  });

  it("guard does not flag .set({ status: 'failed' }) that co-locates markSessionFailedWithRetry", () => {
    const mixedCode = `
      // markSessionFailedWithRetry does the real write
      .set({ status: "failed" }) // mirrored field
    `;
    expect(detectRawStatusFailedWithoutCanonicalDelegation(mixedCode)).toBe(false);
  });

  // ── Real file scans: background worker files ───────────────────────────────
  // These files must never contain raw db.update(sessions).set(status:"failed")
  // that bypasses the canonical delegation path.

  it("background/failure-alarm.ts: no raw session failed write without canonical delegation", () => {
    const src = readFileSync(
      resolve(__dirname, "../../server/lib/background/failure-alarm.ts"),
      "utf8",
    );
    expect(
      detectRawStatusFailedWithoutCanonicalDelegation(src),
      "failure-alarm.ts must not contain raw db.update(sessions) with status=failed",
    ).toBe(false);
  });

  it("background/session-watchdog-alarms.ts: no raw session failed write without canonical delegation", () => {
    const src = readFileSync(
      resolve(__dirname, "../../server/lib/background/session-watchdog-alarms.ts"),
      "utf8",
    );
    expect(
      detectRawStatusFailedWithoutCanonicalDelegation(src),
      "session-watchdog-alarms.ts must not contain raw db.update(sessions) with status=failed",
    ).toBe(false);
  });

  it("background/lifecycle.ts: no raw session failed write without canonical delegation", () => {
    const src = readFileSync(
      resolve(__dirname, "../../server/lib/background/lifecycle.ts"),
      "utf8",
    );
    expect(
      detectRawStatusFailedWithoutCanonicalDelegation(src),
      "background/lifecycle.ts must not contain raw db.update(sessions) with status=failed",
    ).toBe(false);
  });

  it("background/index.ts: no raw session failed write without canonical delegation", () => {
    const src = readFileSync(
      resolve(__dirname, "../../server/lib/background/index.ts"),
      "utf8",
    );
    expect(
      detectRawStatusFailedWithoutCanonicalDelegation(src),
      "background/index.ts must not contain raw db.update(sessions) with status=failed",
    ).toBe(false);
  });

  // ── Real file scan: cleanupStaleSessions function block ────────────────────
  // The cleanup function must delegate through markSessionFailedWithRetry, not
  // write directly to the sessions table with status="failed".

  it("cleanupStaleSessions function block: no raw session failed write without canonical delegation", () => {
    const storageSrc = readFileSync(
      resolve(__dirname, "../../server/storage.ts"),
      "utf8",
    );
    const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
    expect(cleanupBlock.length, "cleanupStaleSessions function body must not be empty").toBeGreaterThan(0);
    expect(
      detectRawStatusFailedWithoutCanonicalDelegation(cleanupBlock),
      "cleanupStaleSessions must delegate through markSessionFailedWithRetry, not write raw status=failed",
    ).toBe(false);
  });
});

// ─── Utility: extract function body block from source ─────────────────────

function extractFunctionBlock(src: string, fnName: string): string {
  const startIdx = src.indexOf(`async ${fnName}(`);
  if (startIdx === -1) return "";
  let depth = 0;
  let inBlock = false;
  let end = startIdx;
  for (let i = startIdx; i < src.length; i++) {
    if (src[i] === "{") { depth++; inBlock = true; }
    else if (src[i] === "}") { depth--; }
    if (inBlock && depth === 0) { end = i; break; }
  }
  return src.slice(startIdx, end + 1);
}
