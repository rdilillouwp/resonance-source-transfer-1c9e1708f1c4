export interface CoherenceResult {
  score: number;
  passed: boolean;
  issues: string[];
  enforcement_verdict: "pass" | "degraded" | "fail";
  trust_impact: string[];
}

const COHERENCE_TIMEOUT_MS = 15000;

export function checkInterPhaseCoherence(
  currentOutput: string,
  priorOutputs: string[],
  userInput: string,
  totalPhases: number
): CoherenceResult {
  if (totalPhases <= 3) {
    return { score: 1.0, passed: true, issues: [], enforcement_verdict: "pass", trust_impact: [] };
  }

  if (priorOutputs.length === 0) {
    return { score: 1.0, passed: true, issues: [], enforcement_verdict: "pass", trust_impact: [] };
  }

  const issues: string[] = [];
  const trust_impact: string[] = [];
  let score = 1.0;

  const entityScore = checkEntityContinuity(currentOutput, priorOutputs, userInput);
  if (entityScore < 0.3) {
    issues.push(`Entity continuity low: ${(entityScore * 100).toFixed(0)}% of prior entities carried forward`);
    trust_impact.push("entity_continuity_critical_failure");
    score -= 0.3;
  } else if (entityScore < 0.5) {
    issues.push(`Entity continuity moderate: ${(entityScore * 100).toFixed(0)}% of prior entities carried forward`);
    trust_impact.push("entity_continuity_degraded");
    score -= 0.15;
  }

  const contradictionCheck = detectContradictions(currentOutput, priorOutputs);
  if (contradictionCheck.found) {
    issues.push(`Potential contradictions detected: ${contradictionCheck.details}`);
    trust_impact.push("cross_phase_contradiction_detected");
    score -= 0.25;
  }

  const toneShift = detectToneShift(currentOutput, priorOutputs);
  if (toneShift > 0.6) {
    issues.push(`Significant tone shift detected (${(toneShift * 100).toFixed(0)}% divergence)`);
    trust_impact.push("tone_shift_significant");
    score -= 0.15;
  }

  score = Math.max(0, Math.min(1, score));

  let enforcement_verdict: "pass" | "degraded" | "fail";
  const EPSILON = 1e-9;
  if (score >= 0.7 - EPSILON) {
    enforcement_verdict = "pass";
  } else if (score >= 0.4 - EPSILON) {
    enforcement_verdict = "degraded";
  } else {
    enforcement_verdict = "fail";
  }

  return {
    score,
    passed: score >= 0.4 - EPSILON,
    issues,
    enforcement_verdict,
    trust_impact,
  };
}

function checkEntityContinuity(currentOutput: string, priorOutputs: string[], userInput: string): number {
  const inputEntities = extractEntities(userInput);
  if (inputEntities.size === 0) return 1.0;

  const priorEntities = new Set<string>();
  for (const prior of priorOutputs) {
    for (const entity of extractEntities(prior)) {
      if (inputEntities.has(entity)) {
        priorEntities.add(entity);
      }
    }
  }

  if (priorEntities.size === 0) return 1.0;

  const currentLower = currentOutput.toLowerCase();
  let hits = 0;
  for (const entity of priorEntities) {
    if (currentLower.includes(entity)) hits++;
  }

  return hits / priorEntities.size;
}

function extractEntities(text: string): Set<string> {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  const stopWords = new Set([
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "have", "has",
    "had", "do", "does", "did", "will", "would", "could", "should", "may",
    "might", "can", "to", "of", "in", "for", "on", "with", "at", "by", "from",
    "as", "into", "through", "during", "before", "after", "and", "or", "but",
    "if", "while", "about", "this", "that", "these", "those", "i", "me", "my",
    "we", "our", "you", "your", "it", "its", "they", "them", "their", "not",
  ]);

  return new Set(words.filter(w => w.length > 3 && !stopWords.has(w)));
}

function detectContradictions(current: string, priors: string[]): { found: boolean; details: string } {
  const contradictionPatterns = [
    { affirm: /\b(strongly recommend|clearly the best|should definitely|must)\b/i, negate: /\b(not recommended|should avoid|inadvisable|should not)\b/i },
    { affirm: /\b(high risk|risky|dangerous|significant risk)\b/i, negate: /\b(low risk|minimal risk|safe|little risk)\b/i },
    { affirm: /\b(positive outcome|favorable|beneficial|advantageous)\b/i, negate: /\b(negative outcome|unfavorable|detrimental|disadvantageous)\b/i },
  ];

  for (const prior of priors) {
    for (const pattern of contradictionPatterns) {
      const priorAffirm = pattern.affirm.test(prior);
      const currentNegate = pattern.negate.test(current);
      if (priorAffirm && currentNegate) {
        return { found: true, details: `Prior phase affirmed (${pattern.affirm.source}) but current phase negates (${pattern.negate.source})` };
      }
      const priorNegate = pattern.negate.test(prior);
      const currentAffirm = pattern.affirm.test(current);
      if (priorNegate && currentAffirm) {
        return { found: true, details: `Prior phase negated but current phase affirms without reconciliation` };
      }
    }
  }

  return { found: false, details: "" };
}

function detectToneShift(current: string, priors: string[]): number {
  const formalMarkers = /\b(furthermore|moreover|consequently|notwithstanding|pursuant|accordingly|herein|therein)\b/gi;
  const casualMarkers = /\b(basically|honestly|pretty much|kind of|sort of|like|gonna|wanna|stuff|things)\b/gi;

  const currentFormal = (current.match(formalMarkers) || []).length;
  const currentCasual = (current.match(casualMarkers) || []).length;
  const currentWords = current.split(/\s+/).length || 1;
  const currentFormalDensity = currentFormal / currentWords;
  const currentCasualDensity = currentCasual / currentWords;

  let maxShift = 0;
  for (const prior of priors) {
    const priorFormal = (prior.match(formalMarkers) || []).length;
    const priorCasual = (prior.match(casualMarkers) || []).length;
    const priorWords = prior.split(/\s+/).length || 1;
    const priorFormalDensity = priorFormal / priorWords;
    const priorCasualDensity = priorCasual / priorWords;

    const formalShift = Math.abs(currentFormalDensity - priorFormalDensity);
    const casualShift = Math.abs(currentCasualDensity - priorCasualDensity);
    const totalShift = formalShift + casualShift;

    if (totalShift > maxShift) maxShift = totalShift;
  }

  return Math.min(1, maxShift * 50);
}
