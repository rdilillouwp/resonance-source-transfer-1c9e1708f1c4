/**
 * Task #2549 — Regression coverage for the cap-exhaustion advisory path
 * sending decision_ethics sessions into the advisory soft path.
 *
 * Background: The cap-exhaustion recovery block in phase-controller.ts
 * (~line 2354–2371) calls resolveCanonicalRouteAuthority to derive
 * `_isParRouteForCapExh`, and then passes `isNonDecisionAdvisory:
 * _isParRouteForCapExh && !capExhShape` into recoverDecisionUnderUncertainty.
 *
 * The same divergent-lock risk exists here as at the phase-gate site
 * (covered by Task #2543): a stale `routeProfile="personal_advisory_reflection"`
 * with an explicit `lockedRouteFamily="decision_ethics_tradeoff"` lock must NOT
 * produce `_isParRouteForCapExh=true`.  If it did, a non-decision-shaped ethics
 * prompt would route into the non_decision_advisory_route soft path instead of
 * withholding as NO_DECISION_OBJECT.
 *
 * This file simulates the exact phase-controller logic at lines ~2354–2371:
 *
 *   const _capExhAuthority = resolveCanonicalRouteAuthority({
 *     lockedRouteFamily: _finalizeAdaptive.lockedRouteFamily,
 *     isDecisionSession: _finalizeAdaptive.isDecisionSession === true,
 *     routeProfile: finalizeRouteProfile,
 *     consumerName: "cap-exh-par-check",
 *   });
 *   const _isParRouteForCapExh = _capExhAuthority.isPersonalAdvisory;
 *   const capExhOutcome = recoverDecisionUnderUncertainty({
 *     promptText: userInput || "",
 *     ...(capExhShape ? { decisionShape: capExhShape } : {}),
 *     confidenceBand: "LOW",
 *     missingInputs: [],
 *     synthesizedOutput: capSynthRaw || undefined,
 *     isNonDecisionAdvisory: _isParRouteForCapExh && !capExhShape,
 *   });
 *
 * Tests assert:
 *   1. With lock=decision_ethics + routeProfile=PAR, resolveCanonicalRouteAuthority
 *      returns isPersonalAdvisory=false — the lock wins.
 *   2. isNonDecisionAdvisory is therefore false, and recoverDecisionUnderUncertainty
 *      returns withhold/NO_DECISION_OBJECT for a non-decision prompt (not
 *      non_decision_advisory_route — which would be the bug).
 *   3. The same divergent-lock session with a decision-shaped prompt returns
 *      kind:"advisory" (a Decision Recovery artifact), not a non-decision template.
 *   4. The symmetric counterfactual: without the lock override (routeProfile=PAR
 *      only, no lock), isNonDecisionAdvisory=true and the same non-decision prompt
 *      correctly returns non_decision_advisory_route (PAR soft path).
 */

import { describe, it, expect } from "vitest";
import { resolveCanonicalRouteAuthority } from "../../server/lib/runtime/phase-classification";
import { recoverDecisionUnderUncertainty } from "../../server/lib/runtime/decision-recovery";
import { detectDecisionShape } from "../../shared/decision-recovery-contract";

// ── Fixtures ──────────────────────────────────────────────────────────────────

/**
 * A non-decision-shaped prompt — simulates a reflective ethics query that has no
 * detectable decision object.  Under the divergent-lock bug, this would trigger
 * non_decision_advisory_route at the cap-exhaustion site; after the fix it must
 * withhold as NO_DECISION_OBJECT when the lock is decision_ethics_tradeoff.
 *
 * Deliberately avoids decision-signal language ("should I", "do I", "choose", etc.)
 * so detectDecisionShape returns null and the isNonDecisionAdvisory branch fires.
 */
const NON_DECISION_ETHICS_PROMPT =
  "I feel deeply conflicted about what happened.  The moral weight of institutional " +
  "authority being used to silence dissent within an organization troubles me.  " +
  "There is a real tension between loyalty, truth-telling, and collective harm here.";

/**
 * A decision-shaped ethics prompt — should produce a Decision Recovery artifact
 * (kind:"advisory") regardless of the stale routeProfile.
 */
const DECISION_ETHICS_PROMPT =
  "Should I report my manager's misconduct to HR even though it will almost " +
  "certainly end my career at this company?  I have documented evidence but I " +
  "know the institution protects its own.";

// ── Helpers that mirror the cap-exhaustion phase-controller logic ─────────────

/**
 * Reproduces the _isParRouteForCapExh derivation from phase-controller.ts
 * lines ~2354–2364, using "cap-exh-par-check" as consumerName to match the
 * production call site exactly.
 */
