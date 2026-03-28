export interface UserInstructionFlags {
  noOptions: boolean;
  noHedging: boolean;
  directOnly: boolean;
  shortAnswerPreferred: boolean;
  hiddenCognitionRequired: boolean;
}

export interface Assumption {
  id: string;
  text: string;
  type: "financial" | "behavioral" | "market" | "operational" | "psychological" | "legal" | "time";
  confidence: "high" | "medium" | "low";
  status: "holding" | "degrading" | "broken";
  critical: boolean;
}

export interface DecisionState {
  sessionId: number;
  inputType: "decision" | "factual" | "symbolic" | "psych" | "mixed";
  decisionMode: "binary" | "advisory" | "exploratory";
  userInstructionFlags: UserInstructionFlags;

  finalDecision: string | null;
  rejectedAlternative: string | null;
  dominantConstraint: string | null;
  activeConstraints: string[];
  resolvedConstraints: string[];
  primaryRisk: string | null;

  assumptionStatus: {
    assumptions: Assumption[];
  };

  stability: {
    confidenceScore: number | null;
    stabilityVerdict: "stable" | "conditional" | "unstable" | null;
    volatilityLevel: "low" | "medium" | "high" | null;
    reversalThreshold: string | null;
    contradictionCount: number;
  };

  pressure: {
    pressureVerdict: "resilient" | "strained" | "fragile" | null;
    resilienceScore: number | null;
    criticalFailureMode: string | null;
    breakpoint: string | null;
  };

  execution: {
    executionObjective: string | null;
    criticalActions: string[];
    commitmentVerdict: "executable" | "conditional" | "non_executable" | null;
    executionReadinessScore: number | null;
    doThisNow: string | null;
    doThisNext: string | null;
    doNotDo: string | null;
    checkpoint: string | null;
  };

  monitoring: {
    decisionStatus: "valid" | "degraded" | "invalid" | null;
    requiredAction: "continue" | "adjust" | "re_evaluate" | null;
    timeSensitivity: "low" | "medium" | "high" | null;
    systemState: "stable" | "drifting" | "critical" | null;
    liveSignals: string[];
    alertConditions: string[];
    nextCheckpoint: string | null;
  };

  authority: {
    decisionLocked: boolean;
    lockPhase: string | null;
    overrideTriggered: boolean;
    overrideReason: string | null;
    overrideSourcePhase: string | null;
  };

  metadata: {
    routeProfile: string | null;
    phasesExecuted: number;
    phasesBlocked: number;
    repairsApplied: string[];
    hiddenCognitionStored: boolean;
    publicDeliveryGenerated: boolean;
  };

  overrideAuditTrail: OverrideAuditEntry[];
}

export interface OverrideAuditEntry {
  previousDecision: string;
  newDecision: string;
  sourcePhase: string;
  reason: string;
  triggeringCondition: string;
  timestamp: string;
}

export type AuthorityTier = 1 | 2 | 3;

const TIER_1_FIELDS: (keyof DecisionState)[] = [
  "finalDecision", "primaryRisk", "dominantConstraint",
];

const TIER_1_NESTED_FIELDS = [
  "stability.reversalThreshold",
  "execution.commitmentVerdict",
  "monitoring.requiredAction",
] as const;

export function getAuthorityTier(phaseId: string): AuthorityTier {
  const tier1Phases = [
    "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
    "phase_6", "phase_7", "phase_8", "phase_9", "phase_10",
    "phase_11", "phase_12", "phase_13", "phase_14", "phase_15", "phase_16",
  ];
  const tier2Phases = [
    "phase_17", "phase_18", "phase_19", "phase_20",
  ];
  if (tier1Phases.includes(phaseId)) return 1;
  if (tier2Phases.includes(phaseId)) return 2;
  return 3;
}

export function isGoverningField(field: string): boolean {
  const governing = [
    "finalDecision", "primaryRisk", "dominantConstraint",
    "stability.reversalThreshold", "execution.commitmentVerdict",
    "monitoring.requiredAction",
  ];
  return governing.includes(field);
}

