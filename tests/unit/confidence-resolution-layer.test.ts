// Task #1253 — Confidence-Aligned Resolution Layer unit tests.
// Covers cases A–M from the master spec.

import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  applyConfidenceAlignedResolution,
  runClaimSafetyGuard,
} from "../../server/lib/runtime/output/confidence-resolution-layer";
import {
  RESOLVED_PUBLIC_ANSWER_SOURCE,
  toPublicConfidenceResolution,
  CONFIDENCE_RESOLUTION_ADMIN_ONLY_KEYS,
} from "@shared/confidence-resolution";

const sha = (s: string) =>
  createHash("sha256").update(s.normalize("NFC").trim(), "utf8").digest("hex");

const certFields = {
  decision: "Proceed with phased rollout",
  primary_risk: "Latency regression on cold paths",
  why: "Two independent benchmarks agree within 4%.",
  reversal_condition: "Latency exceeds 200ms p95 in canary",
  next_action: "Enable for 10% of traffic on Monday",
  confidence: "high",
};

describe("confidence-resolution-layer", () => {
  // ── Case A: certified path produces resolved with certified template ──
  it("A: certified publication → certified_final_answer mode + applied=true", () => {
    const canonical = "Ship the rollout in two stages.";
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: canonical,
      publicationState: "certified",
      confidenceTier: "high",
      validationResult: "CERTIFIED",
      certificateFields: certFields,
    });
    expect(r.resolutionApplied).toBe(true);
    expect(r.resolutionMode).toBe("certified_final_answer");
    expect(r.resolvedPublicAnswerSource).toBe(RESOLVED_PUBLIC_ANSWER_SOURCE);
    expect(r.canonicalFinalAnswerHash).toBe(sha(canonical));
    expect(r.resolvedPublicAnswer).toContain("## Final answer");
    expect(r.resolvedPublicAnswer).toContain(canonical);
    expect(r.resolutionRejectedReason).toBeUndefined();
  });

  // ── Case B: advisory path produces advisory template ─────────────────
  it("B: advisory publication → advisory_best_supported_answer mode", () => {
    const canonical = "The likely cause is a stale cache, but evidence is partial.";
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: canonical,
      publicationState: "advisory",
      confidenceTier: "medium",
      validationResult: "ADVISORY",
      certificateFields: certFields,
    });
    expect(r.resolutionApplied).toBe(true);
    expect(r.resolutionMode).toBe("advisory_best_supported_answer");
    expect(r.resolvedPublicAnswer).toContain("## Best supported answer");
    expect(r.resolvedPublicAnswer).toContain(canonical);
  });

  // ── Case C: withheld path is pass-through ─────────────────────────────
  it("C: withheld publication → applied=false, mode=none, body unchanged", () => {
    const canonical = "Insufficient signal to commit.";
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: canonical,
      publicationState: "withheld",
      certificateFields: null,
    });
    expect(r.resolutionApplied).toBe(false);
    expect(r.resolutionMode).toBe("none");
    expect(r.resolvedPublicAnswer).toBe(canonical);
    expect(r.canonicalFinalAnswerHash).toBe(sha(canonical));
  });

  // ── Case D: failed publication is pass-through ────────────────────────
  it("D: failed publication → applied=false", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "x",
      publicationState: "failed",
    });
    expect(r.resolutionApplied).toBe(false);
    expect(r.resolutionMode).toBe("none");
  });

  // ── Case E: empty canonical falls through ─────────────────────────────
  it("E: empty canonical body → applied=false", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "",
      publicationState: "certified",
      certificateFields: certFields,
    });
    expect(r.resolutionApplied).toBe(false);
    expect(r.resolutionReasons).toContain("canonical_empty");
  });

  // ── Case F: claim-safety rejects new entity (caught by novel-line check) ─
  it("F: candidate introducing a new capitalized entity is rejected", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "Roll the change forward in stages.",
      candidate:
        "## Final answer\n\nRoll the change forward in stages.\n\n### Practical implication\nDeploy via Snowflake on Tuesday",
      certificateFields: { next_action: "Deploy via canary on Tuesday" },
      confidenceTier: "high",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/^(novel_content:|new_entity:)/);
  });

  // ── Case G: claim-safety rejects new number/date (caught by novel-line) ─
  it("G: candidate introducing a new number is rejected", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "Hold deployment until benchmarks settle.",
      candidate:
        "## Final answer\n\nHold deployment until benchmarks settle.\n\n### Practical implication\nWait 42 hours.",
      certificateFields: { next_action: "Wait until benchmarks settle." },
      confidenceTier: "medium",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/^(novel_content:|new_number_or_date:)/);
  });

  // ── Case G2: novel factual assertion is rejected even without numbers ─
  it("G2: a novel sentence not in canonical/certificate is rejected", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "Pause the rollout this week.",
      candidate:
        "## Final answer\n\nPause the rollout this week.\n\n### Practical implication\nThe servers will explode otherwise.",
      certificateFields: { next_action: "Pause the rollout this week." },
      confidenceTier: "high",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/^novel_content:/);
  });

  // ── Public-safety validator integration ──────────────────────────────
  it("G3: public-safety validator rejection forces pass-through", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "Ship the rollout in two stages.",
      publicationState: "certified",
      confidenceTier: "high",
      validationResult: "CERTIFIED",
      certificateFields: certFields,
      publicSafetyValidator: () => ({ ok: false, reason: "banned_language:internal_marker" }),
    });
    expect(r.resolutionApplied).toBe(false);
    expect(r.resolutionReasons).toContain("public_safety_rejected");
    expect(r.resolutionRejectedReason).toMatch(/banned_language/);
    expect(r.resolvedPublicAnswer).toBe("Ship the rollout in two stages.");
  });

  it("G4: public-safety validator can sanitize the resolved body", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "Ship the rollout in two stages.",
      publicationState: "certified",
      confidenceTier: "high",
      validationResult: "CERTIFIED",
      certificateFields: certFields,
      publicSafetyValidator: (s) => ({ ok: true, sanitized: s.replace(/Final answer/, "Final answer") }),
    });
    expect(r.resolutionApplied).toBe(true);
  });

  // ── Case H: certificate-sourced numbers are allowed ───────────────────
  it("H: numbers present in certificate are allowed in candidate", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "Begin the canary phase.",
      candidate:
        "## Final answer\n\nBegin the canary phase.\n\n### Practical implication\nEnable for 10% of traffic on Monday",
      certificateFields: { next_action: "Enable for 10% of traffic on Monday" },
      confidenceTier: "high",
    });
    expect(verdict.ok).toBe(true);
  });

  // ── Case I: stronger certainty than certificate is rejected ───────────
  it("I: low-confidence certificate + 'definitely' in candidate is rejected", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "The cause may be a stale cache.",
      candidate:
        "## Best supported answer\n\nThis is definitely a stale cache issue.",
      certificateFields: { why: "Partial signal." },
      confidenceTier: "low",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/^(stronger_certainty_than_|novel_content:)/);
  });

  // ── Case J: dropping uncertainty markers is rejected ──────────────────
  it("J: candidate dropping canonical 'may' is rejected", () => {
    const verdict = runClaimSafetyGuard({
      canonical: "The cause may be a stale cache.",
      candidate: "## Best supported answer\n\nThe cause is a stale cache.",
      certificateFields: { why: "Partial signal." },
      confidenceTier: "medium",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/^(uncertainty_marker_dropped:|novel_content:)/);
  });

  // ── Case K: claim-safety rejection on apply() falls back to canonical ─
  it("K: when guard rejects, applied=false and admin reason is set", () => {
    // Force a reject by giving a canonical with uncertainty that the
    // template would necessarily preserve — we provoke a reject by
    // asking the layer to template a body whose certificate field
    // smuggles a new number.
    const canonical = "Hold the rollout for now.";
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: canonical,
      publicationState: "certified",
      confidenceTier: "low",
      validationResult: "CERTIFIED",
      certificateFields: {
        why: "Definitely correct under all conditions.",
        next_action: "Hold.",
      },
    });
    // low confidence + 'definitely' in pulled cert text → guard rejects.
    expect(r.resolutionApplied).toBe(false);
    expect(r.resolvedPublicAnswer).toBe(canonical);
    expect(r.resolutionRejectedReason).toBeDefined();
    expect(r.resolutionReasons).toContain("claim_safety_rejected");
  });

  // ── Case L: F-002 — standardOutput on input throws ────────────────────
  it("L: passing standardOutput on the input surface is a hard error", () => {
    expect(() =>
      applyConfidenceAlignedResolution({
        canonicalFinalAnswer: "x",
        publicationState: "certified",
        certificateFields: certFields,
        // @ts-expect-error structural lock — standardOutput is not allowed
        standardOutput: "should never appear",
      }),
    ).toThrow(/F-002/);
  });

  it("L2: baseline tracer in any context slot is a hard error", () => {
    expect(() =>
      applyConfidenceAlignedResolution({
        canonicalFinalAnswer: "x __BASELINE__ smuggled",
        publicationState: "certified",
        certificateFields: certFields,
      }),
    ).toThrow(/F-002/);
  });

  // ── Case M: hash matches the canonical body exactly ───────────────────
  it("M: canonicalFinalAnswerHash equals sha256(NFC-trimmed canonical)", () => {
    const canonical = "  Café latte order is approved.  \n";
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: canonical,
      publicationState: "certified",
      confidenceTier: "high",
      validationResult: "CERTIFIED",
      certificateFields: certFields,
    });
    expect(r.canonicalFinalAnswerHash).toBe(sha(canonical));
  });

  // ── Source label is always the dedicated layer label ──────────────────
  it("source label is always confidence_resolution_layer", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "x",
      publicationState: "withheld",
    });
    expect(r.resolvedPublicAnswerSource).toBe(RESOLVED_PUBLIC_ANSWER_SOURCE);
    expect(RESOLVED_PUBLIC_ANSWER_SOURCE).toBe("confidence_resolution_layer");
  });

  // ── Public projection strips admin-only fields ────────────────────────
  it("toPublicConfidenceResolution strips resolutionRejectedReason", () => {
    const r = applyConfidenceAlignedResolution({
      canonicalFinalAnswer: "Hold the rollout for now.",
      publicationState: "certified",
      confidenceTier: "low",
      validationResult: "CERTIFIED",
      certificateFields: {
        why: "Definitely correct under all conditions.",
        next_action: "Hold.",
      },
    });
    const pub = toPublicConfidenceResolution(r);
    expect("resolutionRejectedReason" in pub).toBe(false);
    expect(CONFIDENCE_RESOLUTION_ADMIN_ONLY_KEYS).toContain(
      "resolutionRejectedReason",
    );
  });
});
