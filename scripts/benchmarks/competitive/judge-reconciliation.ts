/**
 * Task #2661 — Control Benchmark: Judge Reconciliation
 *
 * Validates that Judge A, Judge B, and consensus records form a complete,
 * consistent set for each expected SemanticQuestionKey.
 */

import { parseSemanticQuestionKey } from "./run-artifact";

export type ReconciliationIssue =
  | "missing_judge_a"
  | "missing_judge_b"
  | "missing_consensus"
  | "unexpected_key"
  | "duplicate_key"
  | "orphaned_consensus"
  | "invalid_parse"
  | "producer_exclusion_violation"
  | "metadata_mismatch";

export interface ReconciliationFinding {
  key: string;
  issue: ReconciliationIssue;
  detail: string;
}

export interface JudgeRecord {
  key: string;
  judge: "A" | "B" | "consensus";
  parsedOk: boolean;
  producerExclusionOk: boolean;
  metadataFixtureId?: string;
  metadataBaseModel?: string;
}

export interface ReconciliationResult {
  status: "ok" | "failed";
  totalExpectedKeys: number;
  totalJudgeARecords: number;
  totalJudgeBRecords: number;
  totalConsensusRecords: number;
  findings: ReconciliationFinding[];
  failureCount: number;
  summary: string;
}

/**
 * Group records by key and return a map from key → record[].
 */
function groupByKey(records: JudgeRecord[]): Map<string, JudgeRecord[]> {
  const map = new Map<string, JudgeRecord[]>();
  for (const record of records) {
    const existing = map.get(record.key);
    if (existing) {
      existing.push(record);
    } else {
      map.set(record.key, [record]);
    }
  }
  return map;
}

/**
 * Reconcile Judge A, Judge B, and consensus records against a set of
 * expected SemanticQuestionKeys.
 *
 * Rules:
 * - Every expectedKey must have exactly 1 judgeA, 1 judgeB, 1 consensus record.
 * - Duplicates → "duplicate_key"
 * - Missing → "missing_judge_a" / "missing_judge_b" / "missing_consensus"
 * - parsedOk=false → "invalid_parse"
 * - producerExclusionOk=false → "producer_exclusion_violation"
 * - metadataFixtureId !== parsed fixtureId from key → "metadata_mismatch"
 * - Records with keys NOT in expectedKeys → "unexpected_key"
 * - Consensus records where no matching judgeA AND no matching judgeB → "orphaned_consensus"
 */
export function reconcileJudgeKeys(
  expectedKeys: Set<string>,
  judgeARecords: JudgeRecord[],
  judgeBRecords: JudgeRecord[],
  consensusRecords: JudgeRecord[],
): ReconciliationResult {
  const findings: ReconciliationFinding[] = [];

  const judgeAByKey = groupByKey(judgeARecords);
  const judgeBByKey = groupByKey(judgeBRecords);
  const consensusByKey = groupByKey(consensusRecords);

  // Build the set of all keys present in judgeA and judgeB (for orphan detection)
  const judgeAKeys = new Set(judgeAByKey.keys());
  const judgeBKeys = new Set(judgeBByKey.keys());

  // ── Check unexpected keys across all record sets ──────────────────────────

  for (const key of judgeAByKey.keys()) {
    if (!expectedKeys.has(key)) {
      findings.push({
        key,
        issue: "unexpected_key",
        detail: `Judge A record has key "${key}" not in expected key set`,
      });
    }
  }

  for (const key of judgeBByKey.keys()) {
    if (!expectedKeys.has(key)) {
      findings.push({
        key,
        issue: "unexpected_key",
        detail: `Judge B record has key "${key}" not in expected key set`,
      });
    }
  }

  for (const key of consensusByKey.keys()) {
    if (!expectedKeys.has(key)) {
      findings.push({
        key,
        issue: "unexpected_key",
        detail: `Consensus record has key "${key}" not in expected key set`,
      });
    }
  }

  // ── Check orphaned consensus records ──────────────────────────────────────
  // Consensus records where key is in expectedKeys but has no matching judgeA AND no matching judgeB.

  for (const key of consensusByKey.keys()) {
    if (!expectedKeys.has(key)) continue; // already reported as unexpected_key
    const hasA = judgeAKeys.has(key);
    const hasB = judgeBKeys.has(key);
    if (!hasA && !hasB) {
      findings.push({
        key,
        issue: "orphaned_consensus",
        detail: `Consensus record for key "${key}" has no matching Judge A or Judge B record`,
      });
    }
  }

  // ── Check each expected key ───────────────────────────────────────────────

  for (const key of expectedKeys) {
    const parsed = parseSemanticQuestionKey(key);

    const aRecords = judgeAByKey.get(key) ?? [];
    const bRecords = judgeBByKey.get(key) ?? [];
    const cRecords = consensusByKey.get(key) ?? [];

    // Duplicates
    if (aRecords.length > 1) {
      findings.push({
        key,
        issue: "duplicate_key",
        detail: `Expected exactly 1 Judge A record for key "${key}", found ${aRecords.length}`,
      });
    }
    if (bRecords.length > 1) {
      findings.push({
        key,
        issue: "duplicate_key",
        detail: `Expected exactly 1 Judge B record for key "${key}", found ${bRecords.length}`,
      });
    }
    if (cRecords.length > 1) {
      findings.push({
        key,
        issue: "duplicate_key",
        detail: `Expected exactly 1 consensus record for key "${key}", found ${cRecords.length}`,
      });
    }

    // Missing
    if (aRecords.length === 0) {
      findings.push({
        key,
        issue: "missing_judge_a",
        detail: `No Judge A record found for key "${key}"`,
      });
    }
    if (bRecords.length === 0) {
      findings.push({
        key,
        issue: "missing_judge_b",
        detail: `No Judge B record found for key "${key}"`,
      });
    }
    if (cRecords.length === 0) {
      findings.push({
        key,
        issue: "missing_consensus",
        detail: `No consensus record found for key "${key}"`,
      });
    }

    // Per-record quality checks — apply to all present records
    const allRecords = [...aRecords, ...bRecords, ...cRecords];

    for (const record of allRecords) {
      if (!record.parsedOk) {
        findings.push({
          key,
          issue: "invalid_parse",
          detail: `Record for key "${key}" (judge ${record.judge}) has parsedOk=false`,
        });
      }

      if (!record.producerExclusionOk) {
        findings.push({
          key,
          issue: "producer_exclusion_violation",
          detail: `Record for key "${key}" (judge ${record.judge}) violates producer exclusion`,
        });
      }

      if (parsed && record.metadataFixtureId !== undefined) {
        if (record.metadataFixtureId !== parsed.fixtureId) {
          findings.push({
            key,
            issue: "metadata_mismatch",
            detail: `Record for key "${key}" (judge ${record.judge}) has metadataFixtureId "${record.metadataFixtureId}" but parsed fixtureId is "${parsed.fixtureId}"`,
          });
        }
      }
    }
  }

  const failureCount = findings.length;
  const status: "ok" | "failed" = failureCount === 0 ? "ok" : "failed";

  const summary =
    status === "ok"
      ? `Reconciliation passed: ${expectedKeys.size} keys × 3 judges — no issues found.`
      : `Reconciliation failed: ${failureCount} issue(s) found across ${expectedKeys.size} expected keys.`;

  return {
    status,
    totalExpectedKeys: expectedKeys.size,
    totalJudgeARecords: judgeARecords.length,
    totalJudgeBRecords: judgeBRecords.length,
    totalConsensusRecords: consensusRecords.length,
    findings,
    failureCount,
    summary,
  };
}
