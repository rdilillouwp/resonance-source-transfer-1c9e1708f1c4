// ═══════════════════════════════════════════════════════════════════════════
// PRE-SHARPENING DDC RECOVERY — unit tests (Repair 2)
//
// Tests for the provisional durable-delivery-candidate written BEFORE
// language sharpening runs. These tests verify:
//
//   DDC-A  buildDurableDeliveryCandidate with a numeric generationId is
//          accepted by readDurableDeliveryCandidate with the same generation.
//   DDC-B  A candidate with generationId=null is rejected by
//          readDurableDeliveryCandidate when a current generation is supplied
//          (Repair 2 bug: null ≠ numeric generation).
//   DDC-C  A candidate with a stale generationId is rejected (mismatch).
//   DDC-D  A candidate with source="pre_sharpening_fallback" and correct
//          generationId is recovered (source field does not block recovery).
//   DDC-E  A candidate with source="audit_log_rescue" (sharpened replacement)
//          and correct generationId is recovered.
//   DDC-F  When the current generation is null (generation fence disabled),
//          both null and numeric generationId candidates are accepted.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  buildDurableDeliveryCandidate,
  readDurableDeliveryCandidate,
  isSubstantiveDeliveryBody,
} from "../../server/lib/runtime/output/durable-delivery-candidate";

// ── Fixture body ──────────────────────────────────────────────────────────

const BODY = `
## Advisory — Personal Reflection

This is a test advisory body for pre-sharpening DDC recovery. It contains
sufficient substance to pass the isSubstantiveDeliveryBody gate and is long
enough to satisfy any minimum-length threshold imposed by the runtime.

**What I recommend:** Take stock of your situation before acting.

**Why this matters:** Decisions made under pressure often miss key context.

This advice is specific to the scenario you described. Verify assumptions.
`.trim();

// ── DDC-A: generationId set → accepted ────────────────────────────────────

describe("DDC-A — numeric generationId: accepted by reader with matching generation", () => {
  it("readDurableDeliveryCandidate returns non-null for matching generationId", () => {
    const currentGen = 7;
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: currentGen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate(
      { durableDeliveryCandidate: cand },
      currentGen,
    );

    expect(result).not.toBeNull();
    expect(result!.body).toBe(BODY);
  });

  it("recovered candidate has the correct source field", () => {
    const currentGen = 7;
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: currentGen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate(
      { durableDeliveryCandidate: cand },
      currentGen,
    );

    expect(result!.source).toBe("pre_sharpening_fallback");
  });
});

// ── DDC-B: generationId=null → rejected when current generation is set ────

describe("DDC-B — null generationId rejected by reader with current generation (Repair 2 regression)", () => {
  it("readDurableDeliveryCandidate returns null when candidate has generationId=null", () => {
    const currentGen = 3;
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: null,  // Pre-Repair 2 bug: null would be stored here.
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const staleRejectedCalled = { value: false };
    const result = readDurableDeliveryCandidate(
      { durableDeliveryCandidate: cand },
      currentGen,
      (details) => {
        staleRejectedCalled.value = true;
        // Candidate had null generationId; current is 3 → stale rejection.
        expect(details.candidateGenerationId).toBeNull();
        expect(details.currentGenerationId).toBe(currentGen);
      },
    );

    expect(result).toBeNull();
    expect(staleRejectedCalled.value).toBe(true);
  });
});

// ── DDC-C: mismatched generationId → rejected ─────────────────────────────

describe("DDC-C — mismatched generationId: candidate from different generation rejected", () => {
  it("returns null when candidate generationId does not match currentGenerationId", () => {
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: 5,  // Written during generation 5.
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    // Current generation is 6 (session was hard-restarted since the write).
    const result = readDurableDeliveryCandidate(
      { durableDeliveryCandidate: cand },
      6,
    );

    expect(result).toBeNull();
  });
});

// ── DDC-D: source="pre_sharpening_fallback" + correct gen → accepted ──────

describe("DDC-D — pre_sharpening_fallback source accepted when generationId matches", () => {
  it("source field does not block recovery", () => {
    const gen = 2;
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "pre_sharpening_fallback",
      routeFamily: "personal_advisory_reflection",
      generationId: gen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, gen);

    expect(result).not.toBeNull();
    expect(result!.source).toBe("pre_sharpening_fallback");
    expect(isSubstantiveDeliveryBody(result!.body)).toBe(true);
  });
});

// ── DDC-E: source="audit_log_rescue" (sharpened replacement) → accepted ───

describe("DDC-E — audit_log_rescue (sharpened replacement) accepted when generationId matches", () => {
  it("sharpened replacement DDC is recovered correctly", () => {
    const gen = 4;
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "audit_log_rescue",
      routeFamily: "personal_advisory_reflection",
      generationId: gen,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, gen);

    expect(result).not.toBeNull();
    expect(result!.source).toBe("audit_log_rescue");
    expect(result!.body).toBe(BODY);
  });
});

// ── DDC-F: currentGenerationId=null → generation fence disabled ───────────

describe("DDC-F — currentGenerationId=null: generation fence disabled, all candidates accepted", () => {
  it("accepts candidate with numeric generationId when current is null", () => {
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "audit_log_rescue",
      generationId: 9,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, null);

    expect(result).not.toBeNull();
  });

  it("accepts candidate with generationId=null when current is null", () => {
    const cand = buildDurableDeliveryCandidate({
      body: BODY,
      source: "advisory_recovery",
      generationId: null,
      outputIntegrityPassed: true,
      safetyCompatible: true,
      publicationState: "advisory",
    });

    const result = readDurableDeliveryCandidate({ durableDeliveryCandidate: cand }, null);

    expect(result).not.toBeNull();
  });
});
