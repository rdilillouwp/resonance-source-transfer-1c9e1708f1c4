/**
 * Pure, side-effect-free builder for the collector_timeout_diagnostic field.
 *
 * Extracted into its own module so unit tests can import it without triggering
 * the module-level process.exit() calls in collect-control-pairs.ts (--model,
 * --provider, etc. argument validation).
 *
 * The async HTTP-calling wrapper (collectTimeoutDiagnostic) stays in
 * collect-control-pairs.ts and delegates here for the pure construction step.
 */

/**
 * Raw endpoint responses used to build a timeout diagnostic.
 * Each field is null when the corresponding endpoint was inaccessible or
 * returned a non-200 status. Exported for unit testing the pure builder.
 */
export interface TimeoutDiagnosticSources {
  /** Parsed body of GET /api/sessions/:id/public-response (status + publicationState). */
  poll: { status: string; publicationState: string | null | undefined } | null;
  /**
   * Parsed body of GET /api/sessions/:id/canary-diagnostics.
   * synthesisStatus: from AI blob (null when synthesis not yet started).
   */
  canary: { synthesisStatus: string | null | undefined } | null;
  /**
   * Parsed body of GET /api/admin/sessions/:id/audit-trace.
   * Admin-only — null for non-admin benchmark sessions (403 returned).
   * outputStatus: session.outputStatus column (delivery state, distinct from publicationState).
   * persistedAuditLogs: ordered audit-log rows; last phase_passed/phase_failed entry → last phase.
   */
  auditTrace: {
    outputStatus: string | null | undefined;
    persistedAuditLogs?: Array<{ action?: string; details?: unknown }> | null;
  } | null;
}

/**
 * Pure, side-effect-free builder: constructs the collector_timeout_diagnostic
 * object from pre-fetched endpoint responses. Exported for unit testing.
 *
 * Fields always present: session_id, elapsed_ms, last_session_status (from
 * lastKnownPollStatus or poll response), sampled_at_iso.
 *
 * Fields populated when canary-diagnostics is available:
 *   last_synthesis_status, synthesis_attempted.
 *
 * Fields populated when admin audit-trace is available (admin auth required):
 *   last_output_status (session.outputStatus — delivery state distinct from
 *   publication state), last_phase_id, last_phase_status (from the last phase
 *   audit-log entry).
 *
 * NOT included (not exposed by any session-owner endpoint):
 *   synthesis_started_at — written to the AI blob but not returned by
 *   public/session-owner APIs.
 */
export function buildTimeoutDiagnostic(
  sessionId: number,
  elapsedMs: number,
  lastKnownSessionStatus: string | null,
  sources: TimeoutDiagnosticSources,
  sampledAtIso: string,
): Record<string, unknown> {
  // Base fields — always populated regardless of endpoint availability.
  const diag: Record<string, unknown> = {
    session_id: sessionId,
    elapsed_ms: elapsedMs,
    // Prefer the fresher poll response; fall back to what was tracked during the polling loop.
    last_session_status: sources.poll?.status ?? lastKnownSessionStatus,
    last_publication_state: sources.poll?.publicationState ?? null,
    // From admin audit-trace (session.outputStatus column — delivery state, not publication state).
    // Null when the benchmark session lacks admin auth (expected for invite-code sessions).
    last_output_status: sources.auditTrace?.outputStatus ?? null,
    // From canary-diagnostics AI blob field.
    last_synthesis_status: sources.canary?.synthesisStatus ?? null,
    synthesis_attempted: sources.canary != null
      ? typeof sources.canary.synthesisStatus === "string"
      : null,
    // From admin audit-trace persistedAuditLogs — last phase event.
    // Null when audit-trace is inaccessible.
    last_phase_id: null as string | null,
    last_phase_status: null as string | null,
    sampled_at_iso: sampledAtIso,
  };

  // Parse last phase event from audit-trace log when available.
  const logs = sources.auditTrace?.persistedAuditLogs;
  if (Array.isArray(logs) && logs.length > 0) {
    const phaseEvents = logs.filter(
      (l) => l.action === "phase_passed" || l.action === "phase_failed",
    );
    if (phaseEvents.length > 0) {
      const last = phaseEvents[phaseEvents.length - 1];
      const details =
        typeof last.details === "object" && last.details !== null
          ? (last.details as Record<string, unknown>)
          : {};
      diag.last_phase_id =
        typeof details["phaseId"] === "string" ? details["phaseId"] :
        typeof details["phase_id"] === "string" ? details["phase_id"] : null;
      diag.last_phase_status = typeof last.action === "string" ? last.action : null;
    }
  }

  return diag;
}
