// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS ERRORS — H10
//
// Typed error classes for synthesis boundary failures.
// These errors carry machine-readable root-cause codes so the finalization
// failure path can produce specific diagnostics instead of generic fallbacks.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Thrown when synthesis cannot proceed because there are no viable phase
 * outputs available. This occurs when all phase outputs were empty, contained
 * model errors, or were excluded by the artifact gate.
 *
 * Carrying specific `degradedRequiredPhases` allows the catch handler to
 * record exactly which required phases failed to contribute, enabling
 * forensic diagnosis without re-scanning audit logs.
 */
export class NoViableSynthesisCandidateError extends Error {
  readonly code = "NO_VIABLE_PHASE_CANDIDATES";

  constructor(
    readonly sessionId: number,
    readonly degradedRequiredPhases: Array<{
      phaseId: string;
      status: string;
    }>,
  ) {
    super(
      `No viable synthesis candidate exists for session ${sessionId}.`,
    );
    this.name = "NoViableSynthesisCandidateError";
    // Maintain prototype chain in transpiled environments.
    Object.setPrototypeOf(this, NoViableSynthesisCandidateError.prototype);
  }
}
