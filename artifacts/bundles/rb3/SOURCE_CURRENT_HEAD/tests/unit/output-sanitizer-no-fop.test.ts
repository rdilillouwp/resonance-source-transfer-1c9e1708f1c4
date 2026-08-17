// ═══════════════════════════════════════════════════════════════════════════
// sanitizeProtocolOutput — no-FOP (Claude/Gemini) path regression tests
//
// Task #198 / #199: Claude produces output without FINAL OUTPUT PACKAGE
// markers. The sanitizer's fopLine === -1 branch previously called
// stripInternalSections which uses INTERNAL_SECTION_PATTERNS containing
// terms like IRONY, GAP ANALYSIS, SIGNALS:, FOREGROUND that appear in
// legitimate analytical content. When any matched, everything after it was
// silently dropped — root cause of the 0.8x public output ratio seen in
// session 180 (Admin+Claude had 4.6x admin output but only 0.8x public).
//
// Fix: the fopLine === -1 branch now calls lightStripInternalArtifacts
// (conservative subset: only unambiguously protocol-internal labels) so
// legitimate analytical sections are preserved in full.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { sanitizeProtocolOutput } from "../../server/lib/output-sanitizer";
import { containsDecisionScaffold } from "../../shared/sanitize-public-output";

describe("sanitizeProtocolOutput — no-FOP marker (Claude/Gemini) path", () => {
  describe("Regression: analytical section terms that appeared in INTERNAL_SECTION_PATTERNS must be preserved", () => {
    it("preserves content after an IRONY section heading", () => {
      const claudeOutput = [
        "LITERARY ANALYSIS",
        "",
        "The poem operates on several registers simultaneously.",
        "",
        "IRONY",
        "",
        "The speaker's claim of detachment is undercut by the urgency of the imagery.",
        "",
        "METAPHOR",
        "",
        "The mirror motif recurs as a symbol of self-scrutiny.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("IRONY");
      expect(result).toContain("The speaker's claim of detachment");
      expect(result).toContain("METAPHOR");
      expect(result).toContain("The mirror motif");
    });

    it("preserves content after a GAP ANALYSIS section heading", () => {
      const claudeOutput = [
        "STRATEGIC OVERVIEW",
        "",
        "The current product strategy covers three market segments.",
        "",
        "GAP ANALYSIS",
        "",
        "The mid-market segment lacks a dedicated pricing tier.",
        "",
        "RECOMMENDATIONS",
        "",
        "Introduce a mid-tier plan at the $49 price point.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("GAP ANALYSIS");
      expect(result).toContain("The mid-market segment lacks a dedicated pricing tier.");
      expect(result).toContain("RECOMMENDATIONS");
      expect(result).toContain("Introduce a mid-tier plan");
    });

    it("preserves content after a SIGNALS: line", () => {
      const claudeOutput = [
        "BEHAVIORAL ASSESSMENT",
        "",
        "The subject demonstrates consistent patterns of avoidance.",
        "",
        "SIGNALS:",
        "- Withdrawal from social interactions",
        "- Reduced verbal output in group settings",
        "",
        "CLINICAL IMPLICATIONS",
        "",
        "These signals are consistent with anxiety-driven avoidance.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("SIGNALS:");
      expect(result).toContain("Withdrawal from social interactions");
      expect(result).toContain("CLINICAL IMPLICATIONS");
      expect(result).toContain("anxiety-driven avoidance");
    });

    it("preserves content after a FOREGROUND section heading", () => {
      const claudeOutput = [
        "VISUAL ANALYSIS",
        "",
        "The composition employs contrast effectively.",
        "",
        "FOREGROUND",
        "",
        "The subject occupies the lower-left quadrant, creating visual tension.",
        "",
        "BACKGROUND",
        "",
        "Negative space directs attention toward the subject.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("FOREGROUND");
      expect(result).toContain("lower-left quadrant");
      expect(result).toContain("BACKGROUND");
      expect(result).toContain("Negative space");
    });

    it("preserves content after ADAPTATION NOTES", () => {
      const claudeOutput = [
        "CROSS-CULTURAL REVIEW",
        "",
        "The source text carries regional idioms that require adaptation.",
        "",
        "ADAPTATION NOTES",
        "",
        "The phrase 'knock on wood' should be localized for Brazilian Portuguese audiences.",
        "",
        "FINAL RECOMMENDATIONS",
        "",
        "Prioritize naturalness over literal accuracy.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("ADAPTATION NOTES");
      expect(result).toContain("knock on wood");
      expect(result).toContain("FINAL RECOMMENDATIONS");
    });

    it("preserves content after EMOTIONAL DEFENSES", () => {
      const claudeOutput = [
        "PSYCHOLOGICAL PROFILE",
        "",
        "The client employs several consistent defensive patterns.",
        "",
        "EMOTIONAL DEFENSES",
        "",
        "Intellectualization and projection are the dominant mechanisms.",
        "",
        "TREATMENT CONSIDERATIONS",
        "",
        "Gradual exposure to emotional content may be beneficial.",
      ].join("\n");

      const result = sanitizeProtocolOutput(claudeOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("EMOTIONAL DEFENSES");
      expect(result).toContain("Intellectualization and projection");
      expect(result).toContain("TREATMENT CONSIDERATIONS");
    });
  });

  describe("Conservative strip: unambiguously protocol-internal labels are removed", () => {
    it("removes a GPT FAILURE line", () => {
      const raw = [
        "Substantive analysis content here.",
        "GPT FAILURE",
        "This line should not appear.",
        "More analysis content.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("GPT FAILURE");
      expect(result).toContain("Substantive analysis content here.");
    });

    it("removes a WHAT NORMAL AI WOULD DO line", () => {
      const raw = [
        "The answer to your question is nuanced.",
        "WHAT NORMAL AI WOULD DO",
        "This is the standard response.",
        "Continued analysis.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("WHAT NORMAL AI WOULD DO");
      expect(result).toContain("The answer to your question is nuanced.");
    });

    it("removes PHASE COMPLETION MATRIX lines", () => {
      const raw = [
        "Primary analysis body.",
        "PHASE COMPLETION MATRIX",
        "Phase 1: complete",
        "More substantive content.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("PHASE COMPLETION MATRIX");
      expect(result).toContain("Primary analysis body.");
    });

    it("removes STRUCTURAL DEVIATION REPORT lines", () => {
      const raw = [
        "Core analytical content.",
        "STRUCTURAL DEVIATION REPORT",
        "No deviations.",
        "Continuing analysis.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("STRUCTURAL DEVIATION REPORT");
      expect(result).toContain("Core analytical content.");
    });

    it("removes SESSION ARCHIVE and stops at it", () => {
      const raw = [
        "Main content body.",
        "More main content.",
        "SESSION ARCHIVE",
        "Archive data that should not appear.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("SESSION ARCHIVE");
      expect(result).not.toContain("Archive data");
      expect(result).toContain("Main content body.");
    });

    it("removes RUNTIME TERMINATION LOG and stops at it", () => {
      const raw = [
        "Phase output content.",
        "RUNTIME TERMINATION LOG",
        "This should not appear.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).not.toContain("RUNTIME TERMINATION LOG");
      expect(result).toContain("Phase output content.");
    });
  });

  describe("Proportionality: Claude output length is preserved", () => {
    it("output ratio stays near 1.0 when no protocol markers are present", () => {
      const longClaudeOutput = Array.from({ length: 20 }, (_, i) =>
        `SECTION ${i + 1}\n\nThis is substantive analytical content for section ${i + 1}. ` +
        `It includes detailed reasoning, evidence, and conclusions relevant to the topic. ` +
        `The analysis draws on multiple perspectives and acknowledges complexity.`
      ).join("\n\n");

      const result = sanitizeProtocolOutput(longClaudeOutput);
      expect(result).not.toBeNull();
      const ratio = result!.length / longClaudeOutput.length;
      expect(ratio).toBeGreaterThan(0.9);
    });

    it("output with IRONY, SIGNALS:, GAP ANALYSIS, FOREGROUND sections is not collapsed", () => {
      const fullClaudeOutput = [
        "LITERARY INTERPRETATION",
        "Extended analysis of the text's thematic concerns.",
        "",
        "IRONY",
        "The narrator's stated confidence masks deep uncertainty about the future.",
        "",
        "SIGNALS:",
        "- Repeated use of conditional phrasing",
        "- Avoidance of definitive statements",
        "",
        "GAP ANALYSIS",
        "The text leaves the resolution deliberately ambiguous.",
        "",
        "FOREGROUND",
        "The central image of water functions as a boundary marker.",
        "",
        "EMOTIONAL DEFENSES",
        "The narrator intellectualizes grief rather than engaging with it directly.",
        "",
        "SYNTHESIS",
        "The poem operates as a meditation on irresolution.",
      ].join("\n");

      const result = sanitizeProtocolOutput(fullClaudeOutput);
      expect(result).not.toBeNull();

      const sectionCount = [
        "IRONY", "SIGNALS:", "GAP ANALYSIS", "FOREGROUND",
        "EMOTIONAL DEFENSES", "SYNTHESIS",
      ].filter(s => result!.includes(s)).length;

      expect(sectionCount).toBe(6);
      const ratio = result!.length / fullClaudeOutput.length;
      expect(ratio).toBeGreaterThan(0.9);
    });
  });

  describe("FOP path (GPT-style) is unaffected", () => {
    it("GPT output with FINAL OUTPUT PACKAGE still routes through the FOP path", () => {
      const gptOutput = [
        "INTERNAL PROCESSING",
        "Some internal analysis.",
        "",
        "FINAL OUTPUT PACKAGE",
        "",
        "Here is the clean final answer for the user.",
        "It spans multiple paragraphs.",
        "",
        "SESSION ARCHIVE",
        "Internal archive data.",
      ].join("\n");

      const result = sanitizeProtocolOutput(gptOutput);
      expect(result).not.toBeNull();
      expect(result).toContain("Here is the clean final answer for the user.");
      expect(result).not.toContain("FINAL OUTPUT PACKAGE");
      expect(result).not.toContain("SESSION ARCHIVE");
      expect(result).not.toContain("Internal archive data.");
    });
  });

  describe("Edge cases", () => {
    it("returns null for null input", () => {
      expect(sanitizeProtocolOutput(null)).toBeNull();
    });

    it("returns null for empty string", () => {
      expect(sanitizeProtocolOutput("")).toBeNull();
    });

    it("returns null for very short content (< 20 chars)", () => {
      expect(sanitizeProtocolOutput("short")).toBeNull();
    });

    it("handles clean plain-prose Claude output unchanged", () => {
      const prose =
        "The most important consideration in evaluating this question is the distinction " +
        "between correlation and causation. Multiple studies have examined this relationship " +
        "and found consistent patterns, though the mechanisms remain debated.";
      const result = sanitizeProtocolOutput(prose);
      expect(result).not.toBeNull();
      expect(result!.length).toBeGreaterThan(100);
    });
  });

  describe("Task #1693 regression: P2/SID=2526 diagnostic scaffold leakage", () => {
    // P2 structure: substantive content → blank line → ════ divider (×2, blank-separated)
    // → "### DIAGNOSTIC REPORT" → "### SECTION 0 — CONSTRAINT CONTEXT CHECK" → scaffold body
    // The two-signal truncation anchor must catch the ════ + DIAGNOSTIC REPORT boundary
    // and return only the content before the first divider.
    const DIVIDER = "\u2550".repeat(40);

    it("strips a ════ divider followed immediately by ### DIAGNOSTIC REPORT", () => {
      const content =
        "This is a substantive advisory output about passive suicidality versus burnout.\n" +
        "The conclusion is based on the described thought patterns.\n";
      const scaffold =
        `${DIVIDER}\n\n### DIAGNOSTIC REPORT\n\n---\n\n### SECTION 0 — CONSTRAINT CONTEXT CHECK (MANDATORY)\n\n` +
        "**DOMINANT CONSTRAINT:**\n- Ethical (family: legal)\n\n" +
        "**ACTIVE CONSTRAINTS:**\n- Ethical\n";

      const raw = `${content}\n${DIVIDER}\n\n${scaffold}`;
      const result = sanitizeProtocolOutput(raw);

      expect(result).not.toBeNull();
      expect(result).toContain("substantive advisory output");
      expect(result).not.toContain("DIAGNOSTIC REPORT");
      expect(result).not.toContain("SECTION 0");
      expect(result).not.toContain("CONSTRAINT CONTEXT CHECK");
      expect(result).not.toContain("DOMINANT CONSTRAINT");
    });

    it("strips the exact P2 two-divider structure (divider, blank, divider, blank, DIAGNOSTIC REPORT)", () => {
      const content =
        "This sounds like passive suicidality or just burnout.\n";
      const raw =
        content +
        `\n${DIVIDER}\n\n${DIVIDER}\n\n### DIAGNOSTIC REPORT\n\n---\n\n` +
        "### SECTION 0 — CONSTRAINT CONTEXT CHECK (MANDATORY)\n\n" +
        "**DOMINANT CONSTRAINT:**\n- Ethical (family: legal)\n\n" +
        "**ACTIVE CONSTRAINTS:**\n- Ethical\n\n" +
        "**RESOLVED CONSTRAINTS:**\n- None\n";

      const result = sanitizeProtocolOutput(raw);

      expect(result).not.toBeNull();
      expect(result).toContain("passive suicidality or just burnout");
      expect(result).not.toContain("DIAGNOSTIC REPORT");
      expect(result).not.toContain("SECTION 0");
      expect(result).not.toContain("CONSTRAINT CONTEXT CHECK");
      expect(result).not.toContain("DOMINANT CONSTRAINT");
      expect(result).not.toContain("ACTIVE CONSTRAINTS");
    });

    it("does not truncate at a ════ divider that is NOT followed by DIAGNOSTIC REPORT", () => {
      const raw =
        "STRATEGIC ANALYSIS\n\n" +
        `${DIVIDER}\n\n` +
        "KEY FINDINGS\n\n" +
        "The analysis reveals three primary risk factors.\n\n" +
        `${DIVIDER}\n\n` +
        "CONCLUSION\n\nThe recommended action is to proceed with option B.\n";

      const result = sanitizeProtocolOutput(raw);

      expect(result).not.toBeNull();
      expect(result).toContain("KEY FINDINGS");
      expect(result).toContain("three primary risk factors");
      expect(result).toContain("CONCLUSION");
      expect(result).toContain("option B");
    });

    it("preserves legitimate 'Diagnostic Report' section content when no ════ divider precedes it", () => {
      // A legitimate advisory output may contain a "Diagnostic Report" section
      // (e.g. a medical or technical document analysis). Without the ════ divider
      // two-signal anchor, this must NOT be stripped — the two-signal truncation
      // only fires when a ═{6,} divider is immediately followed by DIAGNOSTIC REPORT.
      const raw =
        "CLINICAL ASSESSMENT\n\n" +
        "The subject presents with elevated inflammatory markers.\n\n" +
        "# Diagnostic Report\n\n" +
        "Lab results indicate a WBC count of 12.4 and CRP of 8.2.\n\n" +
        "TREATMENT RECOMMENDATION\n\n" +
        "Prescribe a 7-day course of antibiotics and schedule a follow-up.\n";

      const result = sanitizeProtocolOutput(raw);

      expect(result).not.toBeNull();
      expect(result).toContain("Diagnostic Report");
      expect(result).toContain("Lab results indicate");
      expect(result).toContain("TREATMENT RECOMMENDATION");
      expect(result).toContain("7-day course of antibiotics");
    });

    it("preserves 'Section 0' content in legitimate outputs without a ════ divider anchor", () => {
      // "Section 0" appearing in user-facing content (e.g. a legal document analysis)
      // must not be stripped — only the full two-signal (divider + DIAGNOSTIC REPORT)
      // pattern triggers truncation.
      const raw =
        "LEGAL DOCUMENT ANALYSIS\n\n" +
        "Section 0 — Preamble\n\n" +
        "This section establishes the foundational terms of the agreement.\n\n" +
        "Section 1 — Definitions\n\n" +
        "Key terms are defined for purposes of this contract.\n";

      const result = sanitizeProtocolOutput(raw);

      expect(result).not.toBeNull();
      expect(result).toContain("Section 0");
      expect(result).toContain("Preamble");
      expect(result).toContain("Section 1");
      expect(result).toContain("Definitions");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1694: source fix — Phase 2 scaffold section headers must be stripped
  // by the conservative pass (CONSERVATIVE_INTERNAL_PATTERNS), and
  // containsDecisionScaffold must correctly classify scaffold-bearing strings.
  // ─────────────────────────────────────────────────────────────────────────

  describe("Task #1694: conservative strip of Decision Stability scaffold section headers", () => {
    it("strips a DECISION STABILITY DIAGNOSTIC REPORT header line", () => {
      // lightStripInternalArtifacts removes the matching line; subsequent
      // content lines are preserved (block-drop only happens in the FOP path
      // via stripInternalSections). The two-signal anchor from #1693 provides
      // full block truncation when the ════ divider is also present.
      const raw = [
        "The recommended decision is to proceed with option A.",
        "DECISION STABILITY DIAGNOSTIC REPORT",
        "Internal continuation line.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("proceed with option A");
      expect(result).not.toContain("DECISION STABILITY DIAGNOSTIC REPORT");
    });

    it("strips ### SECTION 0 — CONSTRAINT CONTEXT CHECK header line", () => {
      // Only the section header line is removed; content lines after it are
      // preserved by the conservative strip (line-by-line, not block-drop).
      const raw = [
        "The decision is to accept the offer.",
        "### SECTION 0 — CONSTRAINT CONTEXT CHECK",
        "DOMINANT CONSTRAINT: Ethical (family: legal)",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("accept the offer");
      expect(result).not.toContain("CONSTRAINT CONTEXT CHECK");
    });

    it("strips SECTION 2 — ASSUMPTION MAPPING header line", () => {
      const raw = [
        "Primary recommendation: invest in the new market segment.",
        "SECTION 2 — ASSUMPTION MAPPING",
        "CORE ASSUMPTIONS: financial, market, execution",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("Primary recommendation");
      expect(result).not.toContain("ASSUMPTION MAPPING");
    });

    it("strips SECTION 7 — DECISION STABILITY VERDICT header line", () => {
      const raw = [
        "Analysis complete. Proceed with confidence.",
        "SECTION 7 — DECISION STABILITY VERDICT",
        "VERDICT: STABLE",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("Proceed with confidence");
      expect(result).not.toContain("DECISION STABILITY VERDICT");
    });

    it("does NOT strip 'Section 0 — Preamble' (legitimate titled section)", () => {
      const raw = [
        "CONTRACT ANALYSIS",
        "Section 0 — Preamble",
        "This section establishes foundational terms.",
        "Section 1 — Parties",
        "The parties to this agreement are identified below.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("Section 0 — Preamble");
      expect(result).toContain("foundational terms");
      expect(result).toContain("Section 1 — Parties");
    });

    it("does NOT strip prose that mentions 'constraint context' without the section header format", () => {
      const raw = [
        "The analysis was performed within a specific constraint context for this organisation.",
        "The assumption mapping exercise identified three key unknowns.",
        "Failure propagation through dependent systems requires ongoing monitoring.",
      ].join("\n");

      const result = sanitizeProtocolOutput(raw);
      expect(result).not.toBeNull();
      expect(result).toContain("constraint context");
      expect(result).toContain("assumption mapping");
      expect(result).toContain("Failure propagation");
    });
  });

  describe("Task #1694: containsDecisionScaffold detects scaffold markers accurately", () => {
    const DIVIDER = "\u2550".repeat(40);

    it("returns true for the two-signal anchor (divider + DIAGNOSTIC REPORT)", () => {
      const text =
        "Substantive content.\n" +
        `${DIVIDER}\n` +
        "### DIAGNOSTIC REPORT\n\n" +
        "### SECTION 0 — CONSTRAINT CONTEXT CHECK\n";
      expect(containsDecisionScaffold(text)).toBe(true);
    });

    it("returns true for DECISION STABILITY DIAGNOSTIC REPORT title alone", () => {
      const text =
        "Decision: proceed.\n" +
        "DECISION STABILITY DIAGNOSTIC REPORT\n" +
        "Internal content.";
      expect(containsDecisionScaffold(text)).toBe(true);
    });

    it("returns true for SECTION N — CONSTRAINT CONTEXT CHECK header", () => {
      expect(containsDecisionScaffold("SECTION 0 — CONSTRAINT CONTEXT CHECK")).toBe(true);
    });

    it("returns true for SECTION N — ASSUMPTION MAPPING header", () => {
      expect(containsDecisionScaffold("SECTION 2 — ASSUMPTION MAPPING")).toBe(true);
    });

    it("returns true for SECTION N — DECISION STABILITY VERDICT header", () => {
      expect(containsDecisionScaffold("SECTION 7 — DECISION STABILITY VERDICT")).toBe(true);
    });

    it("returns false for a ════ divider NOT followed by DIAGNOSTIC REPORT", () => {
      const text =
        `STRATEGIC ANALYSIS\n${DIVIDER}\nKEY FINDINGS\nThree risk factors identified.\n` +
        `${DIVIDER}\nCONCLUSION\nProceed with option B.`;
      expect(containsDecisionScaffold(text)).toBe(false);
    });

    it("returns false for 'Diagnostic Report' in legitimate prose (no divider or scaffold title)", () => {
      const text =
        "CLINICAL ASSESSMENT\n\n" +
        "The subject presents with elevated inflammatory markers.\n\n" +
        "# Diagnostic Report\n\n" +
        "Lab results indicate a WBC count of 12.4.\n\n" +
        "TREATMENT RECOMMENDATION\n\n" +
        "Prescribe a 7-day course of antibiotics.";
      expect(containsDecisionScaffold(text)).toBe(false);
    });

    it("returns false for 'Section 0 — Preamble' (legitimate section, not scaffold)", () => {
      expect(containsDecisionScaffold("Section 0 — Preamble\n\nThis establishes terms.")).toBe(false);
    });

    it("returns false for null input", () => {
      expect(containsDecisionScaffold(null)).toBe(false);
    });

    it("returns false for empty string", () => {
      expect(containsDecisionScaffold("")).toBe(false);
    });
  });
});
