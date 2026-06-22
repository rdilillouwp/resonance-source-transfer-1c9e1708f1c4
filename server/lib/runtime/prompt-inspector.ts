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
  { description: "Protocol name: URBAN WOLF", regex: /urban wolf/i },
  { description: "Protocol name: RESONANCE PROTOCOL", regex: /resonance protocol/i },
  { description: "Runtime engine identifier", regex: /resonance runtime/i },
  { description: "Runtime engine identifier", regex: /enforcement engine/i },
  { description: "Enforcement active marker", regex: /enforcement active/i },

  { description: "Section 0 enforcement reference", regex: /section\s*0\b/i },
  { description: "Structural deviation tolerance phrase", regex: /structural deviation tolerance/i },

  { description: "Protocol phase ID pattern", regex: /\bphase_\d+\b/i },
  { description: "Roman numeral phase reference", regex: /\bphase\s+(X{0,2}(?:IX|IV|V?I{1,3}|V)|X{1,3})\b/i },

  { description: "Phase ID prompt label", regex: /\bPHASE ID\s*:/i },
  { description: "Begin phase execution directive", regex: /BEGIN PHASE EXECUTION/i },
  { description: "Forbidden patterns prompt label", regex: /FORBIDDEN PATTERNS.*DO NOT USE/i },

  { description: "Protocol schema property: retryLimit", regex: /\bretryLimit\b/ },
  { description: "Protocol schema property: forbiddenPatterns", regex: /\bforbiddenPatterns\b/ },
  { description: "Protocol schema property: requiredHeadings", regex: /\brequiredHeadings\b/ },
  { description: "Protocol schema property: requiredOutputs", regex: /\brequiredOutputs\b/ },
  { description: "Protocol schema property: requiredInputs", regex: /\brequiredInputs\b/ },
  { description: "Protocol schema property: phaseDefinition", regex: /\bphaseDefinition\b/ },
  { description: "Protocol schema property: validators", regex: /"validators"\s*:/ },
  { description: "Protocol schema property: retryLimit (JSON)", regex: /"retryLimit"\s*:/ },
  { description: "Protocol schema property: forbiddenPatterns (JSON)", regex: /"forbiddenPatterns"\s*:/ },

  { description: "Hardlock internal term", regex: /\bhardlock\b/i },
  { description: "Hardlock directive", regex: /HARDLOCK:/i },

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

  { description: "Protocol JSON file reference", regex: /protocol\.phases\.json/i },
  { description: "Protocol generated directory path", regex: /protocol\/generated/i },
  { description: "Runtime file path reference", regex: /server\/lib\/runtime\//i },

  { description: "Retry limit internal term", regex: /\bretry limit\b.*exhausted/i },
  { description: "CORRECTION REQUIRED phrase (retry leak)", regex: /CORRECTION REQUIRED for Phase/i },

  { description: "Internal engine identifier: ECPE", regex: /\bECPE\b/ },
  { description: "Internal engine identifier: ECRE", regex: /\bECRE\b/ },

  { description: "Cold load internal term", regex: /\bcold load\b/i },
  { description: "Cold load analysis term", regex: /\bcold load analysis\b/i },

  { description: "Protocol process: symbolic transformation defense", regex: /\bsymbolic transformation defense\b/i },
  { description: "Protocol process: symbolic alignment enforcement", regex: /\bsymbolic alignment enforcement\b/i },
  { description: "Protocol process: behavioral resonance synthesis", regex: /\bbehavioral resonance synthesis\b/i },

  { description: "Subsystem: finalization gate", regex: /\bfinalization[\s-]?gate\b/i },
  { description: "Subsystem: spine generator", regex: /\bspine[\s-]?generator\b/i },
  { description: "Subsystem: corruption detector", regex: /\bcorruption[\s-]?detector\b/i },
  { description: "Subsystem: prompt inspector", regex: /\bprompt[- ]inspector\b/i },
  { description: "Subsystem: phase controller", regex: /\bphase[\s-]?controller\b/i },
  { description: "Subsystem: quality gate", regex: /\bquality[\s-]?gate\b/i },
  { description: "Subsystem: synthesis correction", regex: /\bsynthesis[- ]correction\b/i },
  { description: "Subsystem: decision serializer", regex: /\bdecision[- ]serializer\b/i },
  { description: "Subsystem: runtime spine", regex: /\bruntime[\s-]?spine\b/i },
  { description: "Subsystem: coherence check", regex: /\bcoherence[- ]check\b/i },

  { description: "Internal component: execution-governor", regex: /\bexecution[\s-]?governor\b/i },
  { description: "Internal component: sufficiency-gate", regex: /\bsufficiency[\s-]?gate\b/i },
  { description: "Internal component: constraint-selection-engine", regex: /\bconstraint[\s-]?selection[\s-]?engine\b/i },
  { description: "Internal component: synthesis-correction-layer", regex: /\bsynthesis[\s-]?correction[\s-]?layer\b/i },
  { description: "Internal component: decision-route-authority", regex: /\bdecision[\s-]?route[\s-]?authority\b/i },
  { description: "Internal component: inevitability-evaluator", regex: /\binevitability[\s-]?evaluator\b/i },
  { description: "Internal component: evidence-credibility", regex: /\bevidence[\s-]?credibility[\s-]?gate\b/i },
  { description: "Internal component: session-tracker", regex: /\bsession[\s-]?tracker\b/i },
  { description: "Internal component: hardlock-manager", regex: /\bhardlock[\s-]?manager\b/i },

  { description: "Internal term: atomicFinalizeSession", regex: /\batomicFinalizeSession\b/ },
  { description: "Internal term: markSessionFailed", regex: /\bmarkSessionFailed\b/ },
  { description: "Internal term: phaseExecution", regex: /\bphaseExecution\b/ },
  { description: "Internal term: adaptiveIntelligence", regex: /\badaptiveIntelligence\b/ },
  { description: "Internal term: publicDecisionOutput", regex: /\bpublicDecisionOutput\b/ },
  { description: "Internal term: synthesizedOutput", regex: /\bsynthesizedOutput\b/ },
  { description: "Internal term: runIntegrity", regex: /\brunIntegrity\b/ },
  { description: "Internal term: entityOverlapScore", regex: /\bentityOverlapScore\b/ },
  { description: "Internal term: outputStatus", regex: /\boutputStatus\b/ },
  { description: "Internal term: finalStatus", regex: /\bfinalStatus\b/ },
  { description: "Internal term: failureReason field", regex: /\bfailureReason\b/ },
  { description: "Internal term: runtime-spine", regex: /\bruntime[\s-]?spine\b/i },
  { description: "Internal term: finalization-gate", regex: /\bfinalization[\s-]?gate\b/i },
  { description: "Internal term: semantic-verifier", regex: /\bsemantic[\s-]?verifier\b/i },
  { description: "Internal term: coherence_score", regex: /\bcoherence_score\b/i },
  { description: "Internal term: grounding_score", regex: /\bgrounding_score\b/i },
  { description: "Internal term: State Transition Log", regex: /\bstate transition log\b/i },
  { description: "Internal term: Audit Log Entry", regex: /\baudit log entry\b/i },
  { description: "Internal term: governor tier", regex: /\bgovernor[\s-]?tier\b/i },
  { description: "Internal term: progressive decision state", regex: /\bprogressive[\s-]?decision[\s-]?state\b/i },

  { description: "Internal hypothesis label (psych engine)", regex: /\[HYPOTHESIS\s*[-—]\s*(?:status|family|confidence|priority)\s*:/i },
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
