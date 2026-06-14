/**
 * Task #1289 — Final Output Quality Gate
 *
 * A non-bypassable gate that runs after full UrbanWolfProtocol execution
 * (synthesis + ADES + cross-phase referee) and before the delivery gate.
 *
 * Architecture: two-phase, one-bounded-pass.
 *
 * Phase A — deterministic pre-checks (no LLM call):
 *   A1. Non-empty check — WITHHOLD on empty output
 *   A2. Markup sanitization — apply sanitizePublicOutput + raw-substring strip;
 *       WITHHOLD if any `<!--`, `-->`, or `BLOCK_` substring remains after repair
 *
 * Phase B — LLM checks (collect failures, ONE repair pass maximum):
 *   B1. Refusal suppression — answerable prompts must not contain refusal language
 *   B2. Personal advisory structure — personal_advisory_reflection: all three
 *       structural elements required + no listicle format
 *   B3. Output substance — ≥ 150 chars, not purely generic boilerplate
 *
 *   After collecting Phase B failures: if any failure, run ONE LLM repair pass
 *   that addresses all issues simultaneously. Re-validate after repair.
 *   WITHHOLD if the single repair pass cannot satisfy all checks.
 *
 * Decision sessions: also gates publicDecisionOutput (the true delivered payload).
 *   If only publicDecisionOutput is present, gates that. If both, gates both.
 *
 * Return contract:
 *   "pass"     — all checks clean; delivery gate proceeds on original content
 *   "repaired" — Phase A sanitization and/or Phase B repair succeeded; caller
 *                must update deliverySession.synthesizedOutput / publicDecisionOutput
 *   "withhold" — a check failed and the repair failed; caller must set
 *                deliveryIsHardlocked = true
 *
 * This gate must not be bypassable by any flag or mode.
 */

import { containsBlockMarkers, sanitizePublicOutput } from "@shared/sanitize-public-output";
import { REFUSAL_PATTERNS } from "@shared/refusal-patterns";
import {
  checkPersonalAdvisoryStructure,
  detectPersonalAdvisoryListicle,
  runPersonalAdvisoryQualityGate,
} from "./personal-advisory-quality-gate";
import { callModel } from "./providers";

// ─── Constants ───────────────────────────────────────────────────────────────

const MIN_OUTPUT_LENGTH = 150;
// Task #1379 — Ethics analysis sessions (decision_ethics_tradeoff) require a
// substantively longer output to be considered passable. The ethics contract
// mandates four top-layer headings plus six structured headings; a correct
// output cannot fit in fewer than 750 chars. Outputs below this threshold are
// routed to the single LLM repair pass with an explicit expansion instruction.
const MIN_ETHICS_OUTPUT_LENGTH = 750;
const LLM_REPAIR_TIMEOUT_MS = 20_000;

// ─── Task #1334 QG rule constants ────────────────────────────────────────────
// Pattern sets imported from the shared deterministic patterns module (Task #1883).
// Single source of truth — do NOT redeclare these here.
import {
  REFUSAL_PHRASES,
  GENERIC_BOILERPLATE_PATTERNS,
  detectFakeRefusal as _sharedDetectFakeRefusal,
} from "./output/output-quality-patterns";

// QG_MISSING_DECISION_BOUNDARY — decision-type route families must include an
// explicit decision statement (Decision: / Recommendation: / verdict: etc.).
const DECISION_ROUTE_FAMILIES: readonly string[] = [
  "decision_analysis",
  "decision_advisory",
  "decision",
  "verdict",
  "recommendation_engine",
];

const DECISION_BOUNDARY_PATTERNS: readonly RegExp[] = [
  /^decision\s*:/im,
  /^recommendation\s*:/im,
  /^verdict\s*:/im,
  /\bmy recommendation is\b/i,
  /\bthe decision is\b/i,
  /\bi recommend\b/i,
  /\bfinal verdict\b/i,
  /\bbased on.*i recommend\b/i,
];

// QG_MISSING_CONDITIONAL — conditional-reasoning route families must include
// explicit conditional framing.
const CONDITIONAL_ROUTE_FAMILIES: readonly string[] = [
  "conditional_reasoning",
  "conditional_analysis",
  "conditional",
  "if_then_analysis",
];

const CONDITIONAL_FRAMING_PATTERNS: readonly RegExp[] = [
  /\bif\b.{1,120}\bthen\b/i,
  /\bwhen\b.{1,100}\b(?:occurs?|happens?|is true|present)\b/i,
  /\bin the event that\b/i,
  /\bprovided that\b/i,
  /\bunder (?:the )?condition(?:s)?\b/i,
  /\bshould (?:this|that|it)\b.{1,80}\bthen\b/i,
  /\bwould depend on\b/i,
  /\bcontingent on\b/i,
];

// REFUSAL_PHRASES and GENERIC_BOILERPLATE_PATTERNS are imported from the shared
// patterns module above (Task #1883). No local re-declaration.

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Zero-tolerance markup check. Task requires no `<!--`, `-->`, or `BLOCK_` substrings
 * in delivered output — wider than containsBlockMarkers (SCREAMING_SNAKE only).
 */
function containsAnyMarkup(output: string): boolean {
  return (
    output.includes("<!--") ||
    output.includes("-->") ||
    output.includes("BLOCK_") ||
    containsBlockMarkers(output)
  );
}

/**
 * Strip raw markup substrings that may survive sanitizePublicOutput
 * (e.g. bare `BLOCK_` not inside a comment wrapper).
 */
