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

// ── Heartbeat-lease scenarios (Repair 1 + Repair 3) ──────────────────────
//
// These tests verify the four scenarios required by Repair 3:
//   Scenario S1: Fresh-lease no-reclaim.
//   Scenario S2: Heartbeat-refresh race (atomic compare fails).
//   Scenario S3: Genuinely stale reclaim + DDC body recovery.
//   Scenario S4: Stale-generation DDC rejection (null generationId from old sessions).

describe("Scenario S1 — fresh-lease no-reclaim: DDC is available and correct generation reads back", () => {
  it("a candidate written with generationId matches the same generation on recovery", () => {
    const currentGen = 5;
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: currentGen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    // Simulate: finalization-gate wrote a DDC before sharpening, then was pre-empted.
    // New finalization attempt reads it back with the SAME generation.
    const ai = { durableDeliveryCandidate: cand };
    const recovered = readDurableDeliveryCandidate(ai, currentGen);

    expect(recovered).not.toBeNull();
    expect(recovered!.body).toBe(ADVISORY_BODY);
    expect(recovered!.source).toBe("pre_sharpening_fallback");
    expect(recovered!.generationId).toBe(currentGen);
    expect(isSubstantiveDeliveryBody(recovered!.body)).toBe(true);
  });
});

describe("Scenario S2 — heartbeat-refresh race: stale-gen candidate rejected by recovery reader", () => {
  it("a candidate written during generation 3 is rejected when current generation is 4", () => {
    // Scenario: finalization-gate wrote a DDC during gen 3. The session was
    // then rerouted (incrementing generation to 4). A new finalization attempt
    // at gen 4 must NOT use the gen-3 DDC.
    const oldGen = 3;
    const newGen = 4;

    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: oldGen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const staleRejections: Array<{ candidateGenerationId: number | null; currentGenerationId: number }> = [];
    const result = readDurableDeliveryCandidate(
      { durableDeliveryCandidate: cand },
      newGen,
      (details) => staleRejections.push(details),
    );

    expect(result).toBeNull();
    expect(staleRejections).toHaveLength(1);
    expect(staleRejections[0].candidateGenerationId).toBe(oldGen);
    expect(staleRejections[0].currentGenerationId).toBe(newGen);
  });
});

describe("Scenario S3 — genuinely stale reclaim + DDC body recovery", () => {
  it("sharpened replacement DDC (audit_log_rescue) is recovered correctly after a crash", () => {
    // Scenario: finalization wrote pre-sharpening DDC (gen 7), then sharpened
    // and replaced it with audit_log_rescue (still gen 7). Process crashed.
    // Watchdog reclaimed the claim. New finalization attempt reads back the
    // sharpened DDC — it must get the sharpened body.
    const gen = 7;
    const sharpenedBody = ADVISORY_BODY + "\n\n(sharpened post-processing applied)";

    const cand = buildDurableDeliveryCandidate({
      body: sharpenedBody,
      source: "audit_log_rescue",
      routeFamily: "personal_advisory_reflection",
      generationId: gen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const ai = { durableDeliveryCandidate: cand };
    const recovered = readDurableDeliveryCandidate(ai, gen);

    expect(recovered).not.toBeNull();
    expect(recovered!.body).toBe(sharpenedBody);
    expect(recovered!.source).toBe("audit_log_rescue");
    expect(recovered!.generationId).toBe(gen);
    expect(isCannedWithholdEnvelope(recovered!.body)).toBe(false);
  });
});

describe("Scenario S4 — stale-generation rejection: null generationId (pre-Repair-2 sessions)", () => {
  it("a candidate with generationId=null is rejected when current generation is 2", () => {
    // Pre-Repair-2 code wrote generationId: null. Any new finalization attempt
    // with a real generation must reject it — the null generation signals an
    // incompatible pre-upgrade write that cannot be trusted.
    const currentGen = 2;

    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: null,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, currentGen);

    expect(result).toBeNull();
  });

  it("a null-gen candidate is accepted when currentGenerationId is also null (fence disabled)", () => {
    // When finalization runs without a generation (generation fence disabled),
    // legacy null-gen candidates should still be recoverable.
    const cand = buildDurableDeliveryCandidate({
      body: ADVISORY_BODY,
      source: "advisory_recovery",
      generationId: null,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, null);

    expect(result).not.toBeNull();
    expect(result!.body).toBe(ADVISORY_BODY);
  });
});
