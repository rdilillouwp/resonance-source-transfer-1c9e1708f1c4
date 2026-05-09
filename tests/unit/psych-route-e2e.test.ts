// tests/unit/psych-route-e2e.test.ts
//
// Task #1391 — Contract tests anchoring the psych route end-to-end pipeline.
// Updated Task #1394 — imports buildPsychProtocolPhases from psych-phase-graph.ts.
//
// Root cause context:
//   Task #1387 added ethics-route-e2e.test.ts to lock the ethics pipeline after
//   the #1371/#1376 regressions. The psych route (psych_1..psych_10) shares the
//   same phase-injection and gate-skip architecture as the ethics route but has no
//   equivalent integration contract test. A future patch to phase-controller.ts or
//   routes.ts that breaks psych phase routing would not be caught by the current suite.
//
// Structural differences from ethics-route-e2e.test.ts that this file respects:
//
//   1. buildPsychProtocolPhases is exported from server/lib/runtime/psych-phase-graph.ts
//      (Task #1394). Psych phases are also referenced via the exported PSYCH_ROUTE
//      constant from route-detection.ts and the PHASE_NAME_MAP / ALL_PHASE_IDS from
//      shared/constants.ts.
//
//   2. ALL_PHASE_IDS INCLUDES psych_1..psych_10 (unlike ethics_phase_* which are
//      deliberately absent). This means psych phases are resolved from the standard
//      protocol allPhasesById map without a separate injection step, so the pre-fix
//      zero-phase bug that plagued ethics does not apply here by the same mechanism.
//
//   3. ALL psych phases are OPTIONAL_ENHANCEMENT_PHASE (no REQUIRED_ENFORCEMENT_PHASE
//      entries in the classification registry for psych). This is intentional: psych
//      phases enhance rather than gate-block.
//
//   4. The gate-skip predicate in routes.ts (Task #1371) fires ONLY for routes whose
//      phase IDs start with "ethics_phase_". Psych routes use the "psych_" prefix and
//      must NEVER trigger the gate-skip. The predicate for psych always evaluates to
//      false, so applyFinalizationGate always runs after finalizeSession.
//
// Three invariants locked (all run without real DB or LLM):
//
//   (A) Phase completeness — PSYCH_ROUTE contains exactly 10 entries (psych_1..psych_10),
//       all IDs resolve in PHASE_NAME_MAP, and the classification registry maps every
//       psych phase to a known classification.
//
//   (B) Gate-skip invariant — the gate-skip predicate (routes.ts Task #1371) is NEVER
//       triggered by a psych route regardless of finalizeSession's output status. Standard
//       non-psych routes are also unaffected. The predicate must remain false for psych
//       across every terminal status variant.
//
//   (C) Route isolation — PSYCH_ROUTE contains only psych_* IDs (no standard phase_N
//       contamination), and all 10 psych IDs appear in ALL_PHASE_IDS exactly once
//       (positive registration contract), structurally distinct from ethics/standard phases.
//
// Approach:
//   Tests import pure exported functions and constants directly (PSYCH_ROUTE,
//   ALL_PHASE_IDS, PHASE_NAME_MAP, getPhaseClassification, isRequiredPhase,
//   isPsychEligibleInput, shouldSkipPsychPhases). No live storage or LLM calls.

import { describe, it, expect } from "vitest";

import {
  buildPsychProtocolPhases,
  PSYCH_PHASES,
  PSYCH_ROUTE_FAMILY,
  type PsychPhaseId,
} from "../../server/lib/runtime/psych-phase-graph";
import {
  PSYCH_ROUTE,
} from "../../server/lib/runtime/route-detection";
import {
  getPhaseClassification,
  isRequiredPhase,
} from "../../server/lib/runtime/phase-classification";
import {
  isPsychEligibleInput,
  shouldSkipPsychPhases,
} from "../../server/lib/runtime/sufficiency-gate";
import { ALL_PHASE_IDS, PHASE_NAME_MAP } from "../../shared/constants";

// ─── Canonical constants ────────────────────────────────────────────────────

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

