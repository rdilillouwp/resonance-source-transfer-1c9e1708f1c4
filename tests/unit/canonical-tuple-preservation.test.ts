/**
 * Task #1018 — unit tests for derivePreservedCanonicalTuple.
 *
 * Pin the rule that protects sessions 10931/10932 from regressing:
 * `atomicFinalizeSession` MUST NOT silently upgrade a (degraded, delivered)
 * advisory row to (certified, delivered) just because the rescue worker
 * re-runs the finalize transition. The helper is the single source of truth
 * for which tuple `atomicFinalizeSession` writes.
 */
import { describe, expect, it } from "vitest";
import { derivePreservedCanonicalTuple } from "../../server/lib/runtime/canonical-tuple-preservation";

describe("Task #1018 — derivePreservedCanonicalTuple", () => {
  it("preserves (completed_with_errors, degraded, delivered) when publication_state=advisory + ADVISORY_TRUST_DEGRADED (the 10931/10932 regression)", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "degraded",
      outputStatus: "delivered",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
    });
    // Critical: status MUST be completed_with_errors so the canonical
    // state-machine matrix accepts (status, finalStatus, outputStatus).
    expect(tuple.status).toBe("completed_with_errors");
    expect(tuple.finalStatus).toBe("degraded");
    expect(tuple.outputStatus).toBe("delivered");
    expect(tuple.source).toBe("publication_state_advisory_trust_degraded");
  });

  it("does NOT upgrade to certified even when prior finalStatus is somehow 'certified' but publication_state demotes to ADVISORY_TRUST_DEGRADED", () => {
    // The publication_state column is canonical. If a stale upstream writer
    // left finalStatus='certified' on the row, the preserved tuple still
    // demotes to (degraded, delivered) — exactly the corruption we are
    // healing.
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
    });
    expect(tuple.status).toBe("completed_with_errors");
    expect(tuple.finalStatus).toBe("degraded");
    expect(tuple.outputStatus).toBe("delivered");
  });

  it("returns (certified, advisory) for advisory + non-trust-degraded reason codes", () => {
    for (const code of [
      "ADVISORY_AMBIGUITY_ROUTED",
      "ADVISORY_R6_FIELD_PROJECTION_GAP",
      "",
    ]) {
      const tuple = derivePreservedCanonicalTuple({
        finalStatus: "certified",
        outputStatus: "advisory",
        publicationState: "advisory",
        publicationReasonCode: code,
      });
      expect(tuple.status).toBe("completed");
      expect(tuple.finalStatus).toBe("certified");
      expect(tuple.outputStatus).toBe("advisory");
      expect(tuple.source).toBe("publication_state_advisory_other");
    }
  });

  it("preserves withheld outputStatus when publication_state=withheld and keeps the existing finalStatus", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
    });
    expect(tuple.status).toBe("knowledge_gap");
    expect(tuple.finalStatus).toBe("knowledge_gap");
    expect(tuple.outputStatus).toBe("withheld");
    expect(tuple.source).toBe("publication_state_withheld");
  });

  it("falls back to (knowledge_gap, knowledge_gap, withheld) when publication_state=withheld but no prior finalStatus is set — must NOT default to certified (would violate matrix)", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: null,
      outputStatus: null,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_INFRASTRUCTURE",
    });
    expect(tuple.status).toBe("knowledge_gap");
    expect(tuple.finalStatus).toBe("knowledge_gap");
    expect(tuple.outputStatus).toBe("withheld");
    expect(tuple.source).toBe("publication_state_withheld");
  });

  it("returns (certified, delivered) when publication_state=certified", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationState: "certified",
      publicationReasonCode: "VALID_DECISION",
    });
    expect(tuple.status).toBe("completed");
    expect(tuple.finalStatus).toBe("certified");
    expect(tuple.outputStatus).toBe("delivered");
    expect(tuple.source).toBe("publication_state_certified");
  });

  it("preserves an existing (finalStatus, outputStatus) when publication_state is null", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "degraded",
      outputStatus: "delivered",
      publicationState: null,
      publicationReasonCode: null,
    });
    expect(tuple.status).toBe("completed_with_errors");
    expect(tuple.finalStatus).toBe("degraded");
    expect(tuple.outputStatus).toBe("delivered");
    expect(tuple.source).toBe("preserved_existing_tuple");
  });

  it("does NOT default to (certified, delivered) when both publication_state and the prior tuple are absent — falls back to the safe failing tuple instead (#2169 invariant, reaffirmed by #2273)", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: null,
      outputStatus: null,
      publicationState: null,
      publicationReasonCode: null,
    });
    // NOTE: statusForFinalStatus() has no dedicated "failed" branch and falls
    // through to "completed_with_errors" — this pins actual current runtime
    // behavior (never certified/delivered), not an endorsement of that status
    // value; the matrix-consistency of this specific combination is out of
    // scope for #2273 (pre-existing #2169 invariant-breach path, untouched
    // here).
    expect(tuple.status).toBe("completed_with_errors");
    expect(tuple.finalStatus).toBe("failed");
    expect(tuple.outputStatus).toBe("withheld");
    expect(tuple.source).toBe("invariant_breach_no_state");
  });

  it("treats empty-string publication_state as absent (does not match the advisory branch)", () => {
    const tuple = derivePreservedCanonicalTuple({
      finalStatus: "degraded",
      outputStatus: "delivered",
      publicationState: "   ",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
    });
    // No publication_state authority → fall back to the existing tuple.
    expect(tuple.finalStatus).toBe("degraded");
    expect(tuple.outputStatus).toBe("delivered");
    expect(tuple.source).toBe("preserved_existing_tuple");
  });
});
