import type { DecisionState } from "./decision-state";

export interface CorrectedOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  whatWouldMakeThisWrong: string;
  doThisNext: string;
  confidence: "High" | "Medium" | "Low";
}

export interface CorrectionResult {
  success: boolean;
  output: string | null;
  correctedFields: CorrectedOutput | null;
  corrections: string[];
  hardFail: boolean;
  hardFailReason: string | null;
}

const BANNED_INTERNAL_PHRASES = [
  "the system determined",
  "the alternative was rejected",
  "based on analysis",
  "phase \\d+ shows",
  "validator",
  "repair",
  "constraint dominance lock",
  "constraint dominance",
  "adversarial test",
  "adversarial",
  "monitoring layer",
  "based on the analysis",
  "the analysis shows",
  "the protocol",
  "internal assessment",
  "internal",
  "synthesis layer",
  "decision engine",
  "cognition layer",
  "hidden cognition",
  "phase output",
  "phase",
  "was rejected because it fails under the governing constraint",
  "driven by:",
  "section \\d+[a-z]?\\s*[—–-]",
  "time decay test",
  "contradiction detection",
  "marked as time-sensitive due to",
  "\\(family:\\s*\\w+",
  "flag low rigor",
  "if no measurable threshold exists",
  "decision holds\\?",
  "if degradation occurs",
  "short-term \\(0-30 days\\)",
  "mid-term \\(30-90 days\\)",
  "long-term \\(90\\+ days\\)",
  "block \\d+",
  "deployment assessment",
  "confidence level penalty",
  "penalty for lack of",
  ":\\s*-\\d+",
  "time-sensitive:\\s*marked",
  "time-sensitive:",
  "degradation penalty",
  "rigor penalty",
  "score adjustment",
  "confidence penalty",
  "quality gate",
  "gate status",
  "validation gate",
  "gate passed",
  "system",
  "analysis",
  "protocol",
  "monitoring",
];

const BANNED_ACTION_WORDS = [
  "consider",
  "explore",
  "evaluate",
  "think about",
  "reflect on",
  "ponder",
  "contemplate",
  "improve",
  "optimize",
  "strengthen",
  "focus on",
  "fortify",
];

const GENERIC_PHRASES = [
  "proceed with the decision and monitor key assumptions",
  "monitor for changes in core assumptions",
  "no specific reversal condition identified",
  "risk assessment pending",
  "contact support or rerun",
  "try submitting your question again",
  "analysis could not produce",
  "it depends",
  "there are several",
  "important to note",
  "various factors",
  "in general",
  "typically",
  "generally",
  "in this situation",
  "it is safer",
  "more stable",
  "usually",
];

const REVERSAL_BANNED_WORDS = [
  "significant",
  "meaningful",
  "likely",
  "could",
  "might",
  "improves",
  "worsens",
];

const WHY_BANNED_LANGUAGE = [
  "generally",
  "in this situation",
  "it is safer",
  "more stable",
  "typically",
  "usually",
];

const SENTENCE_KILL_PATTERNS = [
  /\(family:\s*\w+/i,
  /SECTION\s+\d+[A-Za-z]?\s*[—–-]/i,
  /(?:Short|Mid|Long)-term\s*\([^)]*\):\s*decision holds\?/i,
  /If degradation occurs/i,
  /If no measurable threshold exists/i,
  /Marked as (?:TIME-SENSITIVE|HIGH-RISK|LOW-RIGOR)/i,
  /TIME-SENSITIVE:\s*Marked/i,
  /Confidence\s+level\s+penalty/i,
  /penalty\s+for\s+lack\s+of/i,
  /:\s*-\d+\b/,
  /TIME-SENSITIVE:/i,
  /degradation penalty/i,
  /rigor penalty/i,
  /score adjustment/i,
  /confidence penalty/i,
  /quality gate/i,
  /gate status/i,
  /validation gate/i,
];

function validateInputState(state: DecisionState): string | null {
  const missing: string[] = [];

  if (!state.finalDecision) missing.push("finalDecision");
  if (!state.primaryRisk) missing.push("primaryRisk");
  if (!state.dominantConstraint) missing.push("dominantConstraint");

  const hasKeyFacts = state.assumptionStatus.assumptions.length > 0 || state.activeConstraints.length > 0;
  if (!hasKeyFacts) missing.push("keyFacts (no assumptions or constraints)");

  const hasFailureTrigger = !!(state.stability.reversalThreshold || state.pressure.breakpoint || state.pressure.criticalFailureMode
    || state.assumptionStatus.assumptions.some(a => a.critical && (a.status === "broken" || a.status === "degrading"))
    || state.monitoring.alertConditions.length > 0);
  if (!hasFailureTrigger) missing.push("failureTrigger (no reversal threshold, breakpoint, or alert condition)");

  const hasAction = !!(state.execution.doThisNow || state.execution.doThisNext
    || state.execution.criticalActions.length > 0 || state.execution.executionObjective);
  if (!hasAction) missing.push("executionAction (no doThisNow, doThisNext, or criticalActions)");

  if (missing.length > 0) {
    return `INCOMPLETE_DECISION_STATE: ${missing.join(", ")}`;
  }
  return null;
}

function hasNestedParentheses(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") {
      depth++;
      if (depth > 1) return true;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    }
  }
  return false;
}