export function extractInstructionFlags(userInput: string): UserInstructionFlags {
  const lower = userInput.toLowerCase();
  return {
    noOptions: /\bno\s+options\b|\bdon['']?t\s+(give|show|list)\s+(me\s+)?options\b|\bone\s+answer\b|\bsingle\s+answer\b/i.test(lower),
    noHedging: /\bno\s+hedging\b|\bdon['']?t\s+hedge\b|\bno\s+"it\s+depends"\b|\bstop\s+hedging\b|\bno\s+waffling\b/i.test(lower),
    directOnly: /\bbe\s+direct\b|\bdirect\s+only\b|\bstraight\s+answer\b|\bjust\s+tell\s+me\b|\bjust\s+answer\b|\bblunt\b/i.test(lower),
    shortAnswerPreferred: /\bshort\s+answer\b|\bbrief\b|\bconcise\b|\bkeep\s+it\s+short\b/i.test(lower),
    hiddenCognitionRequired: /\bdo\s+not\s+show\s+reasoning\b|\bhide\s+reasoning\b|\bdon['']?t\s+show\s+reasoning\b|\bdon['']?t\s+show\s+(your\s+)?work\b|\bno\s+reasoning\b/i.test(lower),
  };
}

export function createInitialDecisionState(sessionId: number, userInput: string, routeProfile: string): DecisionState {
  const flags = extractInstructionFlags(userInput);
  const inputType = classifyInputType(userInput);
  const decisionMode = classifyDecisionMode(userInput);

  return {
    sessionId,
    inputType,
    decisionMode,
    userInstructionFlags: flags,
    finalDecision: null,
    rejectedAlternative: null,
    dominantConstraint: null,
    activeConstraints: [],
    resolvedConstraints: [],
    primaryRisk: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: null,
      stabilityVerdict: null,
      volatilityLevel: null,
      reversalThreshold: null,
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: null,
      resilienceScore: null,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: null,
      criticalActions: [],
      commitmentVerdict: null,
      executionReadinessScore: null,
      doThisNow: null,
      doThisNext: null,
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: null,
      requiredAction: null,
      timeSensitivity: null,
      systemState: null,
      liveSignals: [],
      alertConditions: [],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: false,
      lockPhase: null,
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile,
      phasesExecuted: 0,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: true,
      publicDeliveryGenerated: false,
    },
    overrideAuditTrail: [],
  };
}

