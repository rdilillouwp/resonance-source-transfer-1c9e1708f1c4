/**
 * Expo Signal Deriver
 *
 * Reads fields already written to the AI blob by the runtime and derives
 * typed ExpoSignals without any model calls.  Called at the top of
 * onGroupComplete to populate the Signal 2a path with findings from every
 * subsystem that writes to the AI blob after each phase group.
 *
 * Handles:
 *   ecpePipelineError                        → claim_pending_validation / high
 *   evidenceAlignmentPrePublicationDowngrade → evidence_gap / high
 *   contradictionFlags (non-empty)           → contradiction / high
 *   adversarialResult.detected               → contradiction / high
 *   qualityGateResult.overallResult "fail"   → research_needed / critical
 *   qualityGateResult.overallResult "degraded"→ research_needed / high
 *   degradedSubsystems (non-empty)           → dependency_unresolved / normal
 *   executionCoverage.skip_records (required)→ evidence_gap / critical
 *   groundingCoverageRatio < 0.5             → evidence_gap / high
 *
 * ecpePipelineError / evidenceAlignmentPrePublicationDowngrade /
 * adversarialResult / contradictionFlags are already handled by the fixed
 * Signal 1/2/2c/2d blocks in expo-manager.ts (which create *completed* work
 * items for observability).  The deriver derives schedulable signals with
 * concrete targetPhaseIds so the Signal 2b loop can add follow-up phases —
 * the dedup keys are different so there is no collision.
 *
 * Phase target resolution rules:
 *   1. Phase must exist in PHASE_CLASSIFICATION_REGISTRY
 *   2. Classification must be OPTIONAL_ENHANCEMENT_PHASE
 *   3. Phase must not already be in currentRoute or completedPhaseIds
 *
 * Dedup key format on each signal: `${type}:${sourcePhaseId}` which mirrors
 * the key used by the Signal 2b loop so cross-deduplication is consistent.
 */

import { getPhaseClassification } from "./phase-classification";
import type { ExpoSignal } from "./expo-manager-types";

// ── Phase target resolver ──────────────────────────────────────────────────────

/**
 * Return `phaseId` only when it satisfies all three resolution rules.
 * Returns undefined when any rule fails so targetPhaseId is never set to an
 * invalid or already-present phase.
 */
export function resolveOptionalPhaseTarget(
  phaseId: string,
  completedPhaseIds: Set<string>,
  currentRoute: string[],
): string | undefined {
  if (completedPhaseIds.has(phaseId) || currentRoute.includes(phaseId)) {
    return undefined;
  }
  try {
    return getPhaseClassification(phaseId) === "OPTIONAL_ENHANCEMENT_PHASE"
      ? phaseId
      : undefined;
  } catch {
    return undefined;
  }
}

// ── Main derivation function ───────────────────────────────────────────────────

/**
 * Derive typed ExpoSignals from an already-loaded AI blob snapshot.
 *
 * Each derived signal uses a synthetic sourcePhaseId of the form
 * `"blob:<field>"` so that Signal 2b dedup keys (`${type}:${sourcePhaseId}`)
 * are unique across conditions and distinct from explicit phase-written signals.
 */
