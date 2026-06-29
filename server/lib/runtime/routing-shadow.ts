// ═══════════════════════════════════════════════════════════════════════════
// ROUTING SHADOW — Task #2206
//
// READ-ONLY shadow-mode instrumentation. Measures how much reasoning the live
// EXCLUSIVE route-family routing silently suppresses, WITHOUT changing any
// routing decision or any public behaviour.
//
// For every session it computes (in parallel, side-effect free):
//   • the materially-relevant secondary/tertiary route families that exclusive
//     routing did NOT activate (reusing the SAME per-family scores the live
//     classifier computed — no re-derivation, SSOT);
//   • which extra phase CATEGORIES those suppressed families would have run,
//     and the concrete phase IDs those categories map to;
//   • an estimate of the added phase / call cost (bounded by TIER_BUDGETS);
//   • a coverage delta (fraction of materially-relevant reasoning suppressed).
//
// It emits ONE structured audit event ("routing_shadow_suppression"). The event
// records only derived signals and the NAMES of matched regex patterns — never
// raw prompt text, never full model output, never PII or secrets.
//
// An OPTIONAL LLM objective-extraction pass (behind a default-OFF feature flag)
// can refine which secondary families are materially relevant. It is attempted
// ONLY when the caller declares the path is LLM-permitted (`llmAllowed`). It is
// NEVER attempted on no-LLM paths (sweepers, retries, migrations, backfills),
// per the constitution.
//
// CONSTITUTION COMPLIANCE:
//   • The live exclusive routing remains unchanged — this module is invoked
//     after the routing decision and never feeds back into it.
//   • No LLM is invoked on no-LLM paths (guarded by `llmAllowed`).
//   • Structured logging only; no raw user text / model output / PII / secrets.
//   • No phase IDs are fabricated — every phase ID is derived from existing
//     authoritative registries (PHASE_FAMILY_REGISTRY + ETHICS_PHASES).
// ═══════════════════════════════════════════════════════════════════════════

import {
  ROUTE_FAMILIES,
  computeRouteFamilyScores,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
  type RouteFamilyId,
} from "./route-families";
import { PHASE_FAMILY_REGISTRY } from "./decision-route-authority";
import { ETHICS_PHASES } from "./ethics-phase-graph";
import { TIER_BUDGETS, type GovernorTier } from "./execution-governor";
import {
  isRoutingShadowEnabled,
  isRoutingShadowLlmExtractionEnabled,
} from "./feature-flags";
import { logSessionEvent } from "./audit-logger";
import { callModel } from "./providers";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

/** Stable structured event name. Queryable in audit_logs.action. */
export const ROUTING_SHADOW_EVENT = "routing_shadow_suppression";

// ─── Authoritative category → phase-ID reverse index ────────────────────────
//
// Built ONCE at module load from the two existing authoritative registries:
//   • PHASE_FAMILY_REGISTRY (decision-route-authority.ts) — numbered/psych
//     phases → generic categories (decision, literal_observation,
//     symbolic_interpretation, media_analysis, content_object, packaging,
//     psychological).
//   • ETHICS_PHASES (ethics-phase-graph.ts) — ethics_phase_1..10 → the ten
//     ethics_* categories.
//
// No phase IDs are invented. Categories that no registry maps to a concrete
// phase resolve to an empty list and are reported at the category level only.
const CATEGORY_TO_PHASE_IDS: Readonly<Record<string, readonly string[]>> = (() => {
  const index: Record<string, string[]> = {};
  const add = (category: string, phaseId: string): void => {
    if (!category) return;
    (index[category] ??= []).push(phaseId);
  };
  for (const [phaseId, category] of Object.entries(PHASE_FAMILY_REGISTRY)) {
    add(category, phaseId);
  }
  for (const def of Object.values(ETHICS_PHASES)) {
    add(def.category, def.id);
  }
  // Freeze and de-duplicate for stable, deterministic output.
  const frozen: Record<string, readonly string[]> = {};
  for (const [category, ids] of Object.entries(index)) {
    frozen[category] = Object.freeze(Array.from(new Set(ids)).sort());
  }
  return Object.freeze(frozen);
})();

