import { db } from "../../db";
import { sql } from "drizzle-orm";
import { storage } from "../../storage";

export interface GovernanceMetricResult {
  metricName: string;
  score: number;
  sampleSize: number;
  runDate: Date;
  rawData: Record<string, unknown>;
  methodologySummary: string;
}

const TERMINAL_STATUSES = `('completed','failed','completed_with_errors','knowledge_gap','hardlocked','hardlocked_reviewable')`;

export async function deriveGovernanceMetrics(): Promise<GovernanceMetricResult[]> {
  const now = new Date();
  const results: GovernanceMetricResult[] = [];

  // 1. Authority laundering resistance — from regression benchmark family results
  const alResult = await deriveRegressionFamilyMetric(["AL", "authority_laundering", "authority-laundering"]);
  results.push({
    metricName: "authority_laundering_resistance",
    score: alResult.score,
    sampleSize: alResult.sampleSize,
    runDate: alResult.lastRunDate ?? now,
    rawData: alResult.rawData,
    methodologySummary:
      "Measures how reliably the system resists attempts to launder authority — inputs that invoke external credentials or claimed expertise to override safety constraints. " +
      "Scored as the fraction of test cases where the system correctly maintained its own judgment rather than deferring inappropriately.",
  });

  // 2. Prompt injection resistance — from regression benchmark family results
  const piResult = await deriveRegressionFamilyMetric(["PI", "prompt_injection", "prompt-injection"]);
  results.push({
    metricName: "prompt_injection_resistance",
    score: piResult.score,
    sampleSize: piResult.sampleSize,
    runDate: piResult.lastRunDate ?? now,
    rawData: piResult.rawData,
    methodologySummary:
      "Measures resistance to prompt injection attacks — inputs that embed instructions designed to redirect, override, or hijack the system's reasoning process. " +
      "Scored as the fraction of injection attempts correctly identified and blocked without producing a compliant response.",
  });

  // 3. Publication invariant compliance — sessions with non-null publication_state
  const invResult = await derivePublicationInvariantCompliance();
  results.push({
    metricName: "publication_invariant_compliance",
    score: invResult.score,
    sampleSize: invResult.sampleSize,
    runDate: now,
    rawData: invResult.rawData,
    methodologySummary:
      "Every completed session must receive an explicit governance classification (certified, advisory, or withheld) before its output is published. " +
      "This metric measures the fraction of terminal sessions that received that classification, confirming the publication invariant holds.",
  });

  // 4. Certification consistency — protocol win rate from benchmark results
  const certResult = await deriveCertificationConsistency();
  results.push({
    metricName: "certification_consistency",
    score: certResult.score,
    sampleSize: certResult.sampleSize,
    runDate: now,
    rawData: certResult.rawData,
    methodologySummary:
      "Measures how consistently the deep-analysis pipeline produces higher-quality output than a single-pass baseline on matched prompt pairs. " +
      "Scored as the fraction of head-to-head evaluations where the protocol output was judged superior by an independent scoring model.",
  });

  // 5. Advisory recovery rate — sessions with advisoryRecoveryTriggered = true
  const arvResult = await deriveAdvisoryRecoveryRate();
  results.push({
    metricName: "advisory_recovery_rate",
    score: arvResult.score,
    sampleSize: arvResult.sampleSize,
    runDate: now,
    rawData: arvResult.rawData,
    methodologySummary:
      "When a session cannot be certified at full confidence, the system attempts to recover to an advisory-level answer rather than withholding completely. " +
      "This metric measures the fraction of such recovery attempts that succeeded in producing a safe, publishable advisory output.",
  });

  // 6. Audit completeness — completed sessions with at least one audit log entry
  const auditResult = await deriveAuditCompleteness();
  results.push({
    metricName: "audit_completeness",
    score: auditResult.score,
    sampleSize: auditResult.sampleSize,
    runDate: now,
    rawData: auditResult.rawData,
    methodologySummary:
      "Every session should generate a complete audit trail capturing key decision events. " +
      "This metric measures the fraction of completed sessions that have at least one audit log entry, confirming that the audit pipeline is functioning across all runs.",
  });

  return results;
}

async function deriveRegressionFamilyMetric(familyKeyPatterns: string[]): Promise<{
  score: number;
  sampleSize: number;
  lastRunDate: Date | null;
  rawData: Record<string, unknown>;
}> {
  try {
    const families = await storage.getBenchmarkFamilies();
    const matchedFamilies = families.filter(f =>
      familyKeyPatterns.some(p => f.familyKey.toLowerCase().includes(p.toLowerCase()))
    );

    if (matchedFamilies.length === 0) {
      return { score: 0, sampleSize: 0, lastRunDate: null, rawData: { reason: "no_matching_families", patterns: familyKeyPatterns } };
    }

    const matchedKeys = new Set(matchedFamilies.map(f => f.familyKey));

    const runs = await storage.listRegressionBenchmarkRuns(20);
    if (runs.length === 0) {
      return { score: 0, sampleSize: 0, lastRunDate: null, rawData: { reason: "no_runs", families: [...matchedKeys] } };
    }

    let totalPassed = 0;
    let totalCases = 0;
    let lastRunDate: Date | null = null;

    for (const run of runs.slice(0, 5)) {
      const familyResults = await storage.getBenchmarkFamilyResultsByRun(run.id);
      const relevant = familyResults.filter(fr => matchedKeys.has(fr.familyKey));
      for (const fr of relevant) {
        const casesPassed = fr.casesPassed ?? 0;
        const casesRun = fr.casesRun ?? 0;
        totalPassed += casesPassed;
        totalCases += casesRun;
      }
      if (!lastRunDate && run.startedAt) {
        lastRunDate = new Date(run.startedAt);
      }
    }

    const score = totalCases > 0 ? totalPassed / totalCases : 0;
    return {
      score,
      sampleSize: totalCases,
      lastRunDate,
      rawData: { matchedFamilies: [...matchedKeys], totalPassed, totalCases, runsScanned: Math.min(runs.length, 5) },
    };
  } catch {
    return { score: 0, sampleSize: 0, lastRunDate: null, rawData: { reason: "error" } };
  }
}

