// ═══════════════════════════════════════════════════════════════════════════
// ROUTE DETECTION — physical home for the three routing helpers consumed
// exclusively by the Execution Governor.
//
// Task #1052 step 4 (#779): the runtime delegate-registration pattern
// (registerLegacyRouteDelegates + _legacyDetect/_legacyAdapt/_legacyApply
// slots that threw on first call until routes.ts wired them) was removed.
// This file contains the helpers — and all their constants — directly so
// the Governor can `import { detectPhaseRoute, evaluateRouteAdaptation,
// applyRouteAdaptation } from "./route-detection"` at module-load time.
//
// Task #1459 (#779 verification): confirmed no remaining legacy delegate
// registration call sites, no registerRouteAdapter references, and no
// direct calls to these helpers outside the Governor. All routing flows
// go through governorDetectRoute / governorAdaptRoute.
// ═══════════════════════════════════════════════════════════════════════════

import { ALL_PHASE_IDS } from "@shared/constants";
import {
  type ComplexityTier,
  type RouteMutationLog,
  type RoutingDecisionTrace,
  PROTECTED_CATEGORY_SIGNALS,
  EXPLICIT_DEEP_SIGNALS,
  ESCALATION_SIGNALS,
  isProtectedCategory,
  getProtectedCategoryFloor,
  getPublicRouteLabel,
  createInitialMutationLog,
} from "../route-governance";
import { runDepthCalibration, evaluateExpansionGate, evaluateFailSafeEscalation } from "../depth-calibration";
import { isLowDepthCandidate } from "../low-depth-classifier";
import { buildCollectivePhasePlan, type CollectivePhasePlan } from "./collective-phase-plan";
import { DOMAIN_HARD_EXCLUSIONS } from "./deep-shield";

// ─── Route profile constants ───────────────────────────────────────────────

// Analysis profile: core interpretation + emotional defense + final delivery (13 phases)
const ANALYSIS_ROUTE = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6",
  "phase_17","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
];

// Creative profile: analysis + marketing voice + suppression risk + identity protection (16 phases)
const CREATIVE_ROUTE = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
  "phase_12","phase_15","phase_17","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
];

// Psychological profile: 10 dedicated psych-specific phases for deep layered analysis
const PSYCH_ROUTE = [
  "psych_1","psych_2","psych_3","psych_4","psych_5",
  "psych_6","psych_7","psych_8","psych_9","psych_10",
];

const UNIVERSAL_PHASES = ["phase_1","phase_2","phase_3","phase_5","phase_6"];
const CLOSING_SEQUENCE = ["phase_19","phase_20","phase_21","phase_22","phase_23","phase_24"];

