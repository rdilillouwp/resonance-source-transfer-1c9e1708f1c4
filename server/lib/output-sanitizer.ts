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
];

function isInternalSectionHeader(line: string): boolean {
  const trimmed = line.replace(/^[#*\-\s]+/, "").trim();
  return INTERNAL_SECTION_PATTERNS.some(p => p.test(trimmed) || p.test(line.trim()));
}

export function sanitizeProtocolOutput(raw: string | null): string | null {
  if (!raw) return null;

  const lines = raw.split("\n");
  const result: string[] = [];
  let skipping = false;
  let skipDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (isInternalSectionHeader(trimmed)) {
      skipping = true;
      skipDepth = 0;
      const indent = line.search(/\S/);
      if (indent >= 0) skipDepth = indent;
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

      if (isNewTopSection && !isInternalSectionHeader(trimmed)) {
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
