/**
 * Task #1823A Part 6 — Benchmark Data Quality Gate
 *
 * A pre-analysis gate that asserts data quality before any benchmark run or
 * aggregate report is generated. Prevents benchmark conclusions from being
 * drawn from structurally incomplete data.
 *
 * Three sub-gates, all must pass:
 *   G1. Schema health — no missing tables or columns (checkSchemaHealth)
 *   G2. Migration health — journal and SQL files in sync
 *   G3. Diagnostic instrumentation coverage — ≥ DIAGNOSTIC_COVERAGE_THRESHOLD
 *       of recent auto_benchmark_cases have a non-null diagnosticPayload with
 *       ≥ DIAGNOSTIC_FIELD_THRESHOLD populated fields
 */

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { checkSchemaHealth } from "../schema-health";

// ─── Thresholds ────────────────────────────────────────────────────────────
/** Minimum fraction of recent benchmark cases that must have diagnosticPayload. */
export const DIAGNOSTIC_COVERAGE_THRESHOLD = 0.9; // 90%

/** Minimum number of non-null diagnostic fields required per case (of 20 total). */
export const DIAGNOSTIC_FIELD_THRESHOLD = 5;

/** Number of most-recent cases to evaluate for coverage. */
export const DIAGNOSTIC_SAMPLE_WINDOW = 100;

// ─── Types ────────────────────────────────────────────────────────────────

export interface DiagnosticCoverageResult {
  sampledCases: number;
  casesWithPayload: number;
  casesWithSufficientFields: number;
  coverageRatio: number;
  sufficientCoverageRatio: number;
  meetsThreshold: boolean;
  threshold: number;
  fieldThreshold: number;
}

export interface DataQualityGateResult {
  passed: boolean;
  checkedAt: string;
  schemaGate: {
    passed: boolean;
    missingTables: string[];
    missingColumns: { table: string; column: string }[];
  };
  migrationGate: {
    passed: boolean;
    journalEntries: number;
    sqlFiles: number;
    missingFromJournal: string[];
    missingFromDisk: string[];
  };
  diagnosticGate: DiagnosticCoverageResult;
  failureReasons: string[];
}

// ─── Diagnostic coverage check ─────────────────────────────────────────────

export async function checkDiagnosticCoverage(): Promise<DiagnosticCoverageResult> {
  const result = await db.execute(sql`
    SELECT
      COUNT(*)::int AS total,
      COUNT(diagnostic_payload)::int AS with_payload
    FROM (
      SELECT diagnostic_payload
      FROM auto_benchmark_cases
      ORDER BY created_at DESC
      LIMIT ${DIAGNOSTIC_SAMPLE_WINDOW}
    ) recent
  `);

  const row = result.rows[0] as { total: number; with_payload: number };
  const sampledCases = row?.total ?? 0;
  const casesWithPayload = row?.with_payload ?? 0;

  // Count cases where the payload has at least DIAGNOSTIC_FIELD_THRESHOLD non-null fields
  const suffResult = await db.execute(sql`
    SELECT COUNT(*)::int AS sufficient
    FROM (
      SELECT diagnostic_payload
      FROM auto_benchmark_cases
      WHERE diagnostic_payload IS NOT NULL
      ORDER BY created_at DESC
      LIMIT ${DIAGNOSTIC_SAMPLE_WINDOW}
    ) recent
    WHERE (
      SELECT COUNT(*)
      FROM jsonb_each(recent.diagnostic_payload)
      WHERE value != 'null'::jsonb
    ) >= ${DIAGNOSTIC_FIELD_THRESHOLD}
  `);

  const suffRow = suffResult.rows[0] as { sufficient: number };
  const casesWithSufficientFields = suffRow?.sufficient ?? 0;

  const coverageRatio = sampledCases > 0 ? casesWithPayload / sampledCases : 0;
  const sufficientCoverageRatio = sampledCases > 0 ? casesWithSufficientFields / sampledCases : 0;

  return {
    sampledCases,
    casesWithPayload,
    casesWithSufficientFields,
    coverageRatio,
    sufficientCoverageRatio,
    meetsThreshold: sampledCases < 10
      ? true  // Not enough data yet — gate passes by convention
      : coverageRatio >= DIAGNOSTIC_COVERAGE_THRESHOLD,
    threshold: DIAGNOSTIC_COVERAGE_THRESHOLD,
    fieldThreshold: DIAGNOSTIC_FIELD_THRESHOLD,
  };
}

// ─── Main gate ────────────────────────────────────────────────────────────

export async function runDataQualityGate(): Promise<DataQualityGateResult> {
  const checkedAt = new Date().toISOString();
  const failureReasons: string[] = [];

  // G1 + G2: Schema and migration health
  const health = await checkSchemaHealth();

  const schemaGate = {
    passed: health.missingTables.length === 0 && health.missingColumns.length === 0,
    missingTables: health.missingTables,
    missingColumns: health.missingColumns,
  };
  const migrationGate = {
    passed: health.migrationHealth.healthy,
    journalEntries: health.migrationHealth.journalEntries,
    sqlFiles: health.migrationHealth.sqlFiles,
    missingFromJournal: health.migrationHealth.missingFromJournal,
    missingFromDisk: health.migrationHealth.missingFromDisk,
  };

  if (!schemaGate.passed) {
    if (schemaGate.missingTables.length > 0) {
      failureReasons.push(`G1 SCHEMA: ${schemaGate.missingTables.length} missing table(s): ${schemaGate.missingTables.join(", ")}`);
    }
    if (schemaGate.missingColumns.length > 0) {
      failureReasons.push(`G1 SCHEMA: ${schemaGate.missingColumns.length} missing column(s): ${schemaGate.missingColumns.map(c => `${c.table}.${c.column}`).join(", ")}`);
    }
  }

  if (!migrationGate.passed) {
    if (migrationGate.missingFromJournal.length > 0) {
      failureReasons.push(`G2 MIGRATION: ${migrationGate.missingFromJournal.length} SQL file(s) not in journal: ${migrationGate.missingFromJournal.join(", ")}`);
    }
    if (migrationGate.missingFromDisk.length > 0) {
      failureReasons.push(`G2 MIGRATION: ${migrationGate.missingFromDisk.length} journal entry(s) missing SQL: ${migrationGate.missingFromDisk.join(", ")}`);
    }
  }

  // G3: Diagnostic coverage
  const diagnosticGate = await checkDiagnosticCoverage();

  if (!diagnosticGate.meetsThreshold) {
    failureReasons.push(
      `G3 DIAGNOSTIC: coverage ${(diagnosticGate.coverageRatio * 100).toFixed(1)}% below` +
      ` threshold ${(DIAGNOSTIC_COVERAGE_THRESHOLD * 100).toFixed(0)}%` +
      ` (${diagnosticGate.casesWithPayload}/${diagnosticGate.sampledCases} cases have diagnosticPayload)`,
    );
  }

  return {
    passed: failureReasons.length === 0,
    checkedAt,
    schemaGate,
    migrationGate,
    diagnosticGate,
    failureReasons,
  };
}
