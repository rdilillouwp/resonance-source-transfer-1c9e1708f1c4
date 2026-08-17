import { describe, it, expect } from "vitest";
import {
  buildDurableDeliveryCandidate,
  readDurableDeliveryCandidate,
  isCannedWithholdEnvelope,
  isSubstantiveDeliveryBody,
  hashDeliveryBody,
  type DurableDeliveryCandidate,
} from "../../server/lib/runtime/output/durable-delivery-candidate";

const SUBSTANTIVE_BODY = "A".repeat(350);
const CANNED_BODY =
  "I can't release a reliable answer for this. The system was unable to construct a reliable final assessment from the available recovery state.";

describe("isCannedWithholdEnvelope", () => {
  it("returns true for canned withhold sentinel", () => {
    expect(isCannedWithholdEnvelope(CANNED_BODY)).toBe(true);
  });
  it("returns true case-insensitively", () => {
    expect(
      isCannedWithholdEnvelope(
        "  I Can't Release A Reliable Answer For This. extra text",
      ),
    ).toBe(true);
  });
  it("returns false for substantive body", () => {
    expect(isCannedWithholdEnvelope(SUBSTANTIVE_BODY)).toBe(false);
  });
  it("returns false for non-string input", () => {
    expect(isCannedWithholdEnvelope(null)).toBe(false);
    expect(isCannedWithholdEnvelope(42)).toBe(false);
  });
});

describe("isSubstantiveDeliveryBody", () => {
  it("returns true for long non-canned body", () => {
    expect(isSubstantiveDeliveryBody(SUBSTANTIVE_BODY)).toBe(true);
  });
  it("returns false for canned sentinel", () => {
    expect(isSubstantiveDeliveryBody(CANNED_BODY)).toBe(false);
  });
  it("returns false for short body", () => {
    expect(isSubstantiveDeliveryBody("short")).toBe(false);
  });
  it("respects custom minimum", () => {
    const body = "A".repeat(50);
    expect(isSubstantiveDeliveryBody(body, 40)).toBe(true);
    expect(isSubstantiveDeliveryBody(body, 100)).toBe(false);
  });
});

