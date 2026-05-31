export type CanonicalSectionKey =
  | "executive_brief"
  | "decision"
  | "why"
  | "key_factors"
  | "risks"
  | "when_changes"
  | "confidence"
  | "full_analysis"
  | "additional_context"
  | "scorecard"
  | "execution_trace"
  | "unknown";

export interface NormalizedSection {
  canonicalKey: CanonicalSectionKey;
  renderLabel: string;
  content: string;
  sourceLabel: string;
  order: number;
}

export const CANONICAL_LABELS: Record<CanonicalSectionKey, string> = {
  executive_brief:    "Executive Brief",
  decision:           "Decision",
  why:                "Why",
  key_factors:        "Key Factors",
  risks:              "Risks",
  when_changes:       "When This Changes",
  confidence:         "Confidence",
  full_analysis:      "Full Analysis",
  additional_context: "Additional Context",
  scorecard:          "Scorecard",
  execution_trace:    "Execution Trace",
  unknown:            "Additional Analysis",
};

export const CANONICAL_ORDER: Record<CanonicalSectionKey, number> = {
  executive_brief:    0,
  decision:           1,
  why:                2,
  key_factors:        3,
  risks:              4,
  when_changes:       5,
  confidence:         6,
  full_analysis:      7,
  additional_context: 8,
  scorecard:          9,
  execution_trace:    10,
  unknown:            11,
};

interface AliasRule {
  pattern: RegExp;
  key: CanonicalSectionKey;
}

export const NORMALIZATION_ALIASES: AliasRule[] = [
  { pattern: /^executive\s*brief$/i,                              key: "executive_brief" },
  { pattern: /^bottom\s*line$/i,                                  key: "decision" },
  { pattern: /^decision(\/answer|\s*\/\s*answer)?$/i,             key: "decision" },
  { pattern: /^answer$/i,                                         key: "decision" },
  { pattern: /^what\s+this\s+is\s+really\s+about$/i,             key: "decision" },
  { pattern: /^the\s+conclusion$/i,                               key: "decision" },
  { pattern: /^the\s+central\s+reading$/i,                        key: "decision" },
  { pattern: /^comparison\s+result$/i,                            key: "decision" },
  { pattern: /^why(\s+this\s+is(\s+the)?\s+right\s+call)?$/i,   key: "why" },
  { pattern: /^reasoning$/i,                                      key: "why" },
  { pattern: /^what\s+matters\s+most$/i,                          key: "key_factors" },
  { pattern: /^key\s+factors?$/i,                                 key: "key_factors" },
  { pattern: /^key\s+facts?$/i,                                   key: "key_factors" },
  { pattern: /^what\s+deserves\s+your\s+attention$/i,             key: "key_factors" },
  { pattern: /^what\s+the\s+evidence\s+shows?$/i,                 key: "key_factors" },
  { pattern: /^what\s+makes\s+this\s+reading\s+work$/i,           key: "key_factors" },
  { pattern: /^what\s+drives\s+the\s+difference$/i,               key: "key_factors" },
  { pattern: /^main\s+risk$/i,                                    key: "risks" },
  { pattern: /^(primary\s+)?risks?$/i,                            key: "risks" },
  { pattern: /^where\s+(this\s+)?gets?\s+unstable$/i,             key: "risks" },
  { pattern: /^where\s+this\s+gets\s+complicated$/i,              key: "risks" },
  { pattern: /^where\s+the\s+evidence\s+is\s+weakest$/i,          key: "risks" },
  { pattern: /^where\s+this\s+reading\s+breaks?$/i,               key: "risks" },
  { pattern: /^where\s+(uncertainty|the\s+tradeoffs?)\s+(remains?|shift)$/i, key: "risks" },
  { pattern: /^when\s+(the\s+)?answer\s+changes?$/i,              key: "when_changes" },
  { pattern: /^when\s+this\s+changes?$/i,                         key: "when_changes" },
  { pattern: /^what\s+would\s+change\s+(the\s+)?answer$/i,        key: "when_changes" },
  { pattern: /^what\s+would\s+shift\s+this$/i,                    key: "when_changes" },
  { pattern: /^what\s+would\s+change\s+the\s+conclusion$/i,       key: "when_changes" },
  { pattern: /^what\s+would\s+change\s+this(\s+reading)?$/i,      key: "when_changes" },
  { pattern: /^what\s+would\s+change\s+the\s+ranking$/i,          key: "when_changes" },
  { pattern: /^trust\s*line$/i,                                   key: "confidence" },
  { pattern: /^decision\s*signal$/i,                              key: "confidence" },
  { pattern: /^confidence(\/trust\s+signal|\s*\/\s*trust\s+signal)?$/i, key: "confidence" },
  { pattern: /^full\s+analysis$/i,                                key: "full_analysis" },
  { pattern: /^deep\s+view$/i,                                    key: "additional_context" },
  { pattern: /^what\s+to\s+do\s+(next|now)$/i,                   key: "additional_context" },
  { pattern: /^next\s+steps?$/i,                                  key: "additional_context" },
  { pattern: /^action$/i,                                         key: "additional_context" },
  { pattern: /^scorecard$/i,                                      key: "scorecard" },
  { pattern: /^execution\s+trace$/i,                              key: "execution_trace" },
];