function removeNestedParentheses(text: string): string {
  let result = text;
  let iterations = 0;
  while (hasNestedParentheses(result) && iterations < 10) {
    result = result.replace(/\([^()]*\)/g, "");
    iterations++;
  }
  result = result.replace(/\([^)]*$/g, "");
  result = result.replace(/^[^(]*\)/g, "");
  result = result.replace(/\(\s*\)/g, "");
  return result.replace(/\s{2,}/g, " ").replace(/\s+\./g, ".").trim();
}

function removeAllParentheses(text: string): string {
  let result = text.replace(/\([^)]*\)/g, "");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/\s+\./g, ".");
  result = result.replace(/^\.\s*/g, "");
  result = result.replace(/\.\s*\./g, ".");
  result = result.replace(/^[\s.,;:]+/g, "");
  return result.trim();
}

function cleanFragmentedText(text: string): string {
  let result = text;
  result = result.replace(/\.\s*\./g, ".");
  result = result.replace(/^\s*[.,;:]\s*/gm, "");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/\s+\./g, ".");
  result = result.replace(/^\.\s*/g, "");
  result = result.trim();
  const words = result.replace(/[.,;:!?]/g, "").split(/\s+/).filter(w => w.length > 0);
  if (words.length <= 2) return "";
  return result;
}

function stripBannedPhrases(text: string): string {
  let result = text;

  for (const phrase of BANNED_INTERNAL_PHRASES) {
    const regex = new RegExp(phrase, "gi");
    if (regex.test(result)) {
      const sentences = result.split(/(?<=\.)\s+/);
      const phraseRegex = new RegExp(phrase, "gi");
      result = sentences.filter(s => !phraseRegex.test(s)).join(" ");
    }
  }

  for (const pattern of SENTENCE_KILL_PATTERNS) {
    if (pattern.test(result)) {
      const sentences = result.split(/(?<=\.)\s+/);
      result = sentences.filter(s => !pattern.test(s)).join(" ");
    }
  }

  result = result.replace(/\(family:\s*\w+\.?\s*/gi, "");
  result = result.replace(/\)\s*\./g, ".");
  result = result.replace(/SECTION\s+\d+[A-Za-z]?\s*[—–-][^\n]*/gi, "");
  result = result.replace(/-\s*(?:Short|Mid|Long)-term\s*\([^)]*\):\s*decision holds\?\s*(?:Yes|No)\s*/gi, "");
  result = result.replace(/Marked as (?:TIME-SENSITIVE|HIGH-RISK|LOW-RIGOR)[^\n]*/gi, "");
  result = result.replace(/TIME-SENSITIVE:\s*Marked[^\n.]*/gi, "");
  result = result.replace(/Confidence\s+level\s+penalty[^.]*\./gi, "");
  result = result.replace(/-\s*Trigger:\s*/g, "");
  result = result.replace(/-\s*:\s*(?:Yes|No)\s*/g, "");
  result = result.replace(/^\s*\d+\.\s+/gm, "");
  result = result.replace(/\n{3,}/g, "\n\n");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/^\s*[-•]\s*$/gm, "");
  result = result.replace(/^\s*$/gm, "");
  return result.trim();
}

function containsBannedPhrase(text: string): boolean {
  for (const phrase of BANNED_INTERNAL_PHRASES) {
    const regex = new RegExp(phrase, "i");
    if (regex.test(text)) return true;
  }
  return false;
}

function containsGenericPhrase(text: string): boolean {
  const lower = text.toLowerCase();
  return GENERIC_PHRASES.some(gp => lower.includes(gp.toLowerCase()));
}

function fixUnmatchedParens(text: string): string {
  const opens = (text.match(/\(/g) || []).length;
  const closes = (text.match(/\)/g) || []).length;
  if (opens !== closes) return removeAllParentheses(text);
  if (hasNestedParentheses(text)) return removeNestedParentheses(text);
  return text;
}

function hasDuplicatedPhrases(text: string): boolean {
  const sentences = text.split(/[.!?]\s+/).map(s => s.trim().toLowerCase()).filter(s => s.length > 10);
  const seen = new Set<string>();
  for (const s of sentences) {
    if (seen.has(s)) return true;
    seen.add(s);
  }
  return false;
}

function removeDuplicatedPhrases(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const s of sentences) {
    const key = s.trim().toLowerCase();
    if (!seen.has(key) && key.length > 0) {
      seen.add(key);
      unique.push(s.trim());
    }
  }
  return unique.join(" ");
}

function validateDecision(decision: string): { valid: boolean; reason: string } {
  if (!decision.trim()) return { valid: false, reason: "empty" };

  const lower = decision.toLowerCase();
  if (/\bif\b/.test(lower)) return { valid: false, reason: "contains conditional 'if'" };
  if (/\bunless\b/.test(lower)) return { valid: false, reason: "contains 'unless'" };
  if (/\bbut\b/.test(lower)) return { valid: false, reason: "contains 'but'" };
  if (/\bmight\b/.test(lower)) return { valid: false, reason: "contains 'might'" };
  if (decision.includes(";")) return { valid: false, reason: "contains semicolons (multiple actions)" };

  const sentences = decision.split(/[.!?]\s+/).filter(s => s.trim().length > 0);
  if (sentences.length > 1) return { valid: false, reason: "contains multiple directives" };

  return { valid: true, reason: "" };
}

function rewriteDecision(decision: string): string {
  let fixed = decision;
  fixed = fixed.replace(/;[^;]*/g, "");
  fixed = fixed.replace(/\bif\b[^,.]*[,.]\s*/gi, "");
  fixed = fixed.replace(/\bunless\b[^,.]*[,.]\s*/gi, "");
  fixed = fixed.replace(/\s{2,}/g, " ").trim();
  if (!fixed.endsWith(".")) fixed += ".";
  const sentences = fixed.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 1) fixed = sentences[0];
  return fixed.trim();
}

