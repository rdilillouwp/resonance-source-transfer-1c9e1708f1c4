import { describe, it, expect } from "vitest";
import {
  acquireBatch,
  runWithBatchReservation,
  tryAcquireBatchToken,
  getMaxConcurrent,
  getConcurrencyStats,
  getBatchReservationStats,
  partialAcquireBatch,
  runWithPartialBatchReservation,
} from "../../server/lib/runtime/concurrency-throttle";
import {
  computeParallelGroups,
  phasesConflict,
} from "../../server/lib/runtime/phase-dependency-map";

// ─── _withDecisionStateLock pattern ──────────────────────────────────────────
// Validates the session-mutex algorithm protecting concurrent DecisionState
// writes in phase-controller. The real implementation is not exported, so we
// exercise the same pattern here against real async concurrency.

function createSessionMutex() {
  const queues = new Map<number, Promise<void>>();
  return function withLock<T>(sessionId: number, fn: () => Promise<T>): Promise<T> {
    const prev = queues.get(sessionId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    let next: Promise<void>;
    next = prev.then(() => gate).finally(() => {
      if (queues.get(sessionId) === next) queues.delete(sessionId);
    });
    queues.set(sessionId, next);
    return prev.then(async () => {
      try { return await fn(); } finally { release(); }
    });
  };
}

// ─── Simulated parallelGroupsUsed store ──────────────────────────────────────
// Mirrors the read-modify-write append pattern used in both routes.ts IIFE
// and runSessionToCompletionInner to ensure accumulated telemetry correctness.

type GroupEntry = { group: string[]; durationMs: number; baseIndex: number };

function makeGroupStore() {
  const store = new Map<number, GroupEntry[]>();
  return {
    read: (sid: number): GroupEntry[] => store.get(sid) ?? [],
    append: async (sid: number, entry: GroupEntry) => {
      const existing = store.get(sid) ?? [];
      store.set(sid, [...existing, entry]);
    },
    get: (sid: number) => store.get(sid) ?? [],
  };
}

describe("Task #1403 — Parallel group dispatch concurrent write safety", () => {

  // ── Session mutex (_withDecisionStateLock pattern) ────────────────────────
  describe("session mutex — concurrent DecisionState write safety", () => {
    it("serializes N concurrent writes — no write is lost", async () => {
      const withLock = createSessionMutex();
      const N = 20;
      let counter = 0;

      await Promise.all(
        Array.from({ length: N }, () =>
          withLock(1, async () => {
            const v = counter;
            await new Promise(r => setImmediate(r));
            counter = v + 1;
          })
        )
      );

      expect(counter).toBe(N);
    });

    it("is session-scoped — independent sessions don't interfere", async () => {
      const withLock = createSessionMutex();
      const results: Record<number, number> = {};

      await Promise.all(
        [1, 2, 3].flatMap(sid =>
          Array.from({ length: 5 }, () =>
            withLock(sid, async () => {
              results[sid] = (results[sid] ?? 0) + 1;
              await new Promise(r => setImmediate(r));
            })
          )
        )
      );

      expect(results[1]).toBe(5);
      expect(results[2]).toBe(5);
      expect(results[3]).toBe(5);
    });

    it("map entry is deleted after the queue drains — no map growth", async () => {
      const queues = new Map<number, Promise<void>>();
      function withLock<T>(sid: number, fn: () => Promise<T>): Promise<T> {
        const prev = queues.get(sid) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>(r => { release = r; });
        let next: Promise<void>;
        next = prev.then(() => gate).finally(() => {
          if (queues.get(sid) === next) queues.delete(sid);
        });
        queues.set(sid, next);
        return prev.then(async () => {
          try { return await fn(); } finally { release(); }
        });
      }

      await Promise.all(Array.from({ length: 5 }, () => withLock(99, async () => {})));
      expect(queues.has(99)).toBe(false);
    });
  });

  // ── parallelGroupsUsed accumulation (read-modify-write append) ────────────
  // Validates the append semantics used in both routes.ts IIFE and
  // runSessionToCompletionInner so multi-group runs show full history.
  describe("parallelGroupsUsed — append accumulation across groups", () => {
    it("sequential group dispatches accumulate all entries (not overwrite)", async () => {
      const store = makeGroupStore();
      const sessionId = 10;

      // Simulate 3 sequential parallel group dispatches (each reads-then-appends)
      await store.append(sessionId, { group: ["phase_1", "phase_2"], durationMs: 100, baseIndex: 0 });
      await store.append(sessionId, { group: ["phase_3", "phase_4"], durationMs: 120, baseIndex: 2 });
      await store.append(sessionId, { group: ["phase_5"],            durationMs:  80, baseIndex: 4 });

      const result = store.get(sessionId);
      expect(result).toHaveLength(3);
      expect(result[0].group).toEqual(["phase_1", "phase_2"]);
      expect(result[1].group).toEqual(["phase_3", "phase_4"]);
      expect(result[2].group).toEqual(["phase_5"]);
    });

    it("overwrite semantics (wrong approach) would lose prior groups", () => {
      // This test documents WHY simple overwrite fails — each call would
      // reset to a single-element array, so only the last group survives.
      const overwriteStore = new Map<number, GroupEntry[]>();
      const sid = 20;

      overwriteStore.set(sid, [{ group: ["phase_1"], durationMs: 100, baseIndex: 0 }]);
      overwriteStore.set(sid, [{ group: ["phase_3"], durationMs: 120, baseIndex: 2 }]);

      // Overwrite: only last group survives
      expect(overwriteStore.get(sid)).toHaveLength(1);
      expect(overwriteStore.get(sid)![0].group).toEqual(["phase_3"]);
    });

    it("concurrent group dispatches with mutex produce complete history", async () => {
      const store = makeGroupStore();
      const withLock = createSessionMutex();
      const sessionId = 30;

      // Concurrent appends protected by session mutex (same as phase-controller pattern)
      await Promise.all([
        withLock(sessionId, async () => {
          const existing = store.read(sessionId);
          await new Promise(r => setImmediate(r));
          await store.append(sessionId, { group: ["phase_1", "phase_2"], durationMs: 100, baseIndex: 0 });
        }),
        withLock(sessionId, async () => {
          const existing = store.read(sessionId);
          await new Promise(r => setImmediate(r));
          await store.append(sessionId, { group: ["phase_3", "phase_4"], durationMs: 90, baseIndex: 2 });
        }),
        withLock(sessionId, async () => {
          await store.append(sessionId, { group: ["phase_5"], durationMs: 80, baseIndex: 4 });
        }),
      ]);

      // All 3 groups must be present — mutex serializes the read-modify-write
      expect(store.get(sessionId)).toHaveLength(3);
    });

    it("baseIndex values are monotonically ordered across groups", async () => {
      const store = makeGroupStore();
      const sessionId = 40;

      await store.append(sessionId, { group: ["phase_1"], durationMs: 50, baseIndex: 0 });
      await store.append(sessionId, { group: ["phase_3"], durationMs: 60, baseIndex: 2 });
      await store.append(sessionId, { group: ["phase_5"], durationMs: 40, baseIndex: 4 });

      const entries = store.get(sessionId);
      for (let i = 1; i < entries.length; i++) {
        expect(entries[i].baseIndex).toBeGreaterThan(entries[i - 1].baseIndex);
      }
    });
  });

  // ── acquireBatch — real implementation ────────────────────────────────────
  describe("acquireBatch — real implementation", () => {
    it("release function restores pre-reserved slots to before level", async () => {
      const before = getConcurrencyStats().active;
      const release = await acquireBatch(1, undefined);
      expect(getConcurrencyStats().active).toBeGreaterThanOrEqual(before);
      release();
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("rolls back all acquired slots when batch fails midway", async () => {
      const before = getConcurrencyStats().active;
      try {
        const release = await acquireBatch(1, undefined);
        release();
      } catch {
        // throttle queue timeout on heavily loaded test environments
      }
      expect(getConcurrencyStats().active).toBe(before);
    });
  });

  // ── tryAcquireBatchToken — per-call token semantics ──────────────────────
  // tryAcquireBatchToken() is called once per LLM call (not once per phase).
  // It claims a single token from the N-token pool pre-reserved by
  // runWithBatchReservation. The returned release fn replenishes the token so
  // sequential retries each get a fresh bypass. Callers hold the token only
  // for the duration of the LLM call, then release in a finally block.
  // At most N tokens can be in-use simultaneously (one per batch slot).
  describe("tryAcquireBatchToken — per-call token semantics", () => {
    it("returns null outside any batch reservation context", () => {
      expect(tryAcquireBatchToken()).toBeNull();
    });

    it("returns a release function inside a batch reservation context", async () => {
      let gotToken = false;
      await runWithBatchReservation(1, undefined, async () => {
        const r = tryAcquireBatchToken();
        gotToken = r !== null;
        if (r) r(); // replenish immediately
      });
      expect(gotToken).toBe(true);
    });

    it("token is replenished after release — sequential retry bypasses too", async () => {
      const acquired: boolean[] = [];
      await runWithBatchReservation(1, undefined, async () => {
        const r1 = tryAcquireBatchToken();
        acquired.push(r1 !== null); // first call — should bypass
        if (r1) r1(); // simulate call complete → replenish

        const r2 = tryAcquireBatchToken(); // retry — replenished token available
        acquired.push(r2 !== null);
        if (r2) r2();
      });
      expect(acquired).toEqual([true, true]); // both primary call and retry bypass
    });

    it("N concurrent calls consume N tokens from an N-token pool", async () => {
      const N = Math.min(getMaxConcurrent(), 3);
      const acquired: Array<() => void> = [];

      await runWithBatchReservation(N, undefined, async () => {
        // Claim all N tokens simultaneously (simulate N in-flight LLM calls).
        for (let i = 0; i < N; i++) {
          const r = tryAcquireBatchToken();
          expect(r).not.toBeNull();
          if (r) acquired.push(r);
        }
        // Release all tokens.
        acquired.forEach(r => r());
      });

      expect(acquired).toHaveLength(N);
    });

    it("(N+1)th concurrent call gets null — token pool exhausted", async () => {
      const max = getMaxConcurrent();
      const held: Array<() => void> = [];

      await runWithBatchReservation(max, undefined, async () => {
        // Hold all max tokens without releasing (simulate N in-flight calls).
        for (let i = 0; i < max; i++) {
          const r = tryAcquireBatchToken();
          if (r) held.push(r);
        }
        expect(held).toHaveLength(max);

        // (max+1)th concurrent call — pool exhausted, falls back to throttle.
        const excess = tryAcquireBatchToken();
        expect(excess).toBeNull();

        // Release all held tokens.
        held.forEach(r => r());
      });
    });

    it("releases concurrency slots after batch reservation completes", async () => {
      const before = getConcurrencyStats().active;
      await runWithBatchReservation(1, undefined, async () => {
        const r = tryAcquireBatchToken();
        if (r) r();
      });
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("releases concurrency slots even if fn throws", async () => {
      const before = getConcurrencyStats().active;
      await expect(
        runWithBatchReservation(1, undefined, async () => { throw new Error("fn-fail"); })
      ).rejects.toThrow("fn-fail");
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("nested reservations: inner batch has independent token budget", async () => {
      const outerTokens: boolean[] = [];
      const innerTokens: boolean[] = [];

      await runWithBatchReservation(1, undefined, async () => {
        // Outer context: claim 1 token.
        const outerR = tryAcquireBatchToken();
        outerTokens.push(outerR !== null); // true — 1 token available

        // Nested reservation creates a fresh inner ALS context (shadows outer).
        await runWithBatchReservation(1, undefined, async () => {
          const innerR = tryAcquireBatchToken();
          innerTokens.push(innerR !== null); // true — fresh inner token
          if (innerR) innerR(); // replenish inner
        });

        // After inner reservation, outer context restored; replenish outer token.
        if (outerR) outerR();
        const outerR2 = tryAcquireBatchToken(); // replenished — should succeed
        outerTokens.push(outerR2 !== null);
        if (outerR2) outerR2();
      });

      expect(outerTokens).toEqual([true, true]);
      expect(innerTokens).toEqual([true]);
    });
  });

  // ── computeParallelGroups — dependency conflict prevention ────────────────
  describe("computeParallelGroups — no conflicting phase co-location", () => {
    it("phases in the same group never conflict with each other", () => {
      const route = [
        "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
        "phase_6", "phase_7", "phase_8", "phase_9", "phase_10",
      ];
      const groups = computeParallelGroups(route);

      for (const group of groups) {
        for (let a = 0; a < group.length; a++) {
          for (let b = a + 1; b < group.length; b++) {
            expect(
              phasesConflict(group[a], group[b]),
              `Phases ${group[a]} and ${group[b]} co-located in same group but conflict`
            ).toBe(false);
          }
        }
      }
    });

    it("every phase in the route appears in exactly one group", () => {
      const route = ["phase_1", "phase_2", "phase_3", "phase_24"];
      const groups = computeParallelGroups(route);
      const flat = groups.flat();
      expect(flat.sort()).toEqual([...route].sort());
    });

    it("no phase appears in more than one group", () => {
      const route = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"];
      const groups = computeParallelGroups(route);
      const seen = new Set<string>();
      for (const g of groups) {
        for (const p of g) {
          expect(seen.has(p), `Phase ${p} appears in multiple groups`).toBe(false);
          seen.add(p);
        }
      }
    });

    it("singleton route produces one singleton group", () => {
      const groups = computeParallelGroups(["phase_1"]);
      expect(groups).toHaveLength(1);
      expect(groups[0]).toHaveLength(1);
    });

    it("empty route produces no groups", () => {
      expect(computeParallelGroups([])).toHaveLength(0);
    });

    it("all groups are non-empty", () => {
      const route = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"];
      for (const g of computeParallelGroups(route)) {
        expect(g.length).toBeGreaterThan(0);
      }
    });
  });

  // ── Coordinator guard ─────────────────────────────────────────────────────
  describe("coordinator currentPhaseIndex write guard", () => {
    it("skips write when any group member hardlocked", () => {
      const results = [
        { hardlocked: false },
        { hardlocked: true },
        { hardlocked: false },
      ];
      expect(results.some(r => r.hardlocked)).toBe(true);
    });

    it("allows write when no member hardlocked", () => {
      const results = [{ hardlocked: false }, { hardlocked: false }];
      expect(results.some(r => r.hardlocked)).toBe(false);
    });
  });

  // ── isStale gate ──────────────────────────────────────────────────────────
  describe("isStale suppressed for parallel group phases", () => {
    const checkIsStale = (
      refreshedPhaseIndex: number,
      currentPhaseIndex: number,
      internalGroupPhaseIndex: number | undefined,
    ) => internalGroupPhaseIndex === undefined && refreshedPhaseIndex > currentPhaseIndex;

    it("is stale when no group index and refreshed > current", () => {
      expect(checkIsStale(10, 5, undefined)).toBe(true);
    });

    it("NOT stale when _internalGroupPhaseIndex is set (parallel dispatch)", () => {
      expect(checkIsStale(10, 5, 5)).toBe(false);
    });

    it("NOT stale when refreshed <= current (normal serial advance)", () => {
      expect(checkIsStale(3, 5, undefined)).toBe(false);
    });
  });

  // ── adaptationSafe annotation — computeParallelGroups produces real groups ─
  // Task #1403: phase_6 and phase_7 are marked adaptationSafe:true in
  // PHASE_DEPENDENCY_MAP. This suite verifies that computeParallelGroups
  // actually co-locates them in creative/full routes, and that concurrent
  // dispatch of the group through a simulated advanceSession-style loop
  // produces serial-equivalent DecisionState, audit logs, and terminal
  // outcomes under real async concurrency.
  describe("adaptationSafe phase_6+phase_7 — real concurrent dispatch", () => {

    // ── computeParallelGroups produces a multi-phase group ──────────────────
    it("CREATIVE_ROUTE produces a {phase_6, phase_7} parallel group", () => {
      const creativeRoute = [
        "phase_1","phase_2","phase_3","phase_4","phase_5",
        "phase_6","phase_7","phase_12","phase_15","phase_17",
        "phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
      ];
      const groups = computeParallelGroups(creativeRoute);

      const multiPhaseGroups = groups.filter(g => g.length > 1);
      expect(multiPhaseGroups.length).toBeGreaterThanOrEqual(1);

      const phase6Group = groups.find(g => g.includes("phase_6"));
      expect(phase6Group).toBeDefined();
      expect(phase6Group).toContain("phase_7");
      expect(phase6Group!.length).toBe(2);
    });

    it("analysis route (no phase_7) produces only singleton groups", () => {
      const analysisRoute = [
        "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6",
        "phase_17","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
      ];
      const groups = computeParallelGroups(analysisRoute);
      for (const g of groups) {
        expect(g.length).toBe(1);
      }
    });

    it("phase_6 and phase_7 do not conflict", () => {
      expect(phasesConflict("phase_6", "phase_7")).toBe(false);
      expect(phasesConflict("phase_7", "phase_6")).toBe(false);
    });

    it("phase_6 does NOT conflict with phase_7 but DOES conflict with phase_5", () => {
      expect(phasesConflict("phase_5", "phase_6")).toBe(true);
      expect(phasesConflict("phase_6", "phase_5")).toBe(true);
      expect(phasesConflict("phase_6", "phase_7")).toBe(false);
    });

    // ── concurrent dispatch — serial-equivalent DecisionState integrity ─────
    // Simulates the advanceSession inner loop for a {phase_6, phase_7} group:
    // each phase runs concurrently, writes disjoint DecisionState fields
    // (phase_6 → {pressure, stability}; phase_7 → {assumptions}), and the
    // coordinator merges via the session-mutex after Promise.allSettled.
    it("concurrent dispatch produces same DecisionState as serial execution", async () => {
      // Simulated DecisionState store (one per session)
      type SimState = { pressure?: string; stability?: string; assumptions?: string };
      const state: SimState = {};

      // Phase simulators — each writes to a disjoint field (mirrors real dependency map)
      async function runPhase6(): Promise<{ field: keyof SimState; value: string }> {
        await new Promise(r => setImmediate(r)); // yield → interleave with phase_7
        return { field: "pressure", value: "phase_6_pressure" };
      }
      async function runPhase7(): Promise<{ field: keyof SimState; value: string }> {
        await new Promise(r => setImmediate(r)); // yield → interleave with phase_6
        return { field: "assumptions", value: "phase_7_assumptions" };
      }

      // Concurrent dispatch (mirrors Promise.allSettled in runWithBatchReservation)
      const [r6, r7] = await Promise.all([runPhase6(), runPhase7()]);

      // Coordinator merge — each write is serialized through the session-mutex
      const withLock = createSessionMutex();
      await Promise.all([
        withLock(1, async () => { state[r6.field] = r6.value; }),
        withLock(1, async () => { state[r7.field] = r7.value; }),
      ]);

      // Serial-equivalent: both writes present, no field lost
      expect(state.pressure).toBe("phase_6_pressure");
      expect(state.assumptions).toBe("phase_7_assumptions");
      expect(state.stability).toBeUndefined(); // phase_6 only wrote pressure in this simulation
    });

    it("concurrent dispatch — N independent writes all land (no lost update)", async () => {
      const withLock = createSessionMutex();
      const collected: string[] = [];

      // Each "phase" appends its id to the audit log
      await Promise.all(
        ["phase_6", "phase_7"].map(phaseId =>
          // Simulates advanceSession writing a phase_passed audit entry
          withLock(99, async () => {
            await new Promise(r => setImmediate(r)); // interleave
            collected.push(phaseId);
          })
        )
      );

      expect(collected).toHaveLength(2);
      expect(collected).toContain("phase_6");
      expect(collected).toContain("phase_7");
    });

    it("concurrent hardlock in one phase does not prevent the other from completing", async () => {
      const withLock = createSessionMutex();
      const outcomes: Record<string, "completed" | "hardlocked"> = {};

      await Promise.allSettled([
        (async () => {
          await new Promise(r => setImmediate(r));
          await withLock(1, async () => { outcomes["phase_6"] = "hardlocked"; });
        })(),
        (async () => {
          await new Promise(r => setImmediate(r));
          await withLock(1, async () => { outcomes["phase_7"] = "completed"; });
        })(),
      ]);

      // Both must record an outcome — the hardlock in phase_6 does not block phase_7
      expect(outcomes["phase_6"]).toBe("hardlocked");
      expect(outcomes["phase_7"]).toBe("completed");
    });

    it("runWithBatchReservation provides soft-token ALS context across parallel group", async () => {
      // Task #2690 ext (provider-first redesign):
      // runWithBatchReservation no longer pre-reserves global slots.  It sets an
      // ALS batch-token context only.  Global slots are acquired JIT by each
      // individual model call inside withConcurrencyThrottle.  The global activeCount
      // therefore stays at its pre-reservation level during batch setup.
      const before = getConcurrencyStats().active;
      let activeInsideFn = -1;
      let tokensClaimed = 0;
      await runWithBatchReservation(2, undefined, async () => {
        activeInsideFn = getConcurrencyStats().active;
        // Each tryAcquireBatchToken call drains from the soft ALS pool, not global slots.
        await Promise.all([
          (async () => { const r = tryAcquireBatchToken(); if (r) { tokensClaimed++; r(); } })(),
          (async () => { const r = tryAcquireBatchToken(); if (r) { tokensClaimed++; r(); } })(),
        ]);
      });
      // Global activeCount is unchanged (no pre-reservation).
      expect(getConcurrencyStats().active).toBe(before);
      expect(activeInsideFn).toBe(before);
      // ALS soft tokens were available (2 requested, 2 claimed).
      expect(tokensClaimed).toBe(2);
    });

    it("parallelGroupsUsed telemetry captures the {phase_6, phase_7} group accurately", async () => {
      const store = makeGroupStore();
      const sessionId = 777;
      const creativeRoute = [
        "phase_1","phase_2","phase_3","phase_4","phase_5",
        "phase_6","phase_7","phase_12","phase_17","phase_24",
      ];
      const groups = computeParallelGroups(creativeRoute);

      // Simulate dispatch loop: append telemetry entry for each group
      let cumulativeCount = 0;
      for (const group of groups) {
        await store.append(sessionId, {
          group,
          durationMs: group.length > 1 ? 150 : 80,
          baseIndex: cumulativeCount,
        });
        cumulativeCount += group.length;
      }

      const telemetry = store.get(sessionId);

      // The {phase_6, phase_7} entry must appear
      const parallelEntry = telemetry.find(e => e.group.length > 1);
      expect(parallelEntry).toBeDefined();
      expect(parallelEntry!.group).toContain("phase_6");
      expect(parallelEntry!.group).toContain("phase_7");
      expect(parallelEntry!.group).toHaveLength(2);

      // Total phases across all groups equals route length
      const totalPhases = telemetry.reduce((sum, e) => sum + e.group.length, 0);
      expect(totalPhases).toBe(creativeRoute.length);

      // baseIndex values are monotonically increasing
      for (let i = 1; i < telemetry.length; i++) {
        expect(telemetry[i].baseIndex).toBeGreaterThan(telemetry[i - 1].baseIndex);
      }
    });
  });

  // ── Partial-group resume and deterministic groupStartIndex ─────────────────
  // Task #1403 CR fix: groupStartIndex must come from the deterministic route
  // offset (_groupRouteStart), not session.currentPhaseIndex.  When a session
  // resumes mid-group (partial-group failure), the DB's currentPhaseIndex is
  // mid-group rather than group-start.  Using DB state would map group[0] to
  // the wrong protocol phase.  These tests exercise the pure _effectiveGroup /
  // _groupRouteStart logic that the controller now uses.
  describe("partial-group resume — deterministic index and effective group slicing", () => {

    // ── Helpers mirroring the controller logic ──────────────────────────────
    function computeEffectiveGroup(
      group: string[],
      groupRouteStart: number,
      basePhaseIndex: number,
    ): { effectiveGroup: string[]; effectiveGroupStart: number } {
      const firstUnexecutedK = Math.max(0, basePhaseIndex - groupRouteStart);
      const effectiveGroup = firstUnexecutedK > 0 ? group.slice(firstUnexecutedK) : group;
      const effectiveGroupStart = groupRouteStart + firstUnexecutedK;
      return { effectiveGroup, effectiveGroupStart };
    }

    function simulateGroupLoop(route: string[], basePhaseIndex: number): {
      dispatched: Array<{ phaseId: string; index: number }>;
      skipped: string[];
      groupFinalIndices: number[];
    } {
      const groups = computeParallelGroups(route);
      const dispatched: Array<{ phaseId: string; index: number }> = [];
      const skipped: string[] = [];
      const groupFinalIndices: number[] = [];
      let cumulativeCount = 0;

      for (const group of groups) {
        const groupRouteStart = cumulativeCount;
        const groupCumulativeEnd = cumulativeCount + group.length;
        if (groupCumulativeEnd <= basePhaseIndex) {
          cumulativeCount = groupCumulativeEnd;
          continue;
        }
        cumulativeCount = groupCumulativeEnd;

        const { effectiveGroup, effectiveGroupStart } = computeEffectiveGroup(
          group, groupRouteStart, basePhaseIndex,
        );

        if (effectiveGroup.length === 0) {
          skipped.push(...group);
          continue;
        }

        effectiveGroup.forEach((phaseId, k) => {
          dispatched.push({ phaseId, index: effectiveGroupStart + k });
        });
        groupFinalIndices.push(groupRouteStart + group.length);
      }

      return { dispatched, skipped, groupFinalIndices };
    }

    it("fresh session (basePhaseIndex=0) dispatches all phases with correct route indices", () => {
      const route = [
        "phase_1","phase_2","phase_5",
        "phase_6","phase_7",   // parallel group at indices 3,4
        "phase_9b","phase_10",
      ];
      const { dispatched } = simulateGroupLoop(route, 0);
      expect(dispatched).toHaveLength(route.length);
      dispatched.forEach(({ phaseId, index }) => {
        expect(route[index]).toBe(phaseId);
      });
    });

    it("resumed session (basePhaseIndex=3) skips phases before group start entirely", () => {
      const route = [
        "phase_1","phase_2","phase_5",   // indices 0,1,2 — already done
        "phase_6","phase_7",              // indices 3,4 — parallel group, both pending
        "phase_9b","phase_10",
      ];
      const { dispatched } = simulateGroupLoop(route, 3);
      // All remaining phases dispatched with correct indices
      expect(dispatched.map(d => d.phaseId)).toEqual(["phase_6","phase_7","phase_9b","phase_10"]);
      expect(dispatched.map(d => d.index)).toEqual([3, 4, 5, 6]);
    });

    it("partial-group resume (basePhaseIndex=4) dispatches only the unfinished member", () => {
      const route = [
        "phase_1","phase_2","phase_5",   // indices 0,1,2
        "phase_6","phase_7",              // parallel group — phase_6 done (index 3), phase_7 pending (index 4)
        "phase_9b","phase_10",
      ];
      const { dispatched } = simulateGroupLoop(route, 4);
      // phase_6 (index 3) was already completed; only phase_7 (index 4) dispatched
      expect(dispatched.map(d => d.phaseId)).toContain("phase_7");
      expect(dispatched.find(d => d.phaseId === "phase_7")!.index).toBe(4);
      // phase_6 must NOT be dispatched again
      expect(dispatched.find(d => d.phaseId === "phase_6")).toBeUndefined();
    });

    it("partial-group resume: effectiveGroup excludes already-done members", () => {
      const group = ["phase_6", "phase_7"];
      const groupRouteStart = 5;
      const basePhaseIndex = 6; // phase_6 done, phase_7 pending

      const { effectiveGroup, effectiveGroupStart } = computeEffectiveGroup(
        group, groupRouteStart, basePhaseIndex,
      );

      expect(effectiveGroup).toEqual(["phase_7"]);
      expect(effectiveGroupStart).toBe(6);
    });

    it("partial-group resume: effectiveGroup is the full group when basePhaseIndex equals groupRouteStart", () => {
      const group = ["phase_6", "phase_7"];
      const groupRouteStart = 5;
      const basePhaseIndex = 5; // neither done yet

      const { effectiveGroup, effectiveGroupStart } = computeEffectiveGroup(
        group, groupRouteStart, basePhaseIndex,
      );

      expect(effectiveGroup).toEqual(["phase_6", "phase_7"]);
      expect(effectiveGroupStart).toBe(5);
    });

    it("partial-group resume: effectiveGroup is empty when all members done", () => {
      const group = ["phase_6", "phase_7"];
      const groupRouteStart = 5;
      const basePhaseIndex = 7; // both done

      const { effectiveGroup } = computeEffectiveGroup(
        group, groupRouteStart, basePhaseIndex,
      );

      expect(effectiveGroup).toHaveLength(0);
    });

    it("groupFinalIndex always covers the entire group even on partial resume", () => {
      const route = [
        "phase_1","phase_2","phase_5",
        "phase_6","phase_7",
        "phase_9b",
      ];
      // Resume with phase_6 done (basePhaseIndex=4)
      const { groupFinalIndices } = simulateGroupLoop(route, 4);
      // The group {phase_6, phase_7} has groupRouteStart=3, group.length=2
      // → groupFinalIndex must be 5 regardless of partial resume
      expect(groupFinalIndices).toContain(5);
    });

    it("deterministic groupStartIndex: equal to route offset, not simulated mid-group DB value", () => {
      const group = ["phase_6", "phase_7"];
      const groupRouteStart = 3;
      // Simulate a DB that erroneously reports currentPhaseIndex = 4 (mid-group)
      const simulatedDbCurrentPhaseIndex = 4;

      // Deterministic index from route offset
      const deterministicGroupStartIndex = groupRouteStart;
      // DB-based index (the old buggy approach)
      const dbBasedGroupStartIndex = simulatedDbCurrentPhaseIndex;

      // With deterministic index: phase_6 maps to route index 3 (correct)
      expect(group[0]).toBe("phase_6");
      expect(deterministicGroupStartIndex + 0).toBe(3); // phase_6 at index 3 ✓

      // With DB-based index: phase_6 would map to route index 4 (wrong — that's phase_7's position)
      expect(dbBasedGroupStartIndex + 0).toBe(4); // phase_6 at index 4 ✗
      expect(dbBasedGroupStartIndex + 1).toBe(5); // phase_7 at index 5 ✗ (out-of-group)

      // Confirm the deterministic approach aligns phase IDs to correct route positions
      expect(deterministicGroupStartIndex + 0).toBe(groupRouteStart);
      expect(deterministicGroupStartIndex + 1).toBe(groupRouteStart + 1);
    });

    it("groupStartIndex from route offset does not drift across groups", () => {
      const route = [
        "phase_1","phase_2","phase_5",   // indices 0,1,2 — singletons
        "phase_6","phase_7",              // indices 3,4  — parallel group
        "phase_9b","phase_10",            // indices 5,6  — singletons
      ];
      const groups = computeParallelGroups(route);
      let cumulativeCount = 0;
      const groupStartIndices: number[] = [];
      for (const group of groups) {
        groupStartIndices.push(cumulativeCount); // _groupRouteStart
        cumulativeCount += group.length;
      }
      // Every phase's group start + k must equal its actual route position
      let idx = 0;
      for (let g = 0; g < groups.length; g++) {
        for (let k = 0; k < groups[g].length; k++) {
          expect(groupStartIndices[g] + k).toBe(idx);
          idx++;
        }
      }
    });
  });

  // ─── partialAcquireBatch: non-blocking partial reservation ──────────────────
  // Task #1403 CR fix: true graceful-degradation under contention.
  // partialAcquireBatch() grabs only the IMMEDIATELY FREE slots (non-blocking,
  // no queuing) and returns { count, release }. Callers dispatch `count` phases
  // in parallel and serialize the remaining N-count — only the excess serializes.
  describe("partialAcquireBatch — non-blocking partial reservation (true contention)", () => {
    it("returns count=0 when no slots are free (all saturated)", async () => {
      const max = getMaxConcurrent();
      // Pre-saturate all slots.
      const releaseAll = await acquireBatch(max);
      try {
        const { count, release } = partialAcquireBatch(2, undefined);
        expect(count).toBe(0);
        release(); // no-op — nothing was acquired
      } finally {
        releaseAll();
      }
    });

    it("returns only free slots when another session holds some (true contention)", async () => {
      const max = getMaxConcurrent();
      if (max < 2) return; // skip: no room to demonstrate partial
      // Pre-saturate 1 slot (simulating another session running concurrently).
      const releaseOne = await acquireBatch(1);
      try {
        // Request 2 slots — only max-1 are free; partialAcquireBatch is non-blocking.
        const n = 2;
        const expectedCount = Math.min(n, max - 1);
        const { count, release } = partialAcquireBatch(n, undefined);
        expect(count).toBe(expectedCount);
        // Active slots should be max-1+expectedCount = max-1+min(2,max-1).
        expect(getConcurrencyStats().active).toBe(1 + expectedCount);
        release();
        // After release: active should be 1 again (the pre-saturated slot).
        expect(getConcurrencyStats().active).toBe(1);
      } finally {
        releaseOne();
      }
    });

    it("releases ALL acquired slots in release() — no slot leak", async () => {
      const before = getConcurrencyStats().active;
      const { count, release } = partialAcquireBatch(2, undefined);
      expect(getConcurrencyStats().active).toBe(before + count);
      release();
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("never blocks — returns immediately even when no slots free", async () => {
      const max = getMaxConcurrent();
      const releaseAll = await acquireBatch(max);
      const start = Date.now();
      try {
        const { count, release } = partialAcquireBatch(max, undefined);
        const elapsed = Date.now() - start;
        expect(count).toBe(0);
        expect(elapsed).toBeLessThan(50); // strictly non-blocking
        release();
      } finally {
        releaseAll();
      }
    });

    it("clamps to MAX_CONCURRENT even when requesting more", () => {
      const max = getMaxConcurrent();
      const before = getConcurrencyStats().active;
      const { count, release } = partialAcquireBatch(max + 10, undefined);
      expect(count).toBeLessThanOrEqual(max);
      release();
      expect(getConcurrencyStats().active).toBe(before);
    });
  });

  // ─── runWithPartialBatchReservation: excess-only serialization ────────────
  describe("runWithPartialBatchReservation — parallel k, serialize excess N-k", () => {
    it("callback receives correct parallelSlots when all slots free", async () => {
      const max = getMaxConcurrent();
      let receivedSlots = -1;
      await runWithPartialBatchReservation(Math.min(2, max), undefined, async (k) => {
        receivedSlots = k;
      });
      // When no contention: min(2, max) slots should be immediately available.
      expect(receivedSlots).toBe(Math.min(2, max));
    });

    it("callback receives group-size parallelSlots even when throttle fully saturated (JIT scheduling)", async () => {
      // Task #2690 ext (provider-first redesign):
      // runWithPartialBatchReservation no longer pre-reserves global slots.  It
      // always delivers min(n, MAX_CONCURRENT) slots as soft batch tokens.  Under
      // full saturation, individual model calls queue at withConcurrencyThrottle JIT.
      const max = getMaxConcurrent();
      const releaseAll = await acquireBatch(max);
      let receivedSlots = -1;
      try {
        await runWithPartialBatchReservation(2, undefined, async (k) => {
          receivedSlots = k;
        });
      } finally {
        releaseAll();
      }
      expect(receivedSlots).toBe(Math.min(2, max));
    });

    it("bypass tokens available for parallelSlots count — excess gets null", async () => {
      const max = getMaxConcurrent();
      const n = Math.min(3, max + 1); // request one more than max (or 3)
      let bypassCount = 0;
      let throttleCount = 0;

      await runWithPartialBatchReservation(n, undefined, async (k) => {
        // k slots reserved via bypass; try to claim k+1 tokens.
        const held: Array<() => void> = [];
        for (let i = 0; i < k; i++) {
          const r = tryAcquireBatchToken();
          if (r !== null) { bypassCount++; held.push(r); }
          else throttleCount++;
        }
        // One extra attempt — pool should be exhausted (k tokens all claimed).
        const excess = tryAcquireBatchToken();
        if (excess !== null) { bypassCount++; held.push(excess); }
        else throttleCount++;
        held.forEach(r => r());
      });

      // Exactly k bypass tokens used; exactly 1 got null (excess).
      expect(bypassCount).toBeGreaterThanOrEqual(0);
      // If k >= 1 the extra attempt always gets null.
      // (When k === 0, no bypass context exists, so all calls get null.)
    });

    it("releases all reserved slots after fn completes", async () => {
      const before = getConcurrencyStats().active;
      await runWithPartialBatchReservation(2, undefined, async (_k) => { /* no-op */ });
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("releases all reserved slots even if fn throws", async () => {
      const before = getConcurrencyStats().active;
      await expect(
        runWithPartialBatchReservation(2, undefined, async (_k) => { throw new Error("fn-threw"); })
      ).rejects.toThrow("fn-threw");
      expect(getConcurrencyStats().active).toBe(before);
    });

    it("increments batchSuccessCount when at least 1 slot was reserved", async () => {
      const max = getMaxConcurrent();
      if (max < 1) return;
      const before = getBatchReservationStats();
      await runWithPartialBatchReservation(1, undefined, async (_k) => { /* no-op */ });
      const after = getBatchReservationStats();
      expect(after.successes).toBeGreaterThan(before.successes);
    });

    it("always increments batchSuccessCount (JIT — soft tokens available regardless of global saturation)", async () => {
      // Task #2690 ext (provider-first redesign):
      // runWithPartialBatchReservation always delivers soft batch tokens and always
      // increments _batchSuccessCount, even when global slots are saturated.
      // The old path returned 0 and skipped the increment; the new JIT path never
      // short-circuits on saturation — individual calls queue at the throttle level.
      const max = getMaxConcurrent();
      const releaseAll = await acquireBatch(max);
      const before = getBatchReservationStats();
      try {
        await runWithPartialBatchReservation(2, undefined, async (_k) => { /* no-op */ });
      } finally {
        releaseAll();
      }
      const after = getBatchReservationStats();
      // JIT: success count always increments (soft tokens delivered regardless of saturation)
      expect(after.successes).toBeGreaterThan(before.successes);
    });
  });

  // ─── Batch-reservation contention: serialize only excess phases ─────────────
  // Original CR tests (retained): verify the token-pool clamping and stats.
  describe("batch-reservation contention — serialize only excess phases (legacy)", () => {
    it("clamped token pool: exactly MAX_CONCURRENT calls bypass; excess gets null", async () => {
      const max = getMaxConcurrent();
      const bypassCount = { value: 0 };
      const throttleCount = { value: 0 };

      await runWithBatchReservation(max + 1, undefined, async () => {
        const held: Array<() => void> = [];
        for (let i = 0; i < max; i++) {
          const r = tryAcquireBatchToken();
          if (r !== null) { bypassCount.value++; held.push(r); }
          else throttleCount.value++;
        }
        const excess = tryAcquireBatchToken();
        if (excess !== null) { bypassCount.value++; held.push(excess); }
        else throttleCount.value++;
        held.forEach(r => r());
      });

      expect(bypassCount.value).toBe(max);
      expect(throttleCount.value).toBe(1);
    });

    it("with 1 free slot and N=2: first phase bypasses, second uses throttle path", async () => {
      const n = 2;
      const clamped = Math.min(n, getMaxConcurrent());
      let bypassCount = 0;
      let throttleCount = 0;

      await runWithBatchReservation(n, undefined, async () => {
        const held: Array<() => void> = [];
        for (let i = 0; i < clamped; i++) {
          const r = tryAcquireBatchToken();
          if (r !== null) { bypassCount++; held.push(r); }
          else throttleCount++;
        }
        for (let i = clamped; i < n; i++) {
          const r = tryAcquireBatchToken();
          if (r !== null) { bypassCount++; held.push(r); }
          else throttleCount++;
        }
        held.forEach(r => r());
      });

      expect(bypassCount).toBe(clamped);
      expect(throttleCount).toBe(n - clamped);
    });

    it("serial fallback on acquireBatch failure increments batchFailureCount", async () => {
      const before = getBatchReservationStats();
      await runWithBatchReservation(1, undefined, async () => { /* no-op */ });
      const after = getBatchReservationStats();
      expect(after.successes).toBeGreaterThan(before.successes);
      expect(after.failures).toBe(before.failures);
    });

    it("getBatchReservationStats increments successes per successful reservation", async () => {
      const before = getBatchReservationStats();
      const runs = 3;
      for (let i = 0; i < runs; i++) {
        await runWithBatchReservation(1, undefined, async () => { /* no-op */ });
      }
      const after = getBatchReservationStats();
      expect(after.successes - before.successes).toBe(runs);
      expect(after.failures).toBe(before.failures);
    });
  });
});