const PHASE_RELEVANCE: Record<string, { signals: RegExp[]; categories: string[]; typeIds: string[]; tiers: string[] }> = {
  phase_4: {
    signals: [/\bcopyright\b/i,/\btrademark\b/i,/\bIP\b/,/\bintellectual\s+property\b/i,/\bparody\b/i,/\bfair\s+use\b/i,/\blicens/i,/\bcommercial\s+use\b/i,/\bbrand\b/i,/\blogo\b/i,/\bregistered\b/i,/\bpatent\b/i,/\blegal\b/i],
    categories: ["investigation","logic"],
    typeIds: [],
    tiers: [],
  },
  phase_7: {
    signals: [/\blyric/i,/\bsong\b/i,/\bstory\b/i,/\bpoem\b/i,/\bcreative\b/i,/\bwriting\b/i,/\bartist/i,/\balbum\b/i,/\bmusic\b/i,/\bdescription/i,/\btitle/i,/\bcopy\b/i],
    categories: ["creativity","patterns","advanced"],
    typeIds: ["song-psych","lyric-emotional","story-theme","character-profile","audience-targeting","symbolic-meaning"],
    tiers: ["creative"],
  },
  phase_8: {
    signals: [/\bplatform\b/i,/\bsocial\s+media\b/i,/\byoutube\b/i,/\btiktok\b/i,/\binstagram\b/i,/\btwitter\b/i,/\breddit\b/i,/\bpost\b/i,/\bpublish/i,/\bcontent\s+modera/i,/\bcommunity\s+guideline/i],
    categories: ["communication"],
    typeIds: [],
    tiers: [],
  },
  phase_9: {
    signals: [/\btraffic\b/i,/\bforecast/i,/\bcommercial\b/i,/\bmarket/i,/\bdistribut/i,/\bsales\b/i,/\brevenue\b/i,/\bmonetiz/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_9b: {
    signals: [/\bclaim\b/i,/\bfact\b/i,/\bevidence\b/i,/\bsource\b/i,/\bverif/i,/\bcredib/i,/\bproof\b/i,/\baccuracy\b/i,/\breliab/i],
    categories: ["investigation","logic","research","deception"],
    typeIds: ["witness-statement","info-reliability","ai-verification","contradiction-analysis"],
    tiers: ["analysis"],
  },
  phase_10: {
    signals: [/\baffiliate\b/i,/\bfeedback\b/i,/\bpartner/i,/\bsponsored\b/i,/\bad\b/i,/\badvertis/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_11: {
    signals: [/\bbundle\b/i,/\bpackag/i,/\bdeliver/i,/\bdistribut/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_12: {
    signals: [/\bmarketing\b/i,/\bbrand/i,/\bcampaign\b/i,/\bcopy\b/i,/\bvoice\b/i,/\btone\b/i,/\bmessag/i,/\bpitch\b/i,/\blyric/i,/\bsong\b/i,/\bcreative\b/i],
    categories: ["creativity","communication"],
    typeIds: ["song-psych","lyric-emotional","audience-targeting","persuasion-strategy"],
    tiers: ["creative"],
  },
  phase_13: {
    signals: [/\bplaceholder\b/i,/\btemplate\b/i,/\bdraft\b/i],
    categories: [],
    typeIds: [],
    tiers: [],
  },
  phase_14: {
    signals: [/\bSEO\b/i,/\bsearch\s+engine\b/i,/\bmeta\s+data\b/i,/\bmetadata\b/i,/\bkeyword/i,/\branking\b/i],
    categories: [],
    typeIds: [],
    tiers: [],
  },
  phase_15: {
    signals: [/\bsuppress/i,/\bcensor/i,/\bban\b/i,/\bblock/i,/\bflag/i,/\bremov/i,/\bviolat/i,/\bmoderat/i,/\bplatform\b/i],
    categories: [],
    typeIds: [],
    tiers: ["creative"],
  },
  phase_15b: {
    signals: [/\bbehavior/i,/\bpattern\b/i,/\bresonan/i,/\bpsych/i,/\bcognit/i,/\bsubconscious\b/i,/\barchetype\b/i],
    categories: ["psychology","patterns","advanced","self-reflection"],
    typeIds: ["psych-pattern","behavioral-pattern","archetype-detection","symbolic-resonance"],
    tiers: ["creative"],
  },
  phase_16: {
    signals: [/\bvariant/i,/\balternative\b/i,/\bsymboli/i,/\buse.?case\b/i],
    categories: ["creativity","patterns"],
    typeIds: [],
    tiers: ["creative"],
  },
  phase_17: {
    signals: [/\bpersonal\b/i,/\bjournal\b/i,/\bdiary\b/i,/\btrauma\b/i,/\bemotion/i,/\bvulnerab/i,/\bgrief\b/i,/\banxi/i,/\bdepress/i,/\bfear\b/i,/\banger\b/i,/\bloss\b/i,/\bsensitive\b/i,/\bintimate\b/i],
    categories: ["psychology","self-reflection","relationships"],
    typeIds: ["emotional-state","trauma-pattern","journal-analysis","emotional-growth","self-narrative","identity-conflict","defense-mechanism"],
    tiers: ["analysis","creative"],
  },
  phase_18: {
    signals: [/\bcross.?platform\b/i,/\bmulti.?channel\b/i,/\bdistribut/i,/\bsyndica/i],
    categories: ["communication"],
    typeIds: [],
    tiers: [],
  },
};

const PSYCH_ELIGIBLE_TYPE_IDS = new Set([
  "music-psych","personality-profile","emotional-state","dream-interpretation",
  "trauma-pattern","defense-mechanism","identity-conflict","journal-analysis",
  "emotional-growth","self-narrative","psych-pattern",
]);

const PSYCH_ELIGIBLE_CATEGORY_IDS = new Set([
  "psychology","self-reflection","relationships",
]);

const PSYCH_CONTENT_SIGNALS = [
  /\bpsych/i,/\bpersonality\b/i,/\bemotion\s*(al)?\s+(contradiction|pattern|tension|conflict|resonance|depth|layer|dynamic|defense|vulnerability)\b/i,/\btrauma\b/i,/\bdefense\s+mechanism/i,
  /\battachment\s+(style|pattern|theory|issue|wound)\b/i,/\bidentity\s+(conflict|crisis|fragmentation|pattern|tension|shift|loss|confusion|struggle|contradiction)\b/i,/\bself.?reflect/i,/\bjournal\s+(entry|analysis|prompt)\b/i,/\bdream\s+(interpretation|analysis|symbol|meaning)\b/i,
  /\btherapy\b/i,/\bmental\s+health\b/i,/\bcognitive\s+(distortion|bias|dissonance|behavioral)\b/i,/\bbehavior(al)?\s+(pattern|signal|dynamic|resonance)\b/i,
  /\bself[- ]?concept\s+(tension|fracture|contradiction|shift)\b/i,
];

const EXPRESS_SIGNALS: RegExp[] = [
  /^(what|who|when|where|how much|how many|how old|how far|how long|how tall)\s+(is|are|was|were|did|does|do)\b/i,
  /^(define|meaning of|definition of|what does .+ mean)\b/i,
  /^\d[\d\s+\-*/().^%]*[=?]?\s*$/,
  /^(calculate|compute|solve|convert)\s+/i,
  /^(translate)\s+/i,
  /^(yes|no|true|false|maybe)\s*[.!?]?\s*$/i,
  /^(list|name|give me)\s+(the\s+)?\d+\s+/i,
  /^(spell|capitalize|abbreviat|acronym)\b/i,
  /^(what('s| is) the (capital|population|currency|president|ceo) of)\b/i,
  /^(capital|population|currency|president|ceo|founder|author|inventor|creator)\s+of\s+/i,
  /^(one\s+)?(sentence|word|line|brief|short)\s+(definition|summary|description|explanation)\s+(of|for)\s+/i,
];

const DEPTH_CONTENT_SIGNALS: RegExp[] = [
  /\b(feel|felt|feeling|emotion|emotional|fear|love|loss|grief|pain|joy|despair|hope)\b/i,
  /\b(disappear\w*|vanish\w*|lose\s+myself|don't\s+recognize|empty|hollow|numb|trapped|chosen)\b/i,
  /\b(meaning|purpose|existence|soul|consciousness|awareness|reality|illusion|truth)\b/i,
  /\b(contradiction|paradox|tension|conflict|struggle|crisis|transformation)\b/i,
  /\b(symbolic|symbol|archetype|archetypal|metaphor)\b/i,
];

const DEEP_SIGNALS: RegExp[] = [
  /\b(compare|contrast|analyze|evaluate|assess|critique|investigate|examine|dissect|deconstruct)\b/i,
  /\b(multiple|several|various|different|conflicting|contradictory)\s+(perspectives?|viewpoints?|angles?|dimensions?|layers?|interpretations?)\b/i,
  /\b(recursive|meta-?analysis|self-?referential|structural|systemic)\b/i,
  /\b(argument for and against|pros? and cons?|strengths? and weaknesses?|advantages? and disadvantages?)\b/i,
  /\b(emotional|psychological|symbolic|archetypal|subconscious|identity)\s+(pattern|tension|conflict|resonance|layer|dynamic)\b/i,
  /\b(multi-?domain|multi-?layer|cross-?disciplinary|interdisciplinary)\b/i,
  /\b(map|trace|unpack|rank)\s+(contradictions?|tensions?|patterns?|layers?|signals?|dynamics?)\b/i,
  /\b(structural\s+meaning|self[- ]?concept\s+fracture|identity\s+contradiction|symbolic\s+pattern|emotional\s+contradiction)\b/i,
  /\b(layered\s+analysis|multi[- ]?layer\s+analysis)\b/i,
];

const MULTI_PART_SIGNALS: RegExp[] = [
  /\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b.*\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b/i,
  /\b\d+\)\s+/,
  /\b[a-z]\)\s+/i,
  /\n\s*[-•*]\s+.*\n\s*[-•*]\s+/,
  /\b(and also|as well as|in addition to|on top of that)\b/i,
];

const EXPRESS_CLOSING = ["phase_24"];
const EXPRESS_ROUTE = ["phase_1", ...EXPRESS_CLOSING];
const STANDARD_CLOSING = ["phase_23", "phase_24"];

// Re-export the route literals so external callers (tests, admin telemetry,
// any future module) can introspect them by name. Kept intentionally
// read-only; callers must `[...PSYCH_ROUTE]` if they need a mutable copy.
export {
  ANALYSIS_ROUTE,
  CREATIVE_ROUTE,
  PSYCH_ROUTE,
  UNIVERSAL_PHASES,
  CLOSING_SEQUENCE,
  EXPRESS_CLOSING,
  EXPRESS_ROUTE,
  STANDARD_CLOSING,
  PHASE_RELEVANCE,
  PSYCH_ELIGIBLE_TYPE_IDS,
  PSYCH_ELIGIBLE_CATEGORY_IDS,
  PSYCH_CONTENT_SIGNALS,
  EXPRESS_SIGNALS,
  DEPTH_CONTENT_SIGNALS,
  DEEP_SIGNALS,
  MULTI_PART_SIGNALS,
};

// ─── Local helpers (no longer referenced anywhere outside this module) ────

function countComplexVocabulary(input: string): number {
  const words = input.toLowerCase().split(/\s+/).filter(Boolean);
  let count = 0;
  for (const w of words) {
    if (w.length >= 10) count++;
  }
  return count;
}

function hasPostColonDepthContent(trimmed: string): boolean {
  const colonIdx = trimmed.indexOf(":");
  const quoteIdx = trimmed.indexOf('"');
  const payloadStart = Math.min(
    colonIdx >= 0 ? colonIdx : trimmed.length,
    quoteIdx >= 0 ? quoteIdx : trimmed.length,
  );
  if (payloadStart >= trimmed.length) return false;
  const payload = trimmed.slice(payloadStart);
  if (payload.length === 0) return false;

  if (DEPTH_CONTENT_SIGNALS.some(rx => rx.test(payload))) return true;
  if (PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(payload))) return true;
  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(payload))) return true;
  return false;
}

function isShortFactualExpress(trimmed: string, wordCount: number): boolean {
  if (wordCount > 12) return false;
  if (wordCount < 1) return false;

  const hasQuestion = /\?$/.test(trimmed);
  const isSingleTask = !/\b(and\s+then|also|additionally|furthermore|first.*then)\b/i.test(trimmed);
  const noDeepSignal = !DEEP_SIGNALS.some(rx => rx.test(trimmed)) && !EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed));
  const noDepthContent = !DEPTH_CONTENT_SIGNALS.some(rx => rx.test(trimmed));
  const noMultiPart = !MULTI_PART_SIGNALS.some(rx => rx.test(trimmed));

  if (!isSingleTask || !noDeepSignal || !noDepthContent || !noMultiPart) return false;

  const isFactualForm = EXPRESS_SIGNALS.some(rx => rx.test(trimmed))
    || (hasQuestion && wordCount <= 8 && !/\b(why|how|explain|analyze)\b/i.test(trimmed))
    || (wordCount <= 6 && /^(define|explain|what is|what are|describe)\s+/i.test(trimmed));

  return isFactualForm;
}

export function classifyComplexity(
  input: string,
  goalClassification?: string | null,
  analysisType?: { categoryId: string; typeId: string } | null,
): ComplexityTier {
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  const typeId = analysisType?.typeId ?? "";
  const categoryId = analysisType?.categoryId ?? "";
  const protectedFloor = getProtectedCategoryFloor(trimmed, typeId || undefined, categoryId || undefined);
  const hasProtection = isProtectedCategory(trimmed, typeId || undefined, categoryId || undefined);

  function applyFloor(tier: ComplexityTier): ComplexityTier {
    if (!hasProtection) return tier;
    const tierRank: Record<ComplexityTier, number> = { express: 0, "low-depth": 0, standard: 1, deep: 2 };
    return tierRank[tier] >= tierRank[protectedFloor] ? tier : protectedFloor;
  }

  if (goalClassification === "INCOMPLETE") {
    return applyFloor(wordCount <= 30 ? "standard" : "deep");
  }

  if (goalClassification === "MISALIGNED") {
    if (hasProtection) {
      return applyFloor("standard");
    }
    if (wordCount <= 15) return "express";
    if (wordCount <= 30) return "standard";
  }

  if (goalClassification === "AMBIGUOUS") {
    if (wordCount <= 10 && !hasProtection) return "express";
  }

  if (wordCount <= 3 && /^[^a-z]*\d/i.test(trimmed)) return applyFloor("express");

  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed))) return applyFloor("deep");

  if (DEEP_SIGNALS.some(rx => rx.test(trimmed))) {
    if (hasPostColonDepthContent(trimmed) || wordCount > 6) return applyFloor("deep");
    return applyFloor("standard");
  }

  if (EXPRESS_SIGNALS.some(rx => rx.test(trimmed))) {
    if (hasPostColonDepthContent(trimmed)) {
      return applyFloor("standard");
    }
    if (hasProtection) {
      return applyFloor("standard");
    }
    if (wordCount <= 20) return applyFloor("express");
    if (wordCount <= 40) return applyFloor("standard");
  }

  if (!hasProtection && isShortFactualExpress(trimmed, wordCount)) {
    return applyFloor("express");
  }

  if (wordCount <= 15 && /\?$/.test(trimmed) && !/\b(why|how|explain|analyze|compare|evaluate|assess|critique)\b/i.test(trimmed) && !MULTI_PART_SIGNALS.some(rx => rx.test(trimmed))) {
    return applyFloor("express");
  }

  const hasMultiPart = MULTI_PART_SIGNALS.some(rx => rx.test(trimmed));
  if (hasMultiPart && wordCount > 30) return "deep";
  if (hasMultiPart) return applyFloor("standard");

  const complexWordRatio = wordCount > 0 ? countComplexVocabulary(trimmed) / wordCount : 0;
  if (complexWordRatio > 0.25 && wordCount > 20) return "deep";

  const constraintDensity = countConstraints(trimmed, wordCount);
  if (constraintDensity > 0.15 && wordCount > 15) return "deep";

  const transformationBurden = countTransformationSignals(trimmed);
  if (transformationBurden >= 3) return "deep";
  if (transformationBurden >= 2) return applyFloor("standard");

  const ambiguityLevel = countAmbiguitySignals(trimmed);
  if (ambiguityLevel >= 2) return applyFloor("standard");

  if (wordCount > 100) return "deep";
  if (wordCount > 50) return applyFloor("standard");

  const sentenceCount = trimmed.split(/[.!?]+/).filter(s => s.trim().length > 5).length;
  if (sentenceCount >= 3) return "deep";

  if (trimmed.includes("\n") && trimmed.split("\n").filter(l => l.trim()).length >= 3) return "deep";

  return applyFloor("standard");
}