function validatePrimaryRisk(risk: string, dominantConstraint: string | null): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!risk.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lines = risk.split("\n").filter(l => l.trim());
  if (lines.length > 2) reasons.push("multiple independent risks (multiline)");

  const andCount = (risk.match(/\band\b/gi) || []).length;
  if (andCount > 1) reasons.push("multiple independent risks (excess 'and')");

  const lower = risk.toLowerCase();
  const abstractTerms = ["uncertainty", "timing", "general risk"];
  for (const t of abstractTerms) {
    if (lower.includes(t) && risk.split(/\s+/).length < 10) reasons.push(`abstract risk term: '${t}'`);
  }

  if (dominantConstraint) {
    let cleanedConstraint = dominantConstraint.replace(/\([^)]*$/, "").replace(/\([^)]*\)/g, "").trim();
    const constraintWords = cleanedConstraint.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 3);
    const riskLower = risk.toLowerCase();
    if (constraintWords.length >= 2) {
      const overlap = constraintWords.filter(w => riskLower.includes(w));
      if (overlap.length === 0) {
        reasons.push("misaligned with dominant constraint");
      }
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function reduceToPrimaryRisk(text: string): string {
  const dashParts = text.split("—").map(s => s.trim());
  if (dashParts.length >= 2 && dashParts[0].length > 15) return dashParts.slice(0, 2).join(" — ");
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 2) return sentences.slice(0, 2).join(" ");
  return text;
}

function validateWhy(why: string, dominantConstraint: string | null, decision: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!why.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const sentences = why.split(/[.!?]\s+/).filter(s => s.trim().length > 3);
  if (sentences.length < 2) reasons.push("too few sentences (need 2-3)");
  if (sentences.length > 3) reasons.push("too many sentences (max 3)");

  for (const banned of WHY_BANNED_LANGUAGE) {
    if (why.toLowerCase().includes(banned)) reasons.push(`banned language: '${banned}'`);
  }

  const whyLower = why.toLowerCase();
  const decisionLower = decision.toLowerCase().replace(/[^a-z\s]/g, "");
  const decisionWords = decisionLower.split(/\s+/).filter(w => w.length > 4);
  const whyWords = whyLower.split(/\s+/);
  const exactOverlap = decisionWords.filter(w => whyWords.includes(w));
  if (exactOverlap.length > 5 && sentences.length === 1) reasons.push("restates decision without adding reasoning");

  return { valid: reasons.length === 0, reasons };
}

function buildStructuredWhy(state: DecisionState): string {
  const parts: string[] = [];

  if (state.dominantConstraint) {
    let constraint = state.dominantConstraint;
    constraint = stripBannedPhrases(constraint);
    constraint = fixUnmatchedParens(constraint);
    constraint = cleanFragmentedText(constraint);
    if (constraint.trim() && constraint.split(/\s+/).length >= 3) {
      parts.push(constraint);
    } else if (constraint.trim()) {
      parts.push(`The governing constraint is ${constraint.toLowerCase()}`);
    }
  }

  const criticalHolding = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.status === "holding" && a.confidence !== "low")
    .slice(0, 2);

  for (const a of criticalHolding) {
    if (parts.length < 3) {
      const cleaned = stripBannedPhrases(a.text);
      if (cleaned.trim() && !containsBannedPhrase(cleaned)) parts.push(cleaned);
    }
  }

  if (parts.length < 2 && state.activeConstraints.length > 0) {
    for (const c of state.activeConstraints) {
      const cleaned = stripBannedPhrases(c);
      if (cleaned.trim() && !containsBannedPhrase(cleaned)) {
        parts.push(cleaned);
        if (parts.length >= 3) break;
      }
    }
  }

  if (parts.length < 2 && state.pressure.criticalFailureMode) {
    const cleaned = stripBannedPhrases(state.pressure.criticalFailureMode);
    if (cleaned.trim() && !containsBannedPhrase(cleaned)) parts.push(cleaned);
  }

  if (parts.length < 2 && state.rejectedAlternative) {
    const cleaned = stripBannedPhrases(state.rejectedAlternative);
    if (cleaned.trim() && !containsBannedPhrase(cleaned)) {
      parts.push(`The alternative fails because ${cleaned.charAt(0).toLowerCase()}${cleaned.slice(1)}`);
    }
  }

  if (parts.length < 2 && state.stability.reversalThreshold) {
    const cleaned = stripBannedPhrases(state.stability.reversalThreshold);
    if (cleaned.trim() && !containsBannedPhrase(cleaned)) parts.push(cleaned);
  }

  if (parts.length === 0) return "";

  let combined = parts.join(". ");
  if (!combined.endsWith(".")) combined += ".";
  return enforceLinearWhy(combined);
}

function enforceLinearWhy(text: string): string {
  let cleaned = text.replace(/^[-•*]\s*/gm, "");
  cleaned = cleaned.replace(/^\d+\.\s*/gm, "");
  const sentences = cleaned
    .split(/[.!]\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 3);

  const capped = sentences.slice(0, 3);
  return capped.map(s => s.endsWith(".") ? s : s + ".").join(" ");
}

function validateReversal(text: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!text.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lower = text.toLowerCase();
  for (const banned of REVERSAL_BANNED_WORDS) {
    if (lower.includes(banned)) reasons.push(`banned vague word: '${banned}'`);
  }

  const hasNumber = /\d/.test(text);
  const hasBinaryEvent = /\b(lose|fired|laid off|shut down|closes|dies|leaves|quits|ends|expires|terminates|drops below|falls below|reaches|exceeds)\b/i.test(text);
  if (!hasNumber && !hasBinaryEvent) reasons.push("not concrete (no number or binary event)");

  return { valid: reasons.length === 0, reasons };
}