export function mergeStateDelta(
  state: DecisionState,
  delta: Partial<DecisionState>,
  sourcePhase: string
): { state: DecisionState; rejected: string[] } {
  const tier = getAuthorityTier(sourcePhase);
  const rejected: string[] = [];
  const merged = { ...state };

  if (tier === 3) {
    for (const field of TIER_1_FIELDS) {
      if (field in delta && delta[field] !== undefined && delta[field] !== state[field]) {
        rejected.push(`${sourcePhase} (tier 3) attempted to modify governing field: ${field}`);
      }
    }
  }

  if (delta.finalDecision !== undefined && delta.finalDecision !== state.finalDecision) {
    if (state.authority.decisionLocked && tier > 1) {
      rejected.push(`${sourcePhase} (tier ${tier}) attempted to change locked decision`);
    } else if (tier <= 1 || !state.authority.decisionLocked) {
      if (state.finalDecision && state.authority.decisionLocked) {
        merged.overrideAuditTrail = [
          ...state.overrideAuditTrail,
          {
            previousDecision: state.finalDecision,
            newDecision: delta.finalDecision,
            sourcePhase,
            reason: "tier_1_override",
            triggeringCondition: "governing_phase_update",
            timestamp: new Date().toISOString(),
          },
        ];
        merged.authority = {
          ...merged.authority,
          overrideTriggered: true,
          overrideReason: "governing_phase_update",
          overrideSourcePhase: sourcePhase,
        };
      }
      merged.finalDecision = delta.finalDecision;
    }
  }

  if (delta.primaryRisk !== undefined && tier <= 2) {
    merged.primaryRisk = delta.primaryRisk;
  } else if (delta.primaryRisk !== undefined && tier === 3) {
    rejected.push(`${sourcePhase} (tier 3) attempted to set primaryRisk`);
  }

  if (delta.dominantConstraint !== undefined && tier <= 1) {
    merged.dominantConstraint = delta.dominantConstraint;
  } else if (delta.dominantConstraint !== undefined && tier > 1) {
    rejected.push(`${sourcePhase} (tier ${tier}) attempted to set dominantConstraint`);
  }

  if (delta.rejectedAlternative !== undefined) {
    merged.rejectedAlternative = delta.rejectedAlternative;
  }

  if (delta.activeConstraints) {
    merged.activeConstraints = [...new Set([...state.activeConstraints, ...delta.activeConstraints])];
  }
  if (delta.resolvedConstraints) {
    merged.resolvedConstraints = [...new Set([...state.resolvedConstraints, ...delta.resolvedConstraints])];
  }

  if (delta.assumptionStatus?.assumptions) {
    merged.assumptionStatus = {
      assumptions: [...state.assumptionStatus.assumptions, ...delta.assumptionStatus.assumptions],
    };
  }

  if (delta.stability) {
    merged.stability = { ...state.stability, ...delta.stability };
  }
  if (delta.pressure) {
    merged.pressure = { ...state.pressure, ...delta.pressure };
  }

  if (delta.execution) {
    if (tier <= 2) {
      merged.execution = { ...state.execution, ...delta.execution };
      if (delta.execution.criticalActions) {
        merged.execution.criticalActions = [...new Set([
          ...state.execution.criticalActions,
          ...delta.execution.criticalActions,
        ])];
      }
    } else if (delta.execution.commitmentVerdict !== undefined) {
      rejected.push(`${sourcePhase} (tier 3) attempted to modify commitmentVerdict`);
    }
  }

  if (delta.monitoring) {
    if (tier <= 2) {
      merged.monitoring = { ...state.monitoring, ...delta.monitoring };
      if (delta.monitoring.liveSignals) {
        merged.monitoring.liveSignals = [...new Set([
          ...state.monitoring.liveSignals,
          ...delta.monitoring.liveSignals,
        ])];
      }
      if (delta.monitoring.alertConditions) {
        merged.monitoring.alertConditions = [...new Set([
          ...state.monitoring.alertConditions,
          ...delta.monitoring.alertConditions,
        ])];
      }
    } else if (delta.monitoring.requiredAction !== undefined) {
      rejected.push(`${sourcePhase} (tier 3) attempted to modify requiredAction`);
    }
  }

  merged.metadata = {
    ...state.metadata,
    ...(delta.metadata || {}),
    phasesExecuted: (state.metadata.phasesExecuted || 0) + 1,
  };

  return { state: merged, rejected };
}

