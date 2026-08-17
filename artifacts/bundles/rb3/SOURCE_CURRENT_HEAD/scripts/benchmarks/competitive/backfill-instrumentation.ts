#!/usr/bin/env npx tsx
/**
 * Task #1817 — Backfill instrumentation fields into existing valid t2a/t2b/t2d
 * result files from the database.
 *
 * Fields recovered from DB (sessions.adaptiveIntelligence + publicationReasonCode):
 *   blockerCode, sharpeningFamily, constraintSelection, routeClassifierScore,
 *   routeSignals, routeFallbackUsed, coherenceResult
 *
 * Fields that are IN-MEMORY ONLY and cannot be backfilled (always null):
 *   synthesisRoute, recommendationDirection, recommendationStrength,
 *   recommendationPosition, advisoryRecoveryTriggered, publicationRecoveryTriggered
 *
 * Version fields:
 *   runtimeVersion  → "unknown"
 *   gitCommit       → commit_hash already on record (fallback to "unknown")
 *   routeFamilyVersion → "unknown"
 *   benchmarkVersion   → COMPETITIVE_SCHEMA_VERSION
 *
 * Usage:
 *   npx tsx scripts/benchmarks/competitive/backfill-instrumentation.ts [--dry-run]
 */

import * as fs from "fs";
import * as path from "path";
import { Pool } from "pg";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import type { T2InstrumentationFields } from "./types";

const DRY_RUN = process.argv.includes("--dry-run");
const OUTPUT_BASE = path.join(process.cwd(), "benchmarks/competitive/track2");

// ── DB connection ──────────────────────────────────────────────────────────

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost") ? false : { rejectUnauthorized: false },
});

interface DbRow {
  id: number;
  publication_reason_code: string | null;
  adaptive_intelligence: Record<string, unknown> | null;
}

async function querySession(sessionId: number): Promise<DbRow | null> {
  try {
    const res = await pool.query<DbRow>(
      `SELECT id,
              publication_reason_code,
              adaptive_intelligence
       FROM sessions WHERE id = $1`,
      [sessionId],
    );
    return res.rows[0] ?? null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`    [DB-WARN] sessionId=${sessionId}: ${msg}`);
    return null;
  }
}

// ── Extract instrumentation from DB row ───────────────────────────────────

/**
 * Build a version-only instrumentation block for sessions where the DB row
 * cannot be found. All diagnostic fields are null; version fields are set to
 * their recoverable defaults so the file is promoted from VERSION_UNKNOWN to
 * AUDIT_READY once the version fields are present (even at "unknown").
 */
function buildVersionOnlyInstrumentation(commitHash: string | null): T2InstrumentationFields {
  return {
    blockerCode: null,
    sharpeningFamily: null,
    synthesisRoute: null,
    recommendationDirection: null,
    recommendationStrength: null,
    recommendationPosition: null,
    constraintSelection: null,
    advisoryRecoveryTriggered: null,
    publicationRecoveryTriggered: null,
    routeClassifierScore: null,
    routeSignals: null,
    routeFallbackUsed: null,
    coherenceResult: null,
    runtimeVersion: "unknown",
    gitCommit: commitHash ?? "unknown",
    routeFamilyVersion: "unknown",
    benchmarkVersion: COMPETITIVE_SCHEMA_VERSION,
  };
}

function extractInstrumentation(row: DbRow, commitHash: string | null): T2InstrumentationFields {
  const ai = (row.adaptive_intelligence ?? {}) as Record<string, unknown>;

  const blockerCode: string | null =
    typeof row.publication_reason_code === "string" && row.publication_reason_code
      ? row.publication_reason_code
      : null;

  const sharpeningFamily: string | null =
    typeof ai.sharpeningFamily === "string" ? ai.sharpeningFamily
    : typeof ai.lockedRouteFamily === "string" ? ai.lockedRouteFamily
    : typeof ai.routeProfile === "string" ? ai.routeProfile
    : null;

  const constraintSel = ai.constraintSelection as Record<string, unknown> | null | undefined;
  const constraintSelection: string | null =
    constraintSel && typeof constraintSel === "object"
      ? typeof constraintSel.dominant === "string" ? constraintSel.dominant : null
      : typeof ai.constraintSelection === "string" ? ai.constraintSelection as string
      : null;

  const routeClassifierScore: number | null =
    typeof ai.routeClassifierScore === "number" ? ai.routeClassifierScore
    : typeof ai.classifierConfidence === "number" ? ai.classifierConfidence
    : null;

  let routeSignals: string[] | null = null;
  const rawSignals = ai.routeSignals ?? ai.classifierSignals;
  if (Array.isArray(rawSignals) && rawSignals.every((s) => typeof s === "string")) {
    routeSignals = rawSignals as string[];
  } else if (typeof rawSignals === "string" && rawSignals.trim()) {
    routeSignals = [rawSignals];
  }

  const routeFallbackUsed: boolean | null =
    typeof ai.routeFallbackUsed === "boolean" ? ai.routeFallbackUsed
    : typeof ai.usedFallbackClassification === "boolean" ? ai.usedFallbackClassification
    : null;

  const coherenceResult: string | null =
    typeof ai.coherenceValidationResult === "string" ? ai.coherenceValidationResult
    : typeof ai.coherenceResult === "string" ? ai.coherenceResult
    : typeof ai.interPhaseCoherenceResult === "string" ? ai.interPhaseCoherenceResult
    : null;

  return {
    blockerCode,
    sharpeningFamily,
    synthesisRoute: null,
    recommendationDirection: null,
    recommendationStrength: null,
    recommendationPosition: null,
    constraintSelection,
    advisoryRecoveryTriggered: null,
    publicationRecoveryTriggered: null,
    routeClassifierScore,
    routeSignals,
    routeFallbackUsed,
    coherenceResult,
    runtimeVersion: "unknown",
    gitCommit: commitHash ?? "unknown",
    routeFamilyVersion: "unknown",
    benchmarkVersion: COMPETITIVE_SCHEMA_VERSION,
  };
}