export function deriveSignalsFromAiBlob(
  aiRaw: Record<string, unknown>,
  _sourcePhaseId: string, // last phase of the completed group — kept for callers, not used as sourcePhaseId
  completedPhaseIds: Set<string>,
  currentRoute: string[],
): ExpoSignal[] {
  const now = Date.now();
  const signals: ExpoSignal[] = [];

  // ── ecpePipelineError ─────────────────────────────────────────────────────
  if (aiRaw.ecpePipelineError === true) {
    signals.push({
      type: "claim_pending_validation",
      sourcePhaseId: "blob:ecpe_pipeline",
      summary: "ECPE pipeline error — claim credibility evaluation incomplete; follow-up verification warranted",
      priority: "high",
      timestamp: now,
      targetPhaseId: resolveOptionalPhaseTarget("phase_7", completedPhaseIds, currentRoute),
    });
  }

  // ── evidenceAlignmentPrePublicationDowngrade ──────────────────────────────
  if (aiRaw.evidenceAlignmentPrePublicationDowngrade === true) {
    signals.push({
      type: "evidence_gap",
      sourcePhaseId: "blob:evidence_align",
      summary: "Evidence alignment gate downgraded output — some claims lacked verifiable grounding before publication",
      priority: "high",
      timestamp: now,
      targetPhaseId: resolveOptionalPhaseTarget("phase_8", completedPhaseIds, currentRoute),
    });
  }

  // NOTE: contradictionFlags and adversarialResult.detected are NOT derived here.
  // Both are already handled by the dedicated Signal 2c and Signal 2d blocks inside
  // onGroupComplete, which create completed work items with their own dedup keys.
  // Deriving them here would create duplicate discoveries with mismatched statuses
  // and cause the convergence gate to see extra pending items.

  // ── qualityGateResult.overallResult ───────────────────────────────────────
  const qualityGateResult = aiRaw.qualityGateResult as Record<string, unknown> | null | undefined;
  if (qualityGateResult && typeof qualityGateResult === "object") {
    const overall = qualityGateResult.overallResult;
    if (overall === "fail") {
      const qgReason = typeof qualityGateResult.reason === "string"
        ? `: ${qualityGateResult.reason.slice(0, 200)}`
        : "";
      signals.push({
        type: "research_needed",
        sourcePhaseId: "blob:quality_gate_fail",
        summary: `Quality gate hard failure${qgReason} — additional research may resolve quality gap`,
        priority: "critical",
        timestamp: now,
        targetPhaseId: resolveOptionalPhaseTarget("phase_7", completedPhaseIds, currentRoute),
      });
    } else if (overall === "degraded") {
      const qgReason = typeof qualityGateResult.degradationReason === "string"
        ? `: ${qualityGateResult.degradationReason.slice(0, 200)}`
        : "";
      signals.push({
        type: "research_needed",
        sourcePhaseId: "blob:quality_gate_degraded",
        summary: `Quality gate degraded${qgReason} — supplementary evidence evaluation may improve delivery quality`,
        priority: "high",
        timestamp: now,
        targetPhaseId: resolveOptionalPhaseTarget("phase_8", completedPhaseIds, currentRoute),
      });
    }
  }

  // ── degradedSubsystems ────────────────────────────────────────────────────
  const degradedSubsystems = aiRaw.degradedSubsystems as Record<string, unknown> | null | undefined;
  if (degradedSubsystems && typeof degradedSubsystems === "object") {
    const degradedNames: string[] = [];
    for (const [subsystem, value] of Object.entries(degradedSubsystems)) {
      if (!value || typeof value !== "object") continue;
      const sub = value as Record<string, unknown>;
      if (sub.degraded === true || sub.failed === true || sub.deliveryEligible === false) {
        degradedNames.push(subsystem);
      }
    }
    if (degradedNames.length > 0) {
      signals.push({
        type: "dependency_unresolved",
        sourcePhaseId: "blob:degraded_subsystems",
        summary: `${degradedNames.length} subsystem(s) degraded during execution: ${degradedNames.slice(0, 5).join(", ")}`,
        priority: "normal",
        timestamp: now,
        // No targetPhaseId — degraded subsystem state is disclosed, not schedulable
      });
    }
  }

  // ── executionCoverage.skip_records (required phases skipped) ─────────────
  const executionCoverage = aiRaw.executionCoverage as Record<string, unknown> | null | undefined;
  if (executionCoverage && typeof executionCoverage === "object") {
    const skipRecords = Array.isArray(executionCoverage.skip_records)
      ? (executionCoverage.skip_records as Array<Record<string, unknown>>)
      : [];

    // Only consider required phases that were skipped for non-route-exclusion reasons
    const actionableSkips = skipRecords.filter(
      r =>
        r.classification === "required" &&
        r.skipReason !== "route_excluded" &&
        typeof r.phaseId === "string",
    );

    if (actionableSkips.length > 0) {
      // For the first actionable skip with a schedulable target, provide a targetPhaseId
      let resolvedTarget: string | undefined;
      for (const skip of actionableSkips) {
        const pid = skip.phaseId as string;
        const resolved = resolveOptionalPhaseTarget(pid, completedPhaseIds, currentRoute);
        if (resolved) {
          resolvedTarget = resolved;
          break;
        }
      }

      const skipReasons = actionableSkips
        .slice(0, 3)
        .map(r => typeof r.phaseId === "string" ? r.phaseId : "unknown")
        .join(", ");

      signals.push({
        type: "evidence_gap",
        sourcePhaseId: "blob:exec_coverage",
        summary: `${actionableSkips.length} required phase(s) skipped (non-route-excluded): ${skipReasons}`,
        priority: "critical",
        timestamp: now,
        targetPhaseId: resolvedTarget,
      });
    }
  }

  // ── groundingCoverageRatio < 0.5 ──────────────────────────────────────────
  const groundingCoverageRatio =
    typeof aiRaw.groundingCoverageRatio === "number" ? aiRaw.groundingCoverageRatio : null;

  if (groundingCoverageRatio !== null && groundingCoverageRatio >= 0) {
    if (groundingCoverageRatio < 0.5) {
      const pct = Math.round(groundingCoverageRatio * 100);
      const priority = groundingCoverageRatio < 0.25 ? "critical" : "high";
      signals.push({
        type: "evidence_gap",
        sourcePhaseId: "blob:grounding_coverage",
        summary: `Grounding coverage ${priority === "critical" ? "critical" : "low"}: only ${pct}% of claims verified against external evidence`,
        priority,
        timestamp: now,
        targetPhaseId: resolveOptionalPhaseTarget("phase_8", completedPhaseIds, currentRoute),
      });
    }
  }

  return signals;
}