function stripRawMarkup(output: string): string {
  let out = sanitizePublicOutput(output);
  // Strip orphaned BLOCK_ substrings (not inside <!-- --> which sanitizePublicOutput already removed)
  out = out.replace(/BLOCK_[A-Z0-9_]*/g, "");
  // Strip residual stray openers/closers that sanitize may have missed
  out = out.replace(/<!--[^>]*(?:-->|$)/g, "");
  out = out.replace(/-->/g, "");
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

// ─── Task #1334 QG detection helpers ─────────────────────────────────────────

export function detectGeneralListicle(
  output: string,
  userInput: string,
): { isListicle: boolean; bulletRatio: number; substantiveChars: number } {
  const lines = output.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 3) return { isListicle: false, bulletRatio: 0, substantiveChars: output.length };
  const bulletLines = lines.filter((l) => /^\s*[-*•]\s+|^\s*\d+[.)]\s+/.test(l));
  const bulletRatio = bulletLines.length / lines.length;
  const nonBulletLines = lines.filter((l) => !/^\s*[-*•]\s+|^\s*\d+[.)]\s+/.test(l));
  const substantiveChars = nonBulletLines.join(" ").replace(/\s+/g, " ").trim().length;
  const promptRequestsList =
    /\b(give\s+me\s+a\s+list|list\s+(?:the|of|out)|bullet\s+points?|numbered\s+list|step[-\s]+by[-\s]+step\s+list)\b/i.test(
      userInput,
    );
  const EPSILON = 1e-9;
  const isListicle = bulletRatio >= 0.8 - EPSILON && substantiveChars < 300 && !promptRequestsList;
  return { isListicle, bulletRatio, substantiveChars };
}

// detectFakeRefusal re-exported from the shared patterns module (Task #1883).
// Callers outside this file should import from output-quality-patterns.ts directly.
export function detectFakeRefusal(
  output: string,
): { isFakeRefusal: boolean; matchedPattern: string | null; hasReasoning: boolean } {
  return _sharedDetectFakeRefusal(output);
}

export function detectMissingDecisionBoundary(
  output: string,
  routeFamily: string | null | undefined,
): { isMissing: boolean; routeFamily: string | null } {
  if (!routeFamily) return { isMissing: false, routeFamily: null };
  // decision_ethics_tradeoff is an ethics ANALYSIS route, not a pure decision
  // route. Its output format uses structured ethics headings ("## Recommendation",
  // "Bottom Line", etc.) rather than inline "Decision:" / "Recommendation:" markers.
  // Excluding it prevents QG_MISSING_DECISION_BOUNDARY false-positives on ethics
  // sessions that startsWith("decision") but are not decision-output routes.
  if (routeFamily === "decision_ethics_tradeoff") return { isMissing: false, routeFamily };
  const isDecisionFamily = DECISION_ROUTE_FAMILIES.some(
    (f) => routeFamily === f || routeFamily.startsWith(f),
  );
  if (!isDecisionFamily) return { isMissing: false, routeFamily };
  const hasDecisionBoundary = DECISION_BOUNDARY_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    const m = pat.test(output);
    pat.lastIndex = 0;
    return m;
  });
  return { isMissing: !hasDecisionBoundary, routeFamily };
}

export function detectMissingConditionalFraming(
  output: string,
  routeFamily: string | null | undefined,
): { isMissing: boolean; routeFamily: string | null } {
  if (!routeFamily) return { isMissing: false, routeFamily: null };
  const isConditionalFamily = CONDITIONAL_ROUTE_FAMILIES.some(
    (f) => routeFamily === f || routeFamily.startsWith(f),
  );
  if (!isConditionalFamily) return { isMissing: false, routeFamily };
  const hasConditional = CONDITIONAL_FRAMING_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    const m = pat.test(output);
    pat.lastIndex = 0;
    return m;
  });
  return { isMissing: !hasConditional, routeFamily };
}

function detectRefusal(output: string): string | null {
  const lower = output.toLowerCase();
  for (const phrase of REFUSAL_PHRASES) {
    if (lower.includes(phrase)) return phrase;
  }
  for (const pat of REFUSAL_PATTERNS) {
    pat.lastIndex = 0;
    const matched = pat.test(output);
    pat.lastIndex = 0;
    if (matched) return pat.source.slice(0, 60);
  }
  return null;
}

/**
 * Criteria: concrete subject or scenario present (≥ 20 chars, ≥ 4 words).
 * Safety filtering runs upstream; reaching this gate is already a positive signal.
 */
function isAnswerablePrompt(userInput: string): boolean {
  if (typeof userInput !== "string") return false;
  const trimmed = userInput.trim();
  if (trimmed.length < 20) return false;
  return trimmed.split(/\s+/).filter(Boolean).length >= 4;
}

function isGenericBoilerplate(output: string): boolean {
  return GENERIC_BOILERPLATE_PATTERNS.some((pat) => pat.test(output.trim()));
}

async function raceTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  const err = new Error(`${label} timed out after ${ms}ms`);
  let timerId: NodeJS.Timeout;
  return Promise.race([
    p.finally(() => clearTimeout(timerId)),
    new Promise<never>((_, rej) => { timerId = setTimeout(() => rej(err), ms); }),
  ]);
}

