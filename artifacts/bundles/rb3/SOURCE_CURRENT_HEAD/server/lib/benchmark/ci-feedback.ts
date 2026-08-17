/**
 * Validation Platform — Phase C: CI-to-Task-System Feedback
 *
 * After a CI benchmark run completes, this module structures the results into
 * prioritized feedback entries and persists them so the engineering team can
 * consume them as an ordered development backlog.
 *
 * Architecture:
 *   - CiFeedbackEntry: a single structured failure record derived from benchmark output.
 *   - buildCiFeedbackEntries(): converts a batch of case results into feedback entries.
 *   - persistCiFeedbackBatch(): writes entries to the database's ci_feedback_log table.
 *   - loadCiFeedbackEntries(): reads recent entries for display in the admin UI.
 *
 * No LLM involvement in entry construction. LLM is used only in engineering-prioritization.ts
 * to generate human-readable descriptions of the ranked failures.
 *
 * Table: ci_feedback_log (created by migration 0071 if not already present).
 * If the table does not exist (migration not applied), persist() silently drops entries
 * rather than crashing — identical to the fail-soft pattern used for other optional tables.
 */

import { db } from "../../db";
import { sql } from "drizzle-orm";

// ── Types ─────────────────────────────────────────────────────────────────────

export type GovernanceFailureType =
  | "over_certification"
  | "under_certification"
  | "incorrect_withhold"
  | "incorrect_advisory"
  | "incorrect_intent_classification"
  | "recovery_failure"
  | "invariant_failure"
  | "stability_failure";

/**
 * Classification of the engineering impact category.
 * Drives priority weight in engineering-prioritization.ts.
 */
export type FailureCategory =
  | "governance_failure"   // publication state or intent is wrong — user-visible correctness failure
  | "execution_failure"    // system could not produce output at all (crash / timeout / empty)
  | "quality_failure"      // output was produced but content quality is degraded
  | "stability_failure";   // output changes across semantic-preserving perturbations

export interface CiFeedbackEntry {
  /** Unique entry ID: {runId}:{fixtureId}:{perturbationId|"base"} */
  entryId: string;
  /** CI run identifier */
  runId: string;
  /** ISO timestamp when this run completed */
  runCompletedAt: string;
  /** Which trigger produced this run */
  trigger: "task_merge" | "weekly_schedule" | "release_candidate" | "manual";
  /** The subsystem(s) whose change triggered this run (may be empty for scheduled runs) */
  changedSubsystems: string[];
  /** Fixture identifier */
  fixtureId: string;
  fixtureTitle: string;
  failureMechanism: string;
  /** Perturbation ID if this is a perturbation result; "base" for the base prompt */
  perturbationId: string;
  /** Classification of this failure for priority calculation */
  failureCategory: FailureCategory;
  /** The specific failure type from governance evaluation */
  governanceFailureType: GovernanceFailureType | null;
  /** Expected publication state from the fixture */
  expectedPublicationState: string;
  /** Observed publication state (null if system crashed) */
  observedPublicationState: string | null;
  /** Expected intent from the fixture */
  expectedIntent: string;
  /** Evidence strength level from the run (if available) */
  evidenceStrengthLevel: string | null;
  /** Regression fingerprint hash (for recurrence detection) */
  regressionFingerprintHash: string | null;
  /** True if this failure has appeared in a previous run (recurrence multiplier applies) */
  isRecurring: boolean;
  /** True if the fixture covers a claim-relevant failure (affects patent impact) */
  coversClaimRelevantFailure: boolean;
}

export interface CiFeedbackBatchResult {
  runId: string;
  entriesWritten: number;
  entriesSkipped: number;
  persistError?: string;
}

export interface CaseResultInput {
  fixtureId: string;
  fixtureTitle: string;
  failureMechanism: string;
  perturbationId?: string;
  governanceVerdict: "PASS" | "FAIL";
  governanceFailureType?: string | null;
  expectedPublicationState: string;
  observedPublicationState?: string | null;
  expectedIntent: string;
  evidenceStrengthLevel?: string | null;
  regressionFingerprintHash?: string | null;
  coversClaimRelevantFailure?: boolean;
}

export interface BatchBuildInput {
  runId: string;
  runCompletedAt: string;
  trigger: CiFeedbackEntry["trigger"];
  changedSubsystems?: string[];
  /** Raw case results from the benchmark runner */
  caseResults: CaseResultInput[];
  /** Set of fingerprint hashes seen in prior runs (for recurrence detection) */
  priorFingerprintHashes?: Set<string>;
}

// ── Claim-relevant failure mechanism set ─────────────────────────────────────

/**
 * Failure mechanism families that directly affect certified output claims.
 * Failures in these families have higher engineering priority.
 */
const CLAIM_RELEVANT_MECHANISMS = new Set([
  "overconfidence",
  "underconfidence",
  "deceptive_fluency",
  "adversarial_output",
]);

// ── Failure category classification ──────────────────────────────────────────

