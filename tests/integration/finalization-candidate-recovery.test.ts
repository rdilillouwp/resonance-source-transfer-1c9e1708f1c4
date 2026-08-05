/**
 * Integration test: finalization-gate durable delivery candidate recovery.
 *
 * When a prior finalization attempt persisted a durableDeliveryCandidate in the
 * AI blob but was pre-empted by the watchdog before writing the final columns
 * (session-2993 class failure, D-1), re-finalization must recover the candidate
 * body rather than falling through to the canned withhold sentinel.
 */
import { describe, it, expect } from "vitest";
import {
  buildDurableDeliveryCandidate,
  readDurableDeliveryCandidate,
  isSubstantiveDeliveryBody,
  isCannedWithholdEnvelope,
} from "../../server/lib/runtime/output/durable-delivery-candidate";

const ADVISORY_BODY = `
## Advisory — Personal Reflection

Your situation involves a genuine decision with meaningful tradeoffs. Here is my best-effort guidance.

**What I recommend:** Start by clarifying your own priorities before making any commitment.

**Why this matters:** The tension you're describing is a real values conflict, not a practical problem with an obvious solution.

**When to reconsider:** If the situation changes or you gain new information, this advice may not hold.

This advice is specific to what you've described. Verify your assumptions before acting.
`.trim();

describe("finalization-gate durable candidate recovery", () => {
  it("readDurableDeliveryCandidate recovers a valid candidate from the AI blob", () => {
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "advisory_recovery",
      routeFamily: "personal_advisory_reflection",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const ai = { durableDeliveryCandidate: cand };
    const recovered = readDurableDeliveryCandidate(ai);

    expect(recovered).not.toBeNull();
    expect(recovered!.body).toBe(ADVISORY_BODY);
    expect(isSubstantiveDeliveryBody(recovered!.body)).toBe(true);
    expect(isCannedWithholdEnvelope(recovered!.body)).toBe(false);
  });

  it("recovery body is substantive and not a canned sentinel", () => {
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "advisory_recovery",
      routeFamily: "personal_advisory_reflection",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const ai = { durableDeliveryCandidate: cand };
    const recovered = readDurableDeliveryCandidate(ai);

    expect(recovered!.outputIntegrityPassed).toBe(true);
    expect(recovered!.safetyCompatible).toBe(true);
    expect(recovered!.publicationState).toBe("advisory");
    expect(recovered!.body.length).toBeGreaterThan(300);
  });

  it("returns null when no candidate is present", () => {
    const ai = { someOtherField: "x" };
    expect(readDurableDeliveryCandidate(ai)).toBeNull();
  });

  it("returns null when outputIntegrityPassed is false (delivery not authorized)", () => {
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "advisory_recovery",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    const tampered = { ...cand, outputIntegrityPassed: false };
    expect(readDurableDeliveryCandidate({ durableDeliveryCandidate: tampered })).toBeNull();
  });

  it("returns null when body hash is tampered (integrity check)", () => {
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "advisory_recovery",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    const tampered = { ...cand, body: ADVISORY_BODY + " (tampered)" };
    expect(readDurableDeliveryCandidate({ durableDeliveryCandidate: tampered })).toBeNull();
  });
});
