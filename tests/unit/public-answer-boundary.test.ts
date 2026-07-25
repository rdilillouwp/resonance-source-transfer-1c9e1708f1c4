// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC ANSWER BOUNDARY — Task #2442 + Task #2455 regression tests
//
// Covers finalizePublicAnswerCandidate() across three marker categories,
// the sanitizeRecoveryFragment() helper, and the Task #2455
// stripPublicBodyScaffold() rescue-body scaffold stripper.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  finalizePublicAnswerCandidate,
  sanitizeRecoveryFragment,
} from "../../server/lib/output-sanitizer";
import { stripPublicBodyScaffold } from "../../server/lib/runtime/output-sanitizer";

// ── Helpers ──────────────────────────────────────────────────────────────────

const CLEAN_BODY =
  "The evidence supports leaving now. The risk of staying outweighs the cost of transition. " +
  "Start by lining up three warm contacts before giving notice.";

const LONG_CLEAN_BODY =
  "Based on the information provided, the most defensible path is to proceed with the offer " +
  "as structured. The compensation delta (≈12%) clears the 10% threshold that typically " +
  "justifies the switching cost. Two risk factors remain: the equity vesting cliff and the " +
  "counter-offer probability from your current employer. Both are manageable with explicit " +
  "contingency planning before you accept.";

// ── Category A: HTML block comment wrappers ──────────────────────────────────

describe("finalizePublicAnswerCandidate — Category A: HTML block comment wrappers", () => {
  it("returns status=clean for text with no markers", () => {
    const result = finalizePublicAnswerCandidate(LONG_CLEAN_BODY);
    expect(result.status).toBe("clean");
    expect(result.publicText).toBe(LONG_CLEAN_BODY);
    expect(result.detectedMarkerClasses).toHaveLength(0);
    expect(result.transformations).toHaveLength(0);
    expect(result.rejectionReason).toBeNull();
  });

  it("strips <!-- BLOCK_EXECUTIVE_BRIEF --> wrapper tags, preserves inner content", () => {
    const inner = LONG_CLEAN_BODY;
    const raw = `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${inner}\n<!-- /BLOCK_EXECUTIVE_BRIEF -->`;
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).toContain(inner);
    expect(result.publicText).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(result.publicText).not.toContain("<!--");
    expect(result.detectedMarkerClasses).toContain("html_block_comment_wrapper");
  });

  it("strips multiple BLOCK_* wrapper pairs, preserves all inner content", () => {
    const raw = [
      "<!-- BLOCK_EXECUTIVE_BRIEF -->",
      "Section one content with enough characters to pass the minimum floor requirement.",
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
      "<!-- BLOCK_CORE_READ -->",
      "Section two content providing additional detail for the decision-maker reading this.",
      "<!-- /BLOCK_CORE_READ -->",
    ].join("\n");
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).toContain("Section one content");
    expect(result.publicText).toContain("Section two content");
    expect(result.publicText).not.toContain("BLOCK_");
    expect(result.publicText).not.toContain("<!--");
  });

  it("strips BLOCK_* wrappers from an advisory recovery body", () => {
    const advisoryBody =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      "Leave the role. The compensation offer is 14% above market and the vesting schedule is " +
      "front-loaded. Staying past Q3 for the counter-offer is unlikely to close the gap.\n" +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
      "<!-- BLOCK_CORE_READ -->\n" +
      "The decision frame here is financial + career velocity, not values alignment. " +
      "With that frame, the math is clear.\n" +
      "<!-- /BLOCK_CORE_READ -->";
    const result = finalizePublicAnswerCandidate(advisoryBody);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).not.toContain("<!--");
    expect(result.publicText).toContain("Leave the role.");
    expect(result.publicText).toContain("The decision frame here");
  });

  it("rawHash differs from publicHash when markers are stripped", () => {
    const raw = `<!-- BLOCK_FULL_ANALYSIS -->\n${LONG_CLEAN_BODY}\n<!-- /BLOCK_FULL_ANALYSIS -->`;
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.rawHash).not.toBeNull();
    expect(result.publicHash).not.toBeNull();
    expect(result.rawHash).not.toBe(result.publicHash);
  });

  it("rawHash equals publicHash when no transformation applied", () => {
    const result = finalizePublicAnswerCandidate(LONG_CLEAN_BODY);
    expect(result.rawHash).toBe(result.publicHash);
  });
});

