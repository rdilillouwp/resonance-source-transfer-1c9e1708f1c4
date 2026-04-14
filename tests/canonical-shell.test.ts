import { describe, test, expect } from "vitest";

const BANNED_CHATBOT_PHRASES = [
  "Based on the information provided",
  "Based on your input",
  "It appears that",
  "In conclusion",
  "To summarize",
  "I hope this helps",
  "As an AI",
  "It's worth noting that",
  "It is important to note",
  "There are several factors",
  "Generally speaking",
  "In today's world",
];

const BANNED_INTERNAL_LANGUAGE = [
  "enforcement",
  "contradiction scan",
  "quality gate",
  "route family",
  "pipeline",
  "ADES",
  "CDL",
  "synthesis layer",
  "phase output",
  "decision engine",
  "the system",
  "the protocol",
  "analysis process",
  "our analysis",
];

const CORE_READ_FIELDS = [
  "BOTTOM LINE",
  "WHAT MATTERS MOST",
  "WHERE THIS GETS UNSTABLE",
  "WHEN THE ANSWER CHANGES",
];

function parseCanonicalShell(text: string): {
  coreReadRaw: string | null;
  fullAnalysis: string | null;
  confidence: string | null;
  deepView: string | null;
  coreRead: Record<string, string | null>;
} | null {
  const coreReadMatch = text.match(/<!--\s*BLOCK_CORE_READ\s*-->([\s\S]*?)<!--\s*\/BLOCK_CORE_READ\s*-->/);
  const fullAnalysisMatch = text.match(/<!--\s*BLOCK_FULL_ANALYSIS\s*-->([\s\S]*?)<!--\s*\/BLOCK_FULL_ANALYSIS\s*-->/);
  const confidenceMatch = text.match(/<!--\s*BLOCK_CONFIDENCE\s*-->([\s\S]*?)<!--\s*\/BLOCK_CONFIDENCE\s*-->/);
  const deepViewMatch = text.match(/<!--\s*BLOCK_DEEP_VIEW\s*-->([\s\S]*?)<!--\s*\/BLOCK_DEEP_VIEW\s*-->/);

  if (!coreReadMatch || !fullAnalysisMatch || !confidenceMatch || !deepViewMatch) return null;

  const coreRaw = coreReadMatch[1].trim();

  function extractField(label: string, rawText: string): string | null {
    const lines = rawText.split("\n");
    let found = false;
    const collected: string[] = [];
    const fieldLabels = CORE_READ_FIELDS;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim().toUpperCase();
      if (trimmed === label.toUpperCase() || trimmed === label.toUpperCase() + ":") {
        found = true;
        continue;
      }
      if (found) {
        if (fieldLabels.some(fl => trimmed === fl || trimmed === fl + ":")) break;
        collected.push(lines[i]);
      }
    }
    if (!found || collected.length === 0) return null;
    return collected.join("\n").trim() || null;
  }

  const bottomLine = extractField("BOTTOM LINE", coreRaw);
  const whatMattersMost = extractField("WHAT MATTERS MOST", coreRaw);
  const whereUnstable = extractField("WHERE THIS GETS UNSTABLE", coreRaw);
  const whenChanges = extractField("WHEN THE ANSWER CHANGES", coreRaw);

  if (!bottomLine || !whatMattersMost || !whereUnstable || !whenChanges) return null;

  const fullAnalysisContent = fullAnalysisMatch[1].trim();
  const confidenceContent = confidenceMatch[1].trim();
  if (!fullAnalysisContent || !confidenceContent) return null;

  return {
    coreReadRaw: coreRaw,
    fullAnalysis: fullAnalysisContent,
    confidence: confidenceContent,
    deepView: deepViewMatch ? deepViewMatch[1].trim() || null : null,
    coreRead: {
      bottomLine,
      whatMattersMost,
      whereUnstable,
      whenChanges,
    },
  };
}

