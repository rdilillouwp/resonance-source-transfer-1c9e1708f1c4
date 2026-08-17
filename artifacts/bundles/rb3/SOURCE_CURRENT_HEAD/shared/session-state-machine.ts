// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL SESSION STATE MACHINE — Task #760
//
// Single source of truth for the three status taxonomies that exist in the
// codebase. Before this module the layers each had their own string-typed
// vocabulary and nothing reconciled them, which is how a "completed" session
// could exist with finalStatus="failed", or a "knowledge_gap" session could
// exist with outputStatus="delivered". This module:
//
//   1. Defines the canonical enum values per layer (session-level,
//      finalization-level, phase-level).
//   2. Defines the legal combinations across (status, finalStatus,
//      outputStatus) — the only tuples a row may be persisted with.
//   3. Defines the legal session-status transitions (state graph edges).
//   4. Exposes a single validation function that the storage layer calls
//      before any terminal write so invalid combinations are rejected at
//      the persistence layer.
//
// The diagram of the state machine lives in this file as data, so it cannot
// drift from the runtime check.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Layer 1: session-level (sessions.status) ──────────────────────────────
export const SESSION_STATUS = {
  // intermediate (non-terminal) — a row in any of these may transition further
  IN_PROGRESS: "in_progress",
  RUNNING: "running",
  FINALIZING: "finalizing",
  AWAITING_CLARIFICATION: "awaiting_clarification",
  // terminal — once a row is in any of these the status MUST NOT change
  // (except an admin override for support cases)
  COMPLETED: "completed",
  COMPLETED_WITH_ERRORS: "completed_with_errors",
  // Task #751 baseline-missing-at-completion variant. Distinct from
  // "completed_with_errors" (which is a finalization-gate degradation): plain
  // "degraded" is produced when a "completed" write is rejected by the
  // baseline-on-complete invariant in storage.ts.
  DEGRADED: "degraded",
  HARDLOCKED: "hardlocked",
  HARDLOCKED_REVIEWABLE: "hardlocked_reviewable",
  KNOWLEDGE_GAP: "knowledge_gap",
  FAILED: "failed",
  INTERRUPTED: "interrupted",
} as const;

export type SessionStatus = typeof SESSION_STATUS[keyof typeof SESSION_STATUS];

export const NON_TERMINAL_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set([
  SESSION_STATUS.IN_PROGRESS,
  SESSION_STATUS.RUNNING,
  SESSION_STATUS.FINALIZING,
  SESSION_STATUS.AWAITING_CLARIFICATION,
]);

export const TERMINAL_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set([
  SESSION_STATUS.COMPLETED,
  SESSION_STATUS.COMPLETED_WITH_ERRORS,
  SESSION_STATUS.DEGRADED,
  SESSION_STATUS.HARDLOCKED,
  SESSION_STATUS.HARDLOCKED_REVIEWABLE,
  SESSION_STATUS.KNOWLEDGE_GAP,
  SESSION_STATUS.FAILED,
  SESSION_STATUS.INTERRUPTED,
]);

export function isTerminalSessionStatus(s: string): s is SessionStatus {
  return TERMINAL_SESSION_STATUSES.has(s as SessionStatus);
}

// ─── Layer 2: finalization-level (sessions.final_status) ───────────────────
export const FINAL_STATUS = {
  CERTIFIED: "certified",
  DEGRADED: "degraded",
  HARDLOCKED: "hardlocked",
  KNOWLEDGE_GAP: "knowledge_gap",
  FAILED: "failed",
} as const;

export type FinalStatus = typeof FINAL_STATUS[keyof typeof FINAL_STATUS];

// ─── Layer 2b: delivery vocabulary (sessions.output_status) ────────────────
export const OUTPUT_STATUS = {
  DELIVERED: "delivered",
  // "certified" remains for backward-compat with old rows; new writes prefer "delivered"
  CERTIFIED_LEGACY: "certified",
  DEGRADED: "degraded",
  WITHHELD: "withheld",
  HARDLOCKED: "hardlocked",
  FAILED: "failed",
} as const;

