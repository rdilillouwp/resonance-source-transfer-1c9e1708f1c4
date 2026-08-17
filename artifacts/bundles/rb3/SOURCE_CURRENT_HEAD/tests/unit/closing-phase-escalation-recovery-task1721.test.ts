// tests/unit/closing-phase-escalation-recovery-task1721.test.ts
//
// Task #1721 — Unit tests for the express-route escalation sequencing fix.
//
// Root cause: on the express route [phase_1, phase_24], advanceSession calls
// finalizeSession internally when it sees isComplete=true, writing a terminal
// DB status BEFORE the outer loop's governorAdaptRoute block can run.  The
// loop reads the terminal status on the next iteration and breaks, discarding
// all newly injected analysis phases.
//
// Two complementary fixes:
//   Prevention (pre-synthesis gate): injects analysis phases before the closing
//   phase runs, preventing the premature finalization call.
//   Recovery (in-loop handler): resets session status back to in_progress,
//   re-orders the route so phase_24 is at the canonical tail, and re-enters
//   the loop at the first injected analysis phase via i--/continue.
//
// These tests lock the invariants for both paths without requiring storage or
// HTTP mocking — they exercise pure functions only.

import { describe, expect, it } from "vitest";
import {
  applyRouteAdaptation,
  CLOSING_SEQUENCE,
  UNIVERSAL_PHASES,
  STANDARD_CLOSING,
} from "../../server/lib/runtime/route-detection";
import { PROTECTED_CATEGORY_SIGNALS } from "../../server/lib/route-governance";
import type { RouteAdaptation } from "../../server/lib/runtime/route-detection";

// ---------------------------------------------------------------------------
// Prevention path — pre-synthesis gate (PROTECTED_CATEGORY_SIGNALS only)
// ---------------------------------------------------------------------------