// ── File scanner ──────────────────────────────────────────────────────────

interface FileResult {
  filePath: string;
  sessionId: number | null;
  commitHash: string | null;
  alreadyInstrumented: boolean;
}

function scanTrack(dir: string): FileResult[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const filePath = path.join(dir, f);
      try {
        const raw = fs.readFileSync(filePath, "utf-8");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const sessionId: number | null =
          typeof parsed.sessionId === "number" ? parsed.sessionId
          : typeof parsed.session_id === "number" ? parsed.session_id
          : null;
        const commitHash: string | null =
          typeof parsed.commit_hash === "string" ? parsed.commit_hash
          : typeof parsed.gitCommit === "string" ? parsed.gitCommit
          : null;
        const alreadyInstrumented = "benchmarkVersion" in parsed ||
          ("instrumentation" in parsed && parsed.instrumentation !== null && parsed.instrumentation !== undefined);
        return { filePath, sessionId, commitHash, alreadyInstrumented };
      } catch {
        console.warn(`  [SKIP-BAD] Cannot parse: ${f}`);
        return null;
      }
    })
    .filter((x): x is FileResult => x !== null);
}

function scanT2BResonance(dir: string): FileResult[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f.includes("resonance"))
    .map((f) => {
      const filePath = path.join(dir, f);
      try {
        const raw = fs.readFileSync(filePath, "utf-8");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if ((parsed.model as string | undefined) !== "resonance") return null;
        const sessionId: number | null =
          typeof parsed.sessionId === "number" ? parsed.sessionId : null;
        const commitHash: string | null =
          typeof parsed.commit_hash === "string" ? parsed.commit_hash : null;
        const alreadyInstrumented =
          "instrumentation" in parsed && parsed.instrumentation !== null && parsed.instrumentation !== undefined;
        return { filePath, sessionId, commitHash, alreadyInstrumented };
      } catch {
        console.warn(`  [SKIP-BAD] Cannot parse: ${f}`);
        return null;
      }
    })
    .filter((x): x is FileResult => x !== null);
}

// ── Merge helpers ─────────────────────────────────────────────────────────

/**
 * For t2a/t2d files: instrumentation fields are spread directly onto the record
 * (T2ResonanceRun extends T2InstrumentationFields).
 * Do NOT overwrite existing non-null values — only fill gaps.
 */
function mergeIntoRecord(
  record: Record<string, unknown>,
  fields: T2InstrumentationFields,
): { changed: boolean; record: Record<string, unknown> } {
  let changed = false;
  const flatFields = fields as unknown as Record<string, unknown>;
  for (const key of Object.keys(flatFields)) {
    const value = flatFields[key];
    if (!(key in record) || record[key] === null || record[key] === undefined) {
      record[key] = value;
      if (value !== null && value !== undefined) changed = true;
    }
  }
  return { changed, record };
}

/**
 * For t2b RESONANCE files: instrumentation is a nested object, but
 * routeFamily is also promoted to top-level (matches T2BRunOutput schema).
 * Do NOT overwrite if already populated.
 */
function mergeIntoT2BRecord(
  record: Record<string, unknown>,
  fields: T2InstrumentationFields,
): { changed: boolean; record: Record<string, unknown> } {
  let changed = false;
  const existing = record.instrumentation as Record<string, unknown> | null | undefined;
  if (!existing || typeof existing !== "object" || !existing.benchmarkVersion) {
    record.instrumentation = fields;
    changed = true;
  }
  // Promote routeFamily to top-level for T2BRunOutput compatibility.
  // routeFamily is always null for backfilled sessions (not in DB); this
  // ensures the field is explicitly present (null) rather than absent.
  if (!("routeFamily" in record)) {
    record.routeFamily = null;
    changed = true;
  }
  return { changed, record };
}