function countConstraints(input: string, wordCount: number): number {
  const constraintPatterns = [
    /\b(must|should|require|need to|has to|have to|cannot|must not|should not)\b/gi,
    /\b(at least|at most|no more than|no less than|exactly|precisely|within)\b/gi,
    /\b(ensure|guarantee|verify|confirm|validate)\b/gi,
  ];
  let count = 0;
  for (const rx of constraintPatterns) {
    const matches = input.match(rx);
    if (matches) count += matches.length;
  }
  return wordCount > 0 ? count / wordCount : 0;
}

function countTransformationSignals(input: string): number {
  const signals = [
    /\b(rewrite|rephrase|restructure|reorganize|transform|convert|translate|adapt|reformulate)\b/i,
    /\b(compare|contrast|differentiate|distinguish)\b/i,
    /\b(synthesize|integrate|combine|merge|unify)\b/i,
    /\b(extract|isolate|separate|decompose|break\s+down)\b/i,
    /\b(evaluate|assess|judge|rate|score|rank)\b/i,
  ];
  return signals.filter(rx => rx.test(input)).length;
}

function countAmbiguitySignals(input: string): number {
  const signals = [
    /\b(might|could|perhaps|possibly|maybe|unclear|uncertain|ambiguous)\b/i,
    /\b(it depends|on one hand|on the other|some say|others argue)\b/i,
    /\b(interpret|interpretation|reading|perspective)\b/i,
  ];
  return signals.filter(rx => rx.test(input)).length;
}

