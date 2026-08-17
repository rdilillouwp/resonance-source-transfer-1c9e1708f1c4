/**
 * Task #2244 regression: grief/reflective (personal_advisory_reflection /
 * PAR) emergency-fallback gap.
 *
 * Symptom: when synthesis fails/degrades internally for a PAR session, the
 * personal-advisory quality gate's deterministic fallback
 * (`buildDeterministicAdvisoryFallback` -> `stripListicleFormatting`) can
 * write a short-but-nonempty `synthesizedOutput` (roughly 150-250 chars) —
 * above the 100-char write threshold in `updateSessionSynthesizedOutput`,
 * but far below the 750-char publication-collapse floor.
 *
 * The emergency-completion contract in `finalizeSession`
 * (server/lib/runtime/phase-controller.ts) previously gated on
 * `!existingSynthesizedOutput` — a truthy check. A short-but-nonempty body
 * made that check false, so the ENTIRE contract (including the 750-char
 * floor-supplement guard) was skipped, and the near-empty degraded body
 * shipped as the final advisory output.
 *
 * The fix: `shouldEnforceEmergencySynthesisContract` fires whenever the
 * existing synthesized output is empty OR below the substantive floor
 * (750 chars), not only when it is completely falsy. `selectEmergencyOutputSeed`
 * then preserves that existing short-but-real body (if >= 100 chars) as the
 * seed for the floor-supplement guard, instead of discarding it.
 *
 * This suite locks:
 *   1. The negative control: the pre-fix falsy-only gate would NOT have
 *      fired for a short-but-nonempty PAR fallback body, reproducing the
 *      near-empty-output bug.
 *   2. The positive fix: the new gate DOES fire for that same short body.
 *   3. The seed-selection contract: the short existing body is preserved
 *      (not discarded) as the emergency-output seed so it can be
 *      supplemented up to a substantive length, rather than shipping the
 *      ~200-char near-empty body as final output.
 *   4. An end-to-end-style simulation of the full decision, proving the
 *      resulting seed is retained and is not itself the near-empty symptom.
 */

import { describe, it, expect } from "vitest";
import {
  shouldEnforceEmergencySynthesisContract,
  selectEmergencyOutputSeed,
  EMERGENCY_CONTRACT_SUBSTANTIVE_FLOOR,
} from "../../server/lib/runtime/phase-controller";

// Representative short degraded body a PAR (grief/reflective) deterministic
// fallback can realistically produce — well above the 100-char write
// threshold but well below the 750-char substantive floor, matching the
// reported ~200-char symptom.
const PAR_DEGRADED_FALLBACK_BODY =
  "I'm sorry for your loss. Grief can feel overwhelming, and there is no single right way to move through it. Take things one day at a time and be gentle with yourself as you process this loss.";

describe("Task #2244: PAR emergency-fallback gap — decision helpers", () => {
  it("sanity: the representative degraded PAR fallback body is inside the bug window (>=100 chars, <750 chars)", () => {
    expect(PAR_DEGRADED_FALLBACK_BODY.length).toBeGreaterThanOrEqual(100);
    expect(PAR_DEGRADED_FALLBACK_BODY.length).toBeLessThan(EMERGENCY_CONTRACT_SUBSTANTIVE_FLOOR);
  });

  it("NEGATIVE CONTROL: the pre-fix falsy-only check would NOT have caught this short-but-nonempty body (reproduces the original bug condition)", () => {
    // This models the exact pre-fix condition: `!postSynthSession?.synthesizedOutput`.
    const preFixWouldFire = !PAR_DEGRADED_FALLBACK_BODY;
    expect(preFixWouldFire).toBe(false);
  });

  it("POSITIVE FIX: shouldEnforceEmergencySynthesisContract fires for a short-but-nonempty PAR fallback body", () => {
    const fires = shouldEnforceEmergencySynthesisContract(
      PAR_DEGRADED_FALLBACK_BODY,
      /* synthSkippedMinimalContext */ false,
    );
    expect(fires).toBe(true);
  });

  it("does NOT fire when existing output already meets the substantive floor", () => {
    const substantiveBody = "x".repeat(EMERGENCY_CONTRACT_SUBSTANTIVE_FLOOR);
    const fires = shouldEnforceEmergencySynthesisContract(substantiveBody, false);
    expect(fires).toBe(false);
  });

  it("fires for completely empty/null existing output (original falsy case still covered)", () => {
    expect(shouldEnforceEmergencySynthesisContract(null, false)).toBe(true);
    expect(shouldEnforceEmergencySynthesisContract("", false)).toBe(true);
    expect(shouldEnforceEmergencySynthesisContract(undefined, false)).toBe(true);
  });

  it("does not fire when the session explicitly skipped synthesis for minimal context, regardless of body length", () => {
    const fires = shouldEnforceEmergencySynthesisContract(PAR_DEGRADED_FALLBACK_BODY, true);
    expect(fires).toBe(false);
  });

  it("selectEmergencyOutputSeed preserves the short-but-real PAR fallback body instead of discarding it", () => {
    const seed = selectEmergencyOutputSeed(PAR_DEGRADED_FALLBACK_BODY);
    expect(seed).toBe(PAR_DEGRADED_FALLBACK_BODY);
    expect(seed.length).toBeGreaterThan(0);
  });

  it("selectEmergencyOutputSeed returns empty string for sub-100-char bodies so the caller falls through to lastPhaseOutput", () => {
    const seed = selectEmergencyOutputSeed("too short");
    expect(seed).toBe("");
  });

  it("END-TO-END SIMULATION: full contract decision for a PAR session with a near-empty degraded synthesized output", () => {
    // Simulates the exact sequence in finalizeSession's emergency-completion
    // contract for a PAR session whose synthesis pipeline degraded to the
    // ~200-char deterministic fallback body.
    const existingSynthesizedOutput = PAR_DEGRADED_FALLBACK_BODY;
    const synthSkippedMinimalContext = false;

    const contractNeeded = shouldEnforceEmergencySynthesisContract(
      existingSynthesizedOutput,
      synthSkippedMinimalContext,
    );
    expect(contractNeeded).toBe(true);

    // Under the pre-fix code, this branch would never have been reached —
    // the near-empty body would have shipped as-is. Now that the contract
    // fires, the seed-selection logic must retain (not discard) the real
    // degraded content so the floor-supplement guard downstream can extend
    // it to a substantive length rather than replacing it with unrelated
    // boilerplate.
    const seed = contractNeeded ? selectEmergencyOutputSeed(existingSynthesizedOutput) : "";
    expect(seed).toBe(existingSynthesizedOutput);
    expect(seed.length).toBeGreaterThan(0);

    // The near-empty ~200-char body must not be mistaken for "already
    // substantive" — it must still be below the floor after being selected
    // as the seed, proving the floor-supplement guard downstream is the one
    // responsible for growing it to a publishable length rather than this
    // decision layer prematurely treating it as done.
    expect(seed.length).toBeLessThan(EMERGENCY_CONTRACT_SUBSTANTIVE_FLOOR);
  });
});
