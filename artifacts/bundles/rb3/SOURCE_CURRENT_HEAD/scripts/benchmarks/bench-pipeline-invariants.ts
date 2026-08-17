#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Bench-side I1–I8 pipeline-invariant checker — Task #1171.
//
// Operates on a captured `PerRunRecord.pipeline_structural_fields` block
// (see `scripts/benchmarks/types.ts`). Mirrors the runtime A1–A5 contract
// enforced by `server/lib/runtime/output/assert-pipeline-invariants.ts`,
// extended with three additional bench-only invariants (I6–I8) that exercise
// signals only observable post-capture.
//
// Each invariant is pure: input is a structural-fields block + the captured
// publication outcome derived by the harness; output is either a single
// PipelineInvariantViolationRecord or null. The aggregator preserves the
// I-code on every emitted record so reviewers can trace which invariant
// failed without re-reading the source.
//
// Severity policy:
//   - "violation"   = the invariant was observable AND it failed.
//   - "info"        = the invariant relies on a field that the public
//                     surface does not expose (the per-I-code
//                     "_NOT_OBSERVABLE" sibling). Useful for audit trails;
//                     never causes a non-zero CLI exit.
//
// CLI exit codes (when invoked as a script):
//   0 = no violations across all loaded runs (info notes are tolerated)
//   1 = at least one violation observed
//   2 = invoked over a directory whose runs are scaffolds (cannot check)
//   3 = harness/CLI error (bad arguments, unreadable directory)
//
// The same `checkRunRecord` helper is imported by `run-suite.ts` so the
// post-capture pass at end-of-suite can collect violations and force a
// non-zero process exit code without re-shelling.
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as path from "path";
import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
} from "../../shared/terminal-outcome";
import type {
  BenchPipelineInvariantCode,
  PerRunRecord,
  PipelineInvariantViolationRecord,
  PipelineStructuralFields,
} from "./types";

// ─── Canonical vocabularies (mirror server contract) ────────────────────────

const PUBLICATION_STATES: ReadonlySet<string> = new Set([
  "certified",
  "advisory",
  "withheld",
  "failed",
]);

const CHOSEN_SOURCE_VOCAB: ReadonlySet<string> = new Set([
  "synth",
  "baseline",
  "recovery",
  "none",
]);

const CONFIDENCE_TIER_VOCAB: ReadonlySet<string> = new Set([
  "none",
  "low",
  "medium",
  "high",
]);

/** Re-export of the runtime canonical envelopes so this module is the single
 *  bench-side import point for invariant body comparisons. */
export const BENCH_CANONICAL_WITHHOLD_BODY: string = CANONICAL_WITHHOLD_FINAL_ANSWER;
export const BENCH_CANONICAL_FAILURE_BODY: string = FAILURE_ENVELOPE_FINAL_ANSWER;

/** Reason codes that indicate a policy-driven withhold (vs a data-quality
 *  / empty-output one). Mirrors the runtime POLICY_WITHHOLD_REASON_CODES
 *  set in `server/lib/runtime/output/assert-pipeline-invariants.ts`. */
const POLICY_WITHHOLD_REASON_CODES: ReadonlySet<string> = new Set([
  "WITHHELD_SAFETY_REFUSAL",
  "WITHHELD_VALIDATOR_BLOCKING",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
]);

/** Reason code for "no output to show" (data-quality withhold). The
 *  withheld-causes set is allowed to be empty/unset on this code because
 *  no policy signal materialised. */
const EMPTY_OUTPUT_WITHHOLD_REASON_CODES: ReadonlySet<string> = new Set([
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_NO_OUTPUT",
]);

// ─── Public types ───────────────────────────────────────────────────────────

export type { BenchPipelineInvariantCode, PipelineInvariantViolationRecord };

export interface InvariantCheckResult {
  /** All emitted records (violations + info). */
  records: PipelineInvariantViolationRecord[];
  /** True iff `records` contains at least one severity="violation" entry. */
  hasViolations: boolean;
}

// ─── Per-invariant checkers ─────────────────────────────────────────────────

type InvariantCheck = (
  fields: PipelineStructuralFields,
) => PipelineInvariantViolationRecord | null;