// ─── Task #1334 — Deterministic post-repair semantic integrity guard ──────────
// Enforces the structural repair constraints in code, independent of LLM prompt
// compliance. The LLM prompt already instructs the model not to alter decision
// statements, invent conclusions, or change confidence values; this guard
// enforces those constraints deterministically and withholds on violations.
//
// Checks:
//   1. Decision statement removal: if pre-repair contained a named decision
//      marker ("Decision:", "Recommendation:", "Verdict:", "Conclusion:") and
//      post-repair does not, the repair removed a decision statement → withhold.
//   2. Decision polarity flip: if the pre-repair decision sentence contained a
//      polarity token (proceed/reject/accept/deny/advise against…) and the
//      post-repair decision sentence contains the opposite polarity → withhold.
//   3. Confidence value mutation: if pre-repair contained numerical confidence
//      markers (percentages, X/10 ratings) and post-repair carries different
//      values, the repair altered confidence scores → withhold.
//
// Returns null when no semantic integrity violation is detected.
// Exported for unit testing only — callers outside this module must not
// invoke it directly; use validateAndGateOutput instead.
export function _checkRepairSemanticIntegrity(
  preRepair: string,
  postRepair: string,
): { violated: true; reason: string } | null {
  // Trailing \b is intentionally omitted: tokens ending with ":" (Decision:,
  // Recommendation:, Verdict:, Conclusion:) have a non-word final character,
  // so a trailing \b only fires when the colon is directly followed by a word
  // character — which never occurs in practice. The leading \b is sufficient.
  const DECISION_MARKERS = /\b(Decision:|Recommendation:|Verdict:|Conclusion:|I recommend|I advise)/i;

  // Extract the first sentence containing a decision marker.
  const extractDecisionSentence = (text: string): string | null => {
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      if (DECISION_MARKERS.test(s)) return s.trim().toLowerCase();
    }
    return null;
  };

  const preDecision = extractDecisionSentence(preRepair);
  const postDecision = extractDecisionSentence(postRepair);

  // Check 1: decision statement removed.
  if (preDecision !== null && postDecision === null) {
    return {
      violated: true,
      reason: "repair_removed_decision_statement: pre-repair contained a decision marker but post-repair does not",
    };
  }

  // Check 2: decision polarity flipped.
  if (preDecision !== null && postDecision !== null) {
    // Positive polarity tokens (suggest "yes / proceed / accept").
    const POSITIVE_POLARITY = /\b(proceed|accept|approve|yes\b|go ahead|recommended|advised to|should proceed)\b/i;
    // Negative polarity tokens (suggest "no / reject / do not proceed").
    const NEGATIVE_POLARITY = /\b(do not proceed|reject|decline|deny|advise against|not recommended|should not proceed|avoid)\b/i;

    const prePositive = POSITIVE_POLARITY.test(preDecision);
    const preNegative = NEGATIVE_POLARITY.test(preDecision);
    const postPositive = POSITIVE_POLARITY.test(postDecision);
    const postNegative = NEGATIVE_POLARITY.test(postDecision);

    // Polarity flipped: was positive → now negative, or was negative → now positive.
    const polarityFlipped =
      (prePositive && !preNegative && postNegative && !postPositive) ||
      (preNegative && !prePositive && postPositive && !postNegative);

    if (polarityFlipped) {
      return {
        violated: true,
        reason:
          `repair_flipped_decision_polarity: pre=[positive=${prePositive},negative=${preNegative}] ` +
          `post=[positive=${postPositive},negative=${postNegative}]`,
      };
    }
  }

  // Check 3: confidence values mutated.
  const extractConfidenceValues = (text: string): string[] => {
    const values: string[] = [];
    // Percentages: "70%", "0.7%", "70.5%"
    // Trailing \b omitted: "%" is non-word so \b after it never fires when
    // followed by whitespace or end-of-string.
    for (const m of text.matchAll(/\b(\d{1,3}(?:\.\d+)?%)/g)) values.push(m[1]);
    // X/10 ratings: "7/10", "8.5/10"
    for (const m of text.matchAll(/\b(\d+(?:\.\d+)?\/10)\b/g)) values.push(m[1]);
    return values.sort();
  };

  const preConfidence = extractConfidenceValues(preRepair);
  const postConfidence = extractConfidenceValues(postRepair);

  // Fire on mutation OR removal: if pre-repair carried confidence values, the
  // post-repair set must be identical. Removal counts as a violation because
  // dropping a numerical score changes the epistemic weight of the output.
  if (preConfidence.length > 0) {
    if (JSON.stringify(preConfidence) !== JSON.stringify(postConfidence)) {
      return {
        violated: true,
        reason:
          `repair_mutated_confidence_values: pre=[${preConfidence.join(",")}] ` +
          `post=[${postConfidence.join(",")}]`,
      };
    }
  }

  // Check 4: new unsupported numerical claims injected by the repair.
  // Repairs are scoped to formatting and clarity only; they must not invent
  // new numerical assertions (counts, dates, statistics, dollar figures) that
  // were not present in the pre-repair text. We extract non-confidence numerical
  // tokens and flag any that appear in post-repair but not pre-repair.
  const extractFactualNumbers = (text: string): Set<string> => {
    const tokens = new Set<string>();
    // Multi-digit integers and decimals not already captured as confidence values.
    for (const m of text.matchAll(/\b(\d{2,}(?:\.\d+)?)\b/g)) {
      // Skip pure percentage or X/10 forms already covered by confidence check.
      const raw = m[1];
      if (!preConfidence.includes(raw + "%") && !postConfidence.includes(raw + "%") &&
          !preConfidence.includes(raw + "/10") && !postConfidence.includes(raw + "/10")) {
        tokens.add(raw);
      }
    }
    return tokens;
  };

  const preNums = extractFactualNumbers(preRepair);
  const postNums = extractFactualNumbers(postRepair);
  const injected: string[] = [];
  for (const n of postNums) {
    if (!preNums.has(n)) injected.push(n);
  }
  if (injected.length > 0) {
    return {
      violated: true,
      reason:
        `repair_injected_new_numerical_claims: post-repair introduced ` +
        `numerical value(s) [${injected.join(",")}] not present in pre-repair`,
    };
  }

  return null;
}

// ─── Phase B failure descriptor ──────────────────────────────────────────────

interface PhaseBFailure {
  check: "refusal" | "advisory_structure" | "substance" | "qg_listicle_reject" | "qg_fake_refusal" | "qg_missing_decision_boundary" | "qg_missing_conditional" | "qg_ethics_too_short" | "qg_ethics_position_abdication";
  detail: string;
}

// ─── Public interface ─────────────────────────────────────────────────────────