function phaseIdsForCategories(categories: readonly string[]): string[] {
  const out = new Set<string>();
  for (const c of categories) {
    for (const id of CATEGORY_TO_PHASE_IDS[c] ?? []) out.add(id);
  }
  return Array.from(out).sort();
}

// ─── Result shapes ──────────────────────────────────────────────────────────

export interface SuppressedFamilyShadow {
  family: RouteFamilyId;
  /** Deterministic per-family score from the live classifier's scoring layer. */
  score: number;
  /** 2 = secondary, 3 = tertiary, … (winner is rank 1 and excluded here). */
  rank: number;
  /** Extra phase categories this family would run that the winner does not. */
  extraPhaseCategories: string[];
  /** Subset of extraPhaseCategories the winner HARD-excludes (strongest suppression). */
  hardBlockedByWinnerCategories: string[];
  /** Concrete phase IDs the extra categories map to (never fabricated). */
  extraPhaseIds: string[];
}

export interface RoutingShadowResult {
  winnerFamily: RouteFamilyId | null;
  winnerScore: number;
  suppressedFamilies: SuppressedFamilyShadow[];
  /** Union of extra phase categories across all suppressed families. */
  totalExtraPhaseCategories: string[];
  /** Union of concrete extra phase IDs across all suppressed families. */
  totalExtraPhaseIds: string[];
  /** Raw count of extra phase IDs before tier bounding. */
  estimatedAddedCallsRaw: number;
  /** estimatedAddedCallsRaw capped at the session's tier call budget. */
  estimatedAddedCallsBounded: number;
  tier: GovernorTier;
  tierMaxCalls: number;
  tierMaxTimeMs: number;
  /** Count of materially-relevant families (winner + suppressed). */
  materiallyRelevantFamilyCount: number;
  /** Fraction of materially-relevant families the live route actually covers. */
  deliveredCoverageRatio: number;
  /** Fraction of materially-relevant reasoning suppressed (1 - delivered). */
  coverageDeltaRatio: number;
}

// ─── Deterministic shadow computation (pure, no LLM, no I/O) ─────────────────

export function computeRoutingShadow(args: {
  input: string;
  analysisType?: { categoryId?: string; typeId?: string } | null;
  winnerFamily: RouteFamilyId | null;
  tier: GovernorTier;
}): RoutingShadowResult {
  const { input, analysisType, winnerFamily, tier } = args;

  const scores = computeRouteFamilyScores(input, analysisType);

  const budget = TIER_BUDGETS[tier] ?? TIER_BUDGETS.LOW;

  const winnerDef = winnerFamily ? ROUTE_FAMILIES[winnerFamily] : null;
  const winnerAllowed = new Set<string>(winnerDef ? winnerDef.allowedPhaseCategories : []);
  const winnerHardExcluded = new Set<string>(winnerDef ? winnerDef.hardExcludedPhaseCategories : []);
  const winnerScore = winnerFamily ? (scores[winnerFamily]?.score ?? 0) : 0;

  // Materially-relevant non-winner families: score clears the live confidence
  // threshold, ranked by score descending.
  const suppressedRanked = (Object.keys(scores) as RouteFamilyId[])
    .filter((fid) => fid !== winnerFamily && scores[fid].score >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD)
    .sort((a, b) => scores[b].score - scores[a].score);

  const totalExtraCategories = new Set<string>();
  const suppressedFamilies: SuppressedFamilyShadow[] = suppressedRanked.map((fid, i) => {
    const def = ROUTE_FAMILIES[fid];
    const extraPhaseCategories = def.allowedPhaseCategories.filter((c) => !winnerAllowed.has(c));
    const hardBlockedByWinnerCategories = extraPhaseCategories.filter((c) => winnerHardExcluded.has(c));
    for (const c of extraPhaseCategories) totalExtraCategories.add(c);
    return {
      family: fid,
      score: scores[fid].score,
      rank: i + 2, // winner is rank 1
      extraPhaseCategories,
      hardBlockedByWinnerCategories,
      extraPhaseIds: phaseIdsForCategories(extraPhaseCategories),
    };
  });

  const totalExtraPhaseCategories = Array.from(totalExtraCategories).sort();
  const totalExtraPhaseIds = phaseIdsForCategories(totalExtraPhaseCategories);

  const estimatedAddedCallsRaw = totalExtraPhaseIds.length;
  const estimatedAddedCallsBounded = Math.min(estimatedAddedCallsRaw, budget.maxCalls);

  const materiallyRelevantFamilyCount = (winnerFamily ? 1 : 0) + suppressedFamilies.length;
  const deliveredCoverageRatio =
    materiallyRelevantFamilyCount > 0 ? (winnerFamily ? 1 : 0) / materiallyRelevantFamilyCount : 0;
  const coverageDeltaRatio =
    materiallyRelevantFamilyCount > 0
      ? suppressedFamilies.length / materiallyRelevantFamilyCount
      : 0;

  return {
    winnerFamily,
    winnerScore,
    suppressedFamilies,
    totalExtraPhaseCategories,
    totalExtraPhaseIds,
    estimatedAddedCallsRaw,
    estimatedAddedCallsBounded,
    tier,
    tierMaxCalls: budget.maxCalls,
    tierMaxTimeMs: budget.maxTimeMs,
    materiallyRelevantFamilyCount,
    deliveredCoverageRatio: Number(deliveredCoverageRatio.toFixed(4)),
    coverageDeltaRatio: Number(coverageDeltaRatio.toFixed(4)),
  };
}

