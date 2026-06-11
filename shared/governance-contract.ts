// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL GOVERNANCE CONTRACT — Task #887
//
// Single source of truth for the structural-governance layer described in the
// pro se non-provisional utility patent application No. 19/675,458.
//
// This module is intentionally PURE (no I/O, no storage, no fetch). Every
// downstream layer — finalization gate, certificate generator, public payload
// serializer, audit trace endpoint, hardlock UX — converges on the types,
// mappers, and predicates declared here. Nothing else may produce a public
// publication state, a public verdict label, or a final hardlock justification.
//
// What this module owns:
//   1. The internal terminal-state vocabulary (4 states).
//   2. The single pure mapper from internal terminal-state → public
//      publication state (3 states).
//   3. The integrity-score formula (locked weights, locked version).
//   4. The hardlock-justification structural shape (no free-text user data).
//   5. The audit-trace entry shape (write-once log records).
//   6. The run-state consistency validator (rejects illegal tuples before
//      they leave the system).
//   7. The system-version constants used to attest a deterministic run.
//
// What this module deliberately does NOT own:
//   - DB writes — only the storage layer does that.
//   - Output text — only `translateToPublic` produces user-facing labels.
//   - Status transitions — owned by `session-state-machine.ts`.
//   - Route families — owned by `server/lib/runtime/route-families.ts`.
//
// Patent surface (terminology used in the application):
//   - "Internal terminal state" = the system's private verdict.
//   - "Public publication state" = the rendered-to-user verdict.
//   - "Translation layer" = `translateToPublic`, the only allowed producer of
//     user-facing trust copy.
// ═══════════════════════════════════════════════════════════════════════════

import {
  PUBLICATION_STATES,
  PUBLICATION_TRUST_COPY,
  type PublicationState,
  type PublicationReasonCode,
} from "./publication-contract";
import {
  isCanonicalCombination,
  CANONICAL_TERMINAL_COMBINATIONS,
  type SessionStatus,
  type FinalStatus,
  type OutputStatus,
} from "./session-state-machine";

// ─── Internal terminal state ───────────────────────────────────────────────
// The four allowed internal verdicts. These are NEVER user-facing.
//
//   VALID_DECISION    — every required gate passed; eligible for certificate.
//   DEGRADED_DECISION — answer produced, but at least one required gate
//                       fell back / failed cross-check; advisory only.
//   FAILED            — no deliverable answer was produced.
//   HARDLOCK          — system refused to deliver an answer; structural
//                       justification required.

export const INTERNAL_TERMINAL_STATES = [
  "VALID_DECISION",
  "DEGRADED_DECISION",
  "FAILED",
  "HARDLOCK",
] as const;
export type InternalTerminalState = (typeof INTERNAL_TERMINAL_STATES)[number];

export function isInternalTerminalState(s: unknown): s is InternalTerminalState {
  return typeof s === "string" && (INTERNAL_TERMINAL_STATES as readonly string[]).includes(s);
}

// ─── Public publication state ──────────────────────────────────────────────
// The three public verdicts surfaced to users. Re-exported here so all callers
// can depend on a single module instead of importing from two places.

export type PublicPublicationState = PublicationState; // "certified" | "advisory" | "withheld"
export { PUBLICATION_STATES, PUBLICATION_TRUST_COPY };
export type { PublicationReasonCode };

// ─── Translation layer ─────────────────────────────────────────────────────
// PURE mapper. The only sanctioned producer of public-facing publication
// state and the only sanctioned producer of public-facing trust copy. The
// mapping table is total: every internal state maps to exactly one public
// state, and that mapping is the patent claim's central invariant.

export interface PublicVerdict {
  publicationState: PublicPublicationState;
  badge: string;
  line: string;
  /** True iff the run was certified end-to-end. */
  certified: boolean;
  /** True iff the answer is being released as guidance (not certified). */
  advisory: boolean;
  /** True iff no answer is being released. */
  withheld: boolean;
}

const INTERNAL_TO_PUBLIC: Record<InternalTerminalState, PublicPublicationState> = {
  VALID_DECISION: "certified",
  DEGRADED_DECISION: "advisory",
  FAILED: "withheld",
  HARDLOCK: "withheld",
};