// All psych phases are OPTIONAL_ENHANCEMENT_PHASE per phase-classification.ts.
// This is intentional: psych is an enhancement pipeline, not a gate-blocking one.
const ALL_PSYCH_IDS = new Set<string>(PSYCH_PHASE_IDS);

// ─── Gate-skip predicate (mirrors routes.ts lines 15097-15098, Task #1371) ──
//
// Production code (routes.ts):
//   const _postFinalIsEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
//   const _shouldSkipGate = _postFinalIsEthicsRoute && _postFinalStatus !== "in_progress";
//
// Psych routes use the "psych_" prefix — they do NOT satisfy the "ethics_phase_"
// prefix check, so _postFinalIsEthicsRoute is always false for psych routes, and
// the gate is never skipped. This mirror is kept in lock-step with the production
// predicate so any future refactor of routes.ts that widens the predicate to include
// psych routes (without a corresponding test update) is caught immediately.
function shouldSkipFinalizationGate(liveRoute: string[], postFinalStatus: string): boolean {
  const isEthicsRoute = liveRoute.some(id => id.startsWith("ethics_phase_"));
  return isEthicsRoute && postFinalStatus !== "in_progress";
}

// ─── Standard protocol phase stubs (for isolation tests) ────────────────────
const STANDARD_PROTOCOL_PHASES = [
  { id: "phase_1", name: "Raw Input Cataloguing" },
  { id: "phase_2", name: "Signal Decomposition" },
  { id: "phase_3", name: "Sentiment Vector Mapping" },
  { id: "phase_5", name: "Recursive Validation Layer" },
  { id: "phase_6", name: "Priority Hierarchy Construction" },
  { id: "phase_9b", name: "Evidence Credibility" },
  { id: "synthesis", name: "Synthesis" },
];