// ── Category B: Internal scaffold section headers ────────────────────────────

describe("finalizePublicAnswerCandidate — Category B: internal scaffold sections", () => {
  it("removes WHAT NORMAL AI WOULD DO section and everything after it", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\n## WHAT NORMAL AI WOULD DO\n\nA generic AI would hedge and defer to a financial advisor.\n";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).not.toContain("WHAT NORMAL AI WOULD DO");
    expect(result.publicText).not.toContain("A generic AI would hedge");
    expect(result.publicText).toContain("Based on the information provided");
    expect(result.detectedMarkerClasses).toContain("internal_scaffold_section");
  });

  it("removes WHAT THIS SYSTEM DID DIFFERENTLY section (new marker)", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\n## WHAT THIS SYSTEM DID DIFFERENTLY\n\nThe system applied a multi-phase verification pass.\n";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).not.toContain("WHAT THIS SYSTEM DID DIFFERENTLY");
    expect(result.publicText).not.toContain("multi-phase verification pass");
    expect(result.publicText).toContain("Based on the information provided");
    expect(result.detectedMarkerClasses).toContain("internal_scaffold_section");
  });

  it("returns status=clean for body with no scaffold section headers", () => {
    const raw = LONG_CLEAN_BODY;
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("clean");
    expect(result.publicText).toBe(raw);
  });
});

// ── Category C: Terminal section break markers ───────────────────────────────

describe("finalizePublicAnswerCandidate — Category C: terminal section break markers", () => {
  it("truncates at SESSION ARCHIVE marker", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\n════════════════════════════════════════════════════════\n" +
      "SESSION ARCHIVE\n" +
      "session_id: 12345\npublication_state: advisory\n";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).not.toContain("SESSION ARCHIVE");
    expect(result.publicText).not.toContain("session_id: 12345");
    expect(result.publicText).toContain("Based on the information provided");
    expect(result.detectedMarkerClasses).toContain("terminal_section_break");
  });

  it("truncates at RUNTIME TERMINATION LOG marker", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\nRUNTIME TERMINATION LOG\nsession closed at phase 24\n";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("cleaned");
    expect(result.publicText).not.toContain("RUNTIME TERMINATION LOG");
    expect(result.publicText).not.toContain("session closed at phase");
    expect(result.publicText).toContain("Based on the information provided");
  });
});

// ── Rejection cases ──────────────────────────────────────────────────────────

describe("finalizePublicAnswerCandidate — rejection cases", () => {
  it("rejects empty string input", () => {
    const result = finalizePublicAnswerCandidate("");
    expect(result.status).toBe("rejected");
    expect(result.publicText).toBe("");
    expect(result.rejectionReason).not.toBeNull();
  });

  it("rejects string that is ONLY block comment wrappers (no inner content)", () => {
    const raw =
      "<!-- BLOCK_EXECUTIVE_BRIEF --><!-- /BLOCK_EXECUTIVE_BRIEF -->" +
      "<!-- BLOCK_CORE_READ --><!-- /BLOCK_CORE_READ -->";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("rejected");
    expect(result.publicText).toBe("");
  });

  it("rejects scaffold-only body (only internal section headers, no user text)", () => {
    const raw =
      "## WHAT NORMAL AI WOULD DO\n\nThis is purely internal content.\n\n" +
      "## WHAT THIS SYSTEM DID DIFFERENTLY\n\nThis is also purely internal content.";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.status).toBe("rejected");
  });

  it("rawHash is null when input is empty", () => {
    const result = finalizePublicAnswerCandidate("");
    expect(result.rawHash).toBeNull();
    expect(result.publicHash).toBeNull();
  });
});

// ── User quotation protection ─────────────────────────────────────────────────