// Domain classification for route contamination prevention (Task #601).
// Stage 1 (Preflight): called inside `detectPhaseRoute` before the
// PHASE_RELEVANCE tier loop. Returns true when tier-based PHASE_RELEVANCE
// activation should be suppressed. This prevents commerce/media phases (7,
// 12, 15, 15b, 16) from activating on non-commerce domains due to
// `getTierForCategory` mapping creativity/patterns/advanced → "creative".
//
// The full 5-family domain classifier runs later in `governorDetectRoute`
// (Stage 2). Stage 3 (post-run contamination summary) is logged in
// `governorAdaptRoute`.
function shouldBlockTierActivationForInput(input: string, categoryId: string, typeId: string): boolean {
  // Symbolic/creative typeIds — allow tier activation
  const SYMBOLIC_TYPE_IDS = new Set(["music-psych", "song-psych", "lyric-emotional", "audience-targeting", "persuasion-strategy"]);
  if (SYMBOLIC_TYPE_IDS.has(typeId)) return false;

  // Symbolic/creative content signals — allow tier activation
  // IMPORTANT: Keep these in sync with SYMBOLIC_CREATIVE_SIGNALS in deep-shield.ts (classifyDomainRoute).
  // When adding signals to the domain classifier, add matching patterns here to preserve non-regression.
  const SYMBOLIC_SIGNALS = [
    /\b(song|lyric|album|artist|playlist|track)\b/i,
    /\b(marketing|campaign|brand|copy(writing)?)\b/i,
    /\b(seo|metadata|keywords?|search\s+engine)\b/i,
    /\b(affiliate|monetiz|sponsored|ad\s+copy)\b/i,
    /\b(platform\s+risk|suppression|content\s+moderat)\b/i,
    /\b(bundle|deliverable|output\s+package)\b/i,
    /\b(distribution|syndication|cross[\s-]?platform)\b/i,
    /\b(audience\s+(segmentation|targeting|reach))\b/i,
    // Task #601: Etsy/listing/marketplace signals — must not suppress tier activation for symbolic-commerce
    /\b(etsy|listing|shop|handmade|artisan|craft\s+(store|shop|seller))\b/i,
    /\b(product\s+(listing|title|description|tag|photo)|marketplace\s+(listing|seo|optimization))\b/i,
    /\b(grief[\s-]?coded|emotional\s+resonance|sentiment\s+(analysis|tagging)|tone\s+(of\s+voice|calibration))\b/i,
  ];
  const hasSymbolicSignal = SYMBOLIC_SIGNALS.some(rx => rx.test(input));
  if (hasSymbolicSignal) return false;

  // Contamination categories: map to "creative" tier but are not symbolic/creative domains
  const TIER_CONTAMINATION_CATEGORIES = new Set(["creativity", "patterns", "advanced"]);
  if (TIER_CONTAMINATION_CATEGORIES.has(categoryId)) {
    // Only block if there are no symbolic signals (checked above — we already returned if symbolic)
    return true;
  }

  // Ethics/tradeoff signals — block tier activation (these are decision_ethics_tradeoff domain)
  const ETHICS_SIGNALS = [
    /\b(ethical|ethics|moral(ity)?|morals?|virtue|duty|obligation)\b/i,
    /\b(triage|allocation|scarce\s+resource|ration(ing)?)\b/i,
    /\b(dilemma|trolley|lesser\s+evil|sacrific(e|ing))\b/i,
    /\b(justice|fairness|utilitarian|deontolog|consequentiali)\b/i,
    /\b(should\s+we\s+(allow|permit|prevent|intervene|sacrifice))\b/i,
    /\b(is\s+it\s+(wrong|right|ethical|justified)\s+to)\b/i,
    /\b(greater\s+good|maximize\s+(welfare|utility|lives?)|minimize\s+(harm|suffering))\b/i,
    /\b(build[\s-]vs[\s-]buy|make[\s-]vs[\s-]buy|build[\s-]or[\s-]buy|in[\s-]?house\s+vs|outsourc)\b/i,
    /\b(vendor\s+(approval|block|reject|selection|risk|lock[\s-]?in))\b/i,
    /\b(burn\s+rate|runway|shut\s+down|months?\s+of\s+runway)\b/i,
    /\b(SOC[\s-]?2|compliance\s+(risk|review|requirement)|security\s+(review|audit))\b/i,
    /\b(strategic\s+(decision|choice|bet|pivot)|go[\s-]?no[\s-]?go|engineering\s+(capacity|bandwidth))\b/i,
  ];
  const hasEthicsSignal = ETHICS_SIGNALS.some(rx => rx.test(input));
  if (hasEthicsSignal) return true;

  // Research/analysis signals — block tier activation (research_analysis_evidence domain)
  const RESEARCH_SIGNALS = [
    /\b(research|study|studies|meta[\s-]?analysis|systematic\s+review)\b/i,
    /\b(evidence[\s-]?based|peer[\s-]?reviewed|clinical\s+trial)\b/i,
    /\b(hypothesis|methodology|statistical(ly)?|data\s+analysis)\b/i,
    /\b(arguments?\s+(for|against|in\s+favor\s+of)|case\s+(for|against))\b/i,
    /\b(LLM|large\s+language\s+model|scientific\s+consensus|well[\s-]?supported)\b/i,
    /\b(what\s+does\s+(research|science|the\s+evidence)\s+(say|show|suggest))\b/i,
  ];
  const hasResearchSignal = RESEARCH_SIGNALS.some(rx => rx.test(input));
  if (hasResearchSignal) return true;

  // Diagnostic/software signals — block tier activation (diagnostic_software_architecture domain)
  const DIAGNOSTIC_SIGNALS = [
    /\b(debug|debugging|stack\s+trace|error\s+log|exception)\b/i,
    /\b(architecture|system\s+design|microservice)\b/i,
    /\b(code\s+review|refactor|technical\s+debt)\b/i,
  ];
  const hasDiagnosticSignal = DIAGNOSTIC_SIGNALS.some(rx => rx.test(input));
  if (hasDiagnosticSignal) return true;

  return false;
}

