/**
 * Task #1576 — Authoritative Synthesis State
 *
 * Bridges the DecisionState authority graph to the synthesis layer.
 * Instead of synthesis consuming a flat pile of phase prose, this module
 * produces a compact authority object that encodes:
 *   - what became governing (finalDecision, dominantConstraint, primaryRisk, …)
 *   - what supports it (selected phase excerpts by role)
 *   - what is uncertain or missing (cannotCertifyReasons)
 *   - what domain voice is appropriate (voiceProfile)
 *
 * Feature-gated by AUTHORITATIVE_SYNTHESIS_STATE_V1=true.
 * When the flag is OFF this module is never called and synthesis is unchanged.
 *
 * Fallback contract: if buildAuthoritativeSynthesisState() throws, the caller
 * catches and passes null to synthesizeFinalAnswer — existing behavior is
 * preserved automatically.
 */

import type { DecisionState, Assumption } from "./decision-state";
import { REQUIRED_CANONICAL_SECTIONS } from "./synthesis-quality-utils";
import { TONE_CODE_LABELS, type ToneClassificationResult } from "./tone-classifier/tone-types";
import { LENS_HEADINGS, extractSymbolsFromSection } from "./symbol-extractor";
import type { MergedCapabilityDocument } from "./merged-capability-document";

// ─── Public types ─────────────────────────────────────────────────────────────

export type VoiceProfile =
  | "legal"
  | "financial_compliance"
  | "ai_governance"
  | "regtech"
  | "legal_ops"
  | "media_skeptic"
  | "general";

export type AuthoritativeSynthesisState = {
  sessionId: number;
  routeFamily: string | null;
  userQuestion: string;
  governing: {
    finalDecision?: string | null;
    dominantConstraint?: string | null;
    primaryRisk?: string | null;
    recommendedAction?: string | null;
    reversalThreshold?: string | null;
    confidenceScore?: number | null;
    confidenceLabel?: "high" | "medium" | "low" | "insufficient" | null;
    stabilityVerdict?: string | null;
  };
  evidence: {
    strongestSupport?: string[];
    weakestSupport?: string[];
    unresolvedAssumptions?: string[];
    contradictionOutcome?: string | null;
    groundingStatus?: string | null;
    /**
     * Task #2216 (Slice 4): high-severity cross-capability tensions tagged by the
     * merged capability document, surfaced for mandatory disclosure. OPTIONAL +
     * additive — populated only for composite, flag-ON sessions. Does NOT
     * participate in _assHasGoverningFields and never gates certification here.
     */
    compositionHighTensions?: Array<{ a: string; b: string; axis: string }>;
  };
  synthesisAuthority: {
    governingSource: "decision_state" | "validated_phase_outputs" | "recovery" | "fallback";
    authorityLevel: "complete" | "partial" | "degraded" | "insufficient";
    advisoryCauses: string[];
    cannotCertifyReasons: string[];
  };
  domain: {
    buyerVertical?: string | null;
    voiceProfile: VoiceProfile;
    forbiddenTone: string[];
    requiredEmphasis: string[];
  };
  support: {
    selectedPhaseExcerpts: Array<{
      phaseId: string;
      role: "governing" | "supporting" | "contradiction" | "risk" | "action" | "uncertainty";
      excerpt: string;
    }>;
    excludedSignals: Array<{
      phaseId: string;
      reason: string;
    }>;
    /**
     * Task #2216 (Slice 4): bounded excerpts from NON-PRIMARY active capabilities
     * (additive composition). OPTIONAL — populated only for composite, flag-ON
     * sessions; rendered only under the flag. Never satisfies _assHasGoverningFields.
     */
    compositionAngleExcerpts?: Array<{ routeFamily: string; excerpt: string }>;
  };
  symbolic: {
    /** Symbol tokens detected in phase 2 output via LENS_HEADINGS extraction. */
    symbols: string[];
    /** The first LENS_HEADINGS lens that contained extractable content (e.g. "grief", "protest"). */
    emotionalFrame: string | null;
    /** Human-readable label from TONE_CODE_LABELS (e.g. "emotional_expressive"). Null when no tone classification available. */
    toneCode: string | null;
    /** First capitalized noun phrase from any lens section, used as archetype signal. */
    archetype: string | null;
    /** Raw section text excerpts (≤400 chars each) that sourced the symbols. */
    symbolicBasis: string[];
    /** True when extraction found no usable symbolic material — bounded advisory path must NOT activate. */
    symbolicUncertainty: boolean;
    /** True only for symbolic_creative_platform and personal_advisory_reflection route families. */
    isGoverning: boolean;
  } | null;
};

