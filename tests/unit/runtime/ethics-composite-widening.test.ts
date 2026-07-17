/**
 * Task #2414 — Ethics-composite widening regression test
 *
 * Verifies that widenPhaseRouteWithActiveFamilies:
 *   1. Adds secondary-capability producer phases for a composite
 *      decision_ethics_tradeoff-primary session.
 *   2. Does NOT duplicate packaging/terminal phases.
 *   3. Inserts additions before the terminal/packaging boundary,
 *      preserving the ethics core sequence order.
 *   4. Is a no-op for a pure ethics set (no composite secondary families
 *      with new phase families) — single-family ethics sessions are unchanged.
 */

import { describe, it, expect } from "vitest";
import {
  widenPhaseRouteWithActiveFamilies,
  TERMINAL_CLOSING_PHASE_IDS,
} from "../../../server/lib/runtime/decision-route-authority";
import type { PhaseFamily } from "../../../server/lib/runtime/decision-route-authority";

// ── Fixtures ──────────────────────────────────────────────────────────────────

/**
 * A minimal slice of the protocol phase registry that covers:
 * - ethics/decision core phases (family=decision)
 * - terminal/packaging phases (family=packaging, also in TERMINAL_CLOSING_PHASE_IDS)
 * - psychological phases (family=psychological) — contributed by
 *   personal_advisory_reflection secondary capability
 */
const MOCK_PROTOCOL_PHASES: ReadonlyArray<{ id: string; phaseFamily?: string }> = [
  { id: "phase_1",   phaseFamily: "decision"         },
  { id: "phase_2",   phaseFamily: "decision"         },
  { id: "phase_3",   phaseFamily: "decision"         },
  { id: "phase_5",   phaseFamily: "decision"         },
  { id: "phase_6",   phaseFamily: "decision"         },
  { id: "psych_1",   phaseFamily: "psychological"    },
  { id: "psych_2",   phaseFamily: "psychological"    },
  { id: "psych_3",   phaseFamily: "psychological"    },
  { id: "phase_23",  phaseFamily: "decision"         },
  { id: "phase_24",  phaseFamily: "decision"         },
  { id: "phase_17",  phaseFamily: "packaging"        },
  { id: "phase_18",  phaseFamily: "packaging"        },
];

/**
 * A typical ethics core phase route: core decision phases followed by the
 * terminal closing phases that mark the packaging boundary.
 */
const ETHICS_CORE_ROUTE = [
  "phase_1", "phase_2", "phase_3", "phase_5", "phase_6",
  "phase_23", "phase_24",
];

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("widenPhaseRouteWithActiveFamilies — ethics-composite widening (Task #2414)", () => {
  it("adds psychological producer phases for a composite ethics+advisory session", () => {
    // ethics_primary=decision_ethics_tradeoff + secondary=personal_advisory_reflection
    // activePhaseFamilies = union of both: ["decision", "packaging", "psychological"]
    const activePhaseFamilies = new Set<PhaseFamily>(["decision", "packaging", "psychological"]);

    const result = widenPhaseRouteWithActiveFamilies(
      ETHICS_CORE_ROUTE,
      MOCK_PROTOCOL_PHASES,
      activePhaseFamilies,
    );

    expect(result.addedPhases.length).toBeGreaterThan(0);
    expect(result.addedPhases).toContain("psych_1");
    expect(result.addedPhases).toContain("psych_2");
    expect(result.addedPhases).toContain("psych_3");
  });

  it("does NOT add packaging or terminal-closing phases in composite ethics session", () => {
    const activePhaseFamilies = new Set<PhaseFamily>(["decision", "packaging", "psychological"]);

    const result = widenPhaseRouteWithActiveFamilies(
      ETHICS_CORE_ROUTE,
      MOCK_PROTOCOL_PHASES,
      activePhaseFamilies,
    );

    const addedSet = new Set(result.addedPhases);

    for (const terminalId of TERMINAL_CLOSING_PHASE_IDS) {
      expect(addedSet.has(terminalId)).toBe(false);
    }

    const packagingAdded = result.addedPhases.filter((id) => {
      const entry = MOCK_PROTOCOL_PHASES.find((p) => p.id === id);
      return entry?.phaseFamily === "packaging";
    });
    expect(packagingAdded).toHaveLength(0);
  });

  it("inserts added phases before the terminal/packaging boundary, preserving ethics core order", () => {
    const activePhaseFamilies = new Set<PhaseFamily>(["decision", "packaging", "psychological"]);

    const routeWithTerminal = [
      "phase_1", "phase_2", "phase_3", "phase_5", "phase_6",
      "phase_23", "phase_24",
      "phase_17", "phase_18",
    ];

    const result = widenPhaseRouteWithActiveFamilies(
      routeWithTerminal,
      MOCK_PROTOCOL_PHASES,
      activePhaseFamilies,
    );

    const ids = result.phaseIds;

    // Ethics core phases still appear in original relative order
    const ethicsIndices = ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6"]
      .map((id) => ids.indexOf(id));
    for (let i = 1; i < ethicsIndices.length; i++) {
      expect(ethicsIndices[i]).toBeGreaterThan(ethicsIndices[i - 1]);
    }

    // Psych phases appear before the terminal closing phases
    const firstPsych = Math.min(...["psych_1", "psych_2", "psych_3"].map((id) => ids.indexOf(id)));
    const firstTerminal = Math.min(
      ...Array.from(TERMINAL_CLOSING_PHASE_IDS)
        .filter((id) => ids.includes(id))
        .map((id) => ids.indexOf(id)),
    );
    expect(firstPsych).toBeLessThan(firstTerminal);
  });

  it("is a no-op for a pure ethics active set (no secondary families bringing new phase families)", () => {
    // Pure ethics: activePhaseFamilies = ["decision", "packaging"] only
    // No psychological or other novel families → widener finds nothing to add
    const activePhaseFamilies = new Set<PhaseFamily>(["decision", "packaging"]);

    const result = widenPhaseRouteWithActiveFamilies(
      ETHICS_CORE_ROUTE,
      MOCK_PROTOCOL_PHASES,
      activePhaseFamilies,
    );

    expect(result.addedPhases).toHaveLength(0);
    expect(result.phaseIds).toBe(ETHICS_CORE_ROUTE);
  });

  it("does not duplicate phases already in the ethics route", () => {
    const activePhaseFamilies = new Set<PhaseFamily>(["decision", "packaging", "psychological"]);

    const result = widenPhaseRouteWithActiveFamilies(
      ETHICS_CORE_ROUTE,
      MOCK_PROTOCOL_PHASES,
      activePhaseFamilies,
    );

    const seen = new Set<string>();
    for (const id of result.phaseIds) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
  });
});
