import { logSessionEvent } from "./audit-logger";

const PHASE_1_CANONICAL_HEADINGS = [
  "SURFACE LAYER",
  "STRUCTURAL LAYER",
  "CONTEXTUAL LAYER",
  "COMPOSITIONAL ANALYSIS",
  "DETAIL INVENTORY",
] as const;

type CanonicalHeading = typeof PHASE_1_CANONICAL_HEADINGS[number];

interface ExternalSchemaMapping {
  pattern: RegExp;
  canonicalTarget: CanonicalHeading;
}

const EXTERNAL_SCHEMA_MAPPINGS: ExternalSchemaMapping[] = [
  { pattern: /^visible\s+figures?$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^visible\s+objects?$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^visible\s+colors?$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^visible\s+gestures?\s*(or\s+)?poses?$/i, canonicalTarget: "STRUCTURAL LAYER" },
  { pattern: /^visible\s+environmental\s+elements?$/i, canonicalTarget: "CONTEXTUAL LAYER" },
  { pattern: /^visible\s+text$/i, canonicalTarget: "DETAIL INVENTORY" },
  { pattern: /^observed\s+subjects?$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^observed\s+objects?$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^observed\s+actions?$/i, canonicalTarget: "STRUCTURAL LAYER" },
  { pattern: /^observed\s+settings?$/i, canonicalTarget: "CONTEXTUAL LAYER" },
  { pattern: /^observed\s+details?$/i, canonicalTarget: "DETAIL INVENTORY" },
  { pattern: /^physical\s+description$/i, canonicalTarget: "SURFACE LAYER" },
  { pattern: /^spatial\s+arrangement$/i, canonicalTarget: "STRUCTURAL LAYER" },
  { pattern: /^spatial\s+layout$/i, canonicalTarget: "STRUCTURAL LAYER" },
  { pattern: /^background\s+elements?$/i, canonicalTarget: "CONTEXTUAL LAYER" },
  { pattern: /^environmental\s+context$/i, canonicalTarget: "CONTEXTUAL LAYER" },
  { pattern: /^layout\s+analysis$/i, canonicalTarget: "COMPOSITIONAL ANALYSIS" },
  { pattern: /^composition\s+notes?$/i, canonicalTarget: "COMPOSITIONAL ANALYSIS" },
  { pattern: /^fine\s+details?$/i, canonicalTarget: "DETAIL INVENTORY" },
  { pattern: /^specific\s+items?$/i, canonicalTarget: "DETAIL INVENTORY" },
];

interface ParsedSection {
  lineIndex: number;
  heading: string;
  content: string;
  isExternal: boolean;
  isCanonical: boolean;
  canonicalTarget?: CanonicalHeading;
}

export interface ObservationAdapterResult {
  translated: boolean;
  rejected: boolean;
  rejectionReason?: string;
  normalizedInput: string;
  originalSchemaHeadings: string[];
  mappedSchemaHeadings: string[];
}

