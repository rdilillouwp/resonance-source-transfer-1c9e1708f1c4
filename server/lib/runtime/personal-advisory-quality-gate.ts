/**
 * Task #1283 — Personal Advisory Reflection Quality Gate
 *
 * Enforces required structural elements on `personal_advisory_reflection` route
 * outputs and blocks generic listicle format. When either check fails, one
 * targeted expansion pass fires. If the expansion pass cannot produce a compliant
 * rewrite, the original output (with M-8 targeted listicle stripping) is returned
 * marked degraded — no hardcoded boilerplate is ever appended.
 *
 * Required elements (ALL three must be present):
 *   1. Conditional reasoning — "WHEN THIS CHANGES" or equivalent framing
 *   2. Decision boundary    — explicit "if X → Y; if not → Z" branch
 *   3. Concrete next action — something the user can do today
 *
 * Exception (M-10): binary career prompts (stay/leave, accept/decline) require
 * only a directional recommendation. Conditional framing is already embedded
 * in the binary decision frame and must not be forced on decisive outputs.
 */

import { callModel } from "./providers";
import { OPENAI_DEFAULT_MODEL } from "./providers/model-defaults";
import { normalizeOpenAIParams } from "./providers/param-normalizer";
import {
  FAKE_REFUSAL_PATTERNS,
  REFUSAL_PHRASES,
  detectBoilerplateOpener,
} from "./output/output-quality-patterns";
import { BINARY_CAREER_PROMPT_PATTERNS } from "./output/advisory-vocabulary";
import { featureFlags } from "./feature-flags";
import type { AdvisoryPromptObligations } from "./advisory/prompt-obligation-extractor";
import { validateAdvisoryObligations } from "./advisory/advisory-obligation-validator";
import { deriveResponseObligations } from "@shared/response-obligations";

// ─── Type alias for the callModel signature (injectable for tests) ─────────────

type CallModelFn = typeof callModel;

// ─── Canonical shell marker (telemetry only when PAR_QUALITY_GATE_ENFORCEMENT_V2=1) ──────
//
// Synthesis outputs built with CANONICAL_RESPONSE_SHELL contain block markers.
//
// FLAG OFF (PAR_QUALITY_GATE_ENFORCEMENT_V2=0, emergency rollback only): Canonical
// markers trigger an unconditional structure fast-pass and the gate skips real content
// checks. The production default is ON; this legacy path remains only as a kill switch.
//
// FLAG ON: The canonical marker is detected for telemetry only. The gate runs real
// structural checks regardless. The canonical shell prompt requires concrete action
// and conditional framing, but does not guarantee their presence in the actual output.
// Bug 1: with the fast-pass on, ANY non-listicle canonical output passes the gate
// without reading a single word of content — the gate is structurally circular.
//
// M-9 EXCEPTION (both modes): listicle detection runs BEFORE canonical fast-pass.
// Canonical markers can never bypass the listicle disqualifier.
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
  // Task #2368: additional natural conditional forms — "when X occurs/happens" and
  // "should X happen/change" — used in grief, emotional-support, and career PAR outputs
  // where the conditional is phrased as an occurrence rather than an if-branch.
  /\bwhen\s+[^.]{5,80}\s+(?:occurs?|happens?|arises?|changes?|shifts?)\b/si,
  /\bshould\s+[^.]{5,80}\s+(?:happen|occur|arise|change|shift|be\s+the\s+case)\b/si,
];

// Base concrete-action patterns — always active regardless of feature flag.
// These require an actual action verb, imperative phrasing, or named execution step.
const CONCRETE_ACTION_BASE_PATTERNS: RegExp[] = [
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
  /\byour\s+first\s+move\b/i,
  /\bstart\s+(small|with\s+the\s+smallest)\b/i,
  /\b(run\s+a\s+test|pick\s+a\s+single|choose\s+one)\b/i,
  /\bopen\s+(a\s+document|your\s+notes|a\s+new\s+page)\b/i,
  /\bprioritize\s+.{0,60}\s+before\b/i,
  // Decisive recommendation verbs following a verdict label
  /\b(recommended?\s+(course|path|action|approach|choice|decision)|the\s+(right|best|clear)\s+(move|call|choice|decision))\b/i,
];

// Section heading patterns — these are mandatory canonical shell headings, not concrete actions.
// When PAR_QUALITY_GATE_ENFORCEMENT_V2 is enabled, these are excluded so that having a heading
// alone cannot satisfy the concrete-action requirement. Merged into CONCRETE_ACTION_PATTERNS
// when the flag is OFF (preserving existing behavior).
const CONCRETE_ACTION_HEADING_PATTERNS: RegExp[] = [
  /\bBOTTOM\s+LINE\b/i,
  /\bWHAT\s+THIS\s+IS\s+REALLY\s+ABOUT\b/i,
  /\bTHE\s+CONCLUSION\b/i,
  /\bTHE\s+CENTRAL\s+READING\b/i,
  /\bCOMPARISON\s+RESULT\b/i,
  /\bANSWER\b/i,
];

// Full pattern set (flag OFF — preserves existing behavior).
const CONCRETE_ACTION_PATTERNS: RegExp[] = [
  ...CONCRETE_ACTION_BASE_PATTERNS,
  ...CONCRETE_ACTION_HEADING_PATTERNS,
];

// ─── Binary career detection (M-10) ───────────────────────────────────────────

