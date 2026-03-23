import type { AnalysisTypeSelection } from "./types";
import { getDomainHeadings } from "./specialized-prompts";

const TONE_CODE_MAP: Record<string, string> = {
  "rage": "R1",
  "anger": "R1",
  "fury": "R1",
  "wrath": "R1",
  "defiance": "R2",
  "rebellion": "R2",
  "resistance": "R2",
  "protest": "R2",
  "longing": "R3",
  "yearning": "R3",
  "desire": "R3",
  "pining": "R3",
  "grief": "R4",
  "sorrow": "R4",
  "mourning": "R4",
  "loss": "R4",
  "rage-as-performance": "R5",
  "performative rage": "R5",
  "theatrical anger": "R5",
  "seduction": "R6",
  "eroticism": "R6",
  "sensuality": "R6",
  "intimacy": "R6",
  "tenderness": "R7",
  "gentleness": "R7",
  "softness": "R7",
  "vulnerability": "R7",
  "dissociation": "R8",
  "numbness": "R8",
  "detachment": "R8",
  "withdrawal": "R8",
  "euphoria": "R5",
  "triumph": "R5",
  "power": "R5",
};

const TIER_CODE_MAP: Record<string, string> = {
  "survivor": "T1",
  "wounded": "T1",
  "resilient": "T1",
  "endurer": "T1",
  "performer": "T2",
  "mask": "T2",
  "projected self": "T2",
  "public self": "T2",
  "protector": "T3",
  "guardian": "T3",
  "shield": "T3",
  "defender": "T3",
  "architect": "T4",
  "builder": "T4",
  "designer": "T4",
  "constructor": "T4",
  "vessel": "T5",
  "channel": "T5",
  "conduit": "T5",
  "carrier": "T5",
};

const ARCHETYPE_CODE_MAP: Record<string, string> = {
  "rebuilder": "A1",
  "phoenix": "A1",
  "transformer": "A1",
  "witness": "A2",
  "observer": "A2",
  "seer": "A2",
  "warrior": "A3",
  "fighter": "A3",
  "combatant": "A3",
  "sage": "A4",
  "wise one": "A4",
  "mentor": "A4",
  "rebel": "A5",
  "outcast": "A5",
  "outsider": "A5",
  "creator": "A6",
  "artist": "A6",
  "maker": "A6",
};

interface MappingResult {
  mappedOutput: string;
  toneCodes: string[];
  tierCodes: string[];
  archetypeCodes: string[];
  mappingNotes: string[];
}

export function mapShieldedResponse(
  rawOutput: string,
  phaseId: string,
  analysisType?: AnalysisTypeSelection
): MappingResult {
  const toneCodes: string[] = [];
  const tierCodes: string[] = [];
  const archetypeCodes: string[] = [];
  const mappingNotes: string[] = [];

  let mappedOutput = rawOutput;

  mappedOutput = injectToneCodes(mappedOutput, toneCodes, mappingNotes);
  mappedOutput = injectTierCodes(mappedOutput, tierCodes, mappingNotes);
  mappedOutput = injectArchetypeCodes(mappedOutput, archetypeCodes, mappingNotes);

  mappedOutput = applyCanonicalHeadingRemap(mappedOutput, phaseId);

  if (analysisType && analysisType.categoryId !== "full-protocol") {
    mappedOutput = applyDomainHeadingMapping(mappedOutput, phaseId, analysisType.categoryId);
  }

  return {
    mappedOutput,
    toneCodes,
    tierCodes,
    archetypeCodes,
    mappingNotes,
  };
}

function injectToneCodes(text: string, codes: string[], notes: string[]): string {
  const lines = text.split("\n");
  const result: string[] = [];

  for (const line of lines) {
    let processedLine = line;
    const lower = line.toLowerCase();

    for (const [keyword, code] of Object.entries(TONE_CODE_MAP)) {
      if (lower.includes(keyword) && !codes.includes(code)) {
        const alreadyHasCode = /\b[RR]\d\b/.test(line);
        if (!alreadyHasCode) {
          const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(`\\b(${escapedKeyword})\\b`, "i");
          const match = processedLine.match(pattern);
          if (match) {
            processedLine = processedLine.replace(pattern, `${code} – $1`);
            codes.push(code);
            notes.push(`Mapped "${keyword}" → ${code}`);
            break;
          }
        }
      }
    }

    result.push(processedLine);
  }

  return result.join("\n");
}