export function translateToPublic(internal: InternalTerminalState): PublicVerdict {
  const publicationState = INTERNAL_TO_PUBLIC[internal];
  if (!publicationState) {
    // Defensive: this branch is unreachable while INTERNAL_TERMINAL_STATES
    // and INTERNAL_TO_PUBLIC stay in sync (enforced by the test suite).
    throw new Error(
      `[governance-contract] translateToPublic received unknown internal state: ${String(internal)}`,
    );
  }
  const copy = PUBLICATION_TRUST_COPY[publicationState];
  return {
    publicationState,
    badge: copy.badge,
    line: copy.line,
    certified: publicationState === "certified",
    advisory: publicationState === "advisory",
    withheld: publicationState === "withheld",
  };
}

// ─── Integrity-score formula ───────────────────────────────────────────────
// Locked weights and locked formula version. Any change here is a versioned
// breaking change and must bump INTEGRITY_FORMULA_VERSION.

export const INTEGRITY_FORMULA_VERSION = "1.0.0";

export const INTEGRITY_FORMULA_WEIGHTS = {
  phaseCompletionRatio: 0.4,
  contradictionResolutionScore: 0.3,
  evidenceSupportScore: 0.3,
} as const;

export interface IntegrityScoreInputs {
  /** Required phases that completed (passed) divided by total required. 0..1. */
  phaseCompletionRatio: number;
  /** Resolved contradictions divided by raised contradictions, 1.0 if none raised. 0..1. */
  contradictionResolutionScore: number;
  /** Evidence-grounding score from the epistemic gate. 0..1. */
  evidenceSupportScore: number;
}

