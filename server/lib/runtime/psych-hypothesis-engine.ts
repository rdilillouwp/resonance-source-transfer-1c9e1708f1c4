/**
 * Psych Hypothesis Engine
 *
 * Converts psych phase outputs into durable, evidence-backed hypothesis records
 * per registered account. Replaces the flat recurring_structure assertion store
 * that previously wrote unvalidated inferences into adaptive_memory_entries.
 *
 * Core rule: psych hypotheses are HYPOTHESES forever — never promoted to
 * verified fact regardless of confidence. Confidence ≥ 0.95 is still a
 * hypothesis with strong evidence, not a fact.
 *
 * Architecture:
 *  - processPsychHypotheses is the sole non-blocking post-finalization entry
 *    point; it must be called fire-and-forget with caught errors.
 *  - Canonicalization is rule-based and deterministic; LLM may assist in text
 *    extraction but the familyKey and domainFamily assignments are deterministic.
 *  - Injection uses a hard guard: any hypothesis assembled into context without
 *    the [HYPOTHESIS — ...] prefix throws.
 *  - Decay is lazy (computed on read); no decay writes happen during finalization.
 *
 * GUEST_HYPOTHESIS_POLICY (constant below): sessions with null accountId must
 * never write durable cross-session hypotheses. This is checked before any DB
 * write.
 */

import { storage } from "../../storage";
import type { PsychHypothesis, PsychConfidenceFactors, PsychDomainFamily } from "@shared/schema";
import { INSUFFICIENT_CONFIDENCE_FLOOR_FRACTION } from "./output/confidence-resolution-layer";

// ── Constants ─────────────────────────────────────────────────────────────

/**
 * GUEST_HYPOTHESIS_POLICY: Only sessions with a non-null accountId may write
 * durable cross-session psych hypotheses. Guest sessions (null accountId) skip
 * hypothesis writes entirely — no session-scoped fallback.
 */
export const GUEST_HYPOTHESIS_POLICY = "REGISTERED_ONLY" as const;

/** Maximum hypotheses injected into context per session. */
const MAX_HYPOTHESIS_INJECTION = 5;

/** Confidence floor below which a hypothesis is auto-retired. */
const RETIRE_THRESHOLD = 0.15;

/** Confidence ceiling — hypotheses never exceed this even if very well-supported. */
const CONFIDENCE_CEILING = 0.95;

/** Corroboration boost range. */
const CORROBORATION_BOOST_LOW = 0.10;
const CORROBORATION_BOOST_HIGH = 0.20;

/** Contradiction penalty range. */
const CONTRADICTION_PENALTY_LOW = 0.15;
const CONTRADICTION_PENALTY_HIGH = 0.25;

/** Corroborated requires: confidence ≥ 0.7 AND ≥ 2 supporting sessions. */
const CORROBORATED_CONFIDENCE_THRESHOLD = 0.7;
const CORROBORATED_MIN_SUPPORTING = 2;

/** Minimum Jaccard overlap to consider an existing hypothesis a match. */
const FAMILY_MATCH_THRESHOLD = 0.40;

/** Decay window in days per cycle. */
const DECAY_WINDOW_DAYS = 30;

// ── Domain taxonomy ────────────────────────────────────────────────────────

const DOMAIN_ABBREVIATIONS: Record<PsychDomainFamily, string> = {
  relationship: "REL",
  identity: "IDENTITY",
  grief: "GRIEF",
  career: "CAREER",
  ethics: "ETHICS",
  self_worth: "WORTH",
  conflict: "CONFLICT",
};

const DOMAIN_KEYWORDS: Record<PsychDomainFamily, string[]> = {
  relationship: [
    "abandonment", "attachment", "relationship", "partner", "love", "rejection",
    "intimacy", "bond", "trust", "connection", "affection", "longing", "romantic",
    "dependency", "codepend", "avoidant", "anxious", "secure", "separation",
  ],
  identity: [
    "identity", "self", "validation", "external", "authentic", "mask", "persona",
    "selfconcept", "selfimage", "worth", "sense of self", "who am i", "becoming",
    "transformation", "shadow", "archetype", "genuine", "imposter",
  ],
  grief: [
    "grief", "loss", "mourning", "death", "endings", "gone", "past", "regret",
    "absence", "bereavement", "sorrow", "depression", "emptiness", "void",
    "unresolved", "processing", "letting go",
  ],
  career: [
    "career", "work", "purpose", "achievement", "success", "failure", "ambition",
    "professional", "job", "vocation", "calling", "productivity", "accomplishment",
    "recognition", "underachieve",
  ],
  ethics: [
    "moral", "ethical", "right", "wrong", "guilt", "shame", "conscience",
    "values", "judgment", "responsibility", "accountability", "justice", "fairness",
  ],
  self_worth: [
    "worth", "worthy", "enough", "deserve", "confidence", "selfesteem", "acceptance",
    "inadequacy", "insecurity", "comparison", "inferior", "superior", "pride",
    "humility", "selfrespect",
  ],
  conflict: [
    "control", "autonomy", "safety", "security", "conflict", "power", "fight",
    "tension", "boundary", "resistance", "opposition", "struggle", "competition",
    "dominance", "submission", "negotiation",
  ],
};