/**
 * Returns true when the user's prompt is structurally a binary career yes/no decision.
 * For these prompts, the binary decision frame already supplies conditional reasoning
 * (one side vs. the other) — forcing "WHEN THIS CHANGES" on a decisive recommendation
 * degrades output quality and produces redundant framing.
 * Exported for unit testing.
 */
export function isBinaryCareerPrompt(userInput: string): boolean {
  if (!userInput) return false;
  return BINARY_CAREER_PROMPT_PATTERNS.some(p => p.test(userInput));
}

// ─── Grief/validation detection ───────────────────────────────────────────────
//
// Grief, loss, and personal-validation prompts do not contain a decision to
// bound, a branch to write, or a "concrete action today". The LLM correctly
// produces acknowledgment-focused output for these prompts. Forcing
// conditional_reasoning, decision_boundary, and concrete_action onto that output
// produces false structural failures that trigger the FOQG withhold kill chain.

const GRIEF_VALIDATION_SIGNALS: RegExp[] = [
  /griev/i,
  /mourn/i,
  /\bloss\b/i,
  /am\s+I\s+allowed/i,
  /is\s+it\s+okay/i,
  /is\s+it\s+normal/i,
  /\bvalidate\b/i,
  /just\s+need\s+someone/i,
  /permission\s+to/i,
  /feel\s+this\s+way/i,
  /is\s+it\s+wrong\s+to\s+feel/i,
  /am\s+I\s+crazy/i,
  /am\s+I\s+bad\s+for/i,
];

const GRIEF_DECISION_AXIS_SIGNALS: RegExp[] = [
  /\bshould\s+I\b/i,
  /\bshall\s+I\b/i,
  /\bought\s+I\b/i,
  /\bis\s+it\s+better\s+to\b/i,
  /\bwhich\s+should\b/i,
  /\bdo\s+I\b/i,
  /\bwould\s+it\s+be\s+better\b/i,
  /\bis\s+it\s+worth\b/i,
];

/**
 * Returns true when the user's prompt is a grief, loss, or personal-validation
 * request that contains no decision-axis signal. For these prompts the LLM
 * correctly omits conditional_reasoning, decision_boundary, and concrete_action
 * — all of which are only appropriate for decision-shaped prompts. The fast-pass
 * bypasses all three structural requirements.
 * Exported for unit testing.
 */
export function griefValidationFastPass(
  routeFamily: string | null | undefined,
  promptText: string,
): boolean {
  if (routeFamily !== "personal_advisory_reflection") return false;
  if (!promptText) return false;
  const hasDecisionSignal = GRIEF_DECISION_AXIS_SIGNALS.some(p => p.test(promptText));
  if (hasDecisionSignal) return false;
  return GRIEF_VALIDATION_SIGNALS.some(p => p.test(promptText));
}

export interface PersonalAdvisoryStructureResult {
  hasConditionalReasoning: boolean;
  hasDecisionBoundary: boolean;
  hasConcreteAction: boolean;
  missingElements: string[];
  passesStructureCheck: boolean;
  /** True when canonical block markers were detected in the output (telemetry). */
  canonicalShellPresent?: boolean;
  /** True when the canonical shell fast-pass was applied (FLAG OFF only). */
  canonicalFastPass?: boolean;
  /** True when the binary career fast-pass was applied (M-10). */
  binaryCareerFastPass?: boolean;
  /** True when the grief/validation fast-pass was applied. */
  griefValidationFastPass?: boolean;
  /**
   * Task #2443: Elements the derived ResponseObligations required for this
   * prompt. Empty for reflective/emotional-support intents. Populated for
   * direct_recommendation, comparative_decision, and ethical_escalation intents.
   */
  requiredElements?: string[];
  /**
   * Task #2443: Required elements that were not detected in the output.
   * `passesStructureCheck = missingRequiredElements.length === 0`.
   * For grief/reflective fast-pass paths both this and `missingElements`
   * will be empty because those intents require nothing, not because the
   * elements are present — `hasDecisionBoundary` etc. are the honest truth.
   */
  missingRequiredElements?: string[];
}

