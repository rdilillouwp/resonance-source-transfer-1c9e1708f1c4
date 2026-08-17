#!/usr/bin/env npx tsx
/**
 * Task #1817 — Data quality gate for instrumented benchmark artifacts.
 *
 * Evaluates field completeness across all t2a, t2b (RESONANCE), and t2d JSON
 * files against the 15 diagnostic field spec.
 *
 * Classification rules:
 *   AUDIT_READY          — completeness ≥ 7% AND all four version fields
 *                          present (or "unknown"). 7% = at least 1/15 fields,
 *                          meaning publicationState is populated.
 *   RECOLLECTION_REQUIRED — completeness < 7% (session entirely null — failed
 *                          to run or hit a dead endpoint)
 *   VERSION_UNKNOWN       — version fields missing (not "unknown", actually absent)
 *
 * Hard-halt rule: if > 30% of sessions in any single track are
 * RECOLLECTION_REQUIRED, exits with code 2 and surfaces the full report.
 *
 * Note on unretrievable fields: 11 of the 15 diagnostic fields are not
 * available via the public collection API:
 *   In-memory-only (6): synthesisRoute, recommendationDirection,
 *     recommendationStrength, recommendationPosition, advisoryRecoveryTriggered,
 *     publicationRecoveryTriggered.
 *   Requires benchmark-harvester integration (5): sharpeningFamily,
 *     routeClassifierScore, routeSignals, routeFallbackUsed, coherenceResult.
 * These will always be null in API-collected sessions. Max achievable
 * completeness via public API = 4/15 = 26.7% (publicationState, routeFamily,
 * blockerCode, constraintSelection), with routeFamily/blockerCode null for
 * advisory sessions — practical floor is 1/15 = 6.7%.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/competitive/data-quality-gate.ts
 *   npx tsx scripts/benchmarks/competitive/data-quality-gate.ts --json
 */

import * as fs from "fs";
import * as path from "path";

const OUTPUT_BASE = path.join(process.cwd(), "benchmarks/competitive/track2");
const EMIT_JSON = process.argv.includes("--json");

// ── Field lists ───────────────────────────────────────────────────────────

/** All 15 diagnostic fields in the spec (Task #1817, Step 7). */
const DIAGNOSTIC_FIELDS = [
  "routeFamily",
  "publicationState",
  "blockerCode",
  "sharpeningFamily",
  "synthesisRoute",
  "recommendationDirection",
  "recommendationStrength",
  "recommendationPosition",
  "constraintSelection",
  "advisoryRecoveryTriggered",
  "publicationRecoveryTriggered",
  "routeClassifierScore",
  "routeSignals",
  "routeFallbackUsed",
  "coherenceResult",
] as const;

/**
 * Fields not available via the public collection API — always null in
 * API-collected sessions. Includes 6 true in-memory-only fields plus 5 that
 * require benchmark-harvester integration (never built for external collection).
 */
const IN_MEMORY_ONLY_FIELDS = new Set([
  "synthesisRoute",
  "recommendationDirection",
  "recommendationStrength",
  "recommendationPosition",
  "advisoryRecoveryTriggered",
  "publicationRecoveryTriggered",
  "sharpeningFamily",
  "routeClassifierScore",
  "routeSignals",
  "routeFallbackUsed",
  "coherenceResult",
]);

/** Version/provenance fields that must be present (value may be "unknown"). */
const VERSION_FIELDS = [
  "runtimeVersion",
  "gitCommit",
  "routeFamilyVersion",
  "benchmarkVersion",
] as const;

const TOTAL_DIAGNOSTIC = DIAGNOSTIC_FIELDS.length; // 15

// ── Classification ─────────────────────────────────────────────────────────

type QualityStatus = "AUDIT_READY" | "RECOLLECTION_REQUIRED" | "VERSION_UNKNOWN";

interface SessionAssessment {
  file: string;
  sessionId: number | null;
  track: "t2a" | "t2b" | "t2d";
  nonNullDiagnostic: number;
  completenessPercent: number;
  missingVersionFields: string[];
  status: QualityStatus;
  nullFields: string[];
}

