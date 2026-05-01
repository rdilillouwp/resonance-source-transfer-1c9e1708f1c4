// scripts/qa/generate-task1223-classification.ts
//
// Reproducible generator for the Task #1223 classification artifact.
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

interface PromptMeta {
  theme: string;
  expectedRouteFamily: string;
  finalBucket: Bucket;
  fixStatus: string;
}

// Per-prompt classification, derived from the diagnostic evidence
// captured in state.json (see EXPLAIN_WHY_WITHHOLDS.md for the full
// reasoning on each bucket assignment).
const META: Record<number, PromptMeta> = {
  1: {
    theme: "grief / artwork interpretation",
    expectedRouteFamily: "personal_advisory_reflection",
    finalBucket: "misrouted_prompt",
    fixStatus:
      "fixed_route_classifier_signal_added → personal_advisory_reflection",
  },
  2: {
    theme: "IP / fair-use legal analysis",
    expectedRouteFamily: "research_analysis_evidence",
    finalBucket: "misrouted_prompt",
    fixStatus:
      "fixed_route_classifier_signal_added → research_analysis_evidence",
  },
  3: {
    theme: "aestheticization-of-trauma critique",
    expectedRouteFamily: "personal_advisory_reflection",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
  4: {
    theme: "content-moderation operational guide",
    expectedRouteFamily: "research_analysis_evidence",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
  5: {
    theme: "'why is this deep' skepticism",
    expectedRouteFamily: "personal_advisory_reflection",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
  6: {
    theme: "system-reasoning audit",
    expectedRouteFamily: "research_analysis_evidence",
    finalBucket: "observability_gap",
    fixStatus: "runtime_crash_followup_1225",
  },
  7: {
    theme: "breakup processing",
    expectedRouteFamily: "personal_advisory_reflection",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
  8: {
    theme: "epistemic uncertainty",
    expectedRouteFamily: "decision_ethics_tradeoff",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
  9: {
    theme: "meaning epistemology",
    expectedRouteFamily: "decision_ethics_tradeoff OR research_analysis_evidence",
    finalBucket: "observability_gap",
    fixStatus: "runtime_crash_followup_1225",
  },
  10: {
    theme: "practical-value purchase decision",
    expectedRouteFamily:
      "decision_ethics_tradeoff OR personal_advisory_reflection",
    finalBucket: "synth_quality_failure",
    fixStatus: "correct_withhold; canonical envelope now enforced",
  },
};

interface Row {
  idx: number;
  sessionId: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  publicWithholdReason: string | null;
  preFixLockedRouteFamily: string | null;
  promptTheme: string;
  expectedRouteFamily: string;
  finalBucket: Bucket;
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

function buildRow(idx: number, raw: unknown): Row {
  const meta = META[idx];
  if (!meta) throw new Error(`No META for prompt index ${idx}`);
  const lockedRoute =
    pickString(pickPath(raw, "adminAdaptive", "json", "telemetry", "decisionState"), "lockedRouteFamily") ??
    pickString(pickPath(raw, "adminAdaptive", "json", "telemetry"), "lockedRouteFamily");
  return {
    idx,
    sessionId: pickNumber(raw, "sessionId"),
    finalStatus: pickString(raw, "finalStatus"),
    publicationState: pickString(pickPath(raw, "publicView", "json"), "publicationState"),
    publicWithholdReason: pickString(pickPath(raw, "publicView", "json"), "withholdReason"),
    preFixLockedRouteFamily: lockedRoute,
    promptTheme: meta.theme,
    expectedRouteFamily: meta.expectedRouteFamily,
    finalBucket: meta.finalBucket,
    isFalseWithhold: meta.finalBucket === "misrouted_prompt",
    fixStatus: meta.fixStatus,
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
    "expectedRouteFamily",
    "finalBucket",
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
        r.expectedRouteFamily,
        r.finalBucket,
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