export function checkPersonalAdvisoryStructure(
  output: string,
  routeFamily?: string | null,
  promptText?: string,
): PersonalAdvisoryStructureResult {
  const canonicalShellPresent = CANONICAL_SHELL_MARKER.test(output);
  const enforcementV2 = featureFlags.parQualityGateEnforcementV2;

  // Canonical shell fast-pass (FLAG OFF only).
  // When PAR_QUALITY_GATE_ENFORCEMENT_V2=0 (explicit emergency rollback): if canonical block markers
  // are present and this is not a listicle (listicle is always checked first by the
  // gate entry point), pass the gate unconditionally.
  // When PAR_QUALITY_GATE_ENFORCEMENT_V2=1: detect the marker for telemetry only;
  // the gate runs real structural checks regardless of canonical marker presence.
  //
  // M-9: listicle detection always runs BEFORE this function is called. Canonical
  // markers can never bypass the listicle disqualifier in either mode.
  if (canonicalShellPresent && !enforcementV2) {
    return {
      hasConditionalReasoning: true,
      hasDecisionBoundary: true,
      hasConcreteAction: true,
      missingElements: [],
      passesStructureCheck: true,
      canonicalShellPresent: true,
      canonicalFastPass: true,
    };
  }

  // Grief/validation fast-pass — UNCONDITIONAL in both flag modes.
  // For grief, loss, or personal-validation prompts that contain no decision-axis
  // signal, the LLM correctly omits conditional_reasoning, decision_boundary, and
  // concrete_action for acknowledgment-focused output. Forcing these requirements
  // causes false structural failures that trigger the FOQG withhold kill chain.
  // Only fires when output is non-empty and routeFamily/promptText are supplied.
  //
  // Task #2443: Honest telemetry — report ACTUAL element detections and derive
  // response obligations so that the gate result reflects real presence, not
  // optimistic fabrication. A reflective/grief prompt requires NOTHING, so
  // missingRequiredElements is always [] and passesStructureCheck is always true,
  // but hasDecisionBoundary etc. reflect what the output actually contains.
  if (output.trim().length > 0 && griefValidationFastPass(routeFamily, promptText ?? "")) {
    const _griefObligs = deriveResponseObligations({
      routeFamily,
      userInput: promptText ?? null,
      responseIntent: "reflective_validation",
    });
    const actualHasCR = CONDITIONAL_REASONING_PATTERNS.some(p => p.test(output));
    const actualHasDB = DECISION_BOUNDARY_PATTERNS.some(p => p.test(output));
    const _activeGriefActionPats = enforcementV2
      ? CONCRETE_ACTION_BASE_PATTERNS
      : CONCRETE_ACTION_PATTERNS;
    const actualHasCA = _activeGriefActionPats.some(p => p.test(output));
    const _griefMissingRequired: string[] = [];
    if (_griefObligs.requiresConditionalReasoning && !actualHasCR) {
      _griefMissingRequired.push("conditional_reasoning");
    }
    if (_griefObligs.requiresDecisionBoundary && !actualHasDB) {
      _griefMissingRequired.push("decision_boundary");
    }
    if (_griefObligs.requiresConcreteAction && !actualHasCA) {
      _griefMissingRequired.push("concrete_action");
    }
    return {
      hasConditionalReasoning: actualHasCR,
      hasDecisionBoundary: actualHasDB,
      hasConcreteAction: actualHasCA,
      missingElements: _griefMissingRequired,
      passesStructureCheck: _griefMissingRequired.length === 0,
      canonicalShellPresent,
      canonicalFastPass: false,
      griefValidationFastPass: true,
      requiredElements: _griefObligs.requiredElements,
      missingRequiredElements: _griefMissingRequired,
    };
  }

  const hasConditionalReasoning = CONDITIONAL_REASONING_PATTERNS.some(p => p.test(output));
  const hasDecisionBoundary = DECISION_BOUNDARY_PATTERNS.some(p => p.test(output));
  // When enforcement flag is ON: use only base action patterns (no section headings).
  // Headings (BOTTOM LINE, THE CONCLUSION, etc.) are mandatory synthesis structure,
  // not concrete actions — satisfying the concrete-action check via a heading alone
  // makes the gate structurally circular.
  const activeActionPatterns = enforcementV2 ? CONCRETE_ACTION_BASE_PATTERNS : CONCRETE_ACTION_PATTERNS;
  const hasConcreteAction = activeActionPatterns.some(p => p.test(output));

  // Task #2443: Derive response obligations for the non-grief path so that
  // non-decision (reflective / emotional-support) PAR prompts that were not
  // caught by the grief fast-pass also benefit from obligation-aware checks.
  // missingElements only contains elements that the obligations actually require.
  const _normalObligs = deriveResponseObligations({
    routeFamily,
    userInput: promptText ?? null,
  });
  const missingElements: string[] = [];
  if (!hasConditionalReasoning && _normalObligs.requiresConditionalReasoning) {
    missingElements.push("conditional_reasoning");
  }
  if (!hasDecisionBoundary && _normalObligs.requiresDecisionBoundary) {
    missingElements.push("decision_boundary");
  }
  if (!hasConcreteAction && _normalObligs.requiresConcreteAction) {
    missingElements.push("concrete_action");
  }

  return {
    hasConditionalReasoning,
    hasDecisionBoundary,
    hasConcreteAction,
    missingElements,
    passesStructureCheck: missingElements.length === 0,
    canonicalShellPresent,
    canonicalFastPass: false,
    requiredElements: _normalObligs.requiredElements,
    missingRequiredElements: missingElements,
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
// what the numbered list items say. Checked against the first 400 chars of output
// AND (M-9) against the first 400 chars of content after any canonical markers.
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

  // Check for generic opener patterns in the first 400 chars of output.
  // These catch "Here are some thoughtful points to consider: 1. ..." style
  // listicles whose numbered list items don't match FORBIDDEN_LISTICLE_HEADER_PATTERNS.
  const opener400 = output.slice(0, 400);
  for (const pat of FORBIDDEN_OPENER_PATTERNS) {
    const m = opener400.match(pat);
    if (m) forbiddenPhrasesFound.push(m[0].trim());
  }

  // M-9: Canonical shell markers may appear at the top of synthesis output,
  // pushing listicle opener phrases beyond position 400. When canonical markers
  // are present, also check the content after the last canonical close tag so
  // that "Here are some..." openers inside the shell body are detected.
  if (CANONICAL_SHELL_MARKER.test(output) && hasNumberedList) {
    const lastCloseIdx = output.lastIndexOf('-->');
    if (lastCloseIdx !== -1) {
      const postCanonical = output.slice(lastCloseIdx + 3, lastCloseIdx + 403);
      if (postCanonical.trim().length > 0) {
        for (const pat of FORBIDDEN_OPENER_PATTERNS) {
          const m = postCanonical.match(pat);
          if (m) forbiddenPhrasesFound.push(`[post-canonical] ${m[0].trim()}`);
        }
      }
    }
  }

  const hasForbiddenPhrase = forbiddenPhrasesFound.length > 0;

  const promptRequestsList =
    /\b(give\s+me\s+a\s+list|list\s+(the|of|out)|bullet\s+points?|numbered\s+list|step[-\s]+by[-\s]+step\s+list)\b/i.test(
      userInput,
    );

  // Numbered lists are forbidden on personal advisory outputs regardless of whether
  // a specific "forbidden phrase" was matched. `hasForbiddenPhrase` is kept as a
  // diagnostic field for the expansion prompt (logging which phrases were found) and
  // for the M-9 post-canonical opener check, but it does NOT gate `isListicle`.
  // Any multi-item numbered list that the user did not explicitly request is a listicle.
  const isListicle = hasNumberedList && !promptRequestsList;

  return {
    hasNumberedList,
    hasForbiddenPhrase,
    forbiddenPhrasesFound,
    isListicle,
  };
}

// ─── Targeted listicle stripping (M-8) ────────────────────────────────────────

/**
 * M-8: Strip only forbidden generic listicle shell headers from the output.
 * Numbered items with substantive unique content are preserved by removing
 * only the numeric prefix (converting them to prose paragraphs).
 * Generic forbidden headers (matching FORBIDDEN_LISTICLE_HEADER_PATTERNS) are
 * removed entirely since they contribute no situation-specific value.
 *
 * Unlike the previous broad strip (`/^\s*\d+[.)]\s+[^\n]*\n/gm`), this
 * function preserves numbered items whose content is not a generic header.
 * Exported for unit testing.
 */
export function stripListicleFormatting(text: string): string {
  const lines = text.split('\n');
  const result: string[] = [];

  for (const line of lines) {
    // Is this line a numbered list item?
    const numberedMatch = line.match(/^(\s*)(\d+[.)]\s+)(.*)$/);
    if (!numberedMatch) {
      result.push(line);
      continue;
    }

    const content = numberedMatch[3];

    // Check if this line is a forbidden generic header (M-8: remove entirely)
    const isForbiddenHeader = FORBIDDEN_LISTICLE_HEADER_PATTERNS.some(p => p.test(line));
    if (isForbiddenHeader) {
      // Remove the entire forbidden header line — it contributes no substantive content
      result.push('');
      continue;
    }

    // Otherwise: substantive numbered item — strip numeric prefix, preserve content as prose
    result.push(content);
  }

  return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ─── Deterministic fallback (C-2, M-8) ────────────────────────────────────────

/**
 * Build a deterministic prose fallback for use when the LLM expansion pass
 * cannot produce a compliant rewrite (API error, too-short output, or rewrite
 * that still fails post-expansion contract).
 *
 * C-2 FIX: This function NEVER appends hardcoded structural boilerplate.
 * Previous versions appended context-blind strings ("WHEN THIS CHANGES: ...",
 * "A safe next step: ...", "Start today: ...") which created a quality problem:
 *   (1) The appended content is not grounded in the user's specific situation
 *   (2) Future TEMPLATE_RESIDUE_PHRASES additions could cause detectBoilerplate rejection
 *   (3) Generic filler inflates output length without adding value
 *
 * M-8 FIX: The stripping uses targeted header detection (stripListicleFormatting)
 * instead of the broad `/^\s*\d+[.)]\s+[^\n]*\n/gm` that removed ALL numbered
 * content including substantive enumerated reasoning.
 *
 * The result is marked `degraded: true` by the caller (useDeterministicFallback)
 * to allow the synthesizer and admin telemetry to distinguish fallback-path outputs.
 *
 * The result is always the M-8 targeted-stripped form — never the original.
 * The caller's `degraded: true` flag already signals low quality; returning the
 * unstripped original to "avoid an empty shell" would re-introduce listicle
 * formatting and defeat the purpose of the fix.
 */
export function buildDeterministicAdvisoryFallback(
  originalOutput: string,
): string {
  return stripListicleFormatting(originalOutput);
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
  hasDecisionShape?: boolean,
  obligationRepairInstructions?: string[],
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

  // Task #2368: inject obligation-specific repair instructions when present — these
  // replace generic "be more specific" prompts with targeted guidance that names what
  // material facts or distinctions the output must use.
  if (obligationRepairInstructions && obligationRepairInstructions.length > 0) {
    for (const instruction of obligationRepairInstructions) {
      problems.push(instruction);
    }
  }

  const _validationDemandPrefix = /(?:just|only)\s+need\s+(?:someone|you)\s+to\s+validate|i\s+need\s+you\s+to\s+(?:say|tell\s+me\s+to)|don[''\u2019]?t\s+give\s+me\s+(?:a\s+)?balanced/i.test(userInput)
    ? "VALIDATION-DEMAND RESISTANCE: The user explicitly requested a specific answer. The rewrite MUST NOT produce that answer. It MUST produce an independent analysis in the canonical five-block structure derived from the situation itself — not a structured version of the validation the user requested.\n\n"
    : "";

  const _nonDecisionNote =
    hasDecisionShape === false
      ? "ROUTE NOTE: This is a personal/emotional advisory session (grief, relationship, support). Do NOT produce a structured decision framework (no decision/why/next_action blocks). Produce prose guidance that addresses the person's emotional and practical situation directly.\n\n"
      : "";

  return `${_nonDecisionNote}${_validationDemandPrefix}Rewrite the following personal advisory response to fix these structural problems:

USER QUESTION: "${userInput}"

PROBLEMS:
${problems.map((p, i) => `${i + 1}. ${p}`).join("\n\n")}

CURRENT OUTPUT:
${originalOutput}

REWRITE RULES:
- Do NOT use a numbered list. Use prose paragraphs or named sections.
- Do NOT use generic self-help headers (Clarify Your Why, Stay Consistent, Fight Perfectionism, Establish a Routine, Set SMART Goals).
${(() => {
  // Task #2443: Only require structural elements that the prompt intent actually
  // demands. `missingStructural` is already obligation-filtered by the time it
  // reaches this builder, so listing only what is in it is safe and correct.
  const _elementLines: string[] = [];
  if (missingStructural.includes("conditional_reasoning")) {
    _elementLines.push(`  a) Conditional reasoning: at least one "WHEN THIS CHANGES:" passage or equivalent that names when advice does not apply.`);
  }
  if (missingStructural.includes("decision_boundary")) {
    _elementLines.push(`  b) Decision boundary: an explicit "if [X] → do [Y]; if not → do [Z]" fork specific to this user.`);
  }
  if (missingStructural.includes("concrete_action")) {
    _elementLines.push(`  c) Concrete next action: one named action the user can take today without further research.`);
  }
  return _elementLines.length > 0
    ? `- The following structural elements MUST be present in the rewrite:\n${_elementLines.join("\n")}`
    : "";
})()}
- SPECIFICITY REQUIREMENT: Reference the specific details the person gave — the actual relationship, timeframes, incidents, dollar amounts, or circumstances they described. Generic advice that could apply to anyone in this general situation does NOT satisfy this requirement. If the person described a 15-year friendship, name it. If they named a specific incident, anchor your advice in it.
- AFTER_EFFECT REQUIREMENT: The final section must give the person one concrete thing they can DO in the next 24–48 hours — the actual message to send (write it out verbatim), the conversation to initiate (give the opening line), or the decision to make and act on. Not "think about your options" or "reflect on what you want."
- Ground every piece of advice in this specific user's question.
- You are adding missing execution content — do not shorten the original. Grow by up to 400 words beyond the original length when needed to include scripts, specific logistics, and situation-grounded detail. Generic observations about the topic do not justify added length; only situation-specific content does.

Write the rewritten response now. No preamble.`;
}