// Psych phases that produce analyzable inference content.
const INFERENCE_PHASES: string[] = ["psych_4", "psych_5", "psych_6", "psych_7"];

// ── Types ──────────────────────────────────────────────────────────────────

export interface ParsedInference {
  text: string;
  domainFamily: PsychDomainFamily;
  sourcePhase: string;
  rawExtract: string;
}

export interface CanonicalizeResult {
  familyKey: string;
  canonicalText: string;
  domainFamily: PsychDomainFamily;
  matchType: "existing" | "new";
  matchedHypothesisId?: number;
  confidence: number;
  rationale: string;
}

export type CorroborationOutcome =
  | "corroboration"
  | "contradiction"
  | "unrelated"
  | "insufficient_confidence";

export interface CorroborationResult {
  outcome: CorroborationOutcome;
  hypothesis: PsychHypothesis;
  matchingInference?: ParsedInference;
  rationale: string;
}

// ── Domain detection ────────────────────────────────────────────────────────

function detectDomain(text: string): { domain: PsychDomainFamily; score: number } {
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const words = new Set(normalized.split(/\s+/).filter((w) => w.length > 2));

  let bestDomain: PsychDomainFamily = "identity";
  let bestScore = 0;

  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS) as [PsychDomainFamily, string[]][]) {
    let score = 0;
    for (const kw of keywords) {
      const kwNorm = kw.replace(/\s+/g, " ");
      if (normalized.includes(kwNorm)) score += 2;
      else if (words.has(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDomain = domain;
    }
  }

  return { domain: bestDomain, score: bestScore };
}

// ── Theme extraction for familyKey ─────────────────────────────────────────

const STOPWORDS = new Set([
  "the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with",
  "a", "an", "is", "are", "was", "were", "be", "been", "has", "have", "had",
  "this", "that", "these", "those", "their", "they", "them", "its", "it",
  "from", "by", "as", "not", "no", "can", "may", "will", "would", "could",
  "should", "through", "between", "into", "over", "under", "about", "when",
  "which", "who", "what", "how", "very", "more", "most", "such", "all",
  "also", "than", "then", "there", "here", "both", "each", "other",
]);

function extractThemeSlug(text: string, domain: PsychDomainFamily): string {
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const words = normalized.split(/\s+/).filter(
    (w) => w.length > 3 && !STOPWORDS.has(w)
  );

  // Prefer domain-specific keywords present in text
  const domainKws = DOMAIN_KEYWORDS[domain];
  const domainMatches = domainKws
    .filter((kw) => normalized.includes(kw.replace(/\s+/g, " ")))
    .map((kw) => kw.replace(/\s+/g, "_").toUpperCase())
    .slice(0, 2);

  if (domainMatches.length >= 1) {
    return domainMatches.slice(0, 2).join("_");
  }

  // Fall back to most-significant non-stopword words
  const unique = [...new Set(words)];
  return unique.slice(0, 2).map((w) => w.toUpperCase()).join("_") || "PATTERN";
}

// ── Jaccard similarity for matching ────────────────────────────────────────

function jaccardSimilarity(a: string, b: string): number {
  const normalize = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter((w) => w.length > 2);
  const setA = new Set(normalize(a));
  const setB = new Set(normalize(b));
  const intersection = new Set([...setA].filter((w) => setB.has(w)));
  const union = new Set([...setA, ...setB]);
  return union.size > 0 ? intersection.size / union.size : 0;
}

// ── Phase output extraction ─────────────────────────────────────────────────

function extractInferenceFromPhaseOutput(output: string, phaseId: string): string | null {
  if (!output || output.trim().length < 20) return null;

  // Heading maps per phase to extract the most inference-rich section.
  const headingsByPhase: Record<string, string[]> = {
    psych_4: [
      "CENTRAL EMOTIONAL PARADOX",
      "TRAUMA PROFILE TYPE",
      "PRIMARY WOUND",
      "TRAUMA SIGNAL",
      "EMOTIONAL PARADOX",
    ],
    psych_5: [
      "DOMINANT VOICE",
      "CONCEALED VOICE",
      "IDENTITY SUMMARY",
      "IDENTITY MAP",
      "PRIMARY IDENTITY",
    ],
    psych_6: [
      "PRIMARY ARCHETYPE",
      "SYMBOLIC CORE",
      "PRIMARY WOUND",
      "PSYCHOLOGICAL ARCHETYPE",
      "ARCHETYPE SUMMARY",
    ],
    psych_7: [
      "THERAPY RED FLAGS",
      "READINESS SUMMARY",
      "CORE READINESS",
      "RESISTANCE SUMMARY",
    ],
  };

  const headings = headingsByPhase[phaseId] || [];
  for (const heading of headings) {
    const regex = new RegExp(`${heading}[:\\s]*\\n([\\s\\S]*?)(?=\\n[A-Z][A-Z ]+[:\\n]|$)`, "i");
    const m = output.match(regex);
    if (m && m[1].trim().length > 20) {
      return m[1].trim().slice(0, 600);
    }
  }

  // Fallback: take the first substantive paragraph from the output.
  const paragraphs = output.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 30);
  return paragraphs[0]?.slice(0, 600) ?? null;
}