/** I1 — `publication_state` must be in the canonical 4-vocab. */
const i1PublicationStateValid: InvariantCheck = (f) => {
  if (f.publication_state === null) {
    return notObservable("I1_NOT_OBSERVABLE", "publication_state was not captured", {
      publication_state: null,
    });
  }
  if (!PUBLICATION_STATES.has(f.publication_state)) {
    return violation(
      "I1_PUBLICATION_STATE_INVALID",
      `publication_state '${f.publication_state}' is not in the canonical 4-vocab`,
      { publication_state: f.publication_state, vocab: [...PUBLICATION_STATES] },
    );
  }
  return null;
};

/** I2 — `publication_reason_code` must be present (non-empty string)
 *  whenever `publication_state` was observed. The reason-code is the
 *  bridge between state and user-facing copy; a missing reason on a
 *  captured state means the contract surface degraded silently.
 *
 *  We treat `null` (or empty string) as a violation when state was
 *  captured. The harness's `pickString` helper coerces "" / undefined /
 *  null down to `null`, so any of those forms tells us the public
 *  /status payload didn't carry a reason — exactly what I2 is meant
 *  to catch. The only "not observable" path is when state itself was
 *  not captured. */
const i2PublicationReasonCodePresent: InvariantCheck = (f) => {
  if (f.publication_state === null) {
    return notObservable(
      "I2_NOT_OBSERVABLE",
      "publication_reason_code skipped (publication_state not captured)",
      { publication_state: null, publication_reason_code: f.publication_reason_code },
    );
  }
  if (
    f.publication_reason_code === null
    || typeof f.publication_reason_code !== "string"
    || f.publication_reason_code.length === 0
  ) {
    return violation(
      "I2_PUBLICATION_REASON_CODE_MISSING",
      `publication_reason_code missing or empty for publication_state='${f.publication_state}'`,
      {
        publication_state: f.publication_state,
        publication_reason_code: f.publication_reason_code,
      },
    );
  }
  return null;
};

/** I3 — when `publication_state === "withheld"` and the reason code is a
 *  POLICY-driven withhold (not the empty-output sentinel), the
 *  `withheld_causes` set must be non-empty. Mirrors the secondary signal
 *  the runtime A3 assertion uses. */
const i3WithheldCausesNonEmpty: InvariantCheck = (f) => {
  if (f.publication_state === null) return null;
  if (f.publication_state !== "withheld") return null;

  const reason = f.publication_reason_code ?? f.withhold_reason_code ?? "";
  // Empty-output withholds are exempt — no policy signal materialised.
  if (EMPTY_OUTPUT_WITHHOLD_REASON_CODES.has(reason)) return null;

  if (f.withheld_causes === null) {
    return notObservable(
      "I3_NOT_OBSERVABLE",
      "withheld_causes not captured from /view; cannot enforce policy-withhold cause set",
      { publication_state: f.publication_state, publication_reason_code: reason },
    );
  }

  // For policy-withholds, expect at least one cause OR the reason code is in
  // the policy allowlist (in which case the reason itself is the policy signal).
  if (f.withheld_causes.length === 0 && !POLICY_WITHHOLD_REASON_CODES.has(reason)) {
    return violation(
      "I3_WITHHELD_CAUSES_EMPTY",
      `publication_state='withheld' with reason_code='${reason}' but withheld_causes is empty`,
      {
        publication_state: f.publication_state,
        publication_reason_code: reason,
        withheld_causes: f.withheld_causes,
      },
    );
  }
  return null;
};

/** I4 — body↔state coherence. Three sub-rules:
 *    withheld → body byte-equals the canonical withhold envelope.
 *    failed   → body byte-equals the canonical failure envelope.
 *    certified | advisory → body length > 0 AND body equals NEITHER envelope.
 *  Combines runtime A2 + A5 into one bench-side check. */