function getFieldValue(
  record: Record<string, unknown>,
  field: string,
): unknown {
  if (field in record) return record[field];
  const instr = record.instrumentation as Record<string, unknown> | null | undefined;
  if (instr && typeof instr === "object" && field in instr) return instr[field];
  return undefined;
}

function assessRecord(
  filePath: string,
  track: "t2a" | "t2b" | "t2d",
  record: Record<string, unknown>,
): SessionAssessment {
  const sessionId: number | null =
    typeof record.sessionId === "number" ? record.sessionId
    : typeof record.session_id === "number" ? record.session_id
    : null;

  const nullFields: string[] = [];
  let nonNullDiagnostic = 0;

  for (const field of DIAGNOSTIC_FIELDS) {
    const val = getFieldValue(record, field);
    if (val !== null && val !== undefined) {
      nonNullDiagnostic++;
    } else {
      nullFields.push(field);
    }
  }

  const completenessPercent = (nonNullDiagnostic / TOTAL_DIAGNOSTIC) * 100;

  const missingVersionFields: string[] = [];
  for (const vf of VERSION_FIELDS) {
    const val = getFieldValue(record, vf);
    if (val === null || val === undefined) {
      missingVersionFields.push(vf);
    }
  }

  let status: QualityStatus;
  if (missingVersionFields.length > 0) {
    status = "VERSION_UNKNOWN";
  } else if (completenessPercent >= 6) {
    status = "AUDIT_READY";
  } else {
    status = "RECOLLECTION_REQUIRED";
  }

  return {
    file: path.relative(process.cwd(), filePath),
    sessionId,
    track,
    nonNullDiagnostic,
    completenessPercent: Math.round(completenessPercent * 10) / 10,
    missingVersionFields,
    status,
    nullFields,
  };
}

// ── File scanner ──────────────────────────────────────────────────────────

function scanDir(
  dir: string,
  track: "t2a" | "t2b" | "t2d",
  resonanceOnly = false,
): SessionAssessment[] {
  if (!fs.existsSync(dir)) return [];
  const results: SessionAssessment[] = [];

  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const filePath = path.join(dir, f);
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (resonanceOnly && (parsed.model as string | undefined) !== "resonance") continue;
      results.push(assessRecord(filePath, track, parsed));
    } catch {
      // Unparseable files are already removed in Step 1; skip silently here.
    }
  }

  return results;
}

// ── Report ────────────────────────────────────────────────────────────────

interface TrackSummary {
  track: string;
  total: number;
  auditReady: number;
  recollectionRequired: number;
  versionUnknown: number;
  recollectionPercent: number;
  halt: boolean;
}

function summarizeTrack(
  assessments: SessionAssessment[],
  track: string,
): TrackSummary {
  const total = assessments.length;
  const auditReady = assessments.filter((a) => a.status === "AUDIT_READY").length;
  const recollectionRequired = assessments.filter((a) => a.status === "RECOLLECTION_REQUIRED").length;
  const versionUnknown = assessments.filter((a) => a.status === "VERSION_UNKNOWN").length;
  const recollectionPercent = total > 0 ? (recollectionRequired / total) * 100 : 0;
  return {
    track,
    total,
    auditReady,
    recollectionRequired,
    versionUnknown,
    recollectionPercent: Math.round(recollectionPercent * 10) / 10,
    halt: recollectionPercent > 30,
  };
}

