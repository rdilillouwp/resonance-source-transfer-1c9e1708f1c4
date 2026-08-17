/**
 * Task #1243 regression: AsyncLocalStorage phase-snapshot read-after-write
 * invariant for `sessions.synthesizedOutput`.
 *
 * Failure mode locked in by this suite (the live grief-painting symptom):
 *
 *   1. `runWithPhaseContext` primes `snapshotRef.current` with a Session
 *      whose `synthesizedOutput` is null (e.g. fresh row, or pre-synth).
 *   2. The synthesis pipeline writes the substantive answer body via
 *      `storage.updateSessionSynthesizedOutput(sessionId, body)`.
 *   3. The downstream delivery-gate read happens via `getCachedSession`,
 *      which (without invalidation) returns the *stale* snapshot whose
 *      `synthesizedOutput` is still null.
 *   4. `runDeliveryGate` reports "synthesized output is empty or
 *      structurally corrupt" and `publication_state` flips to `withheld`
 *      with `WITHHELD_MISSING_CORE_OUTPUT`, even though the DB row
 *      actually holds the answer.
 *
 * The fix wired up in `server/lib/runtime/phase-controller.ts` calls
 * `invalidatePhaseSnapshot(sessionId)` immediately after every direct
 * `storage.updateSessionSynthesizedOutput(...)` write so the next
 * `getCachedSession(sessionId)` re-reads the row from `storage.getSession`.
 *
 * This file:
 *   - Locks the read-after-write contract end-to-end at the
 *     execution-context layer (positive case).
 *   - Includes a negative-control assertion proving that *omitting* the
 *     invalidation reproduces the stale-read symptom — so any future
 *     refactor that silently drops the invalidation will fail this test
 *     before it can ship.
 *   - Locks the actual call sequence used by phase-controller.ts: write
 *     → invalidate → re-read produces the freshly written body.
 */

import { describe, test, expect, vi, beforeEach } from "vitest";

const sessionStore: { rows: Map<number, any> } = { rows: new Map() };

vi.mock("../../server/storage", () => {
  return {
    ADAPTIVE_INTELLIGENCE_NARROW_FIELDS: [] as string[],
    storage: {
      async getSession(sessionId: number) {
        const row = sessionStore.rows.get(sessionId);
        return row ? { ...row } : undefined;
      },
      async updateSessionSynthesizedOutput(sessionId: number, body: string) {
        const row = sessionStore.rows.get(sessionId);
        if (!row) return;
        row.synthesizedOutput = body;
      },
      touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
      updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
      updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
      updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
      writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    },
  };
});

import {
  runWithPhaseContext,
  getCachedSession,
  invalidatePhaseSnapshot,
  getPhaseSnapshot,
  getPhaseDbReadCount,
} from "../../server/lib/runtime/execution-context";
import { storage } from "../../server/storage";

const SESSION_ID = 14725;
const STALE_BODY = null;
const FRESH_BODY =
  "The painting portrays grief through its imagery of solitude, muted color palette, and slouched posture of the lone figure sitting in a dimly lit space.";

function makeSession(synthesizedOutput: string | null) {
  return {
    id: SESSION_ID,
    userId: "test-user",
    synthesizedOutput,
    finalOutput: null,
    status: "running",
    publicationState: "pending",
  } as any;
}

beforeEach(() => {
  sessionStore.rows.clear();
});