export interface BuildAuthoritativeSynthesisStateParams {
  sessionId: number;
  decisionState: DecisionState | null | undefined;
  validPhaseArtifacts: Array<{ phaseId: string; output: string }>;
  userInput: string;
  routeFamily: string | null;
  preSynthesisDecisionType?: "deterministic" | "conditional" | "underdetermined" | null;
  buyerVertical?: string | null;
  /** Conservative domain hint from caller's detectPromptDomain() call — used as step 3 in voice selection. */
  detectedDomain?: string | null;
  /**
   * Tone classification result for the session ingress input.
   * Populated from adaptiveIntelligence.toneClassification at synthesis time.
   * When absent, symbolic.toneCode is null.
   */
  toneClassification?: ToneClassificationResult | null;
  /**
   * Raw output string of phase 2 (symbolic/creative lens phase).
   * Used for inline extraction via LENS_HEADINGS — does NOT call the async DB writer.
   * When absent, symbolic extraction is skipped and symbolicUncertainty=true.
   */
  phase2Output?: string | null;
  publicationSignals?: {
    advisoryCauses?: string[];
    cannotCertifyReasons?: string[];
  } | null;
}

// ─── Task #2216 (Slice 4): additive composition augmentation ──────────────────
//
// Pure, deterministic derivation of the OPTIONAL composition fields from a
// MergedCapabilityDocument. Caller-gated: only invoked under
// featureFlags.additiveCapabilityCompositionV1 && mergedDoc.activeSet.isComposite.
// Does NOT touch any governing/authority field, so it can never satisfy
// _assHasGoverningFields. Excerpts are bounded to keep prompt size in check.
const _COMPOSITION_ASS_EXCERPT_CHAR_BUDGET = 400;

export function deriveCompositionAugmentation(
  mergedDoc: Pick<MergedCapabilityDocument, "capabilities" | "tensions">,
): {
  compositionAngleExcerpts: Array<{ routeFamily: string; excerpt: string }>;
  compositionHighTensions: Array<{ a: string; b: string; axis: string }>;
} {
  const compositionAngleExcerpts = mergedDoc.capabilities
    .filter(c => !c.isPrimary)
    .map(c => {
      const excerpt = c.phaseOutputs
        .map(o => o.output.trim())
        .filter(s => s.length > 0)
        .join("\n")
        .slice(0, _COMPOSITION_ASS_EXCERPT_CHAR_BUDGET);
      return { routeFamily: String(c.routeFamily), excerpt };
    })
    .filter(e => e.excerpt.length > 0);

  const compositionHighTensions = mergedDoc.tensions
    .filter(t => t.severity === "high")
    .map(t => ({ a: String(t.capabilityA), b: String(t.capabilityB), axis: t.axis }));

  return { compositionAngleExcerpts, compositionHighTensions };
}

// ─── Generic constraint patterns ──────────────────────────────────────────────

const GENERIC_CONSTRAINT_PATTERNS: RegExp[] = [
  /timing and tradeoff misalignment/i,
  /high-stakes governance/i,
  /key variables remain unresolved/i,
  /the decision tradeoff/i,
  /^generic constraint$/i,
];

export function isGenericConstraint(s: string | null | undefined): boolean {
  if (!s?.trim()) return false;
  return GENERIC_CONSTRAINT_PATTERNS.some(p => p.test(s.trim()));
}

// ─── Confidence score → label ─────────────────────────────────────────────────

function mapConfidenceLabel(
  score: number | null | undefined,
): "high" | "medium" | "low" | "insufficient" | null {
  if (score == null) return null;
  // decisionState.stability.confidenceScore is on a 0–100 scale, matching
  // decision-state.ts (e.g. default 100, capScore in 0..100 range).
  if (score >= 75) return "high";
  if (score >= 50) return "medium";
  if (score >= 25) return "low";
  return "insufficient";
}

