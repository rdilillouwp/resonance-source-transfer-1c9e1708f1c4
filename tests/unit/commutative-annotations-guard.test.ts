import { describe, it, expect } from "vitest";
import type { PhaseDependency } from "../../server/lib/runtime/phase-dependency-map";
import {
  validateCommutativeAnnotations,
  PHASE_DEPENDENCY_MAP,
} from "../../server/lib/runtime/phase-dependency-map";

// ── helpers ──────────────────────────────────────────────────────────────────

function buildMap(
  entries: Record<string, Partial<PhaseDependency>>,
): Record<string, PhaseDependency> {
  const base: PhaseDependency = { reads: [], writes: [] };
  return Object.fromEntries(
    Object.entries(entries).map(([id, dep]) => [id, { ...base, ...dep }]),
  );
}

// ── production map ────────────────────────────────────────────────────────────

describe("validateCommutativeAnnotations — production map", () => {
  it("passes without throwing for the real PHASE_DEPENDENCY_MAP", () => {
    expect(() => validateCommutativeAnnotations(PHASE_DEPENDENCY_MAP)).not.toThrow();
  });
});

// ── invariant 1: existence ────────────────────────────────────────────────────

describe("validateCommutativeAnnotations — existence check", () => {
  it("throws when a commutativeWith entry references a phase not in the map", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_ghost"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /unknown phase "phase_ghost"/,
    );
  });

  it("passes when all referenced peer IDs exist", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.pressure"],
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).not.toThrow();
  });
});

// ── invariant 2: bidirectionality ─────────────────────────────────────────────

describe("validateCommutativeAnnotations — bidirectionality check", () => {
  it("throws when only one side declares the pair (A→B but not B→A)", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.pressure"],
        // intentionally missing commutativeWith: ["phase_a"]
      },
    });
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /Asymmetric annotation/,
    );
  });

  it("throws when only one side declares the pair (B→A but not A→B)", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        // intentionally missing commutativeWith
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.pressure"],
        commutativeWith: ["phase_a"],
      },
    });
    // phase_b's annotation references phase_a which exists, but phase_a does
    // not list phase_b — the guard must detect this when processing phase_b.
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /Asymmetric annotation/,
    );
  });

  it("passes when both sides declare the pair", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.pressure"],
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).not.toThrow();
  });
});

// ── invariant 3: no data conflict ─────────────────────────────────────────────

describe("validateCommutativeAnnotations — conflict check", () => {
  it("throws when two annotated phases share a write-write conflict", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.governing"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.governing"], // same write node → conflict
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /Data conflict detected/,
    );
  });

  it("throws when one phase writes what the other reads (read-after-write)", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.governing"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["decision.governing"], // reads what phase_a writes → conflict
        writes: ["decision.stability"],
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /Data conflict detected/,
    );
  });

  it("throws in the reverse read-after-write direction (B writes what A reads)", () => {
    const map = buildMap({
      phase_a: {
        reads: ["decision.stability"], // reads what phase_b writes → conflict
        writes: ["decision.pressure"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).toThrowError(
      /Data conflict detected/,
    );
  });

  it("passes when annotated phases have completely disjoint reads and writes", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.stability"],
        commutativeWith: ["phase_b"],
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.pressure"],
        commutativeWith: ["phase_a"],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).not.toThrow();
  });
});

// ── multi-violation — guard reports first violation encountered ───────────────

describe("validateCommutativeAnnotations — multi-violation maps", () => {
  it("throws on the first violation when multiple problems exist", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.governing"],
        commutativeWith: ["phase_ghost"], // existence violation — first
      },
      phase_b: {
        reads: ["user.input"],
        writes: ["decision.governing"],
        commutativeWith: ["phase_a"],
        // phase_a doesn't list phase_b — bidirectionality violation — second
      },
    });
    // Either the existence or bidirectionality error surfaces first.
    expect(() => validateCommutativeAnnotations(map)).toThrow();
  });
});

// ── no-op on maps with no commutativeWith entries ─────────────────────────────

describe("validateCommutativeAnnotations — no annotations", () => {
  it("returns without throwing when no phase has commutativeWith set", () => {
    const map = buildMap({
      phase_a: { reads: ["user.input"], writes: ["decision.governing"] },
      phase_b: { reads: ["decision.governing"], writes: ["decision.stability"] },
    });
    expect(() => validateCommutativeAnnotations(map)).not.toThrow();
  });

  it("treats an empty commutativeWith array as no annotations", () => {
    const map = buildMap({
      phase_a: {
        reads: ["user.input"],
        writes: ["decision.governing"],
        commutativeWith: [],
      },
    });
    expect(() => validateCommutativeAnnotations(map)).not.toThrow();
  });
});
