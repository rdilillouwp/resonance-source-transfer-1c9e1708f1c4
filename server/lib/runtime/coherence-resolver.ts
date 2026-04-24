// terminal-writer-uniqueness-allow-file: Task #1058 — coherence-resolver
// returns contradiction-signal fields only (r6OutcomeReason, advisoryReason,
// withholdReason, rationale, plus internal cognition state). It does NOT
// persist terminal columns; the column-name appearances are TS field
// declarations on the resolver's signal envelope.
// Task #933: Master coherence resolver — the single chokepoint that maps the
// raw set of per-subsystem signals (synthesis, R6, ADES, structural, infra)
// onto exactly one CoherenceDecision. No caller should compute a publication
// state outside this module.
//
// Deterministic blocker precedence (highest priority first):
//   1. infrastructure_failure   — environment/IO failed; nothing to publish
//   2. safety_block             — explicit safety / decision-enforcement hold
//   3. cross_phase_contradiction — non-R6 referee blocker present
//   4. structural_failure       — delivery-gate structural condition unmet
//   5. missing_core_output      — synthesizer produced no substantive output
//   6. malformed_output         — output was substantive but failed sanitization
//   7. R6 field-projection gap  — only blocker is R6, core fields present →
//                                 advisory (NOT withheld)
//   8. otherwise                — certified
//
// Hard rules (enforced via `assertCoherenceInvariant` at the exit):
//   - degraded run can never be certified
//   - certified ⇒ advisoryReason === null && withholdReason === null
//   - advisory  ⇒ advisoryReason !== null && withholdReason === null
//   - withheld  ⇒ withholdReason !== null && advisoryReason === null

import {
  decidePublicationState,
  type PublicationDecisionInput,
} from "./publication-state";
import {
  COHERENCE_CONTRACT_VERSION,
  COHERENCE_TELEMETRY_BUCKETS,
  assertCoherenceInvariant,
  type AdvisoryReason,
  type CoherenceDecision,
  type R6OutcomeReason,
  type WithholdReason,
} from "../../../shared/coherence-contract";
import { featureFlags } from "./feature-flags";

const R6_RULE_ID = "R6_CERTIFICATE_PRECONDITION_VIOLATION";

export interface CoherenceResolverInput extends PublicationDecisionInput {
  /** True when output sanitization (output-tail-cleanup) flagged the
   *  output as malformed beyond the auto-repair budget. */
  malformedOutput?: boolean;
  /** True when the run is degraded (forces non-certified). */
  degraded?: boolean;
}

export interface CoherenceTelemetryEvent {
  bucket: typeof COHERENCE_TELEMETRY_BUCKETS[keyof typeof COHERENCE_TELEMETRY_BUCKETS];
  value: string;
}

/**
 * Resolve the coherence decision from raw subsystem signals.
 *
 * Pure function — no I/O, no telemetry side-effects. Telemetry is emitted
 * separately by `emitCoherenceTelemetry` so the resolver remains trivially
 * testable.
 */
export function resolveCoherenceDecision(
  input: CoherenceResolverInput,
): CoherenceDecision {
  // 1. R6 outcome — derived from the referee blocking rule list and the
  //    certificate field projection.
  const r6Outcome = computeR6Outcome(input);

  // 2. Hard-lock degraded-cannot-be-certified rule. We layer this on TOP of
  //    the publication-state engine so a future regression in the engine
  //    cannot resurrect the "degraded + certified" bug.
  if (input.degraded === true) {
    const decision = decidePublicationState({
      ...input,
      // Force the engine away from the certified branch by marking the run
      // as having a structural failure when no other blocker would apply.
      structuralFailure: input.structuralFailure || true,
    });
    return finalize(decision, r6Outcome, input, "degraded run cannot certify");
  }

  // 3. Sanitization gate — runs before the publication-state engine so a
  //    malformed-output signal is never overruled by a "looks substantive"
  //    length check.
  if (input.malformedOutput === true) {
    const decision = {
      state: "withheld" as const,
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT" as const,
      advisoryEligible: false,
      // terminal-write-allow: task-1058 internal coherence decision payload — does not write terminal columns
      synthValidationState: "core_fields_missing" as const,
      missingCertificateFields:
        decidePublicationState(input).missingCertificateFields,
      rationale: "Output failed sanitization gate.",
    };
    return finalize(decision, r6Outcome, { ...input, structuralFailure: true });
  }

  // 4. Defer to the (already-canonical) publication-state engine for the
  //    remaining branches.
  const decision = decidePublicationState(input);
  return finalize(decision, r6Outcome, input);
}

/**
 * Task #1058 — exposed for callers (e.g. legacy backfill, telemetry) that
 * still need the publication-state tuple alongside the contradiction signals.
 * Under V2 the canonical writer is `resolveTerminalOutcome`; this helper is
 * for read-only / migration paths only. Returns the raw decision shape from
 * the publication-state engine — callers MUST NOT use it to write terminal
 * truth on V2 sessions.
 */
export function resolveCoherenceWithEngineDecision(
  input: CoherenceResolverInput,
): { coherence: CoherenceDecision; engine: ReturnType<typeof decidePublicationState> } {
  const r6Outcome = computeR6Outcome(input);
  if (input.degraded === true) {
    const engine = decidePublicationState({
      ...input,
      structuralFailure: input.structuralFailure || true,
    });
    return {
      coherence: finalize(engine, r6Outcome, input, "degraded run cannot certify"),
      engine,
    };
  }
  if (input.malformedOutput === true) {
    const engineRaw = decidePublicationState(input);
    const engine = {
      state: "withheld" as const,
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT" as const,
      advisoryEligible: false,
      // terminal-write-allow: task-1058 internal coherence decision payload — does not write terminal columns
      synthValidationState: "core_fields_missing" as const,
      missingCertificateFields: engineRaw.missingCertificateFields,
      rationale: "Output failed sanitization gate.",
    };
    return {
      coherence: finalize(engine, r6Outcome, { ...input, structuralFailure: true }),
      engine,
    };
  }
  const engine = decidePublicationState(input);
  return { coherence: finalize(engine, r6Outcome, input), engine };
}