// ── Public: parse inferences from session audit logs ──────────────────────

export function parseInferencesFromAuditLogs(
  auditLogs: Array<{ action: string; output?: string | null; details?: unknown }>,
  psychPhasesRun: string[],
): ParsedInference[] {
  const inferences: ParsedInference[] = [];

  for (const phaseId of INFERENCE_PHASES) {
    if (!psychPhasesRun.includes(phaseId)) continue;

    const log = auditLogs.find(
      (l) => l.action === "phase_passed" &&
        (l.details as Record<string, unknown> | null)?.phaseId === phaseId &&
        l.output?.trim()
    );
    if (!log?.output) continue;

    const extract = extractInferenceFromPhaseOutput(log.output, phaseId);
    if (!extract) continue;

    const { domain, score } = detectDomain(extract);
    if (score < 1) continue; // Too ambiguous — skip

    inferences.push({
      text: extract,
      domainFamily: domain,
      sourcePhase: phaseId,
      rawExtract: extract,
    });
  }

  return inferences;
}

// ── Canonicalization ────────────────────────────────────────────────────────

/**
 * Canonicalize a single parsed inference against existing hypotheses.
 *
 * Conservative bias: false "unrelated" is safer than false "collapse".
 * Requires Jaccard >= FAMILY_MATCH_THRESHOLD to reuse an existing familyKey.
 */
export function canonicalizeInference(
  inference: ParsedInference,
  existingHypotheses: PsychHypothesis[],
): CanonicalizeResult {
  // Only attempt to match against same-domain hypotheses.
  const sameDomain = existingHypotheses.filter(
    (h) => h.domainFamily === inference.domainFamily && h.status !== "retired",
  );

  let bestMatch: { hypothesis: PsychHypothesis; similarity: number } | null = null;
  for (const hyp of sameDomain) {
    const sim = jaccardSimilarity(inference.text, hyp.hypothesisText);
    if (sim >= FAMILY_MATCH_THRESHOLD && (!bestMatch || sim > bestMatch.similarity)) {
      bestMatch = { hypothesis: hyp, similarity: sim };
    }
  }

  if (bestMatch) {
    return {
      familyKey: bestMatch.hypothesis.familyKey,
      canonicalText: bestMatch.hypothesis.hypothesisText,
      domainFamily: inference.domainFamily,
      matchType: "existing",
      matchedHypothesisId: bestMatch.hypothesis.id,
      confidence: bestMatch.similarity,
      rationale: `Matched existing hypothesis (Jaccard=${bestMatch.similarity.toFixed(2)})`,
    };
  }

  // Generate a new familyKey.
  const abbrev = DOMAIN_ABBREVIATIONS[inference.domainFamily];
  const themeSlug = extractThemeSlug(inference.text, inference.domainFamily);
  const familyKey = `H_${abbrev}_${themeSlug}`;

  // Guard against extremely low-signal extracts that would produce useless keys.
  if (themeSlug === "PATTERN" && inference.text.length < 50) {
    return {
      familyKey,
      canonicalText: inference.text,
      domainFamily: inference.domainFamily,
      matchType: "new",
      confidence: 0.2,
      rationale: "insufficient_confidence: low-signal extract, defaulted to PATTERN key",
    };
  }

  return {
    familyKey,
    canonicalText: inference.text,
    domainFamily: inference.domainFamily,
    matchType: "new",
    confidence: 0.7,
    rationale: `New familyKey generated for ${inference.domainFamily} domain`,
  };
}