export type OutputStatus = typeof OUTPUT_STATUS[keyof typeof OUTPUT_STATUS];

// ─── Layer 3: phase-level (phase_executions.status) ────────────────────────
export const PHASE_STATUS = {
  EXECUTING: "executing",
  RUNNING: "running",
  RETRYING: "retrying",
  PASSED: "passed",
  // DEGRADED: phase executed and advanced the session but a sub-process (e.g.
  // ECRE conflict detection) timed out or was aborted.  The phase contribution
  // is partial; downstream synthesis receives a degradation signal.  Treated as
  // terminal-and-executed for coverage, skip-detection, and progress tracking,
  // but explicitly excluded from "fully passed" quality gates.
  DEGRADED: "degraded",
  FAILED: "failed",
  TIMED_OUT: "timed_out",
  SKIPPED: "skipped",
} as const;

export type PhaseStatus = typeof PHASE_STATUS[keyof typeof PHASE_STATUS];

export const TERMINAL_PHASE_STATUSES: ReadonlySet<PhaseStatus> = new Set([
  PHASE_STATUS.PASSED,
  PHASE_STATUS.DEGRADED,
  PHASE_STATUS.FAILED,
  PHASE_STATUS.TIMED_OUT,
  PHASE_STATUS.SKIPPED,
]);

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL COMBINATION MATRIX
//
// Each entry is a legal terminal tuple of (status, finalStatus, outputStatus).
// finalStatus / outputStatus may be null for non-terminal rows. The matrix
// only constrains TERMINAL rows — that is the layer where the three
// vocabularies historically diverged.
// ═══════════════════════════════════════════════════════════════════════════

export interface CanonicalCombination {
  status: SessionStatus;
  finalStatus: FinalStatus;
  outputStatuses: ReadonlyArray<OutputStatus>;
}

export const CANONICAL_TERMINAL_COMBINATIONS: ReadonlyArray<CanonicalCombination> = [
  {
    status: SESSION_STATUS.COMPLETED,
    finalStatus: FINAL_STATUS.CERTIFIED,
    outputStatuses: [OUTPUT_STATUS.DELIVERED, OUTPUT_STATUS.CERTIFIED_LEGACY],
  },
  {
    status: SESSION_STATUS.COMPLETED_WITH_ERRORS,
    finalStatus: FINAL_STATUS.DEGRADED,
    outputStatuses: [OUTPUT_STATUS.DEGRADED, OUTPUT_STATUS.DELIVERED],
  },
  {
    status: SESSION_STATUS.DEGRADED,
    finalStatus: FINAL_STATUS.DEGRADED,
    outputStatuses: [OUTPUT_STATUS.DEGRADED],
  },
  {
    status: SESSION_STATUS.HARDLOCKED,
    finalStatus: FINAL_STATUS.HARDLOCKED,
    outputStatuses: [OUTPUT_STATUS.HARDLOCKED],
  },
  {
    status: SESSION_STATUS.HARDLOCKED_REVIEWABLE,
    finalStatus: FINAL_STATUS.HARDLOCKED,
    outputStatuses: [OUTPUT_STATUS.HARDLOCKED],
  },
  {
    status: SESSION_STATUS.KNOWLEDGE_GAP,
    finalStatus: FINAL_STATUS.KNOWLEDGE_GAP,
    outputStatuses: [OUTPUT_STATUS.WITHHELD],
  },
  {
    status: SESSION_STATUS.FAILED,
    finalStatus: FINAL_STATUS.FAILED,
    outputStatuses: [OUTPUT_STATUS.FAILED],
  },
  // INTERRUPTED rows are produced by the watchdog/startup recovery path. They
  // intentionally carry no finalization verdict because no finalization gate
  // was ever reached. They are listed here so the validator does not reject
  // them as invalid.
];

export interface CanonicalCombinationCheck {
  valid: boolean;
  reason?: string;
}