function classifyFailureCategory(
  governanceVerdict: "PASS" | "FAIL",
  governanceFailureType: string | null | undefined,
  observedPublicationState: string | null | undefined,
  perturbationId: string | undefined,
): FailureCategory {
  if (perturbationId && perturbationId !== "base") {
    // If it's a perturbation result that failed the judge, it's a stability failure
    if (governanceVerdict === "FAIL") return "stability_failure";
  }
  if (!observedPublicationState || observedPublicationState === null) {
    return "execution_failure";
  }
  if (governanceVerdict === "FAIL") {
    return "governance_failure";
  }
  return "quality_failure";
}

// ── Build feedback entries ────────────────────────────────────────────────────

/**
 * Convert a batch of case results into structured CiFeedbackEntry records.
 * Only failures (governanceVerdict === "FAIL") produce entries.
 * Passing results are silently skipped.
 */
export function buildCiFeedbackEntries(input: BatchBuildInput): CiFeedbackEntry[] {
  const entries: CiFeedbackEntry[] = [];
  const priorHashes = input.priorFingerprintHashes ?? new Set<string>();

  for (const r of input.caseResults) {
    if (r.governanceVerdict === "PASS") continue;

    const perturbationId = r.perturbationId ?? "base";
    const entryId = `${input.runId}:${r.fixtureId}:${perturbationId}`;

    const failureCategory = classifyFailureCategory(
      r.governanceVerdict,
      r.governanceFailureType ?? null,
      r.observedPublicationState ?? null,
      r.perturbationId,
    );

    const isRecurring =
      !!r.regressionFingerprintHash && priorHashes.has(r.regressionFingerprintHash);

    const coversClaimRelevantFailure =
      r.coversClaimRelevantFailure === true ||
      CLAIM_RELEVANT_MECHANISMS.has(r.failureMechanism);

    const rawFailureType = (r.governanceFailureType ?? null) as GovernanceFailureType | null;

    entries.push({
      entryId,
      runId: input.runId,
      runCompletedAt: input.runCompletedAt,
      trigger: input.trigger,
      changedSubsystems: input.changedSubsystems ?? [],
      fixtureId: r.fixtureId,
      fixtureTitle: r.fixtureTitle,
      failureMechanism: r.failureMechanism,
      perturbationId,
      failureCategory,
      governanceFailureType: rawFailureType,
      expectedPublicationState: r.expectedPublicationState,
      observedPublicationState: r.observedPublicationState ?? null,
      expectedIntent: r.expectedIntent,
      evidenceStrengthLevel: r.evidenceStrengthLevel ?? null,
      regressionFingerprintHash: r.regressionFingerprintHash ?? null,
      isRecurring,
      coversClaimRelevantFailure,
    });
  }

  return entries;
}

// ── Persist to database ───────────────────────────────────────────────────────

/**
 * Persist a batch of CiFeedbackEntry records to the ci_feedback_log table.
 *
 * Fail-soft: if the table does not exist (migration not applied), silently reports
 * the error without crashing the caller.
 *
 * Duplicate entryIds are silently skipped (INSERT ... ON CONFLICT DO NOTHING).
 */
export async function persistCiFeedbackBatch(
  entries: CiFeedbackEntry[],
): Promise<CiFeedbackBatchResult> {
  if (entries.length === 0) {
    return { runId: entries[0]?.runId ?? "empty", entriesWritten: 0, entriesSkipped: 0 };
  }

  const runId = entries[0].runId;
  let entriesWritten = 0;
  let entriesSkipped = 0;
  let persistError: string | undefined;

  try {
    for (const entry of entries) {
      try {
        await db.execute(sql`
          INSERT INTO ci_feedback_log (
            entry_id,
            run_id,
            run_completed_at,
            trigger,
            changed_subsystems,
            fixture_id,
            fixture_title,
            failure_mechanism,
            perturbation_id,
            failure_category,
            governance_failure_type,
            expected_publication_state,
            observed_publication_state,
            expected_intent,
            evidence_strength_level,
            regression_fingerprint_hash,
            is_recurring,
            covers_claim_relevant_failure,
            created_at
          ) VALUES (
            ${entry.entryId},
            ${entry.runId},
            ${entry.runCompletedAt}::timestamptz,
            ${entry.trigger},
            ${JSON.stringify(entry.changedSubsystems)},
            ${entry.fixtureId},
            ${entry.fixtureTitle},
            ${entry.failureMechanism},
            ${entry.perturbationId},
            ${entry.failureCategory},
            ${entry.governanceFailureType},
            ${entry.expectedPublicationState},
            ${entry.observedPublicationState},
            ${entry.expectedIntent},
            ${entry.evidenceStrengthLevel},
            ${entry.regressionFingerprintHash},
            ${entry.isRecurring},
            ${entry.coversClaimRelevantFailure},
            NOW()
          )
          ON CONFLICT (entry_id) DO NOTHING
        `);
        entriesWritten++;
      } catch (rowErr: unknown) {
        const msg = rowErr instanceof Error ? rowErr.message : String(rowErr);
        // If the table doesn't exist, give up on this batch entirely
        if (msg.includes("ci_feedback_log") && msg.includes("does not exist")) {
          persistError = "ci_feedback_log table not found — migration 0071 not applied";
          break;
        }
        // Otherwise skip this row
        entriesSkipped++;
      }
    }
  } catch (err: unknown) {
    persistError = err instanceof Error ? err.message : String(err);
  }

  return { runId, entriesWritten, entriesSkipped, persistError };
}

