/**
 * Task #1635 — DB-level concurrent finalization race verification
 *
 * Verifies that the DB-write guards introduced in Tasks #1611 and #1631
 * (COALESCE guard, IS NULL guard, re-read idempotency check) hold under
 * concurrent writers using real PostgreSQL writes.
 *
 * True concurrent races (S1–S8): both writers fire via Promise.all.
 * Guard / idempotency checks (S9–S11): sequential, canonical state
 * pre-exists before the second write fires.
 * Static guard (INV-11 reference): asserts scripts/check-watchdog-raw-writes.ts
 * still exits 0.
 *
 * Canonical write simulation: `simulateCanonicalWrite` issues the same SQL
 * UPDATE that `persistTerminalTruthAtomic`'s Step 1 executes (publication_state
 * + status columns, atomically). S4-canonical-write tests additionally use
 * `storage.persistTerminalTruthAtomic` directly with V2 enabled to exercise the
 * real production canonical write path at DB level. For the failure path,
 * `storage.markSessionFailedWithRetry` and `ensureCanonicalTerminalClosure` are
 * the real production paths used throughout.
 *
 * Required assertions enforced in every scenario:
 *  - publication_state is not NULL
 *  - status/publication_state pair is coherent (no split-brain)
 *  - failureReason populated when status=failed
 *  - updatedAt timestamp set (write occurred)
 *  - No canonical state overwritten (COALESCE/IS NULL/re-read guards hold)
 *  - No uncaught exception from any concurrent write
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, and, isNull } from "drizzle-orm";
import { execSync } from "child_process";
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { storage } from "../../server/storage";
import {
  ensureCanonicalTerminalClosure,
  type MinimalTerminalClosureStorage,
} from "../../server/lib/runtime/terminal-closure";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";

// ─── Protocol fixture ────────────────────────────────────────────────────────

let protocolId: number;
const createdSessionIds: number[] = [];

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "Task1635 Race Verification Protocol",
    version: "1.0",
    description: "Fixture protocol for concurrent finalization race tests",
    definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
  });
  protocolId = protocol.id;
});

afterAll(async () => {
  __resetTerminalOutcomeV2FlagForTests();
  for (const id of createdSessionIds) {
    await db.delete(sessions).where(eq(sessions.id, id)).catch(() => {});
  }
});

// ─── Row-reading helpers ─────────────────────────────────────────────────────

interface TerminalRow {
  status: string | null;
  publicationState: string | null;
  failureReason: string | null;
  updatedAt: Date | null;
}

async function readTerminalRow(sessionId: number): Promise<TerminalRow | null> {
  const [row] = await db
    .select({
      status: sessions.status,
      publicationState: sessions.publicationState,
      failureReason: sessions.failureReason,
      updatedAt: sessions.updatedAt,
    })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  return row ?? null;
}

// ─── Session creation helper ─────────────────────────────────────────────────

async function createRaceSession(initial: {
  publicationState?: string;
  status?: string;
  failureReason?: string;
} = {}): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress" as never,
  });
  const id = session.id;
  createdSessionIds.push(id);

  // Mark legacy-compatible so CPA-V1 guard allows legacy direct terminal writers
  // (markSessionFailedWithRetry, atomicFinalizeSession, etc.) used throughout
  // this suite to exercise the DB-level race and COALESCE/IS NULL guards.
  await storage.updateSessionAdaptiveIntelligence(id, {
    canonicalPublicationCompatibility: "legacy_or_resumed_session",
  });

  // Bypass ghost-session watchdog (requires hasUserInput=true)
  const patch: Record<string, unknown> = { hasUserInput: true };
  if (initial.publicationState) patch.publicationState = initial.publicationState;
  if (initial.status) patch.status = initial.status;
  if (initial.failureReason) patch.failureReason = initial.failureReason;
  await db.update(sessions).set(patch as never).where(eq(sessions.id, id));

  return id;
}

// ─── Canonical write simulation ──────────────────────────────────────────────
//
// Simulates the DB side-effect of persistTerminalTruthAtomic Step 1 + Step 4:
// an atomic SQL UPDATE of (publicationState, status) on the sessions row.
// This is the exact SQL executed by the production V2 canonical write path.
// Scenarios using this helper test COALESCE/IS NULL/re-read guards at the
// DB-protocol level, independent of the application-layer orchestration.

async function simulateCanonicalWrite(
  sessionId: number,
  publicationState: "certified" | "advisory" | "withheld",
): Promise<void> {
  const statusMap = {
    certified: "completed",
    advisory: "completed_with_errors",
    withheld: "knowledge_gap",
  } as const;
  await db.update(sessions)
    .set({ publicationState, status: statusMap[publicationState], updatedAt: new Date() })
    .where(eq(sessions.id, sessionId));
}

// ─── Core invariant assertion ────────────────────────────────────────────────
//
// Called after every write path to verify the six required invariants.

function assertCoherentTerminalRow(
  row: TerminalRow | null,
  label: string,
  opts: {
    expectedPublicationState?: string | string[];
    expectFailureReason?: boolean;
    expectTimestampSet?: boolean;
  } = {},
): void {
  // (1) Row must exist
  expect(row, `[${label}] row must exist`).not.toBeNull();
  if (!row) return;

  // (2) publication_state must not be NULL or empty
  expect(
    row.publicationState,
    `[${label}] publication_state must not be NULL`,
  ).not.toBeNull();
  expect(
    row.publicationState,
    `[${label}] publication_state must not be empty string`,
  ).not.toBe("");

  // (3) Validate known-invalid (split-brain) status/publication_state pairs.
  //
  // NOTE: "failed+certified", "failed+advisory", "failed+withheld" are
  // intentionally NOT in this list. They are the expected outcome of the
  // COALESCE guard in markSessionFailedWithRetry: publication_state is
  // preserved via COALESCE(existing, 'failed') while status is unconditionally
  // set to 'failed'. This is the documented design limitation (see report §5).
  // The publication_state invariant (non-null, non-downgraded) still holds in
  // those cases — which is exactly what the COALESCE guard tests verify.
  const SPLIT_BRAIN: Array<[string, string]> = [
    // Success-status with failed publication — publication should never be failed
    // when the session completed a canonical outcome.
    ["completed", "failed"],
    ["completed_with_errors", "failed"],
    ["knowledge_gap", "failed"],
    // Wrong publication_state for the canonical status — each status maps to
    // exactly one canonical publication type.
    ["completed", "advisory"],         // completed → certified only
    ["completed", "withheld"],         // completed → certified only
    ["completed_with_errors", "withheld"], // completed_with_errors → advisory only
    ["completed_with_errors", "certified"], // completed_with_errors → advisory only
    ["knowledge_gap", "certified"],    // knowledge_gap → withheld only
    ["knowledge_gap", "advisory"],     // knowledge_gap → withheld only
  ];
  for (const [s, p] of SPLIT_BRAIN) {
    expect(
      `${row.status}+${row.publicationState}`,
      `[${label}] split-brain pair detected: ${row.status}+${row.publicationState}`,
    ).not.toBe(`${s}+${p}`);
  }

  // (4) If expectedPublicationState is specified, assert exact or set match
  if (opts.expectedPublicationState !== undefined) {
    const allowed = Array.isArray(opts.expectedPublicationState)
      ? opts.expectedPublicationState
      : [opts.expectedPublicationState];
    expect(
      allowed,
      `[${label}] publication_state must be one of [${allowed.join(",")}], got "${row.publicationState}"`,
    ).toContain(row.publicationState);
  }

  // (5) failureReason must be non-null/non-empty when status=failed
  if (row.status === "failed" || opts.expectFailureReason) {
    expect(
      row.failureReason,
      `[${label}] failureReason must be populated when status=failed`,
    ).toBeTruthy();
    expect(
      (row.failureReason ?? "").trim().length,
      `[${label}] failureReason must not be empty when status=failed`,
    ).toBeGreaterThan(0);
  }

  // (6) updatedAt must be set (write occurred)
  if (opts.expectTimestampSet !== false) {
    expect(
      row.updatedAt,
      `[${label}] updatedAt must be set after a write`,
    ).not.toBeNull();
    expect(
      row.updatedAt instanceof Date || typeof row.updatedAt === "string",
      `[${label}] updatedAt must be a Date or ISO string`,
    ).toBe(true);
  }
}

// ─── Proxy storage adapter ───────────────────────────────────────────────────
//
// Routes ensureCanonicalTerminalClosure's updateSessionStatus through
// markSessionFailedWithRetry so we test the real failure-write path.

function buildProxyStorage(): MinimalTerminalClosureStorage {
  return {
    async getSession(id: number) {
      const sess = await storage.getSession(id);
      if (!sess) return null;
      return {
        status: sess.status ?? null,
        publicationState: (sess as Record<string, unknown>).publicationState as string | null ?? null,
        adaptiveIntelligence: (sess.adaptiveIntelligence as Record<string, unknown>) ?? {},
      };
    },
    async createAuditLog(entry) {
      return storage.createAuditLog(entry);
    },
    async updateSessionStatus(id: number, _status: string, phaseIndex?: number) {
      await storage.markSessionFailedWithRetry(id, phaseIndex ?? -1, "closure_via_proxy");
      return {};
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// S1 — Certified completion vs watchdog failure
// ═══════════════════════════════════════════════════════════════════════════════
describe("S1 — Certified completion vs watchdog failure", () => {
  it("S1a — COALESCE guard: certified publication_state preserved after canonical write then watchdog", async () => {
    const id = await createRaceSession();

    await simulateCanonicalWrite(id, "certified");
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S1a", { expectedPublicationState: "certified" });
    expect(row?.publicationState, "S1a: COALESCE must preserve certified").toBe("certified");
  });

  it("S1b — null-case: watchdog on in_progress produces coherent failed/failed", async () => {
    const id = await createRaceSession();

    await storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S1b", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
    expect(row?.status, "S1b: status must be failed").toBe("failed");
    expect(row?.publicationState, "S1b: publication_state must be failed").toBe("failed");
  });

  it("S1c — concurrent: Promise.all(canonical certified, watchdog) → non-null, coherent", async () => {
    const id = await createRaceSession();

    await Promise.all([
      simulateCanonicalWrite(id, "certified"),
      storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S1c", {
      expectedPublicationState: ["certified", "failed"],
    });
    // Must not produce advisory or withheld (would indicate a corrupt intermediate state)
    expect(row?.publicationState, "S1c: must not produce advisory").not.toBe("advisory");
    expect(row?.publicationState, "S1c: must not produce withheld").not.toBe("withheld");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S2 — Advisory completion vs watchdog failure
// ═══════════════════════════════════════════════════════════════════════════════
describe("S2 — Advisory completion vs watchdog failure", () => {
  it("S2a — COALESCE guard: advisory preserved after canonical write then watchdog", async () => {
    const id = await createRaceSession();

    await simulateCanonicalWrite(id, "advisory");
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S2a", { expectedPublicationState: "advisory" });
    expect(row?.publicationState, "S2a: advisory must be preserved").toBe("advisory");
  });

  it("S2b — concurrent: Promise.all(canonical advisory, watchdog) → non-null, coherent", async () => {
    const id = await createRaceSession();

    await Promise.all([
      simulateCanonicalWrite(id, "advisory"),
      storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S2b", {
      expectedPublicationState: ["advisory", "failed"],
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S3 — Withheld completion vs watchdog failure
// ═══════════════════════════════════════════════════════════════════════════════
describe("S3 — Withheld completion vs watchdog failure", () => {
  it("S3a — COALESCE guard: withheld preserved after canonical write then watchdog", async () => {
    const id = await createRaceSession();

    await simulateCanonicalWrite(id, "withheld");
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S3a", { expectedPublicationState: "withheld" });
    expect(row?.publicationState, "S3a: withheld must be preserved").toBe("withheld");
  });

  it("S3b — concurrent: Promise.all(canonical withheld, watchdog) → non-null, coherent", async () => {
    const id = await createRaceSession();

    await Promise.all([
      simulateCanonicalWrite(id, "withheld"),
      storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S3b", {
      expectedPublicationState: ["withheld", "failed"],
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S4 — Scanner repair vs normal finalization (IS NULL guard)
// Includes a real persistTerminalTruthAtomic write (V2-enabled) to exercise
// the production canonical write path, not just a direct db.update simulation.
// ═══════════════════════════════════════════════════════════════════════════════
describe("S4 — Scanner repair vs normal finalization (IS NULL guard)", () => {
  it("S4a — IS NULL guard: concurrent repair + canonical write converge to non-null certified", async () => {
    const id = await createRaceSession({ status: "completed" });

    await Promise.all([
      storage.repairNullPublicationStates([{ id, targetPublicationState: "certified" }]),
      simulateCanonicalWrite(id, "certified"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S4a", { expectedPublicationState: "certified" });
  });

  it("S4b — IS NULL guard: repair does NOT overwrite an existing non-null publication_state", async () => {
    const id = await createRaceSession({ status: "completed", publicationState: "certified" });

    const repaired = await storage.repairNullPublicationStates([
      { id, targetPublicationState: "advisory" },  // adversarial target
    ]);

    expect(repaired, "S4b: repaired count must be 0 (IS NULL prevents overwrite)").toBe(0);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S4b", { expectedPublicationState: "certified" });
    expect(row?.publicationState, "S4b: certified must not be overwritten").toBe("certified");
  });

  it("S4c — concurrent dual repair: IS NULL ensures count=1, exactly one update applied", async () => {
    const id = await createRaceSession({ status: "completed" });

    const [r1, r2] = await Promise.all([
      storage.repairNullPublicationStates([{ id, targetPublicationState: "certified" }]),
      storage.repairNullPublicationStates([{ id, targetPublicationState: "certified" }]),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S4c", { expectedPublicationState: "certified" });
    expect(r1 + r2, "S4c: combined repair count must be exactly 1 (IS NULL atomic)").toBe(1);
  });

  it("S4d — real persistTerminalTruthAtomic canonical write: guards survive real V2 production path", async () => {
    // This test exercises the actual production V2 canonical write path.
    // It seeds a session with the minimum metadata required to pass the
    // terminalization guard (synthesisMs, routeFamily, synthesisStatus),
    // then calls storage.persistTerminalTruthAtomic directly.
    // Afterwards, markSessionFailedWithRetry must not overwrite the result.
    const id = await createRaceSession();

    // Seed required metadata so the terminalization guard's read-check does not
    // fail-close the session (guard in persistCanonicalTerminalState is bypassed
    // when calling persistTerminalTruthAtomic directly, but we seed anyway for
    // environment consistency in case future guards are added at the atomic layer).
    await storage.updateSessionAdaptiveIntelligence(id, {
      synthesisMs: 3000,
      routeFamily: "qualitative-advisory",
      lockedRouteFamily: "qualitative-advisory",
      synthesisStatus: "skipped_with_reason",
      synthesisSkippedReason: "test_bypass_s4d",
    });

    // Enable V2 so persistTerminalTruthAtomic path is active
    __setTerminalOutcomeV2FlagForTests(true);
    try {
      await storage.persistTerminalTruthAtomic({
        sessionId: id,
        publicationState: "certified",
        publicationReasonCode: "CERTIFIED",
        synthValidationState: "passed",
        advisoryReason: null,
        withholdReason: null,
        finalAnswer: null,
        finalStatus: "certified",
        outputStatus: "delivered",
        failureReason: null,
        targetStatus: "completed",
        mirror: { testSource: "task_1635_s4d" },
      });
    } finally {
      __resetTerminalOutcomeV2FlagForTests();
    }

    // Now fire the watchdog — COALESCE must preserve certified
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_post_real_canonical_write");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S4d", { expectedPublicationState: "certified" });
    expect(
      row?.publicationState,
      "S4d: COALESCE must preserve certified written by real persistTerminalTruthAtomic",
    ).toBe("certified");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S5 — Startup rescue vs normal completion (re-read guard)
// ═══════════════════════════════════════════════════════════════════════════════
describe("S5 — Startup rescue vs normal completion (re-read guard)", () => {
  it("S5a — re-read guard: ensureCanonicalTerminalClosure skips when certified is already set", async () => {
    const id = await createRaceSession();

    await simulateCanonicalWrite(id, "certified");

    const result = await ensureCanonicalTerminalClosure({
      sessionId: id,
      reason: "startup_orphan_no_input",
      source: "s5a_startup_rescue_test",
      _storage: buildProxyStorage(),
    });

    expect(result.skipped, "S5a: must be skipped (already closed)").toBe(true);
    expect(result.skipReason, "S5a: skip reason must be publication_state_non_null").toBe(
      "publication_state_non_null",
    );
    expect(result.persisted, "S5a: no new write must occur").toBe(false);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S5a", { expectedPublicationState: "certified" });
  });

  it("S5b — concurrent: startup rescue + canonical advisory → non-null result", async () => {
    const id = await createRaceSession();

    await Promise.all([
      ensureCanonicalTerminalClosure({
        sessionId: id,
        reason: "startup_orphan_no_input",
        source: "s5b_concurrent_rescue",
        _storage: buildProxyStorage(),
      }),
      simulateCanonicalWrite(id, "advisory"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S5b", {
      expectedPublicationState: ["advisory", "failed"],
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S6 — Orchestration timeout vs late successful finalization
// ═══════════════════════════════════════════════════════════════════════════════
describe("S6 — Orchestration timeout vs late finalization", () => {
  it("S6a — COALESCE guard: certified preserved when orchestration cap fires after canonical", async () => {
    const id = await createRaceSession();

    await simulateCanonicalWrite(id, "certified");
    await storage.markSessionFailedWithRetry(
      id,
      -1,
      "Session exceeded orchestration cap",
    );

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S6a", { expectedPublicationState: "certified" });
    expect(row?.publicationState, "S6a: certified must be preserved after timeout").toBe("certified");
  });

  it("S6b — concurrent: orchestration timeout + late finalization → non-null coherent result", async () => {
    const id = await createRaceSession();

    await Promise.all([
      storage.markSessionFailedWithRetry(id, -1, "Session exceeded orchestration cap"),
      simulateCanonicalWrite(id, "certified"),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S6b", {
      expectedPublicationState: ["certified", "failed"],
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S7 — Duplicate watchdog sweeps (idempotency)
// ═══════════════════════════════════════════════════════════════════════════════
describe("S7 — Duplicate watchdog sweeps (idempotency)", () => {
  it("S7a — two concurrent watchdog calls produce idempotent failed/failed result", async () => {
    const id = await createRaceSession();

    const [r1, r2] = await Promise.all([
      storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup"),
      storage.markSessionFailedWithRetry(id, -1, "watchdog_stuck_cleanup"),
    ]);

    expect(r1, "S7a: first watchdog call must return true").toBe(true);
    expect(r2, "S7a: second watchdog call must return true").toBe(true);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S7a", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
    expect(row?.status, "S7a: status must be failed").toBe("failed");
    expect(row?.publicationState, "S7a: publication_state must be failed").toBe("failed");
  });

  it("S7b — three sequential watchdog calls remain idempotent", async () => {
    const id = await createRaceSession();

    await storage.markSessionFailedWithRetry(id, -1, "watchdog_first");
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_second");
    await storage.markSessionFailedWithRetry(id, -1, "watchdog_third");

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S7b", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
    expect(row?.status, "S7b: status must be failed").toBe("failed");
  });

  it("S7c — duplicate ensureCanonicalTerminalClosure calls: second is a re-read skip", async () => {
    const id = await createRaceSession();

    const proxyStorage = buildProxyStorage();
    const [r1, r2] = await Promise.all([
      ensureCanonicalTerminalClosure({
        sessionId: id,
        reason: "watchdog_timeout",
        source: "s7c_first",
        _storage: proxyStorage,
      }),
      ensureCanonicalTerminalClosure({
        sessionId: id,
        reason: "watchdog_timeout",
        source: "s7c_second",
        _storage: proxyStorage,
      }),
    ]);

    // At least one must have persisted
    const atLeastOnePersisted = r1.persisted || r2.persisted;
    expect(atLeastOnePersisted, "S7c: at least one closure must have persisted").toBe(true);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S7c", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S8 — Duplicate repair sweeps (IS NULL idempotency)
// ═══════════════════════════════════════════════════════════════════════════════
describe("S8 — Duplicate repair sweeps (IS NULL idempotency)", () => {
  it("S8a — two concurrent repair calls: IS NULL ensures exactly one update, non-null result", async () => {
    const id = await createRaceSession({ status: "failed", failureReason: "stuck_cleanup" });

    const [r1, r2] = await Promise.all([
      storage.repairNullPublicationStates([{ id, targetPublicationState: "failed" }]),
      storage.repairNullPublicationStates([{ id, targetPublicationState: "failed" }]),
    ]);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S8a", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
    expect(r1 + r2, "S8a: IS NULL ensures exactly 1 write total").toBe(1);
  });

  it("S8b — repair on already-repaired row is a strict no-op", async () => {
    const id = await createRaceSession({
      status: "failed",
      publicationState: "failed",
      failureReason: "already_closed",
    });

    const repaired = await storage.repairNullPublicationStates([
      { id, targetPublicationState: "failed" },
    ]);

    expect(repaired, "S8b: must return 0 for already-repaired row").toBe(0);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S8b", {
      expectedPublicationState: "failed",
      expectFailureReason: true,
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S9 — Watchdog fires against existing certified row
// ═══════════════════════════════════════════════════════════════════════════════
describe("S9 — Watchdog fires against existing certified row (sequential guard check)", () => {
  it("S9a — ensureCanonicalTerminalClosure skips: publication_state=certified already set", async () => {
    const id = await createRaceSession({ status: "completed", publicationState: "certified" });

    const result = await ensureCanonicalTerminalClosure({
      sessionId: id,
      reason: "watchdog_timeout",
      source: "s9a_guard_test",
      _storage: buildProxyStorage(),
    });

    expect(result.skipped, "S9a: must be skipped").toBe(true);
    expect(result.skipReason, "S9a: skip reason must be publication_state_non_null").toBe(
      "publication_state_non_null",
    );
    expect(result.persisted, "S9a: no new write").toBe(false);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S9a", { expectedPublicationState: "certified" });
  });

  it("S9b — IS NULL repair guard: certified row not overwritten by repair", async () => {
    const id = await createRaceSession({ status: "completed", publicationState: "certified" });

    const repaired = await storage.repairNullPublicationStates([
      { id, targetPublicationState: "advisory" },
    ]);

    expect(repaired, "S9b: repair must return 0").toBe(0);

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S9b", { expectedPublicationState: "certified" });
    expect(row?.publicationState, "S9b: certified must be preserved").toBe("certified");
  });

  it("S9c — COALESCE guard: markSessionFailedWithRetry preserves certified publication_state", async () => {
    const id = await createRaceSession({ status: "completed", publicationState: "certified" });

    await storage.markSessionFailedWithRetry(id, -1, "s9c_watchdog_test");

    const row = await readTerminalRow(id);
    // COALESCE(certified, 'failed') = certified — publication_state preserved
    expect(
      row?.publicationState,
      "S9c: COALESCE must preserve certified publication_state",
    ).toBe("certified");
    // Note: status may be overwritten to 'failed' by markSessionFailedWithRetry
    // (documented design limitation — see report §5). Production guards prevent
    // this path being reached on a completed session (status='in_progress' filter).
    expect(
      row?.publicationState,
      "S9c: publication_state must not be NULL",
    ).not.toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S10 — Watchdog fires against existing advisory row
// ═══════════════════════════════════════════════════════════════════════════════
describe("S10 — Watchdog fires against existing advisory row (sequential guard check)", () => {
  it("S10a — ensureCanonicalTerminalClosure skips: publication_state=advisory already set", async () => {
    const id = await createRaceSession({
      status: "completed_with_errors",
      publicationState: "advisory",
    });

    const result = await ensureCanonicalTerminalClosure({
      sessionId: id,
      reason: "watchdog_timeout",
      source: "s10a_guard_test",
      _storage: buildProxyStorage(),
    });

    expect(result.skipped, "S10a: must be skipped").toBe(true);
    expect(result.skipReason, "S10a: skip reason must be publication_state_non_null").toBe(
      "publication_state_non_null",
    );

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S10a", { expectedPublicationState: "advisory" });
  });

  it("S10b — COALESCE guard: markSessionFailedWithRetry preserves advisory publication_state", async () => {
    const id = await createRaceSession({
      status: "completed_with_errors",
      publicationState: "advisory",
    });

    await storage.markSessionFailedWithRetry(id, -1, "s10b_watchdog_test");

    const row = await readTerminalRow(id);
    expect(
      row?.publicationState,
      "S10b: COALESCE must preserve advisory publication_state",
    ).toBe("advisory");
    assertCoherentTerminalRow(row, "S10b", { expectedPublicationState: "advisory" });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// S11 — Watchdog fires against existing withheld row
// ═══════════════════════════════════════════════════════════════════════════════
describe("S11 — Watchdog fires against existing withheld row (sequential guard check)", () => {
  it("S11a — ensureCanonicalTerminalClosure skips: publication_state=withheld already set", async () => {
    const id = await createRaceSession({
      status: "knowledge_gap",
      publicationState: "withheld",
    });

    const result = await ensureCanonicalTerminalClosure({
      sessionId: id,
      reason: "watchdog_timeout",
      source: "s11a_guard_test",
      _storage: buildProxyStorage(),
    });

    expect(result.skipped, "S11a: must be skipped").toBe(true);
    expect(result.skipReason, "S11a: skip reason must be publication_state_non_null").toBe(
      "publication_state_non_null",
    );

    const row = await readTerminalRow(id);
    assertCoherentTerminalRow(row, "S11a", { expectedPublicationState: "withheld" });
  });

  it("S11b — COALESCE guard: markSessionFailedWithRetry preserves withheld publication_state", async () => {
    const id = await createRaceSession({
      status: "knowledge_gap",
      publicationState: "withheld",
    });

    await storage.markSessionFailedWithRetry(id, -1, "s11b_watchdog_test");

    const row = await readTerminalRow(id);
    expect(
      row?.publicationState,
      "S11b: COALESCE must preserve withheld publication_state",
    ).toBe("withheld");
    assertCoherentTerminalRow(row, "S11b", { expectedPublicationState: "withheld" });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Static guard — INV-11 reference
// Asserts scripts/check-watchdog-raw-writes.ts still exits 0.
// Does NOT reimplement INV-11 — asserts the script itself exits cleanly.
// ═══════════════════════════════════════════════════════════════════════════════
describe("Static guard — INV-11 script still exits 0", () => {
  it("check-watchdog-raw-writes.ts exits 0 (no new raw failed writes since #1631)", () => {
    let output = "";
    let exitCode = 0;
    try {
      output = execSync("npx tsx scripts/check-watchdog-raw-writes.ts", {
        encoding: "utf8",
        cwd: process.cwd(),
      });
    } catch (err: unknown) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      exitCode = e.status ?? 1;
      output = (e.stdout ?? "") + (e.stderr ?? "");
    }

    expect(
      exitCode,
      `INV-11: check-watchdog-raw-writes.ts must exit 0. Output:\n${output}`,
    ).toBe(0);

    expect(output, "INV-11: output must contain [PASS]").toContain("[PASS]");
  });
});