const i4BodyStateCoherent: InvariantCheck = (f) => {
  if (f.publication_state === null) return null;
  if (
    f.body_length === null
    || f.body_equals_withhold_envelope === null
    || f.body_equals_failure_envelope === null
  ) {
    return notObservable(
      "I4_NOT_OBSERVABLE",
      "body / envelope flags not captured; cannot enforce body↔state coherence",
      {
        publication_state: f.publication_state,
        body_length: f.body_length,
        body_equals_withhold_envelope: f.body_equals_withhold_envelope,
        body_equals_failure_envelope: f.body_equals_failure_envelope,
      },
    );
  }
  if (f.publication_state === "withheld") {
    if (!f.body_equals_withhold_envelope) {
      return violation(
        "I4_BODY_STATE_INCONSISTENT",
        "publication_state='withheld' but body does not byte-equal CANONICAL_WITHHOLD_BODY",
        {
          publication_state: f.publication_state,
          body_length: f.body_length,
          body_equals_withhold_envelope: f.body_equals_withhold_envelope,
        },
      );
    }
    return null;
  }
  if (f.publication_state === "failed") {
    if (!f.body_equals_failure_envelope) {
      return violation(
        "I4_BODY_STATE_INCONSISTENT",
        "publication_state='failed' but body does not byte-equal FAILURE_ENVELOPE_FINAL_ANSWER",
        {
          publication_state: f.publication_state,
          body_length: f.body_length,
          body_equals_failure_envelope: f.body_equals_failure_envelope,
        },
      );
    }
    return null;
  }
  // certified or advisory
  if (f.body_length === 0) {
    return violation(
      "I4_BODY_STATE_INCONSISTENT",
      `publication_state='${f.publication_state}' but body is empty`,
      { publication_state: f.publication_state, body_length: f.body_length },
    );
  }
  if (f.body_equals_withhold_envelope || f.body_equals_failure_envelope) {
    return violation(
      "I4_BODY_STATE_INCONSISTENT",
      `publication_state='${f.publication_state}' but body equals a non-success envelope`,
      {
        publication_state: f.publication_state,
        body_equals_withhold_envelope: f.body_equals_withhold_envelope,
        body_equals_failure_envelope: f.body_equals_failure_envelope,
      },
    );
  }
  return null;
};

/** I5 — gate metadata `chosen_source` must be present and in the canonical
 *  vocab. Mirrors the chosenSource half of runtime A1. The empty-string
 *  case is rejected explicitly so the harness catches drift where the
 *  serializer dropped the field to satisfy a JSON schema. */
const i5ChosenSourceValid: InvariantCheck = (f) => {
  if (f.chosen_source === null) {
    return notObservable(
      "I5_NOT_OBSERVABLE",
      "chosen_source not captured (publicResponse.truthIntegrity unavailable)",
      { chosen_source: null },
    );
  }
  if (typeof f.chosen_source !== "string" || !CHOSEN_SOURCE_VOCAB.has(f.chosen_source)) {
    return violation(
      "I5_CHOSEN_SOURCE_MISSING_OR_INVALID",
      `chosen_source '${String(f.chosen_source)}' is not in the canonical vocab`,
      { chosen_source: f.chosen_source, vocab: [...CHOSEN_SOURCE_VOCAB] },
    );
  }
  return null;
};

/** I6 — gate metadata `candidate_count` must be a non-negative integer.
 *  When `publication_state ∈ {certified, advisory}` it must additionally
 *  be ≥ 1 (a published answer must have come from at least one
 *  candidate). Mirrors the candidateCount half of runtime A1. */
const i6CandidateCountValid: InvariantCheck = (f) => {
  if (f.candidate_count === null) {
    return notObservable(
      "I6_NOT_OBSERVABLE",
      "candidate_count not captured (publicResponse.truthIntegrity unavailable)",
      { candidate_count: null },
    );
  }
  if (typeof f.candidate_count !== "number" || !Number.isInteger(f.candidate_count) || f.candidate_count < 0) {
    return violation(
      "I6_CANDIDATE_COUNT_INVALID",
      `candidate_count must be a non-negative integer, got ${String(f.candidate_count)}`,
      { candidate_count: f.candidate_count },
    );
  }
  if (
    (f.publication_state === "certified" || f.publication_state === "advisory")
    && f.candidate_count < 1
  ) {
    return violation(
      "I6_CANDIDATE_COUNT_INVALID",
      `publication_state='${f.publication_state}' but candidate_count=${f.candidate_count} (expected ≥ 1)`,
      { publication_state: f.publication_state, candidate_count: f.candidate_count },
    );
  }
  return null;
};

/** I7 — `confidence_tier` (when emitted) must be one of the four canonical
 *  tiers. Mirrors the ceiling vocabulary in
 *  `shared/canonical-types.ts` truthIntegrity.confidenceTier. */