function computeR6Outcome(input: CoherenceResolverInput): R6OutcomeReason {
  const blocking = (input.refereeBlockingRules ?? []).filter(
    (r): r is string => typeof r === "string" && r.length > 0,
  );
  if (blocking.length === 0) return "passed";
  if (!blocking.includes(R6_RULE_ID)) return "passed";
  // R6 fired. Distinguish missing-field from malformed-field:
  const fields = (input.certificateFields ?? {}) as Record<string, unknown>;
  let anyMissing = false;
  let anyMalformed = false;
  for (const v of Object.values(fields)) {
    if (v === null || v === undefined) {
      anyMissing = true;
    } else if (typeof v === "string" && v.trim().length === 0) {
      anyMissing = true;
    } else if (typeof v === "number" && !Number.isFinite(v)) {
      anyMalformed = true;
    }
  }
  if (anyMalformed) return "malformed_field";
  if (anyMissing) return "missing_field";
  return "schema_mismatch";
}

function withholdReasonFromCode(
  code: string,
  malformed?: boolean,
): WithholdReason {
  // Spec contract enums (Task #933): safety | contradiction |
  // missing_core_content | malformed_output | other.
  if (malformed) return "malformed_output";
  switch (code) {
    case "WITHHELD_DECISION_ENFORCEMENT":
      return "safety";
    case "WITHHELD_CROSS_PHASE_CONTRADICTION":
      return "contradiction";
    case "WITHHELD_MISSING_CORE_OUTPUT":
      return "missing_core_content";
    case "WITHHELD_INFRASTRUCTURE":
    default:
      return "other";
  }
}

function advisoryReasonFromCode(code: string): AdvisoryReason {
  // Spec contract enums (Task #933): structural_validation_only |
  // publication_boundary_only | none. The R6 field-projection gap is a
  // structural-validator-only flag (analytical core was intact; only the
  // certificate field projection check fired), so it maps to
  // structural_validation_only.
  if (code === "ADVISORY_R6_FIELD_PROJECTION_GAP") return "structural_validation_only";
  // Task #999: ambiguity-routed (Task #995) decision-recovery escapes are a
  // publication-boundary signal — the analytical structure was intact but the
  // run could not clear the boundary cleanly without recovery. Maps to
  // publication_boundary_only so the AdvisoryReason enum stays meaningful and
  // analytics can distinguish the two advisory triggers downstream.
  if (code === "ADVISORY_AMBIGUITY_ROUTED") return "publication_boundary_only";
  // Task #1016: trust-degradation demotion. The analytical structure was
  // intact (substantive output present) but a trust signal — certification
  // forbidden, force-degraded, or required phase degradation — pulled the
  // run off the certified path. Maps to publication_boundary_only because
  // the gating happened at the publication boundary, not a structural
  // validator failure on the artifact itself.
  if (code === "ADVISORY_TRUST_DEGRADED") return "publication_boundary_only";
  throw new Error(
    `[coherence-resolver] unknown advisory reason code: ${code}`,
  );
}

function finalize(
  d: ReturnType<typeof decidePublicationState>,
  r6Outcome: R6OutcomeReason,
  input: CoherenceResolverInput,
  rationaleOverride?: string,
): CoherenceDecision {
  let advisoryReason: AdvisoryReason | null = null;
  let withholdReason: WithholdReason | null = null;

  if (d.state === "advisory") {
    advisoryReason = advisoryReasonFromCode(d.reasonCode);
  } else if (d.state === "withheld") {
    withholdReason = withholdReasonFromCode(
      d.reasonCode,
      input.malformedOutput,
    );
  }

  const result: CoherenceDecision = {
    // terminal-write-allow: task-1058 internal coherence decision payload — does not write terminal columns
    r6OutcomeReason: r6Outcome,
    advisoryReason,
    withholdReason,
    rationale: rationaleOverride ?? d.rationale,
    contractVersion: COHERENCE_CONTRACT_VERSION,
  };

  // Hard invariant — fail loudly if the (state, advisoryReason, withholdReason)
  // tuple is incoherent. Task #1058: state is no longer carried by the
  // decision, so we pass it from the engine output explicitly.
  assertCoherenceInvariant({
    // terminal-write-allow: task-1058 internal coherence decision payload — does not write terminal columns
    publicationState: d.state,
    advisoryReason,
    withholdReason,
  });
  return result;
}

/** Build the telemetry events for a coherence decision. Pure — caller
 *  decides where to emit (audit log, metrics sink, etc). */
export function buildCoherenceTelemetry(
  d: CoherenceDecision,
): CoherenceTelemetryEvent[] {
  // Task #1058: PUBLICATION_OUTCOME is no longer derivable from the coherence
  // decision (state is no longer carried). Telemetry that needs the publication
  // outcome must read it from the persisted column or the V2 chokepoint
  // result instead. Coherence telemetry now emits R6 outcome only.
  return [
    {
      bucket: COHERENCE_TELEMETRY_BUCKETS.R6_OUTCOME,
      value: d.r6OutcomeReason,
    },
  ];
}

/** True iff the master coherence enforcement layer is enabled at runtime. */
export function isCoherenceEnforcementEnabled(): boolean {
  return featureFlags.masterCoherenceV1;
}