function injectTierCodes(text: string, codes: string[], notes: string[]): string {
  const lines = text.split("\n");
  const result: string[] = [];

  for (const line of lines) {
    let processedLine = line;
    const lower = line.toLowerCase();

    for (const [keyword, code] of Object.entries(TIER_CODE_MAP)) {
      if (lower.includes(keyword) && !codes.includes(code)) {
        const alreadyHasCode = /\bT\d\b/.test(line);
        if (!alreadyHasCode) {
          const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(`\\b(${escapedKeyword})\\b`, "i");
          const match = processedLine.match(pattern);
          if (match) {
            processedLine = processedLine.replace(pattern, `${code} – $1`);
            codes.push(code);
            notes.push(`Mapped "${keyword}" → ${code}`);
            break;
          }
        }
      }
    }

    result.push(processedLine);
  }

  return result.join("\n");
}

function injectArchetypeCodes(text: string, codes: string[], notes: string[]): string {
  const lines = text.split("\n");
  const result: string[] = [];

  for (const line of lines) {
    let processedLine = line;
    const lower = line.toLowerCase();

    for (const [keyword, code] of Object.entries(ARCHETYPE_CODE_MAP)) {
      if (lower.includes(keyword) && !codes.includes(code)) {
        const alreadyHasCode = /\bA\d\b/.test(line);
        if (!alreadyHasCode) {
          const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(`\\b(${escapedKeyword})\\b`, "i");
          const match = processedLine.match(pattern);
          if (match) {
            processedLine = processedLine.replace(pattern, `${code} – $1`);
            codes.push(code);
            notes.push(`Mapped "${keyword}" → ${code}`);
            break;
          }
        }
      }
    }

    result.push(processedLine);
  }

  return result.join("\n");
}

const SHIELDED_TO_CANONICAL_HEADINGS: Record<string, Array<[string, string]>> = {
  phase_1: [
    ["CONTENT INVENTORY", "SURFACE LAYER"],
  ],
  phase_2: [
    ["PATTERN ANALYSIS", "IRONY AND CONTRADICTION"],
    ["CROSS-PATTERN CLUSTERS", "IDENTITY SUBTEXT"],
  ],
  phase_3: [
    ["EMOTIONAL LABELS", "PRIMARY TONE"],
    ["MACRO EMOTIONAL PATTERN", "EMOTIONAL ARC"],
  ],
  phase_4: [
    ["SIGNAL TABLE", "LEGAL TIER"],
    ["CORE TENSION", "RISK SCORE"],
  ],
  phase_5: [
    ["PERSONA LAYERS", "VALIDATION SUMMARY"],
    ["PERSONA SYNTHESIS", "PHASE INTEGRITY"],
  ],
  phase_6: [
    ["PRIMARY PROFILE", "IDENTITY TIER"],
    ["SECONDARY PROFILE", "IDENTITY SIGNALS"],
    ["DEFENSE TABLE", "VOICE CONSTRAINTS"],
    ["COMPOSITE SYMBOL", "ALIGNMENT MAP"],
  ],
  phase_7: [
    ["CAPABILITY FACTORS", "PRIMARY DESCRIPTION"],
    ["RESISTANCE PATTERNS", "TITLE SUGGESTIONS"],
    ["BEHAVIORAL LOOP", "COPY VARIANT A"],
    ["CAUTION FLAGS", "COPY VARIANT B"],
  ],
  phase_12: [
    ["ENGAGEMENT PREDICTIONS", "RESONANCE PREDICTIONS"],
  ],
  phase_15: [
    ["INITIAL LISTING STRATEGY", "COLD LISTING STRATEGY"],
  ],
  psych_1: [
    ["CONTENT INVENTORY", "LITERAL OBSERVATION LOCK"],
  ],
  psych_2: [
    ["PATTERN ANALYSIS", "SYMBOLIC PARSING"],
    ["CROSS-PATTERN CLUSTERS", "STACKED SYMBOLS"],
  ],
  psych_3: [
    ["EMOTIONAL LABELS", "EMOTIONAL TONE MAPPING"],
    ["MACRO EMOTIONAL PATTERN", "EMOTIONAL SHAPE"],
  ],
  psych_4: [
    ["SIGNAL TABLE", "TRAUMA SIGNAL RECONSTRUCTION"],
    ["CORE TENSION", "CENTRAL EMOTIONAL PARADOX"],
  ],
  psych_5: [
    ["PERSONA LAYERS", "IDENTITY TIERING"],
    ["PERSONA SYNTHESIS", "IDENTITY MAP"],
  ],
  psych_6: [
    ["PRIMARY PROFILE", "PRIMARY RESONANCE ARCHETYPE"],
    ["SECONDARY PROFILE", "SECONDARY RESONANCE ARCHETYPE"],
    ["DEFENSE TABLE", "RESISTANCE MAP"],
    ["COMPOSITE SYMBOL", "SYMBOLIC CORE"],
  ],
  psych_7: [
    ["CAPABILITY FACTORS", "READINESS FACTORS"],
    ["RESISTANCE PATTERNS", "RESISTANCE VECTORS"],
    ["BEHAVIORAL LOOP", "TRAUMA LOOP RECONSTRUCTION"],
    ["CAUTION FLAGS", "THERAPY RED FLAGS"],
  ],
  psych_8: [
    ["CHRONOLOGICAL SEQUENCE", "TRAUMA SEQUENCE"],
    ["STABILITY SYSTEM", "STABILIZATION STRATEGY"],
    ["UNRESOLVED MATERIAL", "UNPROCESSED MATERIAL"],
  ],
  psych_9: [
    ["PARTNER STRUCTURE", "IDEAL PARTNER STRUCTURE"],
    ["ATTACHMENT MAP", "ATTACHMENT INDICATORS"],
    ["INTIMACY TENSION", "RELATIONSHIP PARADOX"],
    ["INTIMACY LAYERS", "INTIMACY ARCHITECTURE"],
  ],
  psych_10: [
    ["INNER SELF", "CORE SELF"],
    ["OUTER PRESENTATION", "MASK"],
    ["UNSPOKEN VOICE", "HIDDEN VOICE"],
    ["GROWTH PATHS", "HEALING PATHWAYS"],
    ["SYMBOLIC PRACTICES", "RITUAL REPAIR"],
    ["UNIFIED PORTRAIT", "FINAL PROFILE"],
  ],
};