function cleanReversal(text: string): string {
  let cleaned = text;
  for (const banned of REVERSAL_BANNED_WORDS) {
    cleaned = cleaned.replace(new RegExp(`\\b${banned}\\b`, "gi"), "").replace(/\s{2,}/g, " ");
  }
  return cleaned.trim();
}

function buildReversal(state: DecisionState): string {
  const candidates = [
    state.stability.reversalThreshold,
    state.pressure.breakpoint,
    state.pressure.criticalFailureMode,
  ].filter((c): c is string => !!c && c.trim().length > 0);

  for (const c of candidates) {
    const cleaned = stripBannedPhrases(c);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const critical = state.assumptionStatus.assumptions
    .filter(a => a.critical && (a.status === "broken" || a.status === "degrading" || a.confidence === "low"));
  if (critical.length > 0) return stripBannedPhrases(critical[0].text);

  if (state.monitoring.alertConditions.length > 0) return stripBannedPhrases(state.monitoring.alertConditions[0]);

  return "";
}

function validateAction(text: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!text.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lower = text.toLowerCase().trim();
  for (const banned of BANNED_ACTION_WORDS) {
    if (lower.startsWith(banned)) reasons.push(`starts with banned word: '${banned}'`);
  }

  const firstWord = text.trim().split(/\s+/)[0];
  const verbEndings = /^[A-Z][a-z]+(e|t|k|d|p|n|l|r|y|sh|ch|se|te|ct|ve|ge|de|re|ze|ce|nd|ld|pt|nk|mp|ft|lk|sk|st|ck|ve|fy|ow|ew|aw|it|ut|et|at|ot|up)$/;
  const commonVerbs = /^(set|run|get|put|cut|ask|add|try|buy|pay|fix|map|log|pin|tag|use|call|send|book|drop|file|hire|list|make|move|open|pick|plan|post|pull|push|read|save|scan|sell|ship|show|sign|sort|stop|talk|test|text|turn|walk|work|meet|find|give|keep|hold|take|tell|trim|lock|link|mark|name|note|rank|rate|redo|redo|flag|flip|grab|join|jump|kick|kill|land|lead|lift|load|look|loop|miss|pack|pass|plug|poll|pour|prep|quiz|rank|reap|ride|ring|roll|rule|rush|seal|seek|seed|slam|slip|snap|soak|span|spin|spot|stay|stem|step|stir|suit|swap|sync|tack|tape|tilt|time|tone|toss|trap|trig|trim|tune|type|undo|veto|void|vote|wade|wage|wait|wake|warn|wash|weed|weigh|wipe|wire|wrap|zero|apply|audit|build|check|clean|close|count|cover|craft|draft|drive|email|enter|frame|grant|group|guard|guide|index|issue|judge|knock|label|launch|learn|limit|merge|model|mount|order|paint|patch|phone|pitch|place|point|press|price|print|probe|prove|purge|query|quote|raise|reach|renew|reply|reset|retry|route|scale|scope|score|serve|shape|share|shift|shoot|shred|shrink|slash|slice|solve|spend|split|stack|stage|stake|start|state|stock|store|strip|study|style|train|track|trade|treat|trust|tweak|unify|unpin|untag|unzip|upper|value|visit|voice|watch|weave|write|yield|accept|access|adjust|advise|affirm|amend|anchor|answer|assess|assign|attach|attack|attend|attract|cancel|change|choose|circle|codify|commit|comply|confer|convey|create|curate|decide|decode|define|defend|delete|demand|deploy|derive|design|detail|detect|devote|digest|direct|divide|double|enable|encode|engage|ensure|equate|evolve|exceed|expand|expect|extend|export|extract|filter|follow|format|freeze|ground|handle|ignore|import|impose|inform|inject|insert|insist|invest|invoke|isolat|itemiz|launch|listen|locate|manage|modify|narrow|negate|notice|notify|obtain|offset|onload|oppose|output|outrun|pardon|permit|preset|prompt|pursue|rebook|recall|recite|record|recoup|recruit|reduce|refine|reform|refuse|regain|reject|relate|reload|remain|remind|remove|rename|reopen|repair|repeal|repeat|report|repost|reroute|rescue|resign|resist|resume|retain|retire|retool|return|reveal|revert|review|revise|revoke|rewind|rezone|screen|search|secure|select|settle|shield|signal|sketch|source|stream|stress|strike|submit|supply|switch|target|tender|toggle|unclog|unfold|unlock|unload|unmask|unmute|unpack|unplug|unseal|unveil|update|upload|upvote|verify|waive|wander|abridge|abandon|abolish|absolve|abstain|achieve|acquire|address|advance|analyze|appoint|approve|arrange|catalog|certify|clarify|collect|combine|command|compact|compare|compile|compose|compute|conduct|confirm|connect|consult|contain|convert|correct|counter|cushion|debunch|decline|decrypt|default|deliver|develop|disable|discard|discuss|dismiss|display|dispose|dispute|dissect|divulge|educate|execute|exhibit|explain|extract|finance|fulfill|furnish|harvest|imprint|include|inherit|inspect|install|iterate|justify|magnify|mandate|marshal|measure|migrate|monitor|operate|outline|oversee|package|perform|persist|pioneer|predict|prepare|present|preview|proceed|process|produce|program|project|promote|protect|provide|publish|qualify|quicken|realign|rebuild|recheck|reclaim|recount|recover|recruit|reenact|referee|reflect|refresh|refrain|rehouse|release|relieve|remodel|repaint|replace|request|require|rescale|resolve|respond|restore|rethink|retouch|retrace|rewrite|salvage|satisfy|scatter|specify|sponsor|support|suppose|suspend|sustain|toolbar|trouble|unblock|uncover|upgrade|sustain|deliver|disburse|dispatch|download|earmarks|engineer|nominate|navigate|mobilize|memorize|maintain|leverage|backtest|bankroll|bookmark|finalize|generate|headline|identify|initiate|maximize|minimize|motivate|nominate|organize|overhaul|pinpoint|populate|position|practice|preserve|question|reassign|reassess|reattach|rebundle|redirect|reengage|rehearse|reissue|relocate|renegotiate|prioritize|restructure|recalibrate|communicate|consolidate|demonstrate|differentiate|discontinue|disassemble|distribute|standardize|investigate|acknowledge|incorporate|troubleshoot)$/i;
  if (!verbEndings.test(firstWord) && !commonVerbs.test(firstWord)) {
    reasons.push("does not start with an action verb");
  }

  const hasTimeOrMeasure = /\d/.test(text) || /\b(today|tomorrow|this week|next week|within|by|before|after|hours?|days?|weeks?|months?|immediately|now|tonight)\b/i.test(text);
  if (!hasTimeOrMeasure) reasons.push("no timeframe or quantity");

  return { valid: reasons.length === 0, reasons };
}

function actionHasTimeframe(text: string): boolean {
  return /\b(today|tomorrow|this week|next week|within|by|before|after|\d+\s*hours?|\d+\s*days?|\d+\s*weeks?|\d+\s*months?|immediately|now|tonight)\b/i.test(text);
}

function buildAction(state: DecisionState): string {
  const candidates = [
    state.execution.doThisNow,
    state.execution.doThisNext,
    ...(state.execution.criticalActions || []),
    state.execution.executionObjective,
  ].filter((a): a is string => !!a && a.trim().length > 0);

  const cleaned: string[] = [];
  for (const c of candidates) {
    let cl = stripBannedPhrases(c);
    for (const banned of BANNED_ACTION_WORDS) {
      if (cl.toLowerCase().startsWith(banned)) {
        cl = cl.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (cl.length > 0) cl = cl.charAt(0).toUpperCase() + cl.slice(1);
      }
    }
    if (cl.trim() && !containsBannedPhrase(cl) && !containsGenericPhrase(cl)) cleaned.push(cl);
  }

  const withTime = cleaned.filter(c => actionHasTimeframe(c));
  if (withTime.length > 0) return withTime[0];
  if (cleaned.length > 0) return cleaned[0];

  return "";
}

function buildConfidence(state: DecisionState): "High" | "Medium" | "Low" {
  const score = state.stability.confidenceScore;
  const vol = state.stability.volatilityLevel;
  const verdict = state.stability.stabilityVerdict;
  const pressure = state.pressure.pressureVerdict;
  const sysState = state.monitoring.systemState;

  if (score !== null) {
    if (score >= 80) return "High";
    if (score >= 50) return "Medium";
    return "Low";
  }

  if (vol === "high" || pressure === "fragile" || verdict === "unstable" || sysState === "critical") return "Low";
  if (vol === "low" && (pressure === "resilient" || verdict === "stable") && sysState !== "drifting") return "High";
  return "Medium";
}

function buildSingleRisk(state: DecisionState): string {
  if (state.primaryRisk) {
    let risk = stripBannedPhrases(state.primaryRisk);
    risk = fixUnmatchedParens(risk);
    const { valid } = validatePrimaryRisk(risk, state.dominantConstraint);
    if (!valid) risk = reduceToPrimaryRisk(risk);
    if (!risk.endsWith(".")) risk += ".";
    return risk;
  }
  if (state.pressure.criticalFailureMode) return stripBannedPhrases(state.pressure.criticalFailureMode);
  if (state.dominantConstraint) return `Violation of the governing constraint: ${stripBannedPhrases(state.dominantConstraint)}`;
  return "";
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(w => w.length > 0).length;
}

function enforceWordLimit(fields: CorrectedOutput): CorrectedOutput {
  const totalText = `${fields.decision} ${fields.primaryRisk} ${fields.why} ${fields.whatWouldMakeThisWrong} ${fields.doThisNext} ${fields.confidence}`;
  const total = countWords(totalText);
  if (total <= 120) return fields;

  const result = { ...fields };

  const whySentences = result.why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (whySentences.length > 2) {
    result.why = whySentences.slice(0, 2).join(" ");
  }

  const riskSentences = result.primaryRisk.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (riskSentences.length > 2) {
    result.primaryRisk = riskSentences.slice(0, 1).join(" ");
  }

  return result;
}

function validateCrossAlignment(fields: CorrectedOutput): { valid: boolean; failures: string[] } {
  const failures: string[] = [];

  const decLower = fields.decision.toLowerCase();
  const riskLower = fields.primaryRisk.toLowerCase();
  const whyLower = fields.why.toLowerCase();
  const reversalLower = fields.whatWouldMakeThisWrong.toLowerCase();
  const actionLower = fields.doThisNext.toLowerCase();

  const decWords = new Set(decLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4));
  const riskWords = riskLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const riskOverlap = riskWords.filter(w => decWords.has(w));
  if (riskOverlap.length === 0 && decWords.size > 2 && riskWords.length > 3) {
    failures.push("DECISION does not align with PRIMARY RISK");
  }

  const whyWords = whyLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const whyOverlap = whyWords.filter(w => decWords.has(w));
  if (whyOverlap.length === 0 && decWords.size > 2 && whyWords.length > 3) {
    failures.push("WHY does not reference DECISION topic");
  }

  const actionWords = actionLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const allDecAndRisk = new Set([...decWords, ...riskWords]);
  const actionOverlap = actionWords.filter(w => allDecAndRisk.has(w));
  if (actionOverlap.length === 0 && decWords.size > 2 && actionWords.length > 3) {
    failures.push("ACTION does not support DECISION");
  }

  if (decLower.includes("do not") || decLower.includes("don't")) {
    if (reversalLower.includes("do not") || reversalLower.includes("don't")) {
      failures.push("REVERSAL reiterates DECISION negation instead of providing flip condition");
    }
  }

  return { valid: failures.length === 0, failures };
}