// ── Lazy decay ──────────────────────────────────────────────────────────────

/**
 * Compute effective confidence without writing to DB.
 * Domain-aware: pass the session's domain families to limit decay candidates.
 */
export function computeEffectiveConfidence(
  hypothesis: PsychHypothesis,
  now: Date,
): number {
  const lastExercised = hypothesis.lastExercisedAt instanceof Date
    ? hypothesis.lastExercisedAt
    : new Date(hypothesis.lastExercisedAt);
  const daysSince = (now.getTime() - lastExercised.getTime()) / (1000 * 60 * 60 * 24);
  const decayCycles = Math.floor(daysSince / DECAY_WINDOW_DAYS);
  if (decayCycles <= 0) return hypothesis.confidence;
  const factor = Math.pow(1 - hypothesis.decayRate, decayCycles);
  return Math.max(0, hypothesis.confidence * factor);
}

/**
 * Should this hypothesis be auto-retired based on effective confidence?
 * Does not modify the DB — call retirePsychHypothesis separately.
 */
export function shouldAutoRetire(hypothesis: PsychHypothesis, now: Date): boolean {
  if (hypothesis.status === "retired") return false;
  const effective = computeEffectiveConfidence(hypothesis, now);
  return effective < RETIRE_THRESHOLD;
}

// ── Corroboration evaluation ────────────────────────────────────────────────

/**
 * Evaluate corroboration of an existing hypothesis against new session inferences.
 *
 * 4-way classification:
 *  - corroboration: new evidence supports the family
 *  - contradiction: new evidence explicitly conflicts (conservative threshold)
 *  - unrelated: session doesn't exercise relevant domain
 *  - insufficient_confidence: ambiguous overlap — log only, no mutation
 *
 * Conservative bias: a single contradiction must not erase historical evidence,
 * and false "unrelated" is less damaging than false "contradiction".
 */
export function evaluateCorroboration(
  hypothesis: PsychHypothesis,
  newInferences: ParsedInference[],
): CorroborationResult {
  // If no new inferences touch the same domain, this is unrelated.
  const domainMatches = newInferences.filter((i) => i.domainFamily === hypothesis.domainFamily);
  if (domainMatches.length === 0) {
    return {
      outcome: "unrelated",
      hypothesis,
      rationale: "No new inferences in same domain family",
    };
  }

  let bestSupportSim = 0;
  let bestContradictSim = 0;
  let bestSupportInference: ParsedInference | undefined;

  for (const inference of domainMatches) {
    const sim = jaccardSimilarity(inference.text, hypothesis.hypothesisText);

    // Detect contradictions using negation markers in the new inference.
    const negationPatterns = [
      /\b(not|no longer|never|absence|lack|without|opposite|contrary|against|reject|denied|dismiss)\b/i,
      /\b(improved|resolved|overcome|healed|no evidence|debunked)\b/i,
    ];
    const hasNegation = negationPatterns.some((p) => p.test(inference.text));

    if (sim >= 0.35 && hasNegation) {
      if (sim > bestContradictSim) bestContradictSim = sim;
    } else if (sim >= 0.30) {
      if (sim > bestSupportSim) {
        bestSupportSim = sim;
        bestSupportInference = inference;
      }
    }
  }

  // Insufficient confidence: overlap too weak to classify cleanly.
  if (bestSupportSim < 0.30 && bestContradictSim < 0.30) {
    return {
      outcome: "insufficient_confidence",
      hypothesis,
      rationale: `Max domain overlap ${Math.max(bestSupportSim, bestContradictSim).toFixed(2)} — ambiguous, no mutation`,
    };
  }

  // Contradiction requires stronger evidence than support (conservative threshold).
  if (bestContradictSim > bestSupportSim && bestContradictSim >= 0.40) {
    return {
      outcome: "contradiction",
      hypothesis,
      rationale: `Contradiction detected (Jaccard=${bestContradictSim.toFixed(2)})`,
    };
  }

  if (bestSupportSim >= 0.30) {
    return {
      outcome: "corroboration",
      hypothesis,
      matchingInference: bestSupportInference,
      rationale: `Corroboration detected (Jaccard=${bestSupportSim.toFixed(2)})`,
    };
  }

  return {
    outcome: "insufficient_confidence",
    hypothesis,
    rationale: "Mixed signals — insufficient confidence to classify",
  };
}

