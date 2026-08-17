/**
 * Task #753: Phase Degradation Tracker
 *
 * Central helper that turns "trust degradation" into a first-class signal
 * that propagates phase → run record → certificate → UI.
 *
 * Every fail-open call site (a catch that returns a default value, or a
 * ladder rung that accepts a fallback synthesis) MUST call
 * recordPhaseDegradation() so the run carries an explicit, structured
 * degradation marker. The certificate generator and the finalization gate
 * read these markers to decide whether the run is "certified" or "degraded".
 *
 * Required-enforcement layers force a run-level downgrade.
 * Optional-enhancement layers are recorded for observability only.
 */

import { storage } from "../../storage";
import type { PhaseDegradation, PhaseDegradationSeverity } from "@shared/canonical-types";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

/**
 * Canonical identifiers for layers whose degradation alone forces a
 * run-level downgrade to "degraded" (i.e. blocks "certified").
 *
 * Keep this list short and meaningful — adding a layer here means any
 * fall-back at that layer downgrades the entire run.
 */
export const REQUIRED_ENFORCEMENT_LAYERS = new Set<string>([
  // Inter-phase semantic coherence (semantic-verifier.ts)
  "semantic-verifier.verification",
  // Retry budget exhausted but best-available output accepted (retry-manager.ts)
  "retry-manager.exhausted-best-available",
  // ADES enforcement bypassed because of internal error (absolute-decision-enforcer.ts)
  "absolute-decision-enforcer.fail-open",
  // Terminal truth snapshot fell back to a recomputation rather than the persisted snapshot
  "terminal-truth-snapshot.fallback",
  // Phase controller hit a quality-gate / constraint failure that produced a degraded run
  "phase-controller.quality-gate",
  "phase-controller.constraint-selection",
  // Final-answer-synthesizer recovery ladder used a fallback rung (uncertainty fallback / failsafe)
  "final-answer-synthesizer.uncertainty-fallback",
  "final-answer-synthesizer.failsafe",
  // Evidence grounding / knowledge confidence fell back to a default
  "evidence-grounding.fallback",
  "knowledge-confidence.fallback",
]);

const MAX_REASON_LEN = 240;
const MAX_LAYER_LEN = 80;

/** Sanitize a reason string — strip stack-trace markers, line numbers, paths. */
export function sanitizeDegradationReason(raw: string): string {
  if (!raw) return "unknown";
  return raw
    .replace(/\s+at\s+[^\n]+/g, "")        // strip stack frames
    .replace(/\/[\w./-]+\.ts:\d+:\d+/g, "") // strip file:line:col
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_REASON_LEN);
}

/** Build a PhaseDegradation envelope. Pure — no side effects. */
export function buildPhaseDegradation(input: {
  used?: boolean;
  reason: string;
  layer: string;
  severity?: PhaseDegradationSeverity;
  phaseId?: string | null;
}): PhaseDegradation {
  const layer = (input.layer || "unknown").slice(0, MAX_LAYER_LEN);
  const severity: PhaseDegradationSeverity =
    input.severity ?? (REQUIRED_ENFORCEMENT_LAYERS.has(layer) ? "required" : "optional");
  return {
    used: input.used ?? true,
    reason: sanitizeDegradationReason(input.reason),
    layer,
    severity,
    phaseId: input.phaseId ?? null,
    timestamp: Date.now(),
  };
}

/**
 * Record a phase degradation on the session's adaptiveIntelligence.
 * Appends to `phaseDegradations[]` and mirrors a "degraded" marker into the
 * legacy `degradedSubsystems` map so the existing finalization-gate logic
 * still triggers.
 *
 * Safe to call from inside a catch block: never throws — failures to record
 * the degradation are themselves logged but do not propagate.
 */
export async function recordPhaseDegradation(
  sessionId: number,
  layer: string,
  reason: string,
  options: { severity?: PhaseDegradationSeverity; phaseId?: string | null } = {},
): Promise<void> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session) return;
    const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};

    const entry = buildPhaseDegradation({
      used: true,
      reason,
      layer,
      severity: options.severity,
      phaseId: options.phaseId ?? null,
    });

    const existing = Array.isArray(ai.phaseDegradations)
      ? (ai.phaseDegradations as PhaseDegradation[])
      : [];
    // Cap to 50 to keep the JSON column from growing unbounded on pathological runs.
    const next = [...existing, entry].slice(-50);

    const legacy = (ai.degradedSubsystems as Record<string, unknown>) || {};
    legacy[layer] = {
      degraded: true,
      severity: entry.severity === "required" ? "functional" : "optional",
      reason: entry.reason,
      timestamp: entry.timestamp,
    };

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      phaseDegradations: next,
      degradedSubsystems: legacy,
    });
  } catch (err) {
    // Record-of-degradation must never itself escalate.
    console.warn(
      `[PHASE-DEGRADATION] Failed to record degradation for session ${sessionId} layer=${layer}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

/** Read all phase degradations off an adaptiveIntelligence record. */
export function getPhaseDegradations(
  ai: Record<string, unknown> | null | undefined,
): PhaseDegradation[] {
  if (!ai) return [];
  const list = ai.phaseDegradations;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (e): e is PhaseDegradation =>
      !!e && typeof e === "object" && (e as PhaseDegradation).used === true,
  );
}

/** True if the session has any required-enforcement-layer degradation. */
export function hasRequiredPhaseDegradation(
  ai: Record<string, unknown> | null | undefined,
): boolean {
  return getPhaseDegradations(ai).some(d => d.severity === "required");
}

/** Return just the required-layer degradations (for cert + UI display). */
export function getRequiredPhaseDegradations(
  ai: Record<string, unknown> | null | undefined,
): PhaseDegradation[] {
  return getPhaseDegradations(ai).filter(d => d.severity === "required");
}

/**
 * Sanitized one-line summary suitable for non-admin UI surfaces.
 * Accepts either a PhaseDegradation[] or an adaptiveIntelligence record.
 * Example: "Phase 7 evidence-grounding fell back to default — confidence reduced."
 */
export function summarizeDegradationsForUser(
  source: PhaseDegradation[] | Record<string, unknown> | null | undefined,
): string[] {
  const degradations: PhaseDegradation[] = Array.isArray(source)
    ? source.filter((e): e is PhaseDegradation => !!e && typeof e === "object" && (e as PhaseDegradation).used === true)
    : getRequiredPhaseDegradations(source);
  return degradations.map(d => {
    const phaseTag = d.phaseId ? `Phase ${d.phaseId}: ` : "";
    return `${phaseTag}${d.layer} fell back — ${d.reason}`;
  });
}

/**
 * Task #753: return the deduplicated list of required-enforcement layer IDs
 * that took a fail-open. Consumed by the certificate generator to record
 * which layers caused the run to be issued as `degraded`.
 */
export function getRequiredFallenBackLayers(
  ai: Record<string, unknown> | null | undefined,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of getRequiredPhaseDegradations(ai)) {
    if (!seen.has(d.layer)) {
      seen.add(d.layer);
      out.push(d.layer);
    }
  }
  return out;
}
