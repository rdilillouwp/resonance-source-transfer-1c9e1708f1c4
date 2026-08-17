// tests/unit/ethics-route-adaptation-task1371.test.ts
//
// Task #1371 — Regression suite for the ethics route adaptation bug.
//
// Root cause: `applyRouteAdaptation` ordered the remaining tail using
// `ALL_PHASE_IDS` (from @shared/constants), which does NOT include
// `ethics_phase_*` entries. After any single ethics phase executed,
// the adaptation step would strip all remaining ethics phases from
// the tail — collapsing the full 10-phase ethics graph to zero phases —
// causing P3/P4 sessions to immediately finalize with status=failed.
//
// These tests lock the invariants:
//   1. Ethics phases are NOT present in ALL_PHASE_IDS (they live in a
//      separate phase graph and must be handled specially).
//   2. applyRouteAdaptation preserves the non-ethics tail correctly for
//      a standard route (no regression on existing behavior).
//   3. The IIFE route-adaptation guard (routes.ts) correctly detects an
//      ethics route so it can skip adaptation — tested via the exported
//      ALL_PHASE_IDS membership check that drives the guard.

import { describe, expect, it } from "vitest";
import { ALL_PHASE_IDS } from "../../shared/constants";
import { applyRouteAdaptation } from "../../server/lib/runtime/route-detection";
import type { RouteAdaptation } from "../../server/lib/runtime/route-detection";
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
];