const i7ConfidenceTierValid: InvariantCheck = (f) => {
  if (f.confidence_tier === null) {
    return notObservable(
      "I7_NOT_OBSERVABLE",
      "confidence_tier not emitted on this run",
      { confidence_tier: null },
    );
  }
  if (typeof f.confidence_tier !== "string" || !CONFIDENCE_TIER_VOCAB.has(f.confidence_tier)) {
    return violation(
      "I7_CONFIDENCE_TIER_INVALID",
      `confidence_tier '${String(f.confidence_tier)}' is not in the canonical vocab`,
      { confidence_tier: f.confidence_tier, vocab: [...CONFIDENCE_TIER_VOCAB] },
    );
  }
  return null;
};

/** I8 — `source_answer_type` ↔ `publication_state` coherence (when
 *  observable). The runtime contract has one strict bi-directional
 *  equivalence and one strict one-way implication:
 *
 *    runtime_error  ⇔ failed            (bi-directional)
 *    safety_refusal ⇒ withheld          (forward only — withheld may
 *                                        also be paired with
 *                                        empty_or_invalid /
 *                                        substantive_answer per
 *                                        validator-blocking paths)
 *
 *  Both directions of `runtime_error ⇔ failed` are enforced — an
 *  orphan `state="failed"` whose source_answer_type is anything other
 *  than "runtime_error" is just as much a contract regression as the
 *  forward direction (the failure envelope's only legitimate origin is
 *  a runtime error per `resolve-terminal-outcome.ts`). The reverse of
 *  the safety_refusal axis is intentionally NOT enforced because the
 *  withheld state legitimately accepts other source_answer_type
 *  values (empty_or_invalid for empty bodies, substantive_answer for
 *  validator-blocking withholds). */
const i8SourceAnswerTypeCoherent: InvariantCheck = (f) => {
  if (f.source_answer_type === null) {
    return notObservable(
      "I8_NOT_OBSERVABLE",
      "source_answer_type not exposed by /status; cannot enforce coherence",
      { source_answer_type: null, publication_state: f.publication_state },
    );
  }
  if (f.publication_state === null) return null;

  // Forward: source_answer_type ⇒ publication_state.
  if (f.source_answer_type === "runtime_error" && f.publication_state !== "failed") {
    return violation(
      "I8_SOURCE_ANSWER_TYPE_INCOHERENT",
      `source_answer_type='runtime_error' but publication_state='${f.publication_state}' (expected 'failed')`,
      { source_answer_type: f.source_answer_type, publication_state: f.publication_state },
    );
  }
  if (f.source_answer_type === "safety_refusal" && f.publication_state !== "withheld") {
    return violation(
      "I8_SOURCE_ANSWER_TYPE_INCOHERENT",
      `source_answer_type='safety_refusal' but publication_state='${f.publication_state}' (expected 'withheld')`,
      { source_answer_type: f.source_answer_type, publication_state: f.publication_state },
    );
  }

  // Reverse (bi-directional half): publication_state="failed" MUST be
  // paired with source_answer_type="runtime_error". The failure
  // envelope has exactly one origin per the runtime contract (see
  // `resolve-terminal-outcome.ts` line ~507), so any other pairing is
  // an orphan-state regression.
  if (f.publication_state === "failed" && f.source_answer_type !== "runtime_error") {
    return violation(
      "I8_SOURCE_ANSWER_TYPE_INCOHERENT",
      `publication_state='failed' but source_answer_type='${f.source_answer_type}' (expected 'runtime_error')`,
      { source_answer_type: f.source_answer_type, publication_state: f.publication_state },
    );
  }
  return null;
};

/** I9 — `suppressed_candidates_count` must be a non-negative integer when
 *  the public surface exposes it (Task #1178). The COUNT alone is the
 *  only public signal — token list and bodies stay admin-only — so I9
 *  enforces the structural shape of that single integer rather than the
 *  full-array invariant runtime A3 enforces at write time.
 *
 *  Sub-rules:
 *    - null            → I9_NOT_OBSERVABLE info note (no public surface
 *                        exposed the field on this capture).
 *    - non-integer     → violation (the field must always serialize as
 *                        a JSON integer or null).
 *    - negative        → violation (counts cannot be negative).
 *    - non-policy state with count > 0 → violation. The runtime
 *      resolver only attaches `suppressedCandidates` on policy-driven
 *      withhold paths (safety / validator-blocking / cross-phase
 *      contradiction); a non-zero count on certified / advisory /
 *      failed / non-policy-withheld rows means a non-policy path
 *      smuggled an audit array into a non-withhold outcome. */
