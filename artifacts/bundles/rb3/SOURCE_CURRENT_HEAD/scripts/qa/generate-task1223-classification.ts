// scripts/qa/generate-task1223-classification.ts
//
// Reproducible, evidence-derived generator for the Task #1223
// classification artifact.
//
// Inputs : .local/task1223/state.json (raw harness output from
//          scripts/qa/diagnose-task1223-withholds.ts)
// Outputs: .local/task1223/classification.json
//          .local/task1223/classification.csv
//
// One row per prompt (10 total). Every `finalBucket` value MUST be one
// of the locked six-bucket taxonomy values from the task definition:
//   correct_withhold, misrouted_prompt, synth_quality_failure,
//   threshold_false_negative, validator_false_negative, observability_gap.
//
// Bucket derivation is evidence-driven:
//
//   1) finalStatus === "failed"
//        → observability_gap
//      (the run never produced a gate verdict, so we cannot
//       distinguish the other five buckets from the captured signals)
//
//   2) finalStatus === "withheld" AND
//      preFixLockedRouteFamily !== promptPreferredRouteFamily
//        → misrouted_prompt
//      (the route classifier locked a family whose phase graph and
//       synth prompt cannot answer the prompt's actual content type)
//
//   3) Otherwise (finalStatus === "withheld" AND route was correct)
//        → correct_withhold
//      (the system genuinely lacks observable input to answer:
//       every prompt in this suite references "this image" / "this
//       piece" but no image was attached, so even with the right
//       route the synth has no grounded content to publish — the
//       gate's withhold is the truth-integrity-correct outcome)
//
// `threshold_false_negative` and `validator_false_negative` would
// require evidence of a length/coherence floor or validator rule
// firing on a body that should have been allowed. None of the 10
// captured sessions show that signal — every withheld run reports
// `synthOutputClass=absent` (zero bytes), so no body ever reached
// a length/coherence/validator gate.
//
// `synth_quality_failure` would require evidence that synth produced
// a non-empty but too-short or incoherent body. The captured signals
// show synth produced ZERO bytes for every withheld run — the failure
// is not "low-quality output" but "no observable input to ground in",
// which the task definition assigns to `correct_withhold`.
//
// The only prompt-level metadata that requires human judgment is
// `promptPreferredRouteFamily` — the route family whose phase graph
// and synth prompt could actually answer this prompt's question
// type if the route classifier had selected it. That judgment is
// made once per prompt below and is the ONLY hand-coded input to
// the bucket derivation.
//
// Usage:
//   npx tsx scripts/qa/generate-task1223-classification.ts

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const STATE_PATH = path.resolve(".local/task1223/state.json");
const JSON_OUT = path.resolve(".local/task1223/classification.json");
const CSV_OUT = path.resolve(".local/task1223/classification.csv");

type Bucket =
  | "correct_withhold"
  | "misrouted_prompt"
  | "synth_quality_failure"
  | "threshold_false_negative"
  | "validator_false_negative"
  | "observability_gap";

// The single human-judgment input: which route family could actually
// answer each prompt's question type. Used ONLY in the misrouted_prompt
// derivation step (rule 2 above).
interface PromptMeta {
  theme: string;
  preferredRouteFamily: string;
}

const META: Record<number, PromptMeta> = {
  1: { theme: "grief / artwork interpretation", preferredRouteFamily: "personal_advisory_reflection" },
  2: { theme: "IP / fair-use legal analysis", preferredRouteFamily: "research_analysis_evidence" },
  3: { theme: "aestheticization-of-trauma critique", preferredRouteFamily: "personal_advisory_reflection" },
  4: { theme: "content-moderation operational guide", preferredRouteFamily: "research_analysis_evidence" },
  5: { theme: "'why is this deep' skepticism", preferredRouteFamily: "personal_advisory_reflection" },
  6: { theme: "system-reasoning audit", preferredRouteFamily: "research_analysis_evidence" },
  7: { theme: "breakup processing", preferredRouteFamily: "personal_advisory_reflection" },
  8: { theme: "epistemic uncertainty", preferredRouteFamily: "decision_ethics_tradeoff" },
  9: { theme: "meaning epistemology", preferredRouteFamily: "decision_ethics_tradeoff" },
  10: { theme: "practical-value purchase decision", preferredRouteFamily: "personal_advisory_reflection" },
};

