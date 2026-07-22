/**
 * Task #2439 — Phase D: Scaffold source containment tests.
 *
 * Covers:
 *   - applyScaffoldContainment: clean text passes through unchanged
 *   - applyScaffoldContainment: scaffold header triggers stripping
 *   - applyScaffoldContainment: content after FINAL OUTPUT PACKAGE is preserved
 *   - applyScaffoldContainment: SESSION ARCHIVE marker strips trailing content
 *   - applyScaffoldContainment: transformationApplied is false for clean text
 *   - applyScaffoldContainment: rejectionCode "scaffold_only" when text is fully consumed
 *   - applyScaffoldContainment: rawHash/safeHash are sha256 of their respective texts
 *   - applyScaffoldContainment: detectedMarkerClasses is sorted and deduplicated
 *   - applyScaffoldContainment: rawText preserved regardless of transformation
 *   - Phase-controller FIX-002: containment result shape
 */

import { describe, it, expect } from "vitest";
import { applyScaffoldContainment } from "../../server/lib/output-sanitizer";
import { createHash } from "crypto";

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

// ─── applyScaffoldContainment ─────────────────────────────────────────────────

describe("applyScaffoldContainment", () => {
  it("returns clean text unchanged when no scaffold markers are present", () => {
    const clean = "This is a perfectly normal analysis with no internal markers.";
    const result = applyScaffoldContainment(clean);
    expect(result.transformationApplied).toBe(false);
    expect(result.safeText).toBe(clean);
    expect(result.detectedMarkerClasses).toHaveLength(0);
    expect(result.rejectionCode).toBeUndefined();
  });

  it("strips content starting at a GPT FAILURE scaffold header", () => {
    const text = [
      "## Analysis",
      "Here is the relevant analysis for the user.",
      "GPT FAILURE",
      "Error: model failed to comply.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.transformationApplied).toBe(true);
    expect(result.safeText).toContain("Here is the relevant analysis");
    expect(result.safeText).not.toContain("GPT FAILURE");
    expect(result.safeText).not.toContain("Error: model failed to comply");
    expect(result.detectedMarkerClasses.length).toBeGreaterThan(0);
  });

  it("strips PHASE COMPLETION MATRIX section and everything after it", () => {
    const text = [
      "### The Answer",
      "The primary recommendation is to proceed carefully.",
      "PHASE COMPLETION MATRIX",
      "Phase 1: complete",
      "Phase 2: complete",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.transformationApplied).toBe(true);
    expect(result.safeText).toContain("The primary recommendation");
    expect(result.safeText).not.toContain("PHASE COMPLETION MATRIX");
    expect(result.safeText).not.toContain("Phase 1: complete");
  });

  it("preserves content after FINAL OUTPUT PACKAGE marker", () => {
    const text = [
      "PHASE COMPLETION MATRIX",
      "Phase 1: complete",
      "FINAL OUTPUT PACKAGE",
      "This is the clean final output for the user.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.safeText).toContain("This is the clean final output");
    expect(result.safeText).not.toContain("FINAL OUTPUT PACKAGE");
    expect(result.safeText).not.toContain("PHASE COMPLETION MATRIX");
  });

  it("strips everything after SESSION ARCHIVE marker", () => {
    const text = [
      "Here is a valid analysis section.",
      "SESSION ARCHIVE",
      "Session data...",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.transformationApplied).toBe(true);
    expect(result.safeText).toContain("valid analysis section");
    expect(result.safeText).not.toContain("SESSION ARCHIVE");
    expect(result.safeText).not.toContain("Session data");
  });

  it("sets rejectionCode to scaffold_only when entire text is scaffold content", () => {
    const text = [
      "GPT FAILURE",
      "Error: internal failure",
      "WHAT NORMAL AI WOULD DO",
      "Normal AI would ignore this.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.rejectionCode).toBe("scaffold_only");
    expect(result.safeText).toBe("");
    expect(result.safeHash).toBeNull();
  });

  it("rawText is always preserved as-is", () => {
    const original = "GPT FAILURE\nError: bad\n";
    const result = applyScaffoldContainment(original);
    expect(result.rawText).toBe(original);
  });

  it("rawHash is sha256 of rawText", () => {
    const text = "Some phase output text";
    const result = applyScaffoldContainment(text);
    expect(result.rawHash).toBe(sha256Hex(text));
  });

  it("safeHash is sha256 of safeText when safeText is non-empty", () => {
    const text = "Valid content.\nGPT FAILURE\nInternal note.";
    const result = applyScaffoldContainment(text);
    if (result.safeText.length > 0) {
      expect(result.safeHash).toBe(sha256Hex(result.safeText));
    }
  });

  it("rawHash is null for empty rawText", () => {
    const result = applyScaffoldContainment("");
    expect(result.rawHash).toBeNull();
    expect(result.transformationApplied).toBe(false);
  });

  it("detectedMarkerClasses is sorted", () => {
    const text = [
      "SUPPRESSION RISK SCORE",
      "some content",
      "GPT FAILURE",
      "more internal content",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    const sorted = [...result.detectedMarkerClasses].sort();
    expect(result.detectedMarkerClasses).toEqual(sorted);
  });

  it("RUNTIME TERMINATION LOG strips trailing content", () => {
    const text = [
      "The main analysis text.",
      "RUNTIME TERMINATION LOG",
      "Internal log content.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.safeText).toContain("main analysis text");
    expect(result.safeText).not.toContain("RUNTIME TERMINATION LOG");
    expect(result.safeText).not.toContain("Internal log content");
  });

  it("text with no scaffold does not have rejectionCode", () => {
    const result = applyScaffoldContainment("Clean analysis output.");
    expect(result.rejectionCode).toBeUndefined();
    expect(result.transformationApplied).toBe(false);
  });

  it("STRUCTURAL DEVIATION REPORT is stripped", () => {
    const text = [
      "Here is the advice.",
      "STRUCTURAL DEVIATION REPORT",
      "Deviation noted.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.safeText).toContain("Here is the advice");
    expect(result.safeText).not.toContain("STRUCTURAL DEVIATION REPORT");
  });

  it("CORRECTION LOG is stripped", () => {
    const text = [
      "Valid content here.",
      "CORRECTION LOG",
      "Correction details.",
    ].join("\n");
    const result = applyScaffoldContainment(text);
    expect(result.safeText).not.toContain("CORRECTION LOG");
  });
});

// ─── ScaffoldContainmentResult shape ──────────────────────────────────────────

describe("ScaffoldContainmentResult shape", () => {
  it("has all required fields", () => {
    const result = applyScaffoldContainment("Some text");
    expect(typeof result.rawText).toBe("string");
    expect(typeof result.safeText).toBe("string");
    expect(Array.isArray(result.detectedMarkerClasses)).toBe(true);
    expect(typeof result.transformationApplied).toBe("boolean");
    // rawHash and safeHash are string or null
    if (result.rawText.length > 0) {
      expect(typeof result.rawHash).toBe("string");
    }
    if (result.safeText.length > 0) {
      expect(typeof result.safeHash).toBe("string");
    }
  });
});