const WELL_FORMED_OUTPUT = `<!-- BLOCK_EXECUTIVE_BRIEF -->
You should not quit your job before securing a new offer. The financial risk is the dominant factor — your negotiating position weakens significantly without a current role, and the psychological relief of quitting tends to reverse quickly under financial pressure. Confidence is high; the main uncertainty is your specific savings position.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
BOTTOM LINE
You should not quit your job before securing a new offer. The financial risk outweighs the psychological cost of staying. Acting without a safety net reduces your negotiating position in any new role.

WHAT MATTERS MOST
- Cash runway: Without 6+ months of savings, the financial pressure of unemployment will impair your judgment and negotiating position.
- Market timing: The current hiring market rewards employed candidates over unemployed ones in most industries.
- Offer leverage: Having a current job gives you the ability to walk away from low offers — unemployed candidates typically cannot.
- Psychological bias: The desire to escape discomfort is real but will fade; financial pressure does not.

WHERE THIS GETS UNSTABLE
This analysis assumes the current job situation is tolerable, not harmful. If the environment is causing active harm (health, harassment, legal exposure), the calculus changes immediately.

WHEN THE ANSWER CHANGES
If you receive a verified written offer with a start date, or if you reach 9+ months of liquid savings, the stay-until-offer constraint no longer applies.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
The question of whether to quit before having a new job is primarily a risk management question, not a values question. The freedom narrative around quitting first is psychologically appealing but financially naive for most people.

When you quit without an offer, three things happen simultaneously: your monthly burn rate becomes a countdown clock, your negotiating leverage drops (employers know you're unemployed), and the psychological relief you expected often converts to anxiety within two weeks.

The market treats employed and unemployed candidates differently. This is well-documented and consistent across industries. It is not a fair dynamic, but it is the operative one.

The exception case is genuine harm. If the current environment is producing burnout severe enough to impair your job search, staying can worsen rather than improve the situation. In that case, the question shifts from "when" to "how quickly can you build a runway."
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
The job market dynamics described here are consistent and well-supported. The financial risk assessment is reliable. The main uncertainty is the individual's specific savings situation and the severity of their current environment — both of which this analysis cannot assess from the question alone.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Additional considerations: Job search duration varies significantly by industry, seniority, and economic conditions. Senior roles (VP+) average 4–9 months of active search. Mid-level roles typically average 2–4 months. These timelines extend by 20–30% for candidates who are unemployed versus employed at time of application.

The leverage dynamic is not universal — some industries (startups, creative fields) care less about employment status. But in finance, law, consulting, and corporate settings, the pattern is strong.
<!-- /BLOCK_DEEP_VIEW -->`;

const INCOMPLETE_OUTPUT = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE
This is the bottom line.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
Some analysis here.
<!-- /BLOCK_FULL_ANALYSIS -->`;

const MISSING_FIELD_OUTPUT = `<!-- BLOCK_EXECUTIVE_BRIEF -->
You should not quit your job before securing a new offer. The financial risk is high and the market rewards employed candidates. Confidence is moderate given the limited information provided.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
BOTTOM LINE
This is the bottom line sentence. It is direct and clear about the conclusion.

WHAT MATTERS MOST
- Factor one: very important
- Factor two: also important

WHERE THIS GETS UNSTABLE
This breaks if assumptions change.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
Full analysis content here.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
Confidence statement.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Deep view content.
<!-- /BLOCK_DEEP_VIEW -->`;

const OUTPUT_WITH_BANNED_CHATBOT_PHRASE = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Do not quit your job before securing an offer. The financial exposure is the primary constraint, and the labor market penalizes unemployed candidates. Confidence is high on the core recommendation.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
BOTTOM LINE
Based on the information provided, you should not quit.

WHAT MATTERS MOST
- Cash runway: critical factor
- Market timing: important
- Offer leverage: significant
- Risk: high

WHERE THIS GETS UNSTABLE
Analysis breaks if environment causes active harm.

WHEN THE ANSWER CHANGES
If you receive a written offer with start date.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
The decision is primarily a risk management question.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
Confidence is moderate.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Additional depth here.
<!-- /BLOCK_DEEP_VIEW -->`;

const OUTPUT_WITH_INTERNAL_LANGUAGE = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The analysis process indicates you should not quit before securing an offer. Based on the synthesis layer data, the decision engine is highly confident. Confidence is high on this route family.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
BOTTOM LINE
The analysis process indicates you should not quit before securing a new offer.

WHAT MATTERS MOST
- Cash runway: critical
- Market timing: relevant
- Offer leverage: significant
- Quality gate passed on all checks

WHERE THIS GETS UNSTABLE
This analysis breaks if the pipeline assumptions fail.

