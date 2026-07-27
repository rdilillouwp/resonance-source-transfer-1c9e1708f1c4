// ═══════════════════════════════════════════════════════════════════════════
// FINAL LANGUAGE SHARPENING — Task #741
//
// Deterministic post-synthesis sharpening pass. Runs AFTER synthesis,
// structure validation, and block repair, but BEFORE persistence/delivery.
//
// Goal: rewrite institutional / committee / filler phrasing into direct,
// decisive prose. Enforce decisive recommendation, dominant-driver naming,
// and a non-obvious "what most people get wrong" insight signal. Never
// invents facts, never reverses the decision — all rewrites are deterministic
// regex substitutions logically entailed by the source text.
//
// Disable via env: DISABLE_FINAL_LANGUAGE_SHARPENING=1 (used in tests).
// ═══════════════════════════════════════════════════════════════════════════

import { getCoreFieldLabels } from "../../../shared/route-shell-labels";
import type { SynthesisRouteFamily } from "../../../shared/synthesis-failure";
import { resolveRouteProfilePrecedence } from "./phase-classification";

export type SharpeningRouteFamily =
  | "decision"
  | "ethics_tradeoff"
  | "structured_uncertainty"
  | "philosophical"
  | "personal_advisory"
  | "general";

export interface SharpeningSelfCheck {
  decisiveRecommendationPresent: boolean;
  decisiveRecommendationFrontLoaded: boolean;
  dominantDriverNamed: boolean;
  insightPresent: boolean;
  institutionalDensity: number;
  fillerDensity: number;
  concreteNextMovePresent: boolean;
  evidenceToChangeViewPresent: boolean;
  strongestDistinctionPresent: boolean;
  institutionalAboveThreshold: boolean;
  fillerAboveThreshold: boolean;
  passed: boolean;
  failureReasons: string[];
  // Task #2428 — diagnostic flag: true when the text still contains internal
  // scaffold markers (e.g. "Structured Analytical Package", "Session Closure").
  // This is NON-BLOCKING — rejection happens upstream in the resolver
  // (detectScaffoldLeak gate). This field is for observability only.
  scaffoldLeakDetected: boolean;
}

export interface SharpeningDiagnostics {
  applied: boolean;
  routeFamily: SharpeningRouteFamily;
  triggeredRules: string[];
  weakPhraseMatches: string[];
  rewriteCount: number;
  retryAttempted: boolean;
  finalSelfCheck: SharpeningSelfCheck;
  initialSelfCheck: SharpeningSelfCheck;
  failedHard: boolean;
  reverted: boolean;
}

export interface SharpeningResult {
  output: string;
  diagnostics: SharpeningDiagnostics;
}

// ──────────────────────────────────────────────────────────────────────────
// Phrase tables. Each rewrite is a deterministic, semantically conservative
// substitution. New facts, new thresholds, and decision reversals are NEVER
// introduced — only phrasing is normalized.
// ──────────────────────────────────────────────────────────────────────────

interface RewriteRule {
  id: string;
  pattern: RegExp;
  replacement: string;
}

// Institutional / committee / policy-memo phrasing.
//
// Two-tier strategy:
// (1) Conservative word-level rewrites that produce clean, grammatical prose
//     (these are the only ones applied via splice-replace). Each is hand-
//     verified to leave the surrounding sentence valid.
// (2) Dangerous "preamble" rewrites that would mangle grammar are NOT in this
//     list — they're handled below by `WEAK_PREAMBLE_SENTENCE_PATTERNS` which
//     drops the entire sentence rather than splicing mid-clause.
export const INSTITUTIONAL_PHRASE_REWRITES: RewriteRule[] = [
  // Standard idiom compressions — well-known to produce valid grammar.
  { id: "due_to_the_fact_that", pattern: /\bdue\s+to\s+the\s+fact\s+that\s+/gi, replacement: "because " },
  { id: "in_light_of_the_fact", pattern: /\bin\s+light\s+of\s+the\s+fact\s+that\s+/gi, replacement: "because " },
  { id: "for_the_purpose_of", pattern: /\bfor\s+the\s+purpose\s+of\s+/gi, replacement: "to " },
  { id: "in_order_to", pattern: /\bin\s+order\s+to\s+/gi, replacement: "to " },
  { id: "in_an_effort_to", pattern: /\bin\s+an\s+effort\s+to\s+/gi, replacement: "to " },
  { id: "in_the_interest_of", pattern: /\bin\s+the\s+(best\s+)?interest\s+of\s+/gi, replacement: "to protect " },
  { id: "the_overarching_consideration", pattern: /\bthe\s+overarching\s+(consideration|principle|concern|factor)\s+(here\s+)?is\s+/gi, replacement: "the dominant driver is " },
];

// Sentence-level weak-preamble drops. If a sentence STARTS with one of these
// (after optional leading punctuation/whitespace), the entire sentence is
// removed — we will not splice mid-clause and risk producing ungrammatical
// output. This is safer than the previous mid-sentence regex substitutions.
export const WEAK_PREAMBLE_SENTENCE_PATTERNS: { id: string; pattern: RegExp }[] = [
  { id: "drop_aligning_with_principle", pattern: /^\s*aligning\s+with\s+the\s+principle\s+of\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_in_alignment_with", pattern: /^\s*in\s+alignment\s+with\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_in_accordance_with", pattern: /^\s*in\s+accordance\s+with\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_in_keeping_with", pattern: /^\s*in\s+keeping\s+with\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_consistent_with_principle", pattern: /^\s*consistent\s+with\s+the\s+(principle|principles|standard|standards|framework|frameworks|values?)\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_it_is_important_to_recognize", pattern: /^\s*it\s+is\s+(important|essential|critical|worth|necessary)\s+to\s+(recognize|acknowledge|note|consider|understand)\s+that\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_one_must_consider", pattern: /^\s*one\s+must\s+(consider|recognize|acknowledge|weigh|appreciate)\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_it_should_be_noted", pattern: /^\s*it\s+should\s+be\s+(noted|recognized|acknowledged|understood|emphasized)\s+that\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_it_is_worth_noting", pattern: /^\s*it\s+is\s+worth\s+noting\s+that\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_from_an_x_standpoint", pattern: /^\s*from\s+an?\s+(ethical|moral|principled|practical|strategic|holistic)\s+(standpoint|perspective|viewpoint|lens)[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_from_a_holistic_perspective", pattern: /^\s*from\s+a\s+holistic\s+perspective[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_balancing_considerations", pattern: /^\s*balancing\s+(the\s+)?(considerations|interests|factors|tradeoffs?|competing\s+(interests|considerations|factors|priorities))[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_navigating_tensions", pattern: /^\s*navigating\s+(the|these)\s+(tensions?|complexities|tradeoffs?|considerations)[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_weighing_competing", pattern: /^\s*weighing\s+(the\s+)?competing\s+(interests|considerations|factors|priorities)[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_with_due_consideration", pattern: /^\s*with\s+due\s+(consideration|regard)\s+(to|for)\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_with_careful_consideration", pattern: /^\s*with\s+careful\s+(consideration|deliberation|reflection)\s+(of|on)\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_given_the_complexity", pattern: /^\s*given\s+the\s+(complexity|complexities|nuances?|multifaceted\s+nature)\s+of\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_this_is_a_nuanced_issue", pattern: /^\s*(this|it)\s+is\s+a\s+(nuanced|complex|multifaceted|delicate)\s+(issue|matter|question|topic|situation)[^.!?]*[.!?]\s*/i },
  { id: "drop_while_recognizing", pattern: /^\s*while\s+(recognizing|acknowledging|noting|appreciating)\s+[^.!?,]*[.!?]\s*/i },
  { id: "drop_broadly_speaking", pattern: /^\s*(broadly|generally)\s+speaking[,]?\s+[^.!?]*[.!?]\s*/i },
  { id: "drop_only_you_can_decide", pattern: /^\s*(ultimately[,]?\s+)?only\s+you\s+can\s+(decide|know|determine)\s+[^.!?]*[.!?]\s*/i },
];

function dropWeakPreambleSentences(text: string, triggered: string[]): string {
  // Split into sentences, drop any matching a weak-preamble pattern.
  const sentences = text.split(/(?<=[.!?])(\s+)/);
  // sentences alternates [sentence, separator, sentence, separator, ...]
  const out: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const sentence = sentences[i] ?? "";
    const sep = sentences[i + 1] ?? "";
    let matched = false;
    for (const rule of WEAK_PREAMBLE_SENTENCE_PATTERNS) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(sentence + sep)) {
        if (!triggered.includes(rule.id)) triggered.push(rule.id);
        matched = true;
        break;
      }
    }
    if (!matched) {
      out.push(sentence);
      out.push(sep);
    }
  }
  return out.join("");
}

