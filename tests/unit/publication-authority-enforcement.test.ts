/**
 * Fix 8 — Runtime trace validation: Publication authority enforcement.
 *
 * Tests all invariant enforcement paths added by the 8-fix remediation:
 *   - isCanonicalPublicationStateTuple / assertCanonicalPublicationStateTuple (Fix 2)
 *   - attachConstraintId determinism (Fix 6)
 */
import { describe, it, expect } from "vitest";
import {
  isCanonicalPublicationStateTuple,
  assertCanonicalPublicationStateTuple,
} from "../../shared/session-state-machine";
import { attachConstraintId } from "../../server/lib/runtime/constraint-synthesis-validator";

// ─── Fix 2: isCanonicalPublicationStateTuple ─────────────────────────────

describe("isCanonicalPublicationStateTuple — publication_state canonical invariant", () => {

  // ── NULL / undefined publication_state ───────────────────────────────────
  it("accepts null publicationState (non-terminal rows)", () => {
    expect(isCanonicalPublicationStateTuple({ publicationState: null }).valid).toBe(true);
  });

  it("accepts undefined publicationState", () => {
    expect(isCanonicalPublicationStateTuple({ publicationState: undefined }).valid).toBe(true);
  });

  // ── CERTIFIED — valid combinations ──────────────────────────────────────
  it("accepts certified + completed + certified final/output", () => {
    expect(isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      publicationReasonCode: "CERTIFIED_FULL_PASS",
    }).valid).toBe(true);
  });

  it("accepts certified + completed_with_errors + null finalStatus (partial data)", () => {
    expect(isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "completed_with_errors",
      publicationReasonCode: "CERTIFIED_DEGRADED",
    }).valid).toBe(true);
  });

  // ── CERTIFIED — forbidden combinations (the audit-confirmed defects) ────
  it("rejects certified + status=failed (Fix 4 target defect)", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "failed",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*status.*failed/);
  });

  it("rejects certified + status=running", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "running",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*status.*running/);
  });

  it("rejects certified + status=in_progress", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "in_progress",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*status.*in_progress/);
  });

  it("rejects certified + status=finalizing", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      status: "finalizing",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*status.*finalizing/);
  });

  it("rejects certified + final_status=failed (direct audit defect)", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      finalStatus: "failed",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*final_status.*failed/);
  });

  it("rejects certified + final_status=degraded", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      finalStatus: "degraded",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*final_status.*degraded/);
  });

  it("rejects certified + final_status=in_progress", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      finalStatus: "in_progress",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*final_status.*in_progress/);
  });

  it("rejects certified + final_status=hardlocked", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      finalStatus: "hardlocked",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*final_status.*hardlocked/);
  });

  it("rejects certified + final_status=knowledge_gap", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      finalStatus: "knowledge_gap",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*final_status.*knowledge_gap/);
  });

  it("rejects certified + output_status=failed", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      outputStatus: "failed",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*output_status.*failed/);
  });

  it("rejects certified + output_status=withheld", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      outputStatus: "withheld",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/certified.*output_status.*withheld/);
  });

  it("rejects certified + empty publicationReasonCode", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      publicationReasonCode: "",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/publication_reason_code/);
  });

  it("rejects certified + null publicationReasonCode (when explicitly passed)", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "certified",
      publicationReasonCode: null,
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/publication_reason_code/);
  });

  // ── WITHHELD — invariants ───────────────────────────────────────────────
  it("accepts withheld + final_status=failed (expected combination)", () => {
    expect(isCanonicalPublicationStateTuple({
      publicationState: "withheld",
      finalStatus: "failed",
    }).valid).toBe(true);
  });

  it("rejects withheld + final_status=certified", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "withheld",
      finalStatus: "certified",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/withheld.*final_status.*certified/);
  });

  // ── ADVISORY — invariants ───────────────────────────────────────────────
  it("accepts advisory + final_status=failed (degraded outcome)", () => {
    expect(isCanonicalPublicationStateTuple({
      publicationState: "advisory",
      finalStatus: "failed",
    }).valid).toBe(true);
  });

  it("rejects advisory + final_status=certified", () => {
    const r = isCanonicalPublicationStateTuple({
      publicationState: "advisory",
      finalStatus: "certified",
    });
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/advisory.*final_status.*certified/);
  });

  // ── failed publication_state — permissive ───────────────────────────────
  it("accepts failed + status=failed (normal failure outcome)", () => {
    expect(isCanonicalPublicationStateTuple({
      publicationState: "failed",
      status: "failed",
      finalStatus: "failed",
      outputStatus: "failed",
    }).valid).toBe(true);
  });

});