describe("finalizePublicAnswerCandidate — user quotation protection", () => {
  it("does not strip lowercase HTML comments (not internal markers)", () => {
    const raw =
      LONG_CLEAN_BODY + "\n\n<!-- this is a user-inserted comment -->more text here.";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.publicText).toContain("user-inserted comment");
  });

  it("preserves standard markdown code blocks", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\n```\nconst x = 1;\n```\n\nThe above snippet illustrates the pattern.";
    const result = finalizePublicAnswerCandidate(raw);
    expect(result.publicText).toContain("const x = 1;");
    expect(result.publicText).toContain("The above snippet illustrates");
  });

  it("preserves bullet-point lists in public text", () => {
    const withList =
      "Three key considerations:\n\n" +
      "- The compensation offer clears the 10% threshold.\n" +
      "- Vesting is front-loaded; the cliff is in month 12.\n" +
      "- Counter-offer probability is low given the tenure.\n\n" +
      "Proceed with the offer as structured.";
    const result = finalizePublicAnswerCandidate(withList);
    expect(result.status).toBe("clean");
    expect(result.publicText).toBe(withList);
  });
});

// ── Idempotency ──────────────────────────────────────────────────────────────

describe("finalizePublicAnswerCandidate — idempotency", () => {
  it("applying the function twice produces the same publicText", () => {
    const raw =
      `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${LONG_CLEAN_BODY}\n<!-- /BLOCK_EXECUTIVE_BRIEF -->`;
    const once = finalizePublicAnswerCandidate(raw);
    const twice = finalizePublicAnswerCandidate(once.publicText);
    expect(twice.publicText).toBe(once.publicText);
  });

  it("clean input is unchanged by a second pass", () => {
    const result1 = finalizePublicAnswerCandidate(LONG_CLEAN_BODY);
    const result2 = finalizePublicAnswerCandidate(result1.publicText);
    expect(result2.publicText).toBe(LONG_CLEAN_BODY);
    expect(result2.status).toBe("clean");
  });
});

// ── sanitizeRecoveryFragment ──────────────────────────────────────────────────

describe("sanitizeRecoveryFragment", () => {
  it("strips internal section markers before truncating", () => {
    const input =
      "WHAT NORMAL AI WOULD DO hedge and defer. The real answer is: leave now.";
    const result = sanitizeRecoveryFragment(input);
    expect(result).not.toContain("WHAT NORMAL AI WOULD DO");
  });

  it("truncates to maxLength characters after cleaning", () => {
    const input = "A".repeat(500);
    const result = sanitizeRecoveryFragment(input, 100);
    expect(result.length).toBeLessThanOrEqual(100);
  });

  it("uses default maxLength of 240 when not specified", () => {
    const input = "B".repeat(500);
    const result = sanitizeRecoveryFragment(input);
    expect(result.length).toBeLessThanOrEqual(240);
  });

  it("normalizes whitespace before truncation", () => {
    const input = "word1   word2\t\tword3\n\nword4";
    const result = sanitizeRecoveryFragment(input);
    expect(result).not.toContain("   ");
    expect(result).not.toContain("\t\t");
  });

  it("returns empty string for empty input", () => {
    expect(sanitizeRecoveryFragment("")).toBe("");
  });

  it("truncates AFTER cleaning so scaffold marker at start does not eat content", () => {
    const marker = "WHAT NORMAL AI WOULD DO produce a generic response. ";
    const userContent =
      "The substantive answer is to proceed with the offer. The 14% uplift clears threshold.";
    const input = marker + userContent;
    const result = sanitizeRecoveryFragment(input, 240);
    expect(result).toContain("substantive answer");
    expect(result).not.toContain("WHAT NORMAL AI WOULD DO");
  });
});

// ── stripPublicBodyScaffold ───────────────────────────────────────────────────
// Task #2455: rescue-body scaffold stripper used at the failed→advisory
// promotion gate in finalization-gate.ts.

