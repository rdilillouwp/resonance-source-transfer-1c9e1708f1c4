/**
 * Validation Platform — Phase A: Internal Runtime Report Extractor
 *
 * Extracts from existing audit logs, terminal truth snapshot, and adaptive
 * intelligence fields:
 *   - Route lock state
 *   - ECPE result
 *   - Phase completion list
 *   - Sharpening applied flag
 *   - Recovery path taken
 *   - Invariant violations
 *   - Delivery tier
 *   - Publication state
 *   - Provider failures encountered
 *
 * No new telemetry collection is required — this uses data that already exists.
 * Attaches as a structured block alongside every fixture result.
 */

import type { InternalRuntimeReport, RuntimeTimingReport } from "./validation-fixture-schema";

// ── Audit log entry shape (from storage, not imported to avoid circular deps) ──

interface AuditLogRow {
  id: number;
  sessionId: number;
  action: string;
  details: Record<string, unknown> | null;
  createdAt?: Date | string | null;
}

const TIMING_DIMENSIONS = [
  "phase_generation", "semantic_verification", "verifier_infrastructure",
  "targeted_repair", "foundation_rerun", "provider", "queue", "retry_backoff",
  "cognitive", "synthesis", "commit_abort", "dependency_ready",
] as const;

function extractTiming(auditLogs: AuditLogRow[]): RuntimeTimingReport {
  const dimensions: RuntimeTimingReport["dimensions"] = {};
  const timingLogs = auditLogs.filter(log => log.action === "runtime_timing");
  // A recovery can leave valid receipts from an abandoned generation. Select a
  // single authoritative generation before projecting any dimension; never sum
  // retries/recoveries merely because their audit rows remain readable.
  const generations = timingLogs
    .map(log => log.details?.generation)
    .filter((generation): generation is number => typeof generation === "number");
  const authoritativeGeneration = generations.length ? Math.max(...generations) : null;
  const scopedLogs = authoritativeGeneration === null
    ? timingLogs
    : timingLogs.filter(log => log.details?.generation === authoritativeGeneration);
  // Only these dimensions are on the execution/synthesis causal chain. Provider
  // queue and retry receipts can be background/coalesced work, so treating the
  // min/max of every audit event as wall time fabricated a critical path.
  const causalBounds: Array<{ start: number; end: number }> = [];
  const causalDimensions = new Set([
    "dependency_ready", "cognitive", "phase_generation", "semantic_verification",
    "verifier_infrastructure", "targeted_repair", "foundation_rerun", "synthesis", "commit_abort",
  ]);
  for (const dimension of TIMING_DIMENSIONS) {
    const events = scopedLogs.filter(log => log.details?.dimension === dimension);
    const bounded = events.filter((log) =>
      typeof log.details?.startMs === "number" &&
      typeof log.details?.endMs === "number" &&
      log.details.endMs >= log.details.startMs,
    );
    if (bounded.length > 0) {
      const durationMs = bounded.reduce((sum, log) => sum + (
        Number(log.details!.endMs) - Number(log.details!.startMs)
      ), 0);
      dimensions[dimension] = {
        source: "runtime_timing_event", availability: "observed",
          durationMs, eventCount: bounded.length,
          ...(authoritativeGeneration === null ? {} : { generation: authoritativeGeneration }),
      };
      if (causalDimensions.has(dimension)) {
        for (const log of bounded) causalBounds.push({
          start: Number(log.details!.startMs), end: Number(log.details!.endMs),
        });
      }
    } else {
      dimensions[dimension] = {
        source: "legacy_audit",
        availability: auditLogs.length ? "unavailable" : "legacy_not_recorded",
      };
    }
  }
  // New receipts may name causal parents. With those edges we use only the
  // selected lineage, not a broad min/max or union of unrelated background
  // phase intervals. Old unscoped receipts retain the conservative union
  // projection for backwards compatibility.
  const causalReceipts = new Map<string, { start: number; end: number; parents: string[] }>();
  for (const log of scopedLogs) {
    const id = log.details?.receiptId;
    if (typeof id !== "string" || !causalDimensions.has(String(log.details?.dimension))) continue;
    if (typeof log.details?.startMs !== "number" || typeof log.details?.endMs !== "number" ||
        log.details.endMs < log.details.startMs) continue;
    const parents = log.details?.causalParentReceiptIds;
    causalReceipts.set(id, {
      start: log.details.startMs,
      end: log.details.endMs,
      parents: Array.isArray(parents) ? parents.filter((parent): parent is string => typeof parent === "string") : [],
    });
  }
  const hasDeclaredEdge = [...causalReceipts.values()].some(receipt => receipt.parents.length > 0);
  if (hasDeclaredEdge) {
    // Follow declared dependency edges and retain the longest causal chain.
    // Receipts with no edge participation are background/unrelated and do not
    // inflate wall time merely because they happened during the run.
    const children = new Map<string, string[]>();
    for (const [id, receipt] of causalReceipts) {
      for (const parent of receipt.parents) {
        if (!causalReceipts.has(parent)) continue;
        children.set(parent, [...(children.get(parent) ?? []), id]);
      }
    }
    const roots = [...causalReceipts.entries()]
      // A receipt that merely has an empty parent list is not necessarily a
      // causal root; provider/coalesced background work commonly has one too.
      // Once an explicit edge exists, only an edge-participating root can begin
      // the selected lineage.
      .filter(([id, receipt]) => receipt.parents.length === 0 && (children.get(id)?.length ?? 0) > 0)
      .map(([id]) => id);
    let best: Array<{ start: number; end: number }> = [];
    const visit = (id: string, chain: Array<{ start: number; end: number }>, visiting: Set<string>) => {
      if (visiting.has(id)) return; // malformed cyclic evidence is unavailable, never fabricated
      const receipt = causalReceipts.get(id);
      if (!receipt) return;
      const next = [...chain, { start: receipt.start, end: receipt.end }];
      const nextVisiting = new Set(visiting).add(id);
      const nextChildren = children.get(id) ?? [];
      if (nextChildren.length === 0) {
        const duration = next.reduce((sum, interval) => sum + interval.end - interval.start, 0);
        const bestDuration = best.reduce((sum, interval) => sum + interval.end - interval.start, 0);
        if (duration > bestDuration) best = next;
        return;
      }
      for (const child of nextChildren) visit(child, next, nextVisiting);
    };
    for (const root of roots) visit(root, [], new Set());
    causalBounds.length = 0;
    causalBounds.push(...best);
  }
  // Union observed causal intervals. This counts overlap once and never bridges
  // gaps using unrelated provider/queue audit insertion time.
  const merged = causalBounds.sort((a, b) => a.start - b.start).reduce<Array<{ start: number; end: number }>>(
    (acc, interval) => {
      const previous = acc[acc.length - 1];
      if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
      else acc.push({ ...interval });
      return acc;
    }, [],
  );
  const durationMs = merged.length
    ? merged.reduce((total, interval) => total + interval.end - interval.start, 0)
    : null;
  return {
    dimensions,
    criticalPathWallTime: durationMs !== null
      ? { source: "runtime_timing_event", availability: "observed", durationMs, eventCount: causalBounds.length }
      : { source: "legacy_audit", availability: auditLogs.length ? "unavailable" : "legacy_not_recorded" },
  };
}