function runAllValidators(fields: CorrectedOutput, state: DecisionState): { corrections: string[]; corrected: CorrectedOutput; ruleViolations: string[] } {
  const corrections: string[] = [];
  const ruleViolations: string[] = [];
  const corrected = { ...fields };

  const textFields: (keyof CorrectedOutput)[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];
  for (const field of textFields) {
    if (containsBannedPhrase(corrected[field])) {
      (corrected as any)[field] = stripBannedPhrases(corrected[field]);
      corrections.push(`${field}: removed internal language leakage`);
    }
  }

  for (const field of textFields) {
    (corrected as any)[field] = fixUnmatchedParens(corrected[field]);
  }

  for (const field of textFields) {
    if (containsGenericPhrase(corrected[field])) {
      const sentences = corrected[field].split(/(?<=[.!?])\s+/);
      const filtered = sentences.filter(s => !GENERIC_PHRASES.some(gp => s.toLowerCase().includes(gp.toLowerCase())));
      (corrected as any)[field] = filtered.join(" ").trim();
      corrections.push(`${field}: removed generic filler`);
    }
  }

  const decCheck = validateDecision(corrected.decision);
  if (!decCheck.valid) {
    corrected.decision = rewriteDecision(corrected.decision);
    corrections.push(`DECISION: rewritten (${decCheck.reason})`);
  }

  const riskCheck = validatePrimaryRisk(corrected.primaryRisk, state.dominantConstraint);
  if (!riskCheck.valid) {
    corrected.primaryRisk = reduceToPrimaryRisk(corrected.primaryRisk);
    if (!corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";
    corrections.push(`PRIMARY RISK: corrected (${riskCheck.reasons.join("; ")})`);
  }

  const whyCheck = validateWhy(corrected.why, state.dominantConstraint, corrected.decision);
  if (!whyCheck.valid) {
    for (const reason of whyCheck.reasons) {
      if (reason.startsWith("banned language:")) {
        for (const banned of WHY_BANNED_LANGUAGE) {
          corrected.why = corrected.why.replace(new RegExp(`\\b${banned}\\b`, "gi"), "").replace(/\s{2,}/g, " ").trim();
        }
      }
      if (reason === "too many sentences (max 3)") {
        corrected.why = enforceLinearWhy(corrected.why);
      }
    }
    corrections.push(`WHY: corrected (${whyCheck.reasons.join("; ")})`);
    if (whyCheck.reasons.includes("empty") || whyCheck.reasons.includes("too few sentences (need 2-3)")) {
      ruleViolations.push("whyInsufficient");
    }
  }

  const hasBullets = /^[-•*]\s/m.test(corrected.why);
  if (hasBullets) {
    corrected.why = corrected.why.replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
    corrected.why = enforceLinearWhy(corrected.why);
    corrections.push("WHY: removed bullet points");
  }

  const revCheck = validateReversal(corrected.whatWouldMakeThisWrong);
  if (!revCheck.valid) {
    if (revCheck.reasons.includes("empty")) {
      ruleViolations.push("reversalEmpty");
    } else {
      corrected.whatWouldMakeThisWrong = cleanReversal(corrected.whatWouldMakeThisWrong);
      const recheck = validateReversal(corrected.whatWouldMakeThisWrong);
      if (!recheck.valid) {
        if (recheck.reasons.includes("not concrete (no number or binary event)")) {
          ruleViolations.push("reversalNotConcrete");
        }
      }
    }
    corrections.push(`REVERSAL: corrected (${revCheck.reasons.join("; ")})`);
  }

  const actionCheck = validateAction(corrected.doThisNext);
  if (!actionCheck.valid) {
    for (const banned of BANNED_ACTION_WORDS) {
      if (corrected.doThisNext.toLowerCase().startsWith(banned)) {
        corrected.doThisNext = corrected.doThisNext.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (corrected.doThisNext.length > 0) {
          corrected.doThisNext = corrected.doThisNext.charAt(0).toUpperCase() + corrected.doThisNext.slice(1);
        }
      }
    }
    if (corrected.doThisNext.trim() && actionCheck.reasons.includes("no timeframe or quantity")) {
      const hasTime = /\b(today|tomorrow|this week|next week|within|by|before|after|hours?|days?|weeks?|months?|immediately|now|tonight)\b/i.test(corrected.doThisNext);
      if (!hasTime) {
        corrected.doThisNext = corrected.doThisNext.replace(/\.?\s*$/, "") + " within the next 48 hours.";
      }
    }
    if (!corrected.doThisNext.trim()) {
      ruleViolations.push("actionEmpty");
    }
    corrections.push(`ACTION: corrected (${actionCheck.reasons.join("; ")})`);
  }

  const allFieldsText = `${corrected.decision}\n${corrected.primaryRisk}\n${corrected.why}\n${corrected.whatWouldMakeThisWrong}\n${corrected.doThisNext}`;
  const hasExtraHeaders = /^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d):/im.test(allFieldsText)
    || /SECTION\s+\d+[A-Za-z]?\s*[—–-]/i.test(allFieldsText);
  if (hasExtraHeaders) {
    const stripHeaders = (t: string) => {
      let r = t;
      r = r.replace(/^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d+[A-Za-z]?)[\s:—–-][^\n]*/gim, "");
      r = r.replace(/SECTION\s+\d+[A-Za-z]?\s*[—–-][^\n]*/gi, "");
      return r.trim();
    };
    for (const field of textFields) {
      (corrected as any)[field] = stripHeaders(corrected[field]);
    }
    corrections.push("Removed extra section headers");
  }

  for (const field of textFields) {
    if (/^[-•*]\s/m.test(corrected[field])) {
      (corrected as any)[field] = corrected[field].replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
      corrections.push(`${field}: removed bullet points`);
    }
  }

  for (const field of textFields) {
    if (hasDuplicatedPhrases(corrected[field])) {
      (corrected as any)[field] = removeDuplicatedPhrases(corrected[field]);
      corrections.push(`${field}: removed duplicated phrases`);
    }
  }

  const crossCheck = validateCrossAlignment(corrected);
  if (!crossCheck.valid) {
    for (const f of crossCheck.failures) {
      corrections.push(`CROSS-ALIGNMENT: ${f}`);
    }
  }

  const wordLimited = enforceWordLimit(corrected);
  if (countWords(`${wordLimited.why} ${wordLimited.primaryRisk}`) < countWords(`${corrected.why} ${corrected.primaryRisk}`)) {
    corrections.push("Trimmed output to ≤120 words");
  }
  Object.assign(corrected, wordLimited);

  const totalText = `${corrected.decision} ${corrected.primaryRisk} ${corrected.why} ${corrected.whatWouldMakeThisWrong} ${corrected.doThisNext} ${corrected.confidence}`;
  if (countWords(totalText) > 120) {
    ruleViolations.push("wordLimitExceeded");
  }

  const allPresent = corrected.decision.trim().length > 0
    && corrected.primaryRisk.trim().length > 0
    && corrected.why.trim().length > 0
    && corrected.whatWouldMakeThisWrong.trim().length > 0
    && corrected.doThisNext.trim().length > 0;

  if (!allPresent) ruleViolations.push("fieldsEmpty");

  const noLeakage = !textFields.some(f => containsBannedPhrase(corrected[f]));
  if (!noLeakage) ruleViolations.push("leakage");

  const noGeneric = !textFields.some(f => containsGenericPhrase(corrected[f]));
  if (!noGeneric) ruleViolations.push("generic");

  return { corrections, corrected, ruleViolations };
}

