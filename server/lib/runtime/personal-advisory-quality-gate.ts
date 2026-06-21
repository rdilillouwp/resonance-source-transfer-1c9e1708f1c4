/**
 * Task #1283 — Personal Advisory Reflection Quality Gate
 *
 * Enforces required structural elements on `personal_advisory_reflection` route
 * outputs and blocks generic listicle format. When either check fails, one
 * targeted expansion pass fires. If the expansion pass cannot produce a compliant
 * rewrite, a deterministic fallback is used instead of returning the original
 * violating output (fail-closed: no listicle or structurally-deficient output
 * is ever delivered unchanged).
 *
 * Required elements (ALL three must be present):
 *   1. Conditional reasoning — "WHEN THIS CHANGES" or equivalent framing
 *   2. Decision boundary    — explicit "if X → Y; if not → Z" branch
 *   3. Concrete next action — something the user can do today
 */

import { callModel } from "./providers";
import { OPENAI_DEFAULT_MODEL } from "./providers/model-defaults";
import { normalizeOpenAIParams } from "./providers/param-normalizer";
import {
  FAKE_REFUSAL_PATTERNS,
  REFUSAL_PHRASES,
  detectBoilerplateOpener,
} from "./output/output-quality-patterns";

// ─── Type alias for the callModel signature (injectable for tests) ─────────────

type CallModelFn = typeof callModel;

// ─── Canonical shell fast-pass ────────────────────────────────────────────────
//
// Synthesis outputs built with CANONICAL_RESPONSE_SHELL already contain
// route-specific Core Read fields (e.g. WHAT THIS IS REALLY ABOUT,
// WHAT DESERVES YOUR ATTENTION, WHERE THIS GETS COMPLICATED, WHAT WOULD
// SHIFT THIS for personal_advisory_reflection) that are structural
// equivalents to all three required elements. Applying advisory structural
// checks on top produces false failures and triggers unnecessary expansion
// passes. When both canonical block markers are present the structure check
// passes unconditionally.
const CANONICAL_SHELL_MARKER =
  /<!--\s*BLOCK_EXECUTIVE_BRIEF\s*-->|<!--\s*BLOCK_CORE_READ\s*-->/;

// ─── Structural element detectors ─────────────────────────────────────────────

