/**
 * VALIDATION-ONLY MODULE
 * 
 * As of Governor v1, all skip/gate/route decisions are made by execution-governor.ts.
 * This module retains its evaluation functions (evaluateSufficiency, isPsychEligibleInput,
 * isEnhancingPhase, runSufficiencyGate, evaluateTerminalExit, getLastCoreCriticalPhaseIndex)
 * as validation primitives called BY the Governor — but no function here makes a final
 * routing or skipping decision on its own.
 * 
 * Do not add new decision-making logic here. All new gating/skipping/routing logic
 * belongs in execution-governor.ts.
 */
import type { DecisionState } from "./decision-state";

export type PhaseRole = "critical" | "enhancing";

export interface PhaseClassification {
  phaseId: string;
  role: PhaseRole;
  reason: string;
}

const PHASE_CLASSIFICATION_MAP: Record<string, PhaseRole> = {
  phase_1: "critical",
  phase_2: "critical",
  phase_3: "critical",
  phase_4: "critical",
  phase_5: "critical",
  phase_6: "critical",
  phase_7: "enhancing",
  phase_8: "enhancing",
  phase_9: "enhancing",
  phase_9b: "critical",
  phase_10: "enhancing",
  phase_11: "enhancing",
  phase_12: "enhancing",
  phase_13: "enhancing",
  phase_14: "enhancing",
  phase_15: "enhancing",
  phase_15b: "enhancing",
  phase_16: "enhancing",
  phase_17: "enhancing",
  phase_18: "enhancing",
  phase_19: "enhancing",
  phase_20: "enhancing",
  phase_21: "critical",
  phase_22: "enhancing",
  phase_23: "enhancing",
  phase_24: "enhancing",

  psych_1: "critical",
  psych_2: "critical",
  psych_3: "critical",
  psych_4: "critical",
  psych_5: "critical",
  psych_6: "enhancing",
  psych_7: "enhancing",
  psych_8: "enhancing",
  psych_9: "enhancing",
  psych_10: "enhancing",
};

export function getPhaseRole(phaseId: string): PhaseRole {
  return PHASE_CLASSIFICATION_MAP[phaseId] || "critical";
}

export function isEnhancingPhase(phaseId: string): boolean {
  return getPhaseRole(phaseId) === "enhancing";
}

export function isCriticalPhase(phaseId: string): boolean {
  return getPhaseRole(phaseId) === "critical";
}

export function getLastCriticalPhaseIndex(phaseRoute: string[]): number {
  let lastIndex = -1;
  for (let i = 0; i < phaseRoute.length; i++) {
    if (isCriticalPhase(phaseRoute[i])) {
      lastIndex = i;
    }
  }
  return lastIndex;
}

export function getLastCoreCriticalPhaseIndex(phaseRoute: string[]): number {
  let lastIndex = -1;
  for (let i = 0; i < phaseRoute.length; i++) {
    if (isCriticalPhase(phaseRoute[i]) && !phaseRoute[i].startsWith("psych_")) {
      lastIndex = i;
    }
  }
  return lastIndex;
}

export function checkRiskConstraintAlignment(primaryRisk: string, dominantConstraint: string): boolean {
  if (!primaryRisk || !dominantConstraint) return false;

  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w.length > 3);
  const riskWords = new Set(normalize(primaryRisk));
  const constraintWords = new Set(normalize(dominantConstraint));

  let overlap = 0;
  for (const word of riskWords) {
    if (constraintWords.has(word)) overlap++;
  }

  const minSize = Math.min(riskWords.size, constraintWords.size);
  if (minSize === 0) return false;

  return overlap >= 1 || (overlap / minSize) >= 0.2;
}

export interface SufficiencyResult {
  sufficient: boolean;
  reasons: string[];
  missingFields: string[];
  score: number;
}

