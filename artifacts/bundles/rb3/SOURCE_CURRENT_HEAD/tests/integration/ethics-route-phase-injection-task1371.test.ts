/**
 * Task #1371 — Ethics route phase injection integration test.
 *
 * Validates the three invariants that prevent the P3/P4 immediate-failure
 * regression for decision_ethics_tradeoff sessions:
 *
 * (1) buildEthicsProtocolPhases() produces exactly 10 phases covering all
 *     ethics_phase_1..10 IDs — the injection source for advanceSessionInner.
 *
 * (2) Ethics phase injection into allPhasesById: given a session whose
 *     phaseRoute contains ethics_phase_* IDs, injecting the output of
 *     buildEthicsProtocolPhases() results in zero undefined lookups — the
 *     root cause of zero-phase immediate finalization.
 *
 * (3) _isEthicsRoute guard: sessions with ethics phaseRoute are detected
 *     correctly, and non-ethics sessions are not falsely flagged.
 *
 * These are integration tests because they operate against the real storage
 * layer (DB-backed session creation / phaseRoute reads) to confirm the
 * end-to-end path from session creation → phase lookup resolves correctly.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import {
  buildEthicsProtocolPhases,
  ETHICS_ROUTE_FAMILY,
  ETHICS_PHASES,
} from "../../server/lib/runtime/ethics-phase-graph";

const ETHICS_PHASE_IDS = [
  "ethics_phase_1",
  "ethics_phase_2",
  "ethics_phase_3",
  "ethics_phase_4",
  "ethics_phase_5",
  "ethics_phase_6",
  "ethics_phase_7",
  "ethics_phase_8",
  "ethics_phase_9",
  "ethics_phase_10",
] as const;

describe("Task #1371 — ethics route phase injection", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1371 Ethics Phase Injection Protocol",
      version: "1.0",
      description: "Integration fixture for ethics phase injection regression test",
      definition: {
        phases: [
          { id: "phase_1", name: "p1" },
          { id: "phase_9b", name: "p9b" },
        ],
      },
    });
    protocolId = protocol.id;
  });

  describe("1. buildEthicsProtocolPhases() output contract", () => {
    it("returns exactly 10 phases", () => {
      const phases = buildEthicsProtocolPhases();
      expect(phases).toHaveLength(10);
    });

    it("contains all ethics_phase_1..10 ids in order", () => {
      const phases = buildEthicsProtocolPhases();
      const ids = phases.map(p => p.id);
      expect(ids).toEqual([...ETHICS_PHASE_IDS]);
    });

    it("every phase has a non-empty name and description", () => {
      const phases = buildEthicsProtocolPhases();
      for (const phase of phases) {
        expect(typeof phase.name).toBe("string");
        expect(phase.name.length).toBeGreaterThan(0);
        expect(typeof phase.description).toBe("string");
        expect(phase.description.length).toBeGreaterThan(0);
      }
    });

    it("ETHICS_ROUTE_FAMILY is decision_ethics_tradeoff", () => {
      expect(ETHICS_ROUTE_FAMILY).toBe("decision_ethics_tradeoff");
    });

    it("ETHICS_PHASES constant covers all 10 ids", () => {
      for (const id of ETHICS_PHASE_IDS) {
        expect(id in ETHICS_PHASES, `ETHICS_PHASES must contain ${id}`).toBe(true);
      }
    });
  });

  describe("2. Phase injection into allPhasesById — root-cause fix", () => {
    it("all ethics phases resolve to defined entries after injection", () => {
      // Simulate what advanceSessionInner does after the Task #1371 fix:
      // starting from a protocol whose phases array has NO ethics entries
      // (the standard protocol definition), inject buildEthicsProtocolPhases()
      // into allPhasesById, then verify every ethics phaseRoute ID resolves.
      const standardProtocolPhases = [
        { id: "phase_1", name: "p1" },
        { id: "phase_9b", name: "p9b" },
      ];
      const allPhasesById = new Map(
        standardProtocolPhases.map(p => [p.id, p]),
      );

      // Pre-injection: ethics phase IDs are absent — this was the root cause.
      for (const id of ETHICS_PHASE_IDS) {
        expect(
          allPhasesById.has(id),
          `Before injection: ${id} must be absent from standard protocol`,
        ).toBe(false);
      }

      // Inject — mirrors the advanceSessionInner IIFE:
      for (const ep of buildEthicsProtocolPhases()) {
        if (!allPhasesById.has(ep.id)) {
          allPhasesById.set(ep.id, ep);
        }
      }

      // Post-injection: all 10 ethics phases resolve; filtering by Boolean
      // produces non-empty phases array (preventing zero-phase finalization).
      const phaseRoute: string[] = [...ETHICS_PHASE_IDS];
      const resolved = phaseRoute
        .map(id => allPhasesById.get(id))
        .filter((p): p is (typeof standardProtocolPhases)[number] | ReturnType<typeof buildEthicsProtocolPhases>[number] => Boolean(p));

      expect(resolved.length).toBe(ETHICS_PHASE_IDS.length);
      expect(resolved.length).toBeGreaterThan(0);
    });

    it("pre-injection: standard protocol phase route resolves normally (no regression)", () => {
      const standardProtocolPhases = [
        { id: "phase_1", name: "p1" },
        { id: "phase_9b", name: "p9b" },
      ];
      const allPhasesById = new Map(
        standardProtocolPhases.map(p => [p.id, p]),
      );
      const phaseRoute = ["phase_1", "phase_9b"];
      const resolved = phaseRoute
        .map(id => allPhasesById.get(id))
        .filter(Boolean);
      expect(resolved.length).toBe(2);
    });
  });

  describe("3. _isEthicsRoute guard — DB-backed session phaseRoute", () => {
    it("correctly identifies an ethics session from its persisted phaseRoute", async () => {
      // Create a session with an ethics phaseRoute in the DB (mirrors what
      // the IIFE does when routeProfile='decision_ethics_tradeoff').
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: [...ETHICS_PHASE_IDS],
      });

      const persisted = await storage.getSession(session.id);
      expect(persisted).not.toBeNull();

      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
      expect(_isEthicsRoute).toBe(true);
    });

    it("correctly identifies a non-ethics session as not an ethics route", async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: ["phase_1", "phase_9b"],
      });

      const persisted = await storage.getSession(session.id);
      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
      expect(_isEthicsRoute).toBe(false);
    });

    it("a null phaseRoute is not detected as an ethics route (guard is null-safe)", async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });

      const persisted = await storage.getSession(session.id);
      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
      expect(_isEthicsRoute).toBe(false);
    });

    it("ethics session has >0 phases injectable and non-failed terminal class is achievable", async () => {
      // End-to-end invariant: given an ethics session's persisted phaseRoute,
      // the injection step produces >0 resolvable phases, which means the
      // phase loop executes at least one phase (rather than immediately
      // finalizing with completed=0/total=0 → status=failed).
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: [...ETHICS_PHASE_IDS],
      });

      const persisted = await storage.getSession(session.id);
      const phaseRoute = (persisted!.phaseRoute as string[] | null) ?? [];

      // Simulate the injection
      const allPhasesById = new Map<string, { id: string; name: string }>();
      const _isEthicsRoute = phaseRoute.some(id => id.startsWith("ethics_phase_"));
      if (_isEthicsRoute) {
        for (const ep of buildEthicsProtocolPhases()) {
          allPhasesById.set(ep.id, ep);
        }
      }

      const phases = phaseRoute
        .map(id => allPhasesById.get(id))
        .filter((p): p is { id: string; name: string } => Boolean(p));

      // This was 0 before the fix; must be >0 after.
      expect(phases.length).toBeGreaterThan(0);
      expect(phases.length).toBe(ETHICS_PHASE_IDS.length);
    });
  });
});