function formatOutput(fields: CorrectedOutput): string {
  return [
    "DECISION:",
    fields.decision,
    "",
    "PRIMARY RISK:",
    fields.primaryRisk,
    "",
    "WHY:",
    fields.why,
    "",
    "WHAT WOULD MAKE THIS WRONG:",
    fields.whatWouldMakeThisWrong,
    "",
    "DO THIS NEXT:",
    fields.doThisNext,
    "",
    "CONFIDENCE:",
    fields.confidence,
  ].join("\n");
}

function attemptReversalRecovery(state: DecisionState): string {
  const candidates = [
    state.pressure.breakpoint,
    state.pressure.criticalFailureMode,
    state.stability.reversalThreshold,
  ].filter((c): c is string => !!c && c.trim().length > 0);

  for (const c of candidates) {
    const cleaned = stripBannedPhrases(c);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const degrading = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "degrading");
  if (degrading.length > 0) return stripBannedPhrases(degrading[0].text);

  const broken = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "broken");
  if (broken.length > 0) return stripBannedPhrases(broken[0].text);

  if (state.monitoring.alertConditions.length > 0) return stripBannedPhrases(state.monitoring.alertConditions[0]);

  return "";
}

function attemptActionRecovery(state: DecisionState): string {
  const candidates = [
    state.execution.doThisNext,
    state.execution.doThisNow,
    ...state.execution.criticalActions,
    state.execution.executionObjective,
  ].filter((a): a is string => !!a && a.trim().length > 0);

  for (const c of candidates) {
    let cleaned = stripBannedPhrases(c);
    for (const banned of BANNED_ACTION_WORDS) {
      if (cleaned.toLowerCase().startsWith(banned)) {
        cleaned = cleaned.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (cleaned.length > 0) cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      }
    }
    if (cleaned.trim() && !containsBannedPhrase(cleaned) && !containsGenericPhrase(cleaned)) return cleaned;
  }
  return "";
}

