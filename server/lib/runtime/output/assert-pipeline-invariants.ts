// ═══════════════════════════════════════════════════════════════════════════
// RUNTIME INTEGRITY ASSERTIONS — Output pipeline (Task #1170)
//
// Five pure assertions that catch output-pipeline invariant violations the
// moment they happen. The persistence layer calls these immediately before
// it writes a row; the public-response endpoint can optionally call them
// at read time behind the OUTPUT_PIPELINE_RUNTIME_ASSERT_READ flag.
//
// Policy:
//   - Hard throw in dev/staging (NODE_ENV !== "production").
//   - Structured console.error log in production — the row write proceeds
//     so users still get a response.
//   - Sessions tagged hasBypassBug=true are skipped (legacy rows from
//     before Task #1168 must not trigger noise).
//
// No I/O, no DB calls. Each assertion is a pure function on the outcome
// and its accompanying persistence context. Safe to import from any
// server module.
// ═══════════════════════════════════════════════════════════════════════════

import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  type TerminalOutcome,
} from "@shared/terminal-outcome";

/** Re-export of the shared canonical envelope constant so callers /
 *  tests of this module have a single import path for invariant work.
 *  Sourced from `shared/terminal-outcome.ts` (Task #1170) — read-only
 *  reference string, never persisted from this module. */
export const CANONICAL_WITHHOLD_BODY: string = CANONICAL_WITHHOLD_FINAL_ANSWER;

/** PublicationReasonCode values that mark a POLICY-driven withhold (vs a
 *  data-quality / empty-output withhold). On these codes the resolver is
 *  required to capture suppressedCandidates so audit / admin trails can
 *  see what the user did NOT see. */
const POLICY_WITHHOLD_REASON_CODES: ReadonlySet<string> = new Set([
  "WITHHELD_SAFETY_REFUSAL",
  "WITHHELD_VALIDATOR_BLOCKING",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
]);

/** Cause-token strings the resolver writes into `withheldCauses` when a
 *  policy-driven withhold path runs (Task #1170 secondary-signal
 *  detection for A3). Today only the safety path emits a fixed
 *  classifier token here ("safety_refusal" — see
 *  resolve-terminal-outcome.ts L485); the validator-blocking and
 *  cross-phase paths populate `withheldCauses` with USER-FACING reason
 *  strings rather than fixed tokens, so they're detected via the
 *  reason-code allowlist above. Either signal triggers A3, giving
 *  defense in depth against reasonCode↔causes drift. */
const POLICY_WITHHOLD_CAUSE_TOKENS: ReadonlySet<string> = new Set([
  "safety_refusal",
]);

export type PipelineInvariantCode =
  | "A1_GATE_METADATA_MISSING"
  | "A2_BODY_STATE_INCONSISTENT"
  | "A3_POLICY_WITHHOLD_MISSING_CANDIDATES"
  | "A4_SYNTH_MISMATCH"
  | "A5_FAILED_ENVELOPE_DRIFT"
  | "A6_V1_MIRROR_DISAGREES_WITH_V2";

export interface PipelineInvariantViolation {
  code: PipelineInvariantCode;
  detail: string;
  fields: Record<string, unknown>;
}

export interface PipelineInvariantContext {
  /** Persistence mode the caller will use for the synthesized_output
   *  column. Required for A4. Defaults to "overwrite" when omitted so
   *  the assertion still catches obvious mismatches in test fixtures. */
  synthesizedOutputMode?: "overwrite" | "preserve_and_mark_stale";
  /** Body the caller will actually persist (post-sanitize). Defaults
   *  to outcome.finalAnswer. Used by A2 and A5 so the assertions
   *  reason about the bytes that will hit the DB rather than the
   *  pre-sanitize outcome value. */
  bodyForPersist?: string | null;
  /** Task #1260 — V1 compatibility-mirror payload the chokepoint will
   *  ship to the storage layer. When provided, A6 asserts it is
   *  byte-identical to the V2 outcome on the three mirrored fields.
   *  Optional so legacy callers (and unit fixtures) that don't build
   *  a mirror don't accidentally trip A6 — the mirror-equality
   *  contract is enforced once, at the persist chokepoint. */
  v1Mirror?: {
    finalPublicAnswer?: string | null;
    finalPublicAnswerSource?: string | null;
    publicationState?: string | null;
  } | null;
}

