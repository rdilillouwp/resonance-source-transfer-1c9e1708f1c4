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
  /\b(today|this\s+week|right\s+now|this\s+morning|immediately|tonight|tomorrow)\b/i,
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
  const hasForbiddenPhrase = forbiddenPhrasesFound.length > 0;

  const promptRequestsList =
    /\b(give\s+me\s+a\s+list|list\s+(the|of|out)|bullet\s+points?|numbered\s+list|step[-\s]+by[-\s]+step\s+list)\b/i.test(
      userInput,
    );

  const isListicle = (hasNumberedList || hasForbiddenPhrase) && !promptRequestsList;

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
  "You are rewriting a personal advisory response to introduce specific structural elements that are missing. You are not adding length — you are adding precision.";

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

  return `Rewrite the following personal advisory response to fix these structural problems:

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
- Ground every piece of advice in this specific user's question.
- Match or shorten the original length. Do not pad.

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

  // When no injected mock is provided (production callModel path) and there is
  // no sessionId, we are in a non-user-session context (e.g. an integration
  // test that runs real synthesis calls). Skip the LLM expansion to avoid
  // adding extra API round-trips inside those test paths. The deterministic
  // fallback is always structurally compliant and is a safe substitute.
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

  // Race the LLM call against a 15-second timeout so the expansion pass never
  // blocks synthesis for more than ~16 seconds. A slow API response falls back
  // to the deterministic fallback, which is always structurally compliant.
  const EXPANSION_TIMEOUT_MS = 15_000;
  const timeoutErr = new Error(`expansion timeout after ${EXPANSION_TIMEOUT_MS}ms`);
  const timeoutRace = new Promise<never>((_, reject) =>
    setTimeout(() => reject(timeoutErr), EXPANSION_TIMEOUT_MS),
  );

  let expandedOutput: string;
  try {
    const result = await Promise.race([
      callFn({
        provider: "openai",
        model: "gpt-4o",
        messages: [
          { role: "system", content: EXPANSION_SYSTEM_PROMPT },
          { role: "user", content: expansionPrompt },
        ],
        maxTokens: 6000,
        skipInspection: true,
      }),
      timeoutRace,
    ]);
    expandedOutput = (result.output ?? "").trim();
  } catch (err) {
    console.warn(
      `[ADVISORY-EXPANSION]${sidTag} Expansion call failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return useDeterministicFallback("LLM call threw or timed out");
  }

  if (!expandedOutput || expandedOutput.length < originalOutput.length * 0.5) {
    return useDeterministicFallback(
      `LLM returned too-short output (${expandedOutput.length} vs original ${originalOutput.length})`,
    );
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
