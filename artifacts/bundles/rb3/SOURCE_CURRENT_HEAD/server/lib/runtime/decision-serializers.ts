import type { DecisionState } from "./decision-state";
import { DecisionTerminalState, mapConfidenceScore, confidenceLabelToScore, resolveTerminalState, type TerminalStateResolution } from "./decision-state";
import { validatePublicSerializerBoundary } from "./decision-validators";
import { applySynthesisCorrectionLayer, buildCorrectionLayerErrorOutput } from "./synthesis-correction-layer";
import { applySynthesisCorrectionLayerMemoized } from "./synthesis-correction-cache";
import type { CorrectedOutput, SemanticHardeningAudit } from "./synthesis-correction-layer";
export type { CorrectedOutput, SemanticHardeningAudit } from "./synthesis-correction-layer";
import type { PublicDecisionDTO } from "../admin-access-control/public-dto";
import { validatePublicSerializerBoundaryStrict, validatePublicDecisionAllowlist, validateNoAdminLeak, AdminDataLeakDetected } from "../admin-access-control/validators";

export interface StrictSerializationResult {
  output: string | null;
  serializerPassed: boolean;
  sharpeningFailed: boolean;
  sharpeningFallbackUsed: boolean;
  strictSerializerUsed: boolean;
  correctedFields: CorrectedOutput | null;
  reconciledConfidenceScore: number | null;
  failureReason: string | null;
  lockedBuilderUsed: boolean;
  /** Forwarded from CorrectionResult — true when enforceWhyLogicCorrectness
   *  exhausted all passes with valid=false (confirmed WHY contradiction).
   *  Phase controller stores this in session AI data; finalization gate reads it
   *  and sets it on TerminalOutcome so persistTerminalOutcome can cap certified → advisory. */
  whyLogicContradicted?: boolean;
}

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
}

type _AssertPublicOutputMatchesDTO = PublicDecisionOutput extends PublicDecisionDTO ? true : never;
const _typeCheck: _AssertPublicOutputMatchesDTO = true as _AssertPublicOutputMatchesDTO;

export const LOCKED_FAILURE_RESPONSE = `We couldn't produce a verified decision for this input.

This may be because the question requires factual verification we can't complete, or the input needs more specific details.

Try resubmitting with more specific details about your situation.`;

export const LOCKED_SECTION_TITLES = [
  "Status strip",
  "Decision",
  "Why this is the right call",
  "Main risk",
  "What would change the answer",
  "What to do next",
  "Trust line",
] as const;

export type LockedSectionTitle = typeof LOCKED_SECTION_TITLES[number];

const HEDGING_WORDS = [
  /\bmight\b/i,
  /\bcould\b/i,
  /\bconsider\b/i,
  /\bit\s+depends\b/i,
  /\blean\s+toward\b/i,
  /\bbetter\s+option\b/i,
  /\bsafer\s+move\b/i,
  /\bfor\s+now\b/i,
  /\blikely\b/i,
  /\bgenerally\b/i,
];

export interface LockedResponseFields {
  decision: string;
  why: string;
  primaryRisk: string;
  reversal: string;
  nextAction: string;
  trustLine: string;
  confidence: "High" | "Medium" | "Low";
  dominantConstraint: string;
  monitorSignal: string;
}

function countSentences(text: string): number {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return 0;
  const matches = cleaned.match(/[^.!?]+[.!?]+/g);
  return matches ? matches.length : (cleaned.length > 0 ? 1 : 0);
}

const ADVISORY_PATTERNS = [
  /\byou\s+should\b/i,
  /\byou\s+could\b/i,
  /\byou\s+might\s+want\s+to\b/i,
  /\bI\s+(?:would\s+)?(?:recommend|suggest|advise)\b/i,
  /\bit\s+(?:is|would\s+be)\s+(?:advisable|recommended|suggested)\b/i,
  /\bmy\s+(?:recommendation|suggestion|advice)\b/i,
];

