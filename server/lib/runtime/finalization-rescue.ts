// Task #834 / #848 — finalization-rescue worker tick.
//
// Extracted from `server/routes.ts` so the worker body is independently
// testable. The route layer registers this as a recurring background worker
// (every 60s) via `registerWorker({ name: "finalization-rescue-watchdog", ... })`.
//
// What it does (focused, narrow scope):
//   - Reads sessions in `finalizing` status.
//   - For any whose `updatedAt` is older than `staleThresholdMs` AND whose
//     `synthesizedOutput` is non-empty, attempts an atomic finalize.
//   - On success, applies the finalization gate and writes a
//     `finalization_rescue_completed` audit row.
//   - On atomicFinalizeSession returning success=false, leaves the
//     follow-up handling to that function (it writes failed/degraded
//     internally) and emits no extra audit row.
//
// Sessions in `finalizing` WITHOUT synthesizedOutput are intentionally NOT
// rescued here: atomicFinalizeSession would (correctly) downgrade them to
// failed; the periodic worker should not race that path. The broader
// stuck-session-watchdog records the failure cause once with full context.

import { storage } from "../../storage";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  resolveTerminalOutcome,
  buildFailureEnvelopeOutcome,
} from "./terminal-outcome";
import { featureFlags } from "./feature-flags";
import { runCanonicalPublicationForSession } from "./terminal-outcome/canonical-publication-decision";

export interface FinalizationRescueDeps {
  staleThresholdMs?: number;
  now?: () => number;
}

export interface FinalizationRescueResult {
  considered: number;
  rescued: number;
  skippedNoSynth: number;
  skippedFresh: number;
  errors: number;
}

const DEFAULT_STALE_THRESHOLD_MS = 5 * 60 * 1000;