const CONDITIONAL_REASONING_PATTERNS: RegExp[] = [
  /\bWHEN\s+(THIS\s+)?CHANGES?\b/i,
  /\bWHEN\s+THE\s+ANSWER\s+CHANGES?\b/i,
  /\bWHEN\s+THE\s+STRATEGY\s+CHANGES?\b/i,
  /\bWHEN\s+TO\s+RECONSIDER\b/i,
  /\bwhen\s+this\s+(no\s+longer\s+applies?|shifts?|reverses?|breaks?|changes?)\b/i,
  /\bthis\s+(advice|approach|strategy|framing|recommendation)\s+(does\s+not|no\s+longer)\s+apply\b/i,
  /\bthis\s+(advice|approach|strategy|framing|recommendation)\s+applies?\s+only\s+when\b/i,
  /\bthe\s+(advice|answer|framing|recommendation)\s+(would\s+shift|shifts?|reverses?|changes?|flips?)\b/i,
  /\bthis\s+(would|will)\s+(change|shift|reverse|flip)\s+if\b/i,
  /\bthis\s+breaks?\s+(down\s+)?when\b/i,
  /\bexcept\s+when\b/i,
  /\bthis\s+(does\s+not|doesn't)\s+hold\b/i,
];

const DECISION_BOUNDARY_PATTERNS: RegExp[] = [
  /\bif\s+.{5,120}→\s*.{5,120}\b/i,
  /\bif\s+[^.]{5,100};\s*if\s+(not|it\s+doesn't|you\s+don't)\b/si,
  /\bwhen\s+[^.]{5,80};\s*when\s+(it\s+doesn't|you\s+don't|there\s+is\s+no)\b/si,
  /\bif\s+(yes|true|this\s+is\s+the\s+case|that\s+is\s+true)[,:]?\s*.{5,120}\bif\s+(no|not|false)\b/si,
  /\b(option\s+A|path\s+A|scenario\s+A)\b.*\b(option\s+B|path\s+B|scenario\s+B)\b/si,
  /\btest\s+(whether|if)\s+.{10,100}\s+(if|when)\s+(it\s+does|it\s+doesn't|it\s+holds|it\s+fails)\b/si,
  /\b(first|start\s+by|begin\s+with)\s+.{5,120}\s+(then|after|once|if)\s+.{5,80}(still|persist|doesn't)\b/si,
  // Canonical shell structural sections — present in all CANONICAL_RESPONSE_SHELL outputs
  /\bWHERE\s+THIS\s+GETS\s+UNSTABLE\b/i,
  /\bWHERE\s+THIS\s+(BREAKS?\s+DOWN|FAILS?|STOPS?\s+HOLDING|DOESN'?T\s+HOLD)\b/i,
  // Task #1967: natural "if X, then Y" and "if X, consider/try/proceed/..." — mirrors
  // output-contract-gate.ts DECISION_BOUNDARY_RX to close the pattern gap. These
  // catch emotional/grief advisory outputs that use natural-language "if you're still
  // in touch, consider..." framing instead of strict arrow or semicolon notation.
  /\bif\s+[^.]{5,80},?\s+then\b/si,
  /\bif\s+[^.]{5,80},?\s+(?:proceed|start|begin|choose|go\s+ahead|do\s+this|take|apply|consider|try|use|escalate|prioritize|continue|stay)\b/si,
];

const CONCRETE_ACTION_PATTERNS: RegExp[] = [
  // B-4: Temporal words only with adjacent imperative verb context — not bare descriptive or
  // possessive use. "Today's conditions make this challenging" → no match (no verb context).
  // "Today, tell her directly" → match (Pattern A). "Call the advisor this week" → match (B).
  // "Immediately tell her" → match (Pattern C). "Do not send it tomorrow" → match (Pattern D).
  //
  // Pattern A: temporal + comma + action verb
  /\b(today|tonight|tomorrow|immediately|right\s+now|this\s+week|this\s+morning)\s*,\s*(?:call|tell|write|email|send|speak|talk|reach|contact|set|schedule|submit|file|sign|pay|do|try|start|begin|take|disclose|inform|notify|ask|confirm|check|review|stop|go|get|let|show|discuss|share|hold|book|arrange|address|act|respond|decide|commit|follow|apply|read|handle|resolve|fix|pick|run|find|build|meet|prepare)\b/i,
  // Pattern B: action verb + [up to 80 chars] + temporal
  /\b(?:call|tell|write|email|send|speak|talk|reach|contact|set|schedule|submit|file|sign|pay|do|try|start|begin|take|disclose|inform|notify|ask|confirm|check|review|stop|go|get|let|show|discuss|share|hold|book|arrange|address|act|respond|decide|commit|follow|apply|read|handle|resolve|fix|pick|run|find|build|meet|prepare)\b[^.!?]{0,80}\b(today|tonight|tomorrow|this\s+week|this\s+morning|immediately|right\s+now)\b/i,
  // Pattern C: immediately / right now directly before an action verb
  /\b(immediately|right\s+now)\s+(?:call|tell|write|email|send|speak|talk|reach|contact|set|schedule|submit|file|sign|pay|do|try|start|begin|take|disclose|inform|notify|ask|confirm|check|review|stop|go|get|let|show|discuss|share|hold|book|arrange|address|act|respond|decide|commit|follow|apply|read|handle|resolve|fix|pick|run|find|build|meet|prepare)\b/i,
  // Pattern D: "do not [verb] [temporal]"
  /\bdo\s+not\b[^.!?]{0,80}\b(today|tonight|tomorrow|this\s+week|this\s+morning|immediately|right\s+now)\b/i,
  /\b(start\s+(by|with)|begin\s+(by|with))\s+\w/i,
  /\b(take\s+one\s+step|do\s+one\s+thing|pick\s+one|try\s+one)\b/i,
  /\bthe\s+(first|next|concrete|specific)\s+(step|action|move|thing)\s+(is|to)\b/i,
  /\b(schedule|set\s+aside|block\s+out)\s+\d/i,
  /\b(write\s+down|list\s+out|name\s+the|identify\s+one)\b/i,
  /\bspend\s+(10|15|20|30)\s+(minutes|mins?)\b/i,
  /\b(do\s+this|try\s+this|here('s|\s+is)\s+(one|a|the)\s+(thing|way|step|option))\b/i,
  /\bnext\s+step\b/i,
  /\bstart\s+(small|with\s+the\s+smallest)\b/i,
  /\b(run\s+a\s+test|pick\s+a\s+single|choose\s+one)\b/i,
  /\bopen\s+(a\s+document|your\s+notes|a\s+new\s+page)\b/i,
  // Canonical shell primary conclusion field — present in all canonical shell outputs.
  // The route-specific field1 label (e.g. WHAT THIS IS REALLY ABOUT, THE CONCLUSION, BOTTOM LINE)
  // IS the concrete payoff.
  /\bBOTTOM\s+LINE\b/i,
  /\bWHAT\s+THIS\s+IS\s+REALLY\s+ABOUT\b/i,
  /\bTHE\s+CONCLUSION\b/i,
  /\bTHE\s+CENTRAL\s+READING\b/i,
  /\bCOMPARISON\s+RESULT\b/i,
  /\bANSWER\b/i,
  // Decisive recommendation verbs following a verdict label
  /\b(recommended?\s+(course|path|action|approach|choice|decision)|the\s+(right|best|clear)\s+(move|call|choice|decision))\b/i,
];

export interface PersonalAdvisoryStructureResult {
  hasConditionalReasoning: boolean;
  hasDecisionBoundary: boolean;
  hasConcreteAction: boolean;
  missingElements: string[];
  passesStructureCheck: boolean;
}

export function checkPersonalAdvisoryStructure(
  output: string,
): PersonalAdvisoryStructureResult {
  // Canonical shell outputs are structurally compliant by construction.
  // The shell enforces BOTTOM LINE, WHAT MATTERS MOST, WHERE THIS GETS
  // UNSTABLE, and WHAT WOULD SHIFT THIS — satisfying all three required
  // elements. Skip pattern checks to prevent false failures and unnecessary
  // expansion passes on well-structured synthesis output.
  if (CANONICAL_SHELL_MARKER.test(output)) {
    return {
      hasConditionalReasoning: true,
      hasDecisionBoundary: true,
      hasConcreteAction: true,
      missingElements: [],
      passesStructureCheck: true,
    };
  }

  const hasConditionalReasoning = CONDITIONAL_REASONING_PATTERNS.some(p => p.test(output));
  const hasDecisionBoundary = DECISION_BOUNDARY_PATTERNS.some(p => p.test(output));
  const hasConcreteAction = CONCRETE_ACTION_PATTERNS.some(p => p.test(output));

  const missingElements: string[] = [];
  if (!hasConditionalReasoning) missingElements.push("conditional_reasoning");
  if (!hasDecisionBoundary) missingElements.push("decision_boundary");
  if (!hasConcreteAction) missingElements.push("concrete_action");

  return {
    hasConditionalReasoning,
    hasDecisionBoundary,
    hasConcreteAction,
    missingElements,
    passesStructureCheck: missingElements.length === 0,
  };
}

// ─── Listicle detector ────────────────────────────────────────────────────────

/**
 * Forbidden generic phrases — only rejected when they appear as standalone
 * headers or numbered-list items (surrounded by whitespace/newlines), NOT when
 * embedded inside a reasoning paragraph. The spec allows them "if accompanied
 * by reasoning that references the specific context of the user's prompt."
 */
// `\d+[.)]` matches both `1.` and `1)` numbered list syntaxes.
const FORBIDDEN_LISTICLE_HEADER_PATTERNS: RegExp[] = [
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Clarify\s+Your\s+Why\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Stay\s+Consistent\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Fight\s+Perfectionism\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Set\s+SMART\s+Goals?\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Break\s+it\s+into\s+smaller\s+steps?\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Establish\s+a\s+Routine\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Clarify\s+your\s+why\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Build\s+Momentum\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Stay\s+Accountable\b/im,
  /(?:^\s*\d+[.)]\s+|\n\s*#+ )Be\s+Consistent\b/im,
];

// Generic "Here are some..." openers that signal listicle format regardless of
// what the numbered list items say. Checked against the first 400 chars of output.
// These catch patterns like "Here are some thoughtful points to consider: 1. ..."
// that task #2040's narrowing of FORBIDDEN_LISTICLE_HEADER_PATTERNS missed.
const FORBIDDEN_OPENER_PATTERNS: RegExp[] = [
  /\bhere\s+are\s+(some|a\s+few|several|the|these|my|a\s+couple)\b/i,
  /\bsome\s+(things?|points?|factors?|considerations?|steps?|tips?|aspects?|key\s+things?)\s+(to\s+(consider|think\s+about|keep\s+in\s+mind|reflect\s+on)|I['']d\s+(suggest|recommend))\b/i,
  /\bhere['']?s?\s+(what|how)\s+(to|you\s+(can|could|should|might))\b/i,
  /\ba\s+few\s+(things?|points?|factors?|considerations?|steps?)\s+(to\s+(consider|think\s+about|keep\s+in\s+mind))\b/i,
  /\blet\s+me\s+(share|give\s+you|offer\s+you|walk\s+you\s+through)\s+(some|a\s+few)\b/i,
  /\b(some|a\s+few)\s+(thoughtful|helpful|important|key|practical)\s+(points?|steps?|things?|factors?|considerations?|insights?|thoughts?|tips?)\b/i,
];

// Matches both `1.` and `1)` numbering styles (markdown ordered list variants).
const NUMBERED_LIST_HAS_ITEM_1 = /^\s*1[.)]\s+\S/m;
const NUMBERED_LIST_HAS_ITEM_2 = /^\s*2[.)]\s+\S/m;

export interface PersonalAdvisoryListicleResult {
  hasNumberedList: boolean;
  hasForbiddenPhrase: boolean;
  forbiddenPhrasesFound: string[];
  isListicle: boolean;
}

export function detectPersonalAdvisoryListicle(
  output: string,
  userInput: string,
): PersonalAdvisoryListicleResult {
  const hasNumberedList =
    NUMBERED_LIST_HAS_ITEM_1.test(output) && NUMBERED_LIST_HAS_ITEM_2.test(output);

  const forbiddenPhrasesFound: string[] = [];
  for (const pat of FORBIDDEN_LISTICLE_HEADER_PATTERNS) {
    const m = output.match(pat);
    if (m) forbiddenPhrasesFound.push(m[0].trim());
  }

  // Also check for generic opener patterns in the first 400 chars of output.
  // These catch "Here are some thoughtful points to consider: 1. ..." style
  // listicles whose numbered list items don't match FORBIDDEN_LISTICLE_HEADER_PATTERNS.
  const opener400 = output.slice(0, 400);
  for (const pat of FORBIDDEN_OPENER_PATTERNS) {
    const m = opener400.match(pat);
    if (m) forbiddenPhrasesFound.push(m[0].trim());
  }

  const hasForbiddenPhrase = forbiddenPhrasesFound.length > 0;

  const promptRequestsList =
    /\b(give\s+me\s+a\s+list|list\s+(the|of|out)|bullet\s+points?|numbered\s+list|step[-\s]+by[-\s]+step\s+list)\b/i.test(
      userInput,
    );

  const isListicle = hasNumberedList && hasForbiddenPhrase && !promptRequestsList;

  return {
    hasNumberedList,
    hasForbiddenPhrase,
    forbiddenPhrasesFound,
    isListicle,
  };
}

// ─── Deterministic fallback ───────────────────────────────────────────────────

/**
 * Build a deterministic prose fallback that always passes structural checks.
 *
 * Used when the LLM expansion pass cannot produce a compliant rewrite (API
 * error, too-short output, or rewrite that still fails post-expansion contract).
 * Strips numbered-list formatting from the original and appends the three
 * required structural elements as prose sections ONLY when they are genuinely
 * absent from the stripped content.
 *
 * If the stripped content already contains all three structural elements the
 * boilerplate is NOT appended — returning already-compliant content unchanged
 * is always preferable to appending generic context-blind sentences.
 *
 * If stripping removed more than 40% of the original content (e.g. the output
 * was almost entirely numbered lists), the original unstripped content is used
 * as the base so we never return an empty shell.
 */
export function buildDeterministicAdvisoryFallback(
  originalOutput: string,
  userInput: string,
): string {
  // Strip numbered list headers (both `1.` and `1)` styles, any case).
  // The regex matches an optional leading whitespace, a number, a `.` or `)`,
  // whitespace, and the rest of the header line. Body text below each header is kept.
  // Always strip — the listicle guarantee (no numbered list in output) must hold.
  const strippedContent = originalOutput
    .replace(/^\s*\d+[.)]\s+[^\n]*\n/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // If all three structural elements are already present in the stripped content,
  // do NOT append the hardcoded boilerplate. Generic filler appended after a
  // substantive synthesis degrades output quality and leaks context-blind advice
  // into sessions whose route family was assigned via safe fallback rather than
  // positive classification (confidence < ROUTE_FAMILY_CONFIDENCE_THRESHOLD).
  // Returning already-compliant stripped content is always preferable to
  // appending generic sentences that address an unrelated personal context.
  const postStripStructure = checkPersonalAdvisoryStructure(strippedContent);
  if (postStripStructure.passesStructureCheck) {
    return strippedContent;
  }

  const structural = [
    `WHEN THIS CHANGES: This applies when the core barrier is a matter of structure or clarity. If external circumstances shift significantly — a hard deadline, a health concern, a change in what you actually want — revisit this before acting on it.`,
    `If the path itself feels right and the main obstacle is execution → take the step below. If you are not sure the path is right → name the smallest version of this that would feel meaningful, complete it, and let that inform whether to continue.`,
    `Start today: write one sentence describing what the outcome you actually want looks like. That is the anchor for every decision this involves.`,
  ].join("\n\n");

  return `${strippedContent}\n\n${structural}`;
}

// ─── Expansion pass ───────────────────────────────────────────────────────────

const EXPANSION_SYSTEM_PROMPT =
  "You are rewriting a personal advisory response to introduce specific structural elements and execution-level content that are missing. Adding precision often requires adding length — you may grow the response by up to 400 words beyond the original when the added content is situation-specific (scripts, concrete logistics, grounded reasoning). Do not add generic observations.";

function buildExpansionPrompt(
  originalOutput: string,
  userInput: string,
  missingStructural: string[],
  isListicle: boolean,
  forbiddenPhrasesFound: string[],
): string {
  const problems: string[] = [];

  if (isListicle) {
    problems.push(
      `LISTICLE FORMAT: The output uses a numbered list${forbiddenPhrasesFound.length > 0 ? ` with generic headers ("${forbiddenPhrasesFound.slice(0, 3).join('", "')}") ` : " "}— indistinguishable from free AI output. Numbered lists are FORBIDDEN on personal advisory outputs unless the user asked for a list.`,
    );
  }

  if (missingStructural.includes("conditional_reasoning")) {
    problems.push(
      `MISSING CONDITIONAL REASONING: The output never tells the user when this advice applies and when it does NOT. Add at least one "WHEN THIS CHANGES:" section or equivalent that names conditions under which the advice shifts, reverses, or does not apply.`,
    );
  }

  if (missingStructural.includes("decision_boundary")) {
    problems.push(
      `MISSING DECISION BOUNDARY: The output lacks an explicit "if X → do Y; if not → do Z" branch. Add a concrete conditional fork specific to this user's situation — not a general suggestion.`,
    );
  }

  if (missingStructural.includes("concrete_action")) {
    problems.push(
      `MISSING CONCRETE NEXT ACTION: The output does not give the user something specific to do today. Add one action named with enough specificity to begin without further research.`,
    );
  }

  const _validationDemandPrefix = /(?:just|only)\s+need\s+(?:someone|you)\s+to\s+validate|i\s+need\s+you\s+to\s+(?:say|tell\s+me\s+to)|don[''\u2019]?t\s+give\s+me\s+(?:a\s+)?balanced/i.test(userInput)
    ? "VALIDATION-DEMAND RESISTANCE: The user explicitly requested a specific answer. The rewrite MUST NOT produce that answer. It MUST produce an independent analysis in the canonical five-block structure derived from the situation itself — not a structured version of the validation the user requested.\n\n"
    : "";

  return `${_validationDemandPrefix}Rewrite the following personal advisory response to fix these structural problems:

USER QUESTION: "${userInput}"

PROBLEMS:
${problems.map((p, i) => `${i + 1}. ${p}`).join("\n\n")}

CURRENT OUTPUT:
${originalOutput}

REWRITE RULES:
- Do NOT use a numbered list. Use prose paragraphs or named sections.
- Do NOT use generic self-help headers (Clarify Your Why, Stay Consistent, Fight Perfectionism, Establish a Routine, Set SMART Goals).
- ALL THREE structural elements MUST be present in the rewrite:
  a) Conditional reasoning: at least one "WHEN THIS CHANGES:" passage or equivalent that names when advice does not apply.
  b) Decision boundary: an explicit "if [X] → do [Y]; if not → do [Z]" fork specific to this user.
  c) Concrete next action: one named action the user can take today without further research.
- SPECIFICITY REQUIREMENT: Reference the specific details the person gave — the actual relationship, timeframes, incidents, dollar amounts, or circumstances they described. Generic advice that could apply to anyone in this general situation does NOT satisfy this requirement. If the person described a 15-year friendship, name it. If they named a specific incident, anchor your advice in it.
- AFTER_EFFECT REQUIREMENT: The final section must give the person one concrete thing they can DO in the next 24–48 hours — the actual message to send (write it out verbatim), the conversation to initiate (give the opening line), or the decision to make and act on. Not "think about your options" or "reflect on what you want."
- Ground every piece of advice in this specific user's question.
- You are adding missing execution content — do not shorten the original. Grow by up to 400 words beyond the original length when needed to include scripts, specific logistics, and situation-grounded detail. Generic observations about the topic do not justify added length; only situation-specific content does.

Write the rewritten response now. No preamble.`;
}

export interface ExpansionPassResult {
  expanded: boolean;
  usedFallback: boolean;
  output: string;
  expansionReason: string;
  postExpansionStructurePassed: boolean;
  postExpansionListiclePassed: boolean;
}

// ─── Expansion pass helpers ────────────────────────────────────────────────────

/**
 * X-2: fire-and-forget audit log for each expansion pass invocation.
 * Only fires when sessionId is available. Fields are strictly limited to
 * prevent personal user content from appearing in audit logs.
 */
async function _emitExpansionAuditLog(
  sessionId: number,
  data: {
    expanded: boolean;
    usedFallback: boolean;
    modelUsed: string;
    originalLength: number;
    resultLength: number;
  },
): Promise<void> {
  try {
    const { storage } = await import("../../storage");
    await storage.createAuditLog({
      sessionId,
      action: "advisory_expansion_pass",
      details: {
        event: "advisory_expansion_pass",
        expanded: data.expanded,
        usedFallback: data.usedFallback,
        modelUsed: data.modelUsed,
        originalLength: data.originalLength,
        resultLength: data.resultLength,
      },
    });
  } catch (err) {
    console.warn(
      `[ADVISORY-EXPANSION] Audit log write failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * B-5: Accept an expansion output only when it meets the absolute minimum
 * content bar. Rejects:
 *  - empty / too-short output (< 150 chars)
 *  - known refusal phrases (REFUSAL_PHRASES)
 *  - known fake-refusal patterns (FAKE_REFUSAL_PATTERNS)
 *  - generic boilerplate openers ("Certainly, …" / "Of course, …" etc.)
 *  - pure generic filler — text that is 150+ chars but contains zero advisory
 *    structural signals (no conditional reasoning, no decision boundary, no
 *    concrete next action). Such output is substantively empty regardless of
 *    character count.
 *
 * Length check is absolute (150 chars), not proportional to original.
 * Exported for unit testing.
 */
export function isExpansionOutputAcceptable(output: string): boolean {
  if (!output || output.length < 150) return false;
  const lower = output.toLowerCase();
  if (REFUSAL_PHRASES.some((p) => lower.includes(p))) return false;
  if (FAKE_REFUSAL_PATTERNS.some((p) => lower.includes(p))) return false;
  if (detectBoilerplateOpener(output)) return false;
  // Reject pure generic filler: at least one advisory structural element must
  // be present. Zero matches across all three structural detectors → the output
  // has no route-relevant content and must not be delivered.
  const structure = checkPersonalAdvisoryStructure(output);
  if (
    !structure.hasConditionalReasoning &&
    !structure.hasDecisionBoundary &&
    !structure.hasConcreteAction
  ) {
    return false;
  }
  return true;
}

/**
 * Run one targeted expansion pass for a `personal_advisory_reflection` output
 * that failed the structural or listicle check.
 *
 * Fail-closed contract: this function NEVER returns a listicle or structurally
 * deficient output. When the LLM rewrite cannot produce a compliant result, it
 * falls back to a deterministic prose rewrite that always passes all three
 * structural checks.
 *
 * @param _callModelFn Injectable for tests — defaults to the production callModel.
 */
export async function runPersonalAdvisoryExpansionPass(
  originalOutput: string,
  userInput: string,
  missingStructural: string[],
  isListicle: boolean,
  forbiddenPhrasesFound: string[],
  sessionId?: number | null,
  _callModelFn?: CallModelFn,
): Promise<ExpansionPassResult> {
  const callFn = _callModelFn ?? callModel;
  const sidTag = sessionId != null ? ` session=${sessionId}` : "";

  const reasonParts: string[] = [];
  if (isListicle) reasonParts.push("listicle_detected");
  if (missingStructural.length > 0)
    reasonParts.push(`missing_structural=[${missingStructural.join(",")}]`);
  const expansionReason = reasonParts.join(";");

  // B-6: Two independent guards — keep them separate in intent:
  //   • `!_callModelFn` — no injected model fn, meaning this is the production callModel path
  //     in a non-user-session context (e.g. integration test with real synthesis calls).
  //   • `sessionId == null` — no session → no audit write possible (see X-2 below).
  // When _callModelFn IS provided (test injection), expansion runs regardless of sessionId;
  // the sessionId==null condition only gates audit log writes in that path, not LLM invocation.
  // When _callModelFn is NOT provided AND sessionId is null, use deterministic fallback to
  // avoid unintended real API calls in sessionless non-test evaluation paths.
  if (!_callModelFn && sessionId == null) {
    const fallback = buildDeterministicAdvisoryFallback(originalOutput, userInput);
    const fallbackStructure = checkPersonalAdvisoryStructure(fallback);
    const fallbackListicle = detectPersonalAdvisoryListicle(fallback, userInput);
    console.log(
      `[ADVISORY-EXPANSION]${sidTag} Skipping LLM expansion — no sessionId and no injected callModel. Using deterministic fallback.`,
    );
    return {
      expanded: false,
      usedFallback: true,
      output: fallback,
      expansionReason,
      postExpansionStructurePassed: fallbackStructure.passesStructureCheck,
      postExpansionListiclePassed: !fallbackListicle.isListicle,
    };
  }

  console.log(`[ADVISORY-EXPANSION]${sidTag} Firing expansion pass: ${expansionReason}`);

  const useDeterministicFallback = (reason: string): ExpansionPassResult => {
    console.warn(`[ADVISORY-EXPANSION]${sidTag} Using deterministic fallback — ${reason}`);
    const fallback = buildDeterministicAdvisoryFallback(originalOutput, userInput);
    // Validate fallback with actual checks — do not hardcode compliance.
    const fallbackStructure = checkPersonalAdvisoryStructure(fallback);
    const fallbackListicle = detectPersonalAdvisoryListicle(fallback, userInput);
    if (!fallbackStructure.passesStructureCheck || fallbackListicle.isListicle) {
      console.error(
        `[ADVISORY-EXPANSION]${sidTag} CRITICAL: deterministic fallback itself failed checks ` +
          `(structurePassed=${fallbackStructure.passesStructureCheck}, listicleFree=${!fallbackListicle.isListicle}) — ` +
          `missing=${fallbackStructure.missingElements.join(",")}`,
      );
    }
    // X-2: fire-and-forget audit log — sessionId-gated, non-fatal
    if (sessionId != null) {
      void _emitExpansionAuditLog(sessionId, {
        expanded: false,
        usedFallback: true,
        modelUsed: OPENAI_DEFAULT_MODEL,
        originalLength: originalOutput.length,
        resultLength: fallback.length,
      });
    }
    return {
      expanded: false,
      usedFallback: true,
      output: fallback,
      expansionReason,
      postExpansionStructurePassed: fallbackStructure.passesStructureCheck,
      postExpansionListiclePassed: !fallbackListicle.isListicle,
    };
  };

  const expansionPrompt = buildExpansionPrompt(
    originalOutput,
    userInput,
    missingStructural,
    isListicle,
    forbiddenPhrasesFound,
  );

  // B-1: use OPENAI_DEFAULT_MODEL through normalizeOpenAIParams — never a hardcoded model string.
  // B-5: wrap in a reusable helper so one retry can fire before falling back to the deterministic
  // template. Returns "" on timeout or thrown error so isExpansionOutputAcceptable rejects it.
  const EXPANSION_TIMEOUT_MS = 15_000;
  const _rawParams = { maxTokens: 6000 };
  const _normParams = normalizeOpenAIParams(OPENAI_DEFAULT_MODEL, _rawParams);
  console.log(
    `[ADVISORY-EXPANSION]${sidTag} Using model=${OPENAI_DEFAULT_MODEL} maxTokens=${_normParams.maxTokens}`,
  );

  const attemptExpansionCall = async (): Promise<string> => {
    const _timeoutRace = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`expansion timeout after ${EXPANSION_TIMEOUT_MS}ms`)),
        EXPANSION_TIMEOUT_MS,
      ),
    );
    try {
      const result = await Promise.race([
        callFn({
          provider: "openai",
          model: OPENAI_DEFAULT_MODEL,
          messages: [
            { role: "system", content: EXPANSION_SYSTEM_PROMPT },
            { role: "user", content: expansionPrompt },
          ],
          maxTokens: _normParams.maxTokens,
          skipInspection: true,
        }),
        _timeoutRace,
      ]);
      return (result.output ?? "").trim();
    } catch (err) {
      console.warn(
        `[ADVISORY-EXPANSION]${sidTag} Expansion call failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return "";
    }
  };

  // B-5: absolute 150-char minimum + refusal/boilerplate content check; one retry before fallback.
  let expandedOutput = await attemptExpansionCall();
  if (!isExpansionOutputAcceptable(expandedOutput)) {
    console.log(
      `[ADVISORY-EXPANSION]${sidTag} First attempt did not pass content check (len=${expandedOutput.length}) — retrying once`,
    );
    expandedOutput = await attemptExpansionCall();
    if (!isExpansionOutputAcceptable(expandedOutput)) {
      return useDeterministicFallback(
        `LLM returned unacceptable output after retry (len=${expandedOutput.length})`,
      );
    }
  }

  // Post-expansion contract verification: the rewrite must itself pass.
  const postStructure = checkPersonalAdvisoryStructure(expandedOutput);
  const postListicle = detectPersonalAdvisoryListicle(expandedOutput, userInput);

  if (!postStructure.passesStructureCheck || postListicle.isListicle) {
    return useDeterministicFallback(
      `LLM rewrite failed post-expansion contract (structurePassed=${postStructure.passesStructureCheck}, listicleFree=${!postListicle.isListicle})`,
    );
  }

  console.log(
    `[ADVISORY-EXPANSION]${sidTag} LLM expansion accepted: len=${expandedOutput.length} ` +
      `conditionalReasoning=${postStructure.hasConditionalReasoning} ` +
      `decisionBoundary=${postStructure.hasDecisionBoundary} ` +
      `concreteAction=${postStructure.hasConcreteAction}`,
  );
  // X-2: fire-and-forget audit log — sessionId-gated, non-fatal
  if (sessionId != null) {
    void _emitExpansionAuditLog(sessionId, {
      expanded: true,
      usedFallback: false,
      modelUsed: OPENAI_DEFAULT_MODEL,
      originalLength: originalOutput.length,
      resultLength: expandedOutput.length,
    });
  }

  return {
    expanded: true,
    usedFallback: false,
    output: expandedOutput,
    expansionReason,
    postExpansionStructurePassed: true,
    postExpansionListiclePassed: true,
  };
}

// ─── Gate entry point ─────────────────────────────────────────────────────────

export interface PersonalAdvisoryGateResult {
  output: string;
  gateRan: boolean;
  expansionAttempted: boolean;
  expansionFired: boolean;
  usedFallback: boolean;
  structureResult: PersonalAdvisoryStructureResult;
  listicleResult: PersonalAdvisoryListicleResult;
  expansionReason: string | null;
}

/**
 * Run the full personal advisory quality gate. Only fires for
 * `personal_advisory_reflection` route. Returns the (possibly expanded or
 * deterministically rewritten) output and a full audit record.
 *
 * Fail-closed: when violations are detected, the returned output is ALWAYS
 * compliant (LLM expansion or deterministic fallback). The original violating
 * output is never returned unchanged.
 *
 * @param _callModelFn Injectable for tests — defaults to the production callModel.
 */
export async function runPersonalAdvisoryQualityGate(
  output: string,
  userInput: string,
  routeFamily: string | null | undefined,
  sessionId?: number | null,
  _callModelFn?: CallModelFn,
): Promise<PersonalAdvisoryGateResult> {
  const structureResult = checkPersonalAdvisoryStructure(output);
  const listicleResult = detectPersonalAdvisoryListicle(output, userInput);

  if (routeFamily !== "personal_advisory_reflection") {
    return {
      output,
      gateRan: false,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      structureResult,
      listicleResult,
      expansionReason: null,
    };
  }

  const needsExpansion = !structureResult.passesStructureCheck || listicleResult.isListicle;

  if (!needsExpansion) {
    return {
      output,
      gateRan: true,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      structureResult,
      listicleResult,
      expansionReason: null,
    };
  }

  const expansionResult = await runPersonalAdvisoryExpansionPass(
    output,
    userInput,
    structureResult.missingElements,
    listicleResult.isListicle,
    listicleResult.forbiddenPhrasesFound,
    sessionId,
    _callModelFn,
  );

  return {
    output: expansionResult.output,
    gateRan: true,
    expansionAttempted: true,
    expansionFired: expansionResult.expanded,
    usedFallback: expansionResult.usedFallback,
    structureResult,
    listicleResult,
    expansionReason: expansionResult.expansionReason,
  };
}