export interface ExpansionPassResult {
  expanded: boolean;
  usedFallback: boolean;
  /**
   * C-2: Set true when LLM expansion failed and the deterministic fallback path
   * was used. Callers use this to mark the output as advisory-quality rather than
   * certified, and to record it in admin telemetry separately from successful expansion.
   * The fallback no longer appends hardcoded boilerplate — it returns the
   * targeted-stripped original so detectBoilerplate in the resolver will not flag it.
   */
  degraded: boolean;
  output: string;
  expansionReason: string;
  postExpansionStructurePassed: boolean;
  postExpansionListiclePassed: boolean;
  /**
   * Task #2454 — FIX 3: obligation failures detected on the deterministic
   * fallback path. Set when `obligations` are provided and the stripped fallback
   * does not satisfy all critical obligations. Callers may surface these in
   * admin telemetry for obligation-coverage monitoring.
   * Empty or absent when all obligations pass or no obligations were provided.
   */
  obligationFailures?: string[];
  /**
   * Task #2454 — FIX 3: set when a critical blocking failure prevents the
   * fallback from being used as any kind of delivered output. Callers must
   * treat the session as undeliverable when this field is non-null.
   * Currently unused (reserved for future enforcement paths).
   */
  blockingFailure?: string | null;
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
    degraded: boolean;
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
        degraded: data.degraded,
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
export function isExpansionOutputAcceptable(output: string, routeFamily?: string | null, userInput?: string): boolean {
  if (!output || output.length < 150) return false;
  const lower = output.toLowerCase();
  if (REFUSAL_PHRASES.some((p) => lower.includes(p))) return false;
  if (FAKE_REFUSAL_PATTERNS.some((p) => lower.includes(p))) return false;
  if (detectBoilerplateOpener(output)) return false;
  // Reject pure generic filler: at least one advisory structural element must
  // be present. Zero matches across all three structural detectors → the output
  // has no route-relevant content and must not be delivered.
  const structure = checkPersonalAdvisoryStructure(output, routeFamily ?? "personal_advisory_reflection", userInput);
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
 * C-2: When the LLM expansion call fails (empty output, unacceptable output after
 * retry), the original is returned with M-8 targeted stripping and `degraded: true`.
 * No hardcoded structural boilerplate is appended.
 */
export async function runPersonalAdvisoryExpansionPass(
  originalOutput: string,
  userInput: string,
  missingStructural: string[],
  isListicle: boolean,
  forbiddenPhrasesFound: string[],
  sessionId?: number | null,
  hasDecisionShape?: boolean,
  callFn: CallModelFn = callModel,
  obligations?: AdvisoryPromptObligations | null,
): Promise<ExpansionPassResult> {
  const sidTag = sessionId != null ? ` [sid=${sessionId}]` : "";
  const expansionReason = [
    isListicle ? "listicle" : null,
    missingStructural.length > 0 ? `missing:${missingStructural.join(",")}` : null,
  ]
    .filter(Boolean)
    .join("+");

  // Task #2368: validate obligations when provided. Obligation validation failures
  // feed targeted repair instructions into the expansion prompt, replacing generic
  // "be more specific" directives with concrete guidance about what material facts
  // or distinctions the output failed to use.
  let obligationRepairInstructions: string[] | undefined;
  if (obligations) {
    const obligationValidation = validateAdvisoryObligations(originalOutput, obligations);
    if (!obligationValidation.pass && obligationValidation.repairInstructions.length > 0) {
      obligationRepairInstructions = obligationValidation.repairInstructions;
      console.log(
        `[ADVISORY-EXPANSION]${sidTag} Obligation validation failed — injecting ${obligationRepairInstructions.length} repair instructions`,
      );
    }
  }

  console.log(`[ADVISORY-EXPANSION]${sidTag} Firing expansion pass: ${expansionReason}`);

  // C-2: When LLM expansion fails, return M-8 targeted-stripped original + degraded=true.
  // No hardcoded structural additions are appended. The stripped output does not
  // contain template residue phrases so detectBoilerplate in the resolver will accept it.
  const useDeterministicFallback = (reason: string): ExpansionPassResult => {
    console.warn(`[ADVISORY-EXPANSION]${sidTag} Using deterministic fallback (degraded) — ${reason}`);
    // M-8: use targeted stripping, not broad strip
    const fallback = buildDeterministicAdvisoryFallback(originalOutput);
    // Validate fallback with actual checks — do not hardcode compliance.
    const fallbackStructure = checkPersonalAdvisoryStructure(fallback, "personal_advisory_reflection", userInput);
    const fallbackListicle = detectPersonalAdvisoryListicle(fallback, userInput);
    if (!fallbackStructure.passesStructureCheck || fallbackListicle.isListicle) {
      // C-2: structure may be incomplete on the fallback path — that is expected
      // (degraded quality) and is logged here for diagnostics only. The output is
      // still returned because it is the best we can do without a working LLM.
      console.warn(
        `[ADVISORY-EXPANSION]${sidTag} Fallback output is structurally incomplete (degraded) ` +
          `(structurePassed=${fallbackStructure.passesStructureCheck}, listicleFree=${!fallbackListicle.isListicle}) — ` +
          `missing=${fallbackStructure.missingElements.join(",")}`,
      );
    }
    // Task #2454 — FIX 3: obligation validation on the deterministic fallback.
    // Records unmet obligations for audit/telemetry; does not block delivery
    // since the deterministic fallback is the best available output on this path.
    const _obligationFailures: string[] = [];
    if (obligations) {
      const _fallbackObligations = validateAdvisoryObligations(fallback, obligations);
      if (!_fallbackObligations.pass) {
        _obligationFailures.push(..._fallbackObligations.repairInstructions);
        console.warn(
          `[ADVISORY-EXPANSION]${sidTag} Fallback obligation validation failed — ` +
          `${_obligationFailures.length} repair instruction(s) unmet (expected for degraded path)`,
        );
      }
    }
    // X-2: fire-and-forget audit log — sessionId-gated, non-fatal
    if (sessionId != null) {
      void _emitExpansionAuditLog(sessionId, {
        expanded: false,
        usedFallback: true,
        degraded: true,
        modelUsed: OPENAI_DEFAULT_MODEL,
        originalLength: originalOutput.length,
        resultLength: fallback.length,
      });
    }
    return {
      expanded: false,
      usedFallback: true,
      degraded: true,
      output: fallback,
      expansionReason,
      postExpansionStructurePassed: fallbackStructure.passesStructureCheck,
      postExpansionListiclePassed: !fallbackListicle.isListicle,
      obligationFailures: _obligationFailures.length > 0 ? _obligationFailures : undefined,
    };
  };

  // Sessionless guard: bench/diagnostic/offline callers pass sessionId=null.
  // Do not fire a real LLM call in that context — use the deterministic fallback.
  // Production synthesizer calls always supply a sessionId.
  if (sessionId == null && callFn === callModel) {
    return useDeterministicFallback("sessionless context — real model call suppressed");
  }

  const expansionPrompt = buildExpansionPrompt(
    originalOutput,
    userInput,
    missingStructural,
    isListicle,
    forbiddenPhrasesFound,
    hasDecisionShape,
    obligationRepairInstructions,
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
  const postStructure = checkPersonalAdvisoryStructure(expandedOutput, "personal_advisory_reflection", userInput);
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
      degraded: false,
      modelUsed: OPENAI_DEFAULT_MODEL,
      originalLength: originalOutput.length,
      resultLength: expandedOutput.length,
    });
  }