describe("stripPublicBodyScaffold — rescue body floor (default minLength=200)", () => {
  const LONG_CLEAN_BODY =
    "Based on the information provided, the compensation offer represents a meaningful uplift " +
    "relative to your current baseline. The 14% delta clears the threshold you identified as " +
    "material. Given the vesting structure and the counter-offer probability on the table, " +
    "proceeding with the offer as structured is the defensible path.";

  it("returns cleaned text when input is clean and meets 200-char floor", () => {
    const result = stripPublicBodyScaffold(LONG_CLEAN_BODY);
    expect(result).not.toBeNull();
    expect(result).toBe(LONG_CLEAN_BODY);
    expect(result!.length).toBeGreaterThanOrEqual(200);
  });

  it("returns null when clean body is under 200 chars", () => {
    const shortBody = "The offer is reasonable. Accept it.";
    const result = stripPublicBodyScaffold(shortBody);
    expect(result).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(stripPublicBodyScaffold("")).toBeNull();
  });

  it("strips BLOCK_EXECUTIVE_BRIEF wrappers and returns interior text when ≥200 chars", () => {
    const raw = `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${LONG_CLEAN_BODY}\n<!-- /BLOCK_EXECUTIVE_BRIEF -->`;
    const result = stripPublicBodyScaffold(raw);
    expect(result).not.toBeNull();
    expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(result).toContain("compensation offer represents");
  });

  it("returns null when BLOCK wrapper strips away all content (empty interior)", () => {
    const raw =
      "<!-- BLOCK_EXECUTIVE_BRIEF --><!-- /BLOCK_EXECUTIVE_BRIEF -->" +
      "<!-- BLOCK_CORE_READ --><!-- /BLOCK_CORE_READ -->";
    const result = stripPublicBodyScaffold(raw);
    expect(result).toBeNull();
  });

  it("strips WHAT NORMAL AI WOULD DO section from body; returns null when result is scaffold-only", () => {
    const scaffoldOnly =
      "## WHAT NORMAL AI WOULD DO\n\nA generic AI would hedge and defer to a financial advisor.\n\n" +
      "## WHAT THIS SYSTEM DID DIFFERENTLY\n\nThe system applied a multi-phase verification pass.";
    const result = stripPublicBodyScaffold(scaffoldOnly);
    expect(result).toBeNull();
  });

  it("strips WHAT NORMAL AI WOULD DO section from body; preserves preceding clean content if ≥200 chars", () => {
    const raw =
      LONG_CLEAN_BODY +
      "\n\n## WHAT NORMAL AI WOULD DO\n\nA generic AI would hedge and defer to a financial advisor.\n";
    const result = stripPublicBodyScaffold(raw);
    expect(result).not.toBeNull();
    expect(result).not.toContain("WHAT NORMAL AI WOULD DO");
    expect(result).toContain("compensation offer represents");
  });

  it("returns null when SESSION ARCHIVE terminal section strips body below 200 chars", () => {
    const raw =
      "Short clean text.\n\n" +
      "════════════════════════════════════════════════════════\n" +
      "SESSION ARCHIVE\nsession_id: 12345\n";
    const result = stripPublicBodyScaffold(raw);
    expect(result).toBeNull();
  });

  it("truncates at RUNTIME TERMINATION LOG and returns null when remaining content is under 200 chars", () => {
    const raw = "Brief answer.\n\nRUNTIME TERMINATION LOG\nsession closed at phase 24\n";
    const result = stripPublicBodyScaffold(raw);
    expect(result).toBeNull();
  });
});

describe("stripPublicBodyScaffold — short fragment mode (minLength=0)", () => {
  it("returns cleaned text even when under 200 chars when minLength=0", () => {
    const shortClean = "Proceed with the offer. The 14% uplift clears threshold.";
    const result = stripPublicBodyScaffold(shortClean, 0);
    expect(result).not.toBeNull();
    expect(result).toBe(shortClean);
  });

  it("strips scaffold markers from short fragment and returns remaining text when minLength=0", () => {
    const raw =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\nProceed with the compensation offer now. The numbers support it.\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(result).toContain("Proceed with the compensation offer");
  });

  it("returns null for scaffold-only input even when minLength=0", () => {
    const scaffoldOnly =
      "## WHAT NORMAL AI WOULD DO\n\nThis is purely internal content.\n\n" +
      "## WHAT THIS SYSTEM DID DIFFERENTLY\n\nAlso purely internal.";
    const result = stripPublicBodyScaffold(scaffoldOnly, 0);
    expect(result).toBeNull();
  });

  it("returns null for empty string even when minLength=0", () => {
    expect(stripPublicBodyScaffold("", 0)).toBeNull();
  });
});