// ─── Authority level ordinal (lower = more conservative) ─────────────────────

const AUTH_LEVEL_ORDINAL: Record<string, number> = {
  complete: 3,
  partial: 2,
  degraded: 1,
  insufficient: 0,
};

function lowerAuthorityLevel(
  a: "complete" | "partial" | "degraded" | "insufficient",
  b: "complete" | "partial" | "degraded" | "insufficient",
): "complete" | "partial" | "degraded" | "insufficient" {
  return AUTH_LEVEL_ORDINAL[a] <= AUTH_LEVEL_ORDINAL[b] ? a : b;
}

// ─── Phase output scoring ────────────────────────────────────────────────────

function scorePhaseOutput(output: string): number {
  let score = output.length;
  for (const section of REQUIRED_CANONICAL_SECTIONS) {
    if (output.includes(section)) score += 1000;
  }
  return score;
}

// ─── Domain voice profiles ────────────────────────────────────────────────────

interface VoiceConfig {
  forbiddenTone: string[];
  requiredEmphasis: string[];
}

const VOICE_CONFIGS: Record<VoiceProfile, VoiceConfig> = {
  legal: {
    forbiddenTone: ["generic disclaimer", "consult an attorney", "classroom summary", "broad legal explainer"],
    requiredEmphasis: ["exposure", "documentation", "adversarial risk"],
  },
  financial_compliance: {
    forbiddenTone: ["investment certainty", "autonomous trade framing", "generic financial education"],
    requiredEmphasis: ["fiduciary duty", "human oversight", "audit trail", "supervision"],
  },
  ai_governance: {
    forbiddenTone: ["AI hype", "vague ethics language", "generic governance lists"],
    requiredEmphasis: ["control", "documentation", "risk prioritization"],
  },
  regtech: {
    forbiddenTone: ["generic compliance summary", "unsupported legal certainty"],
    requiredEmphasis: ["procedural", "recordkeeping", "defensibility"],
  },
  legal_ops: {
    forbiddenTone: ["vendor marketing language", "AI productivity claims"],
    requiredEmphasis: ["operational", "privilege", "due diligence"],
  },
  media_skeptic: {
    forbiddenTone: ["self-congratulatory", "fake certainty", "revealing internals"],
    requiredEmphasis: ["falsifiability", "evidence burden", "verification limits"],
  },
  general: {
    forbiddenTone: [],
    requiredEmphasis: [],
  },
};

// ─── Voice profile inference ─────────────────────────────────────────────────
// Priority order (first match wins):
//   1. explicit buyerVertical from session/invite metadata
//   2. routeFamily → profile mapping
//   3. detectedDomain from caller's detectPromptDomain() result
//   4. conservative keyword inference from prompt text
//   5. general (default, no buyer context invented)

function inferVoiceProfileFromPrompt(userInput: string): VoiceProfile {
  const lower = userInput.toLowerCase();
  if (/\b(non.?compete|attorney|counsel|privilege|litigation|indemnif|liability|legal\s+exposure|breach\s+of\s+contract)\b/.test(lower)) return "legal";
  if (/\b(fiduciary|ria\b|investment\s+advis[eo]r?|aml|kyc|\bsec\b|\bfinra\b|suitability|supervision\s+review)\b/.test(lower)) return "financial_compliance";
  if (/\b(ai\s+governance|model\s+card|nist\s+ai|responsible\s+ai|ai\s+risk\s+frame|eu\s+ai\s+act|high.?risk\s+ai)\b/.test(lower)) return "ai_governance";
  if (/\b(regtech|recordkeeping\s+rule|regulator(y)?\s+report|audit\s+trail\s+require|sdn\s+screen|continuous\s+screen)\b/.test(lower)) return "regtech";
  if (/\b(legal\s+ops|legal\s+operations|legal\s+department|e.?discovery|matter\s+management|legal\s+tech)\b/.test(lower)) return "legal_ops";
  if (/\b(falsifiab|media\s+bias|misinformation|disinformation|fact.?check|journalism\s+standard)\b/.test(lower)) return "media_skeptic";
  return "general";
}

