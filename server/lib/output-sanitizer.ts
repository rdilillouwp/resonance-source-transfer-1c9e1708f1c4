const INTERNAL_SECTION_PATTERNS = [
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
  /^[-\s]*ANALYSIS BLOCK/i,
  /^[-\s]*PRIOR ANALYSIS/i,
];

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

function isInternalSectionHeader(line: string): boolean {
  const trimmed = line.replace(/^[#*\-\s]+/, "").trim();
  return INTERNAL_SECTION_PATTERNS.some(p => p.test(trimmed) || p.test(line.trim()));
}

function isSectionBreak(line: string): boolean {
  const trimmed = line.trim();
  return SESSION_ARCHIVE_MARKERS.some(p => p.test(trimmed)) ||
    RUNTIME_TERMINATION_MARKERS.some(p => p.test(trimmed));
}

function extractFinalOutputContent(raw: string): string | null {
  const lines = raw.split("\n");

  let finalOutputStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (FINAL_OUTPUT_MARKERS.some(p => p.test(trimmed))) {
      finalOutputStart = i;
      break;
    }
  }

  if (finalOutputStart === -1) return null;

  let contentStart = finalOutputStart + 1;
  while (contentStart < lines.length && lines[contentStart].trim() === "") {
    contentStart++;
  }
  if (contentStart < lines.length && /^\*\*final_output_package\*\*$/i.test(lines[contentStart].trim())) {
    contentStart++;
  }

  let contentEnd = lines.length;
  for (let i = contentStart; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (isSectionBreak(trimmed)) {
      let breakPoint = i;
      while (breakPoint > contentStart && lines[breakPoint - 1].trim() === "") {
        breakPoint--;
      }
      if (breakPoint > contentStart && lines[breakPoint - 1].trim() === "---") {
        breakPoint--;
      }
      contentEnd = breakPoint;
      break;
    }
  }

  if (contentEnd <= contentStart) return null;

  return lines.slice(contentStart, contentEnd).join("\n").trim();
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

export function sanitizeProtocolOutput(raw: string | null): string | null {
  if (!raw) return null;

  const extracted = extractFinalOutputContent(raw);
  if (extracted && extracted.length >= 20) {
    let cleaned = stripInternalSections(extracted);
    cleaned = cleaned.replace(/\n{3,}/g, "\n\n");
    if (cleaned && cleaned.length >= 20) {
      return cleaned;
    }
  }

  const lines = raw.split("\n");
  const result: string[] = [];
  let skipping = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (isSectionBreak(trimmed) || isInternalSectionHeader(trimmed)) {
      skipping = true;
      continue;
    }

    if (/^\*\*(session_archive|runtime_termination_log|final_output_package)\*\*$/i.test(trimmed)) {
      if (/final_output_package/i.test(trimmed)) {
        continue;
      }
      skipping = true;
      continue;
    }

    if (FINAL_OUTPUT_MARKERS.some(p => p.test(trimmed))) {
      continue;
    }

    if (skipping) {
      if (trimmed === "---" || trimmed === "") {
        if (trimmed === "---") {
          skipping = false;
        }
        continue;
      }

      const nextIsSection = i + 1 < lines.length &&
        isInternalSectionHeader(lines[i + 1].trim());
      if (nextIsSection) continue;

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

    if (trimmed === "---") {
      continue;
    }

    result.push(line);
  }

  let cleaned = result.join("\n").trim();

  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");

  if (!cleaned || cleaned.length < 20) {
    return "[Analysis complete. Protocol-validated output withheld for security.]";
  }

  return cleaned;
}
