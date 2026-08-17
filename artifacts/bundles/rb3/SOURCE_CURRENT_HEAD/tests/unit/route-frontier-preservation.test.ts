/**
 * Regression tests for the D2 root-cause fix: applyRouteAdaptation must
 * preserve the existing unexecuted tail order and append new phases at the end,
 * never re-sort the entire tail by the ALL_PHASE_IDS canonical order.
 *
 * The bug: inserting phase_9b (canonical position ~9) into a route that
 * already had phase_17 (canonical position 17) scheduled would sort phase_9b
 * before phase_17, displacing phase_17 from index 5 to index 8. The executor's
 * in-memory groups array (built once from the initial route) would then run
 * phase_9b at index 5 while reporting phase_17 as passed — causing phases
 * 17/23/24 to never execute and leaving the session in_progress with no owner.
 */

import { describe, it, expect } from "vitest";
import { applyRouteAdaptation } from "../../server/lib/runtime/route-detection";

describe("applyRouteAdaptation — route frontier preservation (D2 fix)", () => {
  it("preserves existing tail order when inserting a phase with a lower canonical index", () => {
    // Simulates session-2986 scenario:
    // Route has phase_17 scheduled AFTER phase_1..phase_5.
    // Governor inserts phase_9b due to 'weak grounding' signal.
    // phase_9b has a lower canonical position than phase_17, but must NOT displace it.
    //
    // Closing-segment semantic: phase_9b (body phase) is inserted BEFORE the closing
    // segment [phase_23, phase_24], not appended after them.  This ensures:
    //   1. phase_17 stays at index 5 — executor's groups array is not broken (D2 fix).
    //   2. phase_9b runs before synthesis (phase_23/phase_24) — correct for analysis.
    // Result: [phase_1..5, phase_17, phase_9b, phase_23, phase_24]
    const currentRoute = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_17", "phase_23", "phase_24"];
    const completedPhaseIds = new Set(["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"]);
    const adaptation = { added: ["phase_9b"], removed: [] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    // Executed prefix must come first, unchanged.
    expect(result.slice(0, 5)).toEqual(["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"]);

    // phase_17 must not be displaced — the core D2 invariant.
    expect(result[5]).toBe("phase_17");

    // phase_9b (toInsert) appears between the body segment and the closing segment.
    expect(result[6]).toBe("phase_9b");

    // Closing segment stays at the tail in canonical order.
    expect(result[7]).toBe("phase_23");
    expect(result[8]).toBe("phase_24");

    // phase_9b must not appear before phase_17.
    const idx9b = result.indexOf("phase_9b");
    const idx17 = result.indexOf("phase_17");
    expect(idx9b).toBeGreaterThan(idx17);
  });

  it("preserves exact tail order even when inserting multiple phases", () => {
    // Closing-segment semantic: body phases (phase_17) keep their slot;
    // toInsert phases (phase_9b, phase_15, phase_16) are placed BETWEEN
    // the body segment and the closing segment [phase_23, phase_24].
    // Result: [phase_1, phase_2, phase_17, phase_9b, phase_15, phase_16, phase_23, phase_24]
    const currentRoute = ["phase_1", "phase_2", "phase_17", "phase_23", "phase_24"];
    const completedPhaseIds = new Set(["phase_1", "phase_2"]);
    const adaptation = { added: ["phase_9b", "phase_15", "phase_16"], removed: [] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    // phase_17 must not be displaced — D2 invariant.
    const idx17 = result.indexOf("phase_17");
    expect(idx17).toBe(2);

    // New phases appear after phase_17 but before the closing segment.
    const idx9b  = result.indexOf("phase_9b");
    const idx15  = result.indexOf("phase_15");
    const idx16  = result.indexOf("phase_16");
    const idx23  = result.indexOf("phase_23");
    const idx24  = result.indexOf("phase_24");

    expect(idx9b).toBeGreaterThan(idx17);
    expect(idx15).toBeGreaterThan(idx17);
    expect(idx16).toBeGreaterThan(idx17);

    // Closing segment stays at the tail.
    expect(idx23).toBeGreaterThan(idx16);
    expect(idx24).toBeGreaterThan(idx23);
    expect(result[result.length - 1]).toBe("phase_24");
  });

  it("does not duplicate phases already in the tail", () => {
    const currentRoute = ["phase_1", "phase_2", "phase_9b", "phase_17"];
    const completedPhaseIds = new Set(["phase_1", "phase_2"]);
    const adaptation = { added: ["phase_9b"], removed: [] }; // phase_9b already in tail

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    // phase_9b should appear exactly once.
    const count9b = result.filter(id => id === "phase_9b").length;
    expect(count9b).toBe(1);

    // Existing tail order preserved.
    expect(result[2]).toBe("phase_9b");
    expect(result[3]).toBe("phase_17");
  });

  it("does not duplicate completed phases in the result", () => {
    const currentRoute = ["phase_1", "phase_2", "phase_3", "phase_17"];
    const completedPhaseIds = new Set(["phase_1", "phase_2"]);
    const adaptation = { added: ["phase_1"], removed: [] }; // phase_1 already completed

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    // phase_1 should appear exactly once (in the executed prefix only).
    const count1 = result.filter(id => id === "phase_1").length;
    expect(count1).toBe(1);
    expect(result[0]).toBe("phase_1");
  });

  it("correctly removes phases from the tail while preserving order of remaining phases", () => {
    // D2 fix + closing-segment semantic:
    //   body phases (phase_3, phase_17) keep their existing order,
    //   toInsert (phase_9b) is placed BEFORE the closing segment (phase_23),
    //   closing phases stay at the tail in canonical CLOSING_SEQUENCE order.
    // Result: [executed…, phase_3, phase_17, phase_9b, phase_23]
    const currentRoute = ["phase_1", "phase_2", "phase_3", "phase_15", "phase_17", "phase_23"];
    const completedPhaseIds = new Set(["phase_1", "phase_2"]);
    const adaptation = { added: ["phase_9b"], removed: ["phase_15"] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    expect(result).not.toContain("phase_15");
    expect(result[2]).toBe("phase_3");
    expect(result[3]).toBe("phase_17");
    // phase_9b (analysis phase) is inserted before the closing segment
    expect(result[4]).toBe("phase_9b");
    // phase_23 (closing phase) stays at the tail
    expect(result[5]).toBe("phase_23");
  });

  it("handles an empty adaptation (no adds, no removes) without reordering", () => {
    const currentRoute = ["phase_1", "phase_2", "phase_17", "phase_23", "phase_24"];
    const completedPhaseIds = new Set(["phase_1", "phase_2"]);
    const adaptation = { added: [], removed: [] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    expect(result).toEqual(currentRoute);
  });

  it("handles a route where all phases are completed (executor tail is empty)", () => {
    const currentRoute = ["phase_1", "phase_2", "phase_3"];
    const completedPhaseIds = new Set(["phase_1", "phase_2", "phase_3"]);
    const adaptation = { added: ["phase_9b"], removed: [] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    expect(result).toEqual(["phase_1", "phase_2", "phase_3", "phase_9b"]);
  });

  it("preserves original tail order regardless of canonical ALL_PHASE_IDS ordering", () => {
    // Artificial reverse-canonical order to prove we do NOT use ALL_PHASE_IDS for sorting.
    // If the fix were removed, the output would be canonical-sorted (phase_3 before phase_17).
    const currentRoute = ["phase_17", "phase_3"];  // reverse of canonical order
    const completedPhaseIds = new Set<string>();
    const adaptation = { added: ["phase_9b"], removed: [] };

    const result = applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);

    // Must respect existing order: phase_17 first, then phase_3, then the appended phase_9b.
    expect(result[0]).toBe("phase_17");
    expect(result[1]).toBe("phase_3");
    expect(result[2]).toBe("phase_9b");
  });
});