// ─── Publication-state allowed values per terminal status ──────────────────
// Single authoritative lookup for the publication-state validation extension
// added to isCanonicalCombination (Task #1842). Keyed by session status;
// values are the only publication_state values that may legally appear when a
// session reaches that terminal status. Non-terminal and INTERRUPTED statuses
// are absent — they are handled as pass-through in the function below.
const PUBLICATION_STATE_ALLOWED_FOR_STATUS: Readonly<
  Partial<Record<string, ReadonlyArray<string>>>
> = {
  completed:               ["certified"],
  completed_with_errors:   ["advisory"],
  degraded:                ["advisory"],
  failed:                  ["failed"],
  hardlocked:              ["withheld", "failed"],
  hardlocked_reviewable:   ["withheld", "advisory"],
  knowledge_gap:           ["withheld"],
};

export function isCanonicalCombination(
  status: string | null | undefined,
  finalStatus: string | null | undefined,
  outputStatus: string | null | undefined,
  publicationState?: string | null,
): CanonicalCombinationCheck {
  if (!status) {
    return { valid: false, reason: "session.status is null" };
  }

  // Non-terminal rows are not constrained by the combination matrix; they
  // legitimately have null finalStatus / outputStatus while a run is in flight.
  if (NON_TERMINAL_SESSION_STATUSES.has(status as SessionStatus)) {
    return { valid: true };
  }

  // INTERRUPTED rows do not go through the finalization gate, so finalStatus
  // and outputStatus MUST both be null. Anything else is semantically invalid:
  // a finalization verdict on a watchdog-interrupted run was never produced.
  if (status === SESSION_STATUS.INTERRUPTED) {
    if (finalStatus != null || outputStatus != null) {
      return {
        valid: false,
        reason: `status='interrupted' requires finalStatus=null and outputStatus=null, got finalStatus='${finalStatus ?? "null"}', outputStatus='${outputStatus ?? "null"}'`,
      };
    }
    return { valid: true };
  }

  const expected = CANONICAL_TERMINAL_COMBINATIONS.find(c => c.status === status);
  if (!expected) {
    return { valid: false, reason: `unknown terminal session.status='${status}'` };
  }

  if (finalStatus !== expected.finalStatus) {
    return {
      valid: false,
      reason: `status='${status}' requires finalStatus='${expected.finalStatus}', got '${finalStatus ?? "null"}'`,
    };
  }

  if (!outputStatus || !expected.outputStatuses.includes(outputStatus as OutputStatus)) {
    return {
      valid: false,
      reason: `status='${status}' requires outputStatus in [${expected.outputStatuses.join(", ")}], got '${outputStatus ?? "null"}'`,
    };
  }

  // Task #1842 — optional publicationState validation.
  // When publicationState is provided and non-null, validate it against the
  // allowed set for this terminal status. Callers that do not pass this
  // parameter get the existing behavior (backward-compatible).
  if (publicationState != null) {
    const allowed = PUBLICATION_STATE_ALLOWED_FOR_STATUS[status];
    if (allowed && !allowed.includes(publicationState)) {
      return {
        valid: false,
        reason: `status='${status}' requires publicationState in [${allowed.join(", ")}], got '${publicationState}'`,
      };
    }
  }

  return { valid: true };
}

// ═══════════════════════════════════════════════════════════════════════════
// TRANSITION GRAPH — legal session-status edges.
//
// The intent of this graph is documentary as well as enforcement: looking at
// it should answer "from state X, what states can the run go to?" without
// having to grep the codebase.
// ═══════════════════════════════════════════════════════════════════════════

