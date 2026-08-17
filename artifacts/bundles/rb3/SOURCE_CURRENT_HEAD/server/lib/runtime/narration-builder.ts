import type { NarrationEntry } from "@shared/canonical-types";
import type { Session, AuditLog } from "@shared/schema";
import type { DecisionState } from "./decision-state";
import { sanitizeRecoveryReason } from "@shared/public-mappings";
import { storage } from "../../storage";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

interface BuildOptions {
  admin?: boolean;
}

// Typed extension for the runtime narration buffer carried on decisionState.
// Producers append entries here during execution; the builder folds them in.
interface DecisionStateWithNarration extends DecisionState {
  runtimeNarration?: NarrationEntry[];
}

function ts(d: Date | string | number | null | undefined, fallback: string): string {
  if (!d) return fallback;
  try {
    return new Date(d).toISOString();
  } catch (err: unknown) {
    console.warn('[NARRATION-BUILDER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return fallback;
  }
}

function trimStr(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/**
 * Push a narration entry into the runtime decision state.
 * Runtime producers (pre-scan, self-correction, evidence grounding, fallback,
 * phase skip, depth-escalation, etc.) call this during execution; the builder
 * below consumes `decisionState.runtimeNarration` first when present and only
 * falls back to log reconstruction when the runtime didn't emit anything.
 */
export function pushRuntimeNarration(
  decisionState: DecisionState | undefined | null,
  entry: NarrationEntry,
): void {
  if (!decisionState) return;
  const ds = decisionState as DecisionStateWithNarration;
  if (!Array.isArray(ds.runtimeNarration)) ds.runtimeNarration = [];
  ds.runtimeNarration.push(entry);
}

/**
 * Async variant for runtime producers that don't have direct access to a
 * `decisionState` reference. Reads the session, appends the entry to
 * adaptiveIntelligence.decisionState.runtimeNarration, and writes back.
 * Failures are logged but never thrown — narration emission must never
 * break the actual protocol run.
 */
export async function recordRuntimeNarration(
  sessionId: number,
  entry: NarrationEntry,
): Promise<void> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session) return;
    const ai = (session.adaptiveIntelligence && typeof session.adaptiveIntelligence === "object")
      ? { ...(session.adaptiveIntelligence as AdaptiveIntelligenceShape) }
      : {};
    const dsSource: Record<string, unknown> = (ai.decisionState && typeof ai.decisionState === "object")
      ? { ...(ai.decisionState as Record<string, unknown>) }
      : {};
    const existingBuf = dsSource.runtimeNarration;
    const buf: NarrationEntry[] = Array.isArray(existingBuf) ? [...(existingBuf as NarrationEntry[])] : [];
    buf.push(entry);
    dsSource.runtimeNarration = buf;
    await storage.updateSessionAdaptiveIntelligence(sessionId, { decisionState: dsSource });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[NARRATION] recordRuntimeNarration failed for session ${sessionId}:`, err);
    // Task #2226: a silently-swallowed narration failure means the receipt/audit
    // trail loses a runtime event with no evidence it was ever attempted. Record
    // a structured, searchable failure marker (no raw prompt/output content).
    await storage.createAuditLog({
      sessionId,
      action: "narration_write_failed",
      eventCategory: "PUBLICATION_LIFECYCLE",
      details: { reason: msg, narrationKind: entry.kind },
    }).catch((auditErr: unknown) => {
      console.error(`[NARRATION] Session ${sessionId}: could not record narration failure audit event:`, auditErr instanceof Error ? auditErr.message : String(auditErr));
    });
  }
}

/**
 * Canonical audit-log action names this builder consumes when reconstructing
 * narration from history. Keep in sync with the emitters that use them.
 */
export const NARRATION_AUDIT_ACTIONS = [
  "pre_scan_completed",
  "pre_scan",
  "self_correction",
  "evidence_grounding",
  "emergency_fallback_generated",
  "synthesis_retry_initiated",
] as const;

export function buildNarrationEntries(
  session: Session,
  logs: AuditLog[],
  opts: BuildOptions = {},
): NarrationEntry[] {
  const admin = !!opts.admin;
  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  const decisionState = ai.decisionState as DecisionStateWithNarration | undefined;
  const sessionTs = ts(session.createdAt, new Date(0).toISOString());
  const entries: NarrationEntry[] = [];

  // Runtime-emitted entries are authoritative for the kinds they cover. We
  // record which kinds the runtime already produced so the reconstruction
  // pass below can skip those kinds (avoiding duplication) while still
  // adding entries for kinds nobody emitted at runtime.
  const runtimeKindsCovered = new Set<NarrationEntry["kind"]>();
  if (Array.isArray(decisionState?.runtimeNarration) && decisionState!.runtimeNarration!.length > 0) {
    for (const e of decisionState!.runtimeNarration!) {
      entries.push({
        ...e,
        detail: admin ? (e.detail ?? null) : null,
      });
      runtimeKindsCovered.add(e.kind);
    }
  }
  const coveredByRuntime = (k: NarrationEntry["kind"]) => runtimeKindsCovered.has(k);

  // Pre-scan (recorded as audit log if present)
  const preScanLog = logs.find((l) => l.action === "pre_scan_completed" || l.action === "pre_scan");
  if (preScanLog && !coveredByRuntime("pre_scan")) {
    const d = (preScanLog.details as Record<string, any>) || {};
    const qCount = Array.isArray(d.questions) ? d.questions.length : (d.questionCount ?? null);
    const skipped = d.skipped === true;
    entries.push({
      id: `pre_scan_${preScanLog.id}`,
      kind: "pre_scan",
      phase: null,
      summary: skipped
        ? "Pre-scan ran and found no contradictions or ambiguities."
        : qCount
          ? `Pre-scan surfaced ${qCount} clarification${qCount === 1 ? "" : "s"} before execution.`
          : "Pre-scan completed.",
      detail: admin ? trimStr(JSON.stringify(d), 1500) : null,
      timestamp: ts(preScanLog.createdAt, sessionTs),
    });
  }

  // Self-correction
  const scLog = logs.find((l) => l.action === "self_correction");
  if (scLog && !coveredByRuntime("self_correction")) {
    const d = (scLog.details as Record<string, any>) || {};
    const auto = d.auto_corrected === true;
    if (auto) {
      const sanitized = sanitizeRecoveryReason(d.recovery_reason as string | null) || "Automatic correction applied";
      entries.push({
        id: `self_correction_${scLog.id}`,
        kind: "self_correction",
        phase: null,
        summary: sanitized,
        detail: admin
          ? trimStr(`recovery_reason=${d.recovery_reason ?? "n/a"}; missing=${JSON.stringify(d.missing_elements ?? [])}; scaffold=${d.scaffold_generated ? "yes" : "no"}; recoverability=${d.recoverability_score ?? "n/a"}`, 1500)
          : null,
        timestamp: ts(scLog.createdAt, sessionTs),
      });
    }
  }

  // Inevitability gate
  if (ai.inevitabilityGateRan && !coveredByRuntime("inevitability")) {
    const inevitable = ai.decisionInevitable === true;
    const reason = (ai.inevitabilityReason as string | null) || (ai.ambiguityReason as string | null) || "";
    entries.push({
      id: `inevitability_${session.id}`,
      kind: "inevitability",
      phase: null,
      summary: inevitable
        ? "Inevitability check determined the decision was already locked — analysis was condensed to the decision-critical path."
        : "Inevitability check confirmed the decision required full analysis.",
      detail: admin ? trimStr(reason, 1500) : null,
      timestamp: ts(session.createdAt, sessionTs),
    });

    // Phase skipping (only meaningful when override applied)
    const skippedFamilies = Array.isArray(ai.skippedFamilies) ? (ai.skippedFamilies as string[]) : [];
    if (ai.executionOverrideApplied && skippedFamilies.length > 0 && !coveredByRuntime("phase_skipped")) {
      entries.push({
        id: `phase_skipped_${session.id}`,
        kind: "phase_skipped",
        phase: null,
        summary: `${skippedFamilies.length} phase ${skippedFamilies.length === 1 ? "family" : "families"} skipped because the decision was already determined.`,
        detail: admin
          ? trimStr(`families=${skippedFamilies.join(", ")}; phaseIds=${JSON.stringify(ai.skippedPhaseIds ?? [])}`, 1500)
          : null,
        timestamp: ts(session.createdAt, sessionTs),
      });
    }
  }

  // Constraint extraction (from decisionState.constraintSelection)
  if (decisionState?.constraintSelection && !coveredByRuntime("constraint_extraction")) {
    const cs = decisionState.constraintSelection;
    const candCount = Array.isArray(cs.candidates) ? cs.candidates.length : 0;
    const elimCount = Array.isArray(cs.eliminations) ? cs.eliminations.length : 0;
    if (candCount > 0 || cs.dominant) {
      entries.push({
        id: `constraint_extraction_${session.id}`,
        kind: "constraint_extraction",
        phase: null,
        summary: cs.dominant
          ? `Identified ${candCount} candidate constraint${candCount === 1 ? "" : "s"} and selected the dominant one through ${elimCount} elimination round${elimCount === 1 ? "" : "s"}.`
          : `Identified ${candCount} candidate constraint${candCount === 1 ? "" : "s"}.`,
        detail: admin
          ? trimStr(`dominant=${cs.dominant ?? "n/a"}; reason=${cs.selectionReason ?? "n/a"}; tieBreak=${cs.tieBreakUsed}; crossValidationPassed=${cs.crossValidationPassed}`, 1500)
          : null,
        timestamp: sessionTs,
      });
    }
  }

  // Evidence grounding (look for evidence_grounding audit logs)
  const evLog = logs.find((l) => l.action === "evidence_grounding" || l.action === "evidence_grounding_completed");
  if (evLog && !coveredByRuntime("evidence_grounding")) {
    const d = (evLog.details as Record<string, any>) || {};
    const claims = d.claimCount ?? d.claims ?? null;
    entries.push({
      id: `evidence_grounding_${evLog.id}`,
      kind: "evidence_grounding",
      phase: null,
      summary: claims
        ? `Evidence-grounding pass anchored ${claims} claim${claims === 1 ? "" : "s"} to source signals.`
        : "Evidence-grounding pass anchored claims to source signals.",
      detail: admin ? trimStr(JSON.stringify(d), 1500) : null,
      timestamp: ts(evLog.createdAt, sessionTs),
    });
  }

  // Fallbacks (emergency fallback or synthesis retries)
  const fallbackLog = logs.find((l) => l.action === "emergency_fallback_generated");
  if (fallbackLog && !coveredByRuntime("fallback")) {
    entries.push({
      id: `fallback_${fallbackLog.id}`,
      kind: "fallback",
      phase: null,
      summary: "An emergency fallback summary was used to deliver a result after a synthesis issue.",
      detail: admin ? trimStr(JSON.stringify(fallbackLog.details ?? {}), 1500) : null,
      timestamp: ts(fallbackLog.createdAt, sessionTs),
    });
  }
  const retryCount = logs.filter((l) => l.action === "synthesis_retry_initiated").length;
  if (retryCount > 0 && !coveredByRuntime("fallback")) {
    entries.push({
      id: `fallback_retries_${session.id}`,
      kind: "fallback",
      phase: null,
      summary: `Output assembly was retried ${retryCount} time${retryCount === 1 ? "" : "s"} to recover from validation issues.`,
      detail: admin ? `synthesis_retry_initiated count=${retryCount}` : null,
      timestamp: sessionTs,
    });
  }

  // Confidence backing
  if (decisionState && !coveredByRuntime("confidence_backing")) {
    const conf = decisionState.stability?.confidenceScore;
    const stability = decisionState.stability?.stabilityVerdict;
    if (conf !== null && conf !== undefined) {
      entries.push({
        id: `confidence_backing_${session.id}`,
        kind: "confidence_backing",
        phase: null,
        summary: `Confidence ${typeof conf === "number" ? `score ${conf}` : conf}${stability ? ` — stability ${stability}` : ""}.`,
        detail: admin
          ? trimStr(`reversalThreshold=${decisionState.stability?.reversalThreshold ?? "n/a"}; volatility=${decisionState.stability?.volatilityLevel ?? "n/a"}; contradictions=${decisionState.stability?.contradictionCount ?? 0}`, 1500)
          : null,
        timestamp: sessionTs,
      });
    }
  }

  return entries;
}