function applyCanonicalHeadingRemap(text: string, phaseId: string): string {
  const mappings = SHIELDED_TO_CANONICAL_HEADINGS[phaseId];
  if (!mappings || mappings.length === 0) return text;

  let result = text;
  for (const [shieldedHeading, canonicalHeading] of mappings) {
    if (shieldedHeading === canonicalHeading) continue;
    const pattern = new RegExp(`^(#{0,3}\\s*)${escapeRegex(shieldedHeading)}\\s*$`, "gmi");
    result = result.replace(pattern, `$1${canonicalHeading}`);
  }

  for (let i = 0; i < mappings.length; i++) {
    const sectionLabel = `Section ${i + 1}`;
    const canonicalHeading = mappings[i][1];
    const pattern = new RegExp(`^(#{0,3}\\s*)${escapeRegex(sectionLabel)}\\s*$`, "gmi");
    result = result.replace(pattern, `$1${canonicalHeading}`);
  }

  return result;
}

function applyDomainHeadingMapping(text: string, phaseId: string, categoryId: string): string {
  const genericHeadings = getGenericHeadings(phaseId);
  if (genericHeadings.length === 0) return text;

  const domainHeadings = getDomainHeadings(categoryId, phaseId, genericHeadings);

  let result = text;
  for (let i = 0; i < genericHeadings.length; i++) {
    if (genericHeadings[i] !== domainHeadings[i]) {
      const pattern = new RegExp(`^(#{0,3}\\s*)${escapeRegex(genericHeadings[i])}\\s*$`, "gmi");
      result = result.replace(pattern, `$1${domainHeadings[i]}`);
    }
  }

  return result;
}

function getGenericHeadings(phaseId: string): string[] {
  const headingMap: Record<string, string[]> = {
    phase_2: ["IRONY AND CONTRADICTION", "NOSTALGIA AND MEMORY", "IDENTITY SUBTEXT", "PROTEST AND DEFIANCE", "METAPHORICAL CONTENT", "EMOTIONAL PROJECTION"],
    phase_3: ["PRIMARY TONE", "SECONDARY TONES", "EMOTIONAL ARC", "RESONANCE FREQUENCY", "AUDIENCE PROFILE"],
    phase_4: ["LEGAL TIER", "RISK SCORE", "PROTECTED EXPRESSION", "TRANSFORMATION DEFENSES", "PLATFORM SURVIVABILITY"],
    phase_6: ["IDENTITY TIER", "IDENTITY SIGNALS", "VOICE CONSTRAINTS", "ALIGNMENT MAP", "REPRESENTATION AUDIT"],
    phase_7: ["PRIMARY DESCRIPTION", "TITLE SUGGESTIONS", "COPY VARIANT A", "COPY VARIANT B", "COPY VARIANT C", "TAGLINES"],
    phase_12: ["MARKETING VOICE", "AUDIENCE SEGMENTS", "PLATFORM TONE VARIANTS", "RESONANCE PREDICTIONS"],
    phase_15: ["SUPPRESSION RISK SCORE", "PLATFORM RISK MAP", "COLD LISTING STRATEGY", "SUPPRESSION OVERRIDES"],
    phase_17: ["EMOTIONAL DEFENSES", "IDENTITY PROTECTION", "REPRESENTATION SAFETY"],
  };
  return headingMap[phaseId] || [];
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