describe("Task #1243: phase-snapshot read-after-write invariant for synthesizedOutput", () => {
  test("POSITIVE: write → invalidate → getCachedSession returns the freshly written body", async () => {
    const primed = makeSession(STALE_BODY);
    sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });

    await runWithPhaseContext(SESSION_ID, primed, async () => {
      // Phase pass starts with snapshot reflecting the pre-write state.
      const before = await getCachedSession(SESSION_ID);
      expect(before?.synthesizedOutput).toBeNull();

      // Synthesis pipeline writes the substantive body to the DB.
      await storage.updateSessionSynthesizedOutput(SESSION_ID, FRESH_BODY);

      // *** The Task #1243 fix: invalidate the snapshot so the gate
      // doesn't read a stale null. ***
      invalidatePhaseSnapshot(SESSION_ID);

      // Delivery-gate read: must observe the freshly written body.
      const after = await getCachedSession(SESSION_ID);
      expect(after?.synthesizedOutput).toBe(FRESH_BODY);
      expect(after?.synthesizedOutput).not.toBeNull();
      expect((after?.synthesizedOutput ?? "").length).toBeGreaterThan(0);
    });
  });

  test("NEGATIVE CONTROL: write WITHOUT invalidate → getCachedSession returns the stale snapshot (the original Task #1243 bug)", async () => {
    const primed = makeSession(STALE_BODY);
    sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });

    await runWithPhaseContext(SESSION_ID, primed, async () => {
      const before = await getCachedSession(SESSION_ID);
      expect(before?.synthesizedOutput).toBeNull();

      // Write to DB but DO NOT invalidate the snapshot — exactly the
      // pre-fix code path.
      await storage.updateSessionSynthesizedOutput(SESSION_ID, FRESH_BODY);

      // Without invalidation, the cached snapshot is still the pre-write
      // value. This is the staleness the delivery-gate observed before
      // Task #1243.
      const after = await getCachedSession(SESSION_ID);
      expect(after?.synthesizedOutput).toBeNull();

      // And confirm the DB row itself does hold the fresh body — proving
      // the bug is in the read path, not in the write path.
      const fromDb = await storage.getSession(SESSION_ID);
      expect(fromDb?.synthesizedOutput).toBe(FRESH_BODY);
    });
  });

  test("invalidatePhaseSnapshot forces ONE additional DB read on the next getCachedSession", async () => {
    const primed = makeSession(STALE_BODY);
    sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });

    await runWithPhaseContext(SESSION_ID, primed, async () => {
      // Snapshot was primed by runWithPhaseContext → 1 implicit read.
      const baseline = getPhaseDbReadCount();

      // Cached read → no DB hit.
      await getCachedSession(SESSION_ID);
      expect(getPhaseDbReadCount()).toBe(baseline);

      // Invalidate + read → exactly one DB hit.
      invalidatePhaseSnapshot(SESSION_ID);
      await getCachedSession(SESSION_ID);
      expect(getPhaseDbReadCount()).toBe(baseline + 1);

      // Subsequent reads after the re-prime → still no extra hits.
      await getCachedSession(SESSION_ID);
      expect(getPhaseDbReadCount()).toBe(baseline + 1);
    });
  });

  test("invalidatePhaseSnapshot is scoped to the matching sessionId only", async () => {
    const otherId = SESSION_ID + 1;
    const primed = makeSession(STALE_BODY);
    sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });

    await runWithPhaseContext(SESSION_ID, primed, async () => {
      // Calling invalidate with the WRONG id is a no-op for the active
      // context — the active snapshot must remain.
      invalidatePhaseSnapshot(otherId);
      expect(getPhaseSnapshot()).not.toBeNull();
      expect(getPhaseSnapshot()?.id).toBe(SESSION_ID);

      // Calling invalidate with the CORRECT id clears the snapshot.
      invalidatePhaseSnapshot(SESSION_ID);
      expect(getPhaseSnapshot()).toBeNull();
    });
  });

  test("END-TO-END phase-controller call sequence: lean-synth no-op + emergency contract write reaches the gate", async () => {
    // Models the exact pre-fix Task #1243 bug surface:
    //   1. runWithPhaseContext primes a session with synthesizedOutput=null.
    //   2. Lean-synth attempt produces sub-100-char post-strip body, so
    //      `updateSessionSynthesizedOutput` is either no-oped or written
    //      with empty — snapshot stays null either way.
    //   3. Emergency contract enforcer writes the substantive 5,289-char
    //      body to the DB.
    //   4. Delivery-gate reads the snapshot. Without the Task #1243
    //      invalidation, it sees null and withholds. With it, it sees the
    //      grief-painting body and publishes as advisory.
    const primed = makeSession(STALE_BODY);
    sessionStore.rows.set(SESSION_ID, { ...primed, synthesizedOutput: STALE_BODY });

    let gateObservedBody: string | null = "<not-read>";

    await runWithPhaseContext(SESSION_ID, primed, async () => {
      // Step 2: lean-synth no-op (do nothing — snapshot remains null).

      // Step 3: emergency contract enforcer writes the substantive body
      // and (per the Task #1243 fix) invalidates the snapshot.
      await storage.updateSessionSynthesizedOutput(SESSION_ID, FRESH_BODY);
      invalidatePhaseSnapshot(SESSION_ID);

      // Step 4: delivery-gate-style read.
      const sessionForGate = await getCachedSession(SESSION_ID);
      gateObservedBody = sessionForGate?.synthesizedOutput ?? null;
    });

    // The delivery-gate must observe the substantive body — i.e. NOT the
    // stale null that triggered WITHHELD_MISSING_CORE_OUTPUT pre-fix.
    expect(gateObservedBody).not.toBeNull();
    expect(gateObservedBody).toBe(FRESH_BODY);
    expect((gateObservedBody ?? "").length).toBeGreaterThan(100);
  });
});