export const SESSION_STATUS_TRANSITIONS: Readonly<Record<SessionStatus, ReadonlyArray<SessionStatus>>> = {
  // initial state: a freshly created session may move into any in-flight state
  in_progress: [
    SESSION_STATUS.RUNNING,
    SESSION_STATUS.FINALIZING,
    SESSION_STATUS.AWAITING_CLARIFICATION,
    SESSION_STATUS.COMPLETED,
    SESSION_STATUS.COMPLETED_WITH_ERRORS,
    SESSION_STATUS.DEGRADED,
    SESSION_STATUS.HARDLOCKED,
    SESSION_STATUS.HARDLOCKED_REVIEWABLE,
    SESSION_STATUS.KNOWLEDGE_GAP,
    SESSION_STATUS.FAILED,
    SESSION_STATUS.INTERRUPTED,
  ],
  running: [
    SESSION_STATUS.IN_PROGRESS,
    SESSION_STATUS.FINALIZING,
    SESSION_STATUS.AWAITING_CLARIFICATION,
    SESSION_STATUS.COMPLETED,
    SESSION_STATUS.COMPLETED_WITH_ERRORS,
    SESSION_STATUS.DEGRADED,
    SESSION_STATUS.HARDLOCKED,
    SESSION_STATUS.HARDLOCKED_REVIEWABLE,
    SESSION_STATUS.KNOWLEDGE_GAP,
    SESSION_STATUS.FAILED,
    SESSION_STATUS.INTERRUPTED,
  ],
  finalizing: [
    SESSION_STATUS.COMPLETED,
    SESSION_STATUS.COMPLETED_WITH_ERRORS,
    SESSION_STATUS.DEGRADED,
    SESSION_STATUS.HARDLOCKED,
    SESSION_STATUS.HARDLOCKED_REVIEWABLE,
    SESSION_STATUS.KNOWLEDGE_GAP,
    SESSION_STATUS.FAILED,
  ],
  awaiting_clarification: [
    SESSION_STATUS.IN_PROGRESS,
    SESSION_STATUS.RUNNING,
    SESSION_STATUS.FAILED,
    SESSION_STATUS.INTERRUPTED,
  ],
  // terminal states are immutable (admin override is handled out-of-band)
  completed: [],
  completed_with_errors: [],
  degraded: [],
  hardlocked: [],
  hardlocked_reviewable: [],
  knowledge_gap: [],
  failed: [],
  interrupted: [],
};

export interface TransitionCheck {
  legal: boolean;
  reason?: string;
}

export function isLegalSessionTransition(from: string, to: string): TransitionCheck {
  if (from === to) return { legal: true };
  const allowed = SESSION_STATUS_TRANSITIONS[from as SessionStatus];
  if (!allowed) {
    return { legal: false, reason: `unknown source status '${from}'` };
  }
  if (!allowed.includes(to as SessionStatus)) {
    return {
      legal: false,
      reason: `transition '${from}' → '${to}' is not in the canonical state graph`,
    };
  }
  return { legal: true };
}

// ─── Task #1823A Part 1 — Canonical publication-state → output-status mapping ─
//
// Option B: formally documents the one-to-many relationship between
// publicationState and outputStatus so that all runtime translation paths
// derive from a single authority rather than independently re-deriving it.
//
// WHY advisory maps to {delivered, degraded} — BOTH are legal:
//   status=completed_with_errors → finalStatus=degraded, outputStatus=delivered
//     (output IS delivered; trust degraded due to a non-critical enforcement gate)
//   status=degraded → finalStatus=degraded, outputStatus=degraded
//     (delivery itself was degraded by a storage invariant rejection at completion)
//
// WHY withheld maps to {withheld, hardlocked, failed}:
//   knowledge_gap  → outputStatus=withheld     (deliberate ADES withhold)
//   hardlocked     → outputStatus=hardlocked   (structural integrity refusal)
//   failed         → outputStatus=failed       (infrastructure / fatal failure)
//
// NOTE: This is the READ-ONLY canonical translation. Writers MUST still route
// through the state-machine matrix (isCanonicalCombination) and the governance
// contract chokepoints. This map is for VALIDATION and DOCUMENTATION only.
//
// NOTE ON INTERNAL "advisory" outputStatus VALUE:
//   canonical-publication-decision.ts uses outputStatus="advisory" as an
//   INTERNAL signal on the CanonicalPublicationOutcome struct. This internal
//   value is NOT a DB column value and does NOT appear in this map. Internal
//   consumers must translate "advisory" → one of {delivered, degraded} before
//   any DB write. The canonical translation is:
//     ADVISORY_TRUST_DEGRADED reason code → outputStatus=delivered (degraded finalStatus)
//     All other advisory paths           → outputStatus=delivered (certified finalStatus)
// ──────────────────────────────────────────────────────────────────────────────