function attemptWhyRecovery(state: DecisionState): string {
  const parts: string[] = [];
  if (state.dominantConstraint) {
    let c = stripBannedPhrases(state.dominantConstraint);
    c = removeAllParentheses(c);
    c = cleanFragmentedText(c);
    if (c) parts.push(c);
  }
  for (const a of state.activeConstraints) {
    const cleaned = stripBannedPhrases(a);
    if (cleaned && !containsBannedPhrase(cleaned)) {
      parts.push(cleaned);
      if (parts.length >= 3) break;
    }
  }
  if (parts.length < 2) {
    for (const a of state.assumptionStatus.assumptions.filter(x => x.critical && x.status === "holding")) {
      const cleaned = stripBannedPhrases(a.text);
      if (cleaned && !containsBannedPhrase(cleaned)) {
        parts.push(cleaned);
        if (parts.length >= 2) break;
      }
    }
  }
  if (parts.length < 2 && state.pressure.criticalFailureMode) {
    const cleaned = stripBannedPhrases(state.pressure.criticalFailureMode);
    if (cleaned && !containsBannedPhrase(cleaned)) parts.push(cleaned);
  }
  if (parts.length < 2 && state.rejectedAlternative) {
    const cleaned = stripBannedPhrases(state.rejectedAlternative);
    if (cleaned && !containsBannedPhrase(cleaned)) {
      parts.push(`The alternative fails because ${cleaned.charAt(0).toLowerCase()}${cleaned.slice(1)}`);
    }
  }
  if (parts.length === 0) return "";
  let combined = parts.join(". ");
  if (!combined.endsWith(".")) combined += ".";
  return enforceLinearWhy(combined);
}