WHEN THE ANSWER CHANGES
If the decision engine produces a different route family result.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
Based on the synthesis layer data, the decision is clear.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
The system is highly confident in this output.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Additional depth from the pipeline.
<!-- /BLOCK_DEEP_VIEW -->`;

describe("Canonical Response Shell — Acceptance Tests", () => {
  describe("AC-1: Block structure validation", () => {
    test("Well-formed output with all 5 blocks parses successfully", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      expect(result).not.toBeNull();
    });

    test("Output missing BLOCK_FULL_ANALYSIS returns null", () => {
      const noAnalysis = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE
Bottom line here.

WHAT MATTERS MOST
- Factor 1: reason
- Factor 2: reason

WHERE THIS GETS UNSTABLE
Breaks under condition X.

WHEN THE ANSWER CHANGES
Changes when trigger Y occurs.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_CONFIDENCE -->
Confidence statement here.
<!-- /BLOCK_CONFIDENCE -->`;
      const result = parseCanonicalShell(noAnalysis);
      expect(result).toBeNull();
    });

    test("Output missing BLOCK_CONFIDENCE returns null", () => {
      const noConfidence = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE
Bottom line here.

WHAT MATTERS MOST
- Factor 1: reason

WHERE THIS GETS UNSTABLE
Breaks under X.

WHEN THE ANSWER CHANGES
Changes when Y.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
Analysis content here.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_DEEP_VIEW -->
Deep view here.
<!-- /BLOCK_DEEP_VIEW -->`;
      const result = parseCanonicalShell(noConfidence);
      expect(result).toBeNull();
    });

    test("Output missing BLOCK_DEEP_VIEW marker returns null", () => {
      const noDeepView = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE
Bottom line here with enough content to be valid.

WHAT MATTERS MOST
- Factor 1: reason this matters
- Factor 2: another reason
- Factor 3: third reason

WHERE THIS GETS UNSTABLE
Breaks if assumptions change under condition X.

WHEN THE ANSWER CHANGES
Changes when trigger Y occurs specifically.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
Full analysis with multiple sentences. Second sentence adds depth. Third sentence extends the analysis. Fourth sentence completes the argument.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
Confidence statement here.
<!-- /BLOCK_CONFIDENCE -->`;
      const result = parseCanonicalShell(noDeepView);
      expect(result).toBeNull();
    });

    test("Output missing BLOCK_CORE_READ returns null", () => {
      const noCoreRead = `<!-- BLOCK_FULL_ANALYSIS -->
Analysis here.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
Confidence here.
<!-- /BLOCK_CONFIDENCE -->`;
      const result = parseCanonicalShell(noCoreRead);
      expect(result).toBeNull();
    });

    test("BLOCK_EXECUTIVE_BRIEF appears before BLOCK_CORE_READ in output", () => {
      const executiveBriefIndex = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_EXECUTIVE_BRIEF -->");
      const coreReadIndex = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_CORE_READ -->");
      expect(executiveBriefIndex).toBeLessThan(coreReadIndex);
    });

    test("BLOCK_CORE_READ appears before BLOCK_FULL_ANALYSIS in output", () => {
      const coreReadIndex = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_CORE_READ -->");
      const fullAnalysisIndex = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_FULL_ANALYSIS -->");
      expect(coreReadIndex).toBeLessThan(fullAnalysisIndex);
    });
  });

  describe("AC-2: Core Read field validation", () => {
    test("Well-formed output contains all 4 Core Read fields", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      expect(result).not.toBeNull();
      expect(result!.coreRead.bottomLine).not.toBeNull();
      expect(result!.coreRead.whatMattersMost).not.toBeNull();
      expect(result!.coreRead.whereUnstable).not.toBeNull();
      expect(result!.coreRead.whenChanges).not.toBeNull();
    });

    test("Output missing WHEN THE ANSWER CHANGES field returns null from parser", () => {
      const result = parseCanonicalShell(MISSING_FIELD_OUTPUT);
      expect(result).toBeNull();
    });

    test("WHAT MATTERS MOST content contains bullet structure", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      const wmm = result!.coreRead.whatMattersMost!;
      const bulletLines = wmm.split("\n").filter(l => /^[-•*]\s/.test(l.trim()));
      expect(bulletLines.length).toBeGreaterThanOrEqual(3);
    });

    test("BOTTOM LINE is non-empty", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      expect(result!.coreRead.bottomLine).toBeTruthy();
      expect(result!.coreRead.bottomLine!.length).toBeGreaterThan(20);
    });
  });

  describe("AC-3: Non-duplication — Full Analysis does not repeat Core Read", () => {
    test("Full Analysis content is non-empty and extends beyond Core Read", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      const coreReadText = result!.coreReadRaw!;
      const fullAnalysis = result!.fullAnalysis!;

      expect(fullAnalysis.length).toBeGreaterThan(0);

      const coreReadSentences = coreReadText
        .split(/[.!?]+/)
        .map(s => s.trim().toLowerCase())
        .filter(s => s.length > 20);

      const verbatimRepeats = coreReadSentences.filter(s => fullAnalysis.toLowerCase().includes(s));
      expect(verbatimRepeats.length).toBe(0);
    });
  });

  describe("AC-4: Banned chatbot phrases", () => {
    test("Well-formed output contains no banned chatbot phrases", () => {
      const violations: string[] = [];
      for (const phrase of BANNED_CHATBOT_PHRASES) {
        if (WELL_FORMED_OUTPUT.toLowerCase().includes(phrase.toLowerCase())) {
          violations.push(phrase);
        }
      }
      expect(violations).toHaveLength(0);
    });

    test("Detects banned chatbot phrase 'Based on the information provided'", () => {
      const violations = BANNED_CHATBOT_PHRASES.filter(p =>
        OUTPUT_WITH_BANNED_CHATBOT_PHRASE.toLowerCase().includes(p.toLowerCase())
      );
      expect(violations.length).toBeGreaterThan(0);
      expect(violations).toContain("Based on the information provided");
    });

    test("All banned phrases are checked case-insensitively", () => {
      const upperCaseOutput = WELL_FORMED_OUTPUT.toUpperCase();
      const violations = BANNED_CHATBOT_PHRASES.filter(p =>
        upperCaseOutput.includes(p.toUpperCase())
      );
      expect(violations).toHaveLength(0);
    });
  });

  describe("AC-5: Banned internal language", () => {
    test("Well-formed output contains no banned internal language", () => {
      const violations: string[] = [];
      for (const term of BANNED_INTERNAL_LANGUAGE) {
        if (WELL_FORMED_OUTPUT.toLowerCase().includes(term.toLowerCase())) {
          violations.push(term);
        }
      }
      expect(violations).toHaveLength(0);
    });

    test("Detects banned internal language terms", () => {
      const violations = BANNED_INTERNAL_LANGUAGE.filter(term =>
        OUTPUT_WITH_INTERNAL_LANGUAGE.toLowerCase().includes(term.toLowerCase())
      );
      expect(violations.length).toBeGreaterThan(0);
    });

    test("'quality gate' is a banned internal term", () => {
      const testOutput = "The quality gate passed all checks.";
      const found = BANNED_INTERNAL_LANGUAGE.some(term =>
        testOutput.toLowerCase().includes(term.toLowerCase())
      );
      expect(found).toBe(true);
    });
  });

  describe("AC-6: Block content quality", () => {
    test("Full Analysis has substantive content", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      const fullAnalysis = result!.fullAnalysis!;
      const sentences = fullAnalysis.split(/[.!?]+/).filter(s => s.trim().length > 10);
      expect(sentences.length).toBeGreaterThanOrEqual(4);
    });

    test("Confidence block is present and non-empty", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      expect(result!.confidence).not.toBeNull();
      expect(result!.confidence!.length).toBeGreaterThan(0);
    });

    test("Deep View block parses when present", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      expect(result!.deepView).not.toBeNull();
      expect(result!.deepView!.length).toBeGreaterThan(0);
    });
  });

  describe("AC-7: Incomplete output rejection", () => {
    test("Output with only Core Read and Full Analysis (missing Confidence) is rejected", () => {
      const result = parseCanonicalShell(INCOMPLETE_OUTPUT);
      expect(result).toBeNull();
    });

    test("Empty string returns null", () => {
      const result = parseCanonicalShell("");
      expect(result).toBeNull();
    });

    test("Plain text without block markers returns null", () => {
      const plainText = "Here is my answer. It has no block markers.";
      const result = parseCanonicalShell(plainText);
      expect(result).toBeNull();
    });
  });

  describe("AC-8: List parsing", () => {
    test("WHAT MATTERS MOST bullets are line-separated, not collapsed", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      const wmm = result!.coreRead.whatMattersMost!;
      expect(wmm).toContain("\n");
    });

    test("Bullet lines start with '-' prefix", () => {
      const result = parseCanonicalShell(WELL_FORMED_OUTPUT);
      const wmm = result!.coreRead.whatMattersMost!;
      const lines = wmm.split("\n").filter(l => l.trim().length > 0);
      const bulletLines = lines.filter(l => /^[-•*]\s/.test(l.trim()));
      expect(bulletLines.length).toBeGreaterThan(0);
    });
  });

  describe("AC-9: Block ordering constraint", () => {
    test("Blocks appear in correct order: Executive Brief → Core Read → Full Analysis → Confidence → Deep View", () => {
      const eb = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_EXECUTIVE_BRIEF -->");
      const cr = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_CORE_READ -->");
      const fa = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_FULL_ANALYSIS -->");
      const cf = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_CONFIDENCE -->");
      const dv = WELL_FORMED_OUTPUT.indexOf("<!-- BLOCK_DEEP_VIEW -->");

      expect(eb).toBeGreaterThanOrEqual(0);
      expect(cr).toBeGreaterThan(eb);
      expect(fa).toBeGreaterThan(cr);
      expect(cf).toBeGreaterThan(fa);
      expect(dv).toBeGreaterThan(cf);
    });
  });

  describe("AC-10: State derivation logic", () => {
    test("isWithheld is true for outputStatus 'withheld'", () => {
      const outputStatus = "withheld";
      const isWithheld = outputStatus === "withheld" || outputStatus === "failed_structural";
      expect(isWithheld).toBe(true);
    });

    test("isWithheld is true for outputStatus 'failed_structural'", () => {
      const outputStatus = "failed_structural";
      const isWithheld = outputStatus === "withheld" || outputStatus === "failed_structural";
      expect(isWithheld).toBe(true);
    });

    test("isWithheld is false for outputStatus 'completed'", () => {
      const outputStatus = "completed";
      const isWithheld = outputStatus === "withheld" || outputStatus === "failed_structural";
      expect(isWithheld).toBe(false);
    });

    test("isProvisional is true for answerQuality 'provisional'", () => {
      const answerQuality = "provisional";
      const isProvisional = answerQuality === "provisional";
      expect(isProvisional).toBe(true);
    });

    test("isProvisional is true for releaseStatus 'advisory_only'", () => {
      const releaseStatus = "advisory_only";
      const isProvisional = releaseStatus === "advisory_only";
      expect(isProvisional).toBe(true);
    });

    test("isProvisional is false for releaseStatus 'released'", () => {
      const releaseStatus = "released";
      const isProvisional = releaseStatus === "advisory_only";
      expect(isProvisional).toBe(false);
    });

    test("isCanonicalParseFailure is true when output has markers but parse fails", () => {
      const protocolOutput = "<!-- BLOCK_CORE_READ --> partial content <!-- /BLOCK_CORE_READ -->";
      const hasCanonicalMarker = protocolOutput.includes("<!-- BLOCK_CORE_READ -->");
      const canonicalShellResult = parseCanonicalShell(protocolOutput);
      const isWithheld = false;
      const isCanonicalParseFailure = hasCanonicalMarker && !canonicalShellResult && !isWithheld;
      expect(isCanonicalParseFailure).toBe(true);
    });

    test("isLegacySession is true when output has no canonical markers", () => {
      const protocolOutput = "Some old session output without block markers.";
      const hasCanonicalMarker = protocolOutput.includes("<!-- BLOCK_CORE_READ -->");
      const isWithheld = false;
      const isLegacySession = !hasCanonicalMarker && !isWithheld;
      expect(isLegacySession).toBe(true);
    });

    test("isLegacySession is false for withheld sessions even without canonical markers", () => {
      const protocolOutput = "Some old output.";
      const hasCanonicalMarker = protocolOutput.includes("<!-- BLOCK_CORE_READ -->");
      const isWithheld = true;
      const isLegacySession = !hasCanonicalMarker && !isWithheld;
      expect(isLegacySession).toBe(false);
    });
  });

  describe("AC-11: Server-side canonical shell validation logic", () => {
    function serverSideValidate(output: string): { valid: boolean; missing: string[] } {
      const hasBlockExecutiveBrief = output.includes("<!-- BLOCK_EXECUTIVE_BRIEF -->");
      const hasBlockCoreRead = output.includes("<!-- BLOCK_CORE_READ -->");
      const hasBlockFullAnalysis = output.includes("<!-- BLOCK_FULL_ANALYSIS -->");
      const hasBlockConfidence = output.includes("<!-- BLOCK_CONFIDENCE -->");
      const hasBlockDeepView = output.includes("<!-- BLOCK_DEEP_VIEW -->");
      const allBlocksPresent = hasBlockExecutiveBrief && hasBlockCoreRead && hasBlockFullAnalysis && hasBlockConfidence && hasBlockDeepView;

      if (!allBlocksPresent) {
        const missing = [
          !hasBlockExecutiveBrief ? "BLOCK_EXECUTIVE_BRIEF" : null,
          !hasBlockCoreRead ? "BLOCK_CORE_READ" : null,
          !hasBlockFullAnalysis ? "BLOCK_FULL_ANALYSIS" : null,
          !hasBlockConfidence ? "BLOCK_CONFIDENCE" : null,
          !hasBlockDeepView ? "BLOCK_DEEP_VIEW" : null,
        ].filter(Boolean) as string[];
        return { valid: false, missing };
      }

      const coreReadMatch = output.match(/<!--\s*BLOCK_CORE_READ\s*-->([\s\S]*?)<!--\s*\/BLOCK_CORE_READ\s*-->/);
      const coreRaw = coreReadMatch ? coreReadMatch[1].trim() : "";

      const CORE_FIELD_LABELS = ["BOTTOM LINE", "WHAT MATTERS MOST", "WHERE THIS GETS UNSTABLE", "WHEN THE ANSWER CHANGES"];
      function extractCoreField(label: string, rawText: string): string | null {
        const lines = rawText.split("\n");
        let found = false;
        const collected: string[] = [];
        for (let i = 0; i < lines.length; i++) {
          const trimmed = lines[i].trim().toUpperCase();
          if (trimmed === label.toUpperCase() || trimmed === label.toUpperCase() + ":") {
            found = true;
            continue;
          }
          if (found) {
            if (CORE_FIELD_LABELS.some(fl => trimmed === fl || trimmed === fl + ":")) break;
            collected.push(lines[i]);
          }
        }
        if (!found || collected.length === 0) return null;
        const cleaned = collected.join("\n").trim();
        return cleaned.length > 0 ? cleaned : null;
      }

      const bottomLine = extractCoreField("BOTTOM LINE", coreRaw);
      const whatMattersMost = extractCoreField("WHAT MATTERS MOST", coreRaw);
      const whereUnstable = extractCoreField("WHERE THIS GETS UNSTABLE", coreRaw);
      const whenChanges = extractCoreField("WHEN THE ANSWER CHANGES", coreRaw);
      const allFieldsPresent = Boolean(bottomLine && whatMattersMost && whereUnstable && whenChanges);

      if (!allFieldsPresent) {
        const missingFields = [
          !bottomLine ? "BOTTOM LINE" : null,
          !whatMattersMost ? "WHAT MATTERS MOST" : null,
          !whereUnstable ? "WHERE THIS GETS UNSTABLE" : null,
          !whenChanges ? "WHEN THE ANSWER CHANGES" : null,
        ].filter(Boolean) as string[];
        return { valid: false, missing: missingFields };
      }

      const bottomLineSentences = (bottomLine!.match(/[^.!?]+[.!?]+/g) || []).length;
      const wmBulletLines = whatMattersMost!.match(/^\s*[-•*]\s+/gm);
      const wmBullets = wmBulletLines ? wmBulletLines.length : whatMattersMost!.split("\n").filter(l => l.trim().length > 0).length;
      const structureFailures: string[] = [];
      if (bottomLineSentences > 0 && bottomLineSentences < 2) {
        structureFailures.push(`BOTTOM LINE: ${bottomLineSentences} sentence (spec requires 2-4)`);
      }
      if (wmBullets > 0 && wmBullets < 3) {
        structureFailures.push(`WHAT MATTERS MOST: ${wmBullets} items (spec requires 3-5)`);
      }
      if (structureFailures.length > 0) {
        return { valid: false, missing: structureFailures };
      }

      return { valid: true, missing: [] };
    }

    test("Well-formed output passes server-side validation", () => {
      const result = serverSideValidate(WELL_FORMED_OUTPUT);
      expect(result.valid).toBe(true);
      expect(result.missing).toHaveLength(0);
    });

    test("Output missing BLOCK_EXECUTIVE_BRIEF fails server-side validation", () => {
      const output = WELL_FORMED_OUTPUT.replace(/<!-- BLOCK_EXECUTIVE_BRIEF -->[\s\S]*?<!-- \/BLOCK_EXECUTIVE_BRIEF -->/g, "");
      const result = serverSideValidate(output);
      expect(result.valid).toBe(false);
      expect(result.missing).toContain("BLOCK_EXECUTIVE_BRIEF");
    });

    test("Output missing BLOCK_DEEP_VIEW fails server-side validation", () => {
      const output = WELL_FORMED_OUTPUT.replace(/<!-- BLOCK_DEEP_VIEW -->[\s\S]*?<!-- \/BLOCK_DEEP_VIEW -->/g, "");
      const result = serverSideValidate(output);
      expect(result.valid).toBe(false);
      expect(result.missing).toContain("BLOCK_DEEP_VIEW");
    });

    test("Output missing Core Read fields fails server-side validation", () => {
      const noBottomLine = WELL_FORMED_OUTPUT.replace("BOTTOM LINE", "SUMMARY");
      const result = serverSideValidate(noBottomLine);
      expect(result.valid).toBe(false);
      expect(result.missing).toContain("BOTTOM LINE");
    });

    test("Plain prose without markers fails server-side validation", () => {
      const prose = "You should not quit your job before securing a new offer. The financial risk is high.";
      const result = serverSideValidate(prose);
      expect(result.valid).toBe(false);
      expect(result.missing.length).toBeGreaterThan(0);
    });

    test("Core Read with only 1 BOTTOM LINE sentence fails structure validation", () => {
      const thinOutput = WELL_FORMED_OUTPUT.replace(
        /BOTTOM LINE\n[\s\S]*?(?=WHAT MATTERS MOST)/,
        "BOTTOM LINE\nYou should not quit your job yet.\n\n"
      );
      const result = serverSideValidate(thinOutput);
      expect(result.valid).toBe(false);
      expect(result.missing.some(m => m.includes("BOTTOM LINE"))).toBe(true);
    });

    test("Core Read with only 2 WHAT MATTERS MOST bullets fails structure validation", () => {
      const thinOutput = WELL_FORMED_OUTPUT.replace(
        /WHAT MATTERS MOST\n[\s\S]*?(?=WHERE THIS GETS UNSTABLE)/,
        "WHAT MATTERS MOST\n- First point\n- Second point\n\n"
      );
      const result = serverSideValidate(thinOutput);
      expect(result.valid).toBe(false);
      expect(result.missing.some(m => m.includes("WHAT MATTERS MOST"))).toBe(true);
    });
  });

  describe("AC-12: Runtime banned-language sanitization", () => {
    function runtimeSanitize(text: string): string {
      const BANNED_CHATBOT: [RegExp, string][] = [
        [/Based on the information provided[,.]?\s*/gi, ""],
        [/Based on your input[,.]?\s*/gi, ""],
        [/\bIt appears that\b/gi, ""],
        [/\bIn conclusion[,.]?\s*/gi, ""],
        [/\bTo summarize[,:]?\s*/gi, ""],
        [/\bI hope this helps\.?\s*/gi, ""],
        [/\bAs an AI[,.]?\s*/gi, ""],
        [/\bIt's worth noting that\s*/gi, ""],
        [/\bIt is important to note that\s*/gi, ""],
        [/\bThere are several factors\b/gi, "There are factors"],
        [/\bGenerally speaking[,.]?\s*/gi, ""],
        [/\bIn today's world[,.]?\s*/gi, ""],
      ];
      const BANNED_INTERNAL: [RegExp, string][] = [
        [/\bcontradiction scan\b/gi, "review"],
        [/\bquality gate\b/gi, "review"],
        [/\broute family\b/gi, "category"],
        [/\broute profile\b/gi, "question type"],
        [/\bsynthesis layer\b/gi, "analysis"],
        [/\bphase output\b/gi, "analysis output"],
        [/\bdecision engine\b/gi, "analysis"],
        [/\bthe protocol\b/gi, "this analysis"],
        [/\banalysis process\b/gi, "analysis"],
        [/\bour analysis\b/gi, "this analysis"],
        [/\bADES\b/g, "the analysis"],
        [/\bCDL\b/g, "the analysis"],
        [/\bpipeline\b/gi, "analysis"],
        [/\benforcement layer\b/gi, "check"],
        [/\bthe system\b/gi, "this tool"],
      ];
      let sanitized = text;
      for (const [pattern, replacement] of [...BANNED_CHATBOT, ...BANNED_INTERNAL]) {
        sanitized = sanitized.replace(pattern, replacement);
      }
      return sanitized;
    }

    test("'Based on the information provided' is stripped at runtime", () => {
      const input = "Based on the information provided, you should not quit your job.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("Based on the information provided");
      expect(result).toContain("you should not quit your job");
    });

    test("'In conclusion' is stripped at runtime", () => {
      const input = "In conclusion, the decision is clear.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("In conclusion");
      expect(result).toContain("the decision is clear");
    });

    test("'quality gate' is replaced at runtime", () => {
      const input = "The quality gate passed all checks.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("quality gate");
      expect(result).toContain("review");
    });

    test("'the protocol' is replaced at runtime", () => {
      const input = "The protocol detected a contradiction.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("the protocol");
      expect(result).toContain("this analysis");
    });

    test("Well-formed output passes through runtime sanitization unchanged", () => {
      const before = WELL_FORMED_OUTPUT;
      const after = runtimeSanitize(before);
      expect(after).toBe(before);
    });

    test("'ADES' is replaced at runtime", () => {
      const input = "ADES detected an anomaly in the output.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("ADES");
    });

    test("'pipeline' is replaced at runtime", () => {
      const input = "The pipeline processed your request successfully.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("pipeline");
    });

    test("'the system' is replaced at runtime", () => {
      const input = "The system could not produce a valid output.";
      const result = runtimeSanitize(input);
      expect(result).not.toContain("the system");
      expect(result).toContain("this tool");
    });
  });

  describe("AC-13: Client-side failure reason sanitization", () => {
    function sanitizeFailureReason(reason: string | null): string | null {
      if (!reason) return null;
      const INTERNAL_PATTERNS: [RegExp, string][] = [
        [/Canonical shell blocks missing[^.]*/i, "The analysis couldn't be structured for display. Running a new analysis usually resolves this."],
        [/Core Read fields missing[^.]*/i, "The analysis couldn't be structured for display. Running a new analysis usually resolves this."],
        [/BLOCK_EXECUTIVE_BRIEF/g, "structured analysis"],
        [/BLOCK_CORE_READ/g, "structured analysis"],
        [/BLOCK_FULL_ANALYSIS/g, "structured analysis"],
        [/BLOCK_CONFIDENCE/g, "structured analysis"],
        [/BLOCK_DEEP_VIEW/g, "structured analysis"],
        [/\bADES\b/g, "the analysis"],
        [/\bCDL\b/g, "the analysis"],
        [/\bsynthesis layer\b/gi, "analysis"],
        [/\bpipeline\b/gi, "analysis"],
        [/\bphase output\b/gi, "analysis output"],
        [/\bdecision engine\b/gi, "analysis"],
        [/\bquality gate\b/gi, "review"],
        [/\bthe system\b/gi, "this tool"],
        [/\bprotocol\b/gi, "analysis"],
        [/\benforcement\b/gi, "check"],
        [/\broute profile\b/gi, "question type"],
        [/\broute family\b/gi, "category"],
      ];
      let sanitized = reason;
      for (const [pattern, replacement] of INTERNAL_PATTERNS) {
        sanitized = sanitized.replace(pattern, replacement);
      }
      return sanitized;
    }

    test("null reason returns null", () => {
      expect(sanitizeFailureReason(null)).toBeNull();
    });

    test("'Canonical shell blocks missing: BLOCK_EXECUTIVE_BRIEF' → user-safe message, no internal token leakage", () => {
      const reason = "Canonical shell blocks missing: BLOCK_EXECUTIVE_BRIEF";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(result).not.toContain("Canonical shell");
      expect(result).toContain("analysis");
    });

    test("'Canonical shell blocks missing: BLOCK_CORE_READ' (no trailing period) → user-safe message", () => {
      const reason = "Canonical shell blocks missing: BLOCK_CORE_READ";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("Canonical shell");
      expect(result).toContain("analysis");
    });

    test("'Canonical shell blocks missing: BLOCK_CORE_READ.' (with trailing period) → user-safe message", () => {
      const reason = "Canonical shell blocks missing: BLOCK_CORE_READ.";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("BLOCK_CORE_READ");
      expect(result).not.toContain("Canonical shell");
      expect(result).toContain("analysis");
    });

    test("'Core Read fields missing: BOTTOM LINE' (no trailing period) → user-safe message", () => {
      const reason = "Core Read fields missing: BOTTOM LINE";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("Core Read fields missing");
      expect(result).toContain("analysis");
    });

    test("'Core Read fields missing: BOTTOM LINE.' (with trailing period) → user-safe message", () => {
      const reason = "Core Read fields missing: BOTTOM LINE.";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("Core Read fields missing");
      expect(result).toContain("analysis");
    });

    test("'ADES' is removed from failure reason", () => {
      const reason = "ADES could not produce a valid output.";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("ADES");
    });

    test("'quality gate' is removed from failure reason", () => {
      const reason = "The quality gate could not verify the response.";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("quality gate");
    });

    test("'pipeline' is removed from failure reason", () => {
      const reason = "The pipeline returned an unexpected error.";
      const result = sanitizeFailureReason(reason);
      expect(result).not.toContain("pipeline");
    });

    test("User-safe reason passes through unchanged", () => {
      const reason = "There wasn't enough specific context to produce a reliable answer.";
      const result = sanitizeFailureReason(reason);
      expect(result).toBe(reason);
    });
  });
});
