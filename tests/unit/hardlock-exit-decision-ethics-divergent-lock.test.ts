/**
 * Task #2554 — Regression coverage for the divergent-lock risk at the
 * hardlock-exit recovery path in phase-controller.ts.
 *
 * Background: After recoverDecisionUnderUncertainty returns a non-advisory
 * outcome at the phase-gate site (~line 1745) and cap-exhaustion is not yet
 * triggered, phase-controller falls through to the hardlock-exit path at
 * ~line 2563:
 *
 *   const _parCanDeferCanonicalWrite = _isParRouteForPhaseGate;
 *   if (!_parCanDeferCanonicalWrite) {
 *     await writeCanonicalTerminalStatus({ ... hard_withhold ... });
 *     return { ecpeSummary: null };
 *   }
 *   // PAR: fall through to the delivery gate.
 *
 * `_isParRouteForPhaseGate` is the SAME value derived at line 1690 from
 * resolveCanonicalRouteAuthority (the site covered by Task #2543).  However,
 * the semantic risk here is distinct: if the divergent-lock bug were present
 * (_isParRouteForPhaseGate=true due to stale routeProfile winning over the
 * lockedRouteFamily lock), then `_parCanDeferCanonicalWrite` would be true,
 * causing the session to SKIP the immediate hard_withhold write and fall
 * through to the delivery gate.  A decision_ethics session would then receive
 * the PAR delivery-gate evaluation instead of terminating with hard_withhold —
 * the wrong outcome class entirely.
 *
 * This file mirrors the exact phase-controller logic at lines ~1681–1690 and
 * ~2557–2563:
 *
 *   const _phaseGateAuthority = resolveCanonicalRouteAuthority({
 *     lockedRouteFamily: _finalizeAdaptive.lockedRouteFamily,
 *     isDecisionSession: _finalizeAdaptive.isDecisionSession === true,
 *     routeProfile: finalizeRouteProfile,
 *     consumerName: "phase-gate-par-check",
 *   });
 *   const _isParRouteForPhaseGate = _phaseGateAuthority.isPersonalAdvisory;
 *   // ... (at the hardlock-exit) ...
 *   const _parCanDeferCanonicalWrite = _isParRouteForPhaseGate;
 *
 * Tests assert:
 *   1. With lock=decision_ethics + routeProfile=PAR, resolveCanonicalRouteAuthority
 *      returns isPersonalAdvisory=false — the lock wins.
 *   2. _parCanDeferCanonicalWrite is therefore false — the session writes
 *      hard_withhold immediately and does NOT defer to the delivery gate.
 *      (If the bug were present, this would be true and the session would
 *      fall through to the PAR delivery gate — the wrong path.)
 *   3. The same divergent-lock session, where recoverDecisionUnderUncertainty
 *      returned non-advisory (no decision shape), also returns withhold/
 *      NO_DECISION_OBJECT — confirming both the recovery call and the
 *      _parCanDeferCanonicalWrite derivation are consistent under the fix.
 *   4. The symmetric counterfactual: without the lock (routeProfile=PAR only),
 *      _parCanDeferCanonicalWrite=true, so the session correctly defers to the
 *      delivery gate (the correct PAR behaviour).
 */

import { describe, it, expect } from "vitest";
import { resolveCanonicalRouteAuthority } from "../../server/lib/runtime/phase-classification";
import { recoverDecisionUnderUncertainty } from "../../server/lib/runtime/decision-recovery";
import { detectDecisionShape } from "../../shared/decision-recovery-contract";

// ── Fixtures ──────────────────────────────────────────────────────────────────

/**
 * A non-decision-shaped prompt — simulates a reflective ethics query with no
 * detectable decision object.  Under the divergent-lock bug at the hardlock-
 * exit site, this session would get _parCanDeferCanonicalWrite=true and fall
 * through to the delivery gate.  After the fix it must get
 * _parCanDeferCanonicalWrite=false and terminate with hard_withhold.
 *
 * Deliberately avoids decision-signal language ("should I", "do I", "choose")
 * so detectDecisionShape returns null.
 */