// ── Additional marker classes: Phase headings, evaluator instructions, plain BLOCK_* ──

describe("stripPublicBodyScaffold — Phase heading rejection", () => {
  it("returns null when body is only a **Phase N** heading (scaffold-only)", () => {
    const raw = "**Phase 3**";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("returns null when body is only a **Phase N: Title** heading (scaffold-only)", () => {
    const raw = "**Phase 7: Synthesis and Delivery**";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("strips **Phase N** heading from body; returns clean remainder (minLength=0)", () => {
    const clean = "Proceed with the offer. The numbers support it clearly.";
    const raw = `**Phase 3**\n\n${clean}`;
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toMatch(/\*\*Phase\s+\d+/);
    expect(result).toContain("Proceed with the offer");
  });

  it("strips **Phase N: Title** heading from body; returns clean remainder (minLength=0)", () => {
    const clean = "The evidence supports leaving now. Begin with warm contacts.";
    const raw = `**Phase 5: Final Synthesis**\n\n${clean}`;
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toMatch(/\*\*Phase\s+\d+/);
    expect(result).toContain("The evidence supports leaving");
  });

  it("returns null for scaffold-only Phase heading even with long filler", () => {
    // Residual check must fire because the Phase heading is the ONLY content
    const raw = "**Phase 3**\n\n**Phase 5: Delivery**\n\n**Phase 12: Output**";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });
});

describe("stripPublicBodyScaffold — evaluator instruction rejection", () => {
  it("returns null for body that is only an evaluator-instructions line", () => {
    const raw = "Evaluator instructions: Score this on clarity and completeness.";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("returns null for body that is only a 'For the judge:' line", () => {
    const raw = "For the judge: assess whether the answer addresses the main question.";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("strips evaluator-instructions line; returns clean remainder (minLength=0)", () => {
    const clean = "Proceed with the offer. The 14% uplift clears threshold.";
    const raw = `Evaluator instructions: score on specificity.\n\n${clean}`;
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toContain("Evaluator instructions");
    expect(result).toContain("Proceed with the offer");
  });

  it("strips 'For the judge:' line; returns clean remainder (minLength=0)", () => {
    const clean = "The evidence supports leaving now. The switching cost is manageable.";
    const raw = `For the judge: evaluate factual grounding.\n\n${clean}`;
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toContain("For the judge:");
    expect(result).toContain("The evidence supports leaving");
  });
});

describe("stripPublicBodyScaffold — plain BLOCK_* marker rejection", () => {
  it("returns null for body that is only a plain BLOCK_CORE_READ line", () => {
    const raw = "BLOCK_CORE_READ";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("returns null for body that is only a plain BLOCK_EXECUTIVE_BRIEF line", () => {
    const raw = "BLOCK_EXECUTIVE_BRIEF";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });

  it("strips plain BLOCK_CORE_READ line from body; returns clean remainder (minLength=0)", () => {
    const clean = "Proceed with the offer. The numbers support it.";
    const raw = `BLOCK_CORE_READ\n\n${clean}`;
    const result = stripPublicBodyScaffold(raw, 0);
    expect(result).not.toBeNull();
    expect(result).not.toContain("BLOCK_CORE_READ");
    expect(result).toContain("Proceed with the offer");
  });

  it("returns null when BLOCK_* appears mid-text (residual check)", () => {
    // BLOCK_CORE_READ embedded mid-sentence — stripped line-by-line doesn't catch it,
    // but residual check must fire and reject the body.
    const raw = "Here is the analysis. BLOCK_FULL_ANALYSIS appears here inline.";
    expect(stripPublicBodyScaffold(raw, 0)).toBeNull();
  });
});