function mapRouteFamilyToVoice(routeFamily: string | null): VoiceProfile | null {
  if (!routeFamily) return null;
  // ethics-tradeoff route sits at the legal/ethical crossover — conservative legal voice is appropriate
  if (routeFamily === "decision_ethics_tradeoff") return "legal";
  return null;
}

function mapDetectedDomainToVoice(detectedDomain: string | null | undefined): VoiceProfile | null {
  if (!detectedDomain) return null;
  // Maps from detectPromptDomain() return values to voice profiles
  if (detectedDomain === "compliance") return "regtech";
  if (detectedDomain === "ethics") return "legal";
  return null;
}

function inferVoiceProfile(
  buyerVertical: string | null | undefined,
  routeFamily: string | null,
  userInput: string,
  detectedDomain?: string | null,
): VoiceProfile {
  // 1. Explicit buyerVertical from session/invite metadata
  if (buyerVertical?.trim()) {
    const v = buyerVertical.toLowerCase();
    if (v.includes("legal_ops") || v.includes("legal ops")) return "legal_ops";
    if (v.includes("legal")) return "legal";
    if (v.includes("compliance") || v.includes("ria") || v.includes("financial")) return "financial_compliance";
    if (v.includes("ai_gov") || v.includes("ai governance")) return "ai_governance";
    if (v.includes("regtech")) return "regtech";
    if (v.includes("media")) return "media_skeptic";
  }
  // 2. routeFamily mapping
  const fromRoute = mapRouteFamilyToVoice(routeFamily);
  if (fromRoute) return fromRoute;
  // 3. detectedDomain from caller's detectPromptDomain()
  const fromDomain = mapDetectedDomainToVoice(detectedDomain);
  if (fromDomain) return fromDomain;
  // 4. Lexical fallback: covers legal/financial vocabulary not surfaced by detectPromptDomain()'s
  //    decision/compliance/startup taxonomy. detectPromptDomain emits "compliance" and "ethics"
  //    but does NOT emit "legal" or "financial_compliance" directly. Without this step, prompts
  //    containing attorney/non-compete/fiduciary/FINRA keywords would fall through to "general".
  //    This step is intentional and conservative — no domain is invented; only explicit lexical
  //    matches trigger a non-general voice.
  return inferVoiceProfileFromPrompt(userInput);
}

// ─── Authority level derivation ──────────────────────────────────────────────

function deriveAuthorityLevelFromDS(
  ds: DecisionState,
): "complete" | "partial" | "degraded" {
  const governingFields = [ds.finalDecision, ds.dominantConstraint, ds.primaryRisk];
  const populated = governingFields.filter(f => f?.trim()).length;
  if (populated === 3) return "complete";
  if (populated >= 1) return "partial";
  return "degraded";
}

function preSynthesisTypeToLevel(
  t: "deterministic" | "conditional" | "underdetermined" | null | undefined,
): "complete" | "partial" | "degraded" | null {
  if (t === "deterministic") return "complete";
  if (t === "conditional") return "partial";
  if (t === "underdetermined") return "degraded";
  return null;
}

// ─── Main builder ────────────────────────────────────────────────────────────

