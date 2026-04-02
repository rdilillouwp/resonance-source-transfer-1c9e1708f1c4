export interface RunIntegrity {
  corruptionDetected: boolean;
  corruptedPhases: string[];
  corruptionReasons: CorruptionReason[];
  recoveryAttempted: boolean;
  recoverySucceeded: boolean;
  unrecoverableCorruption: boolean;
  terminalFailureReason: string | null;
}

export interface CorruptionReason {
  phaseId: string;
  reason: string;
  category: "domain" | "task" | "semantic" | "controller" | "state";
}

export interface CorruptionCheckResult {
  corrupted: boolean;
  reasons: CorruptionReason[];
}

export const MAX_CORRUPTION_RECOVERY_ATTEMPTS = 2;

export function createRunIntegrity(): RunIntegrity {
  return {
    corruptionDetected: false,
    corruptedPhases: [],
    corruptionReasons: [],
    recoveryAttempted: false,
    recoverySucceeded: false,
    unrecoverableCorruption: false,
    terminalFailureReason: null,
  };
}

interface DomainSignal {
  pattern: RegExp;
  domain: string;
}

const DOMAIN_SIGNALS: DomainSignal[] = [
  { pattern: /\b(song|songs|lyric|lyrics|album|albums|track|tracks|cover art|music video|vocal delivery|instrumentation|tempo|BPM|melody|chord progression|chord chart)\b/gi, domain: "music" },
  { pattern: /\b(recipe|ingredient|tablespoon|teaspoon|preheat|oven|bake|simmer|sauté|garnish|serving size|cup of|grams of)\b/gi, domain: "cooking" },
  { pattern: /\b(patient|diagnosis|symptom|prescription|dosage|mg\/day|blood pressure|heart rate|CT scan|MRI|prognosis|clinical trial)\b/gi, domain: "medical" },
  { pattern: /\b(defendant|plaintiff|statute|jurisdiction|habeas corpus|tort|deposition|subpoena|indictment|arraignment)\b/gi, domain: "legal_proceedings" },
  { pattern: /\b(photosynthesis|mitosis|meiosis|ribosome|enzyme|catalyst|oxidation|reduction|electron|neutron|proton|isotope)\b/gi, domain: "science" },
  { pattern: /\b(carburetor|transmission|horsepower|torque|cylinder|crankshaft|camshaft|exhaust|turbo|supercharger)\b/gi, domain: "automotive" },
  { pattern: /\b(tackle|touchdown|goal|penalty kick|free throw|batting average|home run|quarterback|midfielder|goalkeeper)\b/gi, domain: "sports" },
  { pattern: /\b(stitch|crochet|knitting|bobbin|seam|hemline|embroidery|quilting|selvage|warp and weft)\b/gi, domain: "textiles" },
];

function inferInputDomains(userInput: string): Set<string> {
  const inputDomains = new Set<string>();
  for (const signal of DOMAIN_SIGNALS) {
    signal.pattern.lastIndex = 0;
    const matches = userInput.match(signal.pattern);
    if (matches && matches.length >= 2) {
      inputDomains.add(signal.domain);
    }
  }

  const words = userInput.toLowerCase().split(/\s+/).filter(w => w.length > 3);
  if (words.length > 0) {
    const wordSet = new Set(words);
    if (wordSet.size > 5) {
      inputDomains.add("_user_context");
    }
  }

  return inputDomains;
}

const DECISION_CORE_ENTITIES = [
  /\b(job|employment|salary|income|earning|paycheck)\b/i,
  /\b(savings|money|financial|finance|funds|budget)\b/i,
  /\b(startup|company|business|venture|entrepreneur|cofounder|co-founder)\b/i,
  /\b(kid|kids|child|children|dependent|family)\b/i,
  /\b(risk|opportunity|decision|choice|option|quit|leave|join|stay)\b/i,
];