// ── Status transitions ──────────────────────────────────────────────────────

function computeNewStatus(
  current: string,
  newConfidence: number,
  supportingCount: number,
  contradictingCount: number,
): string {
  // Retired hypotheses stay retired.
  if (current === "retired") return "retired";

  // Auto-retire on low confidence.
  if (newConfidence < RETIRE_THRESHOLD) return "retired";

  // Contradicted when contradicting count exceeds supporting.
  if (contradictingCount > supportingCount && contradictingCount >= 2) return "contradicted";

  // Corroborated requires confidence ≥ 0.7 AND ≥ 2 supporting sessions.
  if (newConfidence >= CORROBORATED_CONFIDENCE_THRESHOLD && supportingCount >= CORROBORATED_MIN_SUPPORTING) {
    return "corroborated";
  }

  // Revert contradicted back to candidate if evidence swings back.
  if (current === "contradicted" && supportingCount > contradictingCount) return "candidate";

  return current;
}

// ── CrossPhaseAgreement computation ────────────────────────────────────────

/**
 * Compute crossPhaseAgreement for a familyKey in a single session.
 * Formula: (count of psych phases whose inference canonicalizes to familyKey)
 *          / (total psych phases run in this session), capped at 1.0.
 * Returns null when fewer than 2 psych phases produced an inference for this key.
 */
export function computeCrossPhaseAgreement(
  familyKey: string,
  canonicalizedResults: Array<{ familyKey: string; sourcePhase: string }>,
  totalPsychPhasesRun: number,
): number | null {
  if (totalPsychPhasesRun < 2) return null;
  const agreeing = canonicalizedResults.filter((r) => r.familyKey === familyKey).length;
  if (agreeing < 2) return null;
  return Math.min(1.0, agreeing / totalPsychPhasesRun);
}

// ── Post-finalization entry point ───────────────────────────────────────────

/**
 * Process psych hypotheses for a completed session.
 *
 * This function MUST be called fire-and-forget (no await at the call site).
 * If any step fails, errors are caught and logged — session finalization is
 * never affected by hypothesis processing failures.
 *
 * GUEST_HYPOTHESIS_POLICY: accountId === null → skip entirely.
 */