export function applySynthesisCorrectionLayer(state: DecisionState): CorrectionResult {
  const inputError = validateInputState(state);
  if (inputError) {
    console.error("[SYNTHESIS-CORRECTION] Hard fail —", inputError);
    return {
      success: false,
      output: null,
      correctedFields: null,
      corrections: [],
      hardFail: true,
      hardFailReason: inputError,
    };
  }

  const raw: CorrectedOutput = {
    decision: (state.finalDecision || "").trim(),
    primaryRisk: buildSingleRisk(state),
    why: buildStructuredWhy(state),
    whatWouldMakeThisWrong: buildReversal(state),
    doThisNext: buildAction(state),
    confidence: buildConfidence(state),
  };

  const MAX_PASSES = 3;
  let current = { ...raw };
  const allCorrections: string[] = [];
  let lastRuleViolations: string[] = [];

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    if (!current.whatWouldMakeThisWrong.trim()) {
      current.whatWouldMakeThisWrong = attemptReversalRecovery(state);
      if (current.whatWouldMakeThisWrong) allCorrections.push("REVERSAL: recovered from fallback source");
    }
    if (!current.doThisNext.trim()) {
      current.doThisNext = attemptActionRecovery(state);
      if (current.doThisNext) allCorrections.push("ACTION: recovered from fallback source");
    }
    if (!current.why.trim()) {
      current.why = attemptWhyRecovery(state);
      if (current.why) allCorrections.push("WHY: recovered from fallback source");
    }

    const result = runAllValidators(current, state);
    allCorrections.push(...result.corrections);
    current = result.corrected;
    lastRuleViolations = result.ruleViolations;

    if (result.corrections.length === 0 && result.ruleViolations.length === 0) break;

    if (pass === MAX_PASSES - 1) {
      const emptyFields: string[] = [];
      if (!current.decision.trim()) emptyFields.push("decision");
      if (!current.primaryRisk.trim()) emptyFields.push("primaryRisk");
      if (!current.why.trim()) emptyFields.push("why");
      if (!current.whatWouldMakeThisWrong.trim()) emptyFields.push("whatWouldMakeThisWrong");
      if (!current.doThisNext.trim()) emptyFields.push("doThisNext");

      if (emptyFields.length > 0) {
        console.error("[SYNTHESIS-CORRECTION] Hard fail — could not resolve empty fields:", emptyFields);
        return {
          success: false,
          output: null,
          correctedFields: null,
          corrections: allCorrections,
          hardFail: true,
          hardFailReason: `Unresolvable empty fields after ${MAX_PASSES} correction passes: ${emptyFields.join(", ")}`,
        };
      }

      const blockingViolations = lastRuleViolations.filter(v =>
        ["fieldsEmpty", "leakage", "wordLimitExceeded", "generic"].includes(v)
      );
      if (blockingViolations.length > 0) {
        console.error("[SYNTHESIS-CORRECTION] Hard fail — unresolved blocking violations:", blockingViolations);
        return {
          success: false,
          output: null,
          correctedFields: null,
          corrections: allCorrections,
          hardFail: true,
          hardFailReason: `Unresolved blocking violations after ${MAX_PASSES} correction passes: ${blockingViolations.join(", ")}`,
        };
      }
      if (lastRuleViolations.length > 0) {
        console.warn("[SYNTHESIS-CORRECTION] Non-blocking violations remaining:", lastRuleViolations);
      }
    }
  }

  const output = formatOutput(current);

  if (allCorrections.length > 0) {
    console.log(`[SYNTHESIS-CORRECTION] Applied ${allCorrections.length} corrections:`, allCorrections);
  }

  return {
    success: true,
    output,
    correctedFields: current,
    corrections: allCorrections,
    hardFail: false,
    hardFailReason: null,
  };
}

export function buildCorrectionLayerErrorOutput(reason: string): string {
  const cleanReason = stripBannedPhrases(reason);
  return [
    "DECISION:",
    "Unable to produce a verified output for this question.",
    "",
    "PRIMARY RISK:",
    "The input could not be structured into a complete decision.",
    "",
    "WHY:",
    cleanReason || "Insufficient information to generate a reliable answer.",
    "",
    "WHAT WOULD MAKE THIS WRONG:",
    "Rerunning with clearer input may resolve this.",
    "",
    "DO THIS NEXT:",
    "Resubmit your question with more specific details today.",
    "",
    "CONFIDENCE:",
    "Low",
  ].join("\n");
}