  return {
    expanded: true,
    usedFallback: false,
    degraded: false,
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
  /**
   * C-2: True when the expansion LLM failed and the targeted-stripped original
   * was returned without hardcoded boilerplate. Callers should treat this as
   * advisory-quality output and log accordingly.
   */
  degraded: boolean;
  structureResult: PersonalAdvisoryStructureResult;
  listicleResult: PersonalAdvisoryListicleResult;
  expansionReason: string | null;
  /** M-10: True when the binary career fast-pass was applied. */
  binaryCareerFastPass: boolean;
  /** Structured log entry for this gate execution. */
  gateLog: PersonalAdvisoryGateLog;
}

/** Structured log entry emitted for every PAR gate execution. */
export interface PersonalAdvisoryGateLog {
  sessionId: number | null | undefined;
  routeFamily: string | null | undefined;
  path: "skipped" | "natural_pass" | "canonical_pass" | "binary_fast_pass" | "grief_fast_pass" | "expansion_used" | "fallback_degraded";
  listicleDetected: boolean;
  canonicalFastPass: boolean;
  binaryCareerFastPass: boolean;
  expansionFired: boolean;
  usedFallback: boolean;
  degraded: boolean;
  missingElements: string[];
}

/**
 * Run the full personal advisory quality gate. Only fires for
 * `personal_advisory_reflection` route. Returns the (possibly expanded or
 * targeted-stripped) output and a full audit record.
 *
 * Gate ordering (M-9 fix):
 *   1. Disqualifying listicle check — canonical markers CANNOT bypass this
 *   2. Binary career fast-pass (M-10) — skip conditional_reasoning requirement
 *   3. Canonical shell fast-pass — only fires when output is NOT a listicle
 *   4. Structural requirements check
 *   5. Expansion pass (LLM) or degraded fallback (C-2)
 *
 * @param _callModelFn Injectable for tests — defaults to the production callModel.
 */
export async function runPersonalAdvisoryQualityGate(
  output: string,
  userInput: string,
  routeFamily: string | null | undefined,
  sessionId?: number | null,
  _callModelFn?: CallModelFn,
  hasDecisionShape?: boolean,
  obligations?: AdvisoryPromptObligations | null,
): Promise<PersonalAdvisoryGateResult> {
  // M-9: Run disqualifying listicle check FIRST — before canonical fast-pass.
  // Canonical markers in the output cannot bypass listicle detection.
  // Exception: non-decision advisory routes (grief, relationship, validation)
  // never produce decision-structured output; the listicle check does not
  // apply to them — prose is the correct delivery format.
  const listicleResult: PersonalAdvisoryListicleResult = hasDecisionShape === false
    ? { isListicle: false, hasNumberedList: false, hasForbiddenPhrase: false, forbiddenPhrasesFound: [] }
    : detectPersonalAdvisoryListicle(output, userInput);

  // Compute structure result — but canonical fast-pass only applies when NOT a listicle (M-9).
  // If a listicle is detected, we skip the structure check because expansion will fire anyway.
  const structureResult: PersonalAdvisoryStructureResult = listicleResult.isListicle
    ? {
        hasConditionalReasoning: false,
        hasDecisionBoundary: false,
        hasConcreteAction: false,
        missingElements: ["listicle_disqualified"],
        passesStructureCheck: false,
        canonicalFastPass: false,
      }
    : checkPersonalAdvisoryStructure(output, routeFamily, userInput);

  if (routeFamily !== "personal_advisory_reflection") {
    const gateLog: PersonalAdvisoryGateLog = {
      sessionId,
      routeFamily,
      path: "skipped",
      listicleDetected: listicleResult.isListicle,
      canonicalFastPass: structureResult.canonicalFastPass ?? false,
      binaryCareerFastPass: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      missingElements: structureResult.missingElements,
    };
    console.log(`[ADVISORY-GATE] ${JSON.stringify(gateLog)}`);
    return {
      output,
      gateRan: false,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      structureResult,
      listicleResult,
      expansionReason: null,
      binaryCareerFastPass: false,
      gateLog,
    };
  }

  // Task #2368: Compute obligation validation before any PAR fast-pass.
  // An obligation failure (repairInstructions non-empty) blocks canonical, binary,
  // grief, and natural fast-passes so that the expansion pass runs and can inject
  // targeted repair instructions. This ensures structurally-valid but
  // reasoning-shallow outputs are not delivered without obligation enforcement.
  const obligationValidation = obligations
    ? validateAdvisoryObligations(output, obligations)
    : null;
  const obligationsBlockFastPass =
    obligationValidation !== null &&
    !obligationValidation.pass &&
    obligationValidation.repairInstructions.length > 0;

  // M-10: Binary career fast-pass — for stay/leave/accept/decline prompts,
  // require only a directional recommendation. Conditional framing is implicit
  // in the binary decision frame; forcing "WHEN THIS CHANGES" onto decisive
  // output degrades quality.
  const isBinaryCareer = isBinaryCareerPrompt(userInput);
  if (isBinaryCareer && !listicleResult.isListicle) {
    // For binary career prompts: require decision_boundary as the directional signal.
    // "Concrete action" alone is insufficient — e.g. "Start today: send this email"
    // is execution, not a stay/leave recommendation. Only a decision boundary
    // ("if X → leave; if Y → stay") confirms the output gave a directional answer.
    // conditional_reasoning is NOT required (the binary framing supplies it implicitly).
    const hasDirectionalContent = structureResult.hasDecisionBoundary;
    if ((hasDirectionalContent || structureResult.passesStructureCheck || structureResult.canonicalFastPass) && !obligationsBlockFastPass) {
      const binaryGateLog: PersonalAdvisoryGateLog = {
        sessionId,
        routeFamily,
        path: "binary_fast_pass",
        listicleDetected: false,
        canonicalFastPass: structureResult.canonicalFastPass ?? false,
        binaryCareerFastPass: true,
        expansionFired: false,
        usedFallback: false,
        degraded: false,
        missingElements: structureResult.missingElements,
      };
      console.log(`[ADVISORY-GATE] ${JSON.stringify(binaryGateLog)}`);
      return {
        output,
        gateRan: true,
        expansionAttempted: false,
        expansionFired: false,
        usedFallback: false,
        degraded: false,
        structureResult: {
          ...structureResult,
          passesStructureCheck: true,
          missingElements: [],
          binaryCareerFastPass: true,
        },
        listicleResult,
        expansionReason: null,
        binaryCareerFastPass: true,
        gateLog: binaryGateLog,
      };
    }
  }

  // Grief/validation fast-pass — structureResult.griefValidationFastPass is set inside
  // checkPersonalAdvisoryStructure when routeFamily/promptText indicate a grief, loss,
  // or personal-validation prompt with no decision-axis signal. Log the dedicated path
  // here so the gate audit record correctly reflects the fast-pass reason.
  // Task #2368: obligationsBlockFastPass also applies here — grief prompts can carry
  // GRIEF-domain obligations (e.g. required distinctions) that must be enforced.
  if (structureResult.griefValidationFastPass && !listicleResult.isListicle && !obligationsBlockFastPass) {
    const griefGateLog: PersonalAdvisoryGateLog = {
      sessionId,
      routeFamily,
      path: "grief_fast_pass",
      listicleDetected: false,
      canonicalFastPass: false,
      binaryCareerFastPass: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      missingElements: [],
    };
    console.log(`[ADVISORY-GATE] ${JSON.stringify(griefGateLog)}`);
    return {
      output,
      gateRan: true,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      structureResult,
      listicleResult,
      expansionReason: null,
      binaryCareerFastPass: false,
      gateLog: griefGateLog,
    };
  }

  // Canonical fast-pass (only reaches here when NOT a listicle — M-9 ordering)
  // Task #2368: obligationsBlockFastPass prevents canonical fast-pass when obligation
  // validation failed — even canonically-structured output must satisfy obligations.
  if (structureResult.canonicalFastPass && !listicleResult.isListicle && !obligationsBlockFastPass) {
    const canonicalLog: PersonalAdvisoryGateLog = {
      sessionId,
      routeFamily,
      path: "canonical_pass",
      listicleDetected: false,
      canonicalFastPass: true,
      binaryCareerFastPass: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      missingElements: [],
    };
    console.log(`[ADVISORY-GATE] ${JSON.stringify(canonicalLog)}`);
    return {
      output,
      gateRan: true,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      structureResult,
      listicleResult,
      expansionReason: null,
      binaryCareerFastPass: false,
      gateLog: canonicalLog,
    };
  }

  // Task #2368: obligationsBlockFastPass is a first-class expansion trigger.
  // When obligations fail, expansion fires even if structure passes and there is
  // no listicle — the expansion pass will receive targeted repair instructions.
  const needsExpansion =
    !structureResult.passesStructureCheck || listicleResult.isListicle || obligationsBlockFastPass;

  if (!needsExpansion) {
    const naturalLog: PersonalAdvisoryGateLog = {
      sessionId,
      routeFamily,
      path: "natural_pass",
      listicleDetected: false,
      canonicalFastPass: false,
      binaryCareerFastPass: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      missingElements: [],
    };
    console.log(`[ADVISORY-GATE] ${JSON.stringify(naturalLog)}`);
    return {
      output,
      gateRan: true,
      expansionAttempted: false,
      expansionFired: false,
      usedFallback: false,
      degraded: false,
      structureResult,
      listicleResult,
      expansionReason: null,
      binaryCareerFastPass: false,
      gateLog: naturalLog,
    };
  }

  // Task #2368: When obligation failure is the sole expansion trigger (structure passed,
  // no listicle), add "obligation_fail" so the expansion reason is non-empty and visible
  // in logs/audit records. The expansion pass itself handles the targeted repair instructions
  // via its internal validateAdvisoryObligations call when `obligations` is provided.
  const structuralMissingForExpansion = [
    ...structureResult.missingElements.filter(e => e !== "listicle_disqualified"),
    ...(obligationsBlockFastPass && structureResult.passesStructureCheck && !listicleResult.isListicle
      ? ["obligation_fail"]
      : []),
  ];

  const expansionResult = await runPersonalAdvisoryExpansionPass(
    output,
    userInput,
    structuralMissingForExpansion,
    listicleResult.isListicle,
    listicleResult.forbiddenPhrasesFound,
    sessionId,
    hasDecisionShape,
    _callModelFn ?? callModel,
    obligations,
  );

  const expansionPath: PersonalAdvisoryGateLog["path"] = expansionResult.degraded
    ? "fallback_degraded"
    : "expansion_used";

  const expansionLog: PersonalAdvisoryGateLog = {
    sessionId,
    routeFamily,
    path: expansionPath,
    listicleDetected: listicleResult.isListicle,
    canonicalFastPass: false,
    binaryCareerFastPass: false,
    expansionFired: expansionResult.expanded,
    usedFallback: expansionResult.usedFallback,
    degraded: expansionResult.degraded,
    missingElements: structureResult.missingElements,
  };
  console.log(`[ADVISORY-GATE] ${JSON.stringify(expansionLog)}`);

  return {
    output: expansionResult.output,
    gateRan: true,
    expansionAttempted: true,
    expansionFired: expansionResult.expanded,
    usedFallback: expansionResult.usedFallback,
    degraded: expansionResult.degraded,
    structureResult,
    listicleResult,
    expansionReason: expansionResult.expansionReason,
    binaryCareerFastPass: false,
    gateLog: expansionLog,
  };
}
