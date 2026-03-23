import type { ModelMessage } from "./providers";

export class ProtocolLeakageError extends Error {
  constructor(
    public readonly violation: string,
    public readonly matchedContent: string,
    public readonly messageRole: string
  ) {
    super(`Protocol isolation violation: "${violation}" detected in outgoing ${messageRole} prompt`);
    this.name = "ProtocolLeakageError";
  }
}

interface LeakPattern {
  description: string;
  regex: RegExp;
}

const PROTOCOL_LEAK_PATTERNS: LeakPattern[] = [
  // Protocol branding and identity
  { description: "Protocol name: URBAN WOLF", regex: /urban wolf/i },
  { description: "Protocol name: RESONANCE PROTOCOL", regex: /resonance protocol/i },
  { description: "Runtime engine identifier", regex: /resonance runtime/i },
  { description: "Runtime engine identifier", regex: /enforcement engine/i },
  { description: "Enforcement active marker", regex: /enforcement active/i },

  // Section 0 enforcement terminology
  { description: "Section 0 enforcement reference", regex: /section\s*0\b/i },
  { description: "Structural deviation tolerance phrase", regex: /structural deviation tolerance/i },

  // Phase ID patterns from protocol JSON (e.g. phase_01_title_analysis, phase_1)
  { description: "Protocol phase ID pattern", regex: /\bphase_\d+\b/i },

  // Roman numeral phase references (Phase I through Phase XXX)
  { description: "Roman numeral phase reference", regex: /\bphase\s+(X{0,2}(?:IX|IV|V?I{1,3}|V)|X{1,3})\b/i },

  // Internal phase prompt labels
  { description: "Phase ID prompt label", regex: /\bPHASE ID\s*:/i },
  { description: "Begin phase execution directive", regex: /BEGIN PHASE EXECUTION/i },
  { description: "Forbidden patterns prompt label", regex: /FORBIDDEN PATTERNS.*DO NOT USE/i },

  // Internal property names from protocol schema
  { description: "Protocol schema property: retryLimit", regex: /\bretryLimit\b/ },
  { description: "Protocol schema property: forbiddenPatterns", regex: /\bforbiddenPatterns\b/ },
  { description: "Protocol schema property: requiredHeadings", regex: /\brequiredHeadings\b/ },
  { description: "Protocol schema property: requiredOutputs", regex: /\brequiredOutputs\b/ },
  { description: "Protocol schema property: requiredInputs", regex: /\brequiredInputs\b/ },
  { description: "Protocol schema property: phaseDefinition", regex: /\bphaseDefinition\b/ },
  { description: "Protocol schema property: validators", regex: /"validators"\s*:/ },
  { description: "Protocol schema property: retryLimit (JSON)", regex: /"retryLimit"\s*:/ },
  { description: "Protocol schema property: forbiddenPatterns (JSON)", regex: /"forbiddenPatterns"\s*:/ },

  // Hardlock terminology
  { description: "Hardlock internal term", regex: /\bhardlock\b/i },
  { description: "Hardlock directive", regex: /HARDLOCK:/i },

  // Validator rule IDs
  { description: "Internal validator rule ID: heading_validator", regex: /\bheading_validator\b/i },
  { description: "Internal validator rule ID: forbidden_pattern_validator", regex: /\bforbidden_pattern_validator\b/i },
  { description: "Internal validator rule ID: completeness_validator", regex: /\bcompleteness_validator\b/i },
  { description: "Internal validator rule ID: no_symbolic_validator", regex: /\bno_symbolic_validator\b/i },
  { description: "Internal validator rule ID: symbolic_completeness_validator", regex: /\bsymbolic_completeness_validator\b/i },
  { description: "Internal validator rule ID: legal_tier_validator", regex: /\blegal_tier_validator\b/i },
  { description: "Internal validator rule ID: copy_completeness_validator", regex: /\bcopy_completeness_validator\b/i },
  { description: "Internal validator rule ID: traffic_simulation_validator", regex: /\btraffic_simulation_validator\b/i },
  { description: "Internal validator rule ID: affiliate_completeness_validator", regex: /\baffiliate_completeness_validator\b/i },
  { description: "Internal validator rule ID: seo_completeness_validator", regex: /\bseo_completeness_validator\b/i },
  { description: "Internal validator rule ID: frdr_section_validator", regex: /\bfrdr_section_validator\b/i },

  // Protocol file and path references
  { description: "Protocol JSON file reference", regex: /protocol\.phases\.json/i },
  { description: "Protocol generated directory path", regex: /protocol\/generated/i },
  { description: "Runtime file path reference", regex: /server\/lib\/runtime\//i },

  // Retry logic exposure
  { description: "Retry limit internal term", regex: /\bretry limit\b.*exhausted/i },
  { description: "CORRECTION REQUIRED phrase (retry leak)", regex: /CORRECTION REQUIRED for Phase/i },

  // Internal engine identifiers
  { description: "Internal engine identifier: ECPE", regex: /\bECPE\b/ },
  { description: "Internal engine identifier: ECRE", regex: /\bECRE\b/ },

  // Cold load terminology
  { description: "Cold load internal term", regex: /\bcold load\b/i },
  { description: "Cold load analysis term", regex: /\bcold load analysis\b/i },

  // Protocol infrastructure process names (not used in user-facing analysis output)
  { description: "Protocol process: symbolic transformation defense", regex: /\bsymbolic transformation defense\b/i },
  { description: "Protocol process: symbolic alignment enforcement", regex: /\bsymbolic alignment enforcement\b/i },
  { description: "Protocol process: behavioral resonance synthesis", regex: /\bbehavioral resonance synthesis\b/i },
];

function extractTextContent(content: ModelMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter(b => b.type === "text")
    .map(b => (b as { type: "text"; text: string }).text)
    .join("\n");
}

export function inspectOutgoingPrompt(messages: ModelMessage[]): void {
  for (const message of messages) {
    if (message.role === "user") continue;
    const text = extractTextContent(message.content);
    for (const pattern of PROTOCOL_LEAK_PATTERNS) {
      if (pattern.regex.test(text)) {
        const match = text.match(pattern.regex);
        throw new ProtocolLeakageError(
          pattern.description,
          match ? match[0] : "(matched)",
          message.role
        );
      }
    }
  }
}