// Filler / padding patterns. Removed unconditionally (they add no information).
// Order matters — longer patterns first.
export const FILLER_PHRASE_PATTERNS: RewriteRule[] = [
  { id: "at_the_end_of_the_day", pattern: /\bat\s+the\s+end\s+of\s+the\s+day\b[,]?\s*/gi, replacement: "" },
  { id: "when_all_is_said_and_done", pattern: /\bwhen\s+all\s+is\s+said\s+and\s+done\b[,]?\s*/gi, replacement: "" },
  { id: "ultimately_filler", pattern: /\bultimately[,]?\s+/gi, replacement: "" },
  { id: "in_conclusion_filler", pattern: /\bin\s+conclusion\b[,]?\s*/gi, replacement: "" },
  { id: "to_summarize", pattern: /\bto\s+(summarize|sum\s+up|recap)\b[,]?\s*/gi, replacement: "" },
  { id: "as_previously_mentioned", pattern: /\bas\s+(previously\s+)?(mentioned|stated|noted|discussed)\b[,]?\s*/gi, replacement: "" },
  { id: "needless_to_say", pattern: /\bneedless\s+to\s+say\b[,]?\s*/gi, replacement: "" },
  { id: "it_goes_without_saying", pattern: /\bit\s+goes\s+without\s+saying\b[,]?\s*/gi, replacement: "" },
  { id: "all_things_considered", pattern: /\ball\s+things\s+considered\b[,]?\s*/gi, replacement: "" },
  { id: "that_being_said", pattern: /\bthat\s+(being|having\s+been)\s+said\b[,]?\s*/gi, replacement: "" },
  { id: "having_said_that", pattern: /\bhaving\s+said\s+that\b[,]?\s*/gi, replacement: "" },
  { id: "for_what_it_is_worth", pattern: /\bfor\s+what\s+it[''’]?s\s+worth\b[,]?\s*/gi, replacement: "" },
  { id: "in_my_opinion", pattern: /\bin\s+my\s+(humble\s+)?opinion\b[,]?\s*/gi, replacement: "" },
  { id: "to_be_perfectly_honest", pattern: /\bto\s+be\s+(perfectly\s+|completely\s+|totally\s+|brutally\s+)?honest\b[,]?\s*/gi, replacement: "" },
  { id: "there_are_pros_and_cons_filler", pattern: /\bthere\s+are\s+(both\s+)?pros\s+and\s+cons\b[,.]?\s*/gi, replacement: "" },
];

// Filler density detection (some patterns we count but do not auto-strip
// because they may be legitimately followed by a concrete recommendation).
const FILLER_COUNT_PATTERNS: RegExp[] = [
  /\b(ultimately|at\s+the\s+end\s+of\s+the\s+day)\b/gi,
  /\bthere\s+are\s+(pros\s+and\s+cons|tradeoffs|both\s+sides)\b/gi,
  /\bthis\s+is\s+a\s+nuanced\s+(issue|question|matter|topic)\b/gi,
  /\bonly\s+you\s+can\s+(decide|know|determine)\b/gi,
  /\bit\s+(really\s+)?depends\b/gi,
  /\b(generally|typically|usually)\s+speaking\b/gi,
];

const INSTITUTIONAL_COUNT_PATTERNS: RegExp[] = [
  /\baligning\s+with\s+the\s+principle\b/gi,
  /\bin\s+(alignment|accordance|keeping)\s+with\b/gi,
  /\bwhile\s+(recognizing|acknowledging|noting|appreciating)\b/gi,
  /\bit\s+is\s+(important|essential|critical|worth)\s+to\s+(recognize|acknowledge|note|consider)\b/gi,
  /\bone\s+must\s+(consider|recognize|acknowledge|weigh)\b/gi,
  /\bit\s+should\s+be\s+(noted|recognized|acknowledged|understood)\b/gi,
  /\bfrom\s+an?\s+(ethical|moral|principled|practical|strategic|holistic)\s+(standpoint|perspective)\b/gi,
  /\b(navigating|balancing|weighing)\s+(the\s+|these\s+)?(competing\s+)?(tensions?|interests|considerations|tradeoffs?)\b/gi,
  /\bgiven\s+the\s+(complexity|nuances?|multifaceted)\b/gi,
];

