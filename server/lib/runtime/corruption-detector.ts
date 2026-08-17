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

const DOMAIN_KEYWORD_BANKS: Record<string, RegExp> = {
  music: /\b(song|songs|lyric|lyrics|album|albums|track|tracks|cover art|music video|vocal delivery|instrumentation|tempo|BPM|melody|chord progression|chord chart|genre|playlist|concert|musician|singer|guitarist|drummer|bassist|remix|beat|verse|chorus|bridge|hook|riff)\b/gi,
  cooking: /\b(recipe|ingredient|tablespoon|teaspoon|preheat|oven|bake|simmer|sauté|garnish|serving size|cuisine|marinate|dice|mince|blanch|braise|seasoning|appetizer|entree|dessert)\b/gi,
  medical: /\b(patient|diagnosis|symptom|prescription|dosage|mg\/day|blood pressure|heart rate|CT scan|MRI|pathology|prognosis|treatment plan|contraindication|clinical trial|adverse effect|therapeutic|radiology)\b/gi,
  legal_proceedings: /\b(defendant|plaintiff|statute|jurisdiction|habeas corpus|tort|deposition|subpoena|verdict|litigation|arbitration|indictment|arraignment|bail|sentencing|appellate|injunction)\b/gi,
  software_engineering: /\b(API|endpoint|database|schema|deploy|repository|commit|merge|branch|refactor|microservice|serverless|kubernetes|docker|CI\/CD|frontend|backend|middleware|ORM)\b/gi,
  finance: /\b(portfolio|dividend|equity|bond|derivative|hedge fund|market cap|P\/E ratio|asset allocation|yield curve|securities|IPO|mutual fund|ETF|forex|commodities|inflation rate)\b/gi,
  real_estate: /\b(mortgage|appraisal|escrow|zoning|deed|title insurance|foreclosure|HOA|square footage|listing|MLS|closing costs|property tax|tenant|landlord|lease agreement)\b/gi,
  education: /\b(curriculum|syllabus|enrollment|transcript|GPA|accreditation|pedagogy|semester|tuition|scholarship|dissertation|thesis|dean|faculty|matriculation|commencement)\b/gi,
  sports: /\b(quarterback|touchdown|goalkeeper|penalty kick|home run|batting average|free throw|slam dunk|hat trick|offside|red card|championship|playoff|tournament|draft pick|MVP)\b/gi,
  automotive: /\b(horsepower|torque|displacement|transmission|catalytic converter|turbocharger|suspension|drivetrain|odometer|VIN|recall|fuel injection|crankshaft|camshaft)\b/gi,
};

function inferInputDomains(userInput: string): Set<string> {
  const domains = new Set<string>();
  const inputLower = userInput.toLowerCase();

  for (const [domain, pattern] of Object.entries(DOMAIN_KEYWORD_BANKS)) {
    pattern.lastIndex = 0;
    const matches = inputLower.match(pattern);
    if (matches && matches.length >= 2) {
      domains.add(domain);
    }
  }

  if (domains.size === 0) {
    domains.add("general");
  }

  return domains;
}

function buildDomainSignals(inputDomains: Set<string>): DomainSignal[] {
  const signals: DomainSignal[] = [];
  for (const [domain, pattern] of Object.entries(DOMAIN_KEYWORD_BANKS)) {
    if (!inputDomains.has(domain)) {
      signals.push({ pattern, domain });
    }
  }
  return signals;
}

const DYNAMIC_CORRUPTION_THRESHOLD = 0.40;

const DECISION_CORE_ENTITIES = [
  /\b(job|employment|salary|income|earning|paycheck)\b/i,
  /\b(savings|money|financial|finance|funds|budget)\b/i,
  /\b(startup|company|business|venture|entrepreneur|cofounder|co-founder)\b/i,
  /\b(kid|kids|child|children|dependent|family)\b/i,
  /\b(risk|opportunity|decision|choice|option|quit|leave|join|stay)\b/i,
];

const NON_DECISION_TASK_PATTERNS = [
  /\b(here is a (?:list|breakdown|summary) of (?:songs|tracks|albums|artists))\b/i,
  /\b(lyrics?\s+language|vocal delivery characteristics|musical instrumentation|instrumentation\s*:\s*(?:guitar|piano|drums?|bass|synth|strings?|brass)|music production style)\b/i,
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

  const domainResult = checkDomainMatch(phaseId, phaseOutput, userInput);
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

function checkDomainMatch(phaseId: string, output: string, userInput: string): CorruptionReason | null {
  const inputDomains = inferInputDomains(userInput);
  const foreignSignals = buildDomainSignals(inputDomains);

  for (const signal of foreignSignals) {
    signal.pattern.lastIndex = 0;
    const matches = output.match(signal.pattern);
    if (!matches) continue;

    signal.pattern.lastIndex = 0;
    const inputMatches = userInput.match(signal.pattern);
    if (inputMatches && inputMatches.length > 0) continue;

    const matchCount = matches.length;
    const wordCount = output.split(/\s+/).length;
    const density = matchCount / wordCount;

    if (density <= DYNAMIC_CORRUPTION_THRESHOLD) continue;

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

    const isExplanatory = /\b(if you intended|if you.*meant|please provide|this is.*not)\b/i.test(output);
    if (isExplanatory && affirmativeSignalLines < 5) continue;

    console.log(`[CORRUPTION-DETECT] Phase ${phaseId}: Domain "${signal.domain}" density=${(density * 100).toFixed(1)}% (threshold=${DYNAMIC_CORRUPTION_THRESHOLD * 100}%), ` +
      `inputDomains=[${[...inputDomains].join(",")}], affirmativeLines=${affirmativeSignalLines}, negationLines=${negationSignalLines}`);

    return {
      phaseId,
      reason: `Wrong domain detected: ${signal.domain} (density=${(density * 100).toFixed(1)}% > ${DYNAMIC_CORRUPTION_THRESHOLD * 100}% threshold, ${affirmativeSignalLines} affirmative signal lines). Input domains: [${[...inputDomains].join(", ")}]. Zero overlap with output domain.`,
      category: "domain",
    };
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
        reason: `Task-type mismatch: output contains an affirmative music/media-analysis construct absent from the user request.`,
        category: "task",
      };
    }
  }
  return null;
}

function checkTopicalRelevance(phaseId: string, output: string, userInput: string): CorruptionReason | null {
  const inputEntities = extractCoreEntities(userInput);
  if (inputEntities.length <= 1) return null;

  let entityHits = 0;
  for (const entity of inputEntities) {
    if (entity.test(output)) entityHits++;
  }

  const entityCoverage = entityHits / inputEntities.length;

  const outputWords = output.split(/\s+/).length;
  const metaSignalPatterns = [
    /\b(psychological|psycholog)\b/i,
    /\b(meta-cognitive|meta-frame)\b/i,
    /\b(reasoning frame|reasoning style)\b/i,
    /\b(structural analysis|structural interpretation)\b/i,
    /\b(epistemic)\b/i,
    /\b(convergence)\b/i,
    /\b(developmental)\b/i,
    /\b(self-image|self-scrutiny|self-suspicious)\b/i,
    /\b(psychodynamic|archetype|identity)\b/i,
    /\b(cognitive|cognition)\b/i,
  ];
  const metaSignalCount = metaSignalPatterns.filter(p => p.test(output)).length;
  const isMetaAnalysis = metaSignalCount >= 2;
  const coverageThreshold = isMetaAnalysis ? 0.05 : 0.2;
  if (outputWords > 100 && entityCoverage < coverageThreshold) {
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