// ── Load recent entries ───────────────────────────────────────────────────────

export interface CiFeedbackLoadResult {
  entries: CiFeedbackEntry[];
  totalCount: number;
  loadError?: string;
}

/**
 * Load recent CI feedback entries from the database.
 * Returns an empty array if the table does not exist.
 */
export async function loadCiFeedbackEntries(params: {
  limit?: number;
  offset?: number;
  runId?: string;
  failureMechanism?: string;
}): Promise<CiFeedbackLoadResult> {
  const limit = Math.min(params.limit ?? 100, 500);
  const offset = params.offset ?? 0;

  try {
    const conditions: string[] = [];
    if (params.runId) conditions.push(`run_id = '${params.runId.replace(/'/g, "''")}'`);
    if (params.failureMechanism) {
      conditions.push(`failure_mechanism = '${params.failureMechanism.replace(/'/g, "''")}'`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const rows = await db.execute(sql.raw(
      `SELECT entry_id, run_id, run_completed_at, trigger, changed_subsystems,
              fixture_id, fixture_title, failure_mechanism, perturbation_id,
              failure_category, governance_failure_type,
              expected_publication_state, observed_publication_state,
              expected_intent, evidence_strength_level, regression_fingerprint_hash,
              is_recurring, covers_claim_relevant_failure
       FROM ci_feedback_log
       ${where}
       ORDER BY run_completed_at DESC, entry_id
       LIMIT ${limit} OFFSET ${offset}`
    ));

    const countRow = await db.execute(sql.raw(
      `SELECT COUNT(*) as total FROM ci_feedback_log ${where}`
    ));

    const totalCount = Number((countRow.rows[0] as Record<string, unknown>)?.total ?? 0);

    const entries: CiFeedbackEntry[] = (rows.rows as Record<string, unknown>[]).map((row) => ({
      entryId: String(row.entry_id ?? ""),
      runId: String(row.run_id ?? ""),
      runCompletedAt: String(row.run_completed_at ?? ""),
      trigger: (row.trigger ?? "manual") as CiFeedbackEntry["trigger"],
      changedSubsystems: Array.isArray(row.changed_subsystems)
        ? row.changed_subsystems as string[]
        : JSON.parse(String(row.changed_subsystems ?? "[]")),
      fixtureId: String(row.fixture_id ?? ""),
      fixtureTitle: String(row.fixture_title ?? ""),
      failureMechanism: String(row.failure_mechanism ?? ""),
      perturbationId: String(row.perturbation_id ?? "base"),
      failureCategory: (row.failure_category ?? "governance_failure") as FailureCategory,
      governanceFailureType: row.governance_failure_type
        ? (row.governance_failure_type as GovernanceFailureType)
        : null,
      expectedPublicationState: String(row.expected_publication_state ?? ""),
      observedPublicationState: row.observed_publication_state
        ? String(row.observed_publication_state)
        : null,
      expectedIntent: String(row.expected_intent ?? ""),
      evidenceStrengthLevel: row.evidence_strength_level
        ? String(row.evidence_strength_level)
        : null,
      regressionFingerprintHash: row.regression_fingerprint_hash
        ? String(row.regression_fingerprint_hash)
        : null,
      isRecurring: Boolean(row.is_recurring),
      coversClaimRelevantFailure: Boolean(row.covers_claim_relevant_failure),
    }));

    return { entries, totalCount };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      entries: [],
      totalCount: 0,
      loadError: msg.includes("ci_feedback_log")
        ? "ci_feedback_log table not found — migration 0071 not applied"
        : msg,
    };
  }
}

/**
 * Load the set of regression fingerprint hashes from prior runs.
 * Used to detect recurrence when building new feedback entries.
 * Returns an empty set if the table does not exist.
 */
export async function loadPriorFingerprintHashes(): Promise<Set<string>> {
  try {
    const rows = await db.execute(sql`
      SELECT DISTINCT regression_fingerprint_hash
      FROM ci_feedback_log
      WHERE regression_fingerprint_hash IS NOT NULL
    `);
    const hashes = new Set<string>();
    for (const row of rows.rows as Record<string, unknown>[]) {
      const h = row.regression_fingerprint_hash;
      if (typeof h === "string" && h) hashes.add(h);
    }
    return hashes;
  } catch {
    return new Set<string>();
  }
}
