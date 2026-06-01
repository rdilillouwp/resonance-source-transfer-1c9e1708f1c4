// ═══════════════════════════════════════════════════════════════════════════
// PUBLICATION LIFECYCLE AUDIT — Task #1334
//
// Typed helper for emitting structured PUBLICATION_LIFECYCLE audit log entries.
// All state transitions, invariant violations, rescue promotions, sanitizer
// applications, and repair-pass events that flow through the finalization
// pipeline are recorded via this module.
//
// Event category: 'PUBLICATION_LIFECYCLE'
// (additive alongside 'ATTACHMENT_INGESTION' from Task #1325D)
//
// Pure emit functions — each is fire-and-forget. The inner Promise rejection
// is swallowed via .catch(() => {}). The outer try/catch protects against
// synchronous throws (e.g. missing createAuditLog on a test-mock storage)
// so a logging failure NEVER blocks the publication write path.
// ═══════════════════════════════════════════════════════════════════════════

export const PUBLICATION_LIFECYCLE = "PUBLICATION_LIFECYCLE";

// ─── Event type interfaces ────────────────────────────────────────────────

export interface PublicationStateTransitionEvent {
  fromState: string | null;
  toState: string;
  reason: string;
  sessionId: number;
  via?: string;
}

export interface InvariantViolationCaughtEvent {
  detectedState: string;
  correctedState: string;
  violationDescription: string;
  sessionId: number;
  violationCode?: string;
}

export interface RescuePathPromotedEvent {
  rescueType: "Bug-B" | "Bug-C" | "PDO" | "verified-phase" | "withheld-advisory" | "audit-log-rescue";
  fromState: string;
  toState: string;
  sessionId: number;
  detail?: string;
}

export interface SanitizerAppliedEvent {
  sessionId: number;
  markersStrippedCount: number;
  writebackPerformed: boolean;
  field?: string;
}

export interface RepairPassAppliedEvent {
  sessionId: number;
  sectionRepaired: string;
  repairType: "structural" | "header" | "empty_field" | "markup_strip" | "output_contract";
  reasonCode: string;
  succeeded: boolean;
  bodyLenBefore?: number | null;
  bodyLenAfter?: number | null;
}

// ─── Storage interface (duck-typed to avoid circular imports) ─────────────
// Use the actual AuditLogDetails type from shared/schema so callers that pass
// IStorage or DatabaseStorage satisfy contravariance at the `details` field.

import type { AuditLogDetails } from "../../../shared/schema";

interface AuditLogWritable {
  createAuditLog(entry: {
    sessionId: number;
    action: string;
    details?: AuditLogDetails | null;
    eventCategory?: string | null;
  }): Promise<unknown>;
}

// ─── Emit helpers ─────────────────────────────────────────────────────────
// Every function is fire-and-forget:
//   - try/catch guards against synchronous throws (e.g. missing method on mock)
//   - .catch(() => {}) swallows async/Promise rejections
// A logging failure must NEVER interrupt the publication write path.

export function emitPublicationStateTransition(
  storage: AuditLogWritable,
  event: PublicationStateTransitionEvent,
): void {
  try {
    storage.createAuditLog({
      sessionId: event.sessionId,
      action: "PUBLICATION_STATE_TRANSITION",
      eventCategory: PUBLICATION_LIFECYCLE,
      details: {
        fromState: event.fromState,
        toState: event.toState,
        reason: event.reason,
        sessionId: event.sessionId,
        via: event.via ?? null,
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}

export function emitInvariantViolationCaught(
  storage: AuditLogWritable,
  event: InvariantViolationCaughtEvent,
): void {
  try {
    storage.createAuditLog({
      sessionId: event.sessionId,
      action: "INVARIANT_VIOLATION_CAUGHT",
      eventCategory: PUBLICATION_LIFECYCLE,
      details: {
        detectedState: event.detectedState,
        correctedState: event.correctedState,
        violationDescription: event.violationDescription,
        violationCode: event.violationCode ?? null,
        sessionId: event.sessionId,
        failureType: "PRODUCT_FAILURE",
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}

export function emitRescuePathPromoted(
  storage: AuditLogWritable,
  event: RescuePathPromotedEvent,
): void {
  try {
    storage.createAuditLog({
      sessionId: event.sessionId,
      action: "RESCUE_PATH_PROMOTED",
      eventCategory: PUBLICATION_LIFECYCLE,
      details: {
        rescueType: event.rescueType,
        fromState: event.fromState,
        toState: event.toState,
        sessionId: event.sessionId,
        detail: event.detail ?? null,
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}

export function emitSanitizerApplied(
  storage: AuditLogWritable,
  event: SanitizerAppliedEvent,
): void {
  try {
    storage.createAuditLog({
      sessionId: event.sessionId,
      action: "SANITIZER_APPLIED",
      eventCategory: PUBLICATION_LIFECYCLE,
      details: {
        markersStrippedCount: event.markersStrippedCount,
        writebackPerformed: event.writebackPerformed,
        field: event.field ?? "synthesizedOutput",
        sessionId: event.sessionId,
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}

export function emitRepairPassApplied(
  storage: AuditLogWritable,
  event: RepairPassAppliedEvent,
): void {
  try {
    storage.createAuditLog({
      sessionId: event.sessionId,
      action: "REPAIR_PASS_APPLIED",
      eventCategory: PUBLICATION_LIFECYCLE,
      details: {
        sectionRepaired: event.sectionRepaired,
        repairType: event.repairType,
        reasonCode: event.reasonCode,
        succeeded: event.succeeded,
        bodyLenBefore: event.bodyLenBefore ?? null,
        bodyLenAfter: event.bodyLenAfter ?? null,
        sessionId: event.sessionId,
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Task #1769 — rescue-path manifest coverage.
 *
 * Emits a degenerate `prompt_composition_manifest` audit log entry for sessions
 * that reached a terminal state via a rescue path (Bug-B, Bug-C, PDO,
 * withheld→advisory) rather than through the normal `synthesizeFinalAnswer`
 * path. This ensures every terminal session produces a manifest entry
 * regardless of which finalization branch executed, enabling complete
 * channel-diagnostic coverage across all sessions.
 *
 * All boolean injection flags are false and numeric fields are zero/null
 * because the rescue path does not execute the synthesis prompt builder.
 * `builderUsed: "rescue_path"` is the sentinel value that distinguishes
 * these entries from normal synthesis manifests.
 */
export function emitRescuePathManifest(
  storage: AuditLogWritable,
  sessionId: number,
): void {
  try {
    storage.createAuditLog({
      sessionId,
      action: "prompt_composition_manifest",
      details: {
        builderUsed: "rescue_path",
        ASSActive: false,
        governingBlockInjected: false,
        dominantConstraintInjected: false,
        discardBlockInjected: false,
        discardMode: null,
        secondaryFramesPreserved: 0,
        symbolicBlockInjected: false,
        boundedSymbolicBlockInjected: false,
        toneFramingInjected: false,
        routePolicyUsed: null,
        sessionId,
      },
    }).catch((err: unknown) => console.warn('[PUBLICATION-LIFECYCLE-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[PUBLICATION-LIFECYCLE-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}