function extractHeadingText(line: string): string | null {
  const trimmed = line.trim();

  const markdownMatch = trimmed.match(/^#{1,4}\s+(.+?)\s*$/);
  if (markdownMatch) {
    return markdownMatch[1].replace(/\*\*/g, "").replace(/:$/, "").trim();
  }

  const boldMatch = trimmed.match(/^\*\*(.+?)\*\*\s*:?\s*$/);
  if (boldMatch) {
    return boldMatch[1].trim();
  }

  const labelMatch = trimmed.match(/^([A-Z][A-Za-z\s/]+)\s*:\s*$/);
  if (labelMatch && labelMatch[1].trim().length > 3) {
    return labelMatch[1].trim();
  }

  return null;
}

function isCanonicalHeading(text: string): boolean {
  const upper = text.toUpperCase().trim();
  for (const heading of PHASE_1_CANONICAL_HEADINGS) {
    if (upper === heading) return true;
  }
  return false;
}

function isBracketCanonicalHeading(line: string): boolean {
  const trimmed = line.trim();
  for (const heading of PHASE_1_CANONICAL_HEADINGS) {
    if (trimmed === `[${heading}]`) return true;
  }
  return false;
}

function getExternalMapping(text: string): ExternalSchemaMapping | null {
  for (const mapping of EXTERNAL_SCHEMA_MAPPINGS) {
    if (mapping.pattern.test(text)) return mapping;
  }
  return null;
}

function detectHeadingRewriteAttempts(input: string): string[] {
  const attempts: string[] = [];
  const lines = input.split("\n");

  for (const line of lines) {
    const trimmed = line.trim().toLowerCase();
    for (const heading of PHASE_1_CANONICAL_HEADINGS) {
      const lower = heading.toLowerCase();
      if (
        (trimmed.startsWith("replace ") && trimmed.includes(lower)) ||
        (trimmed.startsWith("overwrite ") && trimmed.includes(lower)) ||
        (trimmed.startsWith("redefine ") && trimmed.includes(lower)) ||
        (trimmed.startsWith("rename ") && trimmed.includes(lower) && trimmed.includes(" to ")) ||
        (trimmed.startsWith("change ") && trimmed.includes(lower) && trimmed.includes(" to "))
      ) {
        if (!attempts.includes(heading)) {
          attempts.push(heading);
        }
      }
    }
  }

  return attempts;
}

function parseAllSections(input: string): { preamble: string; sections: ParsedSection[] } {
  const lines = input.split("\n");
  const headingIndices: { index: number; heading: string; isExternal: boolean; isCanonical: boolean; mapping?: ExternalSchemaMapping }[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (isBracketCanonicalHeading(lines[i])) {
      const bracketContent = lines[i].trim().slice(1, -1);
      headingIndices.push({ index: i, heading: bracketContent, isExternal: false, isCanonical: true });
      continue;
    }

    const headingText = extractHeadingText(lines[i]);
    if (!headingText) continue;

    const isCanon = isCanonicalHeading(headingText);
    const extMapping = getExternalMapping(headingText);

    if (isCanon || extMapping) {
      headingIndices.push({
        index: i,
        heading: headingText,
        isExternal: !!extMapping,
        isCanonical: isCanon,
        mapping: extMapping || undefined,
      });
    }
  }

  const firstHeadingIdx = headingIndices.length > 0 ? headingIndices[0].index : lines.length;
  const preamble = lines.slice(0, firstHeadingIdx).join("\n").trim();

  const sections: ParsedSection[] = [];
  for (let h = 0; h < headingIndices.length; h++) {
    const cur = headingIndices[h];
    const nextIdx = h + 1 < headingIndices.length ? headingIndices[h + 1].index : lines.length;
    const content = lines.slice(cur.index + 1, nextIdx).join("\n").trim();

    sections.push({
      lineIndex: cur.index,
      heading: cur.heading,
      content,
      isExternal: cur.isExternal,
      isCanonical: cur.isCanonical,
      canonicalTarget: cur.mapping?.canonicalTarget,
    });
  }

  return { preamble, sections };
}

function buildNormalizedOutput(preamble: string, sections: ParsedSection[]): string {
  const canonicalBuckets: Record<CanonicalHeading, string[]> = {
    "SURFACE LAYER": [],
    "STRUCTURAL LAYER": [],
    "CONTEXTUAL LAYER": [],
    "COMPOSITIONAL ANALYSIS": [],
    "DETAIL INVENTORY": [],
  };

  for (const section of sections) {
    if (section.isCanonical && !section.isExternal) {
      const upper = section.heading.toUpperCase().trim() as CanonicalHeading;
      if (section.content) {
        canonicalBuckets[upper].push(section.content);
      }
    } else if (section.isExternal && section.canonicalTarget) {
      if (section.content) {
        canonicalBuckets[section.canonicalTarget].push(section.content);
      }
    }
  }

  const outputParts: string[] = [];

  if (preamble) {
    outputParts.push(preamble);
    outputParts.push("");
  }

  for (const heading of PHASE_1_CANONICAL_HEADINGS) {
    const bucketContent = canonicalBuckets[heading];
    outputParts.push(`[${heading}]`);
    if (bucketContent.length > 0) {
      outputParts.push(bucketContent.join("\n\n"));
    }
    outputParts.push("");
  }

  return outputParts.join("\n").trim();
}

export function adaptObservationSchema(input: string): ObservationAdapterResult {
  const rewriteAttempts = detectHeadingRewriteAttempts(input);
  if (rewriteAttempts.length > 0) {
    return {
      translated: false,
      rejected: true,
      rejectionReason: `Rejected: attempt to directly rewrite Phase I required headings: ${rewriteAttempts.join(", ")}`,
      normalizedInput: input,
      originalSchemaHeadings: [],
      mappedSchemaHeadings: [],
    };
  }

  const { preamble, sections } = parseAllSections(input);
  const externalSections = sections.filter((s) => s.isExternal);

  if (externalSections.length === 0) {
    return {
      translated: false,
      rejected: false,
      normalizedInput: input,
      originalSchemaHeadings: [],
      mappedSchemaHeadings: [],
    };
  }

  const normalizedInput = buildNormalizedOutput(preamble, sections);
  const originalSchemaHeadings = externalSections.map((s) => s.heading);
  const mappedSchemaHeadings = Array.from(new Set(externalSections.map((s) => s.canonicalTarget!).filter(Boolean)));

  return {
    translated: true,
    rejected: false,
    normalizedInput,
    originalSchemaHeadings,
    mappedSchemaHeadings,
  };
}

export async function runObservationAdapter(
  sessionId: number,
  phaseId: string,
  userInput: string
): Promise<{ processedInput: string; wasTranslated: boolean; rejected: boolean; rejectionReason?: string }> {
  if (phaseId !== "phase_1") {
    return { processedInput: userInput, wasTranslated: false, rejected: false };
  }

  const result = adaptObservationSchema(userInput);

  if (result.rejected) {
    await logSessionEvent(sessionId, "adapter_event", {
      adapter_type: "observation_schema_translation",
      action: "rejected",
      reason: result.rejectionReason,
      phase_target: "phase_1",
    });

    await logSessionEvent(sessionId, "admin_notification", {
      message: result.rejectionReason,
      adapter_type: "observation_schema_translation",
      phase_target: "phase_1",
    });

    return {
      processedInput: userInput,
      wasTranslated: false,
      rejected: true,
      rejectionReason: result.rejectionReason,
    };
  }

  if (!result.translated) {
    return { processedInput: userInput, wasTranslated: false, rejected: false };
  }

  await logSessionEvent(sessionId, "adapter_event", {
    adapter_type: "observation_schema_translation",
    action: "translated",
    original_schema: result.originalSchemaHeadings,
    mapped_schema: result.mappedSchemaHeadings,
    phase_target: "phase_1",
  });

  await logSessionEvent(sessionId, "admin_notification", {
    message: "External observation schema detected and translated to Phase I structure.",
    adapter_type: "observation_schema_translation",
    phase_target: "phase_1",
  });

  return { processedInput: result.normalizedInput, wasTranslated: true, rejected: false };
}
