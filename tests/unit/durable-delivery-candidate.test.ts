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
});