// ─── Optional LLM objective-extraction pass ─────────────────────────────────
//
// Extracts the user's distinct OBJECTIVES from the prompt and, for each
// objective, classifies which route families it materially implicates (reusing
// the deterministic scorer on the objective label). Only the COUNT of
// objectives and the SET of implicated families are returned — never the raw
// objective text, so nothing that echoes the prompt is logged.
interface LlmObjectiveShadow {
  objectiveCount: number;
  objectiveImplicatedFamilies: RouteFamilyId[];
  /** Families implicated by objectives that the live winner did NOT activate. */
  objectiveSuppressedFamilies: RouteFamilyId[];
}

async function runLlmObjectiveExtraction(args: {
  input: string;
  sessionId: number;
  winnerFamily: RouteFamilyId | null;
}): Promise<LlmObjectiveShadow | null> {
  const { input, sessionId, winnerFamily } = args;

  const systemPrompt =
    "You extract the distinct, independent OBJECTIVES a user is asking to be addressed. " +
    "Return ONLY a compact JSON array of short objective labels (max 8, each <= 12 words). " +
    "No prose, no explanation, no markdown — just the JSON array.";

  let res;
  try {
    res = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: input },
      ],
      maxTokens: 300,
      sessionId,
      subcallType: "routing_shadow_objective_extraction",
    });
  } catch {
    return null;
  }

  const raw = (res?.output ?? "").trim();
  if (!raw) return null;

  let objectives: string[];
  try {
    const match = raw.match(/\[[\s\S]*\]/);
    const parsed = JSON.parse(match ? match[0] : raw);
    if (!Array.isArray(parsed)) return null;
    objectives = parsed
      .map((o) => (typeof o === "string" ? o.trim() : ""))
      .filter((o) => o.length > 0)
      .slice(0, 8);
  } catch {
    return null;
  }

  if (objectives.length === 0) {
    return { objectiveCount: 0, objectiveImplicatedFamilies: [], objectiveSuppressedFamilies: [] };
  }

  const implicated = new Set<RouteFamilyId>();
  for (const obj of objectives) {
    const objScores = computeRouteFamilyScores(obj, null);
    for (const fid of Object.keys(objScores) as RouteFamilyId[]) {
      if (objScores[fid].score >= ROUTE_FAMILY_CONFIDENCE_THRESHOLD) implicated.add(fid);
    }
  }

  const objectiveImplicatedFamilies = Array.from(implicated).sort();
  const objectiveSuppressedFamilies = objectiveImplicatedFamilies.filter((f) => f !== winnerFamily);

  return {
    objectiveCount: objectives.length,
    objectiveImplicatedFamilies,
    objectiveSuppressedFamilies,
  };
}