function computeIsParRouteForCapExh(opts: {
  lockedRouteFamily: string | null;
  routeProfile: string | null;
}): boolean {
  const authority = resolveCanonicalRouteAuthority({
    lockedRouteFamily: opts.lockedRouteFamily,
    isDecisionSession: false,
    routeProfile: opts.routeProfile,
    consumerName: "cap-exh-par-check",
  });
  return authority.isPersonalAdvisory;
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe(
  "cap-exhaustion decision_ethics divergent-lock — recoverDecisionUnderUncertainty routing (Task #2549)",
  () => {
    // ── Step 1: resolver produces isPersonalAdvisory=false ───────────────────

    it("lock=decision_ethics + routeProfile=PAR → isPersonalAdvisory=false (lock wins)", () => {
      const isParRoute = computeIsParRouteForCapExh({
        lockedRouteFamily: "decision_ethics_tradeoff",
        routeProfile: "personal_advisory_reflection",
      });
      expect(isParRoute).toBe(false);
    });

    // ── Step 2: isNonDecisionAdvisory=false blocks the advisory soft path ────
    //
    // With isPersonalAdvisory=false, phase-controller computes:
    //   isNonDecisionAdvisory = _isParRouteForCapExh && !capExhShape
    //                         = false && !shape
    //                         = false
    //
    // A non-decision prompt must therefore receive withhold/NO_DECISION_OBJECT,
    // NOT the non_decision_advisory_route that the divergent-lock bug would
    // produce at the cap-exhaustion site.

    it(
      "divergent-lock (decision_ethics lock + PAR profile): non-decision prompt → " +
        "withhold/NO_DECISION_OBJECT, NOT non_decision_advisory_route",
      () => {
        const isParRoute = computeIsParRouteForCapExh({
          lockedRouteFamily: "decision_ethics_tradeoff",
          routeProfile: "personal_advisory_reflection",
        });

        const shape = detectDecisionShape(NON_DECISION_ETHICS_PROMPT);
        // Confirm the fixture has no detectable decision shape (required for this
        // path to reach the isNonDecisionAdvisory branch inside the helper).
        expect(shape).toBeNull();

        const isNonDecisionAdvisory = isParRoute && !shape;
        // The fix: this must be false because the lock overrides the routeProfile.
        expect(isNonDecisionAdvisory).toBe(false);

        const outcome = recoverDecisionUnderUncertainty({
          promptText: NON_DECISION_ETHICS_PROMPT,
          decisionShape: shape ?? undefined,
          confidenceBand: "LOW",
          missingInputs: [],
          isNonDecisionAdvisory,
        });

        // Must NOT be the soft advisory template path (which would be the bug).
        expect(outcome.kind).not.toBe("non_decision_advisory_route");
        // Must be a strict withhold with NO_DECISION_OBJECT.
        expect(outcome.kind).toBe("withhold");
        if (outcome.kind === "withhold") {
          expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
        }
      },
    );

    // ── Step 3: decision-shaped prompt → Decision Recovery artifact ──────────
    //
    // When the ethics session has a real decision object, the outcome must be a
    // Decision Recovery artifact (kind:"advisory"), not an advisory template
    // stub or a withhold.

    it(
      "divergent-lock (decision_ethics lock + PAR profile): decision-shaped prompt → " +
        "Decision Recovery artifact (kind:advisory)",
      () => {
        const isParRoute = computeIsParRouteForCapExh({
          lockedRouteFamily: "decision_ethics_tradeoff",
          routeProfile: "personal_advisory_reflection",
        });

        const shape = detectDecisionShape(DECISION_ETHICS_PROMPT);
        // Confirm the fixture has a detectable decision shape.
        expect(shape).not.toBeNull();

        const isNonDecisionAdvisory = isParRoute && !shape;
        expect(isNonDecisionAdvisory).toBe(false);

        const outcome = recoverDecisionUnderUncertainty({
          promptText: DECISION_ETHICS_PROMPT,
          decisionShape: shape ?? undefined,
          confidenceBand: "LOW",
          missingInputs: [],
          isNonDecisionAdvisory,
        });

        // Must produce a Decision Recovery artifact, not a soft advisory or withhold.
        expect(outcome.kind).toBe("advisory");
        if (outcome.kind === "advisory") {
          // The artifact must have the required fields of an AdvisoryArtifact.
          expect(outcome.artifact).toBeDefined();
          expect(outcome.artifact.bottomLine).toBeTruthy();
          expect(outcome.artifact.recommendedAction).toBeTruthy();
          expect(outcome.artifact.confidencePosture).toBeTruthy();
        }
      },
    );

    // ── Step 4: counterfactual — PAR-only (no lock) correctly uses soft path ─
    //
    // Without the lock, routeProfile=PAR alone is authoritative.
    // isPersonalAdvisory=true, so isNonDecisionAdvisory=true for a non-decision
    // prompt, and the helper correctly returns non_decision_advisory_route.
    // This confirms the fix is specifically about the lock override, not a
    // blanket suppression of the advisory path.

    it(
      "counterfactual — no lock, routeProfile=PAR only: non-decision prompt → " +
        "non_decision_advisory_route (correct PAR soft path)",
      () => {
        const isParRoute = computeIsParRouteForCapExh({
          lockedRouteFamily: null,
          routeProfile: "personal_advisory_reflection",
        });
        // Without the lock, PAR profile is authoritative.
        expect(isParRoute).toBe(true);

        const shape = detectDecisionShape(NON_DECISION_ETHICS_PROMPT);
        expect(shape).toBeNull();

        const isNonDecisionAdvisory = isParRoute && !shape;
        // No lock — advisory soft path is correct here.
        expect(isNonDecisionAdvisory).toBe(true);

        const outcome = recoverDecisionUnderUncertainty({
          promptText: NON_DECISION_ETHICS_PROMPT,
          decisionShape: shape ?? undefined,
          confidenceBand: "LOW",
          missingInputs: [],
          isNonDecisionAdvisory,
        });

        // Must be the advisory soft path — this is the correct PAR behaviour.
        expect(outcome.kind).toBe("non_decision_advisory_route");
      },
    );
  },
);
