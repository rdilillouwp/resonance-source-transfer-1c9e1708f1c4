const INTERNAL_SECTION_PATTERNS = [
  /^[-\s]*GPT FAILURE\b/i,
  /^[-\s]*WHAT NORMAL AI WOULD DO\b/i,
  /^[-\s]*SUPPRESSION RISK SCORE\b/i,
  /^[-\s]*SUPPRESSION OVERRIDES\b/i,
  /^[-\s]*PLATFORM RISK MAP\b/i,
  /^[-\s]*FINAL INTEGRITY REPORT\b/i,
  /^[-\s]*CORRECTION LOG\b/i,
  /^[-\s]*PHASE COMPLETION MATRIX\b/i,
  /^[-\s]*STRUCTURAL DEVIATION REPORT\b/i,
  /^[-\s]*RUNTIME TERMINATION LOG\b/i,
  /^[-\s]*SESSION ARCHIVE\b/i,
  /^[-\s]*GAP ANALYSIS\b/i,
  /^[-\s]*UNRESOLVED THREADS\b/i,
  /^[-\s]*INTEGRITY PRE-REPORT\b/i,
  /^[-\s]*CHANNEL WEIGHTS\b/i,
  /^[-\s]*DISTRIBUTION PRIORITIES\b/i,
  /^[-\s]*ADAPTATION NOTES\b/i,
  /^[-\s]*IDENTITY PROTECTION\b/i,
  /^[-\s]*IDENTITY TIER\b/i,
  /^[-\s]*REPRESENTATION SAFETY\b/i,
  /^[-\s]*INTERNAL MODERATION\b/i,
  /^[-\s]*MODERATION SIGNAL/i,
  /^[-\s]*ENFORCEMENT RATIONALE\b/i,
  /^[-\s]*PROTECTED EXPRESSION\b/i,
  /^[-\s]*CONTENT POLICY\b/i,
  /^[-\s]*SAFETY CLASSIFICATION\b/i,
  /^[-\s]*RISK TIER/i,
  /^[-\s]*LEGAL.*TIER/i,
  /^[-\s]*SEO.*SIMULATION/i,
  /^[-\s]*TRAFFIC.*SIMULATION/i,
  /^[-\s]*MARKETING.*SIMULATION/i,
  /^[-\s]*AFFILIATE.*MAP/i,
  /^[-\s]*AFFILIATE PROMPTS\b/i,
  /^[-\s]*DISTRIBUTION.*MAP/i,
  /^[-\s]*USE.?CASE.*VARIANT/i,
  /^[-\s]*PLATFORM.*SURVIVABILITY/i,
  /^[-\s]*suppression_risk_score\b/,
  /^[-\s]*suppression_overrides\b/,
  /^[-\s]*platform_risk_map\b/,
  /^[-\s]*BEHAVIORAL COMMIT/i,
  /^[-\s]*RESPONSE.GENERATION LOGIC/i,
  /^[-\s]*DATA MINIMIZATION/i,
  /^[-\s]*STORED SESSION ELEMENT/i,
  /^[-\s]*APPLIED RULES/i,
  /^[-\s]*PROCESS DOCUMENTATION/i,
  /^[-\s]*CONSTRAINT CHECK/i,
  /^[-\s]*VALIDATION MODULE/i,
  /^[-\s]*VALIDATION SUMMARY\b/i,
  /^[-\s]*RECURSIVE VALIDATION\b/i,
  /^[-\s]*ANALYSIS BLOCK/i,
  /^[-\s]*PRIOR ANALYSIS/i,
  /^[-\s]*FOREGROUND\b/i,
  /^[-\s]*IRONY\b/i,
  /^[-\s]*EMOTIONAL DEFENSES\b/i,
  /^[-\s]*EDGE CASE VARIANTS\b/i,
  /^[-\s]*CONFLICT LIST\b/i,
  /^[-\s]*STRUCTURAL CORRUPTION\b/i,
  /^[-\s]*PHASE.MIXING\b/i,
  /^[-\s]*SIGNALS:/i,
  /^[-\s]*FINAL\s+OUTPUT\s+PACKAGE\b/i,
];