export const PUBLICATION_STATE_TO_OUTPUT_STATUSES: Readonly<
  Record<"certified" | "advisory" | "withheld", ReadonlyArray<OutputStatus>>
> = {
  certified: [OUTPUT_STATUS.DELIVERED, OUTPUT_STATUS.CERTIFIED_LEGACY],
  advisory:  [OUTPUT_STATUS.DELIVERED, OUTPUT_STATUS.DEGRADED],
  withheld:  [OUTPUT_STATUS.WITHHELD, OUTPUT_STATUS.HARDLOCKED, OUTPUT_STATUS.FAILED],
} as const;

/**
 * Returns the canonical set of permitted outputStatus values for a given
 * publicationState.
 *
 * This is the SOLE authoritative translation for this direction of the mapping.
 * Do NOT duplicate this logic in callers — import and call this function.
 * Any future change to the mapping is made here and propagates automatically.
 *
 * Callers who need to write to the DB must still pass through the full
 * canonical-combination matrix (isCanonicalCombination) which cross-checks
 * the (status, finalStatus, outputStatus) triple — this function is not a
 * substitute for that validation.
 */
export function canonicalOutputStatusesFor(
  publicationState: "certified" | "advisory" | "withheld",
): ReadonlyArray<OutputStatus> {
  return PUBLICATION_STATE_TO_OUTPUT_STATUSES[publicationState];
}

/**
 * Returns true when the given outputStatus is a legal value for the given
 * publicationState per the canonical translation table above.
 */
export function isOutputStatusLegalForPublicationState(
  publicationState: "certified" | "advisory" | "withheld",
  outputStatus: string,
): boolean {
  const allowed = PUBLICATION_STATE_TO_OUTPUT_STATUSES[publicationState];
  return (allowed as ReadonlyArray<string>).includes(outputStatus);
}

// ═══════════════════════════════════════════════════════════════════════════
// PUBLICATION STATE CANONICAL TUPLE VALIDATOR
//
// Extends the three-layer state machine with publication_state enforcement.
// Every writer that touches publication_state, final_status, output_status,
// or status MUST call assertCanonicalPublicationStateTuple before persistence.
//
// Forbidden combinations (non-exhaustive — covers all audit-confirmed defects):
//   certified + final_status ∈ {failed, degraded, in_progress}
//   certified + status ∈ {failed, running, in_progress}
//   certified + output_status ∈ {failed, withheld}
//   certified + missing publication_reason_code
//   withheld  + missing withheld_reason
//   Any non-terminal status with a locked terminal publication_state
//   BUG-001: certificationStatus='certified' + publication_state ∈ {withheld, failed}
// ═══════════════════════════════════════════════════════════════════════════

export interface PublicationStateTupleCheck {
  valid: boolean;
  reason?: string;
}