function getTierForCategory(categoryId: string): string {
  const tierMap: Record<string, string> = {
    psychology: "analysis", communication: "full", deception: "full", relationships: "analysis",
    narratives: "full", creativity: "creative", strategy: "full", patterns: "creative",
    "self-reflection": "analysis", investigation: "full", logic: "full", research: "full",
    advanced: "creative", "full-protocol": "full",
  };
  return tierMap[categoryId] ?? "full";
}

// ─── Three exported routing helpers (formerly _legacyDetectPhaseRoute /
//     _legacyEvaluateRouteAdaptation / _legacyApplyRouteAdaptation) ────────

export interface RouteAdaptation {
  added: string[];
  removed: string[];
  reasons: string[];
}

const COMPLEXITY_ESCALATION_SIGNALS: RegExp[] = [...ESCALATION_SIGNALS];

/**
 * Task #1915 — Returns true when the input would be classified as express tier if the
 * protection floor were absent. Used exclusively to determine `protectedCategoryApplied`
 * attribution: the floor only "fires" when it actually prevented an otherwise-express route.
 * Inputs that are genuinely deep/standard (deep signals, complex vocabulary, etc.) return
 * false here, correctly marking `protectedCategoryApplied=false` for them.
 *
 * Implementation mirrors the express-eligible paths in `classifyComplexity` with the
 * protection-floor check (`hasProtection`) removed. Ordering matches classifyComplexity.
 */
function wouldBeExpressWithoutFloor(
  input: string,
  goalClassification?: string | null,
  typeId?: string,
  categoryId?: string,
): boolean {
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  // --- Conditions that make the input non-express regardless of protection ---
  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed))) return false;
  if (DEEP_SIGNALS.some(rx => rx.test(trimmed)) && (hasPostColonDepthContent(trimmed) || wordCount > 6)) return false;
  if (MULTI_PART_SIGNALS.some(rx => rx.test(trimmed)) && wordCount > 30) return false;
  const _complexRatio = wordCount > 0 ? countComplexVocabulary(trimmed) / wordCount : 0;
  if (_complexRatio > 0.25 && wordCount > 20) return false;
  if (countConstraints(trimmed, wordCount) > 0.15 && wordCount > 15) return false;
  const _tb = countTransformationSignals(trimmed);
  if (_tb >= 3) return false;
  if (_tb >= 2) return false; // applyFloor("standard") — still non-express
  const _al = countAmbiguitySignals(trimmed);
  if (_al >= 2) return false; // applyFloor("standard") — still non-express

  // --- Express-eligible paths (same as classifyComplexity but no protection guard) ---
  if (goalClassification === "MISALIGNED" && wordCount <= 15) return true;
  if (goalClassification === "AMBIGUOUS" && wordCount <= 10) return true;
  if (wordCount <= 3 && /^[^a-z]*\d/i.test(trimmed)) return true;
  if (EXPRESS_SIGNALS.some(rx => rx.test(trimmed))) {
    if (hasPostColonDepthContent(trimmed)) return false; // applyFloor("standard") — not express
    if (wordCount <= 20) return true; // applyFloor("express") → express without floor
    if (wordCount <= 40) return false; // applyFloor("standard") → non-express
  }
  if (isShortFactualExpress(trimmed, wordCount)) return true;
  if (wordCount <= 15 && /\?$/.test(trimmed)
    && !/\b(why|how|explain|analyze|compare|evaluate|assess|critique)\b/i.test(trimmed)
    && !MULTI_PART_SIGNALS.some(rx => rx.test(trimmed))) return true;
  return false;
}

/** Task #1915 — Build a RoutingDecisionTrace from depth-calibration output and context flags.
 * Called at every return point in detectPhaseRoute. Zero routing-behaviour change. */
function _buildRoutingTrace(
  initialRoute: string,
  finalRoute: string,
  calibration: ReturnType<typeof runDepthCalibration> | null,
  protectedCategoryApplied: boolean,
): RoutingDecisionTrace {
  const nullSignals: RoutingDecisionTrace["depthCalibrationSignals"] = {
    multiInterpretation: false,
    abstractDomainAmbiguous: false,
    hiddenDepthRisk: false,
    contextSensitivity: false,
    compressionRisk: false,
    lowConfidence: false,
  };
  if (!calibration) {
    return {
      traceVersion: 1,
      traceComplete: false,
      initialRoute,
      depthCalibrationSignals: nullSignals,
      depthCalibrationScore: 0,
      depthOverrideApplied: false,
      protectedCategoryApplied,
      midRunEscalationApplied: false,
      escalationReason: null,
      finalRoute,
      timestamp: null,
    };
  }
  return {
    traceVersion: 1,
    traceComplete: false,
    initialRoute,
    depthCalibrationSignals: {
      multiInterpretation: calibration.evaluations.multiInterpretation.fired,
      abstractDomainAmbiguous: calibration.evaluations.abstractDomainAmbiguous.fired,
      hiddenDepthRisk: calibration.evaluations.hiddenDepthRisk.fired,
      contextSensitivity: calibration.evaluations.contextSensitivity.fired,
      compressionRisk: calibration.evaluations.compressionRisk.fired,
      lowConfidence: calibration.evaluations.lowConfidence.fired,
    },
    depthCalibrationScore: calibration.firedReasons.length,
    depthOverrideApplied: calibration.overrideToFullProtocol,
    protectedCategoryApplied,
    midRunEscalationApplied: false,
    escalationReason: null,
    finalRoute,
    timestamp: null,
  };
}