export function resolveCanonicalKey(rawLabel: string): CanonicalSectionKey {
  const normalized = rawLabel.trim().replace(/:$/, "").trim();
  for (const rule of NORMALIZATION_ALIASES) {
    if (rule.pattern.test(normalized)) {
      return rule.key;
    }
  }
  return "unknown";
}

export function normalizeSection(rawLabel: string, content: string): NormalizedSection {
  const key = resolveCanonicalKey(rawLabel);
  return {
    canonicalKey: key,
    renderLabel: CANONICAL_LABELS[key],
    content,
    sourceLabel: rawLabel,
    order: CANONICAL_ORDER[key],
  };
}

export function normalizeSections(
  sections: Array<{ label: string; content: string }>,
): NormalizedSection[] {
  return sections.map(s => normalizeSection(s.label, s.content));
}

export function coalesceSections(sections: NormalizedSection[]): NormalizedSection[] {
  const seen = new Map<CanonicalSectionKey, NormalizedSection>();
  for (const section of sections) {
    if (!seen.has(section.canonicalKey)) {
      seen.set(section.canonicalKey, section);
    } else {
      const existing = seen.get(section.canonicalKey)!;
      seen.set(section.canonicalKey, {
        ...existing,
        content: existing.content + "\n\n" + section.content,
      });
    }
  }
  return Array.from(seen.values());
}

export function sortNormalizedSections(sections: NormalizedSection[]): NormalizedSection[] {
  return [...sections].sort((a, b) => a.order - b.order);
}

export interface LegacyRunSections {
  executiveBrief?: string | null;
  bottomLine?: string | null;
  whatMattersMost?: string | null;
  whereUnstable?: string | null;
  whenChanges?: string | null;
  fullAnalysis?: string | null;
  confidence?: string | null;
  deepView?: string | null;
  answer?: string | null;
  why?: string | null;
  mainRisk?: string | null;
  whatToDoNext?: string | null;
  additionalSections?: Array<{ label: string; content: string }>;
}

export function adaptLegacyRunToSections(run: LegacyRunSections): NormalizedSection[] {
  const raw: Array<{ label: string; content: string }> = [];

  if (run.executiveBrief) raw.push({ label: "EXECUTIVE BRIEF",            content: run.executiveBrief });
  if (run.bottomLine)     raw.push({ label: "BOTTOM LINE",                 content: run.bottomLine });
  if (run.answer)         raw.push({ label: "DECISION",                    content: run.answer });
  if (run.why)            raw.push({ label: "WHY",                         content: run.why });
  if (run.whatMattersMost) raw.push({ label: "WHAT MATTERS MOST",          content: run.whatMattersMost });
  if (run.mainRisk)       raw.push({ label: "MAIN RISK",                   content: run.mainRisk });
  if (run.whereUnstable)  raw.push({ label: "WHERE THIS GETS UNSTABLE",    content: run.whereUnstable });
  if (run.whenChanges)    raw.push({ label: "WHEN THE ANSWER CHANGES",     content: run.whenChanges });
  if (run.confidence)     raw.push({ label: "CONFIDENCE",                  content: run.confidence });
  if (run.fullAnalysis)   raw.push({ label: "FULL ANALYSIS",               content: run.fullAnalysis });
  if (run.deepView)       raw.push({ label: "DEEP VIEW",                   content: run.deepView });
  if (run.whatToDoNext)   raw.push({ label: "WHAT TO DO NEXT",             content: run.whatToDoNext });

  for (const sec of run.additionalSections ?? []) {
    raw.push(sec);
  }

  const normalized = normalizeSections(raw);
  const coalesced  = coalesceSections(normalized);
  return sortNormalizedSections(coalesced);
}

export function normalizeHeadingLabel(rawLabel: string): string {
  return CANONICAL_LABELS[resolveCanonicalKey(rawLabel)];
}

export function isKnownCanonicalSection(rawLabel: string): boolean {
  return resolveCanonicalKey(rawLabel) !== "unknown";
}

export function normalizeRawProtocolText(rawText: string): string {
  return rawText
    .split("\n")
    .map(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("<!--") || trimmed.startsWith("[") || /^\d/.test(trimmed)) {
        return line;
      }
      const stripped = trimmed.replace(/^[#*\-—─═]+\s*/, "").replace(/\s*[#*\-—─═]+$/, "").trim();
      if (
        stripped.length > 0 &&
        stripped.length < 60 &&
        stripped === stripped.toUpperCase() &&
        !/[a-z]/.test(stripped)
      ) {
        return CANONICAL_LABELS[resolveCanonicalKey(stripped)].toUpperCase();
      }
      return line;
    })
    .join("\n");
}