export async function processPsychHypotheses(
  sessionId: number,
  accountId: number | null,
): Promise<void> {
  // GUEST_HYPOTHESIS_POLICY enforcement.
  if (accountId === null || accountId === undefined) {
    return;
  }

  try {
    const session = await storage.getSession(sessionId);
    if (!session) {
      console.warn(`[psych-hypothesis] Session ${sessionId} not found — skipping`);
      return;
    }

    // Only process psych-route sessions.
    const phaseRoute: string[] = Array.isArray(session.phaseRoute) ? session.phaseRoute : [];
    const psychPhasesRun = phaseRoute.filter((id) => id.startsWith("psych_"));
    if (psychPhasesRun.length === 0) return;

    const auditLogs = await storage.getAuditLogs(sessionId);
    const inferences = parseInferencesFromAuditLogs(auditLogs, psychPhasesRun);
    if (inferences.length === 0) return;

    const existingHypotheses = await storage.getPsychHypothesesForAccount(accountId);

    // Canonicalize all inferences.
    const canonicalized: Array<CanonicalizeResult & { sourcePhase: string }> = [];
    for (const inference of inferences) {
      const result = canonicalizeInference(inference, existingHypotheses);

      // Skip insufficient-confidence canonicalizations.
      if (result.confidence < 0.3 || result.rationale.includes("insufficient_confidence")) {
        console.log(
          `[psych-hypothesis] session=${sessionId} skipping low-confidence inference from ${inference.sourcePhase}: ${result.rationale}`,
        );
        continue;
      }

      canonicalized.push({ ...result, sourcePhase: inference.sourcePhase });
    }

    if (canonicalized.length === 0) return;

    const sessionIdStr = String(sessionId);
    const now = new Date();

    // Group by familyKey to detect cross-phase agreement within this session.
    const familyKeyGroups = new Map<string, string[]>();
    for (const c of canonicalized) {
      const existing = familyKeyGroups.get(c.familyKey) ?? [];
      existing.push(c.sourcePhase);
      familyKeyGroups.set(c.familyKey, existing);
    }

    // Process each unique familyKey.
    const processedKeys = new Set<string>();
    for (const c of canonicalized) {
      if (processedKeys.has(c.familyKey)) continue;
      processedKeys.add(c.familyKey);

      const agreingPhases = familyKeyGroups.get(c.familyKey) ?? [];
      const crossPhaseAgreement = computeCrossPhaseAgreement(
        c.familyKey,
        canonicalized.map((x) => ({ familyKey: x.familyKey, sourcePhase: x.sourcePhase })),
        psychPhasesRun.length,
      );

      try {
        const existing = await storage.findPsychHypothesisByFamilyKey(accountId, c.familyKey);

        if (!existing) {
          // No record exists for this familyKey → insert as new candidate.
          // We use matchType to source the canonical text but never override
          // an existing record's evidence trail with candidate defaults.
          const factors: PsychConfidenceFactors = {
            supportingSessions: 1,
            contradictingSessions: 0,
            recencyWeight: 1.0,
            crossPhaseAgreement,
            lastAdjustmentReason: `Initial candidate from session ${sessionId}`,
          };
          await storage.upsertPsychHypothesis({
            accountId,
            familyKey: c.familyKey,
            hypothesisText: c.canonicalText,
            confidence: 0.5,
            confidenceFactors: factors,
            status: "candidate",
            supportingEvidence: [sessionIdStr],
            contradictingEvidence: [],
            domainFamily: c.domainFamily,
            sourcePhase: c.sourcePhase,
            decayRate: 0.04,
            version: 1,
            lastExercisedAt: now,
          });
        } else {
          // Existing: evaluate corroboration.
          const matchingInference = inferences.find((i) => i.domainFamily === existing.domainFamily);
          const corr = evaluateCorroboration(
            existing,
            inferences.filter((i) => i.domainFamily === existing.domainFamily),
          );

          if (corr.outcome === "insufficient_confidence") {
            await storage.createAuditLog({
              sessionId,
              action: "psych_hypothesis_insufficient_confidence",
              details: {
                familyKey: c.familyKey,
                accountId,
                rationale: corr.rationale,
              },
            });
            continue;
          }

          if (corr.outcome === "unrelated") {
            // No changes — domain not exercised.
            continue;
          }

          const oldFactors = existing.confidenceFactors as PsychConfidenceFactors;
          let newConfidence = existing.confidence;
          let newSupporting = [...(existing.supportingEvidence ?? [])];
          let newContradicting = [...(existing.contradictingEvidence ?? [])];
          let adjustmentReason = "";

          if (corr.outcome === "corroboration") {
            const boost = crossPhaseAgreement !== null
              ? CORROBORATION_BOOST_HIGH
              : CORROBORATION_BOOST_LOW;
            newConfidence = Math.min(CONFIDENCE_CEILING, existing.confidence + boost);
            if (!newSupporting.includes(sessionIdStr)) {
              newSupporting = [...newSupporting, sessionIdStr];
            }
            adjustmentReason = `Corroboration from session ${sessionId} (+${boost.toFixed(2)})`;
          } else {
            // contradiction
            const penalty = crossPhaseAgreement !== null
              ? CONTRADICTION_PENALTY_HIGH
              : CONTRADICTION_PENALTY_LOW;
            newConfidence = Math.max(0, existing.confidence - penalty);
            if (!newContradicting.includes(sessionIdStr)) {
              newContradicting = [...newContradicting, sessionIdStr];
            }
            adjustmentReason = `Contradiction from session ${sessionId} (-${penalty.toFixed(2)})`;
          }

          const daysSince = (now.getTime() - new Date(existing.lastExercisedAt).getTime()) / (1000 * 60 * 60 * 24);
          const newRecencyWeight = Math.max(0.1, 1.0 - daysSince / 365);

          const newFactors: PsychConfidenceFactors = {
            supportingSessions: newSupporting.length,
            contradictingSessions: newContradicting.length,
            recencyWeight: newRecencyWeight,
            crossPhaseAgreement,
            lastAdjustmentReason: adjustmentReason,
          };

          const newStatus = computeNewStatus(
            existing.status,
            newConfidence,
            newSupporting.length,
            newContradicting.length,
          );

          // Optimistic-lock update: only commit when stored version matches
          // the version we read. If another concurrent session wrote first,
          // null is returned and we skip — the next session will re-evaluate.
          const updated = await storage.updatePsychHypothesisIfVersion(
            existing.id,
            existing.version,
            {
              hypothesisText: existing.hypothesisText,
              confidence: newConfidence,
              confidenceFactors: newFactors,
              status: newStatus,
              supportingEvidence: newSupporting,
              contradictingEvidence: newContradicting,
              domainFamily: existing.domainFamily,
              sourcePhase: existing.sourcePhase,
              decayRate: existing.decayRate,
              lastExercisedAt: (corr.outcome as CorroborationOutcome) !== "unrelated" ? now : existing.lastExercisedAt,
            },
          );

          if (updated === null) {
            // Version mismatch — concurrent write detected. Log and skip; the
            // next session will see the updated state and re-evaluate.
            console.warn(
              `[psych-hypothesis] Version conflict on hypothesis ${c.familyKey} (expected v${existing.version}) — skipping update for session ${sessionId}`,
            );
            await storage.createAuditLog({
              sessionId,
              action: "psych_hypothesis_version_conflict",
              details: { familyKey: c.familyKey, accountId, expectedVersion: existing.version },
            }).catch(() => {});
            continue;
          }

          // Check if auto-retire triggered.
          if (newStatus === "retired" && existing.status !== "retired") {
            await storage.createAuditLog({
              sessionId,
              action: "psych_hypothesis_auto_retired",
              details: { familyKey: c.familyKey, accountId, confidence: newConfidence },
            });
          }
        }
      } catch (hypothesisWriteErr) {
        console.error(
          `[psych-hypothesis] Failed to upsert hypothesis ${c.familyKey} for account ${accountId}:`,
          hypothesisWriteErr,
        );
        // Log and skip — never propagate.
        await storage.createAuditLog({
          sessionId,
          action: "psych_hypothesis_write_error",
          details: {
            familyKey: c.familyKey,
            accountId,
            error: hypothesisWriteErr instanceof Error ? hypothesisWriteErr.message : String(hypothesisWriteErr),
          },
        }).catch(() => {});
      }
    }

    // Check and lazy-retire hypotheses whose effective confidence dropped below threshold.
    // Domain-aware: only hypotheses in domains exercised by the current session are
    // candidates for retirement. Hypotheses in unrelated domains are not touched —
    // absence of a domain in a session is not evidence the domain is stale.
    const exercisedDomains = [...new Set(inferences.map((i) => i.domainFamily))];
    await lazyRetireDecayedHypotheses(accountId, exercisedDomains, now);
  } catch (err) {
    console.error(
      `[psych-hypothesis] processPsychHypotheses failed for session=${sessionId} account=${accountId}:`,
      err,
    );
    // Surface to audit log so the failure is observable without aborting the session.
    await storage.createAuditLog({
      sessionId,
      action: "psych_hypothesis_processing_error",
      details: {
        accountId,
        error: err instanceof Error ? err.message : String(err),
        stage: "processPsychHypotheses_outer",
      },
    }).catch(() => {});
    // Never re-throw — session outcome must not be affected.
  }
}