// Decisive recommendation signals — must appear early in the answer.
const DECISIVE_RECOMMENDATION_PATTERNS: RegExp[] = [
  /\b(do not|don'?t)\s+(take|accept|sign|proceed|do|sell|buy|quit|leave|wait|disclose|escalate|hire|fire|launch|ship)\b/i,
  /\byou\s+should\s+(not\s+)?(take|accept|reject|decline|do|sell|buy|quit|stay|leave|wait|disclose|escalate|hire|fire|launch|ship|proceed|act|choose|pick|go\s+with)\b/i,
  /\b(give|take|accept|decline|reject|recommend|choose|pick|go\s+with|opt\s+for|stay|leave|quit|wait|proceed|disclose|escalate|hire|fire|launch|ship)\s+(the|this|that|option|with)\b/i,
  /\bmy\s+(recommendation|call|read|advice)\s+is\b/i,
  /\bthe\s+(right|correct|better|stronger|clear|winning|best)\s+(call|choice|option|move|decision|answer|path)\s+is\b/i,
  /\b(option\s+[a-e])\s+(wins|is\s+the|is\s+clearly)/i,
  /\brecommend\s+(against\s+|not\s+)?(taking|accepting|signing|proceeding|doing|selling|buying|quitting|staying|disclosing|escalating|hiring|firing|launching|shipping|the|option\s+[a-e])/i,
  /\bbottom\s+line[:\s]+\w+/i,
  /\b(go|do not go|don'?t go)\s+(with|forward|ahead)\b/i,
  // Advisory directional lean patterns — personal_advisory_reflection outputs state a
  // best-current-judgment position rather than an imperative action verb.
  /\bI\s+lean\s+(toward|towards|to)\b/i,
  /\bthe\s+(clearest|most\s+useful|strongest|most\s+honest)\s+(read|path|direction|interpretation|advice)\s+(here\s+)?is\b/i,
  /\bmy\s+(read|lean|leaning|best[-\s]current[-\s]judgment)\s+(is|here)\b/i,
  /\bthe\s+(most\s+)?(direct|honest|useful)\s+(answer|path|direction)\s+(here\s+)?is\b/i,
  /\bwhat\s+(I\s+)?(see|think|read)\s+here\s+is\b/i,
  /\bthe\s+(clearest|best)\s+move\s+(here\s+)?is\b/i,
];

const DOMINANT_DRIVER_PATTERNS: RegExp[] = [
  /\bthe\s+dominant\s+(driver|factor|constraint|consideration)\b/i,
  /\bthe\s+(deciding|decisive|key|critical|primary|single\s+most\s+important)\s+(variable|factor|element|driver|consideration|reason)\b/i,
  /\bwhat\s+tips\s+this\s+is\b/i,
  /\bwhat\s+determines\s+this\s+is\b/i,
  /\bthis\s+(decision|call|choice)\s+comes\s+down\s+to\b/i,
  /\bthe\s+(real|fundamental|core|underlying)\s+(question|constraint|issue|driver)\s+is\b/i,
  /\bwhat\s+matters\s+most\s+(here\s+)?is\b/i,
  /\bthe\s+single\s+(most\s+important|biggest|key|critical)\s+(thing|factor|risk|driver)\b/i,
  // Canonical Core Read field acts as an explicit dominant-driver section
  /\bWHAT\s+MATTERS\s+MOST\b/,
];

const INSIGHT_SIGNALS: RegExp[] = [
  /\bwhat\s+most\s+(people|advisors?|analysts?|models?|founders?|executives?)\s+(miss|get\s+wrong|underestimate|overlook)\b/i,
  /\bcounter.?intuitive(ly)?\b/i,
  /\b(hidden|overlooked|underrated|underestimated|underweighted)\s+(risk|cost|factor|driver|assumption|leverage|downside|danger|trap|dynamic)\b/i,
  /\b(second.?order)\s+(effect|consequence|impact|risk|implication)\b/i,
  /\b(incentive\s+(mismatch|misalignment|trap)|perverse\s+incentive)\b/i,
  /\b(timing\s+(risk|trap|asymmetry))\b/i,
  /\b(structural\s+(asymmetry|mismatch|trap))\b/i,
  /\b(false\s+(tradeoff|dilemma|choice|comparison|framing|binary))\b/i,
  /\bthe\s+(real|actual|true|underlying)\s+(question|issue|problem|risk|driver|constraint)\s+(is|isn'?t|here\s+is)\b/i,
  /\bthe\s+(trap|paradox)\s+(is|here)\b/i,
  /\bwhat\s+(no\s+one|nobody)\s+(tells?|warns?|mentions?|says?)\b/i,
  /\b(asymmetric|asymmetry)\s+(risk|return|bet|downside|upside)\b/i,
  /\b(non.?obvious)\s+(insight|risk|factor|implication|consequence)\b/i,
  /\b(misframed|wrong\s+question|asking\s+the\s+wrong)\b/i,
  /\bevidence\s+that\s+would\s+(change|flip)\s+(my\s+|this\s+|the\s+)?view\b/i,
];

const CONCRETE_NEXT_MOVE_PATTERNS: RegExp[] = [
  /\bnext\s+(step|action|move)\b[:\s]/i,
  /\b(today|this\s+week|within\s+\d+\s+(day|week|hour)s?|by\s+(monday|tuesday|wednesday|thursday|friday|tomorrow|end\s+of))\b/i,
  /\bdo\s+this\s+(now|today|this\s+week|next)\b/i,
  /\bWHEN\s+THE\s+ANSWER\s+CHANGES\b/,
  /\b(call|email|message|schedule|book|file|submit|draft|send|review|sign|reject|escalate|disclose|negotiate|wait|hold|act)\s+(\w+\s+){0,4}(by|before|within|today|tomorrow|this\s+week|next\s+week)\b/i,
];

// ──────────────────────────────────────────────────────────────────────────
// Route family resolution.
// ──────────────────────────────────────────────────────────────────────────
// Task #2304: exhaustive, compiler-checked mapping for the 5 canonical
// `SynthesisRouteFamily` values (shared/synthesis-failure.ts — the single
// source of truth for the post-lock route-family vocabulary). This switch has
// no `default` fallthrough for known union members; if a 6th canonical family
// is ever added to `SynthesisRouteFamily` without updating this switch,
// `_exhaustiveCheck`'s `never` typing makes `npx tsc --noEmit` fail instead of
// silently defaulting to "general" enforcement. This only covers the 5
// canonical values — legacy, non-canonical `routeProfile` strings (e.g.
// "deep", "standard", partial/synonym variants) are handled separately by
// `resolveRouteFamily()` below via the pre-existing heuristic ladder, which is
// preserved for backward compatibility with those non-canonical inputs.
function mapCanonicalRouteFamily(family: SynthesisRouteFamily): SharpeningRouteFamily {
  switch (family) {
    case "decision_ethics_tradeoff":
      return "ethics_tradeoff";
    case "symbolic_creative_platform":
      return "philosophical";
    case "research_analysis_evidence":
      return "structured_uncertainty";
    case "diagnostic_software_architecture":
      return "decision";
    case "personal_advisory_reflection":
      return "personal_advisory";
    default: {
      const _exhaustiveCheck: never = family;
      return _exhaustiveCheck;
    }
  }
}

const CANONICAL_ROUTE_FAMILIES: ReadonlySet<string> = new Set<SynthesisRouteFamily>([
  "symbolic_creative_platform",
  "decision_ethics_tradeoff",
  "diagnostic_software_architecture",
  "research_analysis_evidence",
  "personal_advisory_reflection",
]);

export function resolveRouteFamily(routeProfile?: string | null): SharpeningRouteFamily {
  if (!routeProfile) return "general";
  // Task #2304: when the input is exactly one of the 5 canonical
  // SynthesisRouteFamily values (the authoritative post-lock vocabulary),
  // route it through the exhaustive, compiler-checked switch above instead of
  // the manual substring ladder.
  if (CANONICAL_ROUTE_FAMILIES.has(routeProfile)) {
    return mapCanonicalRouteFamily(routeProfile as SynthesisRouteFamily);
  }
  const lower = routeProfile.toLowerCase();
  if (lower === "decision_ethics_tradeoff" || lower.includes("ethics")) return "ethics_tradeoff";
  if (lower.includes("philosophical") || lower.includes("philosophy")) return "philosophical";
  if (lower.includes("structured_uncertainty") || lower.includes("uncertainty")) return "structured_uncertainty";
  if (lower.includes("decision") || lower === "deep" || lower === "standard") return "decision";
  if (lower === "personal_advisory_reflection" || lower.includes("personal_advisory")) return "personal_advisory";
  // Research/evidence and factual-retrieval routes map to structured_uncertainty — they require
  // evidence-to-change-view signals and are higher-stakes than "general".
  if (lower.includes("research_analysis") || lower.includes("factual_retrieval")) return "structured_uncertainty";
  // Comparative and diagnostic routes map to decision — they require a decisive recommendation
  // and a dominant driver, same enforcement profile as decision routes.
  if (lower.includes("comparative_analysis") || lower.includes("diagnostic_software")) return "decision";
  // Creative/symbolic routes map to philosophical — open-ended, requires strongest distinction.
  if (lower.includes("symbolic_creative") || lower.includes("creative_platform")) return "philosophical";
  // L-3 FIX (confirmed as the intentional contract by Task #2301): an
  // unrecognised route family must NOT silently fall through to "general"
  // with no visibility — doing so disables all quality-enforcement rules for
  // the output. Any new route family added to the synthesizer MUST also be
  // registered here. Warn loudly so the omission is visible in logs; return
  // "general" as a safe non-crashing fallback (the warning makes this
  // non-silent degradation, not invisible degradation).
  // DO NOT throw here — callers must continue to produce output, not crash.
  // See tests/unit/stop-ship-regression.test.ts "BUG-012 ... (fail-open, warned)".
  console.warn(
    `[FINAL-LANGUAGE-SHARPENING] Unregistered route family: "${routeProfile}". ` +
    `Add a mapping in resolveRouteFamily() or this route family will receive ` +
    `"general" enforcement (all quality gates disabled).`,
  );
  return "general";
}

function isHighStakesFamily(family: SharpeningRouteFamily): boolean {
  return family === "decision" || family === "ethics_tradeoff";
}

function isPersonalAdvisoryFamily(family: SharpeningRouteFamily): boolean {
  return family === "personal_advisory";
}

// Families that require an explicit "evidence that would change my view"
// signal in addition to the baseline self-check.
function requiresEvidenceToChangeView(family: SharpeningRouteFamily): boolean {
  return family === "structured_uncertainty" || family === "philosophical";
}

// Families that require a clearly-stated strongest distinction (the load-
// bearing comparison or contrast that drives the take).
function requiresStrongestDistinction(family: SharpeningRouteFamily): boolean {
  return family === "philosophical";
}

// "Evidence that would change my view" signals.
const EVIDENCE_TO_CHANGE_VIEW_PATTERNS: RegExp[] = [
  /\bevidence\s+that\s+would\s+(change|flip|reverse|update)\s+(my\s+|this\s+|the\s+)?(view|read|take|conclusion|answer)\b/i,
  /\bwhat\s+would\s+(change|flip|reverse|update)\s+(my\s+|this\s+|the\s+)?(view|read|take|conclusion|answer|decision|call)\b/i,
  /\bWHEN\s+THE\s+ANSWER\s+CHANGES\b/,
  /\b(would|will)\s+(reverse|flip|change)\s+(this|the|my)\s+(conclusion|view|call|answer|recommendation)\b/i,
  /\bif\s+\w+\s+(turns out|proves|is shown|is demonstrated|emerges)\s+(to be|that)\b/i,
];

// Strongest-distinction signals (the load-bearing contrast).
const STRONGEST_DISTINCTION_PATTERNS: RegExp[] = [
  /\bthe\s+(load.?bearing|strongest|sharpest|key|critical)\s+(distinction|contrast|difference|tension)\b/i,
  /\bthe\s+(real|actual|true)\s+distinction\s+(here\s+)?is\b/i,
  /\b(distinguishes?|separates?)\s+\w+\s+from\s+\w+\b/i,
  /\bthe\s+meaningful\s+(difference|contrast)\s+is\b/i,
];

// ──────────────────────────────────────────────────────────────────────────
// Working area — only operate on prose between/after canonical block markers.
// We never modify <!-- BLOCK_* --> markers themselves; only their inner text.
// ──────────────────────────────────────────────────────────────────────────
const BLOCK_MARKER_RE = /(<!--\s*\/?\s*BLOCK_[A-Z_]+\s*-->)/g;

function rewriteOutsideMarkers(text: string, fn: (segment: string) => string): string {
  // Split on block markers; rewrite only the in-between segments.
  const parts = text.split(BLOCK_MARKER_RE);
  return parts
    .map(part => (BLOCK_MARKER_RE.test(part) ? part : fn(part)))
    .join("");
}

function applyRewrites(text: string, rules: RewriteRule[], triggered: string[]): { text: string; count: number } {
  let working = text;
  let count = 0;
  for (const rule of rules) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(working)) {
      const before = working;
      working = working.replace(rule.pattern, rule.replacement);
      if (working !== before) {
        triggered.push(rule.id);
        count++;
      }
    }
  }
  return { text: working, count };
}

function tidyWhitespace(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    // Normalize stray ", ," / " ," sequences left by removed phrases
    .replace(/\s+,/g, ",")
    .replace(/,\s*,/g, ",")
    .replace(/\s+\./g, ".")
    .replace(/\.\s*\./g, ".")
    // Fix sentence start after stripped phrase: capitalize at start-of-text,
    // after sentence-terminator+whitespace, or after a blank line. We
    // intentionally skip lone `\n` to avoid mis-capitalizing wrapped prose.
    .replace(/(^|[.!?]\s+|\n\n+\s*)([a-z])/g, (_m, pre, ch) => pre + ch.toUpperCase());
}

// ──────────────────────────────────────────────────────────────────────────
// Self-check.
// ──────────────────────────────────────────────────────────────────────────
function countMatches(text: string, patterns: RegExp[]): number {
  let n = 0;
  for (const p of patterns) {
    p.lastIndex = 0;
    const m = text.match(p);
    if (m) n += m.length;
  }
  return n;
}

function anyMatch(text: string, patterns: RegExp[]): boolean {
  for (const p of patterns) {
    p.lastIndex = 0;
    if (p.test(text)) return true;
  }
  return false;
}

function extractCoreRead(text: string): string {
  const m = text.match(/<!--\s*BLOCK_CORE_READ\s*-->([\s\S]*?)<!--\s*\/BLOCK_CORE_READ\s*-->/);
  return m ? m[1] : text.slice(0, 1500);
}

function isGenericInsight(text: string): boolean {
  // Reject "many factors / complex issue / people may disagree" patterns as
  // insight. These are committee tone, not a real non-obvious insight.
  const generic = [
    /\bmany\s+factors\b/i,
    /\bcomplex\s+(issue|topic|matter)\b/i,
    /\bpeople\s+may\s+disagree\b/i,
    /\bopinions\s+(vary|differ)\b/i,
    /\beveryone\s+is\s+different\b/i,
    /\bit\s+depends\s+on\s+the\s+person\b/i,
  ];
  return generic.some(p => p.test(text));
}

export function runSelfCheck(
  text: string,
  family: SharpeningRouteFamily,
  domainSubtype?: string | null,
): SharpeningSelfCheck {
  const coreRead = extractCoreRead(text);
  const head800 = text.slice(0, 800);
  const decisiveInCore = anyMatch(coreRead, DECISIVE_RECOMMENDATION_PATTERNS);
  const decisiveInHead = anyMatch(head800, DECISIVE_RECOMMENDATION_PATTERNS);
  const decisive = decisiveInCore || decisiveInHead;
  const decisiveFront = anyMatch(text.slice(0, 400), DECISIVE_RECOMMENDATION_PATTERNS);
  const driver = anyMatch(text, DOMINANT_DRIVER_PATTERNS);
  const insightRaw = anyMatch(text, INSIGHT_SIGNALS);
  const insight = insightRaw && !isGenericInsight(text);
  const concreteNext = anyMatch(text, CONCRETE_NEXT_MOVE_PATTERNS);
  const evidenceToChange = anyMatch(text, EVIDENCE_TO_CHANGE_VIEW_PATTERNS);
  const strongestDistinction = anyMatch(text, STRONGEST_DISTINCTION_PATTERNS);

  // Density per ~1000 characters of body text.
  const bodyLen = Math.max(text.length, 500);
  const denomKilo = bodyLen / 1000;
  const institutionalCount = countMatches(text, INSTITUTIONAL_COUNT_PATTERNS);
  const fillerCount = countMatches(text, FILLER_COUNT_PATTERNS);
  const institutionalDensity = institutionalCount / denomKilo;
  const fillerDensity = fillerCount / denomKilo;

  // Thresholds tuned to be generous: a single residual instance per 1000 chars
  // is acceptable noise; more than that is committee-tone bleed.
  const INSTITUTIONAL_MAX = 1.2;
  const FILLER_MAX = 1.5;
  const institutionalAboveThreshold = institutionalDensity > INSTITUTIONAL_MAX;
  const fillerAboveThreshold = fillerDensity > FILLER_MAX;

  const failureReasons: string[] = [];
  const personalAdvisory = isPersonalAdvisoryFamily(family);
  // P2: grief/loss outputs are contemplative by nature — decisive directive
  // language, a front-loaded recommendation, and a concrete next-move are
  // contraindicated. Gate all three requirements off for grief_loss domain.
  const isGriefLoss = personalAdvisory && domainSubtype === "grief_loss";
  const requireDecisive = (isHighStakesFamily(family) || personalAdvisory) && !isGriefLoss;
  const requireDriver = isHighStakesFamily(family);
  const requireInsight = isHighStakesFamily(family) || personalAdvisory;
  const requireNextMove = (family === "decision" || personalAdvisory) && !isGriefLoss;
  const requireFrontLoaded = (isHighStakesFamily(family) || personalAdvisory) && !isGriefLoss;
  const requireEvidence = requiresEvidenceToChangeView(family) || isHighStakesFamily(family);
  const requireStrongest = requiresStrongestDistinction(family);

  if (requireDecisive && !decisive) failureReasons.push("missing_decisive_recommendation");
  if (requireFrontLoaded && decisive && !decisiveFront) failureReasons.push("decisive_recommendation_not_front_loaded");
  if (requireDriver && !driver) failureReasons.push("missing_dominant_driver");
  if (requireInsight && !insight) failureReasons.push("missing_non_obvious_insight");
  if (requireNextMove && !concreteNext) failureReasons.push("missing_concrete_next_move");
  if (requireEvidence && !evidenceToChange) failureReasons.push("missing_evidence_to_change_view");
  if (requireStrongest && !strongestDistinction) failureReasons.push("missing_strongest_distinction");
  if (institutionalAboveThreshold) failureReasons.push("institutional_density_above_threshold");
  if (fillerAboveThreshold) failureReasons.push("filler_density_above_threshold");

  // Task #2428 — Scaffold-leak diagnostic (non-blocking). Duplicates the key
  // strings from SCAFFOLD_LEAK_STRINGS in final-answer-resolver.ts. Blocking
  // rejection happens upstream in the resolver; this flag is observability only.
  // Source-of-truth: SCAFFOLD_LEAK_STRINGS in server/lib/runtime/final-answer-resolver.ts
  const SCAFFOLD_LEAK_DIAGNOSTIC_STRINGS: readonly string[] = [
    "Final Delivery: Structured Analytical Package",
    "Final Delivery: Structured Analysis Package",
    "Structured Analytical Package",
    "Structured Analysis Package",
    "Analysis by Category",
    "Completion Status",
    "Scope of Analysis",
    "Session Closure",
    "Completion Percentage",
    "No open threads remain",
    "Session can be closed",
  ];
  const lowerText = text.toLowerCase();
  const scaffoldLeakDetected = SCAFFOLD_LEAK_DIAGNOSTIC_STRINGS.some(s =>
    lowerText.includes(s.toLowerCase()),
  );

  return {
    decisiveRecommendationPresent: decisive,
    decisiveRecommendationFrontLoaded: decisiveFront,
    dominantDriverNamed: driver,
    insightPresent: insight,
    concreteNextMovePresent: concreteNext,
    evidenceToChangeViewPresent: evidenceToChange,
    strongestDistinctionPresent: strongestDistinction,
    institutionalDensity,
    fillerDensity,
    institutionalAboveThreshold,
    fillerAboveThreshold,
    passed: failureReasons.length === 0,
    failureReasons,
    scaffoldLeakDetected,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Should-skip heuristics.
// ──────────────────────────────────────────────────────────────────────────
function shouldSkipSharpening(
  text: string,
  family: SharpeningRouteFamily,
): { skip: boolean; reason?: string } {
  if (!text || typeof text !== "string") return { skip: true, reason: "no_text" };
  // Short factual answers — leave alone.
  if (text.trim().length < 200) return { skip: true, reason: "too_short" };
  if (family === "general") {
    // Lighter pass for general family — only run if filler is detectable.
    const filler = countMatches(text, FILLER_COUNT_PATTERNS);
    const inst = countMatches(text, INSTITUTIONAL_COUNT_PATTERNS);
    if (filler === 0 && inst === 0) return { skip: true, reason: "general_no_signal" };
  }
  return { skip: false };
}

// ──────────────────────────────────────────────────────────────────────────
// Deterministic targeted injection.
//
// When the self-check finds a missing required signal, these functions
// re-frame existing content so that the signal becomes detectable. They
// NEVER introduce new claims, thresholds, or recommendations — they only
// add structural prefixes/labels around sentences already present in the
// body. If no source sentence can be found, the function is a no-op and
// the self-check continues to fail (which is then logged as
// FINAL_LANGUAGE_SHARPENING_FAILED).
// ──────────────────────────────────────────────────────────────────────────

const IMPERATIVE_VERB_HEAD =
  /\b(do not|don'?t|accept|decline|reject|reject the|take|stay|leave|quit|wait|proceed|disclose|escalate|hire|fire|launch|ship|sell|buy|invest|divest|sign|negotiate|hold|act|go with|opt for|choose)\b/i;

// Lean-head: advisory directional lean phrasing used by personal_advisory_reflection
// outputs. Distinct from IMPERATIVE_VERB_HEAD (action verbs) — lean sentences state
// a best-current-judgment position rather than an imperative.
const ADVISORY_LEAN_HEAD =
  /\b(I\s+lean\s+(toward|towards|to)|my\s+(read|lean|leaning)\s+(is|here)|the\s+(clearest|most\s+useful|strongest|most\s+honest)\s+(read|path|direction|interpretation|advice)\s+(here\s+)?is|the\s+(most\s+)?(direct|honest|useful)\s+(answer|path|direction)\s+(here\s+)?is|what\s+(I\s+)?(see|think|read)\s+here\s+is|the\s+(clearest|best)\s+move\s+(here\s+)?is)\b/i;

function findFirstSentence(text: string, predicate: (s: string) => boolean): string | null {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 8 && s.length < 350);
  for (const s of sentences) {
    if (predicate(s)) return s;
  }
  return null;
}

function findInsideBlock(text: string, blockName: string): string {
  const re = new RegExp(`<!--\\s*BLOCK_${blockName}\\s*-->([\\s\\S]*?)<!--\\s*\\/BLOCK_${blockName}\\s*-->`);
  const m = text.match(re);
  return m ? m[1] : "";
}

function replaceInsideBlock(text: string, blockName: string, mutator: (inner: string) => string): string {
  const re = new RegExp(`(<!--\\s*BLOCK_${blockName}\\s*-->)([\\s\\S]*?)(<!--\\s*\\/BLOCK_${blockName}\\s*-->)`);
  return text.replace(re, (_m, open, inner, close) => `${open}\n${mutator(inner.trim())}\n${close}`);
}

// Front-loads a decisive recommendation already present in the body into
// BLOCK_CORE_READ as a field1-label line, if no front-loaded recommendation
// already exists. Uses route-specific field1 label (Task #1775).
function injectFrontLoadedRecommendation(text: string, triggered: string[], routeFamily: string = ""): string {
  if (anyMatch(text.slice(0, 400), DECISIVE_RECOMMENDATION_PATTERNS)) return text;
  // For personal_advisory_reflection outputs: also search for advisory lean sentences
  // (e.g. "I lean toward X") which are the expected directional form for this route.
  const isAdvisoryRoute =
    routeFamily === "personal_advisory_reflection" || routeFamily.includes("personal_advisory");
  const headPredicate = isAdvisoryRoute
    ? (s: string) => IMPERATIVE_VERB_HEAD.test(s) || ADVISORY_LEAN_HEAD.test(s)
    : (s: string) => IMPERATIVE_VERB_HEAD.test(s);
  const candidate =
    findFirstSentence(findInsideBlock(text, "FULL_ANALYSIS"), headPredicate) ||
    findFirstSentence(findInsideBlock(text, "CORE_READ"), headPredicate) ||
    findFirstSentence(text, headPredicate);
  if (!candidate) return text;
  const field1Label = getCoreFieldLabels(routeFamily).field1;
  const field1Rx = new RegExp("^" + field1Label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  if (/<!--\s*BLOCK_CORE_READ\s*-->/.test(text)) {
    const updated = replaceInsideBlock(text, "CORE_READ", inner => {
      if (field1Rx.test(inner)) return inner;
      return `${field1Label}: ${candidate}\n\n${inner}`;
    });
    if (updated !== text) {
      triggered.push("inject_front_loaded_recommendation");
      return updated;
    }
  }
  return text;
}

// Adds an explicit "the dominant driver here is: <existing clause>" line if
// no dominant-driver signal is present. Source clause is extracted from
// existing causal phrasing ("because X", "the key factor is X") in BLOCK_CORE_READ
// or BLOCK_FULL_ANALYSIS.
function injectDominantDriver(text: string, triggered: string[]): string {
  if (anyMatch(text, DOMINANT_DRIVER_PATTERNS)) return text;
  const causalRe = /\b(?:because|since|driven by|primarily because)\s+([^.!?\n]{15,200}[.!?])/i;
  const fullAnalysis = findInsideBlock(text, "FULL_ANALYSIS");
  const coreRead = findInsideBlock(text, "CORE_READ");
  const sourceText = fullAnalysis + "\n" + coreRead + "\n" + text;
  const m = sourceText.match(causalRe);
  if (!m || !m[1]) return text;
  const clause = m[1].replace(/[.!?]\s*$/, "").trim();
  if (clause.length < 12) return text;
  if (/<!--\s*BLOCK_CORE_READ\s*-->/.test(text)) {
    const updated = replaceInsideBlock(text, "CORE_READ", inner => {
      return `${inner}\n\nThe dominant driver here is: ${clause}.`;
    });
    if (updated !== text) {
      triggered.push("inject_dominant_driver");
      return updated;
    }
  }
  return text;
}

// Adds a "What most people miss: <existing sentence>" prefix to a substantive
// sentence already present in BLOCK_DEEP_VIEW (preferred) or BLOCK_FULL_ANALYSIS.
//
// Source-grounding rules (Task #2372):
//   BLOCK_DEEP_VIEW — trusted by architecture as the designated non-obvious-
//     insight location; any substantive sentence (≥60 chars, not "bottom line")
//     is accepted as a valid insight source.
//   BLOCK_FULL_ANALYSIS — requires the candidate sentence to match at least one
//     INSIGHT_SIGNALS pattern; arbitrary analysis sentences must not be
//     mislabelled as counter-intuitive insights.
// If no grounded candidate exists, the function is a no-op and the self-check
// continues to report missing_non_obvious_insight (logged as FAIL downstream).
function injectInsight(text: string, triggered: string[]): string {
  if (anyMatch(text, INSIGHT_SIGNALS) && !isGenericInsight(text)) return text;
  const sources = [findInsideBlock(text, "DEEP_VIEW"), findInsideBlock(text, "FULL_ANALYSIS")];
  for (let srcIdx = 0; srcIdx < sources.length; srcIdx++) {
    const src = sources[srcIdx];
    const isDeepView = srcIdx === 0;
    // DEEP_VIEW: trusted location — any substantive sentence qualifies.
    // FULL_ANALYSIS: must contain an INSIGHT_SIGNALS keyword match.
    const candidatePredicate = isDeepView
      ? (s: string) => s.length >= 60 && !/^bottom line/i.test(s)
      : (s: string) => s.length >= 60 && !/^bottom line/i.test(s) && anyMatch(s, INSIGHT_SIGNALS);
    const candidate = findFirstSentence(src, candidatePredicate);
    if (candidate) {
      const blockName = isDeepView ? "DEEP_VIEW" : "FULL_ANALYSIS";
      if (!new RegExp(`<!--\\s*BLOCK_${blockName}\\s*-->`).test(text)) continue;
      const updated = replaceInsideBlock(text, blockName, inner => {
        if (/what most (people|advisors?|founders?) (miss|get wrong)/i.test(inner)) return inner;
        return `What most people miss: ${candidate}\n\n${inner}`;
      });
      if (updated !== text) {
        triggered.push("inject_insight");
        return updated;
      }
    }
  }
  return text;
}

// Enforces exactly one "what most people miss / non-obvious insight" sentence.
// De-duplicates when multiple insight labels are detected; leaves the text
// unchanged when exactly zero or one label is present. Never adds a new label
// when none was derived — that is the exclusive responsibility of injectInsight.
function enforceExactOneInsight(text: string, triggered: string[]): string {
  const labelRe = /\bwhat\s+most\s+(people|advisors?|analysts?|founders?|executives?|models?)\s+(miss|get\s+wrong|underestimate|overlook)\s*[:\-—]?\s*/gi;
  const matches: { start: number; end: number; raw: string }[] = [];
  let m: RegExpExecArray | null;
  labelRe.lastIndex = 0;
  while ((m = labelRe.exec(text)) !== null) {
    matches.push({ start: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  if (matches.length <= 1) return text;
  // Keep first label, strip the rest. Walk back-to-front so indices stay valid.
  let result = text;
  for (let i = matches.length - 1; i >= 1; i--) {
    const { start, end } = matches[i];
    result = result.slice(0, start) + result.slice(end);
  }
  if (result !== text && !triggered.includes("enforce_exact_one_insight")) {
    triggered.push("enforce_exact_one_insight");
  }
  return result;
}

// Adds a "The load-bearing distinction here is: <existing clause>" line for
// philosophical routes when no strongest-distinction signal is present.
// Source clause is extracted from existing contrast phrasing
// ("X versus Y", "the difference between X and Y") in any block.
function injectStrongestDistinction(text: string, triggered: string[]): string {
  if (anyMatch(text, STRONGEST_DISTINCTION_PATTERNS)) return text;
  const contrastPatterns: RegExp[] = [
    /\b(?:the\s+)?(?:real|actual|true)?\s*(?:difference|tension|contrast|tradeoff)\s+between\s+([^.!?]{15,300}[.!?])/i,
    /\b([^.!?]{10,150}\s+versus\s+[^.!?]{5,150})[.!?]/i,
    /\b([^.!?]{10,150}\s+vs\.?\s+[^.!?]{5,150})[.!?]/i,
  ];
  let clause: string | null = null;
  for (const p of contrastPatterns) {
    p.lastIndex = 0;
    const m = text.match(p);
    if (m && m[1]) {
      clause = m[1].replace(/[.!?]\s*$/, "").trim();
      if (clause.length >= 12) break;
      clause = null;
    }
  }
  if (!clause) return text;
  const targetBlock = /<!--\s*BLOCK_DEEP_VIEW\s*-->/.test(text)
    ? "DEEP_VIEW"
    : /<!--\s*BLOCK_CORE_READ\s*-->/.test(text)
    ? "CORE_READ"
    : null;
  if (!targetBlock) return text;
  const updated = replaceInsideBlock(text, targetBlock, inner =>
    `${inner}\n\nThe load-bearing distinction here is: ${clause}.`,
  );
  if (updated !== text) {
    triggered.push("inject_strongest_distinction");
    return updated;
  }
  return text;
}

// Adds an "Evidence that would change this view: <existing condition>" line
// when the family requires it and no signal is detected. Sources from
// existing conditional phrasing ("if X happens", "should X turn out") in
// any block.
function injectEvidenceToChangeView(text: string, triggered: string[]): string {
  if (anyMatch(text, EVIDENCE_TO_CHANGE_VIEW_PATTERNS)) return text;
  // Require sentence-initial "If <subject> ..." conditional — avoids matching
  // mid-sentence "you should X" or "if needed" fragments which produce
  // ungrammatical injections.
  // Sentence terminator must be followed by whitespace or end-of-string —
  // avoids matching mid-decimal periods like "0.6%".
  const SENT_END = `(?:\\.(?=\\s|$)|[!?])`;
  const condPatterns: RegExp[] = [
    new RegExp(`(?:^|[.!?]\\s+|\\n\\s*)(If\\s+(?:the|a|an|your|our|their|his|her|my|this|that|these|those|new|fresh|further|additional|recent|stronger|weaker|signed|unsigned)\\s+[a-z][^!?\\n]{15,250}${SENT_END})`),
    new RegExp(`(?:^|[.!?]\\s+|\\n\\s*)(Should\\s+[a-z][^!?\\n]{15,250}${SENT_END})`),
    new RegExp(`(?:^|[.!?]\\s+|\\n\\s*)(When\\s+[a-z][^!?\\n]{15,250}\\s+(?:emerges?|arrives?|happens?|materializes?|surfaces?|changes?|shifts?)[^!?\\n]*${SENT_END})`),
  ];
  let clause: string | null = null;
  for (const p of condPatterns) {
    p.lastIndex = 0;
    const m = text.match(p);
    if (m && m[1]) {
      clause = m[1].replace(/[.!?]\s*$/, "").trim();
      // Strip leading "If "/"Should "/"When " so we can re-prefix uniformly.
      clause = clause.replace(/^(if|should|when)\s+/i, "").trim();
      if (clause.length >= 12) break;
      clause = null;
    }
  }
  if (!clause) return text;
  const targetBlock = /<!--\s*BLOCK_CONFIDENCE\s*-->/.test(text)
    ? "CONFIDENCE"
    : /<!--\s*BLOCK_CORE_READ\s*-->/.test(text)
    ? "CORE_READ"
    : null;
  if (!targetBlock) return text;
  const updated = replaceInsideBlock(text, targetBlock, inner =>
    `${inner}\n\nEvidence that would change this view: if ${clause}.`,
  );
  if (updated !== text) {
    triggered.push("inject_evidence_to_change_view");
    return updated;
  }
  return text;
}

// ──────────────────────────────────────────────────────────────────────────
// Semantic-preservation check (Task #2372).
//
// Runs after ALL sharpening passes, before the length-loss safety check.
// Guards three dimensions:
//   1. Recommendation direction — "do not accept" (negative) must not become
//      "accept" (positive) or vice versa after filler / preamble drops.
//   2. Dominant-driver signal — if the original named a dominant driver, the
//      sharpened output must still name one (injection may have added it, but
//      a drop pass must not have silently removed it).
//   3. Emotional vocabulary — grief/loss/fear terms present at a meaningful
//      level (≥3 occurrences) in the original must not be reduced below 50%
//      of their original count (guards against mechanical voice).
// If any dimension is violated, the caller reverts to the original output and
// logs "semantic_preservation_check_failed".
// ──────────────────────────────────────────────────────────────────────────

type RecommendationDirection = "positive" | "negative" | "none";

const NEGATIVE_DIRECTION_SIGNALS: RegExp[] = [
  /\b(do\s+not|don'?t)\s+(take|accept|sign|proceed|do|sell|buy|quit|leave|wait|disclose|escalate|hire|fire|launch|ship|go)\b/i,
  /\b(decline|reject|withdraw|refuse|walk\s+away)\s+(the|this|that|offer|deal|proposal|contract)\b/i,
];

const POSITIVE_DIRECTION_SIGNALS: RegExp[] = [
  /\b(accept|take|proceed|sign|approve|go\s+with|go\s+forward|go\s+ahead)\s+(the|this|that|offer|deal|proposal|plan|contract)\b/i,
  /\byou\s+should\s+(accept|take|proceed|go|sign|hire|launch|buy)\b/i,
];

function _extractRecommendationDirection(text: string): RecommendationDirection {
  // Examine only the first 600 characters where the front-loaded recommendation
  // should appear; avoids false positives from deep-body conditional clauses.
  const window = text.slice(0, 600);
  if (anyMatch(window, NEGATIVE_DIRECTION_SIGNALS)) return "negative";
  if (anyMatch(window, POSITIVE_DIRECTION_SIGNALS)) return "positive";
  return "none";
}

const EMOTIONAL_VOCABULARY_RE =
  /\b(grief|grieving|loss|losing|fear|afraid|scared|overwhelmed|anxiety|anxious|pain|painful|heartbreak|heartbroken|mourning|struggling|devastated|devastation|traumati[cz]|bereaved?|bereavement)\b/gi;

function _countEmotionalTerms(text: string): number {
  EMOTIONAL_VOCABULARY_RE.lastIndex = 0;
  return (text.match(EMOTIONAL_VOCABULARY_RE) ?? []).length;
}

export interface SemanticPreservationResult {
  preserved: boolean;
  reasons: string[];
}

function _checkSemanticPreservation(
  original: string,
  sharpened: string,
): SemanticPreservationResult {
  const reasons: string[] = [];

  // 1. Recommendation direction must not reverse.
  const origDir = _extractRecommendationDirection(original);
  const sharpDir = _extractRecommendationDirection(sharpened);
  if (origDir !== "none" && sharpDir !== "none" && origDir !== sharpDir) {
    reasons.push("recommendation_direction_reversed");
  }

  // 2. Dominant-driver signal must not be silently dropped.
  if (anyMatch(original, DOMINANT_DRIVER_PATTERNS) && !anyMatch(sharpened, DOMINANT_DRIVER_PATTERNS)) {
    reasons.push("dominant_driver_lost");
  }

  // 3. Emotional vocabulary must not be significantly stripped.
  const origEmotional = _countEmotionalTerms(original);
  if (origEmotional >= 3) {
    const sharpEmotional = _countEmotionalTerms(sharpened);
    if (sharpEmotional < Math.ceil(origEmotional * 0.5)) {
      reasons.push("emotional_framing_mechanized");
    }
  }

  return { preserved: reasons.length === 0, reasons };
}

// Test-only exports (prefixed with _ to signal internal use).
export const _extractRecommendationDirectionForTest = _extractRecommendationDirection;
export const _checkSemanticPreservationForTest = _checkSemanticPreservation;

// ──────────────────────────────────────────────────────────────────────────
// Logging — every event carries the same standardized payload so downstream
// telemetry can rely on stable field names.
// ──────────────────────────────────────────────────────────────────────────
type LogEvent = "START" | "REWRITE" | "RETRY" | "PASS" | "FAIL";

interface LogPayload {
  triggeredRules?: string[];
  weakPhraseMatches?: string[];
  rewriteCount?: number;
  retryAttempted?: boolean;
  insightPresent?: boolean;
  decisiveRecommendationPresent?: boolean;
  decisiveRecommendationFrontLoaded?: boolean;
  dominantDriverNamed?: boolean;
  evidenceToChangeViewPresent?: boolean;
  strongestDistinctionPresent?: boolean;
  institutionalDensity?: number;
  fillerDensity?: number;
  failureReasons?: string[];
  reason?: string;
  isHighStakes?: boolean;
  initialPassed?: boolean;
  originalLength?: number;
  rewrittenLength?: number;
}

function emitLog(
  event: LogEvent,
  sessionId: number | null,
  family: SharpeningRouteFamily,
  selfCheck: SharpeningSelfCheck | null,
  context: LogPayload,
): void {
  const tag = `[LANGUAGE-SHARPENING-${event}]`;
  const standard: LogPayload = selfCheck ? {
    insightPresent: selfCheck.insightPresent,
    decisiveRecommendationPresent: selfCheck.decisiveRecommendationPresent,
    decisiveRecommendationFrontLoaded: selfCheck.decisiveRecommendationFrontLoaded,
    dominantDriverNamed: selfCheck.dominantDriverNamed,
    evidenceToChangeViewPresent: selfCheck.evidenceToChangeViewPresent,
    strongestDistinctionPresent: selfCheck.strongestDistinctionPresent,
    institutionalDensity: Number(selfCheck.institutionalDensity.toFixed(3)),
    fillerDensity: Number(selfCheck.fillerDensity.toFixed(3)),
    failureReasons: selfCheck.failureReasons,
  } : {};
  console.log(JSON.stringify({
    tag,
    event: `LANGUAGE_SHARPENING_${event}`,
    sessionId: sessionId ?? null,
    routeFamily: family,
    timestamp: new Date().toISOString(),
    triggeredRules: context.triggeredRules ?? [],
    weakPhraseMatches: context.weakPhraseMatches ?? [],
    rewriteCount: context.rewriteCount ?? 0,
    retryAttempted: context.retryAttempted ?? false,
    ...standard,
    ...context,
  }));
}

// ──────────────────────────────────────────────────────────────────────────
// Public entrypoint.
// ──────────────────────────────────────────────────────────────────────────
export interface ApplySharpeningParams {
  output: string;
  routeProfile?: string | null;
  lockedRouteFamily?: string | null;
  sessionId?: number | null;
  isHighStakesPrompt?: boolean;
  disabled?: boolean;
  /** P2: domain subtype forwarded from the synthesizer to gate grief-aware checks. */
  domainSubtype?: string | null;
}

export function applyFinalLanguageSharpening(
  params: ApplySharpeningParams,
): SharpeningResult {
  const { output, routeProfile, lockedRouteFamily, sessionId = null, isHighStakesPrompt, domainSubtype } = params;
  const disabled = params.disabled ?? (process.env.DISABLE_FINAL_LANGUAGE_SHARPENING === "1");
  // Task #2121 — lockedRouteFamily is the governor's authoritative post-
  // reclassification value and must take precedence over routeProfile, which
  // can carry a stale pre-governor classification. Falls back to routeProfile
  // when lockedRouteFamily is null/undefined (no reclassification occurred).
  const family = resolveRouteFamily(resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile));

  const baseDiagnostics: SharpeningDiagnostics = {
    applied: false,
    routeFamily: family,
    triggeredRules: [],
    weakPhraseMatches: [],
    rewriteCount: 0,
    retryAttempted: false,
    initialSelfCheck: runSelfCheck(output || "", family, domainSubtype),
    finalSelfCheck: runSelfCheck(output || "", family, domainSubtype),
    failedHard: false,
    reverted: false,
  };

  if (disabled) {
    return { output, diagnostics: { ...baseDiagnostics, reverted: false } };
  }

  const skip = shouldSkipSharpening(output, family);
  if (skip.skip) {
    return { output, diagnostics: baseDiagnostics };
  }

  // Effective high-stakes flag: family already covers this for decision/ethics;
  // caller may force it on for known-high-stakes prompts.
  const effectiveHighStakes = isHighStakesPrompt === true || isHighStakesFamily(family);

  emitLog("START", sessionId, family, baseDiagnostics.initialSelfCheck, {
    isHighStakes: effectiveHighStakes,
    initialPassed: baseDiagnostics.initialSelfCheck.passed,
  });

  const triggered: string[] = [];
  // Capture weak-phrase matches BEFORE rewriting (since rewriting removes them).
  const weakMatches: string[] = [];
  for (const p of [...INSTITUTIONAL_COUNT_PATTERNS, ...FILLER_COUNT_PATTERNS]) {
    p.lastIndex = 0;
    const m = output.match(p);
    if (m) weakMatches.push(...m.slice(0, 3));
  }

  // Pass 1: drop weak-preamble sentences first (safer than mid-clause splice),
  // then conservative word-level rewrites + filler strip, only outside block
  // markers.
  let rewritten = rewriteOutsideMarkers(output, segment => {
    const dropped = dropWeakPreambleSentences(segment, triggered);
    const inst = applyRewrites(dropped, INSTITUTIONAL_PHRASE_REWRITES, triggered);
    const fil = applyRewrites(inst.text, FILLER_PHRASE_PATTERNS, triggered);
    return tidyWhitespace(fil.text);
  });

  // Targeted deterministic injection — re-frame existing content so that
  // missing required signals become detectable. Skips when the source body
  // doesn't contain a usable sentence (then FAIL is logged downstream).
  const isPersonalAdvisory = isPersonalAdvisoryFamily(family);
  if (effectiveHighStakes || isPersonalAdvisory) {
    rewritten = injectFrontLoadedRecommendation(rewritten, triggered, lockedRouteFamily ?? "");
    if (effectiveHighStakes) {
      rewritten = injectDominantDriver(rewritten, triggered);
    }
    rewritten = injectInsight(rewritten, triggered);
    rewritten = enforceExactOneInsight(rewritten, triggered);
  }
  if (requiresEvidenceToChangeView(family) || effectiveHighStakes) {
    rewritten = injectEvidenceToChangeView(rewritten, triggered);
  }
  if (requiresStrongestDistinction(family)) {
    rewritten = injectStrongestDistinction(rewritten, triggered);
  }

  let totalRewriteCount = triggered.length;

  let intermediateCheck = runSelfCheck(rewritten, family, domainSubtype);
  emitLog("REWRITE", sessionId, family, intermediateCheck, {
    triggeredRules: triggered,
    weakPhraseMatches: weakMatches,
    rewriteCount: totalRewriteCount,
  });

  // Self-check after pass 1.
  let selfCheck = intermediateCheck;
  let retryAttempted = false;

  if (!selfCheck.passed) {
    retryAttempted = true;
    emitLog("RETRY", sessionId, family, selfCheck, {
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted: true,
      failureReasons: selfCheck.failureReasons,
    });
    // Targeted retry: re-apply rewrites (some phrases only become reachable
    // after others are stripped), then run a residual filler scrub plus a
    // second injection sweep for any signals still missing.
    rewritten = rewriteOutsideMarkers(rewritten, segment => {
      const dropped = dropWeakPreambleSentences(segment, triggered);
      const inst = applyRewrites(dropped, INSTITUTIONAL_PHRASE_REWRITES, triggered);
      const fil = applyRewrites(inst.text, FILLER_PHRASE_PATTERNS, triggered);
      // Aggressive residual filler strip on retry only.
      let r = fil.text;
      for (const p of FILLER_COUNT_PATTERNS) {
        p.lastIndex = 0;
        r = r.replace(p, "");
      }
      return tidyWhitespace(r);
    });
    if (effectiveHighStakes || isPersonalAdvisory) {
      rewritten = injectFrontLoadedRecommendation(rewritten, triggered, lockedRouteFamily ?? "");
      if (effectiveHighStakes) {
        rewritten = injectDominantDriver(rewritten, triggered);
      }
      rewritten = injectInsight(rewritten, triggered);
      rewritten = enforceExactOneInsight(rewritten, triggered);
    }
    if (requiresEvidenceToChangeView(family) || effectiveHighStakes) {
      rewritten = injectEvidenceToChangeView(rewritten, triggered);
    }
    if (requiresStrongestDistinction(family)) {
      rewritten = injectStrongestDistinction(rewritten, triggered);
    }
    totalRewriteCount = triggered.length;
    selfCheck = runSelfCheck(rewritten, family, domainSubtype);
  }

  let failedHard = false;
  let finalOutput = rewritten;
  let reverted = false;

  // Semantic-preservation check: runs after all passes, before length-loss check.
  // Reverts to original if direction, dominant-driver, or emotional framing changed.
  const semanticCheck = _checkSemanticPreservation(output, rewritten);
  if (!semanticCheck.preserved) {
    finalOutput = output;
    reverted = true;
    emitLog("FAIL", sessionId, family, runSelfCheck(output, family, domainSubtype), {
      reason: "semantic_preservation_check_failed",
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted,
    });
    return {
      output: finalOutput,
      diagnostics: {
        applied: false,
        routeFamily: family,
        triggeredRules: triggered,
        weakPhraseMatches: weakMatches,
        rewriteCount: totalRewriteCount,
        retryAttempted,
        initialSelfCheck: baseDiagnostics.initialSelfCheck,
        finalSelfCheck: runSelfCheck(output, family, domainSubtype),
        failedHard: true,
        reverted: true,
      },
    };
  }

  // Safety: revert if rewriting drastically shortened the text. Threshold
  // depends on whether drops were intentional:
  //   - With deliberate `drop_*` rules fired, allow up to 80% loss (the input
  //     was almost entirely committee tone and we correctly removed it).
  //   - Without drops, anything >40% loss is suspicious and reverts.
  // Always revert if the result is structurally empty (<100 chars and no
  // canonical block markers preserved).
  const intentionalDrops = triggered.some(t => t.startsWith("drop_"));
  const lossThreshold = intentionalDrops ? 0.2 : 0.6;
  const structurallyEmpty =
    rewritten.trim().length < 100 &&
    !/<!--\s*BLOCK_[A-Z_]+\s*-->/.test(rewritten);
  if (structurallyEmpty || rewritten.trim().length < output.trim().length * lossThreshold) {
    finalOutput = output;
    reverted = true;
    emitLog("FAIL", sessionId, family, runSelfCheck(output, family, domainSubtype), {
      reason: "rewrite_caused_excessive_text_loss",
      originalLength: output.length,
      rewrittenLength: rewritten.length,
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted,
    });
    return {
      output: finalOutput,
      diagnostics: {
        applied: false,
        routeFamily: family,
        triggeredRules: triggered,
        weakPhraseMatches: weakMatches,
        rewriteCount: totalRewriteCount,
        retryAttempted,
        initialSelfCheck: baseDiagnostics.initialSelfCheck,
        finalSelfCheck: runSelfCheck(output, family, domainSubtype),
        failedHard: true,
        reverted: true,
      },
    };
  }

  if (!selfCheck.passed) {
    failedHard = true;
    emitLog("FAIL", sessionId, family, selfCheck, {
      reason: "FINAL_LANGUAGE_SHARPENING_FAILED",
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted,
      failureReasons: selfCheck.failureReasons,
    });
  } else {
    emitLog("PASS", sessionId, family, selfCheck, {
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted,
    });
  }

  return {
    output: finalOutput,
    diagnostics: {
      applied: totalRewriteCount > 0,
      routeFamily: family,
      triggeredRules: triggered,
      weakPhraseMatches: weakMatches,
      rewriteCount: totalRewriteCount,
      retryAttempted,
      initialSelfCheck: baseDiagnostics.initialSelfCheck,
      finalSelfCheck: selfCheck,
      failedHard,
      reverted,
    },
  };
}