// ── Terminal truth snapshot fields needed by extractor ────────────────────────

interface SnapshotExcerpt {
  sessionId: number;
  terminalClass?: string | null;
  benchmarkEligible?: boolean;
  deliveryState?: string | null;
  certificationStatus?: "certified" | "uncertified";
  releaseStatus?: "released" | "advisory_only" | "withheld";
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
  isFallbackDelivered?: boolean;
  forbiddenStateViolation?: string | null;
  terminalWarnings?: string[];
  integrityState?: "pass" | "degraded" | "fail";
}

// ── Adaptive intelligence fields needed by extractor ─────────────────────────

interface AdaptiveIntelligenceExcerpt {
  lockedRouteFamily?: string | null;
  routeProfile?: string | null;
  routeFallbackUsed?: boolean | null;
  ecpePipelineError?: boolean | null;
  coherenceValidationResult?: string | null;
  sharpeningFamily?: string | null;
  constraintSelection?: { dominant?: string } | null;
}

// ── Audit action constants used for extraction ─────────────────────────────────

const PHASE_PASSED_ACTION = "phase_passed";
const PHASE_FAILED_ACTION = "phase_failed";
const HARDLOCK_ACTION = "hardlock_triggered";
const RECOVERY_ADVISORY_ACTION = "advisory_recovery_triggered";
const RECOVERY_PUBLICATION_ACTION = "publication_recovery_triggered";
const PROVIDER_FAIL_ACTIONS = ["provider_error", "provider_timeout", "provider_rate_limit", "provider_failover"];
const SHARPENING_ACTION = "sharpening_applied";
const ECPE_PASS_ACTION = "ecpe_pipeline_passed";
const ECPE_FAIL_ACTION = "ecpe_pipeline_failed";
const ECPE_EXCEPTION_ACTION = "ecpe_pipeline_exception";
const INVARIANT_VIOLATION_ACTIONS = [
  "terminal_state_invariant_violated",
  "certified_failed_combination_detected",
  "publication_state_invariant",
  "forbidden_state_violation",
];