export function detectPhaseRoute(
  input: string,
  inputContentType: "interpretive" | "factual",
  analysisType?: { categoryId: string; typeId: string } | null,
  goalClassification?: string | null,
): {
  profile: "full" | "creative" | "analysis" | "psych" | "express";
  phaseIds: string[];
  rationale: string[];
  complexityTier: ComplexityTier;
  routeMutationLog: RouteMutationLog;
  routeDepthLabel: string;
  routingDecisionTrace: RoutingDecisionTrace;
  collectivePhasePlan: CollectivePhasePlan;
} {
  const rationale: string[] = [];
  const categoryId = analysisType?.categoryId ?? "";
  const typeId = analysisType?.typeId ?? "";
  const blockTierActivation = shouldBlockTierActivationForInput(input, categoryId, typeId);
  if (blockTierActivation) {
    rationale.push(`Domain classifier: tier-based phase activation BLOCKED (category=${categoryId || "none"}, input domain is non-commerce)`);
  }

  if (typeId === "auto-full" || categoryId === "full-protocol") {
    rationale.push("Full protocol explicitly selected");
    const collectivePhasePlan = buildCollectivePhasePlan({
      input,
      analysisType,
      forceFullProtocol: true,
      expressApproved: false,
    });
    rationale.push(...collectivePhasePlan.rationale);
    const mutLog = createInitialMutationLog("deep", [...collectivePhasePlan.phaseIds], "Full protocol explicitly selected; collective specialist overlays retained");
    // protectedCategoryApplied=false: explicit full-protocol selection, not an express→non-express floor enforcement
    const _rdt1 = _buildRoutingTrace("deep", "deep", null, false);
    console.log(`[ROUTING-TRACE] route_classified: tier=deep route=full_protocol words=${input.split(/\s+/).filter(Boolean).length} signals=none collectivePhases=${collectivePhasePlan.phaseIds.length}`);
    return { profile: "full", phaseIds: [...collectivePhasePlan.phaseIds], rationale, complexityTier: "deep", routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel("deep"), routingDecisionTrace: _rdt1, collectivePhasePlan };
  }

  const needsPsych = PSYCH_ELIGIBLE_TYPE_IDS.has(typeId)
    || PSYCH_ELIGIBLE_CATEGORY_IDS.has(categoryId)
    || PSYCH_CONTENT_SIGNALS.some(rx => rx.test(input));

  // Task #1280 Bug-A: guard against the upstream goal classifier misfiring
  // "music-psych" on non-music prompts (e.g. art/grief interpretation). The
  // pure PSYCH_ROUTE (psych_1…psych_10) expects a song/artist list in its
  // first phase; without real music content in the input that phase crashes
  // with empty/invalid output and the session ends as route_failed. Require at
  // least one music-content keyword; if none found, suppress both the pure-route
  // early return AND the psych_* phase injection so the standard analysis route
  // is used instead.
  const _MUSIC_CONTENT_VALIDATION_SIGNALS = [
    /\b(song|songs|lyric|lyrics|album|albums|artist|artists|track|tracks|playlist|band|concert|melody|rhythm|chord|genre)\b/i,
  ];
  const _isMusicPsychMisfire =
    typeId === "music-psych" &&
    !_MUSIC_CONTENT_VALIDATION_SIGNALS.some(rx => rx.test(input));

  if (needsPsych) {
    if (_isMusicPsychMisfire) {
      rationale.push("music-psych typeId detected but input has no music content — classifier misfire guard active; psych overlay suppressed");
    } else {
      rationale.push(`Psych capability is materially relevant (trigger: ${PSYCH_ELIGIBLE_TYPE_IDS.has(typeId) ? "typeId" : PSYCH_ELIGIBLE_CATEGORY_IDS.has(categoryId) ? "category" : "content signals"}); it will be overlaid on the collective spine rather than replacing it`);
    }
  }

  let complexity = needsPsych ? "deep" : classifyComplexity(input, goalClassification, analysisType);
  const preCalibrationTier: string = complexity;
  const hasProtection = isProtectedCategory(input, typeId || undefined, categoryId || undefined);
  rationale.push(`Complexity tier: ${complexity} (${input.split(/\s+/).length} words${hasProtection ? ", protected category floor applied" : ""})`);

  let depthCalibrationResult: ReturnType<typeof runDepthCalibration> | null = null;
  const strictLowDepthEligible = isLowDepthCandidate(input);
  if (complexity === "express" && !strictLowDepthEligible) {
    complexity = "standard";
    rationale.push("Collective routing: legacy express classification rejected by strict low-depth classifier; substantive cognitive spine required");
  }
  if (complexity === "express" && strictLowDepthEligible && !needsPsych) {
    const calibration = runDepthCalibration(input);
    depthCalibrationResult = calibration;
    // Task #1915 — structured depth calibration event for observability
    console.log(
      `[ROUTING-TRACE] depth_calibration_result: score=${calibration.firedReasons.length}` +
      ` override=${calibration.overrideToFullProtocol}` +
      ` signals=${Object.entries(calibration.evaluations).filter(([, v]) => (v as { fired: boolean }).fired).map(([k]) => k).join(",") || "none"}`,
    );
    if (calibration.overrideToFullProtocol) {
      complexity = "standard";
      rationale.push(`Depth calibration override: low-depth → full protocol (${calibration.firedReasons.join("; ")})`);
    } else {
      rationale.push("Express route: phase_1 (intake) + phase_24 (output packaging)");
      rationale.push(`Depth calibration confirmed low-depth safe`);
      const mutLog = createInitialMutationLog("express", [...EXPRESS_ROUTE], "Express classification: minimal route (depth calibration confirmed)");
      mutLog.depthCalibration = calibration;
      if (hasProtection) {
        mutLog.protectedCategoryMatch = true;
        mutLog.protectedCategorySignal = "protected but floor allowed express";
        // Task #1915 — protected category present but calibration score < 2; express allowed
        console.log(`[ROUTING-TRACE] protected_category_floor: applied=false tier=express reason=calibration_score_below_threshold`);
      }
      if (goalClassification) mutLog.goalValidationState = goalClassification;
      // protectedCategoryApplied=false: express confirmed — floor did NOT prevent express (calibration score < 2)
      const _rdt3 = _buildRoutingTrace("express", "express", calibration, false);
      const collectivePhasePlan = buildCollectivePhasePlan({ input, analysisType, expressApproved: true });
      console.log(`[ROUTING-TRACE] route_classified: tier=express route=express words=${input.split(/\s+/).filter(Boolean).length} depthCalScore=${calibration.firedReasons.length} signals=${calibration.firedReasons.join(",") || "none"} protectedCat=${hasProtection}`);
      return { profile: "express", phaseIds: [...collectivePhasePlan.phaseIds], rationale: [...rationale, ...collectivePhasePlan.rationale], complexityTier: "express", routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel("express"), routingDecisionTrace: _rdt3, collectivePhasePlan };
    }
  }

  const collectivePhasePlan = buildCollectivePhasePlan({
    input,
    analysisType,
    expressApproved: false,
  });
  const ordered = [...collectivePhasePlan.phaseIds];
  const profile = collectivePhasePlan.profile;
  rationale.push(...collectivePhasePlan.rationale);
  const omittedMaterialPhases = collectivePhasePlan.decisions
    .filter((d) => !d.included && d.phaseId.startsWith("phase_"))
    .map((d) => d.phaseId);
  if (omittedMaterialPhases.length > 0) {
    rationale.push(`Collective material-value filter omitted ${omittedMaterialPhases.length} phase(s) with no value trigger: ${omittedMaterialPhases.join(", ")}`);
  }
  rationale.push(`Profile: ${profile}, ${ordered.length} phases`);

  const mutLog = createInitialMutationLog(complexity, ordered, rationale.join("; "));
  mutLog.protectedCategoryMatch = hasProtection;
  if (depthCalibrationResult) {
    mutLog.depthCalibration = depthCalibrationResult;
    if (depthCalibrationResult.overrideToFullProtocol) {
      mutLog.calibrationFlags.push("express_should_have_escalated");
    }
  }
  if (hasProtection) {
    const matchedSignal = PROTECTED_CATEGORY_SIGNALS.find(rx => rx.test(input));
    mutLog.protectedCategorySignal = matchedSignal ? matchedSignal.source.slice(0, 80) : (typeId || categoryId || "content signal");
    mutLog.calibrationFlags.push("protected_category_blocked_express");
    // Task #1915 — structured protected category floor event for observability
    console.log(
      `[ROUTING-TRACE] protected_category_floor: applied=true tier=${complexity}` +
      ` signal=${(matchedSignal?.source ?? typeId ?? categoryId ?? "content").slice(0, 40)}`,
    );
  }
  if (goalClassification) {
    mutLog.goalValidationState = goalClassification;
    if (goalClassification === "INCOMPLETE" || (goalClassification === "MISALIGNED" && complexity !== "express")) {
      mutLog.calibrationFlags.push("goal_validation_prevented_fast_track");
    }
  }

  // protectedCategoryApplied = the protection floor actually prevented an otherwise-express route.
  //
  // Correct semantics (three-layer attribution):
  //   1. hasProtection=false → false (no floor possible)
  //   2. hasProtection=true && input would be deep/standard without the floor
  //      (deep signals fire, complex vocab, etc.) → false (floor was irrelevant; cal didn't run
  //      for these inputs since classifyComplexity already returned non-express)
  //   3. hasProtection=true && input WOULD have been express without the floor → true
  //      (protection is the sole reason the route is non-express)
  //
  // wouldBeExpressWithoutFloor mirrors classifyComplexity's express paths with the
  // protection-floor check removed. This correctly yields false for genuinely deep/standard
  // inputs (e.g. "Analyze identity conflict patterns...") and true for short protected inputs
  // (e.g. "What is [protected term] and how does it affect me?").
  const _protectedFloorApplied = hasProtection && wouldBeExpressWithoutFloor(input, goalClassification, typeId, categoryId);
  const _rdt4 = _buildRoutingTrace(preCalibrationTier, complexity, depthCalibrationResult, _protectedFloorApplied);
  console.log(`[ROUTING-TRACE] route_classified: tier=${complexity} initialTier=${preCalibrationTier} words=${input.split(/\s+/).filter(Boolean).length} depthCalScore=${depthCalibrationResult?.firedReasons.length ?? 0} signals=${depthCalibrationResult?.firedReasons.join(",") || "none"} depthOverride=${depthCalibrationResult?.overrideToFullProtocol ?? false} protectedCat=${hasProtection}`);
  return { profile, phaseIds: ordered, rationale, complexityTier: complexity, routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel(complexity), routingDecisionTrace: _rdt4, collectivePhasePlan };
}