// Conservative subset of INTERNAL_SECTION_PATTERNS used when no FINAL OUTPUT PACKAGE
// marker is present (e.g. Claude/Gemini, which may not emit GPT-style packaging markers).
// The full INTERNAL_SECTION_PATTERNS list contains many terms that can appear in
// legitimate analytical content (IRONY, GAP ANALYSIS, SIGNALS:, FOREGROUND, etc.)
// and running stripInternalSections on unmarked Claude output causes those sections
// and everything after them to be silently dropped — the root cause of the 0.8x
// public output ratio observed in session 180 (Admin+Claude).
// This conservative list only includes patterns that are unambiguously protocol-internal
// and will never appear in substantive analytical output from any provider.
const CONSERVATIVE_INTERNAL_PATTERNS = [
  /^[-\s]*GPT FAILURE\b/i,
  /^[-\s]*WHAT NORMAL AI WOULD DO\b/i,
  /^[-\s]*SUPPRESSION RISK SCORE\b/i,
  /^[-\s]*SUPPRESSION OVERRIDES\b/i,
  /^[-\s]*PHASE COMPLETION MATRIX\b/i,
  /^[-\s]*STRUCTURAL DEVIATION REPORT\b/i,
  /^[-\s]*RUNTIME TERMINATION LOG\b/i,
  /^[-\s]*SESSION ARCHIVE\b/i,
  /^[-\s]*INTEGRITY PRE-REPORT\b/i,
  /^[-\s]*CORRECTION LOG\b/i,
  /^[-\s]*BEHAVIORAL COMMIT\b/i,
  /^[-\s]*RESPONSE.GENERATION LOGIC\b/i,
  /^[-\s]*STORED SESSION ELEMENT\b/i,
  /^[-\s]*RECURSIVE VALIDATION\b/i,
  /^[-\s]*STRUCTURAL CORRUPTION\b/i,
  /^[-\s]*PHASE.MIXING\b/i,
  /^[-\s]*suppression_risk_score\b/,
  /^[-\s]*suppression_overrides\b/,
  /^[-\s]*platform_risk_map\b/,
  /^[-\s]*FINAL\s+OUTPUT\s+PACKAGE\b/i,
  // Task #1693 — decision-route diagnostic scaffold headers (root cause: P2/SID=2526)
  /^[#\s]*DIAGNOSTIC\s+REPORT\b/i,
  /^[#\s]*SECTION\s+0\b/i,
  /^[#\s]*CONSTRAINT\s+CONTEXT\s+CHECK\b/i,
];

function isConservativeInternalLine(line: string): boolean {
  const trimmed = line.trim();
  return CONSERVATIVE_INTERNAL_PATTERNS.some(p => p.test(trimmed));
}

// Light strip for provider output that lacks FOP packaging markers.
// Unlike stripInternalSections (which skips entire blocks below matching headers),
// this only removes individual lines that are unambiguously protocol-internal.
// It does NOT skip subsequent content — each line is evaluated independently.
function lightStripInternalArtifacts(text: string): string {
  const lines = text.split("\n");
  const result = lines.filter(line => !isConservativeInternalLine(line));
  return result.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const FINAL_OUTPUT_MARKERS = [
  /^[-\s#*]*FINAL\s+OUTPUT\s+PACKAGE\b/i,
  /^\*\*final_output_package\*\*$/i,
];

const SESSION_ARCHIVE_MARKERS = [
  /^[-\s#*]*SESSION\s+ARCHIVE\b/i,
  /^\*\*session_archive\*\*$/i,
];

const RUNTIME_TERMINATION_MARKERS = [
  /^[-\s#*]*RUNTIME\s+TERMINATION\s+LOG\b/i,
  /^\*\*runtime_termination_log\*\*$/i,
];

// Task #1693 — Two-signal truncation anchor for decision-route diagnostic scaffolds.
// Root cause: P2/SID=2526 had a ════ divider line followed (≤4 lines ahead, skipping
// blank lines and additional dividers) by "### DIAGNOSTIC REPORT". The ════ divider
// on its own is not a reliable truncation signal (it appears in legitimate content too),
// but the two-signal combination (divider + DIAGNOSTIC REPORT header) is unambiguous.
// U+2550 is the box-drawing character ═ used in the scaffold.
const DIAGNOSTIC_DIVIDER_RE = /^\u2550{6,}$/;
const DIAGNOSTIC_REPORT_HEADER_RE = /^#{0,6}\s*DIAGNOSTIC\s+REPORT\b/i;

function isDiagnosticDividerLine(line: string): boolean {
  return DIAGNOSTIC_DIVIDER_RE.test(line.trim());
}

function isDiagnosticReportHeader(line: string): boolean {
  return DIAGNOSTIC_REPORT_HEADER_RE.test(line.trim());
}

function findFinalOutputLine(lines: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (FINAL_OUTPUT_MARKERS.some(p => p.test(trimmed))) return i;
  }
  return -1;
}

function isInternalSectionHeader(line: string): boolean {
  const trimmed = line.replace(/^[#*\-\s]+/, "").trim();
  return INTERNAL_SECTION_PATTERNS.some(p => p.test(trimmed) || p.test(line.trim()));
}

function isSectionBreak(line: string): boolean {
  const trimmed = line.trim();
  return SESSION_ARCHIVE_MARKERS.some(p => p.test(trimmed)) ||
    RUNTIME_TERMINATION_MARKERS.some(p => p.test(trimmed));
}

function findSectionBreakAfter(lines: string[], startIdx: number): number {
  for (let i = startIdx; i < lines.length; i++) {
    if (isSectionBreak(lines[i].trim())) return i;

    // Two-signal truncation anchor (Task #1693):
    // A ════ divider line followed within 4 lines (skipping blank lines and
    // additional divider lines) by a "DIAGNOSTIC REPORT" header indicates the
    // start of a decision-route diagnostic scaffold. Truncate at the divider.
    if (isDiagnosticDividerLine(lines[i])) {
      let lookahead = i + 1;
      while (lookahead < lines.length && lookahead <= i + 4) {
        const ahead = lines[lookahead].trim();
        if (ahead === "" || isDiagnosticDividerLine(ahead)) {
          lookahead++;
          continue;
        }
        if (isDiagnosticReportHeader(ahead)) return i;
        break;
      }
    }
  }
  return lines.length;
}

function extractFinalOutputContent(raw: string): string | null {
  const lines = raw.split("\n");
  const fopLine = findFinalOutputLine(lines);
  if (fopLine === -1) return null;

  let contentStart = fopLine + 1;
  while (contentStart < lines.length && lines[contentStart].trim() === "") {
    contentStart++;
  }
  if (contentStart < lines.length && /^\*\*final_output_package\*\*$/i.test(lines[contentStart].trim())) {
    contentStart++;
  }

  const contentEnd = findSectionBreakAfter(lines, contentStart);
  let breakPoint = contentEnd;
  while (breakPoint > contentStart && lines[breakPoint - 1].trim() === "") {
    breakPoint--;
  }
  if (breakPoint > contentStart && lines[breakPoint - 1].trim() === "---") {
    breakPoint--;
  }

  if (breakPoint <= contentStart) return null;
  return lines.slice(contentStart, breakPoint).join("\n").trim();
}

function extractPreFopContent(raw: string): string | null {
  const lines = raw.split("\n");
  const fopLine = findFinalOutputLine(lines);
  if (fopLine <= 0) return null;

  let endIdx = fopLine;
  while (endIdx > 0 && lines[endIdx - 1].trim() === "") {
    endIdx--;
  }
  if (endIdx > 0 && lines[endIdx - 1].trim() === "---") {
    endIdx--;
  }

  if (endIdx <= 0) return null;
  return lines.slice(0, endIdx).join("\n").trim();
}

function stripInternalSections(text: string): string {
  const lines = text.split("\n");
  const result: string[] = [];
  let skipping = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (isInternalSectionHeader(trimmed) || isSectionBreak(trimmed)) {
      skipping = true;
      continue;
    }

    if (skipping) {
      if (trimmed === "---") {
        skipping = false;
        continue;
      }
      if (trimmed === "") continue;

      const isNewTopSection =
        /^[-\s]*[A-Z][A-Z_ ]{3,}[A-Z]\b/.test(trimmed) ||
        /^#{1,3}\s+[A-Z]/.test(trimmed) ||
        /^\*\*[a-z_]+\*\*$/.test(trimmed);

      if (isNewTopSection && !isInternalSectionHeader(trimmed) && !isSectionBreak(trimmed)) {
        skipping = false;
      } else {
        continue;
      }
    }

    result.push(line);
  }

  return result.join("\n").trim();
}

const MIN_FOP_RATIO = 0.4;

export function sanitizeProtocolOutput(raw: string | null): string | null {
  if (!raw) return null;

  const lines = raw.split("\n");
  const fopLine = findFinalOutputLine(lines);

  if (fopLine === -1) {
    // No FINAL OUTPUT PACKAGE marker — provider did not emit GPT-style packaging
    // (common for Claude and Gemini). Use the conservative strip so we don't
    // over-strip legitimate analytical sections (IRONY, GAP ANALYSIS, SIGNALS:,
    // etc.) that the full stripInternalSections would silently drop.
    const endIdx = findSectionBreakAfter(lines, 0);
    const content = lines.slice(0, endIdx).join("\n").trim();
    if (!content || content.length < 20) return null;
    let cleaned = lightStripInternalArtifacts(content);
    cleaned = cleaned.replace(/\n{3,}/g, "\n\n");
    return cleaned && cleaned.length >= 20 ? cleaned : null;
  }

  const fopContent = extractFinalOutputContent(raw);
  const preFopContent = extractPreFopContent(raw);

  const fopLen = fopContent?.length || 0;
  const preFopLen = preFopContent?.length || 0;
  const totalSubstantive = fopLen + preFopLen;

  let combined: string;

  if (fopLen >= 20 && (preFopLen === 0 || fopLen / totalSubstantive >= MIN_FOP_RATIO)) {
    combined = fopContent!;
  } else if (preFopLen >= 20 && fopLen >= 20) {
    const cleanedPre = stripInternalSections(preFopContent!);
    const cleanedFop = stripInternalSections(fopContent!);
    combined = cleanedPre + "\n\n" + cleanedFop;
  } else if (preFopLen >= 20) {
    combined = preFopContent!;
  } else if (fopLen >= 20) {
    combined = fopContent!;
  } else {
    return null;
  }

  let cleaned = stripInternalSections(combined);
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");
  return cleaned && cleaned.length >= 20 ? cleaned : null;
}

/**
 * Strips all internal critique blocks (GPT FAILURE, WHAT NORMAL AI WOULD DO, and
 * any other internal evaluation headers) from synthesized output before DB write.
 *
 * Returns the cleaned string. If cleaning produces < 100 characters, returns null
 * so the caller can skip the write and retain the previous output.
 */
export function stripInternalCritique(output: string): string | null {
  if (!output || !output.trim()) return null;

  const cleaned = stripInternalSections(output).replace(/\n{3,}/g, "\n\n").trim();

  if (cleaned.length < 100) return null;
  return cleaned;
}

// System artifact terms that must never appear in user-facing synthesized output.
// Used to gate the standard_output fallback path — if standard_output contains any
// of these, it is rejected as a fallback to avoid exposing internal debug text.
const INTERNAL_ARTIFACT_PATTERNS = [
  /GPT FAILURE/i,
  /PHASE STATUS/i,
  /LOCKED-BUILDER/i,
  /\bfallback\b/i,
  /\bvalidator\b/i,
  /\bphase\b/i,
  /constraint-selection/i,
  /WHAT NORMAL AI WOULD DO/i,
  /SUPPRESSION RISK/i,
  /PLATFORM RISK/i,
  /RUNTIME TERMINATION/i,
  /SESSION ARCHIVE/i,
  // Task #1693 — decision-route diagnostic scaffold headers
  /DIAGNOSTIC REPORT/i,
  /CONSTRAINT CONTEXT CHECK/i,
];

/**
 * Returns true if the text contains any internal system artifact patterns.
 * Used to gate the standard_output fallback path — reject text that looks
 * like it contains debug output, internal labels, or system critique text.
 */
export function containsInternalArtifacts(text: string): boolean {
  return INTERNAL_ARTIFACT_PATTERNS.some(p => p.test(text));
}