export interface IntegrityScoreResult {
  /** Composite score in [0, 100]. */
  score: number;
  /** Score in [0, 1] (raw, unrounded). */
  rawScore: number;
  /** Per-component contributions, each in [0, 100]. */
  components: {
    phaseCompletionRatio: { input: number; weighted: number };
    contradictionResolutionScore: { input: number; weighted: number };
    evidenceSupportScore: { input: number; weighted: number };
  };
  formulaVersion: string;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

export function computeIntegrityScore(inputs: IntegrityScoreInputs): IntegrityScoreResult {
  const p = clamp01(inputs.phaseCompletionRatio);
  const c = clamp01(inputs.contradictionResolutionScore);
  const e = clamp01(inputs.evidenceSupportScore);
  const w = INTEGRITY_FORMULA_WEIGHTS;
  const raw = p * w.phaseCompletionRatio + c * w.contradictionResolutionScore + e * w.evidenceSupportScore;
  return {
    score: Math.round(raw * 100),
    rawScore: raw,
    components: {
      phaseCompletionRatio: { input: p, weighted: p * w.phaseCompletionRatio * 100 },
      contradictionResolutionScore: { input: c, weighted: c * w.contradictionResolutionScore * 100 },
      evidenceSupportScore: { input: e, weighted: e * w.evidenceSupportScore * 100 },
    },
    formulaVersion: INTEGRITY_FORMULA_VERSION,
  };
}

// ─── Hardlock justification ────────────────────────────────────────────────
// Structural-only justification record. No free-text user data is permitted in
// the `category` or `subsystem` fields. The `userMessage` field is the ONLY
// field rendered to the user and must already be plain-language safe (the
// translation layer is responsible for that).

export const HARDLOCK_CATEGORIES = [
  "decision_space_contradiction_unrepairable",
  "cross_phase_contradiction_blocking",
  "delivery_gate_no_deliverable_artifact",
  "ades_diagnostic_leak_unrecoverable",
  "ethics_contract_failure",
  "missing_required_phases",
  "structural_validators_failed",
  "infrastructure_failure",
] as const;
export type HardlockCategory = (typeof HARDLOCK_CATEGORIES)[number];

export interface HardlockJustification {
  /** Always HARDLOCK at this point — kept on the record for audit trail. */
  internalState: "HARDLOCK";
  category: HardlockCategory;
  /** Subsystem identifier (e.g., "ades-containment", "finalization-gate"). */
  subsystem: string;
  /** Short structural code, no free text (e.g., "DELIVERY_GATE_REJECTED_ALL"). */
  reasonCode: string;
  /** Plain-language line shown to the user. */
  userMessage: string;
  /** Wall-clock time the hardlock was decided. */
  decidedAt: string; // ISO-8601
  /** Authoritative subsystem that emitted the hardlock. */
  decidedBy: string;
}

export function isHardlockCategory(s: unknown): s is HardlockCategory {
  return typeof s === "string" && (HARDLOCK_CATEGORIES as readonly string[]).includes(s);
}

// ─── Audit trace entry ─────────────────────────────────────────────────────
// Write-once records appended to the run-level audit trace. Distinct from the
// existing per-row `audit_logs` table — this is the in-session ordered chain
// that the audit endpoint reassembles for inspection. Each entry must be
// JSON-serializable and free of free-text user content in the `kind` /
// `subsystem` fields.

export const AUDIT_TRACE_ENTRY_VERSION = "1.0.0";

export type AuditTraceKind =
  | "phase_start"
  | "phase_complete"
  | "phase_skip"
  | "phase_failed"
  | "contradiction_raised"
  | "contradiction_resolved"
  | "delivery_gate_decision"
  | "publication_state_decided"
  | "hardlock_emitted"
  | "integrity_score_computed"
  | "fallback_engaged"
  | "translation_emitted";

export interface AuditTraceEntry {
  /** Monotonic sequence number, assigned in append order. 0-based. */
  seq: number;
  /** ISO-8601 timestamp. */
  ts: string;
  /** Structured event kind — no free text. */
  kind: AuditTraceKind;
  /** Subsystem identifier — short, structured. */
  subsystem: string;
  /** Optional structured payload — must be JSON-serializable. */
  payload?: Record<string, unknown>;
  /** Schema version of this trace entry. */
  v: string;
}

export function buildAuditTraceEntry(
  seq: number,
  kind: AuditTraceKind,
  subsystem: string,
  payload?: Record<string, unknown>,
): AuditTraceEntry {
  return {
    seq,
    ts: new Date().toISOString(),
    kind,
    subsystem,
    payload,
    v: AUDIT_TRACE_ENTRY_VERSION,
  };
}

// ─── Run-state consistency validator ───────────────────────────────────────
// Rejects illegal tuples of (internalTerminalState, status, finalStatus,
// outputStatus, publicationState) BEFORE they are surfaced anywhere. This is
// the single chokepoint that prevents the failure mode that produced
// RUN-10266 (a session whose internal verdict and public verdict disagreed).

export interface RunStateValidation {
  valid: boolean;
  violations: string[];
}

export interface RunStateTuple {
  internalTerminalState: InternalTerminalState;
  status: SessionStatus | string | null | undefined;
  finalStatus: FinalStatus | string | null | undefined;
  outputStatus: OutputStatus | string | null | undefined;
  publicationState: PublicPublicationState | string | null | undefined;
}

const INTERNAL_TO_FINAL_STATUS: Record<InternalTerminalState, ReadonlyArray<FinalStatus>> = {
  VALID_DECISION: ["certified"],
  DEGRADED_DECISION: ["degraded"],
  FAILED: ["failed", "knowledge_gap"],
  HARDLOCK: ["hardlocked"],
};

export interface ValidateRunStateOptions {
  /**
   * Strict mode raises violations for soft holes that diagnostic mode would
   * tolerate. In strict mode, `publicationState` is required whenever
   * `internalTerminalState` is set (a missing value indicates the
   * canonical-stamping helper was bypassed).
   */
  strict?: boolean;
}

// ─── Task #1025 — outputStatus → publicationState set (matrix-derived) ────
//
// Historical defect: the previous module exported a single-value table
//   OUTPUT_STATUS_TO_PUBLIC = { delivered: "certified", … }
// and a helper `publicationStateFromOutputStatus()` that the validator used
// to assert "outputStatus implies a single publicationState". That rule
// directly contradicted the canonical state-machine matrix, which legitimately
// allows outputStatus='delivered' for both:
//   (completed,             certified, delivered)  → public=certified
//   (completed_with_errors, degraded,  delivered)  → public=advisory
// The latter is the canonical write for ADVISORY_TRUST_DEGRADED — the run
// produced a body but did not certify. `delivered` is therefore an OUTPUT-
// AVAILABILITY signal (a body was released to the user), NOT a certification
// signal. Treating it as the latter rejected legitimate writes (Task #1018).
//
// New rule: derive, from the canonical matrix itself, the SET of public
// states each outputStatus may legitimately co-occur with, then check that
// the publicationState implied by `internalTerminalState` is in that set.
// This makes the validator and the matrix share one source of truth — they
// can no longer drift.
//
// `delivered` legitimately admits {certified, advisory}; every other
// outputStatus admits exactly one public state.

const FINAL_STATUS_TO_PUBLIC: Readonly<Record<FinalStatus, PublicPublicationState>> = {
  certified: "certified",
  degraded: "advisory",
  knowledge_gap: "withheld",
  failed: "withheld",
  hardlocked: "withheld",
};

const OUTPUT_STATUS_TO_ALLOWED_PUBLIC: Record<string, ReadonlySet<PublicPublicationState>> = (() => {
  const out: Record<string, Set<PublicPublicationState>> = {};
  for (const combo of CANONICAL_TERMINAL_COMBINATIONS) {
    const pub = FINAL_STATUS_TO_PUBLIC[combo.finalStatus];
    if (!pub) continue; // unreachable if the matrix and FINAL_STATUS_TO_PUBLIC stay in sync.
    for (const os of combo.outputStatuses) {
      (out[os] ??= new Set()).add(pub);
    }
  }
  return out as Record<string, ReadonlySet<PublicPublicationState>>;
})();

export function allowedPublicationStatesForOutputStatus(
  outputStatus: string | null | undefined,
): ReadonlySet<PublicPublicationState> | null {
  if (!outputStatus) return null;
  return OUTPUT_STATUS_TO_ALLOWED_PUBLIC[outputStatus] ?? null;
}

export function validateRunStateConsistency(
  t: RunStateTuple,
  opts: ValidateRunStateOptions = {},
): RunStateValidation {
  const violations: string[] = [];

  // 1. Internal vocabulary check.
  if (!isInternalTerminalState(t.internalTerminalState)) {
    violations.push(`internalTerminalState '${String(t.internalTerminalState)}' is not in the canonical set`);
    return { valid: false, violations };
  }

  // 2. Internal → finalStatus consistency.
  const allowedFinal = INTERNAL_TO_FINAL_STATUS[t.internalTerminalState];
  if (!t.finalStatus || !allowedFinal.includes(t.finalStatus as FinalStatus)) {
    violations.push(
      `internalTerminalState='${t.internalTerminalState}' requires finalStatus in [${allowedFinal.join(", ")}], got '${String(t.finalStatus)}'`,
    );
  }

  // 3. Internal → public consistency (translateToPublic must agree).
  const expectedPublic = INTERNAL_TO_PUBLIC[t.internalTerminalState];
  if (opts.strict && !t.publicationState) {
    violations.push(
      `strict mode: publicationState is required when internalTerminalState='${t.internalTerminalState}' is set (missing canonical stamping)`,
    );
  }
  if (t.publicationState && t.publicationState !== expectedPublic) {
    // grounded_certified is a post-finalization promotion of certified — allowed
    // where certified is expected (web grounding upgraded the session after the
    // governance contract ran its internal VALID_DECISION → certified mapping).
    const isGroundedPromotion =
      t.publicationState === "grounded_certified" && expectedPublic === "certified";
    if (!isGroundedPromotion) {
      violations.push(
        `internalTerminalState='${t.internalTerminalState}' translates to publicationState='${expectedPublic}', got '${String(t.publicationState)}'`,
      );
    }
  }

  // 4. outputStatus → publicationState consistency (matrix-derived).
  //    `delivered` is an output-availability state, NOT a certification
  //    state. The set of admissible publicationStates for each outputStatus
  //    is derived from CANONICAL_TERMINAL_COMBINATIONS, so the validator and
  //    the canonical matrix cannot drift. This still rejects the
  //    resolver-forced-withhold bug class: outputStatus='withheld' admits
  //    only {withheld}, so an internal=DEGRADED (→ advisory) write trips it.
  const allowedSet = allowedPublicationStatesForOutputStatus(t.outputStatus);
  if (allowedSet && !allowedSet.has(expectedPublic)) {
    const allowed = Array.from(allowedSet).join(", ");
    violations.push(
      `outputStatus='${String(t.outputStatus)}' is only allowed for publicationState in [${allowed}], but internalTerminalState='${t.internalTerminalState}' maps to '${expectedPublic}'`,
    );
  }

  // 5. Defer to existing canonical combination matrix for the legacy
  //    (status, finalStatus, outputStatus) tuple. Only if all three are set.
  if (t.status && t.finalStatus && t.outputStatus) {
    const combo = isCanonicalCombination(
      t.status as string,
      t.finalStatus as string,
      t.outputStatus as string,
    );
    if (!combo.valid) {
      violations.push(`canonical combination invalid: ${combo.reason}`);
    }
  }

  return { valid: violations.length === 0, violations };
}

// ─── Wiring helpers ────────────────────────────────────────────────────────
// Convenience producers for the runtime layer, so individual write sites do
// not have to re-derive the canonical state from finalStatus by hand.

const FINAL_STATUS_TO_INTERNAL: Record<string, InternalTerminalState> = {
  certified: "VALID_DECISION",
  delivered: "VALID_DECISION",
  degraded: "DEGRADED_DECISION",
  failed: "FAILED",
  knowledge_gap: "FAILED",
  hardlocked: "HARDLOCK",
};

/**
 * Project a runtime finalStatus / outputStatus pair onto the canonical
 * 4-state internal terminal state. Returns null when the inputs do not map
 * cleanly — callers must treat null as a soundness signal, not a default.
 */
export function terminalStateFromFinalStatus(
  finalStatus: string | null | undefined,
  outputStatus?: string | null | undefined,
): InternalTerminalState | null {
  if (outputStatus === "withheld" && finalStatus === "degraded") {
    return "DEGRADED_DECISION";
  }
  if (outputStatus === "hardlocked") return "HARDLOCK";
  if (!finalStatus) return null;
  return FINAL_STATUS_TO_INTERNAL[finalStatus] ?? null;
}

export interface SynthesizeHardlockJustificationOpts {
  category: HardlockCategory;
  subsystem: string;
  reasonCode: string;
  decidedAt?: string;
  decidedBy?: string;
}

/**
 * Build a HardlockJustification with the canonical user-facing line baked in
 * from the translation layer. This is the only sanctioned producer of the
 * `userMessage` field; callers must never hand-author this string.
 */
export function synthesizeHardlockJustification(
  opts: SynthesizeHardlockJustificationOpts,
): HardlockJustification {
  const v = translateToPublic("HARDLOCK");
  return {
    internalState: "HARDLOCK",
    category: opts.category,
    subsystem: opts.subsystem,
    reasonCode: opts.reasonCode,
    userMessage: v.line,
    decidedAt: opts.decidedAt ?? new Date().toISOString(),
    decidedBy: opts.decidedBy ?? opts.subsystem,
  };
}

// ─── System version locking ────────────────────────────────────────────────
// A run is reproducible only when every governance-relevant version is
// recorded. The certificate hash chain folds these in.

export const SYSTEM_VERSION = {
  governanceContract: "1.0.0",
  integrityFormula: INTEGRITY_FORMULA_VERSION,
  auditTraceEntry: AUDIT_TRACE_ENTRY_VERSION,
} as const;
export type SystemVersion = typeof SYSTEM_VERSION;

// ─── Output boundary patterns ──────────────────────────────────────────────
// Patterns that must NEVER appear in a public-facing artifact. This is the
// extension surface for the ADES diagnostic-leak scanner — the scanner
// imports this list and unions it with its own ADES patterns.
//
// Only structural identifiers containing an underscore are auto-promoted to
// leak patterns. Single-word tokens like FAILED and HARDLOCK are common
// English words and would false-positive on legitimate user content; their
// containment is enforced upstream (the translation layer is the only
// permitted producer of public-facing copy and never emits the bare token).
// VALID_DECISION and DEGRADED_DECISION are unambiguous internal identifiers.

export const INTERNAL_TERMINAL_STATE_LEAK_PATTERNS: RegExp[] = INTERNAL_TERMINAL_STATES
  .filter((s) => s.includes("_"))
  .map((s) => new RegExp(`\\b${s}\\b`, "g"));