export function evaluateRouteAdaptation(
  completedPhaseId: string,
  spineOutput: string,
  currentRoute: string[],
  completedPhaseIds: Set<string>,
  initialTier?: ComplexityTier,
  options?: {
    lowDepthEntry?: boolean;
    originalInput?: string;
    lockedRouteFamily?: string | null;
    collectivePlanApplied?: boolean;
  },
): RouteAdaptation {
  const result: RouteAdaptation = { added: [], removed: [], reasons: [] };
  const remaining = new Set(currentRoute.filter((id) => !completedPhaseIds.has(id)));
  const current = new Set(currentRoute);
  const originalInput = options?.originalInput ?? "";
  const combinedEvidence = `${originalInput}\n\nRUNTIME PHASE ${completedPhaseId} FINDINGS:\n${spineOutput}`.trim();
  const isExpressRoute = initialTier === "express" || options?.lowDepthEntry === true || currentRoute.length <= 3;

  // Hard exclusions for the locked route family — phases that are structurally
  // incompatible with the session's family must never be reactivated from content
  // signals alone. Built once here so addFromPlan can consult it on every call.
  const _lockedFamilyExclusions = new Set<string>(
    options?.lockedRouteFamily
      ? (DOMAIN_HARD_EXCLUSIONS[options.lockedRouteFamily] ?? [])
      : [],
  );

  // A collective plan is a material-value decision. Runtime adaptation may add a
  // newly-discovered perspective, but it may not delete a perspective that was
  // already selected. This closes the old route-drift path where phase_3 or
  // phase_8 could silently remove phase_17/phase_15 after planning.
  const addFromPlan = (reason: string): void => {
    const expandedPlan = buildCollectivePhasePlan({
      input: combinedEvidence,
      expressApproved: false,
    });
    const seen = new Set(result.added);
    for (const phaseId of expandedPlan.phaseIds) {
      // Skip phases that are hard-excluded by the locked route family — content
      // signals must not override the family's structural incompatibility.
      if (_lockedFamilyExclusions.has(phaseId)) continue;
      if (completedPhaseIds.has(phaseId) || current.has(phaseId) || remaining.has(phaseId) || seen.has(phaseId)) continue;
      result.added.push(phaseId);
      seen.add(phaseId);
    }
    if (result.added.length > 0) {
      result.reasons.push(`${reason} → collective material-value plan added ${result.added.join(", ")}`);
    }
  };

  // Once a non-express collective plan is sealed, generated phase prose is
  // evidence for synthesis, not authority to rewrite phase membership. Re-running
  // prompt-level optional-phase regexes over model output caused false-positive
  // activation of phase_7/phase_8/phase_12 (e.g. a phase merely mentioning a
  // "report", "platform", or "tone"). Runtime additions for a sealed plan must
  // arrive through the explicit evidence-bearing collective-plan extension
  // contract (for example a structured ExpoSignal with a targetPhaseId).
  if (options?.collectivePlanApplied === true && !isExpressRoute) {
    result.reasons.push(
      `${completedPhaseId} findings observed; sealed collective plan unchanged — generated phase prose is not runtime-materiality authority`,
    );
    return result;
  }

  if (isExpressRoute) {
    const hiddenMateriality =
      PROTECTED_CATEGORY_SIGNALS.some((rx) => rx.test(combinedEvidence)) ||
      EXPLICIT_DEEP_SIGNALS.some((rx) => rx.test(combinedEvidence)) ||
      MULTI_PART_SIGNALS.some((rx) => rx.test(combinedEvidence)) ||
      countAmbiguitySignals(combinedEvidence) >= 2;
    const expansionGate = evaluateExpansionGate(originalInput, spineOutput);
    const failSafe = evaluateFailSafeEscalation(spineOutput, originalInput);
    if (hiddenMateriality || expansionGate.allowExpansion || failSafe.shouldEscalate) {
      const trigger = hiddenMateriality
        ? "express-phase findings revealed material complexity"
        : expansionGate.allowExpansion
          ? `express expansion gate: ${expansionGate.reason}`
          : `express fail-safe: ${failSafe.reason}`;
      addFromPlan(trigger);
    }
    return result;
  }

  // For substantive runs, re-evaluate only to discover additional material
  // perspectives. The current route is never narrowed, regardless of route label.
  addFromPlan(`${completedPhaseId} produced new material evidence`);

  // Phase_9b is part of the shared spine, but preserve a direct additive guard
  // for legacy sessions created before collective-plan persistence existed.
  if (
    /\b(potential\s+contradiction|conflicts?\s+with|inconsistent\s+with|unsupported|insufficient\s+evidence)\b/i.test(spineOutput) &&
    !completedPhaseIds.has("phase_9b") &&
    !current.has("phase_9b") &&
    !result.added.includes("phase_9b")
  ) {
    result.added.push("phase_9b");
    result.reasons.push(`${completedPhaseId} surfaced a contradiction/evidence gap → phase_9b added`);
  }

  return result;
}