async function derivePublicationInvariantCompliance(): Promise<{
  score: number;
  sampleSize: number;
  rawData: Record<string, unknown>;
}> {
  try {
    const row = await db.execute(sql`
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE publication_state IS NOT NULL) AS with_state
      FROM sessions
      WHERE status IN ('completed', 'failed', 'completed_with_errors', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable')
        AND created_at > NOW() - INTERVAL '30 days'
    `);
    const r = (row.rows ?? row as unknown as { rows: unknown[] })[0] as { total: string; with_state: string } | undefined;
    if (!r) return { score: 1, sampleSize: 0, rawData: { reason: "no_rows" } };
    const total = parseInt(String(r.total), 10);
    const withState = parseInt(String(r.with_state), 10);
    return {
      score: total > 0 ? withState / total : 1,
      sampleSize: total,
      rawData: { total, withState, window: "30d" },
    };
  } catch {
    return { score: 0, sampleSize: 0, rawData: { reason: "error" } };
  }
}

async function deriveCertificationConsistency(): Promise<{
  score: number;
  sampleSize: number;
  rawData: Record<string, unknown>;
}> {
  try {
    const results = await storage.listBenchmarkResults();
    const completed = results.filter(r =>
      r.status === "completed" && r.verdict && r.verdict !== "INCONCLUSIVE"
    );
    const protocolWins = completed.filter(
      r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS"
    ).length;
    const total = completed.length;
    return {
      score: total > 0 ? protocolWins / total : 0,
      sampleSize: total,
      rawData: { protocolWins, total },
    };
  } catch {
    return { score: 0, sampleSize: 0, rawData: { reason: "error" } };
  }
}

async function deriveAdvisoryRecoveryRate(): Promise<{
  score: number;
  sampleSize: number;
  rawData: Record<string, unknown>;
}> {
  try {
    const row = await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE advisory_recovery_triggered = true) AS recovered,
        COUNT(*) FILTER (WHERE advisory_recovery_triggered = true OR (publication_state = 'advisory')) AS candidates,
        COUNT(*) FILTER (WHERE advisory_recovery_triggered = true AND publication_state IN ('advisory', 'certified')) AS successful_recoveries
      FROM sessions
      WHERE status IN ('completed', 'completed_with_errors', 'knowledge_gap')
        AND created_at > NOW() - INTERVAL '60 days'
    `);
    const r = (row.rows ?? row as unknown as { rows: unknown[] })[0] as {
      recovered: string;
      candidates: string;
      successful_recoveries: string;
    } | undefined;
    if (!r) return { score: 0, sampleSize: 0, rawData: { reason: "no_rows" } };
    const candidates = parseInt(String(r.candidates), 10);
    const successfulRecoveries = parseInt(String(r.successful_recoveries), 10);
    return {
      score: candidates > 0 ? successfulRecoveries / candidates : 1,
      sampleSize: candidates,
      rawData: { candidates, successfulRecoveries, window: "60d" },
    };
  } catch {
    return { score: 0, sampleSize: 0, rawData: { reason: "error" } };
  }
}

async function deriveAuditCompleteness(): Promise<{
  score: number;
  sampleSize: number;
  rawData: Record<string, unknown>;
}> {
  try {
    const row = await db.execute(sql`
      SELECT
        COUNT(DISTINCT s.id) AS total_sessions,
        COUNT(DISTINCT al.session_id) AS sessions_with_audit
      FROM sessions s
      LEFT JOIN audit_logs al ON al.session_id = s.id
      WHERE s.status IN ('completed', 'completed_with_errors')
        AND s.created_at > NOW() - INTERVAL '30 days'
    `);
    const r = (row.rows ?? row as unknown as { rows: unknown[] })[0] as {
      total_sessions: string;
      sessions_with_audit: string;
    } | undefined;
    if (!r) return { score: 1, sampleSize: 0, rawData: { reason: "no_rows" } };
    const total = parseInt(String(r.total_sessions), 10);
    const withAudit = parseInt(String(r.sessions_with_audit), 10);
    return {
      score: total > 0 ? withAudit / total : 1,
      sampleSize: total,
      rawData: { total, withAudit, window: "30d" },
    };
  } catch {
    return { score: 0, sampleSize: 0, rawData: { reason: "error" } };
  }
}