export function evaluateSufficiency(state: DecisionState | null | undefined): SufficiencyResult {
  if (!state || !state.sessionId) {
    return { sufficient: false, reasons: ["No DecisionState available"], missingFields: ["all"], score: 0 };
  }

  const missing: string[] = [];
  const reasons: string[] = [];
  let score = 0;
  const maxScore = 9;

  if (state.authority.decisionLocked) {
    score++;
  } else {
    missing.push("decisionLocked");
    reasons.push("Decision not formally locked by authority");
  }

  if (state.finalDecision && state.finalDecision.trim().length > 5) {
    score++;
  } else {
    missing.push("finalDecision");
    reasons.push("No valid decision locked");
  }

  if (state.primaryRisk && state.primaryRisk.trim().length > 5) {
    score++;
  } else {
    missing.push("primaryRisk");
    reasons.push("No primary risk identified");
  }

  if (state.dominantConstraint && state.dominantConstraint.trim().length > 5) {
    score++;
  } else {
    missing.push("dominantConstraint");
    reasons.push("No dominant constraint identified");
  }

  const riskConstraintAligned = (state.primaryRisk && state.dominantConstraint)
    ? checkRiskConstraintAlignment(state.primaryRisk, state.dominantConstraint)
    : false;
  if (riskConstraintAligned) {
    score++;
  } else {
    missing.push("riskConstraintAlignment");
    reasons.push("Primary risk not aligned with dominant constraint");
  }

  if (state.stability.reversalThreshold && state.stability.reversalThreshold.trim().length > 5) {
    score++;
  } else {
    missing.push("reversalThreshold");
    reasons.push("No reversal threshold set");
  }

  if (state.execution.doThisNow || state.execution.doThisNext) {
    score++;
  } else {
    missing.push("nextAction");
    reasons.push("No next action defined");
  }

  if (state.stability.confidenceScore !== null && state.stability.confidenceScore > 0) {
    score++;
  } else {
    missing.push("confidence");
    reasons.push("No confidence score");
  }

  if (state.stability.contradictionCount === 0) {
    score++;
  } else {
    missing.push("contradictionFree");
    reasons.push(`${state.stability.contradictionCount} contradiction(s) detected`);
  }

  const sufficient = score >= maxScore;
  if (sufficient) {
    reasons.length = 0;
    reasons.push("All 9 sufficiency criteria met: decision locked (authority), decision present, risk identified, constraint present, risk-constraint aligned, reversal threshold set, action defined, confidence scored, no contradictions");
  }

  return { sufficient, reasons, missingFields: missing, score };
}

export interface TerminalExitResult {
  shouldTerminate: boolean;
  reason: string;
}

export function evaluateTerminalExit(state: DecisionState | null | undefined): TerminalExitResult {
  if (!state || !state.sessionId) {
    return { shouldTerminate: false, reason: "No DecisionState" };
  }

  const hasDecision = !!state.finalDecision && state.finalDecision.trim().length > 5;
  const decisionLocked = state.authority.decisionLocked;
  const hasRisk = !!state.primaryRisk && state.primaryRisk.trim().length > 5;
  const hasDominantConstraint = !!state.dominantConstraint && state.dominantConstraint.trim().length > 5;
  const riskAligned = hasRisk && hasDominantConstraint &&
    checkRiskConstraintAlignment(state.primaryRisk!, state.dominantConstraint!);
  const confidenceUnified = state.stability.confidenceScore !== null && state.stability.confidenceScore > 0;
  const hasAction = !!(state.execution.doThisNow || state.execution.doThisNext);
  const hasReversal = !!state.stability.reversalThreshold && state.stability.reversalThreshold.trim().length > 5;
  const noContradictions = state.stability.contradictionCount === 0;

  const noLeakage = !state.overrideAuditTrail || state.overrideAuditTrail.length === 0 ||
    state.overrideAuditTrail.every(entry => !!entry.reason && entry.reason.trim().length > 0);
  const noUnresolvedOverrides = !state.overrideAuditTrail ||
    state.overrideAuditTrail.every(entry => !!entry.newDecision && entry.newDecision.trim().length > 0);

  const allFieldsPresent = hasDecision && hasRisk && hasReversal && hasAction && confidenceUnified && hasDominantConstraint;

  if (
    decisionLocked &&
    riskAligned &&
    confidenceUnified &&
    allFieldsPresent &&
    noContradictions &&
    noLeakage &&
    noUnresolvedOverrides
  ) {
    return {
      shouldTerminate: true,
      reason: "Terminal exit: decision locked, risk aligned with constraint, confidence unified, all fields present, no contradictions, no leakage",
    };
  }

  const failReasons: string[] = [];
  if (!decisionLocked) failReasons.push("decision not locked");
  if (!riskAligned) failReasons.push("risk not aligned with constraint");
  if (!confidenceUnified) failReasons.push("confidence not unified");
  if (!allFieldsPresent) failReasons.push("missing fields");
  if (!noContradictions) failReasons.push("contradictions present");
  if (!noLeakage) failReasons.push("override without justification (leakage)");
  if (!noUnresolvedOverrides) failReasons.push("unresolved override (empty new decision)");

  return {
    shouldTerminate: false,
    reason: `Cannot terminate: ${failReasons.join(", ")}`,
  };
}