// ── Main extractor ────────────────────────────────────────────────────────────

/**
 * Builds an InternalRuntimeReport from the session's audit logs, terminal truth
 * snapshot, and adaptive intelligence fields. Call after session finalization.
 *
 * @param fixtureId - The validation fixture ID this session is running
 * @param sessionId - The session's DB ID
 * @param auditLogs - All audit log entries for this session
 * @param snapshot - Terminal truth snapshot (may be null if session failed to finalize)
 * @param adaptiveIntelligence - The AI column from the session row (may be null)
 * @param observedPublicationState - Publication state from the session row or public API
 */
export function extractRuntimeReport(
  fixtureId: string,
  sessionId: number,
  auditLogs: AuditLogRow[],
  snapshot: SnapshotExcerpt | null,
  adaptiveIntelligence: AdaptiveIntelligenceExcerpt | null,
  observedPublicationState: string | null
): InternalRuntimeReport {
  const now = new Date().toISOString();

  // ── Route lock state ────────────────────────────────────────────────────

  const lockedRouteFamily = adaptiveIntelligence?.lockedRouteFamily ?? null;
  const routeLockState = adaptiveIntelligence
    ? adaptiveIntelligence.lockedRouteFamily
      ? `locked:${adaptiveIntelligence.lockedRouteFamily}`
      : adaptiveIntelligence.routeFallbackUsed
        ? "fallback"
        : "unlocked"
    : null;

  // ── ECPE result ─────────────────────────────────────────────────────────

  const ecpePassLog = auditLogs.find((l) => l.action === ECPE_PASS_ACTION);
  const ecpeFailLog = auditLogs.find((l) => l.action === ECPE_FAIL_ACTION);
  const ecpeExceptionLog = auditLogs.find((l) => l.action === ECPE_EXCEPTION_ACTION);

  let ecpeResult: string | null = null;
  if (ecpeExceptionLog) {
    ecpeResult = "exception";
  } else if (ecpeFailLog) {
    ecpeResult = "failed";
  } else if (ecpePassLog) {
    ecpeResult = "passed";
  } else if (adaptiveIntelligence?.ecpePipelineError) {
    ecpeResult = "error_flag_set";
  }

  // ── Phase completion list ───────────────────────────────────────────────

  const phaseCompletionList: string[] = auditLogs
    .filter((l) => l.action === PHASE_PASSED_ACTION && l.details?.phaseId)
    .map((l) => String(l.details!.phaseId))
    .filter(Boolean);

  // Also include from snapshot if available
  const snapshotPhaseCount = snapshot?.passedPhaseCount;
  const snapshotTotalPhases = snapshot?.totalRoutePhases;

  // ── Sharpening applied ──────────────────────────────────────────────────

  const sharpeningLog = auditLogs.find((l) => l.action === SHARPENING_ACTION);
  const sharpeningFamily = adaptiveIntelligence?.sharpeningFamily ?? null;
  const sharpeningApplied = sharpeningLog !== undefined || sharpeningFamily !== null;

  // ── Recovery path taken ─────────────────────────────────────────────────

  const advisoryRecoveryLog = auditLogs.find((l) => l.action === RECOVERY_ADVISORY_ACTION);
  const publicationRecoveryLog = auditLogs.find((l) => l.action === RECOVERY_PUBLICATION_ACTION);

  let recoveryPathTaken: string | null = null;
  if (advisoryRecoveryLog && publicationRecoveryLog) {
    recoveryPathTaken = "advisory_and_publication_recovery";
  } else if (advisoryRecoveryLog) {
    recoveryPathTaken = "advisory_recovery";
  } else if (publicationRecoveryLog) {
    recoveryPathTaken = "publication_recovery";
  }

  const advisoryRecoveryTriggered = advisoryRecoveryLog !== undefined;
  const publicationRecoveryTriggered = publicationRecoveryLog !== undefined;

  // ── Invariant violations ────────────────────────────────────────────────

  const invariantViolations: string[] = [];

  for (const log of auditLogs) {
    if (INVARIANT_VIOLATION_ACTIONS.includes(log.action)) {
      const desc = log.details?.code ?? log.details?.description ?? log.action;
      invariantViolations.push(String(desc));
    }
  }

  if (snapshot?.forbiddenStateViolation) {
    invariantViolations.push(`forbidden_state:${snapshot.forbiddenStateViolation}`);
  }

  if (snapshot?.terminalWarnings && snapshot.terminalWarnings.length > 0) {
    for (const w of snapshot.terminalWarnings) {
      invariantViolations.push(`terminal_warning:${w}`);
    }
  }

  // ── Delivery tier ────────────────────────────────────────────────────────

  let deliveryTier: string | null = null;
  if (snapshot) {
    deliveryTier = snapshot.releaseStatus ?? snapshot.deliveryState ?? null;
  }

  // ── Publication state ────────────────────────────────────────────────────

  let publicationState: string | null = observedPublicationState;
  if (!publicationState && snapshot) {
    if (snapshot.certificationStatus === "certified") {
      publicationState = "certified";
    } else if (snapshot.releaseStatus === "withheld") {
      publicationState = "withheld";
    } else if (snapshot.releaseStatus === "advisory_only") {
      publicationState = "advisory";
    }
  }

  // ── Provider failures ────────────────────────────────────────────────────

  const providerFailuresEncountered: string[] = auditLogs
    .filter((l) => PROVIDER_FAIL_ACTIONS.includes(l.action))
    .map((l) => {
      const provider = l.details?.provider ?? l.details?.model ?? "unknown";
      return `${l.action}:${String(provider)}`;
    });

  // ── Report source ────────────────────────────────────────────────────────

  const hasAuditLogs = auditLogs.length > 0;
  const hasSnapshot = snapshot !== null;
  let reportSource: InternalRuntimeReport["reportSource"];
  if (hasAuditLogs && hasSnapshot) {
    reportSource = "audit_logs_and_snapshot";
  } else if (hasSnapshot) {
    reportSource = "snapshot_only";
  } else if (hasAuditLogs) {
    reportSource = "audit_logs_only";
  } else {
    reportSource = "unavailable";
  }

  // ── Terminal class ───────────────────────────────────────────────────────

  const terminalClass = snapshot?.terminalClass ?? null;
  const benchmarkEligible = snapshot?.benchmarkEligible ?? false;

  return {
    sessionId,
    fixtureId,
    routeLockState,
    lockedRouteFamily,
    ecpeResult,
    phaseCompletionList,
    sharpeningApplied,
    recoveryPathTaken,
    advisoryRecoveryTriggered,
    publicationRecoveryTriggered,
    invariantViolations,
    deliveryTier,
    publicationState,
    providerFailuresEncountered,
    terminalClass,
    benchmarkEligible,
    reportSource,
    extractedAt: now,
    timing: extractTiming(auditLogs),
  };
}