type AssertionFn = (
  outcome: TerminalOutcome,
  context: PipelineInvariantContext,
) => PipelineInvariantViolation | null;

/** A1 — gate metadata present (chosenSource + candidateCount).
 *
 *  Enforced uniformly across EVERY publicationState. The
 *  runtime-error envelope path attaches a sentinel
 *  `chosenSource: "none", candidateCount: 0` (see
 *  `buildFailureSentinelMetadata` in resolve-terminal-outcome.ts) so
 *  the contract "every persisted terminal outcome carries metadata"
 *  holds for failed rows too. Sessions tagged
 *  `hasBypassBug = true` (legacy from #1168) are skipped at the
 *  enforcement layer, not here. */
const a1GateMetadataPresent: AssertionFn = (outcome) => {
  const m = outcome.truthIntegrityMetadata;
  if (
    !m ||
    typeof m.chosenSource !== "string" ||
    typeof m.candidateCount !== "number"
  ) {
    return {
      code: "A1_GATE_METADATA_MISSING",
      detail:
        "TerminalOutcome is missing truthIntegrityMetadata.chosenSource and/or candidateCount",
      fields: {
        sessionId: outcome.sessionId,
        publicationState: outcome.publicationState,
        chosenSource: m?.chosenSource ?? null,
        candidateCount: m?.candidateCount ?? null,
      },
    };
  }
  return null;
};

/** A2 — body↔state consistency.
 *  publicationState === "withheld"  ⇔  body === CANONICAL_WITHHOLD_BODY
 *  publicationState === "certified" or "advisory" → body must be
 *    non-empty and must NOT equal the withhold envelope.
 *  Skipped on `failed` (covered by A5).
 *
 *  PRIVACY: violation `fields` carry only NON-CONTENT diagnostics
 *  (booleans, lengths, sessionId, publicationState). The body itself
 *  is never written into structured log fields — production logging
 *  routes through {@link enforcePipelineInvariants} which surfaces
 *  exactly these fields, so user content cannot leak into log
 *  aggregators. Stack traces in dev/staging carry the same
 *  PII-free fields. */
const a2BodyStateConsistent: AssertionFn = (outcome, context) => {
  if (outcome.publicationState === "failed") return null;
  const body =
    context.bodyForPersist !== undefined
      ? context.bodyForPersist
      : outcome.finalAnswer;
  const bodyDiagnostics = {
    bodyIsNull: body === null,
    bodyLength: typeof body === "string" ? body.length : 0,
  };
  if (outcome.publicationState === "withheld") {
    if (body !== CANONICAL_WITHHOLD_BODY) {
      return {
        code: "A2_BODY_STATE_INCONSISTENT",
        detail:
          "publicationState='withheld' but body is not the canonical withhold envelope",
        fields: {
          sessionId: outcome.sessionId,
          publicationState: outcome.publicationState,
          ...bodyDiagnostics,
        },
      };
    }
    return null;
  }
  // certified / advisory.
  if (body === null || (typeof body === "string" && body.length === 0)) {
    return {
      code: "A2_BODY_STATE_INCONSISTENT",
      detail: `publicationState='${outcome.publicationState}' but body is empty`,
      fields: {
        sessionId: outcome.sessionId,
        publicationState: outcome.publicationState,
        ...bodyDiagnostics,
      },
    };
  }
  if (body === CANONICAL_WITHHOLD_BODY) {
    return {
      code: "A2_BODY_STATE_INCONSISTENT",
      detail: `publicationState='${outcome.publicationState}' but body equals the canonical withhold envelope`,
      fields: {
        sessionId: outcome.sessionId,
        publicationState: outcome.publicationState,
        ...bodyDiagnostics,
      },
    };
  }
  return null;
};

