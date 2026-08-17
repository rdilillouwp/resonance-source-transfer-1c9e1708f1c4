// Task #933: Idempotent 30-day coherence backfill.
//
// For every session finalized in the last 30 days that does NOT yet carry the
// current coherence contract version stamp, recompute the coherence decision
// from the existing per-subsystem signals and persist:
//   - publication_state
//   - publication_reason_code
//   - r6_outcome_reason
//   - synth_validation_state
//   - advisory_reason  (NEW — Task #933)
//   - withhold_reason  (NEW — Task #933)
//   - adaptive_intelligence.coherenceContractVersion
//
// Idempotent: a second run is a no-op for any session already at the current
// `COHERENCE_CONTRACT_VERSION`. The lock on the canonical terminal state in
// `finalization-gate.persistCanonicalTerminalState` is honored — backfill
// writes through the same storage primitives but never mutates a tuple that
// is already locked AND consistent with the recomputed decision.
//
// Usage:
//   tsx scripts/backfill-coherence-states.ts            # dry-run
//   tsx scripts/backfill-coherence-states.ts --apply    # write changes

import { storage } from "../server/storage";
import { db } from "../server/db";
import { sessions } from "../shared/schema";
import { and, gte, sql } from "drizzle-orm";
import { resolveCoherenceWithEngineDecision } from "../server/lib/runtime/coherence-resolver";
import { COHERENCE_CONTRACT_VERSION } from "../shared/coherence-contract";

interface BackfillStats {
  scanned: number;
  alreadyCurrent: number;
  updated: number;
  unchanged: number;
  skippedNoSignals: number;
  errors: number;
}

async function backfillSession(
  sessionId: number,
  apply: boolean,
): Promise<"already_current" | "updated" | "unchanged" | "skipped" | "error"> {
  try {
    const session = await storage.getSession(sessionId);
    if (!session) return "error";

    const ai = (session.adaptiveIntelligence as Record<string, unknown>) || {};

    // Idempotency check — skip sessions already at the current contract version.
    if (ai.coherenceContractVersion === COHERENCE_CONTRACT_VERSION) {
      return "already_current";
    }

    // Reconstruct resolver inputs from existing per-subsystem signals.
    const refereeBlockingRules = (ai.refereeBlockingRules as string[] | undefined) ?? [];
    const adesBlocked = ai.adesBlocked === true || ai.isHardWithheld === true;
    const structuralFailure =
      session.finalStatus === "failed" || session.outputStatus === "failed";
    const infrastructureFailed =
      session.status === "failed" && (ai.infrastructureFailure === true);
    const synthesizedOutput = session.synthesizedOutput || null;
    const certificateFields =
      (ai.certificateRequiredFields as Record<string, unknown> | undefined) ?? null;
    const degraded = session.finalStatus === "degraded";

    // Sessions with no synthesizer output AND no signals are pre-finalization
    // skeletons; skip rather than force a withheld write.
    if (
      !synthesizedOutput &&
      !certificateFields &&
      refereeBlockingRules.length === 0 &&
      !adesBlocked &&
      !structuralFailure &&
      !infrastructureFailed &&
      !degraded
    ) {
      return "skipped";
    }

    // Task #1058: CoherenceDecision no longer carries publicationState /
    // publicationReasonCode / synthValidationState / missingCertificateFields.
    // Use the resolveCoherenceWithEngineDecision helper which returns BOTH
    // the contradiction signals (advisoryReason / withholdReason / r6Outcome)
    // and the underlying engine result (publication state tuple). This is a
    // legacy V1 backfill path — under V2 the chokepoint is the writer.
    const { coherence: decision, engine } = resolveCoherenceWithEngineDecision({
      refereeBlockingRules,
      adesBlocked,
      structuralFailure,
      infrastructureFailed,
      synthesizedOutput,
      certificateFields:
        certificateFields as Parameters<typeof resolveCoherenceWithEngineDecision>[0]["certificateFields"],
      degraded,
    });

    // No-op if the persisted record already matches the recomputed decision.
    const same =
      session.publicationState === engine.state &&
      session.publicationReasonCode === engine.reasonCode &&
      (session as { advisoryReason?: string | null }).advisoryReason === decision.advisoryReason &&
      (session as { withholdReason?: string | null }).withholdReason === decision.withholdReason &&
      session.r6OutcomeReason === decision.r6OutcomeReason &&
      session.synthValidationState === engine.synthValidationState;

    if (same) {
      // Still stamp the contract version so the next run short-circuits.
      if (apply) {
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          coherenceContractVersion: COHERENCE_CONTRACT_VERSION,
          coherenceBackfilledAt: new Date().toISOString(),
        });
      }
      return "unchanged";
    }

    if (apply) {
      // Persist via the dedicated columns updater + the AI envelope mirror.
      await storage.updateSessionPublicationState(sessionId, {
        publicationState: engine.state,
        publicationReasonCode: engine.reasonCode,
        r6OutcomeReason: decision.r6OutcomeReason,
        synthValidationState: engine.synthValidationState,
        advisoryReason: decision.advisoryReason,
        withholdReason: decision.withholdReason,
      });
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        publicationState: engine.state,
        publicationReasonCode: engine.reasonCode,
        r6OutcomeReason: decision.r6OutcomeReason,
        synthValidationState: engine.synthValidationState,
        advisoryReason: decision.advisoryReason,
        withholdReason: decision.withholdReason,
        coherenceContractVersion: COHERENCE_CONTRACT_VERSION,
        coherenceBackfilledAt: new Date().toISOString(),
      });
    }
    return "updated";
  } catch (e) {
    console.error(`[backfill] session ${sessionId}:`, (e as Error).message);
    return "error";
  }
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  console.log(
    `[backfill-coherence] mode=${apply ? "APPLY" : "DRY-RUN"} cutoff=${cutoff.toISOString()} version=${COHERENCE_CONTRACT_VERSION}`,
  );

  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        gte(sessions.createdAt, cutoff),
        sql`${sessions.status} IN ('completed','completed_with_errors','failed','hardlocked','hardlocked_reviewable')`,
      ),
    );

  const stats: BackfillStats = {
    scanned: rows.length,
    alreadyCurrent: 0,
    updated: 0,
    unchanged: 0,
    skippedNoSignals: 0,
    errors: 0,
  };

  for (const row of rows) {
    const r = await backfillSession(row.id, apply);
    if (r === "already_current") stats.alreadyCurrent++;
    else if (r === "updated") stats.updated++;
    else if (r === "unchanged") stats.unchanged++;
    else if (r === "skipped") stats.skippedNoSignals++;
    else stats.errors++;
  }

  console.log(`[backfill-coherence] done: ${JSON.stringify(stats, null, 2)}`);
}

if (process.argv[1] && process.argv[1].endsWith("backfill-coherence-states.ts")) {
  main().then(() => process.exit(0)).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

export { backfillSession };