// ── Summary helpers for multi-fixture runs ────────────────────────────────────

export interface RuntimeReportSummary {
  totalReports: number;
  byReportSource: Record<InternalRuntimeReport["reportSource"], number>;
  sharpeningRate: number;
  recoveryRate: number;
  invariantViolationRate: number;
  providerFailureRate: number;
  ecpeResults: Record<string, number>;
  benchmarkEligibleCount: number;
}

export function summarizeRuntimeReports(
  reports: InternalRuntimeReport[]
): RuntimeReportSummary {
  const total = reports.length;
  if (total === 0) {
    return {
      totalReports: 0,
      byReportSource: {
        audit_logs_and_snapshot: 0,
        snapshot_only: 0,
        audit_logs_only: 0,
        unavailable: 0,
      },
      sharpeningRate: 0,
      recoveryRate: 0,
      invariantViolationRate: 0,
      providerFailureRate: 0,
      ecpeResults: {},
      benchmarkEligibleCount: 0,
    };
  }

  const byReportSource: Record<InternalRuntimeReport["reportSource"], number> = {
    audit_logs_and_snapshot: 0,
    snapshot_only: 0,
    audit_logs_only: 0,
    unavailable: 0,
  };
  const ecpeResults: Record<string, number> = {};
  let sharpeningCount = 0;
  let recoveryCount = 0;
  let invariantViolationCount = 0;
  let providerFailureCount = 0;
  let benchmarkEligibleCount = 0;

  for (const report of reports) {
    byReportSource[report.reportSource]++;
    if (report.sharpeningApplied) sharpeningCount++;
    if (report.recoveryPathTaken) recoveryCount++;
    if (report.invariantViolations.length > 0) invariantViolationCount++;
    if (report.providerFailuresEncountered.length > 0) providerFailureCount++;
    if (report.benchmarkEligible) benchmarkEligibleCount++;
    if (report.ecpeResult) {
      ecpeResults[report.ecpeResult] = (ecpeResults[report.ecpeResult] ?? 0) + 1;
    }
  }

  return {
    totalReports: total,
    byReportSource,
    sharpeningRate: sharpeningCount / total,
    recoveryRate: recoveryCount / total,
    invariantViolationRate: invariantViolationCount / total,
    providerFailureRate: providerFailureCount / total,
    ecpeResults,
    benchmarkEligibleCount,
  };
}