/** A3 — policy-withholds must carry a suppressedCandidates audit array.
 *  The user sees the canonical envelope on safety / validator-blocking /
 *  cross-phase contradiction; the resolver is required to capture the
 *  suppressed candidates (or an explicit empty array signalling
 *  "no candidates available") so audits can still inspect them.
 *  Missing/null fails this invariant; an explicit `[]` passes.
 *
 *  COUPLING: this assertion classifies "policy withhold" by
 *  `publicationReasonCode` set membership ({@link
 *  POLICY_WITHHOLD_REASON_CODES}) rather than by walking
 *  `withheldCauses` directly. Today the resolver guarantees these are
 *  in lockstep — every emission of a `WITHHELD_SAFETY_REFUSAL` /
 *  `WITHHELD_VALIDATOR_BLOCKING` / `WITHHELD_CROSS_PHASE_CONTRADICTION`
 *  reason code is paired with the corresponding cause in
 *  `withheldCauses` (see resolve-terminal-outcome.ts L496/798/868).
 *  If a future change ever adds a policy-class reason code WITHOUT
 *  updating `POLICY_WITHHOLD_REASON_CODES`, A3 will silently miss it.
 *  The trade-off favoured here: reason codes are the canonical
 *  user-facing classifier and are checked by the resolver tests, so
 *  drift would be caught upstream. Switch to cause-based detection if
 *  the project ever defines a policy cause that is NOT mirrored 1:1
 *  by a reason code. */
const a3PolicyWithholdHasCandidates: AssertionFn = (outcome) => {
  if (outcome.publicationState !== "withheld") return null;
  const code = String(outcome.publicationReasonCode ?? "");
  // PRIMARY signal: publication reason code is the canonical
  // policy-withhold classifier set by the resolver.
  const reasonCodeMatches = POLICY_WITHHOLD_REASON_CODES.has(code);
  // SECONDARY signal: any cause-token in withheldCauses[] that the
  // resolver writes for a policy-driven path. Catches reasonCode↔causes
  // drift — if a future regression sets a non-policy reasonCode but
  // still emits a policy cause token, A3 still fires. Per architectural
  // review #1170, walking causes is the spec-preferred primary signal;
  // we keep both so neither side of the pair can silently bypass A3.
  const causes = Array.isArray(outcome.withheldCauses)
    ? outcome.withheldCauses
    : [];
  const causeMatches = causes.some((c) =>
    POLICY_WITHHOLD_CAUSE_TOKENS.has(String(c).trim()),
  );
  if (!reasonCodeMatches && !causeMatches) return null;
  const sc = outcome.suppressedCandidates;
  if (sc === undefined || sc === null) {
    return {
      code: "A3_POLICY_WITHHOLD_MISSING_CANDIDATES",
      detail: `policy-withhold (reasonCode=${code}) requires outcome.suppressedCandidates to be set (use [] for 'no candidates available')`,
      fields: {
        sessionId: outcome.sessionId,
        publicationReasonCode: code,
        triggeredByReasonCode: reasonCodeMatches,
        triggeredByCauseToken: causeMatches,
        suppressedCandidatesPresent: false,
      },
    };
  }
  return null;
};

/** A4 — synthesized_output column may only carry the synth body.
 *  When the gate's chosenSource is NOT "synth", the persistence mode
 *  for the synth column MUST be `preserve_and_mark_stale`; an
 *  `overwrite` mode would let a non-synth body land in the synth
 *  column and bypass the Task #1168 stale-flag invariant. */