export function attemptDecisionOverride(
  state: DecisionState,
  newDecision: string,
  sourcePhase: string,
  reason: string,
  triggeringCondition: string
): { state: DecisionState; accepted: boolean; rejectionReason: string | null } {
  if (!state.authority.decisionLocked) {
    const updated = { ...state };
    updated.finalDecision = newDecision;
    updated.authority = {
      ...updated.authority,
      decisionLocked: true,
      lockPhase: sourcePhase,
    };
    return { state: updated, accepted: true, rejectionReason: null };
  }

  const tier = getAuthorityTier(sourcePhase);
  if (tier > 1) {
    const validOverrideConditions = [
      "dominant_constraint_changed",
      "critical_assumption_broke",
      "pressure_test_invalidated",
      "execution_non_executable",
      "monitoring_threshold_breached",
      "contradiction_threshold_exceeded",
      "user_instruction_violation",
    ];
    if (!validOverrideConditions.includes(triggeringCondition)) {
      return {
        state,
        accepted: false,
        rejectionReason: `Phase ${sourcePhase} (tier ${tier}) cannot override locked decision without valid trigger condition`,
      };
    }
  }

  const previousDecision = state.finalDecision || "";
  const updated = { ...state };
  updated.finalDecision = newDecision;
  updated.authority = {
    ...updated.authority,
    overrideTriggered: true,
    overrideReason: reason,
    overrideSourcePhase: sourcePhase,
  };
  updated.overrideAuditTrail = [
    ...state.overrideAuditTrail,
    {
      previousDecision,
      newDecision,
      sourcePhase,
      reason,
      triggeringCondition,
      timestamp: new Date().toISOString(),
    },
  ];

  return { state: updated, accepted: true, rejectionReason: null };
}

export function finalizeDecisionState(state: DecisionState): DecisionState {
  const finalized = { ...state };
  if (finalized.finalDecision && !finalized.authority.decisionLocked) {
    finalized.authority = {
      ...finalized.authority,
      decisionLocked: true,
      lockPhase: "finalization",
    };
  }
  finalized.metadata = {
    ...finalized.metadata,
    hiddenCognitionStored: true,
    publicDeliveryGenerated: true,
  };
  return Object.freeze(finalized) as DecisionState;
}