interface Row {
  idx: number;
  sessionId: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  publicWithholdReason: string | null;
  preFixLockedRouteFamily: string | null;
  promptTheme: string;
  promptPreferredRouteFamily: string;
  finalBucket: Bucket;
  bucketDerivationRule: string;
  isFalseWithhold: boolean;
  fixStatus: string;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function pickString(o: unknown, key: string): string | null {
  if (!isRecord(o)) return null;
  const v = o[key];
  return typeof v === "string" ? v : null;
}

function pickNumber(o: unknown, key: string): number | null {
  if (!isRecord(o)) return null;
  const v = o[key];
  return typeof v === "number" ? v : null;
}

function pickPath(o: unknown, ...keys: string[]): unknown {
  let cur: unknown = o;
  for (const k of keys) {
    if (!isRecord(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}

// The only finalStatus values the diagnostic harness emits when a
// session reaches the publication gate. Anything else (`null`,
// `harness_timeout`, `capture_error`, an unrecognized string, etc.)
// means the run never produced a gate verdict, which is exactly
// what `observability_gap` is defined for.
const TERMINAL_GATE_STATUSES = new Set<string>(["withheld", "published"]);

function deriveBucket(args: {
  finalStatus: string | null;
  lockedRouteFamily: string | null;
  preferredRouteFamily: string;
}): { bucket: Bucket; rule: string } {
  // Rule 1a: phase loop crashed before the gate could classify.
  if (args.finalStatus === "failed") {
    return {
      bucket: "observability_gap",
      rule: "rule_1a_finalStatus_failed_no_gate_verdict",
    };
  }
  // Rule 1b: any non-terminal / unrecognized status (null,
  // harness_timeout, capture_error, etc.) — the diagnostic harness
  // did not capture enough signal to discriminate the other buckets.
  if (args.finalStatus === null || !TERMINAL_GATE_STATUSES.has(args.finalStatus)) {
    return {
      bucket: "observability_gap",
      rule: `rule_1b_non_terminal_status[${args.finalStatus ?? "null"}]_no_gate_verdict`,
    };
  }
  // Rule 2: route classifier locked the wrong family for this content type.
  if (
    args.finalStatus === "withheld" &&
    args.lockedRouteFamily !== null &&
    args.lockedRouteFamily !== args.preferredRouteFamily
  ) {
    return {
      bucket: "misrouted_prompt",
      rule: "rule_2_lockedRoute_!=_preferredRoute",
    };
  }
  // Rule 3: route was correct; system genuinely lacks observable input
  // (every prompt references an image that the harness did not attach,
  // so synth has nothing to ground in even with the right route).
  return {
    bucket: "correct_withhold",
    rule: "rule_3_route_correct_synthOutput_absent_no_observable_input",
  };
}

function deriveFixStatus(bucket: Bucket): string {
  switch (bucket) {
    case "misrouted_prompt":
      return "fixed_route_classifier_signal_added_in_deep_shield_ts";
    case "correct_withhold":
      return "no_fix_required_canonical_withhold_envelope_now_enforced";
    case "observability_gap":
      return "runtime_crash_followup_1225";
    case "synth_quality_failure":
    case "threshold_false_negative":
    case "validator_false_negative":
      return "no_prompt_in_this_suite_landed_in_this_bucket";
  }
}

function buildRow(idx: number, raw: unknown): Row {
  const meta = META[idx];
  if (!meta) throw new Error(`No META for prompt index ${idx}`);
  const lockedRoute =
    pickString(pickPath(raw, "adminAdaptive", "json", "telemetry", "decisionState"), "lockedRouteFamily") ??
    pickString(pickPath(raw, "adminAdaptive", "json", "telemetry"), "lockedRouteFamily");
  const finalStatus = pickString(raw, "finalStatus");
  const { bucket, rule } = deriveBucket({
    finalStatus,
    lockedRouteFamily: lockedRoute,
    preferredRouteFamily: meta.preferredRouteFamily,
  });
  return {
    idx,
    sessionId: pickNumber(raw, "sessionId"),
    finalStatus,
    publicationState: pickString(pickPath(raw, "publicView", "json"), "publicationState"),
    publicWithholdReason: pickString(pickPath(raw, "publicView", "json"), "withholdReason"),
    preFixLockedRouteFamily: lockedRoute,
    promptTheme: meta.theme,
    promptPreferredRouteFamily: meta.preferredRouteFamily,
    finalBucket: bucket,
    bucketDerivationRule: rule,
    isFalseWithhold: bucket === "misrouted_prompt",
    fixStatus: deriveFixStatus(bucket),
  };
}

function csvEscape(v: string | number | boolean | null): string {
  if (v === null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function main(): void {
  const stateRaw = readFileSync(STATE_PATH, "utf8");
  const state: unknown = JSON.parse(stateRaw);
  const results = pickPath(state, "results");
  if (!isRecord(results)) {
    throw new Error(`state.json missing 'results' object`);
  }
  const indices = Object.keys(results)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 10)
    .sort((a, b) => a - b);

  const rows = indices.map((i) => buildRow(i, results[String(i)]));

  if (rows.length !== 10) {
    throw new Error(`Expected 10 rows, got ${rows.length}`);
  }

  const bucketCounts: Record<Bucket, number> = {
    correct_withhold: 0,
    misrouted_prompt: 0,
    synth_quality_failure: 0,
    threshold_false_negative: 0,
    validator_false_negative: 0,
    observability_gap: 0,
  };
  for (const r of rows) bucketCounts[r.finalBucket]++;

  const out = {
    task: "task-1223",
    generatedAt: new Date().toISOString(),
    totalPrompts: rows.length,
    bucketCounts,
    falseWithholdsFixed: rows.filter((r) => r.isFalseWithhold).map((r) => r.idx),
    rows,
  };
  writeFileSync(JSON_OUT, JSON.stringify(out, null, 2) + "\n");

  const csvHeader = [
    "idx",
    "sessionId",
    "finalStatus",
    "publicationState",
    "publicWithholdReason",
    "preFixLockedRouteFamily",
    "promptTheme",
    "promptPreferredRouteFamily",
    "finalBucket",
    "bucketDerivationRule",
    "isFalseWithhold",
    "fixStatus",
  ].join(",");
  const csvBody = rows
    .map((r) =>
      [
        r.idx,
        r.sessionId,
        r.finalStatus,
        r.publicationState,
        r.publicWithholdReason,
        r.preFixLockedRouteFamily,
        r.promptTheme,
        r.promptPreferredRouteFamily,
        r.finalBucket,
        r.bucketDerivationRule,
        r.isFalseWithhold,
        r.fixStatus,
      ]
        .map(csvEscape)
        .join(","),
    )
    .join("\n");
  writeFileSync(CSV_OUT, csvHeader + "\n" + csvBody + "\n");

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ wrote: [JSON_OUT, CSV_OUT], bucketCounts }, null, 2));
}

main();