export function buildAuthoritativeSynthesisState(
  params: BuildAuthoritativeSynthesisStateParams,
): AuthoritativeSynthesisState {
  const {
    sessionId,
    decisionState: ds,
    validPhaseArtifacts,
    userInput,
    routeFamily,
    buyerVertical,
    publicationSignals,
  } = params;

  const cannotCertifyReasons: string[] = [...(publicationSignals?.cannotCertifyReasons ?? [])];
  const advisoryCauses: string[] = [...(publicationSignals?.advisoryCauses ?? [])];

  // ── preSynthesisDecisionType: derive internally from DS when not provided by caller ─────────
  // Callers that have this signal available (e.g. post-validation stability verdict) may pass it
  // explicitly. When not provided, we derive conservatively from the DecisionState's stability
  // fields so authority-level fidelity is preserved without threading requirements at every call site.
  let preSynthesisDecisionType = params.preSynthesisDecisionType ?? null;
  if (!preSynthesisDecisionType && ds) {
    const stabVerdict = ds.stability?.stabilityVerdict;
    const volatility = ds.stability?.volatilityLevel;
    // confidenceScore is 0–100. A missing score is NOT evidence of high
    // confidence — treating absent measurement as maximum confidence would
    // manufacture unmeasured certainty. Fail toward caution: an absent score
    // hedges authority to "conditional" (partial), while measured low/unstable
    // signals still drive the stronger "underdetermined" downgrade.
    // (Task #2228 WS3 — do not imply an unmeasured confidence value.)
    const hasConfScore = typeof ds.stability?.confidenceScore === "number";
    const confScore = hasConfScore ? (ds.stability?.confidenceScore ?? null) : null;
    if (stabVerdict === "unstable" || (confScore !== null && confScore < 40)) {
      preSynthesisDecisionType = "underdetermined";
    } else if (
      volatility === "high" ||
      (confScore !== null && confScore < 65) ||
      !hasConfScore
    ) {
      preSynthesisDecisionType = "conditional";
    }
    // else: remains null → preSynthesisTypeToLevel returns null → no authority downgrade
  }

  // ── Governing fields ──────────────────────────────────────────────────────

  const governing: AuthoritativeSynthesisState["governing"] = {};
  let governingSource: AuthoritativeSynthesisState["synthesisAuthority"]["governingSource"] = "validated_phase_outputs";
  let authorityLevel: "complete" | "partial" | "degraded" | "insufficient" = "insufficient";

  if (ds) {
    governingSource = "decision_state";

    // finalDecision
    if (ds.finalDecision?.trim()) {
      governing.finalDecision = ds.finalDecision;
    } else {
      cannotCertifyReasons.push("missing_final_decision");
    }

    // dominantConstraint — attempt generic repair first
    const rawDC = ds.dominantConstraint?.trim() ?? null;
    if (rawDC) {
      const isGeneric = isGenericConstraint(rawDC);
      if (isGeneric) {
        const repaired = ds.constraintSelection?.dominant?.trim();
        if (repaired && !isGenericConstraint(repaired)) {
          governing.dominantConstraint = repaired;
        } else {
          // Keep original but mark as low confidence
          governing.dominantConstraint = rawDC;
          if (!cannotCertifyReasons.includes("generic_dominant_constraint")) {
            cannotCertifyReasons.push("generic_dominant_constraint");
          }
        }
      } else {
        governing.dominantConstraint = rawDC;
      }
    } else {
      cannotCertifyReasons.push("missing_dominant_constraint");
    }

    // primaryRisk
    if (ds.primaryRisk?.trim()) {
      governing.primaryRisk = ds.primaryRisk;
    } else {
      cannotCertifyReasons.push("missing_primary_risk");
    }

    // recommendedAction
    const recAction =
      ds.execution?.doThisNow?.trim() ?? ds.execution?.doThisNext?.trim() ?? null;
    if (recAction) governing.recommendedAction = recAction;

    // reversalThreshold
    const reversalThreshold =
      ds.stability?.reversalThreshold?.trim() ??
      ds.pressure?.breakpoint?.trim() ??
      ds.pressure?.criticalFailureMode?.trim() ??
      null;
    if (reversalThreshold) governing.reversalThreshold = reversalThreshold;

    // confidence
    governing.confidenceScore = ds.stability?.confidenceScore;
    governing.confidenceLabel = mapConfidenceLabel(ds.stability?.confidenceScore);
    governing.stabilityVerdict = ds.stability?.stabilityVerdict;

    // authority level — take the more conservative of DS-derived and preSynthesisType
    const dsLevel = deriveAuthorityLevelFromDS(ds);
    const psLevel = preSynthesisTypeToLevel(preSynthesisDecisionType);
    authorityLevel = psLevel ? lowerAuthorityLevel(dsLevel, psLevel) : dsLevel;
  } else {
    // DS absent: per spec, governing source falls back to phase outputs and authority is "degraded".
    // "insufficient" is reserved for the caller to signal the whole ASS is unusable — not for DS-null.
    // preSynthesisDecisionType can lower authority further (underdetermined stays "degraded").
    governingSource = "validated_phase_outputs";
    cannotCertifyReasons.push("no_decision_state");
    const psLevel = preSynthesisTypeToLevel(preSynthesisDecisionType);
    authorityLevel = psLevel ? lowerAuthorityLevel("degraded", psLevel) : "degraded";
  }

  // If DS existed but all governing fields are null/empty, degrade governing source.
  // A DecisionState with no usable fields is no better than phase prose.
  if (governingSource === "decision_state") {
    const hasAnyGoverningField = !!(
      governing.finalDecision?.trim() ||
      governing.dominantConstraint?.trim() ||
      governing.primaryRisk?.trim() ||
      governing.recommendedAction?.trim() ||
      governing.reversalThreshold?.trim()
    );
    if (!hasAnyGoverningField) {
      governingSource = "validated_phase_outputs";
      authorityLevel = "degraded";
      if (!cannotCertifyReasons.includes("all_governing_fields_empty")) {
        cannotCertifyReasons.push("all_governing_fields_empty");
      }
    }
  }

  // ── Phase evidence ──────────────────────────────────────────────────────────

  const cleanArtifacts = validPhaseArtifacts.filter(p => p.output && p.output.length > 20);
  const scoredArtifacts = cleanArtifacts
    .map(p => ({ ...p, score: scorePhaseOutput(p.output) }))
    .sort((a, b) => b.score - a.score);

  const strongestSupport = scoredArtifacts.slice(0, 2).map(p => p.output.slice(0, 500));
  const weakestSupport = scoredArtifacts.slice(-2).map(p => p.output.slice(0, 200));

  const unresolvedAssumptions = (ds?.assumptionStatus?.assumptions ?? [])
    .filter((a: Assumption) =>
      a.confidence === "low" || (a.confidence as string).toLowerCase() === "low",
    )
    .map((a: Assumption) => a.text);

  const contradictionOutcome =
    ds && ds.stability.contradictionCount > 0
      ? `${ds.stability.contradictionCount} contradiction(s) detected during analysis`
      : null;

  // ── Phase excerpt selection ─────────────────────────────────────────────────

  const lastOverrideSourcePhase =
    ds?.overrideAuditTrail?.length
      ? ds.overrideAuditTrail[ds.overrideAuditTrail.length - 1].sourcePhase
      : null;

  // Contradiction-role mapping: phases that appear in overrideAuditTrail as sourcePhase
  // (but are NOT the last/governing override) triggered a contradiction and overrule.
  const contradictionPhaseIds = new Set<string>(
    (ds?.overrideAuditTrail ?? [])
      .slice(0, -1)
      .map(e => e.sourcePhase)
      .filter((p): p is string => !!p),
  );

  const MAX_EXCERPTS = 6;
  const EXCERPT_CHAR_LIMIT = 1800;

  const selectedPhaseExcerpts: AuthoritativeSynthesisState["support"]["selectedPhaseExcerpts"] = [];
  const excludedSignals: AuthoritativeSynthesisState["support"]["excludedSignals"] = [];

  for (const artifact of scoredArtifacts.slice(0, MAX_EXCERPTS)) {
    let role: "governing" | "supporting" | "contradiction" | "risk" | "action" | "uncertainty" =
      "supporting";
    if (lastOverrideSourcePhase && artifact.phaseId === lastOverrideSourcePhase) {
      role = "governing";
    } else if (contradictionPhaseIds.has(artifact.phaseId)) {
      role = "contradiction";
    } else if (/risk|exposure|failure|vulnerability/i.test(artifact.output.slice(0, 200))) {
      role = "risk";
    }
    selectedPhaseExcerpts.push({
      phaseId: artifact.phaseId,
      role,
      excerpt: artifact.output.slice(0, EXCERPT_CHAR_LIMIT),
    });
  }

  for (const artifact of scoredArtifacts.slice(MAX_EXCERPTS)) {
    excludedSignals.push({ phaseId: artifact.phaseId, reason: "below_excerpt_rank" });
  }

  // ── Voice profile ───────────────────────────────────────────────────────────

  const voiceProfile = inferVoiceProfile(buyerVertical, routeFamily, userInput, params.detectedDomain);
  const voiceConfig = VOICE_CONFIGS[voiceProfile];

  // ── Symbolic section ───────────────────────────────────────────────────────
  const SYMBOLIC_GOVERNING_ROUTES = new Set(["symbolic_creative_platform", "personal_advisory_reflection"]);
  const isSymbolicGoverning = routeFamily != null && SYMBOLIC_GOVERNING_ROUTES.has(routeFamily);

  let _symbolic: AuthoritativeSynthesisState["symbolic"] = null;

  if (isSymbolicGoverning) {
    const allSymbols: string[] = [];
    const allBasis: string[] = [];
    let emotionalFrame: string | null = null;
    let archetype: string | null = null;

    if (params.phase2Output && params.phase2Output.trim().length > 0) {
      for (const [lens, headings] of Object.entries(LENS_HEADINGS)) {
        const upper = params.phase2Output.toUpperCase();
        let startIdx = -1;
        let matchedHeading = "";
        for (const h of headings) {
          const idx = upper.indexOf(h);
          if (idx !== -1 && (startIdx === -1 || idx < startIdx)) {
            startIdx = idx;
            matchedHeading = h;
          }
        }
        if (startIdx === -1) continue;
        const afterHeading = startIdx + matchedHeading.length;
        const allH = Object.values(LENS_HEADINGS).flat();
        let endIdx = params.phase2Output.length;
        const upperAfter = upper.slice(afterHeading);
        for (const h of allH) {
          if (h === matchedHeading) continue;
          const ni = upperAfter.indexOf(h);
          if (ni !== -1 && ni + afterHeading < endIdx) endIdx = ni + afterHeading;
        }
        const section = params.phase2Output.slice(afterHeading, endIdx).trim().slice(0, 3000);
        if (!section) continue;

        const extracted = extractSymbolsFromSection(section);
        if (extracted.length > 0) {
          for (const s of extracted) { if (!allSymbols.includes(s)) allSymbols.push(s); }
          allBasis.push(section.slice(0, 400));
          if (!emotionalFrame) emotionalFrame = lens;
          if (!archetype) {
            const phraseMatch = section.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/);
            if (phraseMatch) archetype = phraseMatch[1];
          }
        }
      }
    }

    const toneCodeLabel = params.toneClassification
      ? (TONE_CODE_LABELS[params.toneClassification.toneCode] ?? null)
      : null;

    _symbolic = {
      symbols: allSymbols.slice(0, 30),
      emotionalFrame,
      toneCode: toneCodeLabel,
      archetype,
      symbolicBasis: allBasis.slice(0, 3),
      symbolicUncertainty: allSymbols.length === 0,
      isGoverning: true,
    };
  }

  // ── Invariant guard: evidence must always be a defined object ──────────────
  // Every field is initialized with a safe default here so that:
  //   1. No caller can crash on `ass.evidence.X` — even if a future refactor
  //      removes the explicit initialization above, the ?? fallbacks fire.
  //   2. `_assHasGoverningFields` does not check `evidence`, so any ASS that
  //      passes that check but was built from an old serialized object (without
  //      evidence) would previously reach `_augmentAssWithCompositionData` with
  //      evidence === undefined and crash. The explicit `?? []` / `?? null`
  //      guards close that gap at the factory level for all newly built objects.
  const _evidence: AuthoritativeSynthesisState["evidence"] = {
    strongestSupport: strongestSupport ?? [],
    weakestSupport: weakestSupport ?? [],
    unresolvedAssumptions: unresolvedAssumptions ?? [],
    contradictionOutcome: contradictionOutcome ?? null,
    groundingStatus: ds?.stability?.stabilityVerdict ?? null,
  };

  return {
    sessionId,
    routeFamily,
    userQuestion: userInput,
    governing,
    evidence: _evidence,
    synthesisAuthority: {
      governingSource,
      authorityLevel,
      advisoryCauses,
      cannotCertifyReasons,
    },
    domain: {
      buyerVertical: buyerVertical ?? null,
      voiceProfile,
      forbiddenTone: voiceConfig.forbiddenTone,
      requiredEmphasis: voiceConfig.requiredEmphasis,
    },
    support: {
      selectedPhaseExcerpts,
      excludedSignals,
    },
    symbolic: _symbolic,
  };
}