export function applyRouteAdaptation(currentRoute: string[], adaptation: RouteAdaptation, completedPhaseIds: Set<string>): string[] {
  const executedPrefix = currentRoute.filter(id => completedPhaseIds.has(id));
  const remainingTail = currentRoute.filter(id => !completedPhaseIds.has(id));

  // Phase membership is sealed by the material-value planner. Mid-run routing
  // may add a perspective revealed by new evidence, but it may not retract an
  // already-selected perspective. Keep `adaptation.removed` in the public shape
  // for backward compatibility/audit, but do not apply it to execution.
  const filteredTail = remainingTail;

  const tailSet = new Set(filteredTail);
  const prefixSet = new Set(executedPrefix);
  const toInsert = adaptation.added.filter(id => !tailSet.has(id) && !prefixSet.has(id));

  // ── Route-frontier preservation (D2 fix) ────────────────────────────────────
  //
  // Preserve the body-phase order of the existing unexecuted tail.  New phases
  // are inserted BEFORE the closing-sequence segment (CLOSING_SEQUENCE phases:
  // phase_19..phase_24) rather than re-sorted by ALL_PHASE_IDS canonical order.
  //
  // Why the old approach was wrong:
  //   The previous canonical-sort approach (ALL_PHASE_IDS.filter(id => newTailSet.has(id)))
  //   caused the route-frontier collapse bug: inserting phase_9b (canonical position ≈9)
  //   into a route that already had phase_17 (canonical position 17) scheduled would
  //   sort phase_9b before phase_17, displacing phase_17 from index 5 to index 8.
  //   The executor's in-memory groups array (built once from the initial route) still
  //   had groups[5]=["phase_17"], so advanceSession ran phase_9b at index 5 while
  //   reporting phase_17 passed. Synthesis phases 17/23/24 were never executed,
  //   integrityBreached=true was returned, and the session stayed in_progress ownerless.
  //
  // Why we split at CLOSING_SEQUENCE rather than purely appending at the end:
  //   On the express route [phase_1, phase_24], when escalation injects the
  //   collective material-value plan, a pure append would place
  //   phase_24 (synthesis) at index 1 with all analysis phases after it — synthesis
  //   would run before analysis.  By inserting new phases between the body segment
  //   and the closing segment we ensure:
  //     1. Existing body phases (e.g. phase_17) keep their slot — D2 bug does not recur.
  //     2. Closing phases (phase_19..24) remain at the tail — synthesis always runs last.
  //
  // Closing phases are also re-sorted to CLOSING_SEQUENCE canonical order so that
  // recovery paths (which temporarily remove a closing phase from completedPhaseIds
  // and re-apply adaptation) always emit the correct phase_23 → phase_24 sequencing,
  // regardless of whatever order those phases happened to appear in the live route.
  const _closingSet = new Set(CLOSING_SEQUENCE);
  const _closingSeqOrder = new Map(CLOSING_SEQUENCE.map((id, i) => [id, i]));
  const bodyTail    = filteredTail.filter(id => !_closingSet.has(id));
  const closingTail = filteredTail
    .filter(id => _closingSet.has(id))
    .sort((a, b) => (_closingSeqOrder.get(a) ?? 99) - (_closingSeqOrder.get(b) ?? 99));

  return [...executedPrefix, ...bodyTail, ...toInsert, ...closingTail];
}