// ── Main ──────────────────────────────────────────────────────────────────

interface Stats {
  scanned: number;
  skipped_no_session: number;
  skipped_already_instrumented: number;
  db_miss: number;
  backfilled: number;
  unchanged: number;
  errors: number;
}

async function processFiles(
  files: FileResult[],
  mode: "spread" | "nested",
  label: string,
  stats: Stats,
): Promise<void> {
  for (const file of files) {
    stats.scanned++;
    const rel = path.relative(process.cwd(), file.filePath);

    if (file.alreadyInstrumented) {
      stats.skipped_already_instrumented++;
      continue;
    }
    if (file.sessionId === null) {
      console.log(`  [NO-SESSION] ${rel}`);
      stats.skipped_no_session++;
      continue;
    }

    const row = await querySession(file.sessionId);
    let fields: T2InstrumentationFields;
    if (!row) {
      // Session row not in DB (dev reset or cross-env mismatch). Still write
      // version fields so the file is promoted from VERSION_UNKNOWN to
      // RECOLLECTION_REQUIRED (completeness = 2/15 from routeFamily +
      // publicationState already on the record, 0% from diagnostics), which
      // the quality gate correctly classifies and does NOT halt on.
      console.log(`  [DB-MISS] ${rel} (sessionId=${file.sessionId}) — writing version fields only`);
      stats.db_miss++;
      fields = buildVersionOnlyInstrumentation(file.commitHash);
    } else {
      fields = extractInstrumentation(row, file.commitHash);
    }

    try {
      const raw = fs.readFileSync(file.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;

      const { changed, record } =
        mode === "nested"
          ? mergeIntoT2BRecord(parsed, fields)
          : mergeIntoRecord(parsed, fields);

      if (!changed) {
        stats.unchanged++;
        continue;
      }

      if (DRY_RUN) {
        console.log(`  [DRY-RUN] Would backfill: ${rel}`);
        stats.backfilled++;
      } else {
        fs.writeFileSync(file.filePath, JSON.stringify(record, null, 2));
        const nonNull = Object.values(fields).filter((v) => v !== null && v !== "unknown").length;
        console.log(`  [BACKFILL] ${rel} — ${nonNull} non-null fields recovered`);
        stats.backfilled++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  [ERROR] ${rel}: ${msg}`);
      stats.errors++;
    }
  }
}

async function main(): Promise<void> {
  console.log(`\n═══ Benchmark Instrumentation Backfill${DRY_RUN ? " [DRY-RUN]" : ""} ═══`);
  console.log(`Schema version: ${COMPETITIVE_SCHEMA_VERSION}`);
  console.log(`Track2 base: ${OUTPUT_BASE}\n`);

  const t2aFiles = scanTrack(path.join(OUTPUT_BASE, "t2a"));
  const t2bFiles = scanT2BResonance(path.join(OUTPUT_BASE, "t2b"));
  const t2dFiles = scanTrack(path.join(OUTPUT_BASE, "t2d"));

  console.log(`Files found — t2a: ${t2aFiles.length}, t2b (resonance): ${t2bFiles.length}, t2d: ${t2dFiles.length}\n`);

  const stats: Stats = {
    scanned: 0, skipped_no_session: 0, skipped_already_instrumented: 0,
    db_miss: 0, backfilled: 0, unchanged: 0, errors: 0,
  };

  console.log("── T2-A ──────────────────────────────────");
  await processFiles(t2aFiles, "spread", "t2a", stats);

  console.log("\n── T2-B (resonance only) ─────────────────");
  await processFiles(t2bFiles, "nested", "t2b", stats);

  console.log("\n── T2-D ──────────────────────────────────");
  await processFiles(t2dFiles, "spread", "t2d", stats);

  await pool.end();

  console.log("\n══ Summary ═══════════════════════════════════════════════");
  console.log(`  Scanned:                     ${stats.scanned}`);
  console.log(`  Already instrumented (skip): ${stats.skipped_already_instrumented}`);
  console.log(`  No sessionId (skip):         ${stats.skipped_no_session}`);
  console.log(`  DB miss (no row found):      ${stats.db_miss}`);
  console.log(`  Backfilled:                  ${stats.backfilled}${DRY_RUN ? " (dry-run, not written)" : ""}`);
  console.log(`  Unchanged (all filled):      ${stats.unchanged}`);
  console.log(`  Errors:                      ${stats.errors}`);

  if (stats.errors > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