const NON_DECISION_ETHICS_PROMPT =
  "I feel deeply conflicted about what happened.  The moral weight of institutional " +
  "authority being used to silence dissent within an organization troubles me.  " +
  "There is a real tension between loyalty, truth-telling, and collective harm here.";

// ── Helpers that mirror the hardlock-exit phase-controller logic ──────────────

/**
 * Reproduces the _isParRouteForPhaseGate derivation from phase-controller.ts
 * lines ~1681–1690, and the _parCanDeferCanonicalWrite derivation from
 * line ~2563, using "phase-gate-par-check" as consumerName to match the
 * production call site exactly.
 */
function computeHardlockExitFlags(opts: {
  lockedRouteFamily: string | null;
  routeProfile: string | null;
}): {
  isParRouteForPhaseGate: boolean;
  parCanDeferCanonicalWrite: boolean;
} {
  const authority = resolveCanonicalRouteAuthority({
    lockedRouteFamily: opts.lockedRouteFamily,
    isDecisionSession: false,
    routeProfile: opts.routeProfile,
    consumerName: "phase-gate-par-check",
  });
  const isParRouteForPhaseGate = authority.isPersonalAdvisory;
  // Mirrors line 2563: const _parCanDeferCanonicalWrite = _isParRouteForPhaseGate;
  const parCanDeferCanonicalWrite = isParRouteForPhaseGate;
  return { isParRouteForPhaseGate, parCanDeferCanonicalWrite };
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe(
  "hardlock-exit decision_ethics divergent-lock — _parCanDeferCanonicalWrite routing (Task #2554)",
  () => {
    // ── Step 1: resolver produces isPersonalAdvisory=false ───────────────────

    it("lock=decision_ethics + routeProfile=PAR → isPersonalAdvisory=false (lock wins)", () => {
      const { isParRouteForPhaseGate } = computeHardlockExitFlags({
        lockedRouteFamily: "decision_ethics_tradeoff",
        routeProfile: "personal_advisory_reflection",
      });
      expect(isParRouteForPhaseGate).toBe(false);
    });

    // ── Step 2: _parCanDeferCanonicalWrite=false blocks the delivery-gate deferral ─
    //
    // With isPersonalAdvisory=false, phase-controller derives:
    //   _parCanDeferCanonicalWrite = _isParRouteForPhaseGate = false
    //
    // The session therefore takes the `if (!_parCanDeferCanonicalWrite)` branch:
    // it writes hard_withhold immediately and returns — it does NOT fall
    // through to the delivery gate.  If the divergent-lock bug were present,
    // _parCanDeferCanonicalWrite would be true, routing the session into the
    // PAR delivery gate instead (the wrong outcome class for decision_ethics).

    it(
      "divergent-lock (decision_ethics lock + PAR profile): " +
        "_parCanDeferCanonicalWrite=false — hard_withhold fires immediately, " +
        "NOT deferred to delivery gate",
      () => {
        const { isParRouteForPhaseGate, parCanDeferCanonicalWrite } =
          computeHardlockExitFlags({
            lockedRouteFamily: "decision_ethics_tradeoff",
            routeProfile: "personal_advisory_reflection",
          });

        // The fix: lock overrides stale routeProfile → isPersonalAdvisory=false.
        expect(isParRouteForPhaseGate).toBe(false);

        // _parCanDeferCanonicalWrite is the direct assignment from the same
        // variable — must be false.  If true, the session would bypass the
        // immediate hard_withhold write and fall through to the delivery gate.
        expect(parCanDeferCanonicalWrite).toBe(false);
      },
    );

    // ── Step 3: recovery call consistency — non-decision prompt withholds ────
    //
    // The _isParRouteForPhaseGate value also drives isNonDecisionAdvisory in
    // the earlier recoverDecisionUnderUncertainty call at line 1761.  Confirm
    // that for the same divergent-lock config with a non-decision prompt, the
    // recovery helper returns withhold/NO_DECISION_OBJECT (not
    // non_decision_advisory_route) — verifying both the hardlock-exit flag and
    // the recovery call are consistent under the fix.

    it(
      "divergent-lock (decision_ethics lock + PAR profile): non-decision prompt " +
        "→ recovery returns withhold/NO_DECISION_OBJECT (consistent with _parCanDeferCanonicalWrite=false)",
      () => {
        const { isParRouteForPhaseGate } = computeHardlockExitFlags({
          lockedRouteFamily: "decision_ethics_tradeoff",
          routeProfile: "personal_advisory_reflection",
        });

        const shape = detectDecisionShape(NON_DECISION_ETHICS_PROMPT);
        // Confirm the fixture has no detectable decision shape.
        expect(shape).toBeNull();

        // isNonDecisionAdvisory mirrors line 1761:
        //   isNonDecisionAdvisory: _isParRouteForPhaseGate && !shape
        const isNonDecisionAdvisory = isParRouteForPhaseGate && !shape;
        // The fix: false because the lock overrides the stale routeProfile.
        expect(isNonDecisionAdvisory).toBe(false);

        const outcome = recoverDecisionUnderUncertainty({
          promptText: NON_DECISION_ETHICS_PROMPT,
          decisionShape: shape ?? undefined,
          confidenceBand: "LOW",
          missingInputs: [],
          isNonDecisionAdvisory,
        });

        // Must NOT be the soft advisory template path.
        expect(outcome.kind).not.toBe("non_decision_advisory_route");
        // Must be a strict withhold with NO_DECISION_OBJECT.
        expect(outcome.kind).toBe("withhold");
        if (outcome.kind === "withhold") {
          expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
        }
      },
    );

    // ── Step 4: counterfactual — PAR-only (no lock) correctly defers ─────────
    //
    // Without the lock, routeProfile=PAR alone is authoritative.
    // isPersonalAdvisory=true → _parCanDeferCanonicalWrite=true, so the
    // session correctly defers to the delivery gate rather than hard-witholding.
    // This confirms the fix is specifically about the lock override, not a
    // blanket suppression of the PAR delivery-gate deferral.

    it(
      "counterfactual — no lock, routeProfile=PAR only: " +
        "_parCanDeferCanonicalWrite=true (correct PAR deferral to delivery gate)",
      () => {
        const { isParRouteForPhaseGate, parCanDeferCanonicalWrite } =
          computeHardlockExitFlags({
            lockedRouteFamily: null,
            routeProfile: "personal_advisory_reflection",
          });

        // Without the lock, PAR profile is authoritative.
        expect(isParRouteForPhaseGate).toBe(true);

        // _parCanDeferCanonicalWrite=true — the session defers to the delivery
        // gate, which is correct for a genuine PAR session.
        expect(parCanDeferCanonicalWrite).toBe(true);
      },
    );

    // ── Step 5: decision_ethics lock + null routeProfile — still hard-withholds
    //
    // Edge case: lockedRouteFamily=decision_ethics with no routeProfile at all.
    // The lock alone must produce isPersonalAdvisory=false and
    // _parCanDeferCanonicalWrite=false.

    it(
      "lock=decision_ethics + routeProfile=null → _parCanDeferCanonicalWrite=false " +
        "(lock alone is sufficient to block PAR deferral)",
      () => {
        const { isParRouteForPhaseGate, parCanDeferCanonicalWrite } =
          computeHardlockExitFlags({
            lockedRouteFamily: "decision_ethics_tradeoff",
            routeProfile: null,
          });

        expect(isParRouteForPhaseGate).toBe(false);
        expect(parCanDeferCanonicalWrite).toBe(false);
      },
    );
  },
);