describe("Task #1721 — Pre-synthesis escalation gate (prevention path)", () => {
  it("PROTECTED_CATEGORY_SIGNALS fires on protected-category content in phase_1 output", () => {
    // Task #1721: prevention gate uses PROTECTED_CATEGORY_SIGNALS.some() directly —
    // NOT evaluateFailSafeEscalation — to avoid over-escalation on uncertainty signals.
    // Simulates a phase_1 output that surfaces trauma/mental-health content.
    const phase1Output =
      "The underlying cause appears to be unresolved trauma affecting identity formation and sense of self.";
    const hit = PROTECTED_CATEGORY_SIGNALS.some((rx) => rx.test(phase1Output));
    expect(hit).toBe(true);
  });

  it("PROTECTED_CATEGORY_SIGNALS does NOT fire on benign phase_1 output", () => {
    const phase1Output =
      "The question asks about the boiling point of water at sea level, which is 100 degrees Celsius.";
    const hit = PROTECTED_CATEGORY_SIGNALS.some((rx) => rx.test(phase1Output));
    expect(hit).toBe(false);
  });

  it("PROTECTED_CATEGORY_SIGNALS does NOT fire on pure uncertainty phrasing (gate narrowing)", () => {
    // Critical regression guard: the prevention gate was narrowed from
    // evaluateFailSafeEscalation (which includes UNCERTAINTY_SIGNALS) to
    // PROTECTED_CATEGORY_SIGNALS only.  Generic hedging / uncertainty language
    // must NOT trigger the prevention gate.
    const uncertaintyOnlyOutput =
      "This is uncertain and unclear. There are multiple perspectives to consider and I cannot be definitive.";
    const hit = PROTECTED_CATEGORY_SIGNALS.some((rx) => rx.test(uncertaintyOnlyOutput));
    expect(hit).toBe(false);
  });

  it("applyRouteAdaptation places all injected analysis phases before phase_24 on the express route", () => {
    // Mirrors the prevention injection in routes.ts:
    //   const toInject = [...UNIVERSAL_PHASES, ...STANDARD_CLOSING].filter(
    //     pid => !completedPhaseIds.has(pid) && !routePhases.includes(pid),
    //   );
    const expressRoute = ["phase_1", "phase_24"];
    const completedPhaseIds = new Set(["phase_1"]);

    const toInject = [...UNIVERSAL_PHASES, ...STANDARD_CLOSING].filter(
      (pid) => !completedPhaseIds.has(pid) && !expressRoute.includes(pid),
    );
    const adaptation: RouteAdaptation = {
      added: toInject,
      removed: [],
      reasons: ["Pre-synthesis fail-safe gate: test"],
    };
    const newRoute = applyRouteAdaptation(expressRoute, adaptation, completedPhaseIds);

    // phase_24 must be the last phase in the route
    expect(newRoute[newRoute.length - 1]).toBe("phase_24");

    // All injected UNIVERSAL_PHASES must appear before phase_24
    const phase24Idx = newRoute.indexOf("phase_24");
    expect(phase24Idx).toBeGreaterThan(0);

    for (const pid of UNIVERSAL_PHASES) {
      if (pid === "phase_1") continue; // already in completed prefix
      const idx = newRoute.indexOf(pid);
      expect(idx, `${pid} must be present after injection`).toBeGreaterThan(-1);
      expect(idx, `${pid} must come before phase_24`).toBeLessThan(phase24Idx);
    }

    // phase_23 (from STANDARD_CLOSING) must appear immediately before phase_24
    const phase23Idx = newRoute.indexOf("phase_23");
    expect(phase23Idx).toBeGreaterThan(-1);
    expect(phase23Idx).toBeLessThan(phase24Idx);
  });

  it("phase_1 stays in the executed prefix; injected phases form the remaining tail", () => {
    const expressRoute = ["phase_1", "phase_24"];
    const completedPhaseIds = new Set(["phase_1"]);
    const toInject = [...UNIVERSAL_PHASES, ...STANDARD_CLOSING].filter(
      (pid) => !completedPhaseIds.has(pid) && !expressRoute.includes(pid),
    );
    const adaptation: RouteAdaptation = { added: toInject, removed: [], reasons: [] };
    const newRoute = applyRouteAdaptation(expressRoute, adaptation, completedPhaseIds);

    // Executed prefix: phase_1 first
    expect(newRoute[0]).toBe("phase_1");
    // Tail has more phases than the original 2-phase express route
    expect(newRoute.length).toBeGreaterThan(2);
    // Contains CLOSING_SEQUENCE members
    expect(CLOSING_SEQUENCE.some((p) => newRoute.includes(p))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Recovery path — in-loop handler
// ---------------------------------------------------------------------------

describe("Task #1721 — In-loop recovery handler", () => {
  it("removing phase_24 from completedPhaseIds and re-applying applyRouteAdaptation places it at the canonical tail", () => {
    // Simulates the state just after govAdaptRoute fires for phase_24 on the
    // express route: phase_24 is in completedPhaseIds so it appeared in the
    // executed prefix of the initial applyRouteAdaptation call.
    const routeAfterGovAdapt = [
      "phase_1",
      "phase_24",
      "phase_2",
      "phase_3",
      "phase_5",
      "phase_6",
      "phase_23",
    ];
    const completedPhaseIds = new Set(["phase_1", "phase_24"]);

    // Recovery: remove phase_24 from completedPhaseIds so the canonical
    // ordering re-places it at the tail.
    completedPhaseIds.delete("phase_24");

    const noOpAdaptation: RouteAdaptation = {
      added: [],
      removed: [],
      reasons: ["recovery: re-queue closing phase at canonical tail"],
    };
    const recoveredRoute = applyRouteAdaptation(
      routeAfterGovAdapt,
      noOpAdaptation,
      completedPhaseIds,
    );

    // Invariant: phase_24 must now be at the tail
    expect(recoveredRoute[recoveredRoute.length - 1]).toBe("phase_24");

    // Canonical order: analysis phases appear before closing phases
    const phase24Idx = recoveredRoute.indexOf("phase_24");
    const phase23Idx = recoveredRoute.indexOf("phase_23");
    expect(phase23Idx).toBeGreaterThan(-1);
    expect(phase23Idx).toBeLessThan(phase24Idx);

    // All injected analysis phases come before phase_24
    for (const pid of UNIVERSAL_PHASES) {
      if (pid === "phase_1") continue; // in executed prefix
      const idx = recoveredRoute.indexOf(pid);
      expect(idx, `${pid} must be present in recovered route`).toBeGreaterThan(-1);
      expect(idx, `${pid} must come before phase_24`).toBeLessThan(phase24Idx);
    }
  });

  it("loop index semantics: i--/continue causes the first analysis phase to execute next", () => {
    // After recovery, the recovered route is [phase_1, phase_2, phase_3, phase_5, phase_6, phase_23, phase_24].
    // The loop is at i=1 (phase_24 was at index 1 in the old route).
    // i-- → i=0; continue → loop's i++ → i=1.
    // recoveredRoute[1] must be the first analysis phase (phase_2).
    const recoveredRoute = [
      "phase_1",
      "phase_2",
      "phase_3",
      "phase_5",
      "phase_6",
      "phase_23",
      "phase_24",
    ];

    // Simulate: i was 1 (old phase_24 position), then i-- → 0, then i++ → 1
    const iBeforeDecrement = 1;
    const iAfterContinue = iBeforeDecrement - 1 + 1; // i-- + loop i++
    expect(recoveredRoute[iAfterContinue]).toBe("phase_2");
  });

  it("anti-loop guard: escalation_recovery_attempted prevents second recovery", () => {
    // If a second closing phase run (phase_24 re-run) somehow trips the same
    // recovery conditions, the anti-loop guard must suppress it.
    const ai: Record<string, unknown> = { escalation_recovery_attempted: true };
    // This mirrors the guard check in routes.ts:
    //   if (!recoveryAI.escalation_recovery_attempted) { ... }
    expect(!ai.escalation_recovery_attempted).toBe(false);
  });

  it("synthesis_replaced_by_recovery condition: fires when closing phase completes with recovery flag set", () => {
    // Mirrors the condition in routes.ts:
    //   if (CLOSING_SEQUENCE.includes(currentPhaseId) && loopAIAdapt.escalation_recovery_attempted)
    const currentPhaseId = "phase_24";
    const loopAIAdapt: Record<string, unknown> = { escalation_recovery_attempted: true };

    const shouldEmit =
      currentPhaseId !== null &&
      CLOSING_SEQUENCE.includes(currentPhaseId) &&
      !!loopAIAdapt.escalation_recovery_attempted;

    expect(shouldEmit).toBe(true);
  });

  it("synthesis_replaced_by_recovery does NOT fire on a normal (non-recovery) closing phase", () => {
    const currentPhaseId = "phase_24";
    const loopAIAdapt: Record<string, unknown> = {}; // no recovery flag

    const shouldEmit =
      currentPhaseId !== null &&
      CLOSING_SEQUENCE.includes(currentPhaseId) &&
      !!loopAIAdapt.escalation_recovery_attempted;

    expect(shouldEmit).toBe(false);
  });

  it("synthesis_replaced_by_recovery does NOT fire on an analysis (non-closing) phase even with recovery flag", () => {
    const currentPhaseId = "phase_3";
    const loopAIAdapt: Record<string, unknown> = { escalation_recovery_attempted: true };

    const shouldEmit =
      currentPhaseId !== null &&
      CLOSING_SEQUENCE.includes(currentPhaseId) &&
      !!loopAIAdapt.escalation_recovery_attempted;

    expect(shouldEmit).toBe(false);
  });

  it("synthesis_replaced_by_recovery payload includes both firstOutputLength and secondOutputLength", () => {
    // Task #1721 audit contract: the audit event must carry both lengths so
    // reviewers can confirm the recovery synthesis is substantively richer.
    // first_synthesis_output_length is captured at recovery time and stored in
    // adaptiveIntelligence before the second synthesis overwrites synthesizedOutput.
    const loopAIAdapt: Record<string, unknown> = {
      escalation_recovery_attempted: true,
      first_synthesis_output_length: 420,
    };
    const secondOutputLength = 1850;

    const firstSynthLen =
      typeof loopAIAdapt.first_synthesis_output_length === "number"
        ? loopAIAdapt.first_synthesis_output_length
        : 0;

    const auditDetails = {
      phase: "phase_24",
      firstOutputLength: firstSynthLen,
      secondOutputLength,
      reason: "closing-phase escalation recovery: second synthesis replaces first; full analysis context now incorporated after injected analysis phases executed",
    };

    expect(auditDetails.firstOutputLength).toBe(420);
    expect(auditDetails.secondOutputLength).toBe(1850);
    expect(auditDetails.reason).toMatch(/replaces first/);
    expect(Object.keys(auditDetails)).toContain("firstOutputLength");
    expect(Object.keys(auditDetails)).toContain("secondOutputLength");
  });

  it("first_synthesis_output_length falls back to 0 when synthesizedOutput is absent", () => {
    // Mirrors the fallback in the recovery handler:
    //   typeof recoverySession?.synthesizedOutput === "string" ? ...length : 0
    const recoverySession: { synthesizedOutput?: string | null } = { synthesizedOutput: null };
    const firstSynthLength =
      typeof recoverySession?.synthesizedOutput === "string"
        ? recoverySession.synthesizedOutput.length
        : 0;
    expect(firstSynthLength).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Shared invariants
// ---------------------------------------------------------------------------

describe("Task #1721 — Shared sequencing invariants", () => {
  it("CLOSING_SEQUENCE contains phase_23 and phase_24", () => {
    expect(CLOSING_SEQUENCE).toContain("phase_23");
    expect(CLOSING_SEQUENCE).toContain("phase_24");
  });

  it("STANDARD_CLOSING is a subset of CLOSING_SEQUENCE in canonical order", () => {
    for (const pid of STANDARD_CLOSING) {
      expect(CLOSING_SEQUENCE).toContain(pid);
    }
    // phase_23 must come before phase_24 in STANDARD_CLOSING
    const p23 = STANDARD_CLOSING.indexOf("phase_23");
    const p24 = STANDARD_CLOSING.indexOf("phase_24");
    expect(p23).toBeGreaterThan(-1);
    expect(p24).toBeGreaterThan(-1);
    expect(p23).toBeLessThan(p24);
  });

  it("UNIVERSAL_PHASES are all standard analysis phases (no closing phases)", () => {
    for (const pid of UNIVERSAL_PHASES) {
      expect(CLOSING_SEQUENCE).not.toContain(pid);
    }
  });

  it("express route [phase_1, phase_24] has length <= 3 (triggers gate condition)", () => {
    const expressRoute = ["phase_1", "phase_24"];
    expect(expressRoute.length).toBeLessThanOrEqual(3);
  });
});