// ─── assertCanonicalPublicationStateTuple throws correctly ──────────────────

describe("assertCanonicalPublicationStateTuple — throws on violation", () => {
  it("throws for certified+failed with context label", () => {
    expect(() => assertCanonicalPublicationStateTuple(
      "test-writer",
      { publicationState: "certified", status: "failed" },
    )).toThrow(/CANONICAL-PUB-STATE.*test-writer/);
  });

  it("does not throw for valid tuple", () => {
    expect(() => assertCanonicalPublicationStateTuple(
      "test-writer",
      { publicationState: "certified", status: "completed", publicationReasonCode: "CERTIFIED_FULL_PASS" },
    )).not.toThrow();
  });
});

// ─── Fix 6: attachConstraintId — determinism ────────────────────────────────

describe("attachConstraintId — deterministic constraint ID", () => {

  const baseLock = {
    name: "Budget must not exceed $50k",
    source: "extracted" as const,
    failureConsequence: "Exceeding budget leads to project cancellation.",
    category: "financial" as const,
    reversibility: "hard" as const,
    timeSensitivity: "high" as const,
  };

  it("generates a dc_ prefixed ID", () => {
    const result = attachConstraintId(baseLock);
    expect(result.id).toMatch(/^dc_[0-9a-f]{16}$/);
  });

  it("is deterministic: same inputs → same ID", () => {
    const a = attachConstraintId({ ...baseLock });
    const b = attachConstraintId({ ...baseLock });
    expect(a.id).toBe(b.id);
  });

  it("differs for different constraint names", () => {
    const a = attachConstraintId({ ...baseLock, name: "Constraint A" });
    const b = attachConstraintId({ ...baseLock, name: "Constraint B" });
    expect(a.id).not.toBe(b.id);
  });

  it("differs for different sources", () => {
    const a = attachConstraintId({ ...baseLock, source: "extracted" as const });
    const b = attachConstraintId({ ...baseLock, source: "profile" as const });
    expect(a.id).not.toBe(b.id);
  });

  it("differs for different failureConsequence values", () => {
    const a = attachConstraintId({ ...baseLock, failureConsequence: "Consequence A" });
    const b = attachConstraintId({ ...baseLock, failureConsequence: "Consequence B" });
    expect(a.id).not.toBe(b.id);
  });

  it("preserves an already-assigned id (no regeneration)", () => {
    const lock = { ...baseLock, id: "dc_existing_id_123" };
    const result = attachConstraintId(lock);
    expect(result.id).toBe("dc_existing_id_123");
  });

  it("does NOT use Math.random or Date.now (reproducible proof trace)", () => {
    // Run 20 times in fast succession; if non-deterministic, we'd expect
    // variance. With the hash-based implementation all must be identical.
    const ids = Array.from({ length: 20 }, () => attachConstraintId({ ...baseLock }).id);
    const unique = new Set(ids);
    expect(unique.size).toBe(1);
  });

  it("produces an ID of exactly 19 characters (dc_ + 16 hex)", () => {
    const result = attachConstraintId(baseLock);
    expect(result.id.length).toBe(19); // "dc_" (3) + 16 hex chars
  });

});