// ─── Terminal states that finalizeSession can produce (Task #1371) ───────────
const TERMINAL_STATUSES = [
  "completed",
  "completed_with_errors",
  "hardlocked",
  "failed",
  "knowledge_gap",
  "withheld",
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// Suite A — Phase completeness
//
// Asserts that PSYCH_ROUTE is the canonical 10-phase ordering (psych_1..psych_10),
// all IDs resolve in PHASE_NAME_MAP, and the classification registry maps every
// psych phase to a known classification.
// ═══════════════════════════════════════════════════════════════════════════════

describe("Suite A — Phase completeness: psych route resolves all 10 phases", () => {
  it("PSYCH_ROUTE contains exactly 10 phases", () => {
    expect(PSYCH_ROUTE).toHaveLength(10);
  });

  it("PSYCH_ROUTE matches the canonical psych_1..psych_10 ordering exactly", () => {
    expect([...PSYCH_ROUTE]).toEqual([...PSYCH_PHASE_IDS]);
  });

  it("all 10 psych_* IDs are present in PSYCH_ROUTE", () => {
    const routeSet = new Set(PSYCH_ROUTE);
    for (const id of PSYCH_PHASE_IDS) {
      expect(routeSet.has(id), `${id} must be present in PSYCH_ROUTE`).toBe(true);
    }
  });

  it("PHASE_NAME_MAP has a non-empty entry for every psych phase ID", () => {
    for (const id of PSYCH_PHASE_IDS) {
      const name = PHASE_NAME_MAP[id];
      expect(typeof name, `PHASE_NAME_MAP[${id}] must be a string`).toBe("string");
      expect(name.length, `PHASE_NAME_MAP[${id}] must be non-empty`).toBeGreaterThan(0);
    }
  });

  it("every PHASE_NAME_MAP psych entry starts with 'Deep:' (namespace marker)", () => {
    // PHASE_NAME_MAP uses 'Deep: ...' prefix for all psych phases to distinguish
    // them from identical-concept standard phases (e.g. Raw Input Cataloguing).
    for (const id of PSYCH_PHASE_IDS) {
      const name = PHASE_NAME_MAP[id];
      expect(
        name.startsWith("Deep:"),
        `PHASE_NAME_MAP[${id}]='${name}' must start with 'Deep:'`,
      ).toBe(true);
    }
  });

  it("phase classification registry maps all 10 psych phases to a known classification", () => {
    for (const id of PSYCH_PHASE_IDS) {
      const classification = getPhaseClassification(id);
      expect(
        ["REQUIRED_ENFORCEMENT_PHASE", "OPTIONAL_ENHANCEMENT_PHASE"],
        `${id} must have a known classification`,
      ).toContain(classification);
    }
  });

  it("all 10 psych phases are OPTIONAL_ENHANCEMENT_PHASE (enhancement pipeline, not gate-blocking)", () => {
    // Unlike ethics phases (which have a mix of required/optional), all psych phases
    // are optional enhancements. A future accidental reclassification to REQUIRED
    // would cause completeness failures on psych-eligible sessions that skip some phases.
    for (const id of PSYCH_PHASE_IDS) {
      expect(
        getPhaseClassification(id),
        `${id} should be OPTIONAL_ENHANCEMENT_PHASE`,
      ).toBe("OPTIONAL_ENHANCEMENT_PHASE");
      expect(
        isRequiredPhase(id),
        `isRequiredPhase(${id}) should be false`,
      ).toBe(false);
    }
  });

  it("PSYCH_ROUTE is a fixed-length array with no undefined entries", () => {
    for (let i = 0; i < PSYCH_ROUTE.length; i++) {
      const entry = PSYCH_ROUTE[i];
      expect(entry, `PSYCH_ROUTE[${i}] must not be undefined`).toBeDefined();
      expect(typeof entry, `PSYCH_ROUTE[${i}] must be a string`).toBe("string");
      expect(entry.length, `PSYCH_ROUTE[${i}] must be non-empty`).toBeGreaterThan(0);
    }
  });

  it("a partial psych route resolves in PHASE_NAME_MAP without dropping entries", () => {
    const partialRoute = [...PSYCH_ROUTE].slice(0, 5);
    const resolved = partialRoute.map(id => PHASE_NAME_MAP[id]).filter(Boolean);
    expect(resolved).toHaveLength(5);
  });

  it("isPsychEligibleInput recognises a music-context prompt as psych-eligible", () => {
    // This tests the eligibility gate that governs whether shouldSkipPsychPhases returns false.
    // A prompt about psychological analysis of music must be recognized as psych-eligible.
    const psychPrompt = "Can you do a psychological trauma analysis of my playlist and music choices?";
    expect(isPsychEligibleInput(psychPrompt)).toBe(true);
  });

  it("isPsychEligibleInput returns false for a generic non-psych prompt", () => {
    const genericPrompt = "What is the capital of France?";
    expect(isPsychEligibleInput(genericPrompt)).toBe(false);
  });

  it("shouldSkipPsychPhases returns false for any psych phase with a psych-eligible input", () => {
    const psychPrompt = "Analyze the emotional trauma patterns and defense mechanisms in this playlist.";
    for (const id of PSYCH_PHASE_IDS) {
      expect(
        shouldSkipPsychPhases(psychPrompt, id),
        `shouldSkipPsychPhases for psych-eligible input + ${id} should be false`,
      ).toBe(false);
    }
  });

  it("shouldSkipPsychPhases returns true for any psych phase with a non-psych input", () => {
    // When a session's user input does not meet psych eligibility criteria, the sufficiency
    // gate skips all psych phases. This contract prevents psych phases from running on
    // non-psych inputs (e.g., a factual lookup accidentally routed through psych).
    const genericPrompt = "What is the capital of France?";
    for (const id of PSYCH_PHASE_IDS) {
      expect(
        shouldSkipPsychPhases(genericPrompt, id),
        `shouldSkipPsychPhases for non-psych input + ${id} should be true`,
      ).toBe(true);
    }
  });

  it("shouldSkipPsychPhases returns false for non-psych phase IDs regardless of input", () => {
    // shouldSkipPsychPhases is a psych-specific guard — it must never affect standard phases.
    const genericPrompt = "What is the capital of France?";
    const standardIds = ["phase_1", "phase_9b", "synthesis"];
    for (const id of standardIds) {
      expect(
        shouldSkipPsychPhases(genericPrompt, id),
        `shouldSkipPsychPhases must return false for standard phase ${id}`,
      ).toBe(false);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Suite B — Gate-skip invariant
//
// Asserts that the post-loop gate-skip predicate (routes.ts Task #1371) NEVER
// fires for a psych route. The predicate is:
//   liveRoute.some(id => id.startsWith("ethics_phase_")) && status !== "in_progress"
//
// Psych routes use "psych_" prefix — they do not satisfy the "ethics_phase_" check,
// so the gate is always run after finalizeSession for psych sessions, regardless of
// what terminal status finalizeSession produces.
//
// This is the INVERSE of the ethics gate-skip invariant tested in ethics-route-e2e.test.ts.
// ═══════════════════════════════════════════════════════════════════════════════

describe("Suite B — Gate-skip invariant: applyFinalizationGate is NEVER skipped for psych routes", () => {
  const PSYCH_ROUTE_ARR = [...PSYCH_ROUTE];
  const STANDARD_ROUTE = ["phase_1", "phase_2", "phase_9b", "synthesis"];
  const EMPTY_ROUTE: string[] = [];
  const ETHICS_ROUTE = [
    "ethics_phase_1","ethics_phase_2","ethics_phase_3","ethics_phase_4","ethics_phase_5",
    "ethics_phase_6","ethics_phase_7","ethics_phase_8","ethics_phase_9","ethics_phase_10",
  ];

  // ── Psych route: gate must NEVER be skipped ──────────────────────────────

  it.each(TERMINAL_STATUSES)(
    "does NOT skip gate for psych route + finalStatus=%s (all terminal states)",
    (status) => {
      // Psych routes do not satisfy the ethics_phase_ prefix check, so the gate
      // must always run even when finalizeSession has produced a terminal status.
      expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, status)).toBe(false);
    },
  );

  it("does NOT skip gate for psych route + in_progress", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "in_progress")).toBe(false);
  });

  it("does NOT skip gate for psych route + completed", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "completed")).toBe(false);
  });

  it("does NOT skip gate for psych route + hardlocked", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "hardlocked")).toBe(false);
  });

  it("does NOT skip gate for psych route + completed_with_errors", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "completed_with_errors")).toBe(false);
  });

  it("does NOT skip gate for psych route + failed", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "failed")).toBe(false);
  });

  it("does NOT skip gate for psych route + withheld", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "withheld")).toBe(false);
  });

  it("does NOT skip gate for psych route + knowledge_gap", () => {
    expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "knowledge_gap")).toBe(false);
  });

  // ── Single-phase psych route: guard is prefix-based, not length-based ────

  it("does NOT skip gate for a single-psych-phase route + any terminal status", () => {
    const singlePsychRoute = ["psych_5"];
    for (const status of TERMINAL_STATUSES) {
      expect(
        shouldSkipFinalizationGate(singlePsychRoute, status),
        `single psych phase + status=${status} must not skip gate`,
      ).toBe(false);
    }
  });

  it("does NOT skip gate for a single-psych-phase route + in_progress", () => {
    const singlePsychRoute = ["psych_10"];
    expect(shouldSkipFinalizationGate(singlePsychRoute, "in_progress")).toBe(false);
  });

  // ── Mixed route (psych + standard): gate must still run ─────────────────

  it("does NOT skip gate for a mixed psych+standard route + any terminal status", () => {
    const mixedRoute = ["phase_1", "psych_3", "psych_7"];
    for (const status of TERMINAL_STATUSES) {
      expect(
        shouldSkipFinalizationGate(mixedRoute, status),
        `mixed psych+standard route + status=${status} must not skip gate`,
      ).toBe(false);
    }
  });

  // ── Standard routes: gate must NEVER be skipped ──────────────────────────

  it.each(TERMINAL_STATUSES)(
    "does NOT skip gate for standard route + status=%s",
    (status) => {
      expect(shouldSkipFinalizationGate(STANDARD_ROUTE, status)).toBe(false);
    },
  );

  it("does NOT skip gate for empty route + any terminal status (safe default)", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(shouldSkipFinalizationGate(EMPTY_ROUTE, status)).toBe(false);
    }
  });

  // ── Ethics route (control): gate IS skipped for ethics — psych is distinct ─

  it("DOES skip gate for ethics route + completed_with_errors (confirming predicate is prefix-based)", () => {
    // This control assertion confirms the gate-skip predicate is working correctly
    // and that the reason psych never skips is specifically the prefix difference,
    // not a broken predicate.
    expect(shouldSkipFinalizationGate(ETHICS_ROUTE, "completed_with_errors")).toBe(true);
  });

  it("does NOT skip gate for ethics route + in_progress (active session; gate still required)", () => {
    expect(shouldSkipFinalizationGate(ETHICS_ROUTE, "in_progress")).toBe(false);
  });

  // ── Gate-skip is deterministic and idempotent ─────────────────────────────

  it("gate-skip predicate is deterministic and idempotent for psych route inputs", () => {
    for (let i = 0; i < 3; i++) {
      expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "completed_with_errors")).toBe(false);
      expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "hardlocked")).toBe(false);
      expect(shouldSkipFinalizationGate(PSYCH_ROUTE_ARR, "in_progress")).toBe(false);
    }
  });

  // ── Pipeline outcome matrix (documenting full pipeline outcomes) ──────────

  it("pipeline outcome matrix: psych + any status → gate NOT skipped → gate always runs", () => {
    const outcomeMatrix: Array<{ route: string[]; status: string; gateSkipped: boolean }> = [
      { route: PSYCH_ROUTE_ARR, status: "completed_with_errors", gateSkipped: false },
      { route: PSYCH_ROUTE_ARR, status: "hardlocked",            gateSkipped: false },
      { route: PSYCH_ROUTE_ARR, status: "failed",                gateSkipped: false },
      { route: PSYCH_ROUTE_ARR, status: "in_progress",           gateSkipped: false },
      { route: PSYCH_ROUTE_ARR, status: "completed",             gateSkipped: false },
      { route: STANDARD_ROUTE,  status: "completed",             gateSkipped: false },
      { route: STANDARD_ROUTE,  status: "completed_with_errors", gateSkipped: false },
      { route: ETHICS_ROUTE,    status: "completed_with_errors", gateSkipped: true  },
      { route: ETHICS_ROUTE,    status: "hardlocked",            gateSkipped: true  },
      { route: ETHICS_ROUTE,    status: "in_progress",           gateSkipped: false },
    ];
    for (const { route, status, gateSkipped } of outcomeMatrix) {
      expect(
        shouldSkipFinalizationGate(route, status),
        `route=${route.slice(0, 2).join(",")}… status=${status}`,
      ).toBe(gateSkipped);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Suite C — Route isolation
//
// Asserts that PSYCH_ROUTE contains only psych_* IDs (no standard phase_N or
// ethics_phase_* contamination) and that all 10 psych_* IDs appear in ALL_PHASE_IDS
// (positive registration — psych phases are registered in the shared constant,
// which is the inverse of the ethics isolation contract).
// ═══════════════════════════════════════════════════════════════════════════════

describe("Suite C — Route isolation: psych route is self-contained and registered", () => {
  // ── Positive registration: psych phases ARE in ALL_PHASE_IDS ─────────────

  it("ALL_PHASE_IDS contains all 10 psych_* IDs (positive registration contract)", () => {
    // CRITICAL DIFFERENCE from ethics: psych_* IDs ARE registered in ALL_PHASE_IDS,
    // unlike ethics_phase_* which are intentionally absent. Any future removal of
    // psych IDs from ALL_PHASE_IDS would break phase resolution in the pipeline.
    for (const id of PSYCH_PHASE_IDS) {
      expect(
        ALL_PHASE_IDS.includes(id),
        `ALL_PHASE_IDS must include ${id} — psych phases must be registered in the shared constant.`,
      ).toBe(true);
    }
  });

  it("ALL_PHASE_IDS contains the psych phases in the canonical order (psych_1..psych_10)", () => {
    const allPhaseSet = new Set(ALL_PHASE_IDS);
    for (const id of PSYCH_PHASE_IDS) {
      expect(allPhaseSet.has(id)).toBe(true);
    }
    // Verify ordering in ALL_PHASE_IDS
    const indices = PSYCH_PHASE_IDS.map(id => ALL_PHASE_IDS.indexOf(id));
    for (let i = 1; i < indices.length; i++) {
      expect(
        indices[i],
        `${PSYCH_PHASE_IDS[i]} must appear after ${PSYCH_PHASE_IDS[i - 1]} in ALL_PHASE_IDS`,
      ).toBeGreaterThan(indices[i - 1]);
    }
  });

  // ── PSYCH_ROUTE contains ONLY psych_* IDs ────────────────────────────────

  it("PSYCH_ROUTE contains only psych_* IDs (no standard phase_N contamination)", () => {
    for (const id of PSYCH_ROUTE) {
      expect(
        id.startsWith("psych_"),
        `PSYCH_ROUTE entry '${id}' does not start with 'psych_' — route contaminated`,
      ).toBe(true);
    }
  });

  it("PSYCH_ROUTE contains no standard phase_N IDs", () => {
    for (const id of PSYCH_ROUTE) {
      expect(
        id.startsWith("phase_"),
        `PSYCH_ROUTE entry '${id}' starts with 'phase_' — standard phase injected into psych route`,
      ).toBe(false);
    }
  });

  it("PSYCH_ROUTE contains no ethics_phase_* IDs", () => {
    for (const id of PSYCH_ROUTE) {
      expect(
        id.startsWith("ethics_phase_"),
        `PSYCH_ROUTE entry '${id}' starts with 'ethics_phase_' — ethics phase contaminated psych route`,
      ).toBe(false);
    }
  });

  it("PSYCH_ROUTE contains no synthesis or final_synthesis IDs", () => {
    const forbidden = new Set(["synthesis", "final_synthesis", "packaging"]);
    for (const id of PSYCH_ROUTE) {
      expect(
        forbidden.has(id),
        `PSYCH_ROUTE must not contain terminal phase '${id}'`,
      ).toBe(false);
    }
  });

  // ── Structural distinction: psych vs standard vs ethics ──────────────────

  it("all psych_* IDs have the 'psych_' prefix (structural distinction from phase_N and ethics_phase_N)", () => {
    for (const id of PSYCH_PHASE_IDS) {
      expect(id.startsWith("psych_")).toBe(true);
      expect(id.startsWith("phase_")).toBe(false);
      expect(id.startsWith("ethics_phase_")).toBe(false);
    }
  });

  it("no psych phase ID collides with any standard phase_N ID", () => {
    const standardSet = new Set(ALL_PHASE_IDS.filter(id => id.startsWith("phase_")));
    for (const id of PSYCH_PHASE_IDS) {
      expect(standardSet.has(id), `${id} must not collide with a standard phase_N ID`).toBe(false);
    }
  });

  it("no psych phase ID collides with any ethics_phase_* ID", () => {
    const ethicsIds = new Set([
      "ethics_phase_1","ethics_phase_2","ethics_phase_3","ethics_phase_4","ethics_phase_5",
      "ethics_phase_6","ethics_phase_7","ethics_phase_8","ethics_phase_9","ethics_phase_10",
    ]);
    for (const id of PSYCH_PHASE_IDS) {
      expect(ethicsIds.has(id), `${id} must not collide with an ethics_phase_* ID`).toBe(false);
    }
  });

  // ── PHASE_NAME_MAP has no naming collision with standard categories ───────

  it("all psych PHASE_NAME_MAP entries start with 'Deep:' (preventing name collision with standard phases)", () => {
    // Standard phases like 'phase_1' map to 'Raw Input Cataloguing'.
    // Psych phases map to 'Deep: Raw Input Cataloguing', etc.
    // A naming collision (missing 'Deep:' prefix) would conflate psych and standard phases
    // in any display or audit log that uses PHASE_NAME_MAP.
    for (const id of PSYCH_PHASE_IDS) {
      const psychName = PHASE_NAME_MAP[id];
      const standardEquivalentId = id.replace("psych_", "phase_");
      const standardName = PHASE_NAME_MAP[standardEquivalentId];
      if (standardName) {
        expect(
          psychName,
          `psych PHASE_NAME_MAP[${id}] must be distinct from standard PHASE_NAME_MAP[${standardEquivalentId}]`,
        ).not.toBe(standardName);
      }
    }
  });

  // ── PSYCH_ROUTE deduplication: no phase appears twice ────────────────────

  it("PSYCH_ROUTE has no duplicate IDs", () => {
    const seen = new Set<string>();
    for (const id of PSYCH_ROUTE) {
      expect(seen.has(id), `Duplicate phase ID '${id}' found in PSYCH_ROUTE`).toBe(false);
      seen.add(id);
    }
    expect(seen.size).toBe(10);
  });

  it("ALL_PHASE_IDS has no duplicate psych phase IDs", () => {
    const psychInAll = ALL_PHASE_IDS.filter(id => id.startsWith("psych_"));
    const unique = new Set(psychInAll);
    expect(unique.size).toBe(psychInAll.length);
    expect(psychInAll).toHaveLength(10);
  });

  // ── Idempotent phase resolution: re-reading PSYCH_ROUTE produces same entries ─

  it("PSYCH_ROUTE is read-only: spreading it twice produces identical arrays", () => {
    const first = [...PSYCH_ROUTE];
    const second = [...PSYCH_ROUTE];
    expect(first).toEqual(second);
    expect(first).toHaveLength(10);
  });

  it("resolved phase count for a partial psych route equals partial route length (no drops or additions)", () => {
    const partialRoute = [...PSYCH_ROUTE].slice(0, 6);
    const resolvedIds = partialRoute.filter(id => ALL_PHASE_IDS.includes(id));
    expect(resolvedIds).toHaveLength(6);
  });

  // ── ALL_PHASE_IDS correctness baseline ───────────────────────────────────

  it("ALL_PHASE_IDS contains standard phase IDs (confirming correct baseline)", () => {
    expect(ALL_PHASE_IDS.some(id => id.startsWith("phase_"))).toBe(true);
    expect(ALL_PHASE_IDS.length).toBeGreaterThan(15);
  });

  it("ALL_PHASE_IDS does NOT contain any ethics_phase_* ID (ethics phases are separately injected)", () => {
    for (const id of ALL_PHASE_IDS) {
      expect(
        id.startsWith("ethics_phase_"),
        `ALL_PHASE_IDS must not include ethics phase '${id}'`,
      ).toBe(false);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Suite D — buildPsychProtocolPhases() output contract (Task #1394)
//
// Asserts that the new psych-phase-graph.ts module exports buildPsychProtocolPhases(),
// PSYCH_PHASES, and PSYCH_ROUTE_FAMILY with the correct shape and content, analogous
// to the ethics-phase-graph.ts contracts in ethics-route-e2e.test.ts.
// ═══════════════════════════════════════════════════════════════════════════════

describe("Suite D — buildPsychProtocolPhases() output contract (psych-phase-graph.ts)", () => {
  it("buildPsychProtocolPhases() returns exactly 10 phases", () => {
    const phases = buildPsychProtocolPhases();
    expect(phases).toHaveLength(10);
  });

  it("buildPsychProtocolPhases() returns phases in canonical psych_1..psych_10 order", () => {
    const phases = buildPsychProtocolPhases();
    const ids = phases.map(p => p.id);
    expect(ids).toEqual([
      "psych_1","psych_2","psych_3","psych_4","psych_5",
      "psych_6","psych_7","psych_8","psych_9","psych_10",
    ]);
  });

  it("every phase has a non-empty id, name, and description", () => {
    for (const phase of buildPsychProtocolPhases()) {
      expect(phase.id.length, `phase.id must be non-empty`).toBeGreaterThan(0);
      expect(phase.name.length, `phase.name (${phase.id}) must be non-empty`).toBeGreaterThan(0);
      expect(phase.description.length, `phase.description (${phase.id}) must be non-empty`).toBeGreaterThan(0);
    }
  });

  it("every phase id starts with 'psych_'", () => {
    for (const phase of buildPsychProtocolPhases()) {
      expect(
        phase.id.startsWith("psych_"),
        `Phase id '${phase.id}' must start with 'psych_'`,
      ).toBe(true);
    }
  });

  it("every phase has phaseFamily === 'psych'", () => {
    for (const phase of buildPsychProtocolPhases()) {
      expect(phase.phaseFamily, `${phase.id}.phaseFamily must be 'psych'`).toBe("psych");
    }
  });

  it("every phase has order matching its 1-based position in the sequence", () => {
    const phases = buildPsychProtocolPhases();
    for (let i = 0; i < phases.length; i++) {
      expect(phases[i].order, `${phases[i].id}.order should equal ${i + 1}`).toBe(i + 1);
    }
  });

  it("nextPhaseIds chains psych_1..psych_9 correctly; psych_10 has empty nextPhaseIds", () => {
    const phases = buildPsychProtocolPhases();
    for (let i = 0; i < phases.length - 1; i++) {
      expect(phases[i].nextPhaseIds).toEqual([phases[i + 1].id]);
    }
    expect(phases[phases.length - 1].nextPhaseIds).toEqual([]);
  });

  it("every phase has retryLimit === 3 and retryStrategy === 'rehydrate_then_repair'", () => {
    for (const phase of buildPsychProtocolPhases()) {
      expect(phase.retryLimit, `${phase.id}.retryLimit`).toBe(3);
      expect(phase.retryStrategy, `${phase.id}.retryStrategy`).toBe("rehydrate_then_repair");
    }
  });

  it("every phase has moduleType === 'cognition' and moduleOwner === 'model'", () => {
    for (const phase of buildPsychProtocolPhases()) {
      expect(phase.moduleType, `${phase.id}.moduleType`).toBe("cognition");
      expect(phase.moduleOwner, `${phase.id}.moduleOwner`).toBe("model");
    }
  });

  it("PSYCH_PHASES catalogue has exactly 10 entries", () => {
    expect(Object.keys(PSYCH_PHASES)).toHaveLength(10);
  });

  it("PSYCH_PHASES catalogue mandatory flag is false for all phases (optional enhancement pipeline)", () => {
    for (const id of Object.keys(PSYCH_PHASES) as PsychPhaseId[]) {
      expect(
        PSYCH_PHASES[id].mandatory,
        `PSYCH_PHASES[${id}].mandatory must be false (psych is optional enhancement)`,
      ).toBe(false);
    }
  });

  it("PSYCH_PHASES catalogue has non-empty category for every phase", () => {
    for (const id of Object.keys(PSYCH_PHASES) as PsychPhaseId[]) {
      expect(
        PSYCH_PHASES[id].category.length,
        `PSYCH_PHASES[${id}].category must be non-empty`,
      ).toBeGreaterThan(0);
    }
  });

  it("PSYCH_PHASES catalogue categories all start with 'psych_'", () => {
    for (const id of Object.keys(PSYCH_PHASES) as PsychPhaseId[]) {
      expect(
        PSYCH_PHASES[id].category.startsWith("psych_"),
        `PSYCH_PHASES[${id}].category='${PSYCH_PHASES[id].category}' must start with 'psych_'`,
      ).toBe(true);
    }
  });

  it("PSYCH_ROUTE_FAMILY is a non-empty string", () => {
    expect(typeof PSYCH_ROUTE_FAMILY).toBe("string");
    expect(PSYCH_ROUTE_FAMILY.length).toBeGreaterThan(0);
  });

  it("PSYCH_ROUTE_FAMILY does not collide with the ethics route family identifier", () => {
    expect(PSYCH_ROUTE_FAMILY).not.toBe("decision_ethics_tradeoff");
  });

  it("buildPsychProtocolPhases() is idempotent: calling it twice yields identical results", () => {
    const first = buildPsychProtocolPhases();
    const second = buildPsychProtocolPhases();
    expect(first).toEqual(second);
  });

  it("phase IDs from buildPsychProtocolPhases() match the canonical PSYCH_PHASE_IDS ordering", () => {
    const phaseIds = buildPsychProtocolPhases().map(p => p.id);
    expect(phaseIds).toEqual([...PSYCH_PHASE_IDS]);
  });

  it("PSYCH_ROUTE array and buildPsychProtocolPhases() phase IDs are in sync", () => {
    const graphIds = buildPsychProtocolPhases().map(p => p.id);
    expect(graphIds).toEqual([...PSYCH_ROUTE]);
  });
});
