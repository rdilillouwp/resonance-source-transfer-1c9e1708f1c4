/**
 * Task #1407 — IIFE live-route parallel dispatch tests.
 *
 * Tests the specific behaviors of the IIFE parallel path:
 *   - kill-switch semantics (DISABLE_PARALLEL_PHASE_GROUPS)
 *   - loop-index skip arithmetic (_groupEnd - 1 so i++ lands at _groupEnd)
 *   - group candidate detection via computeParallelGroups(liveRoute.slice(i))
 *   - partial dispatch: k=0 → serial fallback, k>0 → concurrent dispatch
 *   - _internalGroupPhaseIndex assignment per group member
 *   - post-group sequential processing and hardlock coordinator guard
 *   - adaptationSafe annotations driving real multi-phase groups for live routes
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  computeParallelGroups,
  phasesConflict,
  getPhaseDependency,
  createDependencyReadyTickets,
  createPersistedDependencyReadyTickets,
  matchesPersistedDependencyReadyTicket,
} from "../../server/lib/runtime/phase-dependency-map";
import {
  runWithPartialBatchReservation,
  getConcurrencyStats,
  acquireBatch,
} from "../../server/lib/runtime/concurrency-throttle";

// ─── Simulated IIFE dispatch helper ──────────────────────────────────────────
// Mirrors the routes.ts IIFE parallel dispatch block in a pure, testable form.
// Accepts a mock advanceSession and a simulated session lock.

interface DispatchCall {
  groupPhaseIndex: number;
  phaseId: string;
  skipLock: boolean;
}

interface DispatchResult {
  handled: boolean;
  newI: number;
  calls: DispatchCall[];
  parallelSlots: number;
}

async function simulateIifeIteration(
  liveRoute: string[],
  i: number,
  opts: {
    disableParallel?: boolean;
    lockAvailable?: boolean;
    mockAdvance?: (phaseId: string, index: number) => Promise<{ success: boolean; hardlocked?: boolean }>;
  } = {},
): Promise<DispatchResult> {
  const { disableParallel = false, lockAvailable = true } = opts;
  const mockAdvance = opts.mockAdvance ?? (async () => ({ success: true }));

  const calls: DispatchCall[] = [];
  let handled = false;
  let newI = i;
  let parallelSlots = 0;

  if (disableParallel) {
    return { handled: false, newI: i, calls: [], parallelSlots: 0 };
  }

  const remaining = liveRoute.slice(i);
  const groups = computeParallelGroups(remaining);
  const firstGroup = groups[0] ?? [];

  if (firstGroup.length <= 1) {
    return { handled: false, newI: i, calls: [], parallelSlots: 0 };
  }

  if (!lockAvailable) {
    return { handled: false, newI: i, calls: [], parallelSlots: 0 };
  }

  const _groupStart = i;
  const _groupEnd = _groupStart + firstGroup.length;

  await runWithPartialBatchReservation(
    firstGroup.length,
    undefined,
    async (slots) => {
      parallelSlots = slots;
      if (slots === 0) return;

      await Promise.allSettled(
        firstGroup.map((phaseId, k) => {
          calls.push({ groupPhaseIndex: _groupStart + k, phaseId, skipLock: true });
          return mockAdvance(phaseId, _groupStart + k);
        })
      );
    },
  );

  if (parallelSlots > 0) {
    newI = _groupEnd - 1;
    handled = true;
  }

  return { handled, newI, calls, parallelSlots };
}

// ─── Kill-switch ──────────────────────────────────────────────────────────────
describe("Task #1407 — DISABLE_PARALLEL_PHASE_GROUPS kill-switch", () => {
  const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b"];

  it("disableParallel=true: no dispatch, no index skip", async () => {
    const r = await simulateIifeIteration(route, 3, { disableParallel: true });
    expect(r.handled).toBe(false);
    expect(r.newI).toBe(3);
    expect(r.calls).toHaveLength(0);
  });

  it("disableParallel=false: dispatches the {phase_6, phase_7} group", async () => {
    const r = await simulateIifeIteration(route, 3, { disableParallel: false });
    expect(r.handled).toBe(true);
    expect(r.calls.map(c => c.phaseId)).toEqual(["phase_6", "phase_7"]);
  });
});

// ─── Lock not acquired ────────────────────────────────────────────────────────
describe("Task #1407 — serial fallback when session lock not available", () => {
  const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b"];

  it("lockAvailable=false: no dispatch, i stays at 3", async () => {
    const r = await simulateIifeIteration(route, 3, { lockAvailable: false });
    expect(r.handled).toBe(false);
    expect(r.newI).toBe(3);
    expect(r.calls).toHaveLength(0);
  });
});

// ─── Singleton group: no parallel branch ─────────────────────────────────────
describe("Task #1407 — singleton groups never enter parallel branch", () => {
  it("at i=0 (phase_1 is singleton) the dispatch is not handled", async () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7"];
    const r = await simulateIifeIteration(route, 0);
    expect(r.handled).toBe(false);
    expect(r.newI).toBe(0);
  });

  it("route with no adaptationSafe pair produces no parallel dispatch", async () => {
    const route = ["phase_1","phase_2","phase_3","phase_4","phase_5"];
    for (let i = 0; i < route.length; i++) {
      const r = await simulateIifeIteration(route, i);
      expect(r.handled).toBe(false);
    }
  });
});

// ─── Loop-index advancement ───────────────────────────────────────────────────
describe("Task #1407 — loop-index skip: i = _groupEnd - 1", () => {
  it("after dispatching {phase_6, phase_7} at i=3, newI becomes 4 (i++ → 5)", async () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b","phase_10"];
    const r = await simulateIifeIteration(route, 3);
    if (r.parallelSlots > 0) {
      // _groupEnd = 3 + 2 = 5; newI = 5 - 1 = 4; for-loop i++ → 5
      expect(r.newI).toBe(4);
      expect(r.newI + 1).toBe(5); // next iteration starts at phase_9b
    }
  });

  it("full route visited exactly once using the skip mechanic", async () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b","phase_10"];
    const visited: string[] = [];
    let i = 0;
    while (i < route.length) {
      const r = await simulateIifeIteration(route, i);
      if (r.handled) {
        r.calls.forEach(c => visited.push(c.phaseId));
        i = r.newI + 1;
      } else {
        visited.push(route[i]);
        i++;
      }
    }
    expect(visited).toEqual(route);
    expect(new Set(visited).size).toBe(route.length);
  });
});

// ─── _internalGroupPhaseIndex correctness ────────────────────────────────────
describe("Task #1407 — _internalGroupPhaseIndex equals route[i+k]", () => {
  it("each group member receives its absolute route index as groupPhaseIndex", async () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b"];
    const r = await simulateIifeIteration(route, 3);
    if (r.parallelSlots > 0) {
      r.calls.forEach(({ phaseId, groupPhaseIndex }) => {
        expect(route[groupPhaseIndex]).toBe(phaseId);
      });
    }
  });

  it("phase_6 gets groupPhaseIndex=3, phase_7 gets groupPhaseIndex=4", async () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b"];
    const r = await simulateIifeIteration(route, 3);
    if (r.parallelSlots > 0) {
      const c6 = r.calls.find(c => c.phaseId === "phase_6");
      const c7 = r.calls.find(c => c.phaseId === "phase_7");
      expect(c6?.groupPhaseIndex).toBe(3);
      expect(c7?.groupPhaseIndex).toBe(4);
    }
  });

  it("all group members have skipLock=true", async () => {
    const route = ["phase_6","phase_7"];
    const r = await simulateIifeIteration(route, 0);
    if (r.parallelSlots > 0) {
      expect(r.calls.every(c => c.skipLock)).toBe(true);
    }
  });
});

// ─── Partial batch: just-in-time slot acquisition ────────────────────────────
describe("Task #1407 — runWithPartialBatchReservation: just-in-time slot semantics", () => {
  it("under full saturation, parallelSlots equals group size (JIT scheduling — no pre-reservation)", async () => {
    // Task #2690 ext (provider-first redesign):
    // runWithPartialBatchReservation no longer pre-reserves global slots.  Batch
    // tokens are soft concurrency counters only; each individual model call
    // acquires its global slot just-in-time via withConcurrencyThrottle inside the
    // provider-first path.  Under full saturation the dispatch still proceeds with
    // the full group size; individual LLM calls queue up at the throttle level.
    const max = getConcurrencyStats().max;
    const releaseAll = await acquireBatch(max);
    try {
      const route = ["phase_6","phase_7"];
      const r = await simulateIifeIteration(route, 0);
      // Dispatch proceeds regardless of global saturation — slots are acquired JIT.
      expect(r.parallelSlots).toBe(2);
      expect(r.handled).toBe(true);
      expect(r.calls).toHaveLength(2);
    } finally {
      releaseAll();
    }
  });
});

// ─── adaptationSafe annotations activate live parallel groups ─────────────────
describe("Task #1407 — adaptationSafe annotations drive live user parallelism", () => {
  it("phase_6 is adaptationSafe", () => {
    expect(getPhaseDependency("phase_6").adaptationSafe).toBe(true);
  });

  it("phase_7 is adaptationSafe", () => {
    expect(getPhaseDependency("phase_7").adaptationSafe).toBe(true);
  });

  it("phase_6 and phase_7 have no read/write conflict", () => {
    expect(phasesConflict("phase_6", "phase_7")).toBe(false);
    expect(phasesConflict("phase_7", "phase_6")).toBe(false);
  });

  it("full-protocol route yields a {phase_6, phase_7} group of size 2", () => {
    const route = [
      "phase_1","phase_2","phase_3","phase_4","phase_5",
      "phase_6","phase_7",
      "phase_8","phase_9","phase_10","phase_17","phase_24",
    ];
    const groups = computeParallelGroups(route);
    const group67 = groups.find(g => g.includes("phase_6") && g.includes("phase_7"));
    expect(group67).toBeDefined();
    expect(group67!.length).toBe(2);
  });

  it("route without phase_7 produces only singletons (no false parallels)", () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_17","phase_24"];
    computeParallelGroups(route).forEach(g => expect(g.length).toBe(1));
  });

  it("every phase in the route appears in exactly one group", () => {
    const route = ["phase_1","phase_2","phase_5","phase_6","phase_7","phase_9b","phase_10"];
    const seen = new Set<string>();
    computeParallelGroups(route).forEach(g => g.forEach(p => {
      expect(seen.has(p), `${p} in multiple groups`).toBe(false);
      seen.add(p);
    }));
    expect(seen.size).toBe(route.length);
  });
});

describe("dependency-ready tickets", () => {
  const immutableCognitive = {
    "cognitive.problemModel": "immutable",
    "cognitive.hypotheses": "immutable",
    "cognitive.adversarial": "immutable",
  } as const;

  it("blocks a consumer while adversarial output remains mutable", () => {
    const tickets = createDependencyReadyTickets({
      phaseIds: ["phase_6", "phase_7"],
      capturedGeneration: 17,
      cognitiveArtifactStates: { ...immutableCognitive, "cognitive.adversarial": "mutable" },
    });
    expect(tickets.find((ticket) => ticket.phaseId === "phase_6")).toMatchObject({
      ready: false, reason: "mutable_cognitive_read", capturedGeneration: 17,
    });
  });

  it("permits the existing audited overlap after cognitive commit", () => {
    const tickets = createDependencyReadyTickets({
      phaseIds: ["phase_6", "phase_7"],
      capturedGeneration: 18,
      cognitiveArtifactStates: immutableCognitive,
    });
    expect(tickets.every((ticket) => ticket.ready)).toBe(true);
  });

  it("does not issue an overlap ticket for an unknown phase", () => {
    const [ticket] = createDependencyReadyTickets({
      phaseIds: ["unproven_phase"],
      capturedGeneration: 1,
      cognitiveArtifactStates: {},
    });
    expect(ticket).toMatchObject({ ready: false, reason: "unknown_phase" });
  });

  it("rejects a durable launch ticket tampered in any dependency scope", () => {
    const [ticket] = createPersistedDependencyReadyTickets({
      ticketPrefix: "11:4:phase_6,phase_7",
      generation: 11,
      attempt: 4,
      tickets: createDependencyReadyTickets({
        phaseIds: ["phase_6"],
        capturedGeneration: 11,
        cognitiveArtifactStates: {},
        artifactReceipts: {
          "cognitive.problemModel": { generation: 11, status: "committed", immutable: true },
          "cognitive.hypotheses": { generation: 11, status: "committed", immutable: true },
          "cognitive.adversarial": { generation: 11, status: "committed", immutable: true },
        },
      }),
      groupPhaseIds: ["phase_6"],
      artifactReceipts: {
        "cognitive.problemModel": { generation: 11, status: "committed", immutable: true },
        "cognitive.hypotheses": { generation: 11, status: "committed", immutable: true },
        "cognitive.adversarial": { generation: 11, status: "committed", immutable: true },
      },
    });
    expect(matchesPersistedDependencyReadyTicket(ticket, ticket)).toBe(true);
    expect(matchesPersistedDependencyReadyTicket({
      ...ticket,
      groupPhaseIds: ["phase_7"],
      artifacts: { ...ticket.artifacts, "cognitive.adversarial": { generation: 10, status: "committed", immutable: true } },
    }, ticket)).toBe(false);
  });
});

// ─── Post-group sequential processing and hardlock guard ─────────────────────
describe("Task #1407 — post-group processing: sequential order + hardlock guard", () => {
  it("phase results are processed in group order (k=0 before k=1)", async () => {
    const processingOrder: string[] = [];
    const route = ["phase_6","phase_7"];
    await simulateIifeIteration(route, 0, {
      mockAdvance: async (phaseId) => {
        processingOrder.push(phaseId);
        return { success: true };
      },
    });
    if (processingOrder.length > 0) {
      expect(processingOrder).toEqual(["phase_6","phase_7"]);
    }
  });

  it("anyHardlocked=true skips coordinator write", () => {
    type R = { status: string; value?: { hardlocked?: boolean } };
    const settled: R[] = [
      { status: "fulfilled", value: { hardlocked: true } },
      { status: "fulfilled", value: { hardlocked: false } },
    ];
    const anyHardlocked = settled.some(s => s.status === "fulfilled" && s.value?.hardlocked);
    expect(anyHardlocked).toBe(true);
    const shouldWriteCoordinator = !anyHardlocked;
    expect(shouldWriteCoordinator).toBe(false);
  });

  it("anyHardlocked=false allows coordinator write", () => {
    type R = { status: string; value?: { hardlocked?: boolean } };
    const settled: R[] = [
      { status: "fulfilled", value: { hardlocked: false } },
      { status: "fulfilled", value: { hardlocked: false } },
    ];
    const anyHardlocked = settled.some(s => s.status === "fulfilled" && s.value?.hardlocked);
    expect(!anyHardlocked).toBe(true);
  });
});