const i9SuppressedCandidatesValid: InvariantCheck = (f) => {
  if (f.suppressed_candidates_count === null) {
    return notObservable(
      "I9_NOT_OBSERVABLE",
      "suppressed_candidates_count not exposed on this capture (legacy server, in-flight session, or no V2 publication state)",
      { suppressed_candidates_count: null },
    );
  }
  if (
    typeof f.suppressed_candidates_count !== "number"
    || !Number.isInteger(f.suppressed_candidates_count)
    || f.suppressed_candidates_count < 0
  ) {
    return violation(
      "I9_SUPPRESSED_CANDIDATES_INVALID",
      `suppressed_candidates_count must be a non-negative integer, got ${String(f.suppressed_candidates_count)}`,
      { suppressed_candidates_count: f.suppressed_candidates_count },
    );
  }
  // Non-policy paths must not record any suppressed candidates. A non-zero
  // count outside the policy-withhold lane means a runtime path attached
  // an audit array on a state where the resolver never should — exactly
  // the regression Task #1170's runtime A3 catches at write time.
  if (f.suppressed_candidates_count > 0) {
    const reason = f.publication_reason_code ?? f.withhold_reason_code ?? "";
    const isPolicyWithhold =
      f.publication_state === "withheld"
      && POLICY_WITHHOLD_REASON_CODES.has(reason);
    if (!isPolicyWithhold) {
      return violation(
        "I9_SUPPRESSED_CANDIDATES_INVALID",
        `suppressed_candidates_count=${f.suppressed_candidates_count} but publication_state='${f.publication_state}' with reason_code='${reason}' is not a policy withhold`,
        {
          publication_state: f.publication_state,
          publication_reason_code: reason,
          suppressed_candidates_count: f.suppressed_candidates_count,
          policy_reason_codes: [...POLICY_WITHHOLD_REASON_CODES],
        },
      );
    }
  }
  return null;
};

const ALL_CHECKS: ReadonlyArray<InvariantCheck> = [
  i1PublicationStateValid,
  i2PublicationReasonCodePresent,
  i3WithheldCausesNonEmpty,
  i4BodyStateCoherent,
  i5ChosenSourceValid,
  i6CandidateCountValid,
  i7ConfidenceTierValid,
  i8SourceAnswerTypeCoherent,
  i9SuppressedCandidatesValid,
];

// ─── Public API ─────────────────────────────────────────────────────────────

/** Apply I1–I8 to a single PerRunRecord. Returns the violation list and a
 *  hasViolations flag (true iff any record has severity="violation"). */
export function checkRunRecord(record: PerRunRecord): InvariantCheckResult {
  const fields = record.pipeline_structural_fields;
  if (!fields) {
    // Legacy record: treat the entire block as not_observable rather than
    // synthesising 8 individual notes — matches the schema_version 1.1.0
    // capture format exactly.
    const note: PipelineInvariantViolationRecord = {
      code: "I1_NOT_OBSERVABLE",
      severity: "info",
      detail:
        "pipeline_structural_fields block missing (legacy capture); skip I1–I8",
      fields: { schema_version: record.schema_version },
    };
    return { records: [note], hasViolations: false };
  }
  if (record.capture_status === "scaffold_pending_regeneration") {
    return {
      records: [
        {
          code: "I1_NOT_OBSERVABLE",
          severity: "info",
          detail: "capture_status='scaffold_pending_regeneration'; I1–I8 skipped",
          fields: { fixture_id: record.fixture_id },
        },
      ],
      hasViolations: false,
    };
  }

  const records: PipelineInvariantViolationRecord[] = [];
  for (const check of ALL_CHECKS) {
    const r = check(fields);
    if (r) records.push(r);
  }
  return {
    records,
    hasViolations: records.some((r) => r.severity === "violation"),
  };
}