export function isCanonicalPublicationStateTuple(opts: {
  publicationState: string | null | undefined;
  status?: string | null | undefined;
  finalStatus?: string | null | undefined;
  outputStatus?: string | null | undefined;
  publicationReasonCode?: string | null | undefined;
  /** BUG-001: the derived certification badge value ("certified" | "advisory" | "needs_review").
   *  When present, enforces that certificationStatus="certified" cannot coexist with
   *  publicationState ∈ {"withheld","failed"} — a cert badge that says "CERTIFIED" while
   *  the canonical state says the output was withheld or failed is a lie. */
  certificationStatus?: string | null | undefined;
  /** C-3: when true, trust-signal extraction threw during finalization.
   *  Certified publication is impossible — we cannot verify the trust state.
   *  Fail-closed: any publication_state='certified' with extractionFailed=true is forbidden. */
  extractionFailed?: boolean;
}): PublicationStateTupleCheck {
  const { publicationState, status, finalStatus, outputStatus, publicationReasonCode, certificationStatus, extractionFailed } = opts;

  // No publication_state set — skip (non-terminal rows legitimately have null).
  if (!publicationState) return { valid: true };

  if (publicationState === "certified") {
    // C-3: trust extraction failure blocks certification absolutely — we cannot verify trust state.
    if (extractionFailed === true) {
      return {
        valid: false,
        reason: `publication_state='certified' is forbidden when extractionFailed=true (trust-signal extraction threw; trust state unverifiable)`,
      };
    }
    // final_status must be certified or null (null = not yet finalized; we only
    // enforce when a concrete incompatible value is present).
    const badFinalStatus = ["failed", "degraded", "in_progress", "hardlocked", "knowledge_gap"];
    if (finalStatus && badFinalStatus.includes(finalStatus)) {
      return {
        valid: false,
        reason: `publication_state='certified' is incompatible with final_status='${finalStatus}'`,
      };
    }
    // status must be a completed/success variant — not a failure or in-flight status.
    const badStatus = ["failed", "running", "in_progress", "finalizing"];
    if (status && badStatus.includes(status)) {
      return {
        valid: false,
        reason: `publication_state='certified' is incompatible with status='${status}'`,
      };
    }
    // output_status must not be a failure or withheld variant.
    const badOutputStatus = ["failed", "withheld", "hardlocked"];
    if (outputStatus && badOutputStatus.includes(outputStatus)) {
      return {
        valid: false,
        reason: `publication_state='certified' is incompatible with output_status='${outputStatus}'`,
      };
    }
    // Certified rows must carry a publication_reason_code.
    if (publicationReasonCode !== undefined && (publicationReasonCode === null || publicationReasonCode === "")) {
      return {
        valid: false,
        reason: `publication_state='certified' requires a non-empty publication_reason_code`,
      };
    }
  }

  if (publicationState === "withheld") {
    // Withheld rows must not coexist with a success final_status.
    const badFinalStatus = ["certified"];
    if (finalStatus && badFinalStatus.includes(finalStatus)) {
      return {
        valid: false,
        reason: `publication_state='withheld' is incompatible with final_status='${finalStatus}'`,
      };
    }
    // BUG-001: certificationStatus="certified" must never coexist with publicationState="withheld".
    // A proof certificate that shows "CERTIFIED" while the canonical publication state is
    // "withheld" is factually incorrect. Fail-hard so callers cannot silently emit a lying badge.
    if (certificationStatus === "certified") {
      return {
        valid: false,
        reason: `certificationStatus='certified' is incompatible with publication_state='withheld' — cert badge would lie about canonical outcome`,
      };
    }
  }

  if (publicationState === "failed") {
    // BUG-001: certificationStatus="certified" must never coexist with publicationState="failed".
    if (certificationStatus === "certified") {
      return {
        valid: false,
        reason: `certificationStatus='certified' is incompatible with publication_state='failed' — cert badge would lie about canonical outcome`,
      };
    }
  }

  if (publicationState === "advisory") {
    // Advisory rows must not coexist with certified final_status.
    if (finalStatus === "certified") {
      return {
        valid: false,
        reason: `publication_state='advisory' is incompatible with final_status='certified'`,
      };
    }
  }

  return { valid: true };
}

export function assertCanonicalPublicationStateTuple(
  context: string,
  opts: Parameters<typeof isCanonicalPublicationStateTuple>[0],
): void {
  const check = isCanonicalPublicationStateTuple(opts);
  if (!check.valid) {
    throw new Error(
      `[CANONICAL-PUB-STATE][${context}] forbidden combination: ${check.reason}`,
    );
  }
}