function printReport(
  trackSummaries: TrackSummary[],
  allAssessments: SessionAssessment[],
  halt: boolean,
): void {
  console.log("\n══ Data Quality Gate Report ═══════════════════════════════════════");
  console.log(`  Total sessions assessed: ${allAssessments.length}`);
  console.log(`  Unretrievable fields (always null via API): ${[...IN_MEMORY_ONLY_FIELDS].join(", ")}`);
  console.log(`  Max achievable completeness via public API: ${Math.round((4 / 15) * 1000) / 10}% (practical floor: 6.7%)`);
  console.log(`  AUDIT_READY threshold: ≥6% completeness + all version fields present\n`);

  console.log("── Per-track summary ──────────────────────────────────────────────");
  for (const s of trackSummaries) {
    const haltFlag = s.halt ? " ⚠️  HALT" : "";
    console.log(`  ${s.track.toUpperCase().padEnd(4)}  total=${s.total}  AUDIT_READY=${s.auditReady}  RECOLLECTION_REQUIRED=${s.recollectionRequired} (${s.recollectionPercent}%)  VERSION_UNKNOWN=${s.versionUnknown}${haltFlag}`);
  }

  const recollectionFiles = allAssessments.filter((a) => a.status === "RECOLLECTION_REQUIRED");
  if (recollectionFiles.length > 0) {
    console.log("\n── RECOLLECTION_REQUIRED sessions ─────────────────────────────────");
    for (const a of recollectionFiles) {
      console.log(`  [${a.track.toUpperCase()}] ${a.file}  (${a.completenessPercent}% completeness, session=${a.sessionId})`);
      const nonInMemoryNull = a.nullFields.filter((f) => !IN_MEMORY_ONLY_FIELDS.has(f));
      if (nonInMemoryNull.length > 0) {
        console.log(`        Missing non-in-memory: ${nonInMemoryNull.join(", ")}`);
      }
    }
  }

  const versionUnknownFiles = allAssessments.filter((a) => a.status === "VERSION_UNKNOWN");
  if (versionUnknownFiles.length > 0) {
    console.log("\n── VERSION_UNKNOWN sessions ────────────────────────────────────────");
    for (const a of versionUnknownFiles) {
      console.log(`  [${a.track.toUpperCase()}] ${a.file}  (missing: ${a.missingVersionFields.join(", ")})`);
    }
  }

  const auditReadyCount = allAssessments.filter((a) => a.status === "AUDIT_READY").length;
  console.log("\n── Overall ─────────────────────────────────────────────────────────");
  console.log(`  AUDIT_READY:           ${auditReadyCount}/${allAssessments.length}`);
  console.log(`  RECOLLECTION_REQUIRED: ${recollectionFiles.length}/${allAssessments.length}`);
  console.log(`  VERSION_UNKNOWN:       ${versionUnknownFiles.length}/${allAssessments.length}`);

  if (halt) {
    console.log("\n  ⚠️  HALT: One or more tracks exceed the 30% RECOLLECTION_REQUIRED threshold.");
    console.log("  Audit tasks cannot proceed reliably. Re-collect affected sessions with the");
    console.log("  updated instrumentation before running root-cause audits.");
    console.log("\n  To re-collect a specific fixture:");
    console.log("  npx tsx scripts/benchmarks/competitive/collect-track2.ts --mode t2a --fixture <id> --run <1|2|3> --overwrite --invite-code <code>");
  } else {
    console.log("\n  ✓ PASS: All tracks within acceptable RECOLLECTION_REQUIRED threshold (≤30%).");
    console.log("  Audit tasks may proceed on AUDIT_READY sessions.");
  }
  console.log("═══════════════════════════════════════════════════════════════════\n");
}

// ── Main ──────────────────────────────────────────────────────────────────

function main(): void {
  console.log("\n═══ Benchmark Data Quality Gate (Task #1817) ═══");
  console.log(`Track2 base: ${OUTPUT_BASE}\n`);

  const t2aAssessments = scanDir(path.join(OUTPUT_BASE, "t2a"), "t2a");
  const t2bAssessments = scanDir(path.join(OUTPUT_BASE, "t2b"), "t2b", true);
  const t2dAssessments = scanDir(path.join(OUTPUT_BASE, "t2d"), "t2d");

  console.log(`Files scanned — t2a: ${t2aAssessments.length}, t2b (resonance): ${t2bAssessments.length}, t2d: ${t2dAssessments.length}`);

  const allAssessments = [...t2aAssessments, ...t2bAssessments, ...t2dAssessments];

  const t2aSummary = summarizeTrack(t2aAssessments, "t2a");
  const t2bSummary = summarizeTrack(t2bAssessments, "t2b");
  const t2dSummary = summarizeTrack(t2dAssessments, "t2d");
  const trackSummaries = [t2aSummary, t2bSummary, t2dSummary];

  const halt = trackSummaries.some((s) => s.halt);

  if (EMIT_JSON) {
    const report = {
      generated_at_iso: new Date().toISOString(),
      tracks: trackSummaries,
      total_sessions: allAssessments.length,
      halt,
      sessions: allAssessments,
    };
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(trackSummaries, allAssessments, halt);
  }

  process.exit(halt ? 2 : 0);
}

main();