const NON_DECISION_TASK_PATTERNS = [
  /\b(here is a (?:list|breakdown|summary) of (?:songs|tracks|albums|artists))\b/i,
  /\b(language used|vocal delivery characteristics|instrumentation|production style)\b/i,
  /\b(cover art description|music video summary)\b/i,
  /\b(I don't see any (?:specific )?songs|no songs.*listed|no.*artists.*listed|no.*albums.*listed)\b/i,
  /\b(provide the actual list of titles|provide.*(?:songs|artists|albums).*you want covered)\b/i,
];

const NEGATION_CONTEXT_PATTERNS = [
  /\b(no|not|don't|doesn't|aren't|isn't|cannot|there are no|I don't see any|no.*listed|no.*provided|none|nothing|absent)\b/i,
];

export function detectPhaseCorruption(
  phaseId: string,
  phaseOutput: string,
  userInput: string,
  routeType: string
): CorruptionCheckResult {
  const reasons: CorruptionReason[] = [];
  const outputLen = phaseOutput.length;

  if (outputLen < 30) {
    return { corrupted: false, reasons: [] };
  }

  const inputDomains = inferInputDomains(userInput);

  const domainResult = checkDomainMatch(phaseId, phaseOutput, userInput, inputDomains);
  if (domainResult) reasons.push(domainResult);

  const taskResult = checkTaskMatch(phaseId, phaseOutput, userInput, routeType);
  if (taskResult) reasons.push(taskResult);

  const topicalResult = checkTopicalRelevance(phaseId, phaseOutput, userInput);
  if (topicalResult) reasons.push(topicalResult);

  if (routeType === "decision" || routeType === "standard" || routeType === "full") {
    const decisionResult = checkDecisionRelevance(phaseId, phaseOutput, userInput);
    if (decisionResult) reasons.push(decisionResult);
  }

  return {
    corrupted: reasons.length > 0,
    reasons,
  };
}

function checkDomainMatch(phaseId: string, output: string, userInput: string, inputDomains: Set<string>): CorruptionReason | null {
  for (const signal of DOMAIN_SIGNALS) {
    signal.pattern.lastIndex = 0;
    const matches = output.match(signal.pattern);
    if (!matches) continue;

    if (inputDomains.has(signal.domain)) continue;

    signal.pattern.lastIndex = 0;
    const inputMatches = userInput.match(signal.pattern);
    if (inputMatches && inputMatches.length > 0) continue;

    const matchCount = matches.length;
    const wordCount = output.split(/\s+/).length;
    const density = matchCount / wordCount;

    if (matchCount < 8 && density <= 0.03) continue;

    const lines = output.split("\n");
    let affirmativeSignalLines = 0;
    let negationSignalLines = 0;
    for (const line of lines) {
      signal.pattern.lastIndex = 0;
      const hasSignal = signal.pattern.test(line);
      signal.pattern.lastIndex = 0;
      if (!hasSignal) continue;
      const hasNegation = NEGATION_CONTEXT_PATTERNS.some(n => n.test(line));
      if (hasNegation) negationSignalLines++;
      else affirmativeSignalLines++;
    }

    if (affirmativeSignalLines < 3 && negationSignalLines > affirmativeSignalLines) continue;

    const isExplanatory = /\b(if you intended|if you.*meant|please provide|this is.*not.*(?:song|music|album|track))\b/i.test(output);
    if (isExplanatory && affirmativeSignalLines < 5) continue;

    const minSignalLines = wordCount > 1000 ? 10 : 5;
    if (affirmativeSignalLines >= minSignalLines || density > 0.05) {
      return {
        phaseId,
        reason: `Wrong domain detected: ${signal.domain} (${affirmativeSignalLines} affirmative signal lines, density=${(density * 100).toFixed(1)}%). User input has no ${signal.domain} content.`,
        category: "domain",
      };
    }
  }
  return null;
}

function checkTaskMatch(phaseId: string, output: string, userInput: string, routeType: string): CorruptionReason | null {
  const inputHasMusic = /\b(song|lyric|album|artist|music|track)\b/i.test(userInput);
  if (inputHasMusic) return null;

  const isNegatingMusic = /\b(I don't see any|no.*songs|no.*artists|no.*albums|there are no|not a list of|this is.*not.*music|this is.*question about)\b/i.test(output);
  if (isNegatingMusic) return null;

  for (const pattern of NON_DECISION_TASK_PATTERNS) {
    if (pattern.test(output)) {
      return {
        phaseId,
        reason: `Task-type mismatch: output treats input as media/music content when user asked a decision question.`,
        category: "task",
      };
    }
  }
  return null;
}

function checkTopicalRelevance(phaseId: string, output: string, userInput: string): CorruptionReason | null {
  const inputEntities = extractCoreEntities(userInput);
  if (inputEntities.length === 0) return null;

  let entityHits = 0;
  for (const entity of inputEntities) {
    if (entity.test(output)) entityHits++;
  }

  const entityCoverage = entityHits / inputEntities.length;

  const outputWords = output.split(/\s+/).length;
  if (outputWords > 100 && entityCoverage < 0.2) {
    return {
      phaseId,
      reason: `Topical mismatch: output covers ${(entityCoverage * 100).toFixed(0)}% of input entities (${entityHits}/${inputEntities.length}). Output appears semantically unrelated to user input.`,
      category: "semantic",
    };
  }

  return null;
}

function checkDecisionRelevance(phaseId: string, output: string, userInput: string): CorruptionReason | null {
  const isRedirectingToDecision = /\b(if you.*want.*help.*(?:decision|career|startup)|I can analyze.*(?:scenario|decision)|income risk|salary|equity.*tradeoff)\b/i.test(output);
  if (isRedirectingToDecision) return null;

  const isNegatingMusic = /\b(I don't see any|no.*songs|no.*artists|no.*albums|there are no|not a list of|this is.*not.*music|this is.*question about)\b/i.test(output);
  if (isNegatingMusic) return null;

  const isProducingMusicAnalysis =
    /\b(here is (?:the|a) (?:breakdown|analysis|description) of (?:each|the) (?:song|track|album))\b/i.test(output) ||
    /\b(vocal delivery:.*(?:smooth|raspy|soft|powerful))\b/i.test(output) ||
    /\b(instrumentation:.*(?:guitar|piano|drums|bass|synth))\b/i.test(output);

  if (isProducingMusicAnalysis) {
    return {
      phaseId,
      reason: `Decision-irrelevant: phase is producing music/media analysis when user submitted a decision question.`,
      category: "task",
    };
  }

  return null;
}

function extractCoreEntities(input: string): RegExp[] {
  const matches: RegExp[] = [];
  for (const pattern of DECISION_CORE_ENTITIES) {
    if (pattern.test(input)) {
      matches.push(pattern);
    }
  }
  return matches;
}

export function buildCorruptionRetryContext(
  originalInput: string,
  corruptionReasons: CorruptionReason[],
  phaseId: string
): string {
  const categories = [...new Set(corruptionReasons.map(r => r.category))];
  const forbiddenDomains = corruptionReasons
    .filter(r => r.category === "domain")
    .map(r => {
      const match = r.reason.match(/Wrong domain detected: (\w+)/);
      return match?.[1] || "unknown";
    });

  const lines = [
    `CORRUPTION RECOVERY — PHASE ${phaseId}`,
    ``,
    `PREVIOUS OUTPUT IS INVALID AND UNUSABLE.`,
    `DO NOT reference, preserve, or improve any content from the previous attempt.`,
    ``,
    `FAILURE TYPE: ${categories.join(", ")}`,
  ];

  if (forbiddenDomains.length > 0) {
    lines.push(`FORBIDDEN DOMAIN: ${forbiddenDomains.join(", ")} — DO NOT produce content about ${forbiddenDomains.join(" or ")}.`);
  }

  for (const reason of corruptionReasons) {
    lines.push(`- ${reason.reason}`);
  }

  lines.push(``);
  lines.push(`REQUIREMENT: Regenerate from task constraints only.`);
  lines.push(`USER INPUT: "${originalInput.slice(0, 300)}${originalInput.length > 300 ? "..." : ""}"`);
  lines.push(`TASK: Analyze the user's actual input. Stay inside route scope. Do not treat input as media, lyrics, songs, or content lists.`);

  return lines.join("\n");
}

export function validateCorruptionRecoveryState(integrity: RunIntegrity): { valid: boolean; reason: string } {
  if (!integrity.corruptionDetected) {
    return { valid: true, reason: "No corruption detected" };
  }

  if (integrity.unrecoverableCorruption) {
    return { valid: false, reason: `Unrecoverable corruption in phases: ${integrity.corruptedPhases.join(", ")}. ${integrity.terminalFailureReason || ""}` };
  }

  if (integrity.recoveryAttempted && integrity.recoverySucceeded) {
    return { valid: true, reason: "Corruption was detected and successfully recovered" };
  }

  if (integrity.recoveryAttempted && !integrity.recoverySucceeded) {
    return { valid: false, reason: "Corruption recovery was attempted but failed" };
  }

  return { valid: false, reason: "Corruption detected but no recovery was attempted" };
}

export function validateNoCorruptedMerge(
  corruptedPhases: string[],
  mergedPhases: string[]
): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const cp of corruptedPhases) {
    if (mergedPhases.includes(cp)) {
      violations.push(`Corrupted phase ${cp} was merged into DecisionState`);
    }
  }
  return { valid: violations.length === 0, violations };
}

export function validateTerminalTruth(
  sessionStatus: string,
  publicDecisionOutput: string | null | undefined,
  integrity: RunIntegrity
): { valid: boolean; reason: string } {
  if (sessionStatus === "completed") {
    if (!publicDecisionOutput || publicDecisionOutput.trim().length === 0) {
      return { valid: false, reason: "Session marked completed but no public decision output exists" };
    }
    if (publicDecisionOutput.includes("FINAL_OUTPUT_VALIDATION_FAILED")) {
      return { valid: false, reason: "Session marked completed but public output is a hard-fail message" };
    }
    if (integrity.unrecoverableCorruption) {
      return { valid: false, reason: "Session marked completed but unrecoverable corruption exists" };
    }
  }

  if (sessionStatus === "failed") {
    return { valid: true, reason: "Session correctly marked as failed" };
  }

  return { valid: true, reason: "Status is consistent" };
}