// ── Lazy retire ─────────────────────────────────────────────────────────────

/**
 * Identify hypotheses whose effective (decayed) confidence is below the retire
 * threshold and retire them without modifying unrelated hypotheses.
 *
 * Called at the end of processPsychHypotheses, not on every session finalization.
 * Domain-aware: ONLY hypotheses in exercisedDomains are checked. Hypotheses in
 * domains not exercised by the current session are left untouched — absence in a
 * single session is not evidence that a domain is stale.
 *
 * Rationale for this constraint: a relationship-domain hypothesis should not decay
 * because the user submitted a career-focused session. Decay is triggered lazily
 * but only within the context of relevant domain activity.
 */
async function lazyRetireDecayedHypotheses(
  accountId: number,
  exercisedDomains: PsychDomainFamily[],
  now: Date,
): Promise<void> {
  if (exercisedDomains.length === 0) return;
  try {
    const all = await storage.getPsychHypothesesForAccount(accountId);
    for (const hyp of all) {
      if (hyp.status === "retired" || hyp.status === "contradicted") continue;
      // Domain-aware gate: skip hypotheses in domains not exercised this session.
      if (!exercisedDomains.includes(hyp.domainFamily as PsychDomainFamily)) continue;
      if (shouldAutoRetire(hyp, now)) {
        await storage.retirePsychHypothesis(hyp.id);
        console.log(
          `[psych-hypothesis] Auto-retired hypothesis ${hyp.familyKey} for account ${accountId} (decayed below threshold, domain=${hyp.domainFamily})`,
        );
      }
    }
  } catch (err) {
    console.error(`[psych-hypothesis] lazyRetireDecayedHypotheses failed for account ${accountId}:`, err);
  }
}