describe("buildDurableDeliveryCandidate", () => {
  it("builds a valid candidate from substantive body", () => {
    const cand = buildDurableDeliveryCandidate({
      body: SUBSTANTIVE_BODY,
      source: "synthesis",
      routeFamily: "personal_advisory_reflection",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    expect(cand.body).toBe(SUBSTANTIVE_BODY);
    expect(cand.source).toBe("synthesis");
    expect(cand.outputIntegrityPassed).toBe(true);
    expect(cand.safetyCompatible).toBe(true);
    expect(cand.publicationState).toBe("advisory");
    expect(cand.bodySha256).toHaveLength(64);
    expect(cand.bodySha256).toBe(hashDeliveryBody(SUBSTANTIVE_BODY));
  });
  it("throws on canned sentinel body", () => {
    expect(() =>
      buildDurableDeliveryCandidate({
        body: CANNED_BODY,
        source: "synthesis",
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      }),
    ).toThrow("Cannot persist non-substantive or canned delivery candidate");
  });
  it("throws on short body", () => {
    expect(() =>
      buildDurableDeliveryCandidate({
        body: "too short",
        source: "synthesis",
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      }),
    ).toThrow();
  });
});

describe("readDurableDeliveryCandidate", () => {
  it("returns null for null/missing ai blob", () => {
    expect(readDurableDeliveryCandidate(null)).toBeNull();
    expect(readDurableDeliveryCandidate({})).toBeNull();
  });
  it("returns null when candidate blob is missing", () => {
    expect(readDurableDeliveryCandidate({ someOtherField: "x" })).toBeNull();
  });
  it("returns null when body hash mismatch (tampered)", () => {
    const cand = buildDurableDeliveryCandidate({
      body: SUBSTANTIVE_BODY,
      source: "synthesis",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    const tampered = { ...cand, bodySha256: "0000000000000000000000000000000000000000000000000000000000000000" };
    expect(readDurableDeliveryCandidate({ durableDeliveryCandidate: tampered })).toBeNull();
  });
  it("returns null when outputIntegrityPassed is false", () => {
    const cand = buildDurableDeliveryCandidate({
      body: SUBSTANTIVE_BODY,
      source: "synthesis",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    const unverified = { ...cand, outputIntegrityPassed: false };
    expect(readDurableDeliveryCandidate({ durableDeliveryCandidate: unverified })).toBeNull();
  });
  it("round-trips a valid candidate", () => {
    const cand = buildDurableDeliveryCandidate({
      body: SUBSTANTIVE_BODY,
      source: "advisory_recovery",
      routeFamily: "personal_advisory_reflection",
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });
    const ai = { durableDeliveryCandidate: cand };
    const recovered = readDurableDeliveryCandidate(ai);
    expect(recovered).not.toBeNull();
    expect(recovered!.body).toBe(SUBSTANTIVE_BODY);
    expect(recovered!.source).toBe("advisory_recovery");
    expect(recovered!.routeFamily).toBe("personal_advisory_reflection");
  });

  describe("stale-generation guard", () => {
    it("accepts candidate when generationIds match", () => {
      const cand = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "advisory_recovery",
        generationId: 3,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: cand };
      expect(readDurableDeliveryCandidate(ai, 3)).not.toBeNull();
    });

    it("rejects candidate when generationId differs (gen-1 candidate read in gen-2)", () => {
      // Regression: DDC written in generation 1 must be rejected in generation 2
      const gen1Candidate = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "advisory_recovery",
        generationId: 1,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: gen1Candidate };
      expect(readDurableDeliveryCandidate(ai, 2)).toBeNull();
    });

    it("rejects candidate when generationId is null but currentGenerationId is set", () => {
      // Regression: candidates written without a generationId (null) must be rejected
      // when the reader has a valid currentGenerationId — null is indistinguishable
      // from a stale candidate that predates generation tracking.
      const nullGenCandidate = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "advisory_recovery",
        generationId: null,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: nullGenCandidate };
      expect(readDurableDeliveryCandidate(ai, 1)).toBeNull();
    });

    it("invokes onStaleRejected callback with correct details when rejecting stale candidate", () => {
      const gen1Candidate = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "synthesis",
        generationId: 1,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: gen1Candidate };
      const rejectedDetails: Array<{ candidateGenerationId: number | null; currentGenerationId: number }> = [];
      const result = readDurableDeliveryCandidate(ai, 2, (details) => rejectedDetails.push(details));
      expect(result).toBeNull();
      expect(rejectedDetails).toHaveLength(1);
      expect(rejectedDetails[0].candidateGenerationId).toBe(1);
      expect(rejectedDetails[0].currentGenerationId).toBe(2);
    });

    it("invokes onStaleRejected with null candidateGenerationId when candidate has no generation", () => {
      const nullGenCandidate = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "synthesis",
        generationId: null,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: nullGenCandidate };
      const rejectedDetails: Array<{ candidateGenerationId: number | null; currentGenerationId: number }> = [];
      readDurableDeliveryCandidate(ai, 5, (details) => rejectedDetails.push(details));
      expect(rejectedDetails).toHaveLength(1);
      expect(rejectedDetails[0].candidateGenerationId).toBeNull();
      expect(rejectedDetails[0].currentGenerationId).toBe(5);
    });

    it("does NOT invoke onStaleRejected when no currentGenerationId is supplied", () => {
      // When currentGenerationId is undefined/null, guard is inactive — no rejection.
      const nullGenCandidate = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "synthesis",
        generationId: null,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: nullGenCandidate };
      const rejectedDetails: Array<unknown> = [];
      const result = readDurableDeliveryCandidate(ai, undefined, (d) => rejectedDetails.push(d));
      expect(result).not.toBeNull();
      expect(rejectedDetails).toHaveLength(0);
    });

    it("does NOT invoke onStaleRejected when currentGenerationId is null", () => {
      // null currentGenerationId: guard inactive, candidate passes.
      const cand = buildDurableDeliveryCandidate({
        body: SUBSTANTIVE_BODY,
        source: "synthesis",
        generationId: 7,
        outputIntegrityPassed: true,
        safetyCompatible: true,
        publicationState: "advisory",
      });
      const ai = { durableDeliveryCandidate: cand };
      const rejectedDetails: Array<unknown> = [];
      const result = readDurableDeliveryCandidate(ai, null, (d) => rejectedDetails.push(d));
      expect(result).not.toBeNull();
      expect(rejectedDetails).toHaveLength(0);
    });
  });
});