export function extractDecisionStateFromSynthesis(
  synthesizedOutput: string,
  sessionId: number,
  userInput: string,
  routeProfile: string,
  phasesExecuted: number,
  confidenceLevel?: string,
  adaptiveIntelligence?: Record<string, unknown>
): DecisionState {
  const state = createInitialDecisionState(sessionId, userInput, routeProfile);
  state.metadata.phasesExecuted = phasesExecuted;

  state.finalDecision = extractSection(synthesizedOutput, "DECISION");
  state.primaryRisk = extractSection(synthesizedOutput, "PRIMARY RISK") ||
    extractSection(synthesizedOutput, "PRIMARY FAILURE CONDITION") ||
    extractSection(synthesizedOutput, "SINGLE POINT OF FAILURE");
  state.rejectedAlternative = extractSection(synthesizedOutput, "DO NOT");
  state.dominantConstraint = extractSection(synthesizedOutput, "DOMINANT CONSTRAINT") ||
    extractBulletAfter(synthesizedOutput, "RATIONALE");

  const reversalThreshold = extractSection(synthesizedOutput, "DECISION REVERSAL CONDITION") ||
    extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS DECISION WRONG TOMORROW") ||
    extractSection(synthesizedOutput, "WHAT WOULD MAKE THIS WRONG");

  const stabilityVerdict = extractLabeledValue(synthesizedOutput, "STABILITY VERDICT") as DecisionState["stability"]["stabilityVerdict"];
  const volatilityLevel = extractLabeledValue(synthesizedOutput, "VOLATILITY LEVEL") as DecisionState["stability"]["volatilityLevel"];
  const confidenceScore = extractNumericValue(synthesizedOutput, "CONFIDENCE SCORE");

  state.stability = {
    confidenceScore: confidenceScore ?? (confidenceLevel === "High" ? 85 : confidenceLevel === "Medium" ? 55 : confidenceLevel === "Low" ? 30 : null),
    stabilityVerdict: stabilityVerdict || null,
    volatilityLevel: volatilityLevel || null,
    reversalThreshold: reversalThreshold || null,
    contradictionCount: countMatches(synthesizedOutput, /CONTRADICTION/gi),
  };

  const pressureVerdict = extractLabeledValue(synthesizedOutput, "PRESSURE VERDICT") as DecisionState["pressure"]["pressureVerdict"];
  const resilienceScore = extractNumericValue(synthesizedOutput, "RESILIENCE SCORE");
  const criticalFailureMode = extractSection(synthesizedOutput, "CRITICAL FAILURE MODE");
  const breakpoint = extractSection(synthesizedOutput, "BREAKPOINT");

  state.pressure = {
    pressureVerdict: pressureVerdict || null,
    resilienceScore: resilienceScore ?? null,
    criticalFailureMode: criticalFailureMode || null,
    breakpoint: breakpoint || null,
  };

  const executionObjective = extractSection(synthesizedOutput, "EXECUTION OBJECTIVE");
  const commitmentVerdict = extractLabeledValue(synthesizedOutput, "COMMITMENT VERDICT") as DecisionState["execution"]["commitmentVerdict"];
  const doThisNow = extractFirstNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS") ||
    extractFirstNumberedItem(synthesizedOutput, "CRITICAL ACTIONS") ||
    extractSection(synthesizedOutput, "DO THIS NOW");
  const doThisNext = extractNthNumberedItem(synthesizedOutput, "NEXT 3 ACTIONS", 2) ||
    extractSection(synthesizedOutput, "DO THIS NEXT");
  const doNotDo = extractSection(synthesizedOutput, "DO NOT DO") ||
    extractSection(synthesizedOutput, "DO NOT");
  const checkpoint = extractSection(synthesizedOutput, "CHECKPOINT");
  const criticalActions = extractNumberedList(synthesizedOutput, "CRITICAL ACTIONS") ||
    extractNumberedList(synthesizedOutput, "NEXT 3 ACTIONS") || [];

  state.execution = {
    executionObjective: executionObjective || null,
    criticalActions,
    commitmentVerdict: commitmentVerdict || null,
    executionReadinessScore: extractNumericValue(synthesizedOutput, "EXECUTION READINESS") ?? null,
    doThisNow: doThisNow || null,
    doThisNext: doThisNext || null,
    doNotDo: doNotDo || null,
    checkpoint: checkpoint || null,
  };

  const monitoringInterval = extractSection(synthesizedOutput, "MONITORING INTERVAL");
  const whatToMonitor = extractNumberedList(synthesizedOutput, "WHAT TO MONITOR WEEKLY") || [];

  state.monitoring = {
    decisionStatus: state.finalDecision ? "valid" : null,
    requiredAction: "continue",
    timeSensitivity: monitoringInterval?.toLowerCase().includes("daily") ? "high" :
      monitoringInterval?.toLowerCase().includes("weekly") ? "medium" : "low",
    systemState: "stable",
    liveSignals: whatToMonitor,
    alertConditions: [],
    nextCheckpoint: checkpoint || null,
  };

  const assumptions = extractAssumptions(synthesizedOutput);
  if (assumptions.length > 0) {
    state.assumptionStatus.assumptions = assumptions;
  }

  state.authority = {
    decisionLocked: !!state.finalDecision,
    lockPhase: state.finalDecision ? "synthesis" : null,
    overrideTriggered: false,
    overrideReason: null,
    overrideSourcePhase: null,
  };

  return state;
}

function classifyInputType(userInput: string): DecisionState["inputType"] {
  const lower = userInput.toLowerCase();
  if (/should\s+i|quit|leave|stay|start|stop|invest|buy|sell|hire|fire|accept|reject|choose/i.test(lower)) return "decision";
  if (/what\s+is|who\s+is|how\s+does|define|explain|when\s+was/i.test(lower)) return "factual";
  if (/symbol|archetype|metaphor|meaning|represents/i.test(lower)) return "symbolic";
  if (/feel|emotion|anxiety|fear|stress|relationship|therapy|coping/i.test(lower)) return "psych";
  return "mixed";
}

function classifyDecisionMode(userInput: string): DecisionState["decisionMode"] {
  const lower = userInput.toLowerCase();
  if (/should\s+i|yes\s+or\s+no|do\s+i|quit\s+or\s+stay|go\s+or\s+not/i.test(lower)) return "binary";
  if (/what\s+would\s+you\s+recommend|advice|suggest|guide/i.test(lower)) return "advisory";
  return "exploratory";
}

