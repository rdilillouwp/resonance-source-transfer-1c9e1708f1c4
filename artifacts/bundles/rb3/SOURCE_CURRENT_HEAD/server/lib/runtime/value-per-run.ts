import { storage } from "../../storage";

export interface ValuePerRunScore {
  score: number;
  breakdown: {
    promptComplexity: number;
    outputDepth: number;
    phaseCompletion: number;
    retryRate: number;
    protocolDelta: number;
  };
}

function computePromptComplexity(input: string): number {
  if (!input) return 0;
  const wordCount = input.split(/\s+/).filter(Boolean).length;
  const sentenceCount = input.split(/[.!?]+/).filter(s => s.trim().length > 5).length;
  const hasStructure = /\n/.test(input) ? 5 : 0;
  const complexWords = input.split(/\s+/).filter(w => w.length >= 10).length;

  let score = Math.min(30, wordCount / 3);
  score += Math.min(10, sentenceCount * 2);
  score += hasStructure;
  score += Math.min(10, complexWords * 2);

  return Math.min(100, Math.round(score));
}

function computeOutputDepth(output: string | null, sectionCount: number): number {
  if (!output) return 0;
  const charScore = Math.min(40, output.length / 500);
  const sectionScore = Math.min(40, sectionCount * 4);
  const hasHeadings = (output.match(/^[A-Z][A-Z\s]+[:\n]/gm) || []).length;
  const headingScore = Math.min(20, hasHeadings * 2);

  return Math.min(100, Math.round(charScore + sectionScore + headingScore));
}

export async function computeValuePerRun(sessionId: number): Promise<ValuePerRunScore> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return { score: 0, breakdown: { promptComplexity: 0, outputDepth: 0, phaseCompletion: 0, retryRate: 0, protocolDelta: 0 } };
  }

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const logs = await storage.getAuditLogs(sessionId);

  const inputLog = logs.find(l => l.action === "session_input" || l.action === "user_input");
  const userInput = inputLog?.prompt || "";

  const passedPhases = phaseExecs.filter(p => p.status === "passed");
  const routePhaseCount = session.phaseRoute?.length || phaseExecs.length || 1;
  const totalRetries = phaseExecs.reduce((sum, p) => sum + (p.retries ?? 0), 0);
  const totalInfrastructureRetries = phaseExecs.reduce((sum, p) => sum + (p.infrastructureRetries ?? 0), 0);
  const contentRetries = Math.max(0, totalRetries - totalInfrastructureRetries);

  const promptComplexity = computePromptComplexity(userInput);

  const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
  const sectionCount = passedLogs.length;
  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  const publicOutput = (ai.publicDecisionOutput as string) || session.synthesizedOutput || session.standardOutput;
  const outputDepth = computeOutputDepth(publicOutput, sectionCount);

  const phaseCompletion = routePhaseCount > 0
    ? Math.round((passedPhases.length / routePhaseCount) * 100)
    : 0;

  const totalAttempts = phaseExecs.length > 0 ? phaseExecs.length + contentRetries : 1;
  const retryRate = Math.max(0, 100 - Math.round((contentRetries / totalAttempts) * 100));

  let protocolDelta = 50;
  if (session.objectiveScores) {
    const scores = session.objectiveScores;
    if (scores.compositeMargin !== undefined && scores.compositeMargin !== null) {
      protocolDelta = Math.min(100, Math.max(0, 50 + scores.compositeMargin));
    }
  }

  const baseWeights = {
    promptComplexity: 0.15,
    outputDepth: 0.30,
    phaseCompletion: 0.25,
    retryRate: 0.10,
    protocolDelta: 0.20,
  };

  // Task #836: tone-driven phase-weight DELTA consumption.
  // The deltas computed at session ingress (factualBoost/symbolicBoost) are
  // applied as additive bumps to the value-per-run weighting inputs. Factual
  // tones (TC1/TC7) emphasise operational completion (phaseCompletion +
  // retryRate); symbolic tones (TC3/TC4/TC8) emphasise output depth. Weights
  // are then renormalised to sum to 1.0 so this remains a tone-driven
  // re-weighting of the SAME inputs — never a path/route change. Reasoning is
  // unaffected; only the post-hoc value score reflects the tone bias.
  interface PersistedToneWeights {
    tonePhaseWeightDeltas?: { factualBoost?: number; symbolicBoost?: number } | null;
  }
  const aiTone = (ai as PersistedToneWeights).tonePhaseWeightDeltas ?? null;
  const factualBoost = typeof aiTone?.factualBoost === "number" ? aiTone.factualBoost : 0;
  const symbolicBoost = typeof aiTone?.symbolicBoost === "number" ? aiTone.symbolicBoost : 0;
  const adjustedWeights = {
    promptComplexity: baseWeights.promptComplexity,
    outputDepth: baseWeights.outputDepth + symbolicBoost,
    phaseCompletion: baseWeights.phaseCompletion + factualBoost / 2,
    retryRate: baseWeights.retryRate + factualBoost / 2,
    protocolDelta: baseWeights.protocolDelta,
  };
  const totalWeight =
    adjustedWeights.promptComplexity +
    adjustedWeights.outputDepth +
    adjustedWeights.phaseCompletion +
    adjustedWeights.retryRate +
    adjustedWeights.protocolDelta;
  const weights = {
    promptComplexity: adjustedWeights.promptComplexity / totalWeight,
    outputDepth: adjustedWeights.outputDepth / totalWeight,
    phaseCompletion: adjustedWeights.phaseCompletion / totalWeight,
    retryRate: adjustedWeights.retryRate / totalWeight,
    protocolDelta: adjustedWeights.protocolDelta / totalWeight,
  };

  const score = Math.round(
    promptComplexity * weights.promptComplexity +
    outputDepth * weights.outputDepth +
    phaseCompletion * weights.phaseCompletion +
    retryRate * weights.retryRate +
    protocolDelta * weights.protocolDelta
  );

  return {
    score: Math.max(0, Math.min(100, score)),
    breakdown: {
      promptComplexity,
      outputDepth,
      phaseCompletion,
      retryRate,
      protocolDelta,
    },
  };
}