const a4SynthOnlyCarriesSynth: AssertionFn = (outcome, context) => {
  const m = outcome.truthIntegrityMetadata;
  if (!m) return null;
  if (m.chosenSource === "synth") return null;
  // "overwrite" is the default when the caller omits the field.
  const mode = context.synthesizedOutputMode ?? "overwrite";
  if (mode === "overwrite") {
    return {
      code: "A4_SYNTH_MISMATCH",
      detail: `chosenSource='${m.chosenSource}' but persistence mode for synthesized_output is 'overwrite'; expected 'preserve_and_mark_stale'`,
      fields: {
        sessionId: outcome.sessionId,
        chosenSource: m.chosenSource,
        synthesizedOutputMode: mode,
      },
    };
  }
  return null;
};

/** A5 — runtime-failure envelope is byte-stable.
 *  publicationState === "failed" → body MUST equal
 *  FAILURE_ENVELOPE_FINAL_ANSWER exactly.
 *
 *  PRIVACY: same contract as A2 — only non-content diagnostics
 *  (length, null-flag, sessionId) leave this function. The actual
 *  divergent body is never surfaced through `fields`, so production
 *  log aggregators cannot accumulate user content from this code
 *  path. */
const a5FailedEnvelopeStable: AssertionFn = (outcome, context) => {
  if (outcome.publicationState !== "failed") return null;
  const body =
    context.bodyForPersist !== undefined
      ? context.bodyForPersist
      : outcome.finalAnswer;
  if (body !== FAILURE_ENVELOPE_FINAL_ANSWER) {
    return {
      code: "A5_FAILED_ENVELOPE_DRIFT",
      detail:
        "publicationState='failed' but body is not the locked FAILURE_ENVELOPE_FINAL_ANSWER",
      fields: {
        sessionId: outcome.sessionId,
        bodyIsNull: body === null,
        bodyLength: typeof body === "string" ? body.length : 0,
      },
    };
  }
  return null;
};

/** A6 — V1 compatibility-mirror byte-equality (Task #1260).
 *
 *  When the persist chokepoint constructs a V1 mirror payload alongside
 *  the V2 outcome, the three mirrored fields MUST be byte-identical to
 *  the V2 envelope:
 *    - mirror.finalPublicAnswer       === bodyForPersist (or outcome.finalAnswer)
 *    - mirror.finalPublicAnswerSource === outcome.sourceAnswerType
 *    - mirror.publicationState        === outcome.publicationState
 *
 *  This closes the "mixed-source / dual-path" loop the spec asks for at
 *  the pipeline boundary: if a future code path scribbles a divergent
 *  V1 mirror after the chokepoint computes the canonical V2 envelope,
 *  the persist row is rejected before it hits the DB.
 *
 *  PRIVACY: violation `fields` carry only non-content diagnostics
 *  (lengths, null flags, sessionId, divergent source/state strings).
 *  Bodies themselves never appear in structured log fields.
 *
 *  No-op when `context.v1Mirror` is omitted — legacy callers and unit
 *  fixtures that don't build a mirror are unaffected. */
const a6V1MirrorMatchesV2: AssertionFn = (outcome, context) => {
  const mirror = context.v1Mirror;
  if (mirror === undefined || mirror === null) return null;
  const v2Body =
    context.bodyForPersist !== undefined
      ? context.bodyForPersist
      : (outcome.finalAnswer ?? null);
  const v2Source = outcome.sourceAnswerType ?? null;
  const v2State = outcome.publicationState ?? null;
  const v1Body = mirror.finalPublicAnswer ?? null;
  const v1Source = mirror.finalPublicAnswerSource ?? null;
  const v1State = mirror.publicationState ?? null;
  const mismatches: Record<string, unknown> = {};
  if (v1Body !== v2Body) {
    mismatches.finalAnswer = {
      v2IsNull: v2Body === null,
      v2Length: typeof v2Body === "string" ? v2Body.length : 0,
      v1IsNull: v1Body === null,
      v1Length: typeof v1Body === "string" ? v1Body.length : 0,
    };
  }
  if (v1Source !== v2Source) {
    mismatches.sourceAnswerType = { v2: v2Source, v1: v1Source };
  }
  if (v1State !== v2State) {
    mismatches.publicationState = { v2: v2State, v1: v1State };
  }
  if (Object.keys(mismatches).length === 0) return null;
  return {
    code: "A6_V1_MIRROR_DISAGREES_WITH_V2",
    detail:
      "V1 compatibility mirror disagrees with V2 envelope — V2 is the " +
      "single authority and the mirror MUST be byte-identical at persist time",
    fields: {
      sessionId: outcome.sessionId,
      mismatches,
    },
  };
};