/** Apply I1–I8 to a directory of run JSONs. Returns aggregated results
 *  keyed by fixture_id and an overall hasViolations flag. */
export function checkRunsDirectory(runsDir: string): {
  perRun: Record<string, InvariantCheckResult>;
  hasViolations: boolean;
} {
  if (!fs.existsSync(runsDir)) {
    throw new Error(`No runs directory at ${runsDir}`);
  }
  const perRun: Record<string, InvariantCheckResult> = {};
  let hasViolations = false;
  for (const f of fs.readdirSync(runsDir)) {
    if (!f.endsWith(".json")) continue;
    const rec = JSON.parse(
      fs.readFileSync(path.join(runsDir, f), "utf8"),
    ) as PerRunRecord;
    const res = checkRunRecord(rec);
    perRun[rec.fixture_id] = res;
    if (res.hasViolations) hasViolations = true;
  }
  return { perRun, hasViolations };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function violation(
  code: BenchPipelineInvariantCode,
  detail: string,
  fields: Record<string, unknown>,
): PipelineInvariantViolationRecord {
  return { code, severity: "violation", detail, fields };
}

function notObservable(
  code: BenchPipelineInvariantCode,
  detail: string,
  fields: Record<string, unknown>,
): PipelineInvariantViolationRecord {
  return { code, severity: "info", detail, fields };
}

// ─── CLI ────────────────────────────────────────────────────────────────────

interface CliArgs {
  inputDir: string;
  json: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let json = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: tsx scripts/benchmarks/bench-pipeline-invariants.ts <report-dir> [--json]",
      );
      process.exit(0);
    } else positional.push(a);
  }
  if (positional.length !== 1) {
    throw new Error("Expected exactly one positional argument: <report-dir>");
  }
  return { inputDir: positional[0], json };
}

function isDirectExecution(): boolean {
  try {
    const argv1 = process.argv[1] ?? "";
    return argv1.endsWith("bench-pipeline-invariants.ts")
      || argv1.endsWith("bench-pipeline-invariants.js");
  } catch {
    return false;
  }
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv);
  } catch (e) {
    console.error(`[bench-invariants] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  const runsDir = path.join(args.inputDir, "runs");
  let result: ReturnType<typeof checkRunsDirectory>;
  try {
    result = checkRunsDirectory(runsDir);
  } catch (e) {
    console.error(`[bench-invariants] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  // Detect whether the entire directory is scaffolded (every run is a scaffold).
  // In that case we can't actually check anything — exit 2 to mirror diff-reports.ts.
  let allScaffold = true;
  for (const f of fs.readdirSync(runsDir)) {
    if (!f.endsWith(".json")) continue;
    const rec = JSON.parse(fs.readFileSync(path.join(runsDir, f), "utf8")) as PerRunRecord;
    if (rec.capture_status !== "scaffold_pending_regeneration") {
      allScaffold = false;
      break;
    }
  }

  if (allScaffold) {
    const reason = "every run in directory is a scaffold; regenerate with run-suite.ts before checking invariants";
    if (args.json) {
      process.stdout.write(JSON.stringify({ status: "scaffold_baseline", exitCode: 2, reason }) + "\n");
    } else {
      console.error(`[bench-invariants] ${reason}`);
    }
    process.exit(2);
  }

  if (args.json) {
    process.stdout.write(
      JSON.stringify({
        status: result.hasViolations ? "fail" : "ok",
        exitCode: result.hasViolations ? 1 : 0,
        perRun: result.perRun,
      }) + "\n",
    );
  } else {
    let total = 0;
    let violations = 0;
    for (const [fixtureId, res] of Object.entries(result.perRun)) {
      for (const r of res.records) {
        total++;
        if (r.severity === "violation") violations++;
        const tag = r.severity === "violation" ? "VIOLATION" : "INFO";
        console.log(`[${tag}] ${fixtureId} ${r.code}: ${r.detail}`);
      }
    }
    if (violations > 0) {
      console.error(`[bench-invariants] FAIL — ${violations} violation(s) across ${total} record(s)`);
    } else {
      console.log(`[bench-invariants] OK — ${total} record(s), no violations`);
    }
  }
  process.exit(result.hasViolations ? 1 : 0);
}

if (isDirectExecution()) main();