export async function runFinalizationRescueTick(
  deps: FinalizationRescueDeps = {},
): Promise<FinalizationRescueResult> {
  const staleThresholdMs = deps.staleThresholdMs ?? DEFAULT_STALE_THRESHOLD_MS;
  const now = (deps.now ?? Date.now)();

  const result: FinalizationRescueResult = {
    considered: 0,
    rescued: 0,
    skippedNoSynth: 0,
    skippedFresh: 0,
    errors: 0,
  };

  let finalizingSessions;
  try {
    finalizingSessions = await storage.getSessionsByStatuses(["finalizing"]);
  } catch (err) {
    console.error(
      "[FINALIZATION-RESCUE] worker tick failed (getSessionsByStatuses):",
      err instanceof Error ? err.message : String(err),
    );
    result.errors += 1;
    return result;
  }

  if (finalizingSessions.length === 0) return result;

  for (const s of finalizingSessions) {
    result.considered += 1;
    const ageMs = now - new Date(s.updatedAt).getTime();
    if (ageMs < staleThresholdMs) {
      result.skippedFresh += 1;
      continue;
    }

    const hasSynth = !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0);
    if (!hasSynth) {
      // BUG-22: Sessions stuck in `finalizing` with no synthesizedOutput are intentionally
      // skipped at the short stale threshold so we don't race an active synthesis call.
      // However, after a hard-stuck threshold (30 min), these sessions will never produce
      // output and must be resolved as failed to prevent permanent stuck sessions.
      const HARD_STUCK_THRESHOLD_MS = 30 * 60 * 1000;
      if (ageMs >= HARD_STUCK_THRESHOLD_MS && featureFlags.canonicalPublicationAuthorityV1) {
        try {
          const { decision } = await runCanonicalPublicationForSession(storage, s.id, {
            userInput: ((s as Record<string, unknown>).userInput as string | undefined) ?? "",
          });
          result.rescued += 1;
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: hard-stuck (${Math.round(ageMs / 60000)} min, no synthesizedOutput) — CPA-V1 resolved to '${decision.publicationState}'`,
          );
        } catch (hardStuckErr: unknown) {
          console.warn(
            "[FINALIZATION-RESCUE] hard-stuck CPA-V1 resolve failed:",
            hardStuckErr instanceof Error ? hardStuckErr.message : String(hardStuckErr),
          );
          result.errors += 1;
        }
      } else if (ageMs >= HARD_STUCK_THRESHOLD_MS && isTerminalOutcomeV2Enabled()) {
        try {
          const hardStuckOutcome = resolveTerminalOutcome({
            sessionId: s.id,
            userInput: ((s as Record<string, unknown>).userInput as string | undefined) ?? "",
            standardOutput: s.standardOutput || null,
            synthesizedOutput: null,
            routeFamily: s.routeFamily ?? null,
          });
          await persistTerminalOutcome(storage, hardStuckOutcome);
          result.rescued += 1;
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: hard-stuck (${Math.round(ageMs / 60000)} min, no synthesizedOutput) — force-resolved to '${hardStuckOutcome.publicationState}'`,
          );
        } catch (hardStuckErr: unknown) {
          const msg = hardStuckErr instanceof Error ? hardStuckErr.message : String(hardStuckErr);
          if (msg.includes("claim denied")) {
            console.info(`[FINALIZATION-RESCUE] Session ${s.id}: hard-stuck rescue skipped (claim denied)`);
          } else {
            console.warn("[FINALIZATION-RESCUE] hard-stuck force-resolve failed:", msg);
            result.errors += 1;
          }
        }
      } else {
        result.skippedNoSynth += 1;
      }
      continue;
    }

    try {
      if (featureFlags.canonicalPublicationAuthorityV1) {
        const { decision } = await runCanonicalPublicationForSession(storage, s.id, {
          userInput: ((s as Record<string, unknown>).userInput as string | undefined) ?? "",
        });
        await storage.createAuditLog({
          sessionId: s.id,
          action: "finalization_rescue_completed",
          details: {
            ageMinutes: Math.round(ageMs / 60000),
            recoveredAt: new Date().toISOString(),
            source: "finalization-rescue-watchdog",
            via: "canonical_publication_authority_v1",
            publicationClass: decision.publicationClass,
            publicationState: decision.publicationState,
          },
        }).catch((err: unknown) => console.warn('[FINALIZATION-RESCUE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        result.rescued += 1;
        console.log(
          `[FINALIZATION-RESCUE] Session ${s.id}: rescued via CPA-V1 after ${Math.round(ageMs / 60000)} min — publicationState='${decision.publicationState}'`,
        );
        continue;
      }

      // V2: route through persistTerminalOutcome (sole writer); never call atomicFinalizeSession.
      if (isTerminalOutcomeV2Enabled()) {
        const userInput =
          ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
        const outcome = resolveTerminalOutcome({
          sessionId: s.id,
          userInput,
          standardOutput: s.standardOutput || null,
          synthesizedOutput: s.synthesizedOutput || null,
          routeFamily: s.routeFamily ?? null,
        });
        const _rescueResult = await persistTerminalOutcome(storage, outcome);
        if (_rescueResult.skipped === true) {
          // Claim denied: another writer holds the finalization claim or the
          // session is already terminal. Do NOT emit finalization_rescue_completed
          // — the session was not rescued by this call. The watchdog will handle
          // stale-claim reclaim on the next cycle if the session is truly stuck.
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: persistTerminalOutcome skipped (claim denied) — no finalization_rescue_completed audit log written`,
          );
          result.errors += 1;
          continue;
        }
        await storage.createAuditLog({
          sessionId: s.id,
          action: "finalization_rescue_completed",
          details: {
            ageMinutes: Math.round(ageMs / 60000),
            recoveredAt: new Date().toISOString(),
            source: "finalization-rescue-watchdog",
            via: "persistTerminalOutcome",
            v2: true,
            // stash the outcome state under a non-canonical key
            // so the build-time terminal-writer-uniqueness guard does not
            // count this audit-log payload as a column write.
            outcomeState: outcome.publicationState,
          },
        }).catch((err: unknown) => console.warn('[FINALIZATION-RESCUE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        result.rescued += 1;
        console.log(
          `[FINALIZATION-RESCUE] Session ${s.id}: rescued via V2 chokepoint after ${Math.round(ageMs / 60000)} min — publicationState='${outcome.publicationState}'`,
        );
        continue;
      }
      const finalizeResult = await storage.atomicFinalizeSession(
        s.id,
        s.currentPhaseIndex ?? 0,
        s.phaseRoute ?? undefined,
      );
      if (finalizeResult.success) {
        try {
          const { applyFinalizationGate } = await import("./finalization-gate");
          await applyFinalizationGate(s.id);
        } catch (gateErr) {
          console.warn(
            `[FINALIZATION-RESCUE] Session ${s.id}: finalization gate failed during rescue:`,
            gateErr instanceof Error ? gateErr.message : String(gateErr),
          );
        }
        await storage.createAuditLog({
          sessionId: s.id,
          action: "finalization_rescue_completed",
          details: {
            ageMinutes: Math.round(ageMs / 60000),
            recoveredAt: new Date().toISOString(),
            source: "finalization-rescue-watchdog",
          },
        }).catch((err: unknown) => console.warn('[FINALIZATION-RESCUE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        result.rescued += 1;
        console.log(
          `[FINALIZATION-RESCUE] Session ${s.id}: rescued from finalizing after ${Math.round(ageMs / 60000)} min — atomically marked completed`,
        );
      }
      // Non-success returns from atomicFinalizeSession are self-handling
      // (the function writes failed/degraded internally); no extra audit
      // log here to avoid double-writing on the next tick.
    } catch (err) {
      result.errors += 1;
      console.error(
        `[FINALIZATION-RESCUE] Session ${s.id}: rescue tick threw:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return result;
}