function containsHedging(text: string): boolean {
  return HEDGING_WORDS.some(pattern => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

function containsAdvisoryFraming(text: string): boolean {
  return ADVISORY_PATTERNS.some(pattern => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

function containsChainedAction(text: string): boolean {
  const chainPatterns = [
    /\bthen\b/i,
    /\bafter\s+that\b/i,
    /\band\s+also\b/i,
    /\bfollowed\s+by\b/i,
    /;\s+\w/,
    /\band\s+(?:ask|call|check|compare|confirm|contact|create|decide|discuss|email|evaluate|explore|find|get|go|identify|look|make|meet|plan|reach|request|research|review|schedule|send|set|speak|start|talk|update|verify|visit|write)\b/i,
  ];
  return chainPatterns.some(p => {
    p.lastIndex = 0;
    return p.test(text);
  });
}

function whyRepeatsDecision(whyText: string, decisionText: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const normWhy = normalize(whyText);
  const normDec = normalize(decisionText);
  if (normDec.length < 10) return false;
  return normWhy.includes(normDec) || normDec.includes(normWhy);
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

function truncateToFirstSentence(text: string): string {
  const match = text.match(/^([^.!?]+[.!?])/);
  return match ? match[1].trim() : text;
}

function truncateToNSentences(text: string, maxSentences: number): string {
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length <= maxSentences) return text;
  return sentences.slice(0, maxSentences).join(" ").trim();
}

function truncateToNWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text;
  return words.slice(0, maxWords).join(" ");
}

// Soft ceiling: remove the most repetitive sentences until under targetWords.
// Preserves at least 2 sentences. Removes sentence only if it has >60% word overlap
// with earlier sentences in the same section (i.e., it's a restatement).
function tightenRepetition(text: string, targetWords: number): string {
  if (countWords(text) <= targetWords) return text;

  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length <= 2) return text;

  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();

  let result = [...sentences];
  let attempts = 0;
  const maxAttempts = result.length - 2;

  while (countWords(result.join(" ")) > targetWords && attempts < maxAttempts) {
    let mostRepetitiveIdx = -1;
    let highestOverlap = 0;

    for (let i = 1; i < result.length; i++) {
      const current = normalize(result[i]);
      const currentWords = new Set(current.split(/\s+/).filter(w => w.length > 3));
      if (currentWords.size === 0) continue;

      let overlapCount = 0;
      const prior = result.slice(0, i).map(normalize).join(" ");
      for (const w of currentWords) {
        if (prior.includes(w)) overlapCount++;
      }
      const overlapRatio = overlapCount / currentWords.size;
      const EPSILON = 1e-9;

      if (overlapRatio > highestOverlap && overlapRatio >= 0.6 - EPSILON) {
        highestOverlap = overlapRatio;
        mostRepetitiveIdx = i;
      }
    }

    if (mostRepetitiveIdx === -1) break;
    result.splice(mostRepetitiveIdx, 1);
    attempts++;
  }

  return result.join(" ").trim();
}

// Computes word overlap ratio between two texts (ignoring short words).
// Returns a ratio between 0 and 1 where 1 = complete overlap.
function computeWordOverlap(a: string, b: string): number {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const wordsA = new Set(normalize(a).split(/\s+/).filter(w => w.length > 3));
  const wordsB = new Set(normalize(b).split(/\s+/).filter(w => w.length > 3));
  if (wordsA.size === 0) return 0;
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }
  return intersection / Math.min(wordsA.size, wordsB.size);
}

// Strip a "Risk:" raw label prefix if the content was passed as a labeled field value.
function stripRiskPrefix(text: string): string {
  return text.replace(/^[Rr]isk:\s*/i, "").trim();
}

// Sanitize a constraint string for use in output templates.
// Produces a coherent ≤7-word noun/gerund phrase that slots naturally into templates like
// "If [result], this decision can reverse." or "[result] is the immediate constraint."
// Session 955 failure: bare-verb stripping produced "remain in your current" — a broken fragment.
// This version normalises bare verbs to gerunds and validates the result is a noun phrase.
function sanitizeConstraintForTemplate(constraint: string): string {
  // Step 0 — Strip bullet markers and synthesis-layer label prefixes before any further processing.
  // The synthesis layer often wraps the constraint in a bullet list item with a descriptive label
  // (e.g. "- Negative or limiting aspect: 'I'm not really growing.'") which fails the positive guard.
  let raw = constraint.replace(/\.$/, "").trim();
  raw = raw.replace(/^[-•*·]\s+/, "");
  raw = raw.replace(/^(?:Negative or limiting aspect|Positive aspect|Dominant constraint|Key factor|Constraint|Primary constraint|Critical factor|Binding constraint|Core constraint|Main constraint|Central constraint|Limiting factor):\s*/i, "");
  raw = raw.replace(/^(['"])(.+)\1$/, "$2").trim();

  let s = stripRiskPrefix(raw);

  // Step 1 — Trim at first comma/semicolon when text opens with first-person ("I've ..., but ...")
  if (/^I(?:'ve|'m|'ll|'d|\s+have|\s+am|\s+was|\s+need|\s+want|\s+can|\s+could|\s+will)\b/i.test(s)) {
    const delimIdx = s.search(/[,;]/);
    if (delimIdx > 10) s = s.substring(0, delimIdx).trim();
  }

  // Step 2 — Strip first-person pronoun + auxiliary forms
  s = s
    .replace(/^I(?:'ve been|'m being| have been| am being)\s+offered\s+/i, "the offer of ")
    .replace(/^I(?:'ve| have| had)\s+(been\s+)?/i, "")
    .replace(/^I(?:'m| am| was| will be)\s+/i, "")
    .replace(/^I\s+/i, "")
    .trim();

  // Step 3 — Normalise bare modal/infinitive openings into noun/gerund phrases.
  // "need to X"   → "the need to X"
  // "want to X"   → "the desire to X"
  // "have to X"   → "the need to X"
  // "remain X"    → "remaining X"
  // "keep X"      → "keeping X"
  // etc.
  s = s
    .replace(/^(?:need|have|got)\s+to\s+/i, "the need to ")
    .replace(/^want\s+to\s+/i, "the desire to ")
    .replace(/^wish\s+to\s+/i, "the desire to ")
    .replace(/^choose\s+to\s+/i, "choosing to ")
    .replace(/^decide\s+to\s+/i, "deciding to ")
    .replace(/^remain\b/i, "remaining")
    .replace(/^keep\b/i, "keeping")
    .replace(/^stay\b/i, "staying")
    .replace(/^leave\b/i, "leaving")
    .replace(/^take\b/i, "taking")
    .replace(/^start\b/i, "starting")
    .replace(/^stop\b/i, "stopping")
    .replace(/^continue\b/i, "continuing")
    .replace(/^accept\b/i, "accepting")
    .replace(/^decline\b/i, "declining")
    .replace(/^commit\b/i, "committing")
    .replace(/^pursue\b/i, "pursuing")
    .replace(/^reject\b/i, "rejecting")
    .replace(/^hold\b/i, "holding")
    .trim();

  // Step 3b — Strip parenthetical content before word-capping.
  // Constraints like "Disruption of current growth trajectory (inferred estimate: 12%)" contain
  // parentheticals that survive the word cap as unclosed fragments, then break template sentences.
  // Strip all parenthetical groups (open or closed) before any further processing.
  s = s.replace(/\s*\([^)]*\)?\s*/g, " ").trim();

  // Step 4 — Smart cap so the phrase slots naturally into templates.
  // For modal/infinitive forms ("the need to [verb]", "the desire to [verb]", "choosing to [verb]"),
  // cut at "to [verb]" so we don't produce awkward mid-prepositional phrases.
  // For gerund/noun phrases, cap at 6 words.
  const infMatch = s.match(/^((?:the\s+\w+|[\w]+ing)\s+to\s+\w+)/i);
  if (infMatch) {
    s = infMatch[1].trim(); // e.g. "the need to remain", "the desire to keep"
  } else {
    const words = s.split(/\s+/).filter(Boolean);
    if (words.length > 6) s = words.slice(0, 6).join(" ");
  }

  // Step 5 — Validate: result must start with an article, gerund (-ing word), or recognisable
  // noun-phrase opener. Bare conjugated verbs ("need", "remain", etc.) signal normalisation failed.
  //
  // Two-part check:
  //   (a) Positive guard — phrase must open with article, gerund, or common noun-starter.
  //   (b) Negative guard — phrase must NOT open with a bare present-tense verb.
  const ARTICLE_GERUND_NOUN_START =
    /^(?:the\s|a\s|an\s|[\w]+ing\s|[\w]+ed\s|[\w]+ness\b|[\w]+tion\b|[\w]+ity\b|[\w]+ment\b|[A-Z]{2,}|financial|parental|professional|personal|physical|emotional|legal|medical|structural|time|lack|absence|risk|pressure|trade|cost|debt|cash|income|career|family|health|market|resource|schedule|contract|current|prior|ongoing|available)/;
  const startsWithBareVerb = /^(?:need|want|have|keep|stay|leave|take|start|stop|remain|continue|accept|decline|commit|pursue|reject|hold|choose|decide|go|do|make|get|give|put|set|run|let|come|see|try|use|find|know|think|feel|become|show|hear|help|talk|work|move|pay|meet|include|believe|allow|lead|understand|watch|follow|develop|create|provide|consider|appear|suggest|require|build|bring|establish|offer|expect|serve|turn|grow|add|change|reduce|increase|support|apply|enable)\b/i;
  if (!s || s.length < 4 || !ARTICLE_GERUND_NOUN_START.test(s) || startsWithBareVerb.test(s)) {
    return "the binding constraint";
  }

  return s;
}

// ── Tasks #1697 + #1700 — Domain-aware output shaping ────────────────────────────────────────────
//
// Inline domain classifier for decision output structure and rhetorical shaping.
// Kept separate from final-answer-synthesizer.ts to avoid circular dependency.
// Covers the domains that have structural impact on decision output:
//   - grief_loss:    acknowledgment-first, no obligation framing, no urgency
//   - relationship:  psychologically observant, holds complexity
//   - health_values: tension-aware, does not resolve prematurely
//   - career:        decisive, tradeoff-focused
//   - financial:     math-grounded, tradeoff-focused
//   - startup:       operationally compressed, constraint-driven
//   - general:       standard 4-element template (existing behavior)
//
// Anti-cadence detection (#1700): detects LLM-native rhetorical defaults
// ("on one hand / on the other hand", "ultimately depends on your values",
//  "both sides") and forces a domain-aware rewrite rather than passing through.
export type DecisionOutputDomain =
  | "grief_loss"
  | "relationship"
  | "health_values"
  | "career"
  | "financial"
  | "startup"
  | "general";

// @internal — exported for unit testing only
export function classifyDecisionOutputDomain(userInput: string): DecisionOutputDomain {
  const lower = (userInput || "").toLowerCase();
  // grief/loss must come first — highest structural impact on framing
  if (/\b(died|death|dying|passed away|lost (my|our|a)\b|miscarriage|bereavement|grieving|grief|funeral|widow|widower|mourn\w*|bereave\w*|suicide\b|suicidal)\b/i.test(lower)) {
    return "grief_loss";
  }
  // Relationship / interpersonal
  if (/\b(partner|spouse|husband|wife|marriage|divorce|breakup|break[ -]up|boyfriend|girlfriend|dating|ex[ -]|cheating|infidelity|affair|friendship|friend of)\b/i.test(lower)) {
    return "relationship";
  }
  // Health / ethics / values
  if (/\b(diagnosis|therapist|psychiatrist|medication|treatment|medical|hospital|cancer|disability|mental health|dementia|alzheimer|chronic|terminal|ethics|moral\w*|conscience|whistleblow\w*|cover.?up)\b/i.test(lower)) {
    return "health_values";
  }
  // Career
  if (/\b(job|career|promotion|salary|manager|boss|quit|resign|workplace|fired|layoff|employer|performance review|passed over)\b/i.test(lower)) {
    return "career";
  }
  // Financial
  if (/\b(debt|savings|invest\w*|money|loan|mortgage|financial|afford\w*|budget|income|expense|credit card|interest rate|down payment)\b/i.test(lower)) {
    return "financial";
  }
  // Startup
  if (/\b(startup|founder|runway|b2b|saas|investor|venture|series [a-d]|co-?founder|bootstrap|arr|burn rate)\b/i.test(lower)) {
    return "startup";
  }
  return "general";
}

/**
 * Task #1700 — Anti-cadence detection.
 * Returns true when the LLM WHY contains recognizable LLM-native rhetorical defaults:
 *   - "on one hand / on the other hand" balancing
 *   - "ultimately depends on your values / situation"
 *   - "both sides" non-resolution
 *   - "it's important to consider both" framing
 * These patterns indicate the LLM produced a balanced-perspective non-answer
 * rather than a committed position, even if the output passes length checks.
 */
// @internal — exported for unit testing only
export function containsLlmCadence(why: string): boolean {
  const w = why.toLowerCase();
  return (
    /on one hand\b.*\bon the other hand\b/s.test(w) ||
    /\bultimately (it )?depends on (your|the) (values?|situation|priorities?|circumstances?|personal|individual)\b/.test(w) ||
    /\bboth sides\b/.test(w) ||
    /\bit'?s important to (consider|weigh|balance) (both|all|every)\b/.test(w) ||
    /\bon one hand\b/.test(w) ||
    /\bon the other hand\b/.test(w)
  );
}

/**
 * Task #1700 — Domain-aware WHY prompt guidance.
 *
 * Returns domain-specific anti-cadence and rhetorical instructions for injection
 * into the synthesis prompt BEFORE the LLM generates the WHY field. This prevents
 * the LLM from producing its default balanced-perspective, structured-essay cadence
 * ("on one hand / on the other hand", "ultimately depends on your values") in the
 * first place — rather than relying solely on post-generation detection and replacement.
 *
 * Instructions explicitly NAME the forbidden patterns so the LLM recognizes and
 * avoids them, not just "be natural" or "be direct."
 *
 * @internal — exported for unit testing and prompt injection
 */
export function getDomainWhyGuidance(domain: DecisionOutputDomain): string {
  switch (domain) {
    case "grief_loss":
      return `
WHY FIELD — GRIEF/LOSS DOMAIN (NON-NEGOTIABLE):
- Acknowledgment of emotional weight PRECEDES any analysis. Do NOT open with action items, timelines, or tradeoff cost analysis.
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" — this is a grief situation, not a pros/cons comparison
  · "Ultimately it depends on your values" — the situation has weight, not undecided values
  · "The timing dimension matters" / "cost of delay" — grief has no optimal schedule
  · "Acting wrong is recoverable; acting too late" — do not impose urgency where none exists
  · "What to do next" obligation framing — no mandatory action roadmaps
- Pacing: slow, grounded, specific. No structured-essay intro/body/conclusion rhythm.
- Tone: weight without resolution pressure. Do not try to "fix" grief with strategy.
`.trim();

    case "relationship":
      return `
WHY FIELD — RELATIONSHIP DOMAIN (NON-NEGOTIABLE):
- Psychologically observant. Hold the complexity without collapsing it into a verdict.
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" — relationships are not pros/cons lists
  · "Ultimately it depends on your values/priorities" — the situation has a real shape; name it
  · "Both sides have valid points" / "both are valid considerations" — this is a non-answer
  · "It's important to consider both" framing
  · Career-domain language: "opportunity cost", "timing window", "cost of delay", "acting too late"
  · Generic relationship advice ("communication", "boundaries") unless the user named those
- Pacing: holds tension rather than resolving it prematurely. Two true things can coexist.
- Tone: observant and specific to the relational dynamic described, not generic.
`.trim();

    case "health_values":
      return `
WHY FIELD — HEALTH/ETHICS/VALUES DOMAIN (NON-NEGOTIABLE):
- Tension-aware. Both paths carry real costs; acknowledge this before analysis.
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" — name the tension directly, don't balance-sheet it
  · "Ultimately it depends on your values" — describe what the values conflict actually is
  · "The timing dimension matters" — medical and ethical decisions are not opportunity windows
  · "Cost of delay" framing applied to medical or ethical choices
  · Business/career/startup language imposed on medical or ethical situations
  · Premature resolution that papers over genuine moral or clinical weight
- Pacing: deliberate. Resolution should feel earned, not compressed.
- Tone: sober, stakes-aware, specific to the actual situation. Not moralistic.
`.trim();

    case "financial":
      return `
WHY FIELD — FINANCIAL DOMAIN (NON-NEGOTIABLE):
- Math-grounded. The numbers and asymmetries drive the analysis, not emotional hedging.
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" balanced framing — show the math asymmetry instead
  · "Ultimately it depends on your values" — financial decisions have calculable consequences
  · "Consider both options carefully" without a directional conclusion
  · Emotional language imported from non-financial contexts
  · Generic financial advice not grounded in the specific numbers or structure named
- Pacing: direct, compressed, asymmetry-first. Name the specific recoverable vs unrecoverable gap.
- Tone: precise, tradeoff-focused. No hedging padded with balanced framing.
`.trim();

    case "startup":
      return `
WHY FIELD — STARTUP DOMAIN (NON-NEGOTIABLE):
- Operationally compressed. Constraint-driven. Urgency is real; name the constraint directly.
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" — operators make calls, not balance sheets
  · "Ultimately it depends on your situation/priorities" — startup windows are time-bounded; name them
  · "Consider both paths carefully" without a conclusion
  · Generic business advice not grounded in the specific operational constraint
  · Structured-essay paragraph rhythm (intro → balanced body → hedged conclusion)
- Pacing: short sentences. Operational urgency. No philosophical hedging.
- Tone: compressed, specific, constraint-first.
`.trim();

    default:
      return `
WHY FIELD — DECISION DOMAIN (NON-NEGOTIABLE):
- FORBIDDEN PATTERNS — do not produce these under any circumstances:
  · "On one hand... on the other hand" balancing — take a position, name the deciding variable
  · "Ultimately it depends on your values/situation/priorities" — this is a non-answer; resolve it
  · "Both options have merit" without reaching a conclusion
  · "It's important to consider both" framing
  · Structured-essay paragraph rhythm: intro → equal coverage of both sides → hedged conclusion
- The WHY must open with the deciding variable — the single factor that makes this call correct NOW.
- Pacing: committed, direct. Reasoning should feel compressed and specific, not surveyed.
`.trim();
  }
}

/**
 * Task #1697/#1700 — Domain-aware WHY template.
 * Returns a domain-specific WHY body when the LLM output fails quality checks
 * or contains LLM-native cadence patterns. Replaces the generic 4-element template
 * for grief/loss, relationship, and health/values domains where the generic
 * career-shaped template ("timing dimension", "cost of delay") is inappropriate.
 */
function buildDomainAwareWhyTemplate(
  effectiveConstraint: string,
  reversalHint: string,
  domain: DecisionOutputDomain,
): string {
  const cap = effectiveConstraint
    ? effectiveConstraint[0].toUpperCase() + effectiveConstraint.slice(1)
    : "";

  // Reversal condition — extract from reversal hint if available
  let reversalPhrase = "the pressure resolves or a materially better path opens up";
  if (reversalHint && reversalHint.trim().length > 10) {
    const firstSeg = reversalHint.split(/[.;]|\bor\b|\band\b/i)[0]
      .trim()
      .toLowerCase()
      .replace(/^if\s+/i, "")
      .replace(/[.!?]+$/, "");
    if (firstSeg.length > 8 && firstSeg.length < 90) {
      reversalPhrase = firstSeg;
    }
  }

  switch (domain) {
    case "grief_loss":
      // Acknowledgment-first. No urgency. No timing. No "cost of delay". No action obligations.
      if (!cap) {
        return (
          "There is no timeline on grief and no wrong way to move through it. " +
          "What you're carrying doesn't need to be resolved — it needs to be held. " +
          "That shifts if how you're coping stops being sustainable, or if the weight starts interfering with things you can't set aside."
        );
      }
      return (
        `${cap} is what makes this genuinely hard — not a problem to fix, but a weight to carry. ` +
        `Grief doesn't move on schedule, and what you're feeling doesn't need to be explained or defended. ` +
        `That changes if ${reversalPhrase}.`
      );

    case "relationship":
      // Psychologically observant. Holds complexity without collapsing it.
      if (!cap) {
        return (
          "Relationships hold more than one true thing at a time. " +
          "The difficulty here is real and not resolvable by logic alone — " +
          "that complexity is the situation being seen clearly, not a sign of confusion. " +
          "That changes if the core conditions shift."
        );
      }
      return (
        `${cap} is the real tension here — not a failure of logic, but a genuine structural conflict. ` +
        `Relationships hold more than one true thing at a time, and this is one of those situations where both things are true simultaneously. ` +
        `That changes if ${reversalPhrase}.`
      );

    case "health_values":
      // Tension-aware. Does not resolve prematurely. Holds the weight of both sides.
      if (!cap) {
        return (
          "The tension here is real and not resolvable by choosing correctly. " +
          "Both paths carry costs, and the stakes run in both directions. " +
          "The question is which cost is more recoverable — not which path is clean. " +
          "That shifts if the circumstances change materially."
        );
      }
      return (
        `${cap} is the governing pressure, and the stakes run in both directions. ` +
        `This is a situation where the right answer carries a real cost — the question is which cost is more recoverable. ` +
        `That changes if ${reversalPhrase}.`
      );

    case "financial":
      // Math-grounded. No emotional hedging. Tradeoff-focused.
      if (!cap) {
        return (
          "The math matters more than the feeling here. " +
          "Delay compounds costs in both directions — not acting is still a choice with a cost. " +
          "The asymmetry between recoverable and unrecoverable outcomes drives this call. " +
          "That changes if the underlying numbers shift."
        );
      }
      return (
        `${cap} is the deciding variable — the math changes faster than most people account for when the cost of delay is factored in. ` +
        `The asymmetry between recoverable and unrecoverable outcomes drives this call. ` +
        `That changes if ${reversalPhrase}.`
      );

    case "startup":
      // Operationally compressed. Constraint-driven. No emotional hedging.
      if (!cap) {
        return (
          "Options that look open today may not be in 90 days. " +
          "The constraint is real, and the current path addresses it before alternatives narrow. " +
          "Acting wrong is recoverable; running out of time often is not. " +
          "That changes if the core constraint resolves first."
        );
      }
      return (
        `${cap} is the operational constraint — the current path addresses it before alternatives narrow. ` +
        `Options that exist today may not exist in 90 days. ` +
        `That changes if ${reversalPhrase}.`
      );

    default:
      // Standard 4-element template (career / general) — existing behavior
      if (!cap) {
        return "This decision has a timing dimension that matters. Delay compresses the available options and raises the cost of every move made afterward. Acting wrong is recoverable; acting too late often is not — and that asymmetry drives this call. That changes if a materially better path emerges or the underlying pressure resolves on its own.";
      }
      return rebuildWhyFromConstraint(effectiveConstraint, effectiveConstraint, domain);
  }
}

// Derive a real constraint from the decision tension when the sanitizer returns a placeholder.
// Identifies the highest-signal tension axis (growth, pressure, financial, flexibility, commitment)
// and constructs "[ConstraintLabel] creates a [near-term/long-term] constraint that outweighs [OverrideLabel]".
// Returns { shortForm } — used in WHY/Risk/bullet templates.
// Never returns "the binding constraint" or "the immediate constraint".
function deriveTensionConstraint(decision: string, context: string): { shortForm: string } {
  const text = (decision + " " + context).toLowerCase();
  const isStaying = /\b(?:stay|remain|keep|decline|hold|avoid|pass on|pass up)\b/i.test(decision);

  // Labels are intentionally neutral so they read correctly across all decision types
  // (career, business, personal finance, etc.) without requiring domain detection.
  // Career-specific phrases like "current role" and "new role" were removed because
  // this function is a universal fallback — injecting career copy into a business or
  // personal-finance decision produces nonsensical output.
  const axes = [
    {
      name: "growth",
      score: (text.match(/\b(?:stable|stability|manageable|current role|stagnant|stagnation|plateau|comfort zone|not growing|limited growth)\b/g) || []).length
           + (text.match(/\b(?:grow|growing|growth|advance|advancement|career|forward|progress|trajectory|potential|opportunity)\b/g) || []).length,
      forwardConstraint: "The long-term upside ceiling of the current path",
      stayConstraint:    "The execution risk of the alternative path",
      forwardOverride:   "short-term stability",
      stayOverride:      "the potential upside of moving forward",
      horizon:           "long-term",
    },
    {
      name: "pressure",
      score: (text.match(/\b(?:pressure|demanding|demands|stress|burnout|intense|overload|workload|exhaustion|overwhelm)\b/g) || []).length
           + (text.match(/\b(?:balance|flexibility|manageable|recovery|sustainable|lighter)\b/g) || []).length,
      forwardConstraint: "The compounding cost of sustained pressure",
      stayConstraint:    "The operational load of the alternative path",
      forwardOverride:   "near-term resource availability",
      stayOverride:      "near-term stability",
      horizon:           "near-term",
    },
    {
      name: "financial",
      score: (text.match(/\b(?:lower pay|underpaid|pay gap|compensation gap|salary cut|pay cut|current income)\b/g) || []).length
           + (text.match(/\b(?:higher pay|higher-paying|salary|compensation|income|earnings|bonus|raise|financial)\b/g) || []).length,
      forwardConstraint: "The financial exposure of the chosen path",
      stayConstraint:    "The financial risk of the alternative approach",
      forwardOverride:   "near-term financial stability",
      stayOverride:      "the higher upside of moving forward",
      horizon:           "long-term",
    },
    {
      name: "flexibility",
      score: (text.match(/\b(?:inflexible|rigid|demanding schedule|long hours|time demands|commute|travel requirement)\b/g) || []).length
           + (text.match(/\b(?:freedom|flexibility|flexible|autonomy|work-life|remote|hybrid|schedule)\b/g) || []).length,
      forwardConstraint: "The constraint on available options",
      stayConstraint:    "The rigidity of the current path",
      forwardOverride:   "current operational capacity",
      stayOverride:      "strategic agility",
      horizon:           "near-term",
    },
    {
      name: "commitment",
      score: (text.match(/\b(?:irreversible|permanent|locked in|exit|lose|losing|burned bridges|no going back)\b/g) || []).length
           + (text.match(/\b(?:opportunity|chance|momentum|advantage|leverage|unique|rare|limited time)\b/g) || []).length,
      forwardConstraint: "Irreversible commitment in this path",
      stayConstraint:    "Risk of missing a time-limited opportunity",
      forwardOverride:   "remaining in a known situation",
      stayOverride:      "current certainty",
      horizon:           "near-term",
    },
  ];

  const best = axes.reduce((top, ax) => ax.score > top.score ? ax : top, axes[0]);

  // Zero-signal guard: if no axis has any signal, return the specified final fallback.
  // This must never appear when tension is detectable — only when all axis scores are 0.
  // Task #1376 Fix-D: the previous fallback was a full declarative sentence
  // ("The decision tradeoff creates a real constraint that must be resolved").
  // When used as `effectiveConstraint` in noun-phrase template slots (e.g.
  // "If ${shortForm.toLowerCase()} shifts…"), it produced broken grammar:
  // "If the decision tradeoff creates a real constraint that must be resolved
  // shifts, this decision can reverse." Fix: use a short noun phrase instead so
  // the string slots cleanly into all template positions.
  if (best.score === 0) {
    const zeroFallback = "the core decision tradeoff";
    console.log(`[TENSION-RESOLVER] zero-signal: no tension axis detected — using noun-phrase fallback: "${zeroFallback}"`);
    return { shortForm: zeroFallback };
  }

  const constraintLabel = isStaying ? best.stayConstraint : best.forwardConstraint;
  const overrideLabel   = isStaying ? best.stayOverride   : best.forwardOverride;
  const fullPhrase      = `${constraintLabel} creates a ${best.horizon} constraint that outweighs ${overrideLabel}`;
  console.log(`[TENSION-RESOLVER] derived constraint from ${best.name} axis (${best.score} signals): "${fullPhrase}"`);

  // Validate: shortForm must be ≤ 15 words per spec.
  const shortFormWords = constraintLabel.split(/\s+/).filter(Boolean).length;
  if (shortFormWords > 15) {
    const trimmed = constraintLabel.split(/\s+/).slice(0, 15).join(" ");
    console.error(`[TENSION-RESOLVER] shortForm exceeded 15 words (${shortFormWords}) — trimmed to: "${trimmed}"`);
    return { shortForm: trimmed };
  }

  return { shortForm: constraintLabel };
}

// Task #1696 — Banned WHY template phrases.
// These are verbatim or near-verbatim fragments from the buildDomainAwareWhyTemplate
// career/general path. When the LLM echoes them, the output is not genuine LLM
// reasoning — it is template contamination that should fall through to the template
// path rather than be passed through as clean LLM copy.
const WHY_BANNED_TEMPLATE_PHRASES = [
  /\bthis decision has a timing dimension that matters\b/i,
  /\bdelay compresses the available options\b/i,
  /\bacting wrong is recoverable;\s*acting too late\b/i,
  /\bacting wrong is recoverable;\s*running out of time\b/i,
  /\bthat asymmetry drives this call\b/i,
  /\bis the deciding variable in this call\b/i,
  /\boptions that exist today may not exist in 90 days\b/i,
  /\bthe current path addresses it before alternatives narrow\b/i,
  /\bgrief doesn'?t move on schedule\b/i,
  /\bthe tension here is real and not resolvable by choosing correctly\b/i,
  /\bthe math matters more than the feeling here\b/i,
];

// Returns true when the LLM WHY contains a verbatim fragment from our own
// buildDomainAwareWhyTemplate output, indicating template contamination.
function containsTemplateInjection(why: string): boolean {
  return WHY_BANNED_TEMPLATE_PHRASES.some(p => {
    p.lastIndex = 0;
    return p.test(why);
  });
}

// Build WHY from a pre-resolved effective constraint — bypasses the sanitizer.
// Builds the WHY section with semantic substance.
// Primary path: pass through LLM WHY if it is clean and has ≥ 3 sentences.
// Fallback: build a 3-element template — (1) naming the core tradeoff,
// (2) explaining why this path wins NOW, (3) the main condition that overturns it.
// Per protocol spec, 4-sentence minimum is a backup floor; the 3 semantic elements
// are the primary enforcement rule — a sentence count alone cannot satisfy the requirement.
function buildSemanticWhy(
  llmWhy: string,
  effectiveConstraint: string,
  reversalHint: string,
  domain: DecisionOutputDomain = "general",
): string {
  // ── Try to pass through LLM WHY if it has substantive content ───────────────────────────────
  // Minimum bar: 2 sentences AND 150 characters — anything below is treated as thin content.
  const contaminated = isWhyContaminatedWithRisk(llmWhy) || isWhyFirstPersonEcho(llmWhy);
  const echoesConstraint = isWhyEchoingConstraint(llmWhy, effectiveConstraint);
  const sentences = countSentences(llmWhy);
  // Task #1700 — anti-cadence check: LLM output may pass length checks but still contain
  // LLM-native balanced-perspective defaults ("on one hand / on the other hand",
  // "ultimately depends on your values"). These are rejected and replaced with a
  // domain-aware rewrite that takes a committed position.
  const hasCadence = containsLlmCadence(llmWhy);
  // Task #1696 — banned template phrase check: LLM output that echoes our own template
  // sentences is not genuine LLM reasoning. Reject it so the domain-aware template
  // path produces the appropriate framing rather than recycling template scaffolding.
  const hasTemplatePhrases = containsTemplateInjection(llmWhy);

  // Pass through if: clean + not echoing + no LLM-default cadence + no template phrases
  // + (≥2 sentences at 150 chars, OR 1 very long sentence at 250 chars).
  const passesLength = (sentences >= 2 && llmWhy.length > 150) || (sentences >= 1 && llmWhy.length > 250);
  if (!contaminated && !echoesConstraint && !hasCadence && !hasTemplatePhrases && passesLength) {
    console.log(`[LOCKED-BUILDER] WHY: LLM output passes quality check (${sentences} sentences, ${llmWhy.length} chars, domain=${domain}) — using LLM copy`);
    return llmWhy;
  }

  const reason = contaminated
    ? "contaminated (risk framing or first-person)"
    : echoesConstraint
    ? "echoes constraint verbatim"
    : hasCadence
    ? "LLM-default cadence detected (balanced-perspective non-answer)"
    : hasTemplatePhrases
    ? "banned template phrases detected (template contamination)"
    : `thin LLM output (${sentences} sentence(s), ${llmWhy.length} chars — min 2 sentences / 150 chars, or 1 sentence / 250 chars)`;
  console.log(`[LOCKED-BUILDER] WHY: LLM output rejected (${reason}, domain=${domain}) — building domain-aware template`);

  // ── Template path: domain-aware semantic content guarantee ──────────────────────────────────
  // Task #1697/#1700 — Route to domain-specific template instead of the generic career-shaped
  // 4-element template. The career/general template is preserved inside buildDomainAwareWhyTemplate
  // as the default case, maintaining backward compatibility while enabling grief/loss/relationship/
  // health domain framing that does not inherit career rhetorical defaults.
  return buildDomainAwareWhyTemplate(effectiveConstraint, reversalHint, domain);
}

// Legacy alias — kept for the banned-phrase guard call site (line 798).
// Delegates to buildSemanticWhy with empty reversal hint.
function buildWhyFromEffective(effectiveConstraint: string, domain?: DecisionOutputDomain): string {
  return buildSemanticWhy("", effectiveConstraint, "", domain);
}

// Selects a tangible, semantically appropriate verb for the risk reversal sentence
// based on keywords in the constraint label. Makes the risk feel specific, not generic.
function selectRiskVerb(label: string): string {
  const l = label.toLowerCase();
  if (/\b(cash|cost|debt|budget|income|salary|revenue|margin|profit|fund|loan|expense|financial|money|capital)\b/.test(l)) {
    return "resolves";
  }
  if (/\b(growth|opportunity|demand|market|expansion|performance|career|role|promotion|improve)\b/.test(l)) {
    return "improves";
  }
  if (/\b(risk|threat|fail|loss|crisis|pressure|unstable|volatile|danger|exposure)\b/.test(l)) {
    return "materializes";
  }
  return "changes";
}

// Canonical risk formatter — always called, never conditional.
// Produces a single "If [condition], this decision can reverse." sentence ≤ 20 words.
// The raw LLM risk string is used only to attempt extraction of an independent condition;
// it is never passed through as final copy.
function rewriteMalformedRisk(
  risk: string,
  decision: string,
  constraint: string,
  effectiveConstraintOverride?: string,
): { rewritten: string; strategy: "condition-extracted" | "constraint-derived" } {
  // Use the pre-resolved effective constraint if provided — bypasses the internal sanitizer call.
  // Otherwise fall back to sanitizing the raw constraint string.
  const conditionLabel = (effectiveConstraintOverride && effectiveConstraintOverride.length > 5)
    ? effectiveConstraintOverride
    : sanitizeConstraintForTemplate(constraint);

  const isPlaceholder = conditionLabel === "the binding constraint" || conditionLabel === "the immediate constraint";
  const label = (conditionLabel.length > 5 && !isPlaceholder)
    ? conditionLabel.toLowerCase()
    : "the primary condition";

  const verb = selectRiskVerb(label);
  const rewritten = `If ${label} ${verb}, this decision can reverse.`;
  return { rewritten, strategy: (conditionLabel.length > 5 && !isPlaceholder) ? "condition-extracted" : "constraint-derived" };
}

function stripHedgingFromText(text: string): string {
  let result = text;
  for (const pattern of HEDGING_WORDS) {
    result = result.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }
  return result;
}

function stripAdvisoryFramingFromText(text: string): string {
  let result = text;
  for (const pattern of ADVISORY_PATTERNS) {
    result = result.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }
  if (result.length < 5 && text.length >= 5) return text;
  return result;
}

function stripChainedActionFromText(text: string): string {
  const chainSplitPatterns = [
    /\s*;\s+\w.*/,
    /\s+then\b.*/i,
    /\s+after\s+that\b.*/i,
    /\s+and\s+also\b.*/i,
    /\s+followed\s+by\b.*/i,
  ];
  let result = text;
  for (const p of chainSplitPatterns) {
    if (p.test(result)) {
      const cleaned = result.replace(p, "").trim();
      if (cleaned.length >= 10) {
        result = cleaned;
        break;
      }
    }
  }
  const andVerbPattern = /\s+and\s+(?:ask|call|check|compare|confirm|contact|create|decide|discuss|email|evaluate|explore|find|get|go|identify|look|make|meet|plan|reach|request|research|review|schedule|send|set|speak|start|talk|update|verify|visit|write)\b.*/i;
  if (andVerbPattern.test(result)) {
    const cleaned = result.replace(andVerbPattern, "").trim();
    if (cleaned.length >= 10) result = cleaned;
  }
  return result;
}

function stripConfidenceLabelsFromText(text: string): string {
  return text.replace(/\bconfidence:\s*(?:high|medium|low)\b/gi, "").replace(/\s{2,}/g, " ").trim();
}

// Words that indicate a false "or" split (comparative/continuation, not clause boundary)
const REVERSAL_SPLIT_DENY_STARTS = /^(greater|less|more|fewer|better|worse|higher|lower|smaller|larger|equal|additional|alternative|reduced|increased|similar|comparable|equivalent|fewer|and\s)/i;

// Normalize raw reversal text before splitting into bullets.
// Two-pass approach:
//   Pass 1 — structural: semicolons → ", ", em-dash → ", ", collapse spaces.
//   Pass 2 — artifact cleanup: collapse duplicate commas and comma-space runs left by pass 1.
function normalizeReversalText(text: string): string {
  // Pass 1 — structural replacements.
  // Semicolons → ", " (comma-space) guarantees space is present even for tight input like "a;b".
  let s = text
    .replace(/;/g, ", ")
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  // Pass 2 — artifact cleanup: collapse ", ," and tighten comma spacing.
  s = s
    .replace(/,\s*,+/g, ",")
    .replace(/,\s{2,}/g, ", ")
    .trim();
  return s;
}

// Strip trailing dangling conjunctions and punctuation from a bullet (repair, not discard).
// E.g. "X occurs, Y resolves, and" → "X occurs, Y resolves"
// Order: strip conjunction first, then re-strip any punctuation left behind by the removal.
// A second comma/semicolon strip is necessary because ", and" → ", " (comma remains).
function repairBulletEnding(b: string): string {
  return b
    .replace(/\b(?:and|or|but)\s*$/i, "")  // strip trailing conjunction
    .replace(/[,;]\s*$/, "")               // strip trailing , or ; (may be exposed after above)
    .replace(/\s+[—-]\s*$/, "")            // strip trailing em/en-dash
    .replace(/[,;]\s*$/, "")               // second pass: handle e.g. ", —" → "," left by dash strip
    .trim();
}

// Orphan-fragment guard: bullets starting with a continuation word are mid-sentence fragments.
// Covers obvious coordinators/conjunctions AND lower-value continuation starters.
const ORPHAN_FRAGMENT_STARTS =
  /^(?:or|and|but|which|that|resolves|entirely|it|this|those|these|becomes|remains)\b/i;

function formatReversalAsBullets(reversal: string): string[] {
  const clean = reversal.trim().replace(/\.$/, "");
  // Split on " or " only at major clause boundaries — require each part to have 6+ words
  // and reject parts that start with comparative/continuation words
  const isValidClause = (s: string) =>
    s.trim().split(/\s+/).length >= 6 && !REVERSAL_SPLIT_DENY_STARTS.test(s.trim());
  const allOrParts = clean.split(/\s+or\s+/i).map(s => s.trim().replace(/^[-•·]\s*/, ""));
  const orParts = allOrParts.filter(isValidClause);
  if (orParts.length >= 2 && orParts.length <= 4) return orParts;
  // Try splitting on "; "
  const semiParts = clean.split(/;\s+/).map(s => s.trim()).filter(s => s.length > 10);
  if (semiParts.length >= 2 && semiParts.length <= 4) return semiParts;
  // Try splitting on ", AND " / ", and "
  const andParts = clean.split(/,\s+and\s+/i).map(s => s.trim()).filter(s => s.length > 10);
  if (andParts.length >= 2 && andParts.length <= 4) return andParts;
  // Single bullet fallback
  return [clean];
}

// Definitive action verbs: if the decision text contains one of these, the decision is clear
// regardless of confidence level. Confidence affects stability/pressure/action, not clarity.
const DEFINITIVE_ACTION_VERBS =
  /\b(?:stay|remain|keep|leave|choose|decline|accept|commit|pursue|take|start|stop|continue|reject|hold)\b/i;

function buildStatusStripText(confidence: string, decision: string = ""): string {
  const conf = confidence.toLowerCase();
  const isHigh = conf.includes("high");
  const isLow = conf.includes("low");
  // If the decision sentence contains a definitive action verb, it is unambiguously clear —
  // override the confidence-based logic that would otherwise produce "Unclear" for Low confidence.
  const hasDefinitiveAction = DEFINITIVE_ACTION_VERBS.test(decision);
  const decisionLabel = hasDefinitiveAction ? "Clear" : isHigh ? "Clear" : isLow ? "Unclear" : "Mixed";
  const confLabel = isHigh ? "High" : isLow ? "Low" : "Medium";
  const stabilityLabel = isHigh ? "Stable" : isLow ? "Fragile" : "Conditional";
  const pressureLabel = isHigh ? "Resilient" : isLow ? "Fragile" : "Moderate";
  const actionLabel = isHigh ? "Ready" : "Caution";
  return `Decision: ${decisionLabel}  |  Confidence: ${confLabel}  |  Stability: ${stabilityLabel}  |  Pressure: ${pressureLabel}  |  Action: ${actionLabel}`;
}

// Extracts all n-word phrases from a text for cross-section repetition detection.
function extractKeyPhrases(text: string, n: number): string[] {
  const words = text.toLowerCase().replace(/[^\w\s]/g, " ").split(/\s+/).filter(Boolean);
  const phrases: string[] = [];
  for (let i = 0; i <= words.length - n; i++) {
    phrases.push(words.slice(i, i + n).join(" "));
  }
  return phrases;
}

// Guards against substituting phrases that contain auxiliary verbs or pronouns —
// replacing these with "it" produces ungrammatical output (e.g., "it can reverse").
// Only pure noun phrases (no verbs or pronouns) are safe to substitute.
function isSafeToSubstitute(phrase: string): boolean {
  return !/\b(can|will|would|should|must|is|are|was|were|be|been|do|does|did|have|has|had|it|this|that|these|those|they|we|you|he|she|I)\b/i.test(phrase);
}

// Attempts a safe pronoun substitution of a repeated phrase inside a section text.
// Only substitutes when: (a) phrase is NOT at the start of a sentence, and (b) the phrase
// is a pure noun phrase (no auxiliary verbs or pronouns). Returns the varied string or
// the original if no safe substitution point exists.
function safelyVaryPhrase(text: string, phrase: string, sectionName: string): string {
  if (!isSafeToSubstitute(phrase)) return text;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match only when preceded by a non-sentence-ending char followed by whitespace
  // (ensures we are mid-sentence, not at sentence start)
  const rx = new RegExp(`(?<=[^.!?\\n]\\s)\\b${escaped}\\b`, "i");
  if (rx.test(text)) {
    const varied = text.replace(rx, "it").replace(/\s{2,}/g, " ").trim();
    console.log(`[MICRO-FLOW] ${sectionName} varied: replaced repeated phrase "${phrase}" with "it"`);
    return varied;
  }
  return text;
}

// Checks for verbatim 3+ word phrases that appear in a higher-priority section and also
// in a lower-priority section. Applies safe pronoun substitution to the lower-priority
// section. Full pairwise check by priority order (highest → lowest):
//   decision > risk > action > why > trust
// Every lower-priority section is checked against every higher-priority section.
// Logs each variation applied.
function applyMicroFlowCheck(
  decision: string,
  why: string,
  risk: string,
  action: string,
  trust: string,
): { why: string; risk: string; action: string; trust: string } {
  let outRisk = risk;
  let outAction = action;
  let outWhy = why;
  let outTrust = trust;

  // Helper: try to vary a section against a set of higher-priority phrases (3-word window)
  function varySectionAgainst(sectionText: string, higherPhrases: Set<string>, name: string): string {
    for (const phrase of extractKeyPhrases(sectionText, 3)) {
      if (higherPhrases.has(phrase)) {
        const varied = safelyVaryPhrase(sectionText, phrase, name);
        if (varied !== sectionText) return varied;
      }
    }
    return sectionText;
  }

  // Phrase sets (3-word) — computed from the original inputs, not mutated outputs,
  // so that one section's variation doesn't cascade into the next check.
  const decisionSet = new Set(extractKeyPhrases(decision, 3));
  const riskSet = new Set(extractKeyPhrases(risk, 3));
  const actionSet = new Set(extractKeyPhrases(action, 3));
  const whySet = new Set(extractKeyPhrases(why, 3));

  // risk vs decision
  outRisk = varySectionAgainst(outRisk, decisionSet, "Risk");

  // action vs decision, then risk
  outAction = varySectionAgainst(outAction, decisionSet, "Action");
  if (outAction === action) {
    outAction = varySectionAgainst(outAction, riskSet, "Action");
  }

  // why vs decision, risk, then action
  outWhy = varySectionAgainst(outWhy, decisionSet, "WHY");
  if (outWhy === why) outWhy = varySectionAgainst(outWhy, riskSet, "WHY");
  if (outWhy === why) outWhy = varySectionAgainst(outWhy, actionSet, "WHY");

  // trust vs all
  const allHigherThanTrust = new Set([...decisionSet, ...riskSet, ...actionSet, ...whySet]);
  outTrust = varySectionAgainst(outTrust, allHigherThanTrust, "Trust line");

  return { why: outWhy, risk: outRisk, action: outAction, trust: outTrust };
}

function assembleLockedOutput(
  cleanDecision: string,
  cleanWhy: string,
  cleanRisk: string,
  cleanReversal: string,
  cleanAction: string,
  trustLine: string,
  confidence: string,
  preProcessedBullets?: string[],
  domain: DecisionOutputDomain = "general",
): string {
  // Use pre-processed bullets when available (avoids re-splitting on " or " in template phrases).
  const bullets = preProcessedBullets && preProcessedBullets.length >= 2
    ? preProcessedBullets
    : formatReversalAsBullets(cleanReversal);
  const bulletLines = bullets.map(b => `• ${b.endsWith(".") ? b : `${b}.`}`);

  // Micro-flow consistency check: detect 3+ word phrases repeated across sections and
  // apply safe pronoun substitution in lower-priority sections. No meaning is added.
  const microFlow = applyMicroFlowCheck(cleanDecision, cleanWhy, cleanRisk, cleanAction, trustLine);

  // Task #1697 — Domain-aware section labels.
  // Grief/loss and relationship domains suppress the "What to do next" obligation label
  // and use contextually appropriate alternative labels that do not frame a next step
  // as an action requirement.
  const whyLabel = (domain === "grief_loss" || domain === "relationship" || domain === "health_values")
    ? `Why this lands the way it does`
    : `Why this is the right call`;
  const actionLabel = domain === "grief_loss"
    ? `What this points to`
    : domain === "relationship"
    ? `What to hold onto`
    : domain === "health_values"
    ? `Where to focus first`
    : `What to do next`;

  const lines: string[] = [
    `Status strip`,
    buildStatusStripText(confidence, cleanDecision),
    "",
    `Decision`,
    cleanDecision.endsWith(".") || cleanDecision.endsWith("!") || cleanDecision.endsWith("?") ? cleanDecision : `${cleanDecision}.`,
    "",
    whyLabel,
    microFlow.why.endsWith(".") ? microFlow.why : `${microFlow.why}.`,
    "",
    `Main risk`,
    microFlow.risk.endsWith(".") ? microFlow.risk : `${microFlow.risk}.`,
    "",
    `What would change the answer`,
    ...bulletLines,
    "",
    actionLabel,
    microFlow.action.endsWith(".") || microFlow.action.endsWith("!") ? microFlow.action : `${microFlow.action}.`,
    "",
    `Trust line`,
    microFlow.trust.endsWith(".") ? microFlow.trust : `${microFlow.trust}.`,
  ];
  return lines.join("\n");
}

// Patterns that indicate WHY field has been contaminated with risk/reversal content
const WHY_RISK_CONTAMINATION = [
  /^[Rr]isk:\s*/i,
  /^The (?:main |primary |key )?risk (?:is |here is )?\s*/i,
  /^(?:If|When) (?:the )?(?:risk|this|that)\b/i,
  /^(?:A |The )?(?:significant |major |real )?risk (?:is|here)\b/i,
  /^There is (?:a |some )?risk (?:that|of)\b/i,
];

function isWhyContaminatedWithRisk(why: string): boolean {
  return WHY_RISK_CONTAMINATION.some(p => p.test(why.trim()));
}

// Detect WHY field that echoes the dominant constraint verbatim (word overlap > 55%).
// This happens when the synthesis fallback places the constraint text into the WHY field.
function isWhyEchoingConstraint(why: string, dominantConstraint: string): boolean {
  if (!dominantConstraint || dominantConstraint.length < 10) return false;
  return computeWordOverlap(why, dominantConstraint) > 0.55;
}

// Detect WHY field that starts with first-person phrasing — a sign the synthesis echoed
// back the user's own input sentence ("I've been offered...", "I have...", etc.).
function isWhyFirstPersonEcho(why: string): boolean {
  return /^I(?:'ve|'m|'ll|'d|\s+have|\s+am|\s+was|\s+need|\s+want)\b/i.test(why.trim());
}

// Reconstruct WHY from the dominant constraint and decision.
// Always called — the raw LLM WHY field is never the final output.
// Target: ≤ 25 words, tight, third-person, no boilerplate framing.
// Template avoids using the raw decision text as a grammatical subject (imperative sentences
// cannot be subjects without gerund conversion — too fragile here).
function rebuildWhyFromConstraint(decision: string, dominantConstraint: string, domain?: string): string {
  const constraintClean = sanitizeConstraintForTemplate(dominantConstraint);
  if (constraintClean.length > 5 && constraintClean !== "the binding constraint") {
    const cap = constraintClean[0].toUpperCase() + constraintClean.slice(1);
    
    if (domain === "grief_loss") {
      return `${cap} has significant emotional weight. This path acknowledges that weight while providing a way forward.`;
    }
    if (domain === "relationship") {
      return `${cap} is the primary relational dynamic. This call addresses the tension directly.`;
    }

    // Single-sentence: name constraint + affirm the call. Decision text stays as context.
    return `${cap} is pressing and time-sensitive. This call resolves it directly.`;
  }
  // Fallback if constraint could not be normalised
  if (domain === "grief_loss") {
    return `The weight of the current situation requires a direct and sensitive path forward.`;
  }
  return `The immediate constraint here cannot wait. This call resolves it directly.`;
}

// Augment sparse reversal bullets to meet minimum diversity requirement.
// Called when formatReversalAsBullets produces only 1 bullet from the source text.
// Attempts to add: (a) constraint-weakening condition, (b) alternative-improvement condition.
// effectiveConstraintOverride: pre-resolved effective constraint — bypasses internal sanitizer call.
function augmentReversalBullets(
  existing: string[],
  dominantConstraint: string,
  decision: string,
  effectiveConstraintOverride?: string,
): string[] {
  if (existing.length >= 3) return existing;
  // Use the pre-resolved effective constraint if provided, else sanitize the raw constraint.
  const constraintClean = (effectiveConstraintOverride && effectiveConstraintOverride.length > 5)
    ? effectiveConstraintOverride.toLowerCase().split(/\s+/).slice(0, 8).join(" ")
    : sanitizeConstraintForTemplate(dominantConstraint);
  const decisionClean = decision.replace(/\.$/, "").trim();
  // Normalize each incoming bullet before augmentation — removes semicolons and em-dashes
  // that the upstream LLM may have embedded as mid-sentence delimiters.
  const augmented = existing.map(b => normalizeReversalText(b));

  // Check if any existing bullet already references constraint weakening
  const hasConstraintWeakening = augmented.some(b =>
    /improv|resolv|better|recover|stabiliz|progres|no longer|lift|remov/i.test(b)
  );
  if ((!hasConstraintWeakening || augmented.length < 2) && constraintClean.length > 10) {
    // Use the concrete constraint label directly — avoid generic placeholder prefixes.
    const cap = constraintClean[0].toUpperCase() + constraintClean.slice(1);
    augmented.push(
      `${cap} eases — it becomes less urgent or resolves entirely`
    );
  }

  // Check if any existing bullet references the alternative option improving
  const hasAlternativeImprovement = augmented.some(b =>
    /new role|alternative|offer|option|opportunity|flexibility|remote|adjust/i.test(b)
  );
  if ((!hasAlternativeImprovement || augmented.length < 2) && augmented.length < 4) {
    // Reference the concrete constraint rather than "core tension" or "core constraint"
    const condRef = constraintClean.length > 10 ? constraintClean : "the conditions that make this choice necessary";
    augmented.push(
      `A materially better alternative emerges — one that eliminates ${condRef} and makes the current choice unnecessary`
    );
  }

  return augmented.slice(0, 4);
}

// ── Action decision-alignment helpers ────────────────────────────────────────────────────────
// Detects binary decision questions — "should I X", "whether to X", "do I X", "choosing between".
function isDecisionQuestion(userInput: string): boolean {
  return /\b(should I|do I|whether to|deciding|deciding between|choice between|choosing between|take the|leave the|accept the|turn down the|stay or|go or|quit or)\b/i.test(userInput);
}

// Detects actions that address post-decision management rather than the decision itself.
// Pattern: generic management verbs ("define", "establish", "track") that assume the decision is done.
const POST_DECISION_MANAGEMENT_VERBS = /^(?:Define|Establish|Maintain|Monitor|Track|Set up|Create|Build|Develop|Implement|Communicate|Manage|Ensure|Review|Prepare|Schedule|Organize)\b/;

function isPostDecisionManagementAction(action: string): boolean {
  return POST_DECISION_MANAGEMENT_VERBS.test(action.trim());
}

// Reorients a post-decision management action to serve the actual decision.
// Generates a decision-evaluation action — helps the user decide, not manage after.
function reorientActionForDecisionQuestion(
  decision: string,
  effectiveConstraint: string,
): string {
  const constraintLower = (effectiveConstraint && effectiveConstraint.length > 5)
    ? effectiveConstraint.toLowerCase()
    : null;
  if (constraintLower) {
    return `Verify whether ${constraintLower} is resolved before committing — if it is, the current path holds; if it is not, the cost of acting now rises further.`;
  }
  return `Identify the single condition that, if it changed, would reverse this decision — then confirm whether that condition is stable before committing.`;
}

export function buildLockedPublicResponse(fields: LockedResponseFields, userInput?: string): string | null {
  const { decision, why, primaryRisk, reversal, nextAction, trustLine, confidence, dominantConstraint } = fields;

  const coreRequiredFields: [string, string][] = [
    ["decision", decision],
    ["why", why],
    ["primaryRisk", primaryRisk],
    ["reversal", reversal],
    ["nextAction", nextAction],
  ];
  for (const [name, value] of coreRequiredFields) {
    if (!value.trim()) {
      console.error(`[LOCKED-BUILDER] Field validation failed: ${name} is empty`);
      return null;
    }
  }

  const collapse = (s: string) => s.replace(/[\n\r]+/g, " ").replace(/\s{2,}/g, " ").trim();
  let cleanDecision = collapse(decision.replace(/\.?\s*$/, ""));
  let cleanWhy = collapse(why);
  // Strip raw "Risk:" label prefix from primary risk field — synthesis sometimes passes a labeled value
  let cleanRisk = stripRiskPrefix(collapse(primaryRisk));
  let cleanReversal = collapse(reversal);
  let cleanAction = collapse(nextAction.replace(/\.?\s*$/, ""));

  const repairs: string[] = [];
  const fieldFailures: string[] = [];

  const decisionSentences = countSentences(cleanDecision);
  if (decisionSentences > 1) {
    fieldFailures.push(`decision: ${decisionSentences} sentences, max 1`);
    cleanDecision = truncateToFirstSentence(cleanDecision).replace(/\.?\s*$/, "");
    repairs.push(`decision: truncated from ${decisionSentences} to 1 sentence`);
  }

  if (containsHedging(cleanDecision)) {
    fieldFailures.push(`decision: contains hedging language`);
    cleanDecision = stripHedgingFromText(cleanDecision);
    repairs.push("decision: stripped hedging language");
  }

  if (containsAdvisoryFraming(cleanDecision)) {
    fieldFailures.push(`decision: contains advisory framing`);
    cleanDecision = stripAdvisoryFramingFromText(cleanDecision);
    repairs.push("decision: stripped advisory framing");
  }

  if (!cleanDecision.trim() || cleanDecision.trim().length < 5) {
    console.error(`[LOCKED-BUILDER] Field validation failed after repair: decision is too short (${cleanDecision.length} chars). Original failures: ${fieldFailures.join("; ")}`);
    return null;
  }

  // Buried decision detection: decision field exceeds 50-word hard ceiling
  const decisionWordCount = countWords(cleanDecision);
  if (decisionWordCount > 50) {
    cleanDecision = truncateToNWords(cleanDecision, 50);
    repairs.push(`decision: word-truncated from ${decisionWordCount} to 50 words (buried decision)`);
  }

  // ── Effective constraint resolution ────────────────────────────────────────────────────────────
  // Never output "the binding constraint" or "the immediate constraint".
  // If the sanitizer returns a placeholder, derive a real constraint from the decision tension.
  // Known banned placeholder strings — any constraint that matches is treated as no-constraint.
  const BANNED_CONSTRAINT_PHRASES = new Set([
    "the binding constraint",
    "the immediate constraint",
    "the primary condition",
    "the core constraint",
    "the governing constraint",
  ]);
  const sanitizedConstraint = sanitizeConstraintForTemplate(dominantConstraint || "");
  const isConstraintPlaceholder = !sanitizedConstraint || BANNED_CONSTRAINT_PHRASES.has(sanitizedConstraint);
  let effectiveConstraint: string;
  if (isConstraintPlaceholder) {
    const derived = deriveTensionConstraint(cleanDecision, [cleanWhy, cleanRisk, cleanReversal].join(" "));
    effectiveConstraint = derived.shortForm;
    console.log(`[LOCKED-BUILDER] effective constraint: placeholder → tension-derived: "${effectiveConstraint}"`);
  } else {
    effectiveConstraint = sanitizedConstraint;
    console.log(`[LOCKED-BUILDER] effective constraint: sanitized → "${effectiveConstraint}"`);
  }

  // Task #1697/#1700 — Classify domain from userInput for domain-aware WHY and output shaping.
  const outputDomain = userInput ? classifyDecisionOutputDomain(userInput) : "general";
  if (outputDomain !== "general") {
    console.log(`[LOCKED-BUILDER] domain classified: "${outputDomain}" — domain-aware WHY and section labels active`);
  }

  // ── WHY: semantic content enforcement ──────────────────────────────────────────────────────────
  // Save the raw LLM WHY before any rebuild — buildSemanticWhy will use it if substantive.
  const llmWhy = cleanWhy;
  // Build (or pass through) WHY with domain-aware semantic content:
  // (1) the core tradeoff, (2) why the chosen path wins (or what it means for grief/relationship),
  // (3) asymmetric consequence or complexity holding, (4) what overturns the answer.
  // LLM WHY is used directly when ≥ 2 sentences + 150 chars, not contaminated, not echoing constraint,
  // and not containing LLM-native cadence patterns (task #1700).
  // cleanReversal provides the reversal-condition hint for element (4) of the template path.
  cleanWhy = buildSemanticWhy(llmWhy, effectiveConstraint, cleanReversal, outputDomain);
  // Post-synthesis WHY minimum: if still under 150 chars, force the domain-aware template regardless.
  if (cleanWhy.length < 150) {
    console.log(`[LOCKED-BUILDER] WHY: post-synthesis check failed (${cleanWhy.length} chars < 150) — forcing domain-aware template (domain=${outputDomain})`);
    cleanWhy = buildSemanticWhy("", effectiveConstraint, cleanReversal, outputDomain);
    repairs.push(`why: post-synthesis minimum enforced — forced domain-aware template (domain=${outputDomain}, < 150 chars)`);
  } else {
    repairs.push(`why: semantic content enforcement (LLM pass-through or domain-aware template, domain=${outputDomain})`);
  }

  // ── RISK: always-on canonical reconstruction ────────────────────────────────────────────────
  // Log the raw risk for diagnostics, then always reformat to "If [condition], this decision can reverse."
  console.log(`[LOCKED-BUILDER] risk raw (diagnostic): "${cleanRisk.slice(0, 80)}"`);
  const { rewritten: riskRewritten, strategy: riskStrategy } = rewriteMalformedRisk(
    cleanRisk, cleanDecision, dominantConstraint || cleanRisk, effectiveConstraint
  );
  cleanRisk = riskRewritten;
  repairs.push(`primaryRisk: always-on canonical rewrite (strategy=${riskStrategy})`);
  // Hard cap: risk must be ≤ 20 words (safety net)
  const riskWordsFinal = countWords(cleanRisk);
  if (riskWordsFinal > 20) {
    cleanRisk = truncateToNWords(cleanRisk, 20);
    repairs.push(`primaryRisk: hard-capped at 20 words (was ${riskWordsFinal})`);
  }

  // ── Final banned-phrase guard ─────────────────────────────────────────────────────────────────
  // Last-resort check: ensure no banned placeholder appears verbatim in WHY or Risk output.
  // Should never fire if effectiveConstraint pipeline is correct — acts as a safety net.
  const BANNED_PHRASE_PATTERN = /the binding constraint|the immediate constraint/i;
  if (BANNED_PHRASE_PATTERN.test(cleanWhy)) {
    const derived = deriveTensionConstraint(cleanDecision, [cleanRisk, cleanReversal].join(" "));
    cleanWhy = buildWhyFromEffective(derived.shortForm, outputDomain);
    repairs.push("why: banned-phrase guard fired — re-derived from tension");
    console.error(`[LOCKED-BUILDER] BANNED-PHRASE GUARD: WHY contained placeholder — re-derived. effectiveConstraint was: "${effectiveConstraint}"`);
  }
  if (BANNED_PHRASE_PATTERN.test(cleanRisk)) {
    const derived = deriveTensionConstraint(cleanDecision, [cleanWhy, cleanReversal].join(" "));
    cleanRisk = `If ${derived.shortForm.toLowerCase()} shifts, this decision can reverse.`;
    repairs.push("risk: banned-phrase guard fired — re-derived from tension");
    console.error(`[LOCKED-BUILDER] BANNED-PHRASE GUARD: RISK contained placeholder — re-derived. effectiveConstraint was: "${effectiveConstraint}"`);
  }

  // ── Reversal: truncation + bullet augmentation + completeness validation ────────────────────
  const reversalSentences = countSentences(cleanReversal);
  if (reversalSentences > 4) {
    cleanReversal = truncateToNSentences(cleanReversal, 4);
    repairs.push(`reversal: truncated from ${reversalSentences} to 4 sentences`);
  }
  // Normalize before splitting: semicolons → ", ", em-dash → ", ", collapse spaces.
  // This prevents LLM semicolons and dashes from producing fragment bullets downstream.
  cleanReversal = normalizeReversalText(cleanReversal);
  const initialBullets = formatReversalAsBullets(cleanReversal);
  let workingBullets = initialBullets.length < 2
    ? augmentReversalBullets(initialBullets, dominantConstraint, cleanDecision, effectiveConstraint)
    : initialBullets;
  // Repair-then-filter pass:
  // 1. Attempt to repair bullets with trailing dangling punctuation/conjunctions.
  // 2. Discard orphan fragments (bullets that start mid-sentence).
  // 3. Discard bullets still too short after repair.
  workingBullets = workingBullets.map(b => repairBulletEnding(b)).filter(b => {
    const trimmed = b.trim();
    const wc = trimmed.split(/\s+/).filter(Boolean).length;
    if (ORPHAN_FRAGMENT_STARTS.test(trimmed)) {
      console.log(`[LOCKED-BUILDER] bullet discarded (orphan fragment): "${trimmed.slice(0, 60)}"`);
      return false;
    }
    if (wc < 5) {
      console.log(`[LOCKED-BUILDER] bullet discarded (wc=${wc} after repair): "${trimmed.slice(0, 60)}"`);
      return false;
    }
    return true;
  });
  // If all bullets were filtered, regenerate using effective constraint
  if (workingBullets.length === 0) {
    workingBullets = augmentReversalBullets([], dominantConstraint, cleanDecision, effectiveConstraint);
    repairs.push("reversal: all bullets filtered — regenerated from effective constraint");
  }
  // Enforce minimum 2 bullets: try to augment, then hard-block if still under threshold
  if (workingBullets.length < 2) {
    workingBullets = augmentReversalBullets(workingBullets, dominantConstraint, cleanDecision, effectiveConstraint);
    repairs.push(`reversal: augmented to meet 2-bullet minimum`);
  }
  if (workingBullets.length < 2) {
    console.error(`[LOCKED-BUILDER] SEMANTIC VALIDATION FAILED — REJECTING OUTPUT: reversal has ${workingBullets.length} bullet(s), minimum is 2`);
    return null;
  }
  // Sentence-capitalize every bullet — ensure "if..." becomes "If..."
  const finalBullets = workingBullets.slice(0, 4).map(b =>
    b.trim().length > 0 ? b[0].toUpperCase() + b.slice(1) : b
  );
  const augmentedReversal = finalBullets.join("; ");

  // ── nextAction ───────────────────────────────────────────────────────────────────────────────
  const actionSentences = countSentences(cleanAction);
  if (actionSentences > 1) {
    fieldFailures.push(`nextAction: ${actionSentences} sentences, max 1`);
    cleanAction = truncateToFirstSentence(cleanAction).replace(/\.?\s*$/, "");
    repairs.push(`nextAction: truncated from ${actionSentences} to 1 sentence`);
  }
  if (containsChainedAction(cleanAction)) {
    fieldFailures.push(`nextAction: contains chained action`);
    cleanAction = stripChainedActionFromText(cleanAction);
    repairs.push("nextAction: stripped chained action");
  }
  // Layer 2: post-strip sentence guard — stripping chained actions can leave multi-sentence fragments
  if (countSentences(cleanAction) > 1) {
    cleanAction = truncateToFirstSentence(cleanAction).replace(/\.?\s*$/, "");
    repairs.push("nextAction: post-strip sentence guard fired");
  }

  // ── Decision-alignment check for nextAction ───────────────────────────────────────────────────
  // If the user asked a binary decision question AND the action is a post-decision management
  // verb (assumes the decision is already made), reorient the action to serve the decision itself.
  if (userInput && isDecisionQuestion(userInput) && isPostDecisionManagementAction(cleanAction)) {
    const reoriented = reorientActionForDecisionQuestion(cleanDecision, effectiveConstraint);
    console.log(`[LOCKED-BUILDER] nextAction: post-decision management detected for decision question — reorienting. Original: "${cleanAction.slice(0, 60)}"`);
    cleanAction = reoriented;
    repairs.push("nextAction: reoriented from post-decision management to decision-evaluation action");
  }
  // Layer 1: post-reorientation sentence guard — reorientation can produce multi-sentence output
  if (countSentences(cleanAction) > 1) {
    cleanAction = truncateToFirstSentence(cleanAction).replace(/\.?\s*$/, "");
    repairs.push("nextAction: post-reorientation sentence guard fired");
  }

  // ── Task #1697 — Domain-aware nextAction framing ──────────────────────────────────────────────
  // Grief/loss and relationship domains must not frame the next step as an obligation or
  // prescriptive action requirement. Strip imperative obligation openers and replace with
  // language appropriate to the emotional register of the domain.
  if (outputDomain === "grief_loss") {
    // Strip hard obligation openers: "You should...", "You must...", "You need to..."
    const obligationStrip = /^(you should|you must|you need to|make sure|ensure|you have to|you ought to|take action|act now|immediately)\s*/i;
    if (obligationStrip.test(cleanAction)) {
      cleanAction = cleanAction.replace(obligationStrip, "").trim();
      // Re-capitalize after strip
      if (cleanAction.length > 0) {
        cleanAction = cleanAction[0].toUpperCase() + cleanAction.slice(1);
      }
      repairs.push("nextAction: grief domain — stripped obligation opener");
      console.log(`[LOCKED-BUILDER] nextAction: grief domain obligation strip applied`);
    }
    // Truncate back to single sentence if strip created a fragment
    if (countSentences(cleanAction) > 1) {
      cleanAction = truncateToFirstSentence(cleanAction).replace(/\.?\s*$/, "");
      repairs.push("nextAction: grief domain post-strip sentence guard");
    }
  } else if (outputDomain === "relationship") {
    const obligationStrip = /^(you should|you must|you need to|make sure|you have to)\s*/i;
    if (obligationStrip.test(cleanAction)) {
      cleanAction = cleanAction.replace(obligationStrip, "").trim();
      if (cleanAction.length > 0) {
        cleanAction = cleanAction[0].toUpperCase() + cleanAction.slice(1);
      }
      repairs.push("nextAction: relationship domain — stripped obligation opener");
      console.log(`[LOCKED-BUILDER] nextAction: relationship domain obligation strip applied`);
    }
  }

  // ── Strip stray confidence labels ────────────────────────────────────────────────────────────
  const nonStripText = [cleanDecision, cleanWhy, cleanRisk, augmentedReversal, cleanAction].join(" ");
  if (/\bconfidence:\s*(?:high|medium|low)\b/i.test(nonStripText)) {
    cleanDecision = stripConfidenceLabelsFromText(cleanDecision);
    cleanWhy = stripConfidenceLabelsFromText(cleanWhy);
    cleanRisk = stripConfidenceLabelsFromText(cleanRisk);
    cleanAction = stripConfidenceLabelsFromText(cleanAction);
    repairs.push("stripped confidence labels from content sections");
    const recheckText = [cleanDecision, cleanWhy, cleanRisk, cleanAction].join(" ");
    if (/\bconfidence:\s*(?:high|medium|low)\b/i.test(recheckText)) {
      console.error(`[LOCKED-BUILDER] confidence label still present after strip. Failures: ${fieldFailures.join("; ")}`);
      return null;
    }
  }

  if (repairs.length > 0) {
    console.log(`[LOCKED-BUILDER] Applied ${repairs.length} formatting repairs: ${repairs.join("; ")}`);
  }

  // ── Structural checks ─────────────────────────────────────────────────────────────────────────
  if (countSentences(cleanDecision) > 1) {
    console.error(`[LOCKED-BUILDER] decision still has multiple sentences after repair.`);
    return null;
  }
  if (containsHedging(cleanDecision)) {
    console.error(`[LOCKED-BUILDER] decision still contains hedging after repair.`);
    return null;
  }
  if (containsChainedAction(cleanAction)) {
    console.error(`[LOCKED-BUILDER] nextAction still contains chained actions after repair.`);
    return null;
  }

  // ── Grammar guard — block full-sentence tension fragments in any field ───────────────────────
  // Task #1376 Fix-D: the zero-signal fallback previously returned a full declarative
  // sentence ("The decision tradeoff creates a real constraint that must be resolved"),
  // which produced broken grammar when slotted into noun-phrase positions. Guard here
  // as a defence-in-depth safety net: if any cached or legacy path re-introduces the
  // pattern, block it rather than render malformed output.
  const FULL_SENTENCE_TENSION_PATTERN = /creates a real constraint that/i;
  const fullSentenceFields: [string, string][] = [
    ["why", cleanWhy],
    ["risk", cleanRisk],
    ["nextAction", cleanAction],
  ];
  for (const [fName, fVal] of fullSentenceFields) {
    if (FULL_SENTENCE_TENSION_PATTERN.test(fVal)) {
      console.error(
        `[LOCKED-BUILDER][FIX-D] Grammar guard: full-sentence tension fragment detected in '${fName}' — rejecting output. Value: "${fVal.slice(0, 120)}"`,
      );
      return null;
    }
  }
  // Also block unresolved pronoun substitution artifacts (e.g. "apparently define it outcome")
  // that arise when safelyVaryPhrase fires on a multi-verb phrase producing ill-formed "it" usage.
  const UNRESOLVED_PRONOUN_PATTERN = /\bapparently\s+define\s+it\b|\bdefine\s+it\s+outcome\b/i;
  const allFieldText = [cleanDecision, cleanWhy, cleanRisk, cleanAction].join(" ");
  if (UNRESOLVED_PRONOUN_PATTERN.test(allFieldText)) {
    console.error(
      `[LOCKED-BUILDER][FIX-D] Unresolved pronoun substitution detected in output — rejecting.`,
    );
    return null;
  }

  // ── Sharper trust line copy ───────────────────────────────────────────────────────────────────
  // Declarative ≤ 15 words — no "consensus", "output", "analysis", "layers", "validation".
  const resolvedTrustLine = confidence === "High"
    ? "This decision holds under pressure and changing conditions."
    : confidence === "Low"
      ? "Direction is set. Confirm as conditions develop."
      : "This decision is directionally correct — revisit if key conditions move.";

  // ── Final pre-render semantic validation gate ─────────────────────────────────────────────────
  // Blocking gate — broken content is never rendered. If any assertion fails, return null.
  const finalWhyFirstPerson = isWhyFirstPersonEcho(cleanWhy);
  const finalRiskWords = countWords(cleanRisk);
  const finalBulletsTooShort = finalBullets.some(b => b.trim().split(/\s+/).filter(Boolean).length < 5);
  const finalBulletCountInvalid = finalBullets.length < 2 || finalBullets.length > 4;
  if (finalWhyFirstPerson || finalRiskWords > 20 || finalBulletsTooShort || finalBulletCountInvalid) {
    const reasons: string[] = [];
    if (finalWhyFirstPerson) reasons.push("WHY opens with first-person");
    if (finalRiskWords > 20) reasons.push(`risk is ${finalRiskWords} words (max 20)`);
    if (finalBulletsTooShort) reasons.push("a bullet is < 5 words");
    if (finalBulletCountInvalid) reasons.push(`bullet count is ${finalBullets.length} (must be 2–4)`);
    console.error(`[LOCKED-BUILDER] SEMANTIC VALIDATION FAILED — REJECTING OUTPUT: ${reasons.join("; ")}`);
    return null;
  }

  return assembleLockedOutput(cleanDecision, cleanWhy, cleanRisk, augmentedReversal, cleanAction, resolvedTrustLine, confidence, finalBullets, outputDomain);
}

export function extractLockedFieldsFromCorrected(
  corrected: CorrectedOutput,
  state: DecisionState,
): LockedResponseFields {
  const confidence = corrected.confidence;

  function isValidConstraintText(s: string | null | undefined): boolean {
    if (!s || s.trim().length < 5) return false;
    const garbage = /^(loss of|reduce for|leading to|would require|forces prior)/i;
    return !garbage.test(s.trim());
  }

  let dominantConstraint = "";
  let dominantConstraintSource = "";

  if (isValidConstraintText(state.dominantConstraintCanonical)) {
    dominantConstraint = state.dominantConstraintCanonical!.trim();
    dominantConstraintSource = "canonical";
  } else if (isValidConstraintText(state.dominantConstraint)) {
    dominantConstraint = state.dominantConstraint!.trim();
    dominantConstraintSource = "raw_dominant";
  } else if (isValidConstraintText(state.constraintSelection?.dominant)) {
    dominantConstraint = state.constraintSelection!.dominant!.trim();
    dominantConstraintSource = "selection_dominant";
  } else {
    dominantConstraintSource = "NONE — all sources invalid";
    console.error("[LOCKED-BUILDER] dominantConstraint: all three sources failed validation. canonical=",
      state.dominantConstraintCanonical, "raw=", state.dominantConstraint, "selection=", state.constraintSelection?.dominant);
  }

  if (dominantConstraint) {
    console.log(`[LOCKED-BUILDER] dominantConstraint resolved via ${dominantConstraintSource}: "${dominantConstraint.slice(0, 60)}..."`);
  }

  let monitorSignal = "";
  if (state.monitoring.alertConditions.length > 0) {
    monitorSignal = state.monitoring.alertConditions[0];
  } else if (state.monitoring.nextCheckpoint) {
    monitorSignal = state.monitoring.nextCheckpoint;
  } else if (state.monitoring.liveSignals.length > 0) {
    monitorSignal = state.monitoring.liveSignals[0];
  } else if (state.execution.checkpoint) {
    monitorSignal = state.execution.checkpoint;
  } else {
    monitorSignal = buildFallbackMonitorSignal(state);
  }

  monitorSignal = enforceSingleMonitorSignal(monitorSignal);

  const trustLine = confidence === "High"
    ? "This decision holds under pressure and changing conditions."
    : confidence === "Low"
      ? "Direction is set. Confirm as conditions develop."
      : "This decision is directionally correct — revisit if key conditions move.";

  return {
    decision: corrected.decision,
    why: corrected.why,
    primaryRisk: corrected.primaryRisk,
    reversal: corrected.whatWouldMakeThisWrong,
    nextAction: corrected.doThisNext,
    trustLine,
    confidence,
    dominantConstraint,
    monitorSignal,
  };
}

function enforceSingleMonitorSignal(signal: string): string {
  if (!signal.trim()) return signal;

  const sentences = signal.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 1) {
    return sentences[0].trim();
  }

  if (/\bor\b/i.test(signal)) {
    const parts = signal.split(/\bor\b/i);
    const first = parts[0].trim();
    if (first.length >= 10) return first.replace(/[,;]?\s*$/, "");
  }

  const compoundAndPattern = /^(.{15,?})\s+and\s+(.{15,})$/i;
  const andMatch = signal.match(compoundAndPattern);
  if (andMatch) {
    const beforeAnd = andMatch[1].trim();
    const afterAnd = andMatch[2].trim();
    const beforeHasVerb = /\b(drops?|falls?|exceeds?|reaches|changes?|rises?|declines?|increases?|decreases?)\b/i.test(beforeAnd);
    const afterHasVerb = /\b(drops?|falls?|exceeds?|reaches|changes?|rises?|declines?|increases?|decreases?)\b/i.test(afterAnd);
    if (beforeHasVerb && afterHasVerb) {
      return beforeAnd.replace(/[,;]?\s*$/, "");
    }
  }

  if (/\breevaluat/i.test(signal) && signal.length > 120) {
    const firstClause = signal.split(/[.;,]/).filter(s => s.trim().length > 10)[0];
    if (firstClause) return firstClause.trim();
  }

  return signal;
}

function buildFallbackMonitorSignal(state: DecisionState): string {
  if (state.stability.reversalThreshold) {
    if (state.stability.reversalThreshold.trim().length >= 5) return `Watch for changes in: ${state.stability.reversalThreshold.trim()}`;
  }
  if (state.dominantConstraint) {
    return `Review status of: ${state.dominantConstraint}`;
  }
  return "Review decision conditions periodically";
}

const CLEANLINESS_BANNED_KEYWORDS = [
  /\bPHASE\s+(?:EXECUTOR|RUNNER|CONTROLLER|OUTPUT|RESULT|LOOP|CHAIN|BLOCK|GATE|ID|INDEX)\b/i,
  /\bREPORT\b/i,
  /\bDASHBOARD\b/i,
  /\bSIMULATION\b/i,
  /\bVALIDATOR\b/i,
  /\bPRESSURE\s+TEST\b/i,
  /\bSTABILITY\s+REPORT\b/i,
  /\bINTERNAL\s+OUTPUT\b/i,
  /\bGPT\s+FAILURE\b/i,
  /\bSECTION\b/i,
  /\bCONSTRAINT\s+DOMINANCE\b/i,
  /\bSYNTHESIS\b/i,
  /\bGOVERNOR\b/i,
  /\bCDL\b/i,
  /\bSCAN[_-]LAYER\b/i,
  /\bHARD[_-]OVERRIDE\b/i,
  /\bDECISION[_-]STACK\b/i,
  /\bPROGRESSIVE[_-]DS\b/i,
  /\bSHARPENING\b/i,
  /\bCORRECTION\s+LAYER\b/i,
  /\bTERMINAL[_-]CONVERGENCE\b/i,
  /\bVALIDATION\s+(REPAIRED|FIXED|TRIGGERED|FAILED)\b/i,
  /\bTARGETED\s+REPAIR\b/i,
  /\bOUTPUT\s+CORRECTION\b/i,
  /\bPHASE\s+EXECUTOR\b/i,
  /\bAUTHORITY\s+TIER\b/i,
  /\bFINAL_OUTPUT_VALIDATION_FAILED\b/i,
  /\bDECISION_OUTPUT_MISSING\b/i,
  /\bSHARPENING_VALIDATION_EXHAUSTED\b/i,
  // Unresolved placeholder markers — must never appear in public output
  /\[INSERT[^\]]*\]/i,
  /\bTBD\b/,
  /\[X\]/,
  /\[PLACEHOLDER[^\]]*\]/i,
  /\[YOUR[^\]]*\]/i,
  /\[TODO[^\]]*\]/i,
];

const STRUCTURAL_PATTERNS = [
  /^\s*\d+\.\s+Finding/im,
  /^\s*\d+\.\s+Assessment/im,
  /^\s*\d+\.\s+Result/im,
  /^\s*\d+\.\s+Observation/im,
  /^#{1,4}\s+Assessment/im,
  /^#{1,4}\s+Findings/im,
  /^#{1,4}\s+Analysis/im,
  /^#{1,4}\s+Evaluation/im,
  /^\s*[-*]\s+Score:/im,
  /^\s*[-*]\s+Rating:/im,
  /^\s*[-*]\s+Status:/im,
  /\|\s*Score\s*\|/i,
  /\|\s*Rating\s*\|/i,
  /\|\s*Result\s*\|/i,
  /^\s*Phase\s+\d+\s*:/im,
  /^\s*Step\s+\d+\s*:/im,
  /══+/,
  /──+/,
  /^EXECUTIVE\s+SUMMARY/im,
  /^OVERALL\s+ASSESSMENT/im,
];

export interface CleanlinessResult {
  clean: boolean;
  violations: string[];
}

export function validatePublicOutputClean(output: string): CleanlinessResult {
  const violations: string[] = [];

  for (const pattern of CLEANLINESS_BANNED_KEYWORDS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(output);
    if (match) {
      violations.push(`Banned keyword detected: "${match[0]}"`);
    }
  }

  for (const pattern of STRUCTURAL_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(output);
    if (match) {
      violations.push(`Report-style structural pattern detected: "${match[0].trim()}"`);
    }
  }

  return { clean: violations.length === 0, violations };
}

const VAGUE_AUTHORITY_PATTERNS = [
  /\bstudies\s+show\b/i,
  /\bexperts\s+agree\b/i,
  /\bresearch\s+confirms?\b/i,
  /\bit\s+is\s+well\s+known\b/i,
  /\bwidely\s+accepted\b/i,
  /\bscientific\s+consensus\b/i,
  /\bdata\s+suggests?\b/i,
  /\bstatistics\s+show\b/i,
  /\baccording\s+to\s+(?:recent\s+)?(?:studies|research|data|reports)\b/i,
  /\bevidence\s+(?:shows?|suggests?|indicates?)\b/i,
];

const EXTERNAL_CLAIM_PATTERNS = [
  /\b(?:under|per|according\s+to)\s+(?:the\s+)?(?:law|regulation|statute|act|code|ordinance)\b/i,
  /\b(?:section|article|clause)\s+\d+/i,
  /\b\d+(?:\.\d+)?%\s+(?:of|chance|probability|rate|return|growth|decline|increase|decrease)\b/i,
  /\b(?:the\s+)?(?:average|median|typical)\s+(?:American|household|person|worker|employee|family)\b/i,
  /\b(?:the\s+)?(?:IRS|SEC|FDA|AMA|WHO|CDC|EPA)\s+(?:requires?|states?|mandates?|recommends?)\b/i,
  /\b(?:federal|state|local)\s+(?:law|regulation|policy)\s+(?:requires?|mandates?|prohibits?)\b/i,
  /\b(?:in|since|as\s+of)\s+(?:19|20)\d{2}\b/i,
  /\b(?:market|stock|bond|real\s+estate)\s+(?:returns?|prices?|values?|performance)\s+(?:average|typically|historically)\b/i,
  /\b(?:clinically|medically)\s+(?:proven|shown|demonstrated)\b/i,
];

const QUALIFICATION_PATTERNS = [
  /\bbased\s+on\s+(?:the\s+)?(?:details|information|facts|situation)\s+you\b/i,
  /\bassuming\s+(?:your|the|this)\b/i,
  /\bif\s+(?:local|current|your)\s+(?:policy|rules?|conditions?|situation)\b/i,
  /\bthis\s+depends\s+on\s+your\s+(?:actual|specific)\b/i,
  /\bgiven\s+what\s+you(?:'ve|\s+have)\s+(?:told|shared|described)\b/i,
  /\bfrom\s+what\s+you(?:'ve|\s+have)\s+(?:described|shared|told)\b/i,
];

export interface FactualClaimResult {
  valid: boolean;
  violations: string[];
}

export function validateFactualClaims(output: string, userInput?: string): FactualClaimResult {
  const violations: string[] = [];
  const normalizedInput = userInput ? userInput.toLowerCase() : "";

  for (const pattern of VAGUE_AUTHORITY_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    for (const match of output.matchAll(globalPattern)) {
      violations.push(`Vague authority language detected: "${match[0]}"`);
    }
  }

  for (const pattern of EXTERNAL_CLAIM_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    for (const match of output.matchAll(globalPattern)) {
      const matchIdx = match.index!;
      const surroundingStart = Math.max(0, matchIdx - 100);
      const surroundingEnd = Math.min(output.length, matchIdx + match[0].length + 100);
      const surroundingText = output.substring(surroundingStart, surroundingEnd);

      const isQualified = QUALIFICATION_PATTERNS.some(qp => {
        const testPattern = new RegExp(qp.source, qp.flags);
        return testPattern.test(surroundingText);
      });

      if (!isQualified) {
        const claimText = match[0].toLowerCase();
        const isUserDerived = normalizedInput.length > 0 &&
          normalizedInput.includes(claimText);

        if (!isUserDerived) {
          violations.push(`Unqualified external factual claim: "${match[0]}"`);
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

export interface LockedFormatValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLockedFormat(output: string): LockedFormatValidationResult {
  const errors: string[] = [];

  const lines = output.split("\n");
  const sectionIndices: { title: string; lineIndex: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (LOCKED_SECTION_TITLES.includes(trimmed as LockedSectionTitle)) {
      sectionIndices.push({ title: trimmed, lineIndex: i });
    }
  }

  const expectedSectionCount = LOCKED_SECTION_TITLES.length;
  if (sectionIndices.length !== expectedSectionCount) {
    errors.push(`Expected exactly ${expectedSectionCount} sections, found ${sectionIndices.length}: ${sectionIndices.map(s => s.title).join(", ")}`);
    if (sectionIndices.length < expectedSectionCount) {
      const found = new Set(sectionIndices.map(s => s.title));
      const missing = LOCKED_SECTION_TITLES.filter(t => !found.has(t));
      errors.push(`Missing sections: ${missing.join(", ")}`);
    }
    return { valid: false, errors };
  }

  for (let i = 0; i < expectedSectionCount; i++) {
    if (sectionIndices[i].title !== LOCKED_SECTION_TITLES[i]) {
      errors.push(`Section ${i + 1} should be "${LOCKED_SECTION_TITLES[i]}" but found "${sectionIndices[i].title}"`);
    }
  }

  for (let i = 0; i < expectedSectionCount; i++) {
    const startLine = sectionIndices[i].lineIndex + 1;
    const endLine = i < expectedSectionCount - 1 ? sectionIndices[i + 1].lineIndex : lines.length;
    const contentLines = lines.slice(startLine, endLine).filter(l => l.trim().length > 0);

    if (contentLines.length === 0) {
      errors.push(`Section "${sectionIndices[i].title}" is empty`);
      continue;
    }

    const sectionText = contentLines.join(" ");
    const sectionTitle = sectionIndices[i].title;

    if (sectionTitle === "Status strip") {
      // Must contain the 5-pill pattern: "Decision: X  |  Confidence: Y  |  ..."
      if (!/Decision:\s*\w+/i.test(sectionText) || !/Confidence:\s*(?:High|Medium|Low)/i.test(sectionText)) {
        errors.push(`Status strip must contain "Decision: <label>" and "Confidence: <level>"`);
      }
    } else if (sectionTitle === "Decision") {
      const sc = countSentences(sectionText);
      if (sc > 1) errors.push(`Decision must be exactly 1 sentence, found ${sc}`);
      if (containsHedging(sectionText)) errors.push("Decision contains hedging language");
      if (containsAdvisoryFraming(sectionText)) errors.push("Decision contains advisory framing");
    } else if (sectionTitle === "Why this is the right call") {
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Why must be at least 1 sentence, found ${sc}`);
      const decisionSection = sectionIndices.find(s => s.title === "Decision");
      if (decisionSection) {
        const decStart = decisionSection.lineIndex + 1;
        const decEnd = sectionIndices.findIndex(s => s.title === "Why this is the right call");
        const decText = lines.slice(decStart, sectionIndices[decEnd].lineIndex).filter(l => l.trim().length > 0).join(" ");
        if (whyRepeatsDecision(sectionText, decText)) {
          errors.push("Why section repeats the Decision sentence");
        }
      }
    } else if (sectionTitle === "Main risk") {
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Main risk must have at least 1 sentence, found ${sc}`);
    } else if (sectionTitle === "What would change the answer") {
      // Allow 1-4 bullets/sentences (spec: min 2 bullets, max 4; tolerate 1 if only partial augmentation)
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Reversal must have at least 1 condition, found ${sc}`);
    } else if (sectionTitle === "What to do next") {
      const sc = countSentences(sectionText);
      if (sc > 1) errors.push(`Action must be exactly 1 sentence, found ${sc}`);
      if (containsChainedAction(sectionText)) errors.push("Action contains chained actions");
    }

    // Confidence labels are allowed in "Status strip" section only — flag in all others
    if (sectionTitle !== "Status strip" && /\bconfidence:\s*(?:high|medium|low)\b/i.test(sectionText)) {
      errors.push(`Confidence label found outside Status strip in section "${sectionTitle}"`);
    }
  }

  // Global: banned placeholder constraint phrases must never appear in any section
  if (/the binding constraint|the immediate constraint/i.test(output)) {
    errors.push(`Output contains banned placeholder constraint phrase ("the binding constraint" or "the immediate constraint")`);
  }

  return { valid: errors.length === 0, errors };
}

function scanOutputForLeaks(output: string): string {
  try {
    validateNoAdminLeak(output);
  } catch (e: unknown) {
    if (e instanceof AdminDataLeakDetected) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      console.error(`[PUBLIC-SERIALIZER] ADMIN_DATA_LEAK_DETECTED in serialized output: ${errorMessage}`);
      throw e;
    }
    throw e;
  }
  return output;
}

// Strips unqualified percentage statistics from serialized output before gate checks.
// The synthesis model occasionally fabricates statistics (e.g. "80% of career-changers")
// that are not grounded in the user's input. This function removes such claims at the
// serialized-output level so they never reach the FACTUAL gate.
function stripFabricatedStatistics(output: string, userInput?: string): string {
  if (!output) return output;
  const normalizedInput = (userInput || "").toLowerCase();

  // Matches percentage claims: optional qualifier + number + % + claim type
  const PCT_PATTERN = /(?:(?:approximately|about|roughly|nearly|around|over|more\s+than|less\s+than|up\s+to)\s+)?(\d+(?:\.\d+)?%)\s+(?:of|chance|probability|rate|return|growth|decline|increase|decrease)\b/gi;

  return output.replace(PCT_PATTERN, (match) => {
    // Keep if the exact match appears verbatim in the user's input (user-grounded)
    if (normalizedInput.includes(match.toLowerCase().trim())) return match;
    // Strip — replace the fabricated claim with empty string; surrounding text remains
    return "";
  }).replace(/[ \t]{2,}/g, " ");
}

export function runLockedOutputGates(output: string, userInput?: string): { passed: boolean; errors: string[] } {
  const allErrors: string[] = [];

  const formatCheck = validateLockedFormat(output);
  if (!formatCheck.valid) {
    allErrors.push(...formatCheck.errors.map(e => `[FORMAT] ${e}`));
  }

  const cleanCheck = validatePublicOutputClean(output);
  if (!cleanCheck.clean) {
    allErrors.push(...cleanCheck.violations.map(v => `[CLEANLINESS] ${v}`));
  }

  const factCheck = validateFactualClaims(output, userInput);
  if (!factCheck.valid) {
    allErrors.push(...factCheck.violations.map(v => `[FACTUAL] ${v}`));
  }

  return { passed: allErrors.length === 0, errors: allErrors };
}

export function serializePublicDecisionOutput(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean; userInput?: string },
): string {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  if (integrity?.unrecoverableCorruption || (integrity?.corruptionDetected && !integrity?.recoverySucceeded)) {
    console.warn(`[PUBLIC-SERIALIZER] Corruption blocks output (unrecoverable=${integrity.unrecoverableCorruption}, detected=${integrity.corruptionDetected}, recovered=${integrity.recoverySucceeded})`);
    return LOCKED_FAILURE_RESPONSE;
  }

  const resolution = resolveTerminalState(decisionState, integrity);
  if (resolution.blocksOutput) {
    console.warn(`[PUBLIC-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);
    return LOCKED_FAILURE_RESPONSE;
  }

  // Task #765: memoized — cache hits are O(1) when the relevant slice of decisionState is unchanged.
  const correctionResult = applySynthesisCorrectionLayerMemoized(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.correctedFields) {
    const lockedFields = extractLockedFieldsFromCorrected(correctionResult.correctedFields, decisionState);
    const rawLockedOutput = buildLockedPublicResponse(lockedFields, options?.userInput);

    if (rawLockedOutput) {
      const lockedOutput = stripFabricatedStatistics(rawLockedOutput, options?.userInput);
      const gateResult = runLockedOutputGates(lockedOutput, options?.userInput);
      if (gateResult.passed) {
        console.log(`[PUBLIC-SERIALIZER] Locked builder produced valid output (${correctionResult.corrections.length} corrections)`);
        return scanOutputForLeaks(lockedOutput);
      }
      console.error(`[PUBLIC-SERIALIZER] Locked output failed gates: ${gateResult.errors.join("; ")}`);
    } else {
      console.error("[PUBLIC-SERIALIZER] Locked builder returned null after repair attempt");
    }
  }

  if (correctionResult.hardFail) {
    console.error(`[PUBLIC-SERIALIZER] Correction layer hard-failed: ${correctionResult.hardFailReason}`);
  } else if (!correctionResult.success) {
    console.error("[PUBLIC-SERIALIZER] Correction layer returned no corrected fields");
  }

  const rawFallbackOutput = buildMinimalOutputFromDecisionState(decisionState);
  if (rawFallbackOutput) {
    const fallbackOutput = stripFabricatedStatistics(rawFallbackOutput, options?.userInput);
    const fallbackGateResult = runLockedOutputGates(fallbackOutput, options?.userInput);
    if (fallbackGateResult.passed) {
      console.log("[PUBLIC-SERIALIZER] Fallback: built valid output from raw decision state fields");
      return scanOutputForLeaks(fallbackOutput);
    }
    console.error(`[PUBLIC-SERIALIZER] Fallback output also failed gates: ${fallbackGateResult.errors.join("; ")}`);
  } else {
    console.error("[PUBLIC-SERIALIZER] Fallback: could not build minimal output from raw decision state");
  }

  return LOCKED_FAILURE_RESPONSE;
}

export function serializePublicDecisionOutputStrict(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean; userInput?: string },
): StrictSerializationResult {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  if (integrity?.unrecoverableCorruption || (integrity?.corruptionDetected && !integrity?.recoverySucceeded)) {
    console.warn(`[STRICT-SERIALIZER] Corruption blocks output (unrecoverable=${integrity.unrecoverableCorruption}, detected=${integrity.corruptionDetected}, recovered=${integrity.recoverySucceeded})`);
    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: 'CORRUPTION_BLOCKS_OUTPUT',
      lockedBuilderUsed: false,
    };
  }

  const resolution = resolveTerminalState(decisionState, integrity);
  if (resolution.blocksOutput) {
    console.warn(`[STRICT-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);
    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: `TERMINAL_STATE_BLOCKS_OUTPUT: ${resolution.terminalState}`,
      lockedBuilderUsed: false,
    };
  }

  // Task #765: memoized — cache hits are O(1) when the relevant slice of decisionState is unchanged.
  const correctionResult = applySynthesisCorrectionLayerMemoized(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.correctedFields) {
    const lockedFields = extractLockedFieldsFromCorrected(correctionResult.correctedFields, decisionState);
    const rawLockedOutput = buildLockedPublicResponse(lockedFields, options?.userInput);

    if (rawLockedOutput) {
      const lockedOutput = stripFabricatedStatistics(rawLockedOutput, options?.userInput);
      const gateResult = runLockedOutputGates(lockedOutput, options?.userInput);
      if (gateResult.passed) {
        console.log(`[STRICT-SERIALIZER] Locked builder produced valid output (${correctionResult.corrections.length} corrections)`);
        return {
          output: scanOutputForLeaks(lockedOutput),
          serializerPassed: true,
          sharpeningFailed: false,
          sharpeningFallbackUsed: false,
          strictSerializerUsed: true,
          correctedFields: correctionResult.correctedFields,
          reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
          failureReason: null,
          lockedBuilderUsed: true,
          whyLogicContradicted: correctionResult.whyLogicContradicted ?? false,
        };
      }
      // Layer 3: if the ONLY gate failures are action sentence errors, attempt string-level self-repair
      const isOnlyActionSentenceError = gateResult.errors.length > 0 &&
        gateResult.errors.every(e => /Action must be exactly 1 sentence/.test(e));
      if (isOnlyActionSentenceError) {
        const outputLines = lockedOutput.split("\n");
        const actionTitleIdx = outputLines.findIndex(l => l.trim() === "What to do next");
        if (actionTitleIdx >= 0) {
          const contentIdx = outputLines.findIndex((l, i) => i > actionTitleIdx && l.trim().length > 0);
          if (contentIdx >= 0 && countSentences(outputLines[contentIdx]) > 1) {
            const firstSent = truncateToFirstSentence(outputLines[contentIdx].trim());
            outputLines[contentIdx] = firstSent.endsWith(".") || firstSent.endsWith("!") || firstSent.endsWith("?") ? firstSent : `${firstSent}.`;
            const repairedOutput = outputLines.join("\n");
            const repairedGateResult = runLockedOutputGates(repairedOutput, options?.userInput);
            if (repairedGateResult.passed) {
              console.log("[STRICT-SERIALIZER] Self-repaired: truncated multi-sentence action to 1 sentence — gate now passes");
              return {
                output: scanOutputForLeaks(repairedOutput),
                serializerPassed: true,
                sharpeningFailed: false,
                sharpeningFallbackUsed: false,
                strictSerializerUsed: true,
                correctedFields: correctionResult.correctedFields,
                reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
                failureReason: null,
                lockedBuilderUsed: true,
                whyLogicContradicted: correctionResult.whyLogicContradicted ?? false,
              };
            }
            console.error(`[STRICT-SERIALIZER] Self-repair attempt also failed gates: ${repairedGateResult.errors.join("; ")}`);
          }
        }
      }
      console.error(`[STRICT-SERIALIZER] Locked output failed gates: ${gateResult.errors.join("; ")}`);
      return {
        output: null,
        serializerPassed: false,
        sharpeningFailed: true,
        sharpeningFallbackUsed: false,
        strictSerializerUsed: true,
        correctedFields: null,
        reconciledConfidenceScore: null,
        failureReason: `Locked output failed validation gates: ${gateResult.errors.join("; ")}`,
        lockedBuilderUsed: true,
      };
    }

    console.error("[STRICT-SERIALIZER] Locked builder returned null after repair attempt — trying fallback from raw state");
    const rawFallbackOutput = buildMinimalOutputFromDecisionState(decisionState);
    if (rawFallbackOutput) {
      const fallbackOutput = stripFabricatedStatistics(rawFallbackOutput, options?.userInput);
      const fallbackGateResult = runLockedOutputGates(fallbackOutput, options?.userInput);
      if (fallbackGateResult.passed) {
        console.log("[STRICT-SERIALIZER] Fallback: built valid output from raw decision state fields");
        return {
          output: scanOutputForLeaks(fallbackOutput),
          serializerPassed: true,
          sharpeningFailed: false,
          sharpeningFallbackUsed: true,
          strictSerializerUsed: true,
          correctedFields: correctionResult.correctedFields,
          reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
          failureReason: null,
          lockedBuilderUsed: false,
          whyLogicContradicted: correctionResult.whyLogicContradicted ?? false,
        };
      }
      console.error(`[STRICT-SERIALIZER] Fallback output also failed gates: ${fallbackGateResult.errors.join("; ")}`);
    }

    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: true,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: "Locked builder returned null after repair — fallback also failed",
      lockedBuilderUsed: true,
    };
  }

  const failReason = correctionResult.hardFail
    ? correctionResult.hardFailReason || "Sharpening hard-failed"
    : "Correction layer returned no output";
  console.error(`[STRICT-SERIALIZER] FAILED — ${failReason}`);

  return {
    output: null,
    serializerPassed: false,
    sharpeningFailed: true,
    sharpeningFallbackUsed: false,
    strictSerializerUsed: true,
    correctedFields: null,
    reconciledConfidenceScore: null,
    failureReason: failReason,
    lockedBuilderUsed: false,
  };
}

const HARD_BLOCK_VALIDATORS = new Set([
  "noPrivateLeakage",
  "serializerBoundary",
  "requiredFieldsHard",
  "outputAuthority",
  "primaryRiskAlignment",
  "confidenceUnified",
]);

function buildMinimalOutputFromDecisionState(decisionState: DecisionState): string | null {
  const collapse = (s: string) => s.replace(/[\n\r]+/g, " ").replace(/\s{2,}/g, " ").trim();

  let decision = collapse(decisionState.finalDecision || "");
  const why = collapse(decisionState.why || "");
  const primaryRisk = collapse(decisionState.primaryRisk || "");
  const reversal = collapse(decisionState.stability?.reversalThreshold || "");
  let nextAction = collapse(decisionState.execution?.doThisNext || decisionState.execution?.doThisNow || "");
  const dominantConstraint = collapse(decisionState.dominantConstraintCanonical || decisionState.dominantConstraint || "");

  if (!decision || !why || !primaryRisk) {
    console.error(`[FALLBACK-BUILDER] Cannot build minimal output — missing core fields (decision=${!!decision}, why=${!!why}, primaryRisk=${!!primaryRisk})`);
    return null;
  }

  if (countSentences(decision) > 1) {
    decision = truncateToFirstSentence(decision).replace(/\.?\s*$/, "");
  }
  if (containsHedging(decision)) {
    decision = stripHedgingFromText(decision);
  }
  if (countSentences(nextAction) > 1) {
    nextAction = truncateToFirstSentence(nextAction).replace(/\.?\s*$/, "");
  }
  if (containsChainedAction(nextAction)) {
    nextAction = stripChainedActionFromText(nextAction);
  }

  const confidence = mapConfidenceScore(decisionState.stability?.confidenceScore ?? 50);
  let monitorSignal = "";
  if (decisionState.monitoring?.alertConditions?.length > 0) {
    monitorSignal = decisionState.monitoring.alertConditions[0];
  } else if (decisionState.monitoring?.nextCheckpoint) {
    monitorSignal = decisionState.monitoring.nextCheckpoint;
  } else if (decisionState.monitoring?.liveSignals?.length > 0) {
    monitorSignal = decisionState.monitoring.liveSignals[0];
  } else {
    monitorSignal = "Review decision conditions periodically";
  }

  const fallbackReversal = reversal || "Significant change in underlying conditions";
  const fallbackAction = nextAction || "Review this decision within the relevant timeframe";
  const fallbackConstraint = dominantConstraint || "Primary consideration";

  const fields: LockedResponseFields = {
    decision,
    why,
    primaryRisk,
    reversal: fallbackReversal,
    nextAction: fallbackAction,
    trustLine: "",
    confidence,
    dominantConstraint: fallbackConstraint,
    monitorSignal,
  };

  const result = buildLockedPublicResponse(fields);
  if (result) {
    console.log("[FALLBACK-BUILDER] Successfully built output from raw decision state fields");
  } else {
    console.error("[FALLBACK-BUILDER] Raw decision state fields also failed locked builder validation");
  }
  return result;
}

export function buildValidatorFailsafeOutput(
  decisionState: DecisionState,
  validationResults: { allPassed: boolean; results: Record<string, { valid: boolean; errors: string[]; warnings: string[] }> },
  options?: { decisionInevitable?: boolean },
): string {
  const failedValidators = Object.entries(validationResults.results)
    .filter(([, v]) => !v.valid)
    .map(([k]) => k);

  const hardBlockFailures = failedValidators.filter(v => HARD_BLOCK_VALIDATORS.has(v));
  const hasHardBlockFailure = hardBlockFailures.length > 0;

  if (hasHardBlockFailure) {
    const errorDetails = hardBlockFailures
      .flatMap(v => (validationResults.results[v]?.errors || []).slice(0, 2))
      .join("; ");
    console.error(`[VALIDATOR-FAILSAFE] Hard block on validators: ${hardBlockFailures.join(", ")} — ${errorDetails}`);
    return LOCKED_FAILURE_RESPONSE;
  }

  return serializePublicDecisionOutput(decisionState, undefined, options);
}

export function stripSelectionTraceFromPublicOutput(decisionState: DecisionState): DecisionState {
  if (!decisionState.constraintSelection?.selectionTrace) return decisionState;
  const { selectionTrace: _trace, ...restSelection } = decisionState.constraintSelection;
  return {
    ...decisionState,
    constraintSelection: restSelection as typeof decisionState.constraintSelection,
  };
}

export function serializeAdminSession(
  decisionState: DecisionState,
  privateSynthesizedOutput: string,
  semanticHardeningAudit?: SemanticHardeningAudit | null,
): Record<string, unknown> {
  return {
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideHistory: decisionState.overrideAuditTrail,
    metadata: decisionState.metadata,
    authority: decisionState.authority,
    stability: decisionState.stability,
    pressure: decisionState.pressure,
    execution: decisionState.execution,
    monitoring: decisionState.monitoring,
    ...(semanticHardeningAudit ? { semanticHardeningAudit } : {}),
  };
}

// ── Test-only named exports ───────────────────────────────────────────────────
// These functions are private by design but exposed here for deterministic unit
// testing. They must NOT be imported by application code — only by test files.
export const _test = {
  countSentences,
  reorientActionForDecisionQuestion,
  formatReversalAsBullets,
  augmentReversalBullets,
  truncateToFirstSentence,
  // Task #1376 Fix-D regression test hook: expose deriveTensionConstraint so tests can
  // assert the zero-signal fallback is a noun phrase that slots cleanly into templates.
  deriveTensionConstraint,
  // Task #1696 — expose containsTemplateInjection for unit testing the banned
  // template phrase detection that gates LLM WHY pass-through in buildSemanticWhy.
  containsTemplateInjection,
};

/**
 * Task #1697 — Deterministic decision-first enforcement for synthesized prose.
 *
 * Ensures the decision sentence appears within the first 200 characters of the
 * synthesized output. Works deterministically (no LLM calls):
 *   1. Exact match within 200 chars → no-op, return as-is.
 *   2. "DECISION:" label within 200 chars → no-op (structured LLM output already correct).
 *   3. Leading-words partial match within 200 chars → no-op.
 *   4. Exact match past 200 chars → extract, prepend, collapse remainder.
 *   5. Not found at all → prepend the decision sentence cleanly.
 *
 * Called by applyIntegratedDecisionStack after splitDecisionStackOutput so the
 * enforcement applies only to the public-facing portion of the synthesis.
 *
 * @internal — exported for unit testing only
 */
export function enforceDecisionOpensFirst(
  output: string,
  decisionSentence: string,
  domain: DecisionOutputDomain = "general",
): string {
  if (!output.trim() || !decisionSentence.trim()) return output;

  const cleanDecision = decisionSentence.trim().replace(/\.?\s*$/, "");
  if (cleanDecision.length < 5) return output;

  // Check 1: exact match already within 200 chars — no-op
  const exactIdx = output.indexOf(cleanDecision);
  if (exactIdx !== -1 && exactIdx < 200) {
    return output;
  }

  // Check 2: "DECISION:" structured label within 200 chars — no-op
  // The LLM sometimes emits "DECISION: [text]" as the first line; this is already correct.
  const decisionLabelMatch = output.match(/^DECISION:\s*/m);
  if (decisionLabelMatch && (decisionLabelMatch.index ?? Infinity) < 200) {
    return output;
  }

  // Check 3: leading-words partial match within 200 chars — no-op
  // Uses the first 3 words of the decision for rephrase-tolerant matching.
  // 3 words are enough to confirm the output opens with the same decision
  // without being so long that minor LLM rephrasing (inserting "at the company",
  // "now", "today", etc.) causes a miss.
  const leadingWordList = cleanDecision.split(/\s+/).slice(0, 3);
  if (leadingWordList.length >= 3) {
    const escapedWords = leadingWordList.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const leadingRx = new RegExp(escapedWords.join("\\s+"), "i");
    const leadingMatch = output.match(leadingRx);
    if (leadingMatch && (leadingMatch.index ?? Infinity) < 200) {
      return output;
    }
  }

  const prefix = cleanDecision.endsWith(".") || cleanDecision.endsWith("!") || cleanDecision.endsWith("?")
    ? cleanDecision
    : `${cleanDecision}.`;

  // Check 4: exact match found but buried past 200 chars — extract and prepend
  if (exactIdx !== -1 && exactIdx >= 200) {
    const before = output.slice(0, exactIdx).replace(/\s+$/, "");
    const after = output.slice(exactIdx + cleanDecision.length).replace(/^[.!?]?\s*/, "");
    console.log(`[DECISION-FIRST] Moved buried decision from char ${exactIdx} to front (domain=${domain})`);
    const remainder = [before, after].filter(s => s.trim()).join(" ").replace(/\s{2,}/g, " ").trim();
    return remainder ? `${prefix}\n\n${remainder}` : prefix;
  }

  // Check 5: not found at all — prepend the decision sentence
  console.log(`[DECISION-FIRST] Decision not found in synthesized output — prepending (domain=${domain})`);
  return `${prefix}\n\n${output}`;
}

export function serializeAuditArtifact(
  decisionState: DecisionState,
  privateSynthesizedOutput: string,
  validatorResults: Record<string, unknown>,
  phaseExecutionSummary: Array<{ phaseId: string; status: string }>,
  semanticHardeningAudit?: SemanticHardeningAudit | null,
): Record<string, unknown> {
  return {
    version: "1.0",
    timestamp: new Date().toISOString(),
    sessionId: decisionState.sessionId,
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideAuditTrail: decisionState.overrideAuditTrail,
    validatorResults,
    phaseExecutionSummary,
    metadata: {
      ...decisionState.metadata,
      exportType: "audit",
    },
    ...(semanticHardeningAudit ? { semanticHardeningAudit } : {}),
  };
}