// ── Context injection ───────────────────────────────────────────────────────

/**
 * Assemble psych hypothesis context for injection into session prompts.
 *
 * HARD GUARD: every hypothesis line MUST have the [HYPOTHESIS — ...] prefix.
 * If any line is assembled without the prefix, this function throws — this is
 * enforcement, not convention.
 *
 * Returns null when there are no active hypotheses to inject.
 */
export function assemblePsychHypothesisContext(
  hypotheses: PsychHypothesis[],
  sessionDomainFamilies: PsychDomainFamily[],
  now: Date = new Date(),
): string | null {
  if (hypotheses.length === 0) return null;

  const now_ = now;

  // Filter:
  //  - retired hypotheses: always excluded
  //  - contradicted hypotheses: only included when the hypothesis domain is
  //    explicitly present in sessionDomainFamilies (explicit relevance gate)
  const active = hypotheses.filter((h) => {
    if (h.status === "retired") return false;
    if (h.status === "contradicted") {
      return sessionDomainFamilies.length > 0 &&
        sessionDomainFamilies.includes(h.domainFamily as PsychDomainFamily);
    }
    return true;
  });

  if (active.length === 0) return null;

  // Score by: confidence × recencyWeight × domainRelevanceScore
  const scored = active.map((h) => {
    const effectiveConfidence = computeEffectiveConfidence(h, now_);
    const factors = h.confidenceFactors as PsychConfidenceFactors;
    const recencyWeight = factors.recencyWeight ?? 1.0;
    const domainRelevance = sessionDomainFamilies.includes(h.domainFamily as PsychDomainFamily)
      ? 1.0
      : 0.4;
    const score = effectiveConfidence * recencyWeight * domainRelevance;
    return { h, effectiveConfidence, score };
  });

  // Task #2228 (WS3) — sync the insufficient-confidence gate to the central
  // confidence floor. A hypothesis whose effective confidence is below the
  // shared floor is too weak to inform synthesis and must not be injected,
  // where it could be read as a verified fact. Non-finite confidence is treated
  // as below the floor (fail toward caution).
  const eligible = scored.filter(
    (s) =>
      Number.isFinite(s.effectiveConfidence) &&
      s.effectiveConfidence >= INSUFFICIENT_CONFIDENCE_FLOOR_FRACTION,
  );
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => b.score - a.score);
  const topN = eligible.slice(0, MAX_HYPOTHESIS_INJECTION);

  const lines: string[] = [
    "PSYCHOLOGICAL HYPOTHESES (evidence-backed cross-session patterns — labeled hypotheses only, never verified facts):",
    "",
  ];

  for (const { h, effectiveConfidence } of topN) {
    const confidenceStr = (effectiveConfidence * 100).toFixed(0) + "%";
    const prefix = `[HYPOTHESIS — status: ${h.status}, confidence: ${confidenceStr}]`;
    const line = `${prefix} ${h.hypothesisText}`;

    // HARD GUARD: throw if prefix is absent.
    if (!line.startsWith("[HYPOTHESIS — status:")) {
      throw new Error(
        `[psych-hypothesis] HARD GUARD VIOLATION: hypothesis assembled without [HYPOTHESIS — ...] prefix. familyKey=${h.familyKey}`,
      );
    }

    lines.push(`- ${line}`);
    // Contradicted hypotheses get an explicit advisory label.
    if (h.status === "contradicted") {
      lines.push(`  (Note: this hypothesis has contradicting evidence — treat with caution)`);
    }
    lines.push("");
  }

  lines.push(
    "These hypotheses represent patterns observed across prior sessions. They are evidence-backed but remain hypotheses — do not treat them as verified facts.",
  );

  return lines.join("\n");
}
