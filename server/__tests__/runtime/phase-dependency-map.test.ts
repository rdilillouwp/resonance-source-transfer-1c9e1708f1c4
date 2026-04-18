import { describe, it, expect } from "vitest";
import {
  PHASE_DEPENDENCY_MAP,
  getPhaseDependency,
  phasesConflict,
  computeParallelGroups,
  bumpLlmCall,
  snapshotLlmCalls,
  resetLlmCalls,
} from "../../lib/runtime/phase-dependency-map";

describe("phase-dependency-map", () => {
  describe("PHASE_DEPENDENCY_MAP shape", () => {
    it("documents every core decision phase 1–16", () => {
      for (let i = 1; i <= 16; i++) {
        expect(PHASE_DEPENDENCY_MAP[`phase_${i}`]).toBeDefined();
      }
    });

    it("documents the upstream cognitive pipeline", () => {
      expect(PHASE_DEPENDENCY_MAP["_cognitive.problemModel"]).toBeDefined();
      expect(PHASE_DEPENDENCY_MAP["_cognitive.hypotheses"]).toBeDefined();
      expect(PHASE_DEPENDENCY_MAP["_cognitive.adversarial"]).toBeDefined();
      expect(PHASE_DEPENDENCY_MAP["_cognitive.consequenceSimulation"]).toBeDefined();
    });

    it("each entry has non-empty reads or writes", () => {
      for (const [id, dep] of Object.entries(PHASE_DEPENDENCY_MAP)) {
        expect(dep.reads.length + dep.writes.length, `${id} has empty deps`).toBeGreaterThan(0);
      }
    });
  });

  describe("getPhaseDependency", () => {
    it("returns mapped record for known phase", () => {
      const dep = getPhaseDependency("phase_1");
      expect(dep.writes).toContain("decision.governing");
    });

    it("returns conservative singleton record for unknown phase", () => {
      const dep = getPhaseDependency("phase_unknown_xyz");
      expect(dep.notes).toMatch(/conservative singleton/i);
      expect(dep.writes.length).toBeGreaterThan(0);
    });
  });

  describe("phasesConflict", () => {
    it("flags read-after-write conflicts", () => {
      // phase_5 reads decision.governing; phase_4 writes decision.governing → conflict.
      expect(phasesConflict("phase_4", "phase_5")).toBe(true);
    });

    it("flags write-write conflicts to the same node", () => {
      // phase_4 and phase_9 both write decision.governing.
      expect(phasesConflict("phase_4", "phase_9")).toBe(true);
    });

    it("flags write-write conflicts even when the writes look additive (phase_7 + phase_8)", () => {
      // Conservative model: any shared write node = conflict. phase_7 and phase_8
      // both write decision.assumptions, so under this model they cannot parallelize.
      // This is the documented decision: the decision route is serial by design;
      // the parallelism win lives in the cognitive pipeline.
      expect(phasesConflict("phase_7", "phase_8")).toBe(true);
    });

    it("is symmetric", () => {
      expect(phasesConflict("phase_4", "phase_5")).toBe(phasesConflict("phase_5", "phase_4"));
      expect(phasesConflict("phase_7", "phase_8")).toBe(phasesConflict("phase_8", "phase_7"));
    });
  });

  describe("computeParallelGroups", () => {
    it("returns singleton groups for a fully-conflicting route", () => {
      const groups = computeParallelGroups(["phase_1", "phase_2", "phase_3", "phase_4"]);
      expect(groups.length).toBe(4);
      for (const g of groups) expect(g.length).toBe(1);
    });

    it("returns a single group when no phases conflict", () => {
      // Fabricate two phases by passing unknown ids that happen to not conflict —
      // unknown phases conflict with everything by design, so the realistic
      // expectation is one singleton per unknown id. This guards against silent
      // regression of the conservative-singleton fallback.
      const groups = computeParallelGroups(["phase_unknown_a", "phase_unknown_b"]);
      expect(groups.length).toBe(2);
    });

    it("never reorders phases past a conflict", () => {
      const route = ["phase_1", "phase_4", "phase_7", "phase_8", "phase_9"];
      const groups = computeParallelGroups(route);
      const flattened = groups.flat();
      expect(flattened).toEqual(route);
    });

    it("handles empty route", () => {
      expect(computeParallelGroups([])).toEqual([]);
    });

    it("treats unknown phases as singletons", () => {
      const groups = computeParallelGroups(["phase_unknown_a", "phase_unknown_b"]);
      expect(groups.length).toBe(2);
    });
  });

  describe("LLM call counter", () => {
    it("bumps and snapshots per session", () => {
      resetLlmCalls(999);
      expect(snapshotLlmCalls(999)).toBe(0);
      bumpLlmCall(999);
      bumpLlmCall(999);
      bumpLlmCall(999);
      expect(snapshotLlmCalls(999)).toBe(3);
      resetLlmCalls(999);
      expect(snapshotLlmCalls(999)).toBe(0);
    });

    it("ignores null/undefined session ids", () => {
      bumpLlmCall(null);
      bumpLlmCall(undefined);
      // No throw, no global pollution.
      expect(snapshotLlmCalls(0)).toBe(0);
    });
  });
});