const PSYCH_CONTENT_PATTERNS = [
  /\b(playlist|spotify|apple\s+music|song|songs|album|artist|music)\b/i,
  /\b(emotion|emotional|feel|feeling|feelings|anxiety|depression|trauma|stress|coping|therapy|therapist|attachment|identity)\b/i,
  /\b(symbol|symbolic|archetype|archetypal|metaphor|resonance)\b/i,
  /\b(personality|psyche|psycholog|self-worth|self-esteem|wound|inner\s+child|defense\s+mechanism)\b/i,
  /\b(relationship\s+pattern|attachment\s+style|codepend|narciss|borderline|avoidant|anxious\s+attachment)\b/i,
];

const IDENTITY_HEAVY_PATTERNS = [
  /\b(who\s+am\s+i|identity|sense\s+of\s+self|self-concept|self-image|persona|mask)\b/i,
  /\b(lost\s+my(self)?|don't\s+know\s+who|finding\s+myself|becoming|transformation)\b/i,
  /\b(gender|sexuality|orientation|queer|lgbtq|trans|nonbinary|bisexual)\b/i,
  /\b(culture|cultural\s+identity|heritage|immigrant|diaspora|belonging)\b/i,
  /\b(archetype|shadow\s+self|true\s+self|authentic|authenticity)\b/i,
];

export function isPsychEligibleInput(userInput: string): boolean {
  const lower = userInput.toLowerCase();
  let signalCount = 0;

  for (const pattern of PSYCH_CONTENT_PATTERNS) {
    if (pattern.test(lower)) signalCount++;
  }

  for (const pattern of IDENTITY_HEAVY_PATTERNS) {
    if (pattern.test(lower)) signalCount++;
  }

  return signalCount >= 2;
}

export function shouldSkipPsychPhases(
  userInput: string,
  phaseId: string
): boolean {
  if (!phaseId.startsWith("psych_")) return false;

  if (isPsychEligibleInput(userInput)) return false;

  return true;
}

export interface SufficiencyGateResult {
  gateTriggered: boolean;
  sufficiency: SufficiencyResult;
  terminalExit: TerminalExitResult;
  skippablePhaseIds: string[];
  leanSynthesisEligible: boolean;
}

export function runSufficiencyGate(
  state: DecisionState | null | undefined,
  phaseRoute: string[],
  currentPhaseIndex: number,
  userInput: string
): SufficiencyGateResult {
  const sufficiency = evaluateSufficiency(state);
  const terminalExit = evaluateTerminalExit(state);
  const skippable: string[] = [];
  let gateTriggered = false;

  if (sufficiency.sufficient) {
    gateTriggered = true;

    for (let i = currentPhaseIndex; i < phaseRoute.length; i++) {
      const pid = phaseRoute[i];

      if (pid === "phase_24") continue;

      if (isEnhancingPhase(pid)) {
        if (pid.startsWith("psych_") && !shouldSkipPsychPhases(userInput, pid)) {
          continue;
        }
        skippable.push(pid);
      }
    }
  }

  const leanSynthesisEligible = sufficiency.sufficient && sufficiency.score >= 9;

  return {
    gateTriggered,
    sufficiency,
    terminalExit,
    skippablePhaseIds: skippable,
    leanSynthesisEligible,
  };
}