function extractSection(text: string, header: string): string | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sectionTerminator = `\\n\\s*(?:[A-Z][A-Z ]{3,}:\\s|#{1,4}\\s+(?:SECTION|[A-Z])|════)`;
  const exactHeader = `(?:^|\\n)\\s*${escapedHeader}(?:\\s*:)\\s*\\n?`;
  const pattern = new RegExp(`${exactHeader}([^\\n](?:[\\s\\S]*?)?)(?=${sectionTerminator}|$)`);
  const match = pattern.exec(text);
  if (!match) return null;
  let result = match[1].trim();
  if (result.length < 3) return null;
  result = result.replace(/^[\[（\(]/, "").replace(/[\]）\)]$/, "").trim();
  const maxLen = 500;
  if (result.length > maxLen) {
    const cutPoint = result.lastIndexOf(".", maxLen);
    result = cutPoint > 100 ? result.slice(0, cutPoint + 1) : result.slice(0, maxLen);
  }
  return result;
}

function extractBulletAfter(text: string, header: string): string | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedHeader}[:\\s]*\\n((?:[-•]\\s+[^\\n]+\\n?)+)`, "i");
  const match = pattern.exec(text);
  if (!match) return null;
  const bullets = match[1].split("\n").filter(l => l.trim().startsWith("-") || l.trim().startsWith("•"));
  return bullets[0]?.replace(/^[-•]\s+/, "").trim() || null;
}

function extractLabeledValue(text: string, label: string): string | null {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedLabel}[:\\s]+([A-Za-z_]+)`, "i");
  const match = pattern.exec(text);
  return match ? match[1].toLowerCase() : null;
}

function extractNumericValue(text: string, label: string): number | null {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedLabel}[:\\s]+\\[?(\\d+)`, "i");
  const match = pattern.exec(text);
  return match ? parseInt(match[1], 10) : null;
}

function extractFirstNumberedItem(text: string, header: string): string | null {
  const items = extractNumberedList(text, header);
  return items && items.length > 0 ? items[0] : null;
}

function extractNthNumberedItem(text: string, header: string, n: number): string | null {
  const items = extractNumberedList(text, header);
  return items && items.length >= n ? items[n - 1] : null;
}

function extractNumberedList(text: string, header: string): string[] | null {
  const escapedHeader = header.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedHeader}[:\\s]*\\n((?:\\s*\\d+[.)\\s]+[^\\n]+\\n?)+)`, "i");
  const match = pattern.exec(text);
  if (!match) return null;
  return match[1]
    .split("\n")
    .filter(l => /^\s*\d+[.)\s]/.test(l))
    .map(l => l.replace(/^\s*\d+[.)\s]+/, "").trim())
    .filter(l => l.length > 0);
}

function extractAssumptions(text: string): Assumption[] {
  const pattern = /CORE ASSUMPTIONS:\s*\n((?:\d+\.?\s+[\s\S]*?)(?=\n\s*[A-Z]{3,}|\n\s*$))/i;
  const match = pattern.exec(text);
  if (!match) return [];
  const block = match[1];
  const items = block.split(/\n\s*\d+\.?\s+/).filter(s => s.trim());
  return items.slice(0, 7).map((item, idx) => {
    const typeMatch = /Type:\s*(\w+)/i.exec(item);
    const confMatch = /Confidence:\s*(\w+)/i.exec(item);
    const mainText = item.split("\n")[0].replace(/^\[|\]$/g, "").trim();
    return {
      id: `assumption_${idx + 1}`,
      text: mainText || `Assumption ${idx + 1}`,
      type: (typeMatch?.[1]?.toLowerCase() || "operational") as Assumption["type"],
      confidence: (confMatch?.[1]?.toLowerCase() || "medium") as Assumption["confidence"],
      status: "holding" as const,
      critical: idx === 0,
    };
  });
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}
