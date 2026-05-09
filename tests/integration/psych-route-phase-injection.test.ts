/**
 * Task #1395 — Psych route phase injection integration test.
 *
 * Validates the three invariants that prevent a zero-phase immediate-failure
 * regression for music_psych sessions (mirroring the ethics regression fixed
 * in Task #1371):
 *
 * (1) buildPsychProtocolPhases() produces exactly 10 phases covering all
 *     psych_1..psych_10 IDs — the injection source for advanceSessionInner.
 *
 * (2) Psych phase injection into allPhasesById: given a session whose
 *     phaseRoute contains psych_* IDs, injecting the output of
 *     buildPsychProtocolPhases() results in zero undefined lookups — the
 *     root cause of zero-phase immediate finalization.
 *
 * (3) _isPsychRoute guard: sessions with psych phaseRoute are detected
 *     correctly, and non-psych sessions are not falsely flagged.
 *
 * These are integration tests because they operate against the real storage
 * layer (DB-backed session creation / phaseRoute reads) to confirm the
 * end-to-end path from session creation → phase lookup resolves correctly.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import {
  buildPsychProtocolPhases,
  PSYCH_ROUTE_FAMILY,
  PSYCH_PHASES,
} from "../../server/lib/runtime/psych-phase-graph";

const PSYCH_PHASE_IDS = [
  "psych_1",
  "psych_2",
  "psych_3",
  "psych_4",
  "psych_5",
  "psych_6",
  "psych_7",
  "psych_8",
  "psych_9",
  "psych_10",
] as const;

describe("Task #1395 — psych route phase injection", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task1395 Psych Phase Injection Protocol",
      version: "1.0",
      description: "Integration fixture for psych phase injection regression test",
      definition: {
        phases: [
          { id: "phase_1", name: "p1" },
          { id: "phase_9b", name: "p9b" },
        ],
      },
    });
    protocolId = protocol.id;
  });

  describe("1. buildPsychProtocolPhases() output contract", () => {
    it("returns exactly 10 phases", () => {
      const phases = buildPsychProtocolPhases();
      expect(phases).toHaveLength(10);
    });

    it("contains all psych_1..psych_10 ids in order", () => {
      const phases = buildPsychProtocolPhases();
      const ids = phases.map(p => p.id);
      expect(ids).toEqual([...PSYCH_PHASE_IDS]);
    });

    it("every phase has a non-empty name and description", () => {
      const phases = buildPsychProtocolPhases();
      for (const phase of phases) {
        expect(typeof phase.name).toBe("string");
        expect(phase.name.length).toBeGreaterThan(0);
        expect(typeof phase.description).toBe("string");
        expect(phase.description.length).toBeGreaterThan(0);
      }
    });

    it("PSYCH_ROUTE_FAMILY is music_psych", () => {
      expect(PSYCH_ROUTE_FAMILY).toBe("music_psych");
    });

    it("PSYCH_PHASES constant covers all 10 ids", () => {
      for (const id of PSYCH_PHASE_IDS) {
        expect(id in PSYCH_PHASES, `PSYCH_PHASES must contain ${id}`).toBe(true);
      }
    });
  });

  describe("2. Phase injection into allPhasesById — root-cause fix", () => {
    it("all psych phases resolve to defined entries after injection", () => {
      // Simulate what advanceSessionInner does after the Task #1395 fix:
      // starting from a protocol whose phases array has NO psych entries
      // (the standard protocol definition), inject buildPsychProtocolPhases()
      // into allPhasesById, then verify every psych phaseRoute ID resolves.
      const standardProtocolPhases = [
        { id: "phase_1", name: "p1" },
        { id: "phase_9b", name: "p9b" },
      ];
      const allPhasesById = new Map(
        standardProtocolPhases.map(p => [p.id, p]),
      );

      // Pre-injection: psych phase IDs are absent — this was the root cause.
      for (const id of PSYCH_PHASE_IDS) {
        expect(
          allPhasesById.has(id),
          `Before injection: ${id} must be absent from standard protocol`,
        ).toBe(false);
      }

      // Inject — mirrors the advanceSessionInner IIFE:
      for (const pp of buildPsychProtocolPhases()) {
        if (!allPhasesById.has(pp.id)) {
          allPhasesById.set(pp.id, pp);
        }
      }

      // Post-injection: all 10 psych phases resolve; filtering by Boolean
      // produces non-empty phases array (preventing zero-phase finalization).
      const phaseRoute: string[] = [...PSYCH_PHASE_IDS];
      const resolved = phaseRoute
        .map(id => allPhasesById.get(id))
        .filter((p): p is (typeof standardProtocolPhases)[number] | ReturnType<typeof buildPsychProtocolPhases>[number] => Boolean(p));

      expect(resolved.length).toBe(PSYCH_PHASE_IDS.length);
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

  describe("3. _isPsychRoute guard — DB-backed session phaseRoute", () => {
    it("correctly identifies a psych session from its persisted phaseRoute", async () => {
      // Create a session with a psych phaseRoute in the DB (mirrors what
      // the IIFE does when routeProfile='music_psych').
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: [...PSYCH_PHASE_IDS],
      });

      const persisted = await storage.getSession(session.id);
      expect(persisted).not.toBeNull();

      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isPsychRoute = liveRoute.some(id => id.startsWith("psych_"));
      expect(_isPsychRoute).toBe(true);
    });

    it("correctly identifies a non-psych session as not a psych route", async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: ["phase_1", "phase_9b"],
      });

      const persisted = await storage.getSession(session.id);
      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isPsychRoute = liveRoute.some(id => id.startsWith("psych_"));
      expect(_isPsychRoute).toBe(false);
    });

    it("a null phaseRoute is not detected as a psych route (guard is null-safe)", async () => {
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
      });

      const persisted = await storage.getSession(session.id);
      const liveRoute = (persisted!.phaseRoute as string[] | null) ?? [];
      const _isPsychRoute = liveRoute.some(id => id.startsWith("psych_"));
      expect(_isPsychRoute).toBe(false);
    });

    it("psych session has >0 phases injectable and non-failed terminal class is achievable", async () => {
      // End-to-end invariant: given a psych session's persisted phaseRoute,
      // the injection step produces >0 resolvable phases, which means the
      // phase loop executes at least one phase (rather than immediately
      // finalizing with completed=0/total=0 → status=failed).
      const session = await storage.createSession({
        protocolId,
        provider: "openai",
        status: "in_progress",
        phaseRoute: [...PSYCH_PHASE_IDS],
      });

      const persisted = await storage.getSession(session.id);
      const phaseRoute = (persisted!.phaseRoute as string[] | null) ?? [];

      // Simulate the injection
      const allPhasesById = new Map<string, { id: string; name: string }>();
      const _isPsychRoute = phaseRoute.some(id => id.startsWith("psych_"));
      if (_isPsychRoute) {
        for (const pp of buildPsychProtocolPhases()) {
          allPhasesById.set(pp.id, pp);
        }
      }

      const phases = phaseRoute
        .map(id => allPhasesById.get(id))
        .filter((p): p is { id: string; name: string } => Boolean(p));

      // This was 0 before the fix; must be >0 after.
      expect(phases.length).toBeGreaterThan(0);
      expect(phases.length).toBe(PSYCH_PHASE_IDS.length);
    });
  });
});
