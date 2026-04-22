// Task #966 — Background evaluator for falsifiability records.
//
// Honesty contract:
//   - Never fabricates data. Never assumes outcomes.
//   - Uses ONLY data already available to the system (the run row itself,
//     subsequent runs by the same invite code / account, persisted audit
//     evidence).
//   - When evidence is insufficient, the record resolves to INCONCLUSIVE
//     with a short, honest `evaluation_notes`.
//   - Records with NULL `evaluation_due_at` whose `created_at` is older
//     than the configured grace window resolve to INCONCLUSIVE with a
//     "timeframe not parseable" note.
//
// The evaluator is intentionally CONSERVATIVE: in this implementation it
// resolves every due record to INCONCLUSIVE with a precise reason. As real
// signal sources (re-runs that bear on the same condition, persisted
// outcome feedback, follow-up sessions explicitly tagged to the same
// conclusion) are wired in by future work, those branches replace the
// generic INCONCLUSIVE outcome with a HELD or FALSIFIED one. Until then,
// honest INCONCLUSIVE is the only defensible default.

import { storage } from "../../storage";
import type { FalsifiabilityRecord, FalsifiabilityRecordStatus } from "@shared/schema";
import { recordResolvedRunForCalibration } from "../runtime/calibration/profile-updater";

export interface EvaluatorTickDeps {
  /** Configurable grace window for unparseable-timeframe rows. Default 30 days. */
  unparseableGraceMs?: number;
  now?: () => number;
  /** Cap on records processed per tick — keeps DB load bounded. */
  batchLimit?: number;
}

export interface EvaluatorTickResult {
  considered: number;
  resolvedHeld: number;
  resolvedFalsified: number;
  resolvedInconclusive: number;
  errors: number;
}

export interface ResolvedOutcome {
  status: FalsifiabilityRecordStatus;
  notes: string;
}

/**
 * Pure resolver — exported so unit tests can pin the honest-default
 * behavior without a database. Returns the outcome the worker would write
 * for a single record at the given evaluation time.
 */
export function resolveRecord(
  record: Pick<FalsifiabilityRecord, "id" | "evaluationDueAt" | "createdAt">,
  now: Date,
  unparseableGraceMs: number,
): ResolvedOutcome | null {
  // No due date → wait for grace window before resolving INCONCLUSIVE.
  if (record.evaluationDueAt === null) {
    const ageMs = now.getTime() - new Date(record.createdAt).getTime();
    if (ageMs < unparseableGraceMs) return null;
    return {
      status: "INCONCLUSIVE",
      notes: "timeframe not parseable; resolved INCONCLUSIVE after grace window",
    };
  }
  // Due date set → only resolve once the date has actually passed.
  if (new Date(record.evaluationDueAt).getTime() > now.getTime()) {
    return null;
  }
  // Honest default: no signal source in the system claims to confirm or
  // refute this condition. We resolve INCONCLUSIVE with a precise note
  // rather than fabricate HELD/FALSIFIED.
  return {
    status: "INCONCLUSIVE",
    notes: "no internal evidence available to confirm or refute the condition",
  };
}

const DEFAULT_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_BATCH_LIMIT = 200;

export async function runFalsifiabilityEvaluatorTick(
  deps: EvaluatorTickDeps = {},
): Promise<EvaluatorTickResult> {
  const grace = deps.unparseableGraceMs ?? DEFAULT_GRACE_MS;
  const limit = deps.batchLimit ?? DEFAULT_BATCH_LIMIT;
  const now = new Date((deps.now ?? Date.now)());

  const out: EvaluatorTickResult = {
    considered: 0,
    resolvedHeld: 0,
    resolvedFalsified: 0,
    resolvedInconclusive: 0,
    errors: 0,
  };

  let pending: FalsifiabilityRecord[];
  try {
    pending = await storage.findPendingFalsifiabilityRecords(now, limit, grace);
  } catch (err) {
    out.errors += 1;
    console.error("[FALSIFIABILITY-EVALUATOR] findPendingFalsifiabilityRecords failed:",
      err instanceof Error ? err.message : String(err));
    return out;
  }

  for (const record of pending) {
    out.considered += 1;
    const outcome = resolveRecord(record, now, grace);
    if (!outcome) continue;
    try {
      await storage.updateFalsifiabilityRecordStatus(record.id, outcome.status, outcome.notes, now);
      if (outcome.status === "HELD") out.resolvedHeld += 1;
      else if (outcome.status === "FALSIFIED") out.resolvedFalsified += 1;
      else if (outcome.status === "INCONCLUSIVE") out.resolvedInconclusive += 1;
      // Task #967: feed the resolved outcome into the calibration profile.
      // Best-effort; failures inside the updater are logged & swallowed so
      // they cannot block the evaluator's own progress.
      await recordResolvedRunForCalibration(record, outcome.status);
    } catch (err) {
      out.errors += 1;
      console.error(`[FALSIFIABILITY-EVALUATOR] update failed for record ${record.id}:`,
        err instanceof Error ? err.message : String(err));
    }
  }

  return out;
}