// ── Merge helper ──────────────────────────────────────────────────────────────

/**
 * Merge derived signals with explicit signals already in the AI blob.
 * Explicit signals WIN on `${type}:${sourcePhaseId}` collision — they were
 * deliberately written by a phase and carry more specific context.
 *
 * Key format mirrors the Signal 2b dedup key in expo-manager.ts so that
 * cross-deduplication is consistent between the merge step and the loop.
 */
export function mergeAndDeduplicateSignals(
  derived: ExpoSignal[],
  explicit: ExpoSignal[],
): ExpoSignal[] {
  const merged: ExpoSignal[] = [];
  const seenByKey = new Set<string>();       // type:sourcePhaseId — hard dedup
  const explicitTypes = new Set<string>();   // type-only — blob suppression

  // Explicit first — they win on any collision
  for (const sig of explicit) {
    const key = `${sig.type}:${sig.sourcePhaseId}`;
    if (!seenByKey.has(key)) {
      seenByKey.add(key);
      explicitTypes.add(sig.type); // record the type so blob-derived can be suppressed
      merged.push(sig);
    }
  }

  // Derived fills gaps not covered by explicit signals.
  // Blob-derived signals (sourcePhaseId starts with "blob:") are suppressed
  // when any explicit signal of the SAME TYPE is already present — this
  // prevents double work-items when the runtime already has an explicit signal
  // covering the same issue (e.g. an explicit contradiction signal + the deriver
  // sees contradictionFlags in the blob and would otherwise emit a second one).
  for (const sig of derived) {
    const key = `${sig.type}:${sig.sourcePhaseId}`;
    if (seenByKey.has(key)) continue;
    const isBlobDerived = sig.sourcePhaseId.startsWith("blob:");
    if (isBlobDerived && explicitTypes.has(sig.type)) continue; // explicit wins
    seenByKey.add(key);
    merged.push(sig);
  }

  return merged;
}