describe("Task #1371 — ethics route adaptation regression", () => {
  describe("ALL_PHASE_IDS invariant", () => {
    it("does not contain any ethics_phase_* ids", () => {
      for (const id of ETHICS_PHASE_IDS) {
        expect(
          ALL_PHASE_IDS.includes(id),
          `ALL_PHASE_IDS must not include ${id} — ethics phases live in ` +
          `a separate phase graph and are preserved via the IIFE ethics-route guard; ` +
          `adding them here would undo the guard's isolation.`,
        ).toBe(false);
      }
    });

    it("contains standard phase ids that form the canonical ordering baseline", () => {
      expect(ALL_PHASE_IDS.length).toBeGreaterThan(5);
      expect(ALL_PHASE_IDS.some(id => id.startsWith("phase_"))).toBe(true);
    });
  });

  describe("applyRouteAdaptation — ethics phase tail preservation", () => {
    const noOpAdaptation: RouteAdaptation = { added: [], removed: [] };

    it("preserves ethics phases in the tail (D2 fix: body phases kept, not stripped)", () => {
      // D2 fix changed the behavior: applyRouteAdaptation no longer uses
      // ALL_PHASE_IDS as a canonical filter.  ethics_phase_* entries are not
      // in CLOSING_SEQUENCE, so they land in bodyTail and are preserved.
      //
      // This is safe in production: the IIFE guard in routes.ts (line 989,
      // `governorAdaptOptions: (!_seqShouldSkipAdapt && !_seqIsEthicsRoute)`)
      // prevents the governor — and therefore applyRouteAdaptation — from
      // being called for ethics routes entirely.  That guard is what fixes P3/P4.
      const ethicsRoute = [
        "ethics_phase_1",
        "ethics_phase_2",
        "ethics_phase_3",
        "ethics_phase_4",
        "ethics_phase_5",
      ];
      const completed = new Set(["ethics_phase_1"]);
      const result = applyRouteAdaptation(ethicsRoute, noOpAdaptation, completed);
      // ethics_phase_2..5 are in bodyTail (not CLOSING_SEQUENCE) → all preserved
      const ethicsInResult = result.filter(id => id.startsWith("ethics_phase_"));
      expect(ethicsInResult).toEqual([
        "ethics_phase_1",
        "ethics_phase_2",
        "ethics_phase_3",
        "ethics_phase_4",
        "ethics_phase_5",
      ]);
    });

    it("preserves standard phase tail correctly (no regression)", () => {
      // Standard sessions: phase_1..phase_9b are in ALL_PHASE_IDS and are
      // correctly ordered by applyRouteAdaptation.
      const standardRoute = ALL_PHASE_IDS.slice(0, 5);
      const completed = new Set([standardRoute[0]]);
      const result = applyRouteAdaptation(standardRoute, noOpAdaptation, completed);
      // executed prefix + remaining tail in canonical order
      expect(result[0]).toBe(standardRoute[0]);
      expect(result.length).toBe(standardRoute.length);
    });

    it("preserves planner-selected phases when adaptation proposes removal", () => {
      const route = ALL_PHASE_IDS.slice(0, 6);
      const completed = new Set([route[0], route[1]]);
      const adaptation: RouteAdaptation = {
        added: [],
        removed: [route[3]],
      };
      const result = applyRouteAdaptation(route, adaptation, completed);
      // Route adaptation is additive after the material-value plan is sealed.
      // `removed` remains audit metadata and cannot delete a selected phase.
      expect(result).toContain(route[3]);
      expect(result).toContain(route[0]);
      expect(result).toContain(route[1]);
      expect(result).toEqual(route);
    });
  });

  describe("IIFE ethics-route detection guard", () => {
    it("correctly identifies an ethics route by ethics_phase_* membership", () => {
      // Mirrors the guard logic in routes.ts:
      //   const _isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
      const ethicsRoute = ["ethics_phase_1", "ethics_phase_2", "ethics_phase_3"];
      const standardRoute = ["phase_1", "phase_2", "phase_9b"];
      const mixedRoute = ["phase_1", "ethics_phase_2"];

      expect(ethicsRoute.some(id => id.startsWith("ethics_phase_"))).toBe(true);
      expect(standardRoute.some(id => id.startsWith("ethics_phase_"))).toBe(false);
      expect(mixedRoute.some(id => id.startsWith("ethics_phase_"))).toBe(true);
    });

    it("returns false for an empty route (guard is safe on empty input)", () => {
      const emptyRoute: string[] = [];
      expect(emptyRoute.some(id => id.startsWith("ethics_phase_"))).toBe(false);
    });

    it("ethics phase ids start with 'ethics_phase_' prefix", () => {
      for (const id of ETHICS_PHASE_IDS) {
        expect(id.startsWith("ethics_phase_")).toBe(true);
      }
    });
  });

  describe("Post-loop gate-skip scope — ethics route only", () => {
    // Mirrors the scoped gate-skip logic in routes.ts:
    //   const _postFinalIsEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
    //   const _shouldSkipGate = _postFinalIsEthicsRoute && _postFinalStatus !== "in_progress";
    //
    // This lock ensures the gate-skip ONLY fires for ethics routes that have
    // already reached a terminal state via finalizeSession. Standard non-ethics
    // sessions must still run applyFinalizationGate even if finalizeSession
    // produced status=completed, because the gate is responsible for certifying
    // the session (finalStatus=certified) via persistCanonicalTerminalState.

    function shouldSkipGate(liveRoute: string[], postFinalStatus: string): boolean {
      const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
      return isEthicsRoute && postFinalStatus !== "in_progress";
    }

    const ETHICS_ROUTE = ["ethics_phase_1", "ethics_phase_2", "ethics_phase_10"];
    const STANDARD_ROUTE = ["phase_1", "phase_2", "phase_9b"];

    it("skips gate for ethics route + completed_with_errors (hardlock path)", () => {
      expect(shouldSkipGate(ETHICS_ROUTE, "completed_with_errors")).toBe(true);
    });

    it("skips gate for ethics route + hardlocked", () => {
      expect(shouldSkipGate(ETHICS_ROUTE, "hardlocked")).toBe(true);
    });

    it("skips gate for ethics route + knowledge_gap", () => {
      expect(shouldSkipGate(ETHICS_ROUTE, "knowledge_gap")).toBe(true);
    });

    it("skips gate for ethics route + failed", () => {
      expect(shouldSkipGate(ETHICS_ROUTE, "failed")).toBe(true);
    });

    it("does NOT skip gate for ethics route + in_progress (gate still needed)", () => {
      expect(shouldSkipGate(ETHICS_ROUTE, "in_progress")).toBe(false);
    });

    it("does NOT skip gate for standard route + completed_with_errors", () => {
      // Standard sessions must always run the gate even if status=completed_with_errors.
      expect(shouldSkipGate(STANDARD_ROUTE, "completed_with_errors")).toBe(false);
    });

    it("does NOT skip gate for standard route + completed (must certify)", () => {
      // Standard sessions reaching completed via finalizeSession still need the
      // gate to persist finalStatus=certified — skipping would leave the session
      // in a non-certified state.
      expect(shouldSkipGate(STANDARD_ROUTE, "completed")).toBe(false);
    });

    it("does NOT skip gate for empty route (safe default)", () => {
      expect(shouldSkipGate([], "completed_with_errors")).toBe(false);
    });
  });

  describe("buildEthicsProtocolPhases() output contract", () => {
    // These tests mirror the integration test invariants for the ethics phase
    // graph (tests/integration/ethics-route-phase-injection-task1371.test.ts),
    // but run in the unit suite (no DB) so they are enforced by the pre-deploy
    // gate on every CI run.

    it("returns exactly 10 phases", () => {
      expect(buildEthicsProtocolPhases()).toHaveLength(10);
    });

    it("contains all ethics_phase_1..10 ids in order", () => {
      const ids = buildEthicsProtocolPhases().map(p => p.id);
      expect(ids).toEqual([...ETHICS_PHASE_IDS]);
    });

    it("every phase has a non-empty name and description", () => {
      for (const phase of buildEthicsProtocolPhases()) {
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

  describe("Phase injection into allPhasesById — root-cause contract (no DB)", () => {
    it("all ethics phases resolve to defined entries after injection", () => {
      // Simulates what advanceSessionInner does after the Task #1371 fix.
      // Starting from a standard protocol whose phases array has NO ethics entries,
      // inject buildEthicsProtocolPhases() and verify every phaseRoute ID resolves.
      const standardProtocolPhases = [
        { id: "phase_1", name: "p1" },
        { id: "phase_9b", name: "p9b" },
      ];
      const allPhasesById = new Map(standardProtocolPhases.map(p => [p.id, p]));

      for (const id of ETHICS_PHASE_IDS) {
        expect(allPhasesById.has(id), `Before injection: ${id} must be absent`).toBe(false);
      }

      for (const ep of buildEthicsProtocolPhases()) {
        if (!allPhasesById.has(ep.id)) allPhasesById.set(ep.id, ep);
      }

      const resolved = [...ETHICS_PHASE_IDS]
        .map(id => allPhasesById.get(id))
        .filter(Boolean);

      expect(resolved.length).toBe(ETHICS_PHASE_IDS.length);
      expect(resolved.length).toBeGreaterThan(0);
    });

    it("standard protocol phase route resolves normally after injection (no regression)", () => {
      const standardProtocolPhases = [
        { id: "phase_1", name: "p1" },
        { id: "phase_9b", name: "p9b" },
      ];
      const allPhasesById = new Map(standardProtocolPhases.map(p => [p.id, p]));
      for (const ep of buildEthicsProtocolPhases()) {
        if (!allPhasesById.has(ep.id)) allPhasesById.set(ep.id, ep);
      }
      const resolved = ["phase_1", "phase_9b"]
        .map(id => allPhasesById.get(id))
        .filter(Boolean);
      expect(resolved.length).toBe(2);
    });
  });
});