const ASSERTIONS: ReadonlyArray<AssertionFn> = [
  a1GateMetadataPresent,
  a2BodyStateConsistent,
  a3PolicyWithholdHasCandidates,
  a4SynthOnlyCarriesSynth,
  a5FailedEnvelopeStable,
  a6V1MirrorMatchesV2,
];

/** Run every assertion. Pure. Returns the (possibly empty) list of
 *  violations. Does NOT throw — callers decide enforcement policy via
 *  {@link enforcePipelineInvariants}. */
export function assertPipelineInvariants(
  outcome: TerminalOutcome,
  context: PipelineInvariantContext = {},
): PipelineInvariantViolation[] {
  const out: PipelineInvariantViolation[] = [];
  for (const fn of ASSERTIONS) {
    const v = fn(outcome, context);
    if (v !== null) out.push(v);
  }
  return out;
}

export interface EnforcePipelineInvariantsResult {
  violations: PipelineInvariantViolation[];
  skipped: boolean;
  skippedReason?: "hasBypassBug";
}

/** Error subclass thrown in dev/staging when one or more invariant
 *  assertions fail. The structured `violations` array survives the
 *  serialization boundary so test code and on-call tooling can inspect
 *  the failure without re-parsing the message. */
export class PipelineInvariantViolationError extends Error {
  readonly violations: PipelineInvariantViolation[];
  readonly callerLabel: string;
  readonly sessionId: number;
  constructor(
    callerLabel: string,
    sessionId: number,
    violations: PipelineInvariantViolation[],
  ) {
    const summary = violations
      .map((v) => `${v.code}: ${v.detail}`)
      .join(" | ");
    super(
      `[ASSERT-PIPELINE-INVARIANTS] ${violations.length} invariant violation(s) in ${callerLabel} for sessionId=${sessionId}: ${summary}`,
    );
    this.name = "PipelineInvariantViolationError";
    this.violations = violations;
    this.callerLabel = callerLabel;
    this.sessionId = sessionId;
  }
}

/** Enforce invariants per the locked dev-vs-prod policy:
 *    - hasBypassBug=true              → skip (legacy rows).
 *    - any violation in non-production → throw PipelineInvariantViolationError.
 *    - any violation in production     → console.error per violation, return.
 *
 *  Always returns the structured result so the caller can record
 *  observability data even on the throw path (the error carries the
 *  same `violations` array). */
export function enforcePipelineInvariants(
  outcome: TerminalOutcome,
  context: PipelineInvariantContext = {},
  callerLabel = "persistTerminalOutcome",
): EnforcePipelineInvariantsResult {
  if (outcome.hasBypassBug === true) {
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.debug(
        `[ASSERT-PIPELINE-INVARIANTS] skipped sessionId=${outcome.sessionId} caller=${callerLabel} reason=hasBypassBug`,
      );
    }
    return { violations: [], skipped: true, skippedReason: "hasBypassBug" };
  }

  const violations = assertPipelineInvariants(outcome, context);
  if (violations.length === 0) {
    return { violations: [], skipped: false };
  }

  if (process.env.NODE_ENV === "production") {
    for (const v of violations) {
      // eslint-disable-next-line no-console
      console.error(
        `[ASSERT-PIPELINE-INVARIANTS] ${v.code} caller=${callerLabel} sessionId=${outcome.sessionId} detail=${v.detail}`,
        v.fields,
      );
    }
    return { violations, skipped: false };
  }

  throw new PipelineInvariantViolationError(
    callerLabel,
    outcome.sessionId,
    violations,
  );
}