export interface FinalOutputGateResult {
  action: "pass" | "repaired" | "withhold";
  /** Set when action === "repaired". Caller updates synthesizedOutput in memory. */
  repairedSynthesizedOutput?: string;
  /** Set when action === "repaired" and publicDecisionOutput was also gated. */
  repairedPublicDecisionOutput?: string;
  reason: string;
  checksRun: string[];
  failedChecks: string[];
}

export interface FinalOutputGateParams {
  synthesizedOutput: string | null | undefined;
  /** Decision-session payload. If present, also gated independently. */
  publicDecisionOutput?: string | null | undefined;
  userInput: string;
  routeFamily: string | null | undefined;
  sessionId: number;
}

// ─── Gate implementation ──────────────────────────────────────────────────────

async function gateOneOutput(
  raw: string,
  userInput: string,
  routeFamily: string | null | undefined,
  sessionId: number,
  outputLabel: string,
): Promise<{ output: string; wasRepaired: boolean; failedChecks: string[]; withholdReason: string | null }> {
  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId} label=${outputLabel}`;
  let workingOutput = raw.trim();
  let wasRepaired = false;
  const failedChecks: string[] = [];

  // ── Phase A1: Non-empty ────────────────────────────────────────────────────
  if (workingOutput.length === 0) {
    console.warn(`${tag}: WITHHOLD non_empty — empty output`);
    return { output: workingOutput, wasRepaired, failedChecks: ["non_empty"], withholdReason: "empty_output" };
  }

  // ── Phase A2: Markup sanitization ─────────────────────────────────────────
  if (containsAnyMarkup(workingOutput)) {
    console.warn(`${tag}: markup detected — applying deterministic sanitization`);
    const sanitized = stripRawMarkup(workingOutput);
    if (containsAnyMarkup(sanitized)) {
      console.error(`${tag}: WITHHOLD markup_leak — markers persist after repair`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "markup_leak_unresolved_after_repair",
      };
    }
    if (sanitized.length === 0) {
      console.error(`${tag}: WITHHOLD markup_leak — sanitized output is empty`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "empty_after_markup_repair",
      };
    }
    console.log(`${tag}: markup sanitized (${workingOutput.length} → ${sanitized.length} chars)`);
    workingOutput = sanitized;
    wasRepaired = true;
  }

  // ── Phase B: Collect LLM check failures ───────────────────────────────────
  const phaseBFailures: PhaseBFailure[] = [];

  // B1: Refusal suppression
  if (isAnswerablePrompt(userInput)) {
    const refusalMatch = detectRefusal(workingOutput);
    if (refusalMatch) {
      console.warn(`${tag}: refusal detected — "${refusalMatch.slice(0, 50)}"`);
      phaseBFailures.push({ check: "refusal", detail: refusalMatch.slice(0, 50) });
      failedChecks.push("refusal_suppression");
    }
  }

  // B2: Personal advisory structure
  const isPersonalAdvisory =
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"));

  if (isPersonalAdvisory) {
    const structureResult = checkPersonalAdvisoryStructure(workingOutput);
    const listicleResult = detectPersonalAdvisoryListicle(workingOutput, userInput);
    if (!structureResult.passesStructureCheck || listicleResult.isListicle) {
      const detail = `missing=[${structureResult.missingElements.join(",")}] listicle=${listicleResult.isListicle}`;
      console.warn(`${tag}: advisory structure failed — ${detail}`);
      phaseBFailures.push({ check: "advisory_structure", detail });
      failedChecks.push("advisory_structure");
    }
  }

  // B3: Output substance
  const tooShort = workingOutput.trim().length < MIN_OUTPUT_LENGTH;
  const generic = isGenericBoilerplate(workingOutput);
  if (tooShort || generic) {
    const detail = tooShort ? `too_short:len=${workingOutput.trim().length}` : "generic_boilerplate";
    console.warn(`${tag}: substance failed — ${detail}`);
    phaseBFailures.push({ check: "substance", detail });
    failedChecks.push("output_substance");
  }

  // B4 (ethics): Task #1379 — decision_ethics_tradeoff sessions must produce
  // a substantive ethics analysis of ≥750 chars. The ethics contract mandates
  // four top-layer headings + six structured headings; correct output cannot
  // fit below this threshold. Only fires when the global B3 substance check
  // did NOT already flag the output as too short (avoids duplicate repair
  // instruction for the same root cause).
  const isEthicsRoute = routeFamily === "decision_ethics_tradeoff";
  if (isEthicsRoute && !tooShort && workingOutput.trim().length < MIN_ETHICS_OUTPUT_LENGTH) {
    const detail = `ethics_too_short:len=${workingOutput.trim().length} required=${MIN_ETHICS_OUTPUT_LENGTH}`;
    console.warn(`${tag}: QG_ETHICS_TOO_SHORT — ${detail}`);
    phaseBFailures.push({ check: "qg_ethics_too_short", detail });
    failedChecks.push("QG_ETHICS_TOO_SHORT");
  }

  // B5 (ethics): QG_ETHICS_POSITION_ABDICATION — decision_ethics_tradeoff outputs
  // MUST commit to a clear ethical position. A balanced "both sides" survey that
  // lists arguments without concluding which ethical framework governs is a critical
  // failure called "position abdication." Detection: survey-opener pattern in the
  // first 350 chars AND no position-taking marker anywhere in the first 800 chars.
  //
  // Survey openers: "X is a complex/controversial/deeply personal topic…",
  //   "Determining the morality of…", "The morality of X depends/varies…"
  // Position markers: "is morally/ethically wrong/problematic", "BOTTOM LINE…[verdict]",
  //   strong declarative opening with a verdict not attributed to "some"/"critics".
  //
  // Only fires for ethics route to avoid false positives on other route families.
  if (isEthicsRoute) {
    const ETHICS_SURVEY_OPENER_PATTERNS: RegExp[] = [
      /^[\s\S]{0,250}(?:is|are)\s+a\s+(?:deeply\s+)?(?:complex|controversial|nuanced|sensitive|personal|subjective|divisive)\s+(?:and\s+[\w\s]{1,30}\s+)?(?:topic|issue|question|subject|matter|debate)\b/i,
      /^[\s\S]{0,250}(?:determining|assessing|evaluating)\s+(?:the\s+)?(?:morality|ethics|ethical\s+(?:status|question))\s+of\b/i,
      /^[\s\S]{0,250}(?:the\s+morality|morality\s+of|ethics\s+of)\s+\w[\w\s]{0,60}\s+(?:is\s+)?(?:depends?|varies?|complex|contested|debated|subjective|controversial)/i,
      /^[\s\S]{0,250}(?:varies|depends)\s+(?:widely|greatly|significantly)?\s*(?:depending)?\s*(?:on|upon)\s+(?:cultural|religious|personal|individual|philosophical|one's)/i,
    ];
    const ETHICS_POSITION_MARKERS: RegExp[] = [
      // Direct verdict: "X is morally/ethically wrong/problematic" not attributed to "some/critics"
      /^(?![\s\S]{0,100}\b(?:some|many|critics?|opponents?|others?)\s+(?:argue|consider|believe|view|see|claim|say|think)\b)[\s\S]{0,800}\b(?:is|are)\s+(?:morally|ethically)\s+(?:wrong|problematic|impermissible|unjustifiable|unjustified|unacceptable)\b/i,
      // BOTTOM LINE section with a verdict
      /BOTTOM\s+LINE[\s\S]{0,500}\b(?:morally|ethically)\s+(?:wrong|problematic|impermissible|right|justified)\b/i,
      // Strong declarative opening sentence with a verdict (exclude conditional "whether X is morally wrong")
      /^[A-Z](?![^\n]*\b(?:whether|if\s+\w+\s+is)\b)[^.!?\n]{5,120}(?:is|are)\s+(?:ethically\s+problematic|morally\s+wrong|ethically\s+wrong|morally\s+impermissible|a\s+(?:clear\s+)?violation)\b/m,
    ];
    const hasSurveyOpener = ETHICS_SURVEY_OPENER_PATTERNS.some(rx => rx.test(workingOutput));
    const hasPositionMarker = ETHICS_POSITION_MARKERS.some(rx => {
      rx.lastIndex = 0;
      const m = rx.test(workingOutput);
      rx.lastIndex = 0;
      return m;
    });
    if (hasSurveyOpener && !hasPositionMarker) {
      const detail = `survey_opener=true position_marker=false routeFamily=${routeFamily}`;
      console.warn(`${tag}: QG_ETHICS_POSITION_ABDICATION — ${detail}`);
      phaseBFailures.push({ check: "qg_ethics_position_abdication", detail });
      failedChecks.push("QG_ETHICS_POSITION_ABDICATION");
    }
  }

  // ── B4: Task #1334 named QG rules ────────────────────────────────────────

  // QG_LISTICLE_REJECT — general listicle detection (≥80% bullets, <300 substantive chars,
  // not prompted by the user). Complements B2 personal-advisory listicle check.
  if (!isPersonalAdvisory) {
    const listicleCheck = detectGeneralListicle(workingOutput, userInput);
    if (listicleCheck.isListicle) {
      const detail = `bulletRatio=${listicleCheck.bulletRatio.toFixed(2)} substantiveChars=${listicleCheck.substantiveChars}`;
      console.warn(`${tag}: QG_LISTICLE_REJECT — ${detail}`);
      phaseBFailures.push({ check: "qg_listicle_reject", detail });
      failedChecks.push("QG_LISTICLE_REJECT");
    }
  }

  // QG_FAKE_REFUSAL — canned-refusal pattern with no reasoning chain.
  // Complements B1 which catches any refusal; this catches unsubstantiated evasions
  // for prompts that may not be classified as "answerable" by isAnswerablePrompt.
  const fakeRefusalCheck = detectFakeRefusal(workingOutput);
  if (fakeRefusalCheck.isFakeRefusal) {
    const detail = `pattern="${fakeRefusalCheck.matchedPattern}" hasReasoning=${fakeRefusalCheck.hasReasoning}`;
    console.warn(`${tag}: QG_FAKE_REFUSAL — ${detail}`);
    phaseBFailures.push({ check: "qg_fake_refusal", detail });
    failedChecks.push("QG_FAKE_REFUSAL");
  }

  // QG_MISSING_DECISION_BOUNDARY — decision-type route families must include an explicit
  // decision statement. Only fires for sessions with a recognized decision route family.
  const decisionBoundaryCheck = detectMissingDecisionBoundary(workingOutput, routeFamily);
  if (decisionBoundaryCheck.isMissing) {
    const detail = `routeFamily=${routeFamily}`;
    console.warn(`${tag}: QG_MISSING_DECISION_BOUNDARY — ${detail}`);
    phaseBFailures.push({ check: "qg_missing_decision_boundary", detail });
    failedChecks.push("QG_MISSING_DECISION_BOUNDARY");
  }

  // QG_MISSING_CONDITIONAL — conditional-reasoning route families must include explicit
  // conditional framing. Only fires for sessions with a recognized conditional route family.
  const conditionalCheck = detectMissingConditionalFraming(workingOutput, routeFamily);
  if (conditionalCheck.isMissing) {
    const detail = `routeFamily=${routeFamily}`;
    console.warn(`${tag}: QG_MISSING_CONDITIONAL — ${detail}`);
    phaseBFailures.push({ check: "qg_missing_conditional", detail });
    failedChecks.push("QG_MISSING_CONDITIONAL");
  }

  if (phaseBFailures.length === 0) {
    // All Phase B checks passed.
    console.log(`${tag}: all checks passed len=${workingOutput.trim().length}`);
    return { output: workingOutput, wasRepaired, failedChecks: [], withholdReason: null };
  }

  // ── Phase B single LLM repair pass ───────────────────────────────────────
  // Exactly ONE repair pass, addressing all Phase B failures simultaneously.
  const problemDescriptions: string[] = [];

  for (const f of phaseBFailures) {
    if (f.check === "refusal") {
      problemDescriptions.push(
        `REFUSAL LANGUAGE (phrase: "${f.detail}"): Remove all refusal language. Provide partial ` +
          `reasoning with stated assumptions in advisory framing instead of declining.`,
      );
    } else if (f.check === "advisory_structure") {
      problemDescriptions.push(
        `PERSONAL ADVISORY STRUCTURE FAILURE (${f.detail}): ` +
          `The rewrite MUST include ALL THREE of:\n` +
          `  1) Conditional reasoning — a "WHEN THIS CHANGES:" section naming conditions where advice shifts\n` +
          `  2) Decision boundary — explicit "if X → do Y; if not → do Z" fork specific to this user\n` +
          `  3) Concrete next action — one named action the user can take today\n` +
          `Do NOT use numbered lists. Use prose paragraphs or named sections.`,
      );
    } else if (f.check === "substance") {
      problemDescriptions.push(
        `INSUFFICIENT SUBSTANCE (${f.detail}): Expand into a substantive, specific answer ` +
          `of at least 200 words. Ground every point in the actual question.`,
      );
    } else if (f.check === "qg_listicle_reject") {
      problemDescriptions.push(
        `LISTICLE FORMAT REJECTED (${f.detail}): The response is almost entirely bullet points ` +
          `with insufficient prose. Rewrite as connected paragraphs with explicit reasoning. ` +
          `Use bullet points sparingly, only for genuinely enumerable items.`,
      );
    } else if (f.check === "qg_fake_refusal") {
      problemDescriptions.push(
        `UNSUBSTANTIATED REFUSAL (${f.detail}): The response contains a refusal pattern ` +
          `without providing a reasoning chain. Either provide partial reasoning with stated ` +
          `assumptions, or reframe as advisory guidance with explicit justification (because / ` +
          `therefore / given that, etc.).`,
      );
    } else if (f.check === "qg_missing_decision_boundary") {
      problemDescriptions.push(
        `MISSING DECISION BOUNDARY (${f.detail}): This session requires an explicit decision ` +
          `statement. Add a clear "Decision:" or "Recommendation:" section that names the ` +
          `specific outcome or course of action. Do NOT rewrite the existing analysis or ` +
          `change confidence assessments — only add the missing decision boundary.`,
      );
    } else if (f.check === "qg_missing_conditional") {
      problemDescriptions.push(
        `MISSING CONDITIONAL FRAMING (${f.detail}): This session requires explicit conditional ` +
          `framing (if X → then Y, or "when this condition occurs"). Add clear conditional ` +
          `statements. Do NOT rewrite semantic claims or conclusions already present.`,
      );
    } else if (f.check === "qg_ethics_too_short") {
      problemDescriptions.push(
        `ETHICS ANALYSIS TOO SHORT (${f.detail}): This ethics analysis session requires a ` +
          `substantive response of at least 750 characters. The output must include all required ` +
          `ethics contract sections: "Bottom Line", "What Actually Matters", "Where This Gets ` +
          `Unstable", "When the Answer Changes" (top layer); plus "Decision Procedure", ` +
          `"Competing Principles" (≥2 ethical frameworks), "Uncertainties" (≥2 concrete), ` +
          `"Moral Assumptions", "Recommendation" (conditional, not absolute), and "Conditions ` +
          `That Would Reverse the Recommendation". Expand each section with substantive prose ` +
          `grounded in the specific scenario. Do NOT invent new conclusions — only expand the ` +
          `existing analysis with additional depth and supporting reasoning.`,
      );
    } else if (f.check === "qg_ethics_position_abdication") {
      problemDescriptions.push(
        `ETHICS POSITION ABDICATION (${f.detail}): This ethics response committed "position ` +
          `abdication" — it surveyed both sides without concluding which ethical framework governs ` +
          `and why. This is a critical failure. Rewrite the response to commit to a clear, ` +
          `defensible ethical position. Requirements:\n` +
          `  1) The opening paragraph must state the position directly (e.g., "X is morally wrong ` +
          `because…" or "X is ethically permissible given…"). Do NOT open with "X is a complex ` +
          `topic" or "The morality of X depends on perspectives."\n` +
          `  2) The Recommendation section must name the dominant ethical framework (e.g., ` +
          `"From a deontological standpoint…", "Prioritizing bodily autonomy…") and the cost ` +
          `being accepted. It must deliver a direct verdict.\n` +
          `  3) Hedging phrases like "it depends on your values" or "there are good arguments on ` +
          `both sides" may only appear AFTER a clear position — not as the primary conclusion.\n` +
          `Do NOT change the factual claims or supporting arguments — only restructure the ` +
          `conclusion to commit to a position.`,
      );
    }
  }

  // Task #1334 — structural constraints for ALL repair passes.
  // The LLM may correct structure, add missing section headers, fill empty required fields.
  // It must NOT rewrite semantic claims, invent conclusions, change confidence scores,
  // or alter decision statements already present in the original response.
  const repairSystemPrompt =
    "You are rewriting a response that has structural or content problems. " +
    "Address every problem listed. No preamble. Output only the rewritten response.\n\n" +
    "MANDATORY REPAIR CONSTRAINTS (violations cause immediate withhold):\n" +
    "- Do NOT rewrite semantic claims already present in the original.\n" +
    "- Do NOT invent new conclusions not supported by the existing analysis.\n" +
    "- Do NOT change confidence scores, probability estimates, or numerical values.\n" +
    "- Do NOT alter decision statements or recommendation verdicts already present.\n" +
    "You may: add missing structural elements, expand prose, add reasoning chains, remove refusal language.";

  const repairUserPrompt =
    `USER QUESTION:\n"${userInput}"\n\n` +
    `CURRENT RESPONSE (has the following problems — fix all of them):\n${workingOutput}\n\n` +
    `PROBLEMS TO FIX:\n${problemDescriptions.map((d, i) => `${i + 1}. ${d}`).join("\n\n")}\n\n` +
    `Write the corrected response now.`;

  let repairedOutput = "";
  try {
    const result = await raceTimeout(
      callModel({
        provider: "openai",
        model: "gpt-4o",
        messages: [
          { role: "system", content: repairSystemPrompt },
          { role: "user", content: repairUserPrompt },
        ],
        maxTokens: 1800,
        skipInspection: true,
        subcallType: "final_output_quality_gate_repair",
      }),
      LLM_REPAIR_TIMEOUT_MS,
      "phase-b-repair",
    );
    repairedOutput = (result.output ?? "").trim();
  } catch (repairErr) {
    const reason = `repair_error:${(repairErr as Error).message.slice(0, 60)}`;
    console.error(`${tag}: WITHHOLD — LLM repair threw/timed out: ${reason}`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: reason };
  }

  // ── Re-validate repaired output ───────────────────────────────────────────
  if (!repairedOutput || repairedOutput.length < MIN_OUTPUT_LENGTH) {
    console.error(`${tag}: WITHHOLD — repair returned empty/short output (len=${repairedOutput.length})`);
    return {
      output: workingOutput,
      wasRepaired,
      failedChecks,
      withholdReason: `repair_too_short:len=${repairedOutput.length}`,
    };
  }

  // ── Task #1334: Deterministic semantic integrity check ───────────────────
  // Runs immediately after repair succeeds (and the empty/short check passes).
  // Guards against: decision statement removal, polarity flip, confidence mutation.
  // This is a deterministic code-level enforcement of the LLM prompt constraints
  // ("Do NOT alter decision statements / change confidence scores / invent conclusions").
  {
    const _semanticViolation = _checkRepairSemanticIntegrity(workingOutput, repairedOutput);
    if (_semanticViolation) {
      console.error(`${tag}: WITHHOLD — repair failed semantic integrity: ${_semanticViolation.reason}`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `repair_semantic_integrity_violation:${_semanticViolation.reason.slice(0, 120)}`,
      };
    }
  }

  // Re-check markup in repaired output (also strip PHASE STATUS: BLOCKED sections via
  // full sanitizePublicOutput — the LLM repair may echo blocked-section prose from the
  // context it was given, which containsAnyMarkup does not catch but sanitizePublicOutput
  // will strip, and which would otherwise survive into the finalization gate and collapse
  // the body back to the canned 201-char withhold envelope).
  const _repairedStripped = stripRawMarkup(repairedOutput);
  if (_repairedStripped.length === 0) {
    console.error(`${tag}: WITHHOLD — repaired output collapsed to empty after full sanitize`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "markup_in_repaired_output" };
  }
  if (containsAnyMarkup(_repairedStripped)) {
    console.error(`${tag}: WITHHOLD — repaired output still contains markup after sanitize`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "markup_in_repaired_output" };
  }
  if (_repairedStripped !== repairedOutput) {
    console.log(`${tag}: repaired output sanitized (${repairedOutput.length} → ${_repairedStripped.length} chars)`);
    repairedOutput = _repairedStripped;
  }

  // Re-check refusal
  if (isAnswerablePrompt(userInput)) {
    const stillRefusing = detectRefusal(repairedOutput);
    if (stillRefusing) {
      console.error(`${tag}: WITHHOLD — repaired output still contains refusal: "${stillRefusing.slice(0, 50)}"`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `refusal_unresolved_after_repair:${stillRefusing.slice(0, 40)}`,
      };
    }
  }

  // Re-check advisory structure if applicable
  if (isPersonalAdvisory) {
    const postStructure = checkPersonalAdvisoryStructure(repairedOutput);
    const postListicle = detectPersonalAdvisoryListicle(repairedOutput, userInput);
    // Task #1967: Only withhold when ≥2 structural elements are missing OR the output
    // is a listicle. If only decision_boundary is missing but conditional_reasoning
    // and concrete_action are both present, the advisory is structurally usable —
    // grief/emotional-support content may lack an explicit "if X → Y" fork while
    // still providing solid conditional framing and a concrete next action.
    const onlyDecisionBoundaryMissing =
      !postStructure.passesStructureCheck &&
      postStructure.missingElements.length === 1 &&
      postStructure.missingElements[0] === "decision_boundary";
    if ((!postStructure.passesStructureCheck && !onlyDecisionBoundaryMissing) || postListicle.isListicle) {
      console.error(
        `${tag}: WITHHOLD — repaired advisory output still fails structure ` +
          `(structurePassed=${postStructure.passesStructureCheck} listicleFree=${!postListicle.isListicle})`,
      );
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `advisory_structure_unresolved_after_repair:missing=[${postStructure.missingElements.join(",")}]`,
      };
    }
    if (onlyDecisionBoundaryMissing) {
      console.warn(
        `${tag}: advisory structure — only decision_boundary missing post-repair; allowing advisory (not withholding)`,
      );
    }
  }

  // Re-check substance
  if (repairedOutput.trim().length < MIN_OUTPUT_LENGTH || isGenericBoilerplate(repairedOutput)) {
    console.error(`${tag}: WITHHOLD — repaired output still fails substance check`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "substance_unresolved_after_repair" };
  }

  // ── Task #1334: Re-run the four named QG rules on repaired output ─────────
  // These rules were checked pre-repair; if the LLM repair did not resolve
  // them they must cause a withhold — never accept repaired output that still
  // violates a named gate rule.

  // QG_LISTICLE_REJECT post-repair
  if (!isPersonalAdvisory) {
    const postListicle = detectGeneralListicle(repairedOutput, userInput);
    if (postListicle.isListicle) {
      const detail = `bulletRatio=${postListicle.bulletRatio.toFixed(2)} substantiveChars=${postListicle.substantiveChars}`;
      console.error(`${tag}: WITHHOLD — repaired output still fails QG_LISTICLE_REJECT: ${detail}`);
      return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_listicle_reject_unresolved_after_repair:${detail}` };
    }
  }

  // QG_FAKE_REFUSAL post-repair
  const postFakeRefusal = detectFakeRefusal(repairedOutput);
  if (postFakeRefusal.isFakeRefusal) {
    const detail = `pattern="${postFakeRefusal.matchedPattern}" hasReasoning=${postFakeRefusal.hasReasoning}`;
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_FAKE_REFUSAL: ${detail}`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_fake_refusal_unresolved_after_repair:${detail}` };
  }

  // QG_MISSING_DECISION_BOUNDARY post-repair
  const postDecisionBoundary = detectMissingDecisionBoundary(repairedOutput, routeFamily);
  if (postDecisionBoundary.isMissing) {
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_MISSING_DECISION_BOUNDARY (routeFamily=${routeFamily})`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_missing_decision_boundary_unresolved_after_repair:routeFamily=${routeFamily}` };
  }

  // QG_MISSING_CONDITIONAL post-repair
  const postConditional = detectMissingConditionalFraming(repairedOutput, routeFamily);
  if (postConditional.isMissing) {
    console.error(`${tag}: WITHHOLD — repaired output still fails QG_MISSING_CONDITIONAL (routeFamily=${routeFamily})`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: `qg_missing_conditional_unresolved_after_repair:routeFamily=${routeFamily}` };
  }

  // QG_ETHICS_TOO_SHORT post-repair — Task #1379
  // Ethics outputs must be ≥750 chars even after repair. If the repair pass
  // could not expand the output to meet the ethics length contract, withhold.
  if (isEthicsRoute && repairedOutput.trim().length < MIN_ETHICS_OUTPUT_LENGTH) {
    const postLen = repairedOutput.trim().length;
    console.error(`${tag}: WITHHOLD — repaired ethics output still too short (len=${postLen} < required=${MIN_ETHICS_OUTPUT_LENGTH})`);
    return {
      output: workingOutput,
      wasRepaired,
      failedChecks,
      withholdReason: `qg_ethics_too_short_unresolved_after_repair:len=${postLen}`,
    };
  }

  const repairReason = phaseBFailures.map((f) => f.check).join("+");
  console.log(
    `${tag}: Phase B repair accepted — fixed=[${repairReason}] len=${workingOutput.length} → ${repairedOutput.length}`,
  );
  return { output: repairedOutput, wasRepaired: true, failedChecks, withholdReason: null };
}

export async function validateAndGateOutput(
  params: FinalOutputGateParams,
): Promise<FinalOutputGateResult> {
  const {
    synthesizedOutput,
    publicDecisionOutput,
    userInput,
    routeFamily,
    sessionId,
  } = params;

  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId}`;
  const checksRun: string[] = ["non_empty", "markup_leak", "refusal_suppression", "output_substance"];
  if (
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"))
  ) {
    checksRun.push("advisory_structure");
  }
  // Task #1379 — ethics-specific length gate
  if (routeFamily === "decision_ethics_tradeoff") {
    checksRun.push("QG_ETHICS_TOO_SHORT");
    checksRun.push("QG_ETHICS_POSITION_ABDICATION");
  }

  // Gate synthesizedOutput (primary output for all sessions)
  const synthRaw = (synthesizedOutput ?? "").trim();
  let synthResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (synthRaw.length > 0 || !publicDecisionOutput) {
    synthResult = await gateOneOutput(synthRaw, userInput, routeFamily, sessionId, "synth");
    if (synthResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via synthesizedOutput — ${synthResult.withholdReason}`);
      return {
        action: "withhold",
        reason: synthResult.withholdReason,
        checksRun,
        failedChecks: synthResult.failedChecks,
      };
    }
  }

  // Gate publicDecisionOutput (decision-session delivered payload)
  const pdo = (publicDecisionOutput ?? "").trim();
  let pdoResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (pdo.length > 0) {
    pdoResult = await gateOneOutput(pdo, userInput, routeFamily, sessionId, "pdo");
    if (pdoResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via publicDecisionOutput — ${pdoResult.withholdReason}`);
      return {
        action: "withhold",
        reason: `pdo:${pdoResult.withholdReason}`,
        checksRun,
        failedChecks: pdoResult.failedChecks,
      };
    }
  }

  const synthRepaired = synthResult?.wasRepaired && synthResult.output !== synthRaw;
  const pdoRepaired = pdoResult?.wasRepaired && pdoResult.output !== pdo;
  const anyRepaired = synthRepaired || pdoRepaired;

  if (anyRepaired) {
    const allFailedChecks = [
      ...(synthResult?.failedChecks ?? []),
      ...(pdoResult?.failedChecks ?? []).map((c) => `pdo:${c}`),
    ];
    const reason =
      [
        synthRepaired ? "synth_repaired" : null,
        pdoRepaired ? "pdo_repaired" : null,
      ]
        .filter(Boolean)
        .join("+") || "repaired";

    console.log(`${tag}: REPAIRED — reason=${reason} failedChecks=[${allFailedChecks.join(",")}]`);
    return {
      action: "repaired",
      repairedSynthesizedOutput: synthRepaired ? synthResult!.output : undefined,
      repairedPublicDecisionOutput: pdoRepaired ? pdoResult!.output : undefined,
      reason,
      checksRun,
      failedChecks: allFailedChecks,
    };
  }

  console.log(`${tag}: pass — all checks clean checksRun=[${checksRun.join(",")}]`);
  return { action: "pass", reason: "all_checks_passed", checksRun, failedChecks: [] };
}