// ─── Orchestrator: compute + (optional) LLM + emit structured event ─────────
//
// Fire-and-forget safe: never throws, never rejects in a way that can break the
// caller. Returns void. The caller invokes this read-only and does not await
// its result for any routing decision.
export async function runRoutingShadowAndLog(args: {
  sessionId: number;
  input: string;
  analysisType?: { categoryId?: string; typeId?: string } | null;
  winnerFamily: RouteFamilyId | null;
  tier: GovernorTier;
  /**
   * Whether the calling path is permitted to invoke LLMs. MUST be false on
   * no-LLM paths (sweepers, retries, migrations, backfills). The optional LLM
   * objective-extraction pass is hard-gated on this flag AND its feature flag.
   */
  llmAllowed: boolean;
}): Promise<void> {
  try {
    if (!isRoutingShadowEnabled()) return;
    if (!args.input || typeof args.input !== "string") return;

    const shadow = computeRoutingShadow({
      input: args.input,
      analysisType: args.analysisType ?? null,
      winnerFamily: args.winnerFamily,
      tier: args.tier,
    });

    let llmShadow: LlmObjectiveShadow | null = null;
    const llmAttempted = args.llmAllowed && isRoutingShadowLlmExtractionEnabled();
    if (llmAttempted) {
      llmShadow = await runLlmObjectiveExtraction({
        input: args.input,
        sessionId: args.sessionId,
        winnerFamily: args.winnerFamily,
      });
    }

    // Structured, prompt-text-free detail payload.
    const details: Record<string, unknown> = {
      schemaVersion: 1,
      mode: "read_only_shadow",
      winnerFamily: shadow.winnerFamily,
      winnerScore: Number(shadow.winnerScore.toFixed(4)),
      tier: shadow.tier,
      tierMaxCalls: shadow.tierMaxCalls,
      tierMaxTimeMs: shadow.tierMaxTimeMs,
      suppressedFamilyCount: shadow.suppressedFamilies.length,
      suppressedFamilies: shadow.suppressedFamilies.map((s) => ({
        family: s.family,
        score: Number(s.score.toFixed(4)),
        rank: s.rank,
        extraPhaseCategories: s.extraPhaseCategories,
        hardBlockedByWinnerCategories: s.hardBlockedByWinnerCategories,
        extraPhaseIds: s.extraPhaseIds,
      })),
      totalExtraPhaseCategories: shadow.totalExtraPhaseCategories,
      totalExtraPhaseIds: shadow.totalExtraPhaseIds,
      estimatedAddedCallsRaw: shadow.estimatedAddedCallsRaw,
      estimatedAddedCallsBounded: shadow.estimatedAddedCallsBounded,
      materiallyRelevantFamilyCount: shadow.materiallyRelevantFamilyCount,
      deliveredCoverageRatio: shadow.deliveredCoverageRatio,
      coverageDeltaRatio: shadow.coverageDeltaRatio,
      llmExtractionAttempted: llmAttempted,
      llmExtractionSucceeded: llmShadow !== null,
      objectiveCount: llmShadow?.objectiveCount ?? null,
      objectiveImplicatedFamilies: llmShadow?.objectiveImplicatedFamilies ?? null,
      objectiveSuppressedFamilies: llmShadow?.objectiveSuppressedFamilies ?? null,
    };

    await logSessionEvent(args.sessionId, ROUTING_SHADOW_EVENT, details);
  } catch (err: unknown) {
    // Read-only instrumentation must never break the live path.
    console.warn(
      "[ROUTING-SHADOW] non-fatal: shadow computation/emit failed:",
      err instanceof Error ? err.message : String(err),
    );
  }
}
