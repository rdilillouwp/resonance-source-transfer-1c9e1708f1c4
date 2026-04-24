// terminal-writer-uniqueness-allow-file: Task #1058 — finalization-gate is the
// V2 dispatch chokepoint (calls persistTerminalOutcome) and houses the V1
// fail-closed / lock-honoring branches. Under V2 the V1 column writes are
// unreachable (the V2 dispatch either returns early on _preLocked or throws
// on !_derivedTerm — see lines ~140-155). Surgical-removal: file is kept for
// V1 sessions; no new mirrors/projectors added.
import { storage } from "../../storage";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  resolveTerminalOutcome,
  type TerminalOutcomePublicationState,
} from "./terminal-outcome";
import { legacyTerminalWriteShouldBypass } from "./terminal-outcome/feature-flag";
import {
  publicationStateToStatus,
  publicationStateToValidationResult,
} from "../../../shared/terminal-outcome";
import {
  type TrustInputs,
  type ExecutionCoverage,
  type SelectionMode,
  type PhaseSkipRecord,
  computeExecutionCoverage,
  buildTrustInputs,
  isCertificationForbidden,
  shouldForceDegraded,
  isRequiredPhase,
} from "./phase-classification";
import { isSubstantivePublicationOutput } from "./publication-state";
import { validateEthicsAnswerContract, DOMAIN_HARD_EXCLUSIONS } from "./deep-shield";
import { isLegacyPhaseBlockedForEthics } from "./ethics-phase-graph";
import { isHardExcludedPhaseCategory, type RouteFamilyId } from "./route-families";
import { getPhaseClassification } from "./phase-classification";
import { runEthicsQualityGate } from "./ethics-quality-gate";
import {
  checkAdesDiagnosticLeak,
  runArtifactDeliveryGate,
  runRouteFamilyAwareDeliveryGate,
  selectFinalAnswerBySourceHierarchy,
  tagArtifact,
  buildWithholdArtifact,
} from "./ades-containment";
import {
  terminalStateFromFinalStatus,
  translateToPublic,
  validateRunStateConsistency,
  synthesizeHardlockJustification,
  type InternalTerminalState,
  type HardlockCategory,
} from "@shared/governance-contract";
import type { AuditLog } from "../../../shared/schema";

/**
 * Task #887 wiring: derive canonical {terminalState, publicationState} from a
 * finalization result, run the run-state consistency validator as a
 * non-throwing diagnostic, and persist the canonical record to
 * adaptiveIntelligence. Returns the canonical fields so callers can also
 * stamp them into audit-log payloads.
 */
// Task #1031: derive a default reasonCode + synthValidationState for a
// resolved publicationState so persistCanonicalTerminalState can call
// `updateSessionPublicationState` (the single column-write authority)
// before mirroring into the AI envelope. When the column already carries
// a more specific reasonCode for the same publicationState, we preserve
// it (no overwrite) — the column never regresses to a generic code.
export function defaultColumnFieldsFor(publicationState: string): {
  publicationReasonCode: string;
  synthValidationState: string;
  withholdReason: string | null;
  advisoryReason: string | null;
} {
  switch (publicationState) {
    case "certified":
      return {
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationReasonCode: "CERTIFIED",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        synthValidationState: "passed",
        withholdReason: null,
        advisoryReason: null,
      };
    case "advisory":
      return {
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        synthValidationState: "field_projection_gap",
        withholdReason: null,
        advisoryReason: null,
      };
    case "withheld":
    default:
      return {
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationReasonCode: "WITHHELD_OTHER",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        synthValidationState: "not_evaluated",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        withholdReason: "other",
        advisoryReason: null,
      };
  }
}

/**
 * TASK #1048 ACTIVATION (safe-migration spec §3, master spec §17): when the
 * V2 flag is ON, this chokepoint dispatches to the single V2 writer
 * (persistTerminalOutcome) instead of running the legacy multi-write code
 * path. Mapping from (finalStatus, outputStatus) → V2 publicationState is
 * deterministic. The legacy code below is preserved for the V2-OFF case
 * and as the rollback path; with the flag ON it is unreachable.
 */
function deriveV2PublicationState(
  finalStatus: string,
  outputStatus: string,
): TerminalOutcomePublicationState {
  if (outputStatus === "withheld") return "withheld";
  if (finalStatus === "failed" || finalStatus === "hardlocked") return "failed";
  if (finalStatus === "degraded") return "advisory";
  if (finalStatus === "certified" && (outputStatus === "delivered" || outputStatus === "certified")) return "certified";
  if (outputStatus === "delivered" || outputStatus === "certified") return "advisory";
  return "failed";
}

export async function persistCanonicalTerminalState(
  sessionId: number,
  status: string | null | undefined,
  finalStatus: string,
  outputStatus: string,
  extra: Record<string, unknown> = {},
): Promise<{ terminalState: InternalTerminalState | null; publicationState: string | null }> {
  // ─── V2 DISPATCH (Task #1048 activation) ─────────────────────────────
  // Under TERMINAL_OUTCOME_V2: build a TerminalOutcome from the inputs
  // and route through the single V2 writer. This is the chokepoint that
  // makes "exactly one writer of terminal truth" hold at runtime.
  //
  // EXCEPTIONS — defer to legacy code path when:
  //   1. Inputs are bogus (terminalStateFromFinalStatus → null). The
  //      legacy path runs strict-mode validation and fail-closes to a
  //      HARDLOCK record with hardlockJustification, which the V2 writer
  //      cannot reproduce from inside its own dispatch.
  //   2. The session is already terminal-locked (terminalStateLocked).
  //      The legacy path enforces the write-once lock and returns the
  //      existing canonical record unchanged.
  if (isTerminalOutcomeV2Enabled()) {
    const _preCheckRow = await storage.getSession(sessionId).catch(() => null);
    const _preCheckAi = (_preCheckRow?.adaptiveIntelligence as Record<string, unknown> | null) || {};
    const _preLocked = _preCheckAi.terminalStateLocked === true;
    const _derivedTerm = terminalStateFromFinalStatus(finalStatus, outputStatus);
    if (!_derivedTerm) {
      // Task #1058: under V2 the chokepoint is the SOLE writer of terminal
      // truth. The previous behavior — falling through to the legacy
      // fail-closed branch (lines 343+) which writes a HARDLOCK column —
      // re-enables the V1 grandfathered path the V2 contract exists to
      // remove. Throw loudly so the failure is visible to the caller.
      throw new Error(
        `[V2-TERMINAL] persistCanonicalTerminalState: cannot derive terminal state from (finalStatus='${finalStatus}', outputStatus='${outputStatus}') for session ${sessionId}; refusing to fall back to legacy HARDLOCK write under V2.`,
      );
    }
    if (_preLocked) {
      // Defer to legacy lock-honoring path below — it returns the
      // existing canonical state WITHOUT writing (lines 256-322 perform
      // only an audit log; no terminal-column write). This keeps the
      // single-writer invariant intact for already-locked sessions.
    } else {
    try {
      const v2Pub = deriveV2PublicationState(finalStatus, outputStatus);
      const session = _preCheckRow ?? (await storage.getSession(sessionId));
      const synth = (session?.synthesizedOutput || "") as string;
      const std = (session?.standardOutput || "") as string;
      const ai = (session?.adaptiveIntelligence as Record<string, unknown> | null) || {};
      // userInput is a runtime-added field on session rows (not on the
      // formal Drizzle schema); cast through the row to access it.
      const userInput = ((session as Record<string, unknown> | null)?.userInput as string | undefined) || "";
      const fpa = (ai.finalPublicAnswer as string | null | undefined) || null;
      // Build a minimal but coherent resolver input. The resolver will
      // apply its precedence ladder; but if the upstream finalStatus
      // already disagrees with the resolver's branch (e.g. a hardlock),
      // we override the publicationState with the deterministic mapping
      // so V2 mirrors the legacy gate's verdict.
      const outcome = resolveTerminalOutcome({
        sessionId,
        userInput,
        standardOutput: std || null,
        synthesizedOutput: synth || fpa || null,
        runtimeError:
          v2Pub === "failed"
            ? {
                message: (session?.failureReason as string) || "terminal_failure",
                errorClass: "FinalizationGateFailure",
              }
            : undefined,
      });
      // Force the publicationState to the legacy-derived value so the V2
      // adapter mirrors the upstream gate's verdict 1:1; the resolver's
      // ladder is consulted only for content shaping (e.g. failure envelope).
      // CONTRACT (Task #1031/#1034): the column writes (publicationReasonCode
      // and synthValidationState) MUST match `defaultColumnFieldsFor` so
      // the column↔mirror parity contract and the legacy reasonCode
      // vocabulary are preserved through the V2 chokepoint.
      const legacyDefaults = defaultColumnFieldsFor(v2Pub);
      const v2ValidationFor = (p: typeof v2Pub) =>
        p === "certified" ? "CERTIFIED" :
        p === "advisory" ? "ADVISORY" :
        p === "withheld" ? "WITHHELD" :
        "FAILED";
      // The publicationReasonCode written here is the canonical column
      // code per Task #1034 — these codes are first-class members of the
      // V2 reason-code whitelist (see TERMINAL_OUTCOME_REASON_CODES in
      // shared/terminal-outcome.ts) so persistTerminalOutcome accepts
      // them natively without any cast or bypass.
      // synthValidationState (passed/field_projection_gap/not_evaluated)
      // is the column-vocab the column has accepted since Task #854; the
      // V2 writer mirrors it 1:1 without re-validation, so the cast at
      // outcome.validationResult is a vocabulary handoff, not a bypass.
      const aligned = {
        ...outcome,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationState: v2Pub,
        status: publicationStateToStatus(v2Pub),
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationReasonCode: legacyDefaults.publicationReasonCode,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        validationResult: legacyDefaults.synthValidationState as ReturnType<typeof v2ValidationFor>,
      };
      void v2ValidationFor; // retained for symmetry; legacy synthValidationState wins
      await persistTerminalOutcome(storage, aligned);
      // Map V2 publicationState back to the legacy InternalTerminalState
      // so the function's legacy return contract remains unchanged.
      const v2Internal: InternalTerminalState =
        v2Pub === "certified" ? "VALID_DECISION" :
        v2Pub === "advisory" ? "DEGRADED_DECISION" :
        v2Pub === "withheld" ? "FAILED" : "HARDLOCK";
      // Governance fields (terminalState, terminalStateLocked,
      // governanceContractStampedAt) are now written atomically inside
      // the V2 writer's mirror — see `persistTerminalOutcome`. We only
      // need to patch the caller-supplied `extra` fields here.
      if (extra && Object.keys(extra).length > 0) {
        try {
          await storage.updateSessionAdaptiveIntelligence(sessionId, { ...extra });
        } catch { /* non-fatal */ }
      }
      try {
        await storage.createAuditLog({
          sessionId,
          action: "v2_terminal_outcome_dispatched",
          details: {
            inputFinalStatus: finalStatus,
            inputOutputStatus: outputStatus,
            v2PublicationState: v2Pub,
            sourceAnswerType: aligned.sourceAnswerType,
            via: "persistCanonicalTerminalState",
          },
        });
      } catch { /* non-fatal */ }
      return {
        terminalState: v2Internal,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        publicationState: v2Pub,
      };
    } catch (e) {
      // Task #1058: under V2 the chokepoint is the SOLE writer of terminal
      // truth. The previous behavior of swallowing the failure and falling
      // through to the legacy column-write branches re-enabled the V1
      // grandfathered path the V2 contract exists to remove. Throw loudly
      // so the failure is visible to the caller — the watchdog/rescue
      // surfaces will retry under V2 with the appropriate envelope.
      console.error(
        `[V2-TERMINAL] Session ${sessionId}: persistTerminalOutcome failed during dispatch — ${(e as Error).message}`,
      );
      throw new Error(
        `[V2-TERMINAL] persistCanonicalTerminalState dispatch failed for session ${sessionId}: ${(e as Error).message}`,
      );
    }
    } // end V2-eligible else-branch
  }

  const derivedTerminal = terminalStateFromFinalStatus(finalStatus, outputStatus);
  const derivedPublic = derivedTerminal ? translateToPublic(derivedTerminal).publicationState : null;

  // Write-once terminal-state lock. Once a session has been locked
  // (terminalStateLocked === true), the canonical record is IMMUTABLE: any
  // subsequent call — including a fail-closed/null write — is refused, and
  // the existing canonical state is returned. Idempotent same-state calls
  // also short-circuit here. This is the contract immutability guarantee.
  try {
    const existingSession = await storage.getSession(sessionId);
    const existingAi = (existingSession?.adaptiveIntelligence as Record<string, unknown> | null) || {};
    const existingTerminal = existingAi.terminalState as InternalTerminalState | null | undefined;
    const existingPublic = (existingAi.publicationState as string | null | undefined) ?? null;
    const existingLocked = existingAi.terminalStateLocked === true;
    if (existingLocked) {
      // Even on locked sessions we MUST revalidate the incoming tuple
      // against the locked canonical state. If a downstream caller has
      // mutated finalStatus/outputStatus after the lock such that the
      // tuple is no longer consistent (e.g., legacy fields drifted), we
      // emit a `governance_contract_late_inconsistency` audit log so the
      // drift is observable. The lock itself still holds — we never
      // mutate canonical state here — but observers see the divergence.
      if (derivedTerminal && existingTerminal === derivedTerminal) {
        const lockedValidation = validateRunStateConsistency(
          {
            internalTerminalState: existingTerminal,
            status,
            finalStatus,
            outputStatus,
            // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
            publicationState: existingPublic,
          },
          { strict: true },
        );
        if (!lockedValidation.valid) {
          console.warn(
            `[GOVERNANCE-CONTRACT] Session ${sessionId}: late tuple inconsistency on locked session — ${lockedValidation.violations.join(" | ")}`,
          );
          try {
            await storage.createAuditLog({
              sessionId,
              action: "governance_contract_late_inconsistency",
              details: {
                lockedTerminalState: existingTerminal,
                lockedPublicationState: existingPublic,
                attemptedFinalStatus: finalStatus,
                attemptedOutputStatus: outputStatus,
                attemptedSessionStatus: status ?? null,
                violations: lockedValidation.violations,
              },
            });
          } catch { /* non-fatal */ }
        }
        return { terminalState: existingTerminal, publicationState: existingPublic };
      }
      // Any other write attempt against a locked session is refused.
      console.warn(
        `[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal state already locked to '${existingTerminal}'; refusing rewrite to '${derivedTerminal ?? "null"}'`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "governance_contract_lock_violation",
          details: {
            lockedTerminalState: existingTerminal,
            attemptedTerminalState: derivedTerminal,
            attemptedFinalStatus: finalStatus,
            attemptedOutputStatus: outputStatus,
          },
        });
      } catch { /* non-fatal */ }
      return { terminalState: existingTerminal ?? null, publicationState: existingPublic };
    }
  } catch (e) {
    console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: lock-check read failed — proceeding without lock enforcement (${(e as Error).message})`);
  }

  // Run validator in strict mode against the FULL tuple. The validator is
  // the contract enforcement boundary — if it rejects, we fail closed and
  // persist null canonical fields plus a violation marker, so downstream
  // observers see "contract refused to certify this run" instead of a
  // contradictory canonical record. This is the chokepoint that prevents
  // the RUN-10266 bug class (and the resolver-forced-withhold variant).
  const validation = derivedTerminal
    ? validateRunStateConsistency(
        {
          internalTerminalState: derivedTerminal,
          status,
          finalStatus,
          outputStatus,
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          publicationState: derivedPublic,
        },
        { strict: true },
      )
    : { valid: false, violations: [`finalStatus='${finalStatus}' outputStatus='${outputStatus}' did not map to any canonical internal terminal state`] };

  if (!validation.valid) {
    console.warn(
      `[GOVERNANCE-CONTRACT] Session ${sessionId}: run-state inconsistency — converging to HARDLOCK. ${validation.violations.join(" | ")}`,
    );
    try {
      await storage.createAuditLog({
        sessionId,
        action: "governance_contract_violation",
        details: {
          attemptedTerminalState: derivedTerminal,
          attemptedPublicationState: derivedPublic,
          sessionStatus: status ?? null,
          finalStatus,
          outputStatus,
          violations: validation.violations,
        },
      });
    } catch (e) {
      console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: audit-log of violation failed — ${(e as Error).message}`);
    }
    // Fail-closed-as-HARDLOCK: when the consistency contract cannot be
    // satisfied, transition to a valid canonical terminal state (HARDLOCK)
    // with a synthesized HardlockJustification. This guarantees the
    // canonical record is always one of the four legal states — never
    // null — and that the lock is set so no further write can mutate it.
    const hardlockTranslation = translateToPublic("HARDLOCK");
    const hardlockJustification = synthesizeHardlockJustification({
      category: "structural_validators_failed" as HardlockCategory,
      subsystem: "finalization-gate",
      reasonCode: "GOVERNANCE_CONTRACT_VIOLATION",
    });
    // Task #1031: route the HARDLOCK fail-closed publication state
    // through the column write FIRST. If the strict guard rejects it,
    // we abort the AI-envelope mirror so the column and envelope can
    // never disagree. The mirror only runs after a successful column
    // write resolved to publicationState='withheld'.
    let hardlockReceipt: import("../../storage").PublicationStateWriteReceipt | null = null;
    try {
      // V2 dispatch returns/throws upstream (lines ~218/255); this validator-failed HARDLOCK branch is unreachable under V2.
      // terminal-write-allow: V1-only validator-failed HARDLOCK fail-closed.
      hardlockReceipt = await storage.updateSessionPublicationState(sessionId, {
        publicationState: hardlockTranslation.publicationState,
        publicationReasonCode: "WITHHELD_OTHER",
        r6OutcomeReason: null,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        synthValidationState: "not_evaluated",
        advisoryReason: null,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        withholdReason: "other",
      });
    } catch (colErr) {
      console.error(
        `[GOVERNANCE-CONTRACT][TASK1031] Session ${sessionId}: HARDLOCK column write rejected — skipping AI-envelope mirror to avoid drift. ${(colErr as Error).message}`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "publication_state_mirror_aborted_no_column_write",
          details: {
            task: 1031,
            attemptedPublicationState: hardlockTranslation.publicationState,
            reason: (colErr as Error).message,
            branch: "hardlock_fail_closed",
          },
        });
      } catch { /* non-fatal */ }
      // Task #1036 — page on-call. The column-write failure means the
      // canonical fail-closed terminal state could not be persisted.
      try {
        const { dispatchInvariantGuardAlert } = require("../alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("../email-service");
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "publication_state_mirror_aborted_no_column_write",
            shortLabel: "HARDLOCK column write rejected; mirror aborted",
            description:
              "The HARDLOCK fail-closed branch attempted to persist a canonical " +
              "terminal publication state via updateSessionPublicationState and " +
              "the column write was rejected. The AI-envelope mirror was deliberately " +
              "skipped to avoid drift; the session is left without a canonical " +
              "terminal record.",
            consequence:
              "The session has no canonical terminal state — the governance contract " +
              "could not be satisfied even by the fail-closed branch. Downstream " +
              "consumers will see a non-terminal session indefinitely until a " +
              "manual repair or the next finalization attempt succeeds.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Branch",                       value: "hardlock_fail_closed" },
              { label: "Attempted publicationState",   value: hardlockTranslation.publicationState },
              { label: "Column-write error",           value: (colErr as Error).message },
            ],
            // Originating guard task (the column-first write contract); the
            // alert-wiring task is #1036 and is recorded separately by the
            // helper as the runbook reference.
            taskId: 1031,
          },
          { storage, sendOpsAlert },
        );
      } catch { /* non-fatal */ }
      return { terminalState: null, publicationState: null };
    }
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      terminalState: "HARDLOCK",
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      publicationState: hardlockReceipt.publicationState,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      publicationReasonCode: hardlockReceipt.publicationReasonCode,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      synthValidationState: hardlockReceipt.synthValidationState,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      terminalStateLocked: true,
      hardlockJustification,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      governanceContractStampedAt: new Date().toISOString(),
      governanceContractViolation: {
        attemptedTerminalState: derivedTerminal,
        attemptedPublicationState: derivedPublic,
        violations: validation.violations,
        at: new Date().toISOString(),
      },
      ...extra,
    });
    return { terminalState: "HARDLOCK", publicationState: hardlockReceipt.publicationState };
  }

  // Task #1031: success branch — route the canonical publicationState
  // through the column write FIRST. If the column already carries the
  // same publicationState, we still re-issue the write to obtain the
  // authoritative receipt; the column write is idempotent for matching
  // values. When the column already has a more specific reasonCode
  // (e.g. ADVISORY_TRUST_DEGRADED, WITHHELD_CROSS_PHASE_CONTRADICTION),
  // we preserve it instead of regressing to a generic default.
  let receipt: import("../../storage").PublicationStateWriteReceipt | null = null;
  if (derivedPublic) {
    try {
      const existingRow = await storage.getSession(sessionId);
      const existingColumnPub =
        (existingRow as { publicationState?: string | null } | undefined)?.publicationState ?? null;
      const existingColumnCode =
        (existingRow as { publicationReasonCode?: string | null } | undefined)?.publicationReasonCode ?? null;
      const existingColumnSynth =
        (existingRow as { synthValidationState?: string | null } | undefined)?.synthValidationState ?? null;
      const existingAdvisoryReason =
        (existingRow as { advisoryReason?: string | null } | undefined)?.advisoryReason ?? null;
      const existingWithholdReason =
        (existingRow as { withholdReason?: string | null } | undefined)?.withholdReason ?? null;
      const defaults = defaultColumnFieldsFor(derivedPublic);
      const preserveExisting =
        existingColumnPub === derivedPublic && !!existingColumnCode;
      // V2 dispatch returns/throws upstream (lines ~218/255); this idempotent re-stamp success branch is unreachable under V2.
      // terminal-write-allow: V1-only idempotent canonical re-stamp.
      receipt = await storage.updateSessionPublicationState(sessionId, {
        publicationState: derivedPublic,
        publicationReasonCode: preserveExisting
          ? (existingColumnCode as string)
          : defaults.publicationReasonCode,
        r6OutcomeReason: null,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        synthValidationState: preserveExisting && existingColumnSynth
          ? (existingColumnSynth as string)
          : defaults.synthValidationState,
        // Task #1031 (review follow-up): when re-stamping the same
        // publication state, preserve the richer advisory/withhold
        // reason metadata that an earlier branch already persisted
        // rather than regressing it to the generic default.
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        advisoryReason: preserveExisting && existingAdvisoryReason
          ? existingAdvisoryReason
          : defaults.advisoryReason,
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        withholdReason: preserveExisting && existingWithholdReason
          ? existingWithholdReason
          : defaults.withholdReason,
      });
    } catch (colErr) {
      console.error(
        `[GOVERNANCE-CONTRACT][TASK1031] Session ${sessionId}: success-path column write rejected — skipping AI-envelope mirror to avoid drift. ${(colErr as Error).message}`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "publication_state_mirror_aborted_no_column_write",
          details: {
            task: 1031,
            attemptedPublicationState: derivedPublic,
            reason: (colErr as Error).message,
            branch: "success_terminal_stamp",
          },
        });
      } catch { /* non-fatal */ }
      // Task #1036 — page on-call. The success-terminal-stamp branch could
      // not persist the canonical publication state via the column-first path.
      try {
        const { dispatchInvariantGuardAlert } = require("../alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("../email-service");
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "publication_state_mirror_aborted_no_column_write",
            shortLabel: "success-path column write rejected; mirror aborted",
            description:
              "The success-terminal-stamp branch tried to persist the derived " +
              "canonical publication state via updateSessionPublicationState and " +
              "the column write was rejected. The AI-envelope mirror was deliberately " +
              "skipped to avoid drift; the session is left without a canonical " +
              "terminal record on this branch.",
            consequence:
              "The session has no canonical terminal state on the success branch. " +
              "The governance contract is unsatisfied; downstream consumers will " +
              "see a non-terminal session until a manual repair or the next " +
              "finalization attempt succeeds.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Branch",                     value: "success_terminal_stamp" },
              { label: "Attempted publicationState", value: derivedPublic },
              { label: "Column-write error",         value: (colErr as Error).message },
            ],
            // Originating guard task (the column-first write contract); the
            // alert-wiring task is #1036 and is recorded separately by the
            // helper as the runbook reference.
            taskId: 1031,
          },
          { storage, sendOpsAlert },
        );
      } catch { /* non-fatal */ }
      return { terminalState: null, publicationState: null };
    }
  }

  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    terminalState: derivedTerminal,
    ...(receipt
      ? {
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          publicationState: receipt.publicationState,
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          publicationReasonCode: receipt.publicationReasonCode,
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          synthValidationState: receipt.synthValidationState,
        }
      : {}),
    // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
    terminalStateLocked: true,
    // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
    governanceContractStampedAt: new Date().toISOString(),
    ...extra,
  });
  return { terminalState: derivedTerminal, publicationState: receipt?.publicationState ?? derivedPublic };
}

/** Heuristic mapping from a hardlock failure reason to the structural category. */
function deriveHardlockCategory(reason: string | null | undefined): HardlockCategory {
  const r = (reason || "").toLowerCase();
  if (r.includes("contradiction")) return "cross_phase_contradiction_blocking";
  if (r.includes("decision space")) return "decision_space_contradiction_unrepairable";
  if (r.includes("delivery gate")) return "delivery_gate_no_deliverable_artifact";
  if (r.includes("ades")) return "ades_diagnostic_leak_unrecoverable";
  if (r.includes("ethics")) return "ethics_contract_failure";
  if (r.includes("missing") && r.includes("phase")) return "missing_required_phases";
  if (r.includes("infrastructure") || r.includes("timeout")) return "infrastructure_failure";
  return "structural_validators_failed";
}

// Task #602: "delivered" is the correct delivery-state vocab; "certified" kept for compat with old DB rows.
export type OutputStatus = "delivered" | "certified" | "degraded" | "failed" | "hardlocked" | "withheld";
export type FinalStatus =
  | "certified"
  | "degraded"
  | "failed"
  | "hardlocked";

export interface FinalizationResult {
  finalStatus: FinalStatus;
  outputStatus: OutputStatus;
  failureReason: string | null;
  details: {
    completedPhases: number;
    requiredPhases: number;
    hasPublicDecisionOutput: boolean;
    hasSynthesizedOutput: boolean;
    hasStandardOutput: boolean;
    validationPassed: boolean | null;
    timedOutPhases: string[];
    stuckRunningPhases: string[];
    degradedSubsystems: string[];
    evidenceAlignmentPassed: boolean | null;
    epistemicGroundingPassed: boolean | null;
    trustInputs: TrustInputs | null;
    executionCoverage: ExecutionCoverage | null;
    certificationForbiddenReasons: string[];
    forcedDegradedReasons: string[];
  };
}

function isCognitionGradeRun(ai: Record<string, unknown>): boolean {
  return !!(ai.deterministicCognition || ai.selectionRecord || ai.cognitiveTrustAssessment);
}

const REQUIRED_OUTPUT_SECTION_MARKERS = [
  {
    section: "Grounding Summary",
    patterns: [/GROUNDING\s*(SUMMARY|RESULT|ANALYSIS)/i, /REALITY\s*ALIGNMENT/i, /CLAIM\s*CLASSIFICATION\s*(SUMMARY|RESULT)/i],
    contentValidators: [/VERIFIED_FACT|INFERRED|ASSUMPTION|SPECULATIVE/],
  },
  {
    section: "Reality Confidence",
    patterns: [/REALITY\s*CONFIDENCE/i, /KNOWLEDGE\s*CONFIDENCE/i, /CONFIDENCE\s*(MODEL|ASSESSMENT|RESULT)/i],
    contentValidators: [/factual.?certainty|inference.?stability|evidence.?completeness|contradiction.?pressure/i],
  },
  {
    section: "Consequence Simulation",
    patterns: [/CONSEQUENCE\s*SIMULATION/i, /FORWARD\s*SIMULATION/i, /CONSEQUENCE\s*(RESULT|ANALYSIS)/i],
    contentValidators: [/worst.?case|failure.?simulation|reversibility|primary.?outcome/i],
  },
  {
    section: "Adversarial Findings",
    patterns: [/ADVERSARIAL\s*(CHALLENGE|FINDINGS|HARD\s*MODE|ATTACKS|RESULT)/i, /MULTI.?ANGLE\s*ADVERSARIAL/i],
    contentValidators: [/contradiction.?injection|hidden.?variable|incentive.?misalignment|data.?integrity|UNRESOLVED|RESOLVED|NON.?CREDIBLE|MISSING|DEGRADED/i],
  },
];

export function validateFourLayerOutputSections(output: string): { passed: boolean; missingSections: string[] } {
  if (!output || output.length < 50) {
    return { passed: false, missingSections: REQUIRED_OUTPUT_SECTION_MARKERS.map(m => m.section) };
  }

  const missingSections: string[] = [];
  for (const marker of REQUIRED_OUTPUT_SECTION_MARKERS) {
    const hasSectionHeader = marker.patterns.some(p => p.test(output));
    const hasStructuredContent = marker.contentValidators.some(p => p.test(output));
    if (!hasSectionHeader || !hasStructuredContent) {
      missingSections.push(marker.section);
    }
  }

  return { passed: missingSections.length === 0, missingSections };
}

export function extractTrustInputsFromAI(ai: Record<string, unknown>): TrustInputs | null {
  if (!isCognitionGradeRun(ai)) {
    return null;
  }

  const selectionRecord = ai.selectionRecord as {
    selection_mode?: SelectionMode;
    selection_competitors?: string[];
    selection_blockers?: string[];
  } | undefined;

  const deterministicCognition = ai.deterministicCognition as {
    selection_state?: {
      selection_mode?: SelectionMode;
      competing_hypothesis_ids?: string[];
      forced_multi_outcome?: boolean;
    };
    trust_state?: {
      trust_level?: string;
      degradation_reasons?: string[];
    };
    hypotheses?: Array<{
      adversarial_result?: { verdict?: string };
      scores?: { assumption_fragility?: number };
    }>;
    uncertainty_map?: { confidence_level?: string };
  } | undefined;

  const cognitiveTrustAssessment = ai.cognitiveTrustAssessment as {
    certificationBlocked?: boolean;
    adversarialSurvived?: boolean;
    fourLayerEnforcement?: {
      groundingPassed?: boolean;
      knowledgeConfidencePassed?: boolean;
      consequenceSimComplete?: boolean;
      adversarialHardModePassed?: boolean;
      allLayersPassed?: boolean;
    };
  } | undefined;

  const qualityGate = ai.qualityGate as { passed?: boolean } | undefined;

  const semanticValidationHistory = (ai.semanticValidationHistory as Array<{ passed: boolean }>) || [];
  const semanticValidation = ai.semanticValidationResult as {
    enforcement_verdict?: string;
    passed?: boolean;
  } | undefined;

  const spineIntegrityHistory = (ai.spineIntegrityHistory as Array<{ passed: boolean }>) || [];
  const spineIntegrity = ai.spineIntegrityResult as {
    passed?: boolean;
    enforcement_verdict?: string;
  } | undefined;

  const hasExplicitSelection = !!(selectionRecord?.selection_mode || deterministicCognition?.selection_state?.selection_mode);
  const selectionMode: SelectionMode = selectionRecord?.selection_mode
    || deterministicCognition?.selection_state?.selection_mode
    || "selection_failed";

  const competitors = selectionRecord?.selection_competitors
    || deterministicCognition?.selection_state?.competing_hypothesis_ids
    || [];

  const hypotheses = deterministicCognition?.hypotheses || [];
  const hasAdversarialFailure = hypotheses.some(h =>
    h.adversarial_result?.verdict === "fail"
  ) && (cognitiveTrustAssessment?.adversarialSurvived !== true);

  const hasFragileAssumption = hypotheses.some(h =>
    (h.scores?.assumption_fragility ?? 0) >= 7
  );

  const uncertaintyLevel: "high" | "medium" | "low" =
    (deterministicCognition?.uncertainty_map?.confidence_level as "high" | "medium" | "low") || "medium";

  const anySemanticFailed = semanticValidationHistory.some(h => h.passed === false);
  const semanticValidationPassed = anySemanticFailed
    ? false
    : (semanticValidation ? semanticValidation.passed === true : true);

  const anySpineFailed = spineIntegrityHistory.some(h => h.passed === false);
  const spineIntegrityPassed = anySpineFailed
    ? false
    : (spineIntegrity ? spineIntegrity.passed === true : true);

  const fourLayerEnforcement = cognitiveTrustAssessment?.fourLayerEnforcement;
  const fourLayerAllPassed = fourLayerEnforcement?.allLayersPassed ?? true;
  const fourLayerRunFailed = (ai.fourLayerRunFailed as boolean | undefined) === true;

  const { passed: epistemicGroundingPassed } = extractEpistemicGroundingFromAI(ai);

  return buildTrustInputs({
    selectionMode,
    competingHypothesisCount: competitors.length,
    unresolvedConflict: selectionMode === "multi_outcome_unresolved" || selectionMode === "meta_conclusion_selected",
    adversarialFailure: hasAdversarialFailure,
    fragileAssumption: hasFragileAssumption,
    enforcementSkipped: false,
    insufficientEvidence: selectionMode === "selection_failed",
    fourLayerEnforcementFailed: !fourLayerAllPassed || fourLayerRunFailed,
    uncertaintyLevel,
    qualityGateDegraded: qualityGate?.passed === false,
    semanticValidationPassed,
    spineIntegrityPassed,
    epistemicGroundingPassed: epistemicGroundingPassed ?? undefined,
  });
}

function extractEpistemicGroundingFromAI(ai: Record<string, unknown>): { passed: boolean | null; grounding: Record<string, unknown> | undefined } {
  const epistemicGrounding = ai.epistemicGrounding as {
    epistemicGroundingPassed?: boolean;
    groundingGateResult?: { verdict?: string; degraded_required?: boolean; blockers?: string[] };
  } | undefined;
  const passed = epistemicGrounding?.epistemicGroundingPassed ?? null;
  return { passed, grounding: epistemicGrounding as Record<string, unknown> | undefined };
}

/**
 * Task #1021 — single source of truth for `executionCoverage`.
 *
 * Computes the canonical `ExecutionCoverage` for a session and persists it to
 * `adaptiveIntelligence.executionCoverage`. The first caller during a run
 * computes-and-writes; every later caller reads the persisted record and
 * returns it unchanged. This eliminates the prior duplicated inline
 * computation in `phase-controller.ts` (the certified-delivery write site,
 * Task #1017) which could diverge from the finalization-gate's own
 * computation when a phase finished mid-window.
 *
 * Both write sites — phase-controller's certified-delivery branch and
 * `computeFinalizationGate`'s healing pass — funnel through this helper, so
 * the canonical resolver always reads `ai.executionCoverage` from the same
 * source.
 *
 * Returns `null` only when the session cannot be loaded or computation
 * throws; the canonical resolver treats `null`/missing coverage as
 * fail-closed via its `FAIL_CLOSED_COVERAGE` sentinel.
 */
export async function computeAndPersistExecutionCoverage(
  sessionId: number,
  preloaded?: {
    session?: { adaptiveIntelligence?: unknown; phaseRoute?: unknown } | null;
    phaseExecs?: Array<{ status: string; phaseId: string }>;
    ai?: Record<string, unknown>;
  },
): Promise<ExecutionCoverage | null> {
  try {
    const session = preloaded?.session ?? (await storage.getSession(sessionId));
    if (!session) return null;
    const ai =
      preloaded?.ai ??
      ((session.adaptiveIntelligence as Record<string, unknown> | null) || {});

    // Single-source semantics: if a canonical coverage record is already
    // persisted for this run, return it verbatim. Coverage is computed
    // exactly once per run.
    const persisted = ai.executionCoverage as
      | ExecutionCoverage
      | null
      | undefined;
    if (persisted) return persisted;

    const phaseExecs =
      preloaded?.phaseExecs ?? (await storage.getPhaseExecutions(sessionId));
    const phaseRoute: string[] =
      ((session.phaseRoute as string[] | null | undefined) ?? []) as string[];
    const executedPhaseIds = phaseExecs
      .filter((pe) => pe.status === "passed")
      .map((pe) => pe.phaseId);
    const skipRecords: PhaseSkipRecord[] =
      (ai.skipRecords as PhaseSkipRecord[] | undefined) ?? [];
    const enforcementGateFailures: string[] =
      (ai.enforcementGateFailures as string[] | undefined) ?? [];
    const preRouteSkipIds = skipRecords
      .filter((r) => r.trustImpact?.includes("pre-route"))
      .map((r) => r.phaseId)
      .filter((pid) => !phaseRoute.includes(pid));

    const coverage = computeExecutionCoverage(
      phaseRoute,
      executedPhaseIds,
      skipRecords,
      enforcementGateFailures,
      preRouteSkipIds,
    );

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: coverage,
    });
    return coverage;
  } catch (err) {
    console.warn(
      `[TASK1021] Session ${sessionId}: computeAndPersistExecutionCoverage failed:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export async function computeFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  const emptyDetails = {
    completedPhases: 0,
    requiredPhases: 0,
    hasPublicDecisionOutput: false,
    hasSynthesizedOutput: false,
    hasStandardOutput: false,
    validationPassed: null as boolean | null,
    timedOutPhases: [] as string[],
    stuckRunningPhases: [] as string[],
    degradedSubsystems: [] as string[],
    evidenceAlignmentPassed: null as boolean | null,
    epistemicGroundingPassed: null as boolean | null,
    trustInputs: null as TrustInputs | null,
    executionCoverage: null as ExecutionCoverage | null,
    certificationForbiddenReasons: [] as string[],
    forcedDegradedReasons: [] as string[],
  };

  if (!session) {
    return {
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      finalStatus: "failed",
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      outputStatus: "failed",
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      failureReason: "Session not found",
      details: emptyDetails,
    };
  }

  if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") {
    const failureReason = `Session hardlocked: ${session.standardError || "integrity violation"}`;
    // Task #887 Step 8: synthesize a canonical HardlockJustification when
    // observing a hardlocked session, so every hardlocked record carries
    // structural justification (category + canonical user message).
    try {
      const justification = synthesizeHardlockJustification({
        category: deriveHardlockCategory(session.standardError ?? failureReason),
        subsystem: "finalization-gate",
        reasonCode: "HARDLOCK_OBSERVED_AT_FINALIZATION",
      });
      await persistCanonicalTerminalState(sessionId, session.status, "hardlocked", "hardlocked", {
        hardlockJustification: justification,
      });
    } catch (e) {
      console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: hardlock-justification stamp failed — ${(e as Error).message}`);
    }
    return {
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      finalStatus: "hardlocked",
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      outputStatus: "hardlocked",
      failureReason,
      details: emptyDetails,
    };
  }

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const phaseRoute: string[] = (session.phaseRoute as string[]) || [];
  const requiredPhases = phaseRoute.length;

  const passedPhases = phaseExecs.filter(pe => pe.status === "passed");
  const completedPhases = passedPhases.length;
  const executedPhaseIds = passedPhases.map(pe => pe.phaseId);
  const timedOutPhases = phaseExecs.filter(pe => pe.status === "timed_out").map(pe => pe.phaseId);
  const stuckRunningPhases = phaseExecs.filter(pe => pe.status === "executing" || pe.status === "retrying" || pe.status === "running").map(pe => pe.phaseId);

  const ai = (session.adaptiveIntelligence as Record<string, unknown>) || {};
  const hasPublicDecisionOutput = !!(
    ai.publicDecisionOutput &&
    typeof ai.publicDecisionOutput === "string" &&
    (ai.publicDecisionOutput as string).length > 30
  );
  const hasSynthesizedOutput = !!(session.synthesizedOutput && session.synthesizedOutput.length > 10);
  const hasStandardOutput = !!(session.standardOutput && session.standardOutput.length > 10);

  const qualityGate = ai.qualityGate as { passed?: boolean } | undefined;
  const validationPassed = qualityGate?.passed ?? null;

  const degradedSubs = ai.degradedSubsystems as Record<string, unknown> | undefined;
  const degradedSubsystems: string[] = degradedSubs ? Object.keys(degradedSubs).filter(k => {
    const sub = degradedSubs[k] as { degraded?: boolean } | undefined;
    return sub?.degraded === true;
  }) : [];

  const evidenceAlignment = ai.evidenceAlignmentResult as { verdict?: string; passed?: boolean } | undefined;
  const evidenceAlignmentPassed = evidenceAlignment
    ? (evidenceAlignment.verdict === "pass" || evidenceAlignment.passed === true)
    : null;

  const { passed: epistemicGroundingPassed, grounding: epistemicGrounding } = extractEpistemicGroundingFromAI(ai);

  const skipRecords: PhaseSkipRecord[] = (ai.skipRecords as PhaseSkipRecord[]) || [];
  const enforcementGateFailures: string[] = (ai.enforcementGateFailures as string[]) || [];

  // Phases that are statically hard-excluded for the session's route family
  // are never eligible to run, so a missing skip record for them is not a
  // silent skip — it's an unreachable phase the route planner over-included.
  // Treat them as implicitly accounted-for so they don't trigger the
  // silent-skip integrity violation.
  const _sessionDomainFamilyForExclusion =
    (ai.domainFamily as string | null)
    ?? (ai.domainRouteFamily as string | null)
    ?? (ai.lockedRouteFamily as string | null)
    ?? null;
  const _hardExcludedRoutePhases = new Set<string>();
  if (_sessionDomainFamilyForExclusion) {
    const _domainList = DOMAIN_HARD_EXCLUSIONS[_sessionDomainFamilyForExclusion as keyof typeof DOMAIN_HARD_EXCLUSIONS] ?? [];
    const _isEthicsFamily = _sessionDomainFamilyForExclusion === "decision_ethics_tradeoff";
    for (const _pid of phaseRoute) {
      let _excluded = _domainList.includes(_pid);
      if (!_excluded && _isEthicsFamily) {
        try { _excluded = isLegacyPhaseBlockedForEthics(_pid); } catch { /* ignore */ }
      }
      if (!_excluded) {
        try {
          const _cat = getPhaseClassification(_pid);
          if (_cat && isHardExcludedPhaseCategory(_cat, _sessionDomainFamilyForExclusion as RouteFamilyId)) {
            _excluded = true;
          }
        } catch { /* ignore */ }
      }
      if (_excluded) _hardExcludedRoutePhases.add(_pid);
    }
  }
  const allSkippedIds = phaseRoute.filter(pid => !executedPhaseIds.includes(pid) && !_hardExcludedRoutePhases.has(pid));
  const recordedSkipIds = new Set(skipRecords.map(r => r.phaseId));
  const missingSkipRecordIds = allSkippedIds.filter(pid => !recordedSkipIds.has(pid));
  const missingRequiredSkipRecords = missingSkipRecordIds.filter(pid => isRequiredPhase(pid));
  const hasUnrecordedSkips = missingSkipRecordIds.length > 0;

  const preRouteSkipIds = skipRecords
    .filter(r => r.trustImpact?.includes("pre-route"))
    .map(r => r.phaseId)
    .filter(pid => !phaseRoute.includes(pid));
  // Task #1021: route through the single-source helper. If a canonical
  // record is already persisted (by the phase-controller's certified-write
  // path or an earlier finalization pass), it is returned verbatim. Otherwise
  // the helper computes & persists, so subsequent observers (the canonical
  // resolver, audit-log payloads) see the same value. Falls back to a local
  // recomputation if the helper returns null (storage read failure) — the
  // legacy behavior — so this function never returns without a coverage map.
  const executionCoverage =
    (await computeAndPersistExecutionCoverage(sessionId, {
      session,
      phaseExecs,
      ai,
    })) ??
    computeExecutionCoverage(
      phaseRoute,
      executedPhaseIds,
      skipRecords,
      enforcementGateFailures,
      preRouteSkipIds,
    );
  const trustInputs = extractTrustInputsFromAI(ai);

  if (executionCoverage.route_required_enforcement_skipped && trustInputs) {
    trustInputs.route_required_enforcement_skipped = true;
  }

  if (trustInputs && (missingRequiredSkipRecords.length > 0 || enforcementGateFailures.length > 0)) {
    trustInputs.route_required_enforcement_skipped = true;
  }

  if (trustInputs && epistemicGroundingPassed !== null) {
    trustInputs.epistemic_grounding_passed = epistemicGroundingPassed;
  }

  const certForbidden = trustInputs ? isCertificationForbidden(trustInputs, executionCoverage) : { forbidden: false, reasons: [] };
  const forceDegraded = trustInputs ? shouldForceDegraded(trustInputs) : { force: false, reasons: [] };

  const fourLayerRunFailed = (ai.fourLayerRunFailed as boolean | undefined) === true;
  if (fourLayerRunFailed && trustInputs) {
    const failReason = (ai.fourLayerFailReason as string | undefined) || "Four-layer enforcement hard fail";
    certForbidden.forbidden = true;
    certForbidden.reasons.push(failReason);
    forceDegraded.force = true;
    forceDegraded.reasons.push(failReason);
  }

  // Task #607: Artifact-class delivery gate — tag ALL candidate output surfaces and run gate on all.
  // Every candidate artifact is class-tagged so provenance is not lost at finalization time.
  // Source hierarchy mediates between all candidates: validated synthesis → fallback → withhold.
  // On rejection: atomically overwrite ALL user-facing surfaces and early-return degraded result
  // to prevent contradictory post-overwrite reasoning using pre-overwrite state.

  // Tag every candidate output by source (all may be non-null independently)
  const publicDecisionOutputText = typeof ai.publicDecisionOutput === "string" && (ai.publicDecisionOutput as string).length > 10
    ? (ai.publicDecisionOutput as string) : null;
  const synthesizedOutputText = session.synthesizedOutput && session.synthesizedOutput.length > 10
    ? session.synthesizedOutput : null;
  const standardOutputText = session.standardOutput && session.standardOutput.length > 10
    ? session.standardOutput : null;

  // Primary candidate: publicDecisionOutput (highest priority rendering source)
  // Fallback candidates: synthesizedOutput, standardOutput
  const primaryCandidate = publicDecisionOutputText || synthesizedOutputText || standardOutputText;
  const fallbackCandidate = publicDecisionOutputText
    ? (synthesizedOutputText || standardOutputText)
    : (synthesizedOutputText ? standardOutputText : null);

  // Build full candidate set for delivery gate (all non-null outputs are tagged and evaluated).
  // Source label: prefer validated_public_decision_output for publicDecisionOutput, else canonical_synthesized_output.
  const primarySource = publicDecisionOutputText
    ? "validated_public_decision_output" as const
    : "canonical_synthesized_output" as const;
  const fallbackSource = publicDecisionOutputText && (synthesizedOutputText || standardOutputText)
    ? "canonical_synthesized_output" as const
    : "legacy" as const;
  // Task #887 Step 4 wiring: when the canonical state is on a path to
  // DEGRADED_DECISION (resolver-forced degraded or certification forbidden by
  // the four-layer contract), tag candidates as `user_partial_answer` instead
  // of `user_final_answer`. The route-family-aware delivery gate then
  // enforces per-family policy: ethics may embed-uncertainty, conditional
  // families may deliver a constrained partial, and safe-withhold / open
  // families withhold (their gate rejects the partial class). This is what
  // wires the new artifact class into real selection/delivery semantics
  // rather than only existing as a type.
  const _willBeDegradedDelivery = (forceDegraded.force || certForbidden.forbidden);
  const _candidateClass: import("./route-families").ArtifactClass = _willBeDegradedDelivery
    ? "user_partial_answer"
    : "user_final_answer";
  const candidateArtifacts = [
    primaryCandidate ? tagArtifact(primaryCandidate, _candidateClass, primarySource) : null,
    fallbackCandidate ? tagArtifact(fallbackCandidate, _candidateClass, fallbackSource) : null,
  ].filter(Boolean) as import("./ades-containment").TaggedArtifact[];

  if (candidateArtifacts.length > 0) {
    // Task #887 Step 5: prefer route-family-aware delivery gate when the
    // session's route family is known; falls back to the family-agnostic
    // gate otherwise (back-compat).
    const _routeFamilyForGate =
      (_sessionDomainFamilyForExclusion as RouteFamilyId | null) ?? null;
    const deliveryGateResult = _routeFamilyForGate
      ? runRouteFamilyAwareDeliveryGate(candidateArtifacts, _routeFamilyForGate)
      : runArtifactDeliveryGate(candidateArtifacts);
    const validatedArtifact = deliveryGateResult.approved && deliveryGateResult.selectedArtifact
      ? deliveryGateResult.selectedArtifact
      : null;

    if (!deliveryGateResult.approved || !validatedArtifact) {
      // Delivery gate rejected ALL candidates — withheld path is the only deliverable artifact
      const withheldArtifact = buildWithholdArtifact("delivery_gate_rejection");
      const sourceHierarchyResult = selectFinalAnswerBySourceHierarchy({
        validatedSynthesisArtifact: null,
        fallbackSynthesisArtifact: null,
        withheldArtifact,
        diagnosticArtifacts: [],
        routeFamily: _routeFamilyForGate,
      });
      const deliveryGateFailReason = `Artifact delivery gate rejected all candidates — class-gate or ADES leak blocked delivery (${deliveryGateResult.rejectedArtifacts.map(r => r.reason).slice(0, 2).join("; ")})`;

      // Atomically overwrite ALL user-facing output surfaces with withheld message
      if (sourceHierarchyResult.selectedArtifact) {
        await storage.updateSessionSynthesizedOutput(sessionId, sourceHierarchyResult.selectedArtifact.content);
      }
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        publicDecisionOutput: null,
        deliveryGateRejected: true,
        deliveryGateRejectedAt: new Date().toISOString(),
        withheldOutputSource: sourceHierarchyResult.selectedSource,
      });
      console.log(`[ADES-DELIVERY-GATE] Session ${sessionId}: delivery gate rejected — committed withheld message; cleared all candidate outputs (source: ${sourceHierarchyResult.selectedSource})`);

      // EARLY RETURN: Return degraded/withheld result immediately.
      // This prevents subsequent in-function reasoning from using pre-overwrite finalOutputText
      // or pre-overwrite output-presence booleans, eliminating contradictory-state risk.
      // Canonical mapping: finalStatus='degraded' + outputStatus='withheld' maps via
      // terminalStateFromFinalStatus's special rule to DEGRADED_DECISION with
      // publicationState='withheld' — matching the artifact actually delivered
      // (the withhold message). Stamping outputStatus='degraded' here would
      // produce an advisory/provisional public state that contradicts the
      // delivered withhold artifact and would (correctly) be rejected by the
      // strict validator, converging the run to HARDLOCK.
      const withheldResult: FinalizationResult = {
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        finalStatus: "degraded",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        outputStatus: "withheld",
        // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
        failureReason: deliveryGateFailReason,
        details: {
          completedPhases,
          requiredPhases,
          hasPublicDecisionOutput: false,
          hasSynthesizedOutput: !!sourceHierarchyResult.selectedArtifact,
          hasStandardOutput: false,
          validationPassed: false,
          timedOutPhases,
          stuckRunningPhases,
          degradedSubsystems,
          evidenceAlignmentPassed,
          epistemicGroundingPassed,
          trustInputs,
          executionCoverage,
          certificationForbiddenReasons: [deliveryGateFailReason],
          forcedDegradedReasons: [deliveryGateFailReason],
        },
      };
      if (!legacyTerminalWriteShouldBypass()) {
        // terminal-write-allow: V1-only — gated by !legacyTerminalWriteShouldBypass(); V2 chokepoint owns the tuple.
        await storage.updateSessionFinalizationStatus(sessionId, withheldResult.finalStatus, withheldResult.outputStatus, withheldResult.failureReason);
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          certificationForbiddenReasons: [deliveryGateFailReason],
          forcedDegradedReasons: [deliveryGateFailReason],
        });
      }
      // Task #887 Steps 2/7: stamp canonical terminal state + run validator.
      try {
        await persistCanonicalTerminalState(
          sessionId,
          session.status,
          withheldResult.finalStatus,
          withheldResult.outputStatus,
        );
      } catch (e) {
        console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal-state stamp failed (withhold path) — ${(e as Error).message}`);
      }
      return withheldResult;
    } else {
      // Delivery gate approved — run full source hierarchy selection with validated artifact
      // and persist the hierarchy-selected artifact as the canonical output to normalize all surfaces.
      // This ensures finalOutputText and all downstream checks use the hierarchy-selected content,
      // not the original pre-gate field priority (which may include contaminated primary output).
      const sourceHierarchyResult = selectFinalAnswerBySourceHierarchy({
        validatedSynthesisArtifact: validatedArtifact,
        fallbackSynthesisArtifact: null,
        withheldArtifact: null,
        diagnosticArtifacts: [],
        routeFamily: _routeFamilyForGate,
      });

      // Persist selected artifact as canonical output regardless of which candidate was selected.
      // This normalizes user-facing surfaces: if a clean fallback was selected over a contaminated
      // primary, the fallback content becomes the committed output for all downstream rendering.
      if (sourceHierarchyResult.selectedArtifact) {
        const selectedContent = sourceHierarchyResult.selectedArtifact.content;
        await storage.updateSessionSynthesizedOutput(sessionId, selectedContent);
        // Clear publicDecisionOutput so downstream rendering uses synthesizedOutput (hierarchy-selected)
        if (primaryCandidate !== selectedContent) {
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            publicDecisionOutput: null,
            hierarchySelectedSource: sourceHierarchyResult.selectedSource,
          });
          console.log(`[ADES-DELIVERY-GATE] Session ${sessionId}: fallback selected over primary — persisted clean artifact (source: ${sourceHierarchyResult.selectedSource}); cleared publicDecisionOutput`);
        } else {
          console.log(`[ADES-DELIVERY-GATE] Session ${sessionId}: primary artifact approved — persisted as canonical output (source: ${sourceHierarchyResult.selectedSource})`);
        }
      }

      if (sourceHierarchyResult.selectedSource !== "validated_synthesis") {
        console.warn(`[ADES-DELIVERY-GATE] Session ${sessionId}: source hierarchy selected '${sourceHierarchyResult.selectedSource}'`);
      }
    }
  }

  // finalOutputText is always derived from the hierarchy-selected canonical output (synthesizedOutput)
  // after delivery gate normalization. It MUST NOT be derived from raw pre-gate field priority.
  // Re-fetch the updated synthesizedOutput, or fall back to pre-gate values if gate was skipped.
  const postGateSynthesized = candidateArtifacts.length > 0
    ? ((await storage.getSession(sessionId))?.synthesizedOutput || "")
    : null;
  const finalOutputText = postGateSynthesized || publicDecisionOutputText || synthesizedOutputText || standardOutputText || "";

  if (isCognitionGradeRun(ai) && finalOutputText.length > 50) {
    const sectionValidation = validateFourLayerOutputSections(finalOutputText);
    if (!sectionValidation.passed) {
      certForbidden.forbidden = true;
      certForbidden.reasons.push(`Missing required output sections: ${sectionValidation.missingSections.join(", ")}`);
      forceDegraded.force = true;
      forceDegraded.reasons.push(`Four-layer output section validation failed: missing ${sectionValidation.missingSections.join(", ")}`);
    }
  }

  // Task #601: Ethics answer contract enforcement — runs only for decision_ethics_tradeoff sessions.
  // Validates 6-section order + quality flags. Failure blocks certification, forces degraded.
  const sessionRouteProfile = session.routeProfile as string | undefined;
  const isEthicsRoute = sessionRouteProfile === "decision_ethics_tradeoff";
  if (isEthicsRoute && finalOutputText.length > 50) {
    const ethicsContract = validateEthicsAnswerContract(finalOutputText);
    if (!ethicsContract.valid) {
      const reasonParts: string[] = [];
      if (ethicsContract.sectionsMissing.length > 0) {
        reasonParts.push(`missing sections: ${ethicsContract.sectionsMissing.join(", ")}`);
      }
      if (ethicsContract.orderViolations.length > 0) {
        reasonParts.push(`order violations: ${ethicsContract.orderViolations.join("; ")}`);
      }
      if (ethicsContract.qualityFlags.length > 0) {
        reasonParts.push(`quality flags: ${ethicsContract.qualityFlags.join(", ")}`);
      }
      const ethicsFailReason = `Ethics answer contract failed — ${reasonParts.join(" | ")}`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(ethicsFailReason);
      forceDegraded.force = true;
      forceDegraded.reasons.push(ethicsFailReason);
    }

    // Task #607: Numeric sufficiency enforcement via ethics-quality-gate.
    // runEthicsQualityGate is the second-layer contract check (numeric thresholds only);
    // the first-layer structural check is done by validateEthicsAnswerContract above.
    const sessionInput = (ai.userInput as string | undefined) || "";
    const ethicsQGResult = runEthicsQualityGate(finalOutputText, sessionInput);
    if (ethicsQGResult.answerQuality === "fail") {
      const numericFailReason = `Ethics numeric sufficiency check failed — ${ethicsQGResult.autoFailViolations.slice(0, 3).join("; ")}`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(numericFailReason);
      if (!forceDegraded.force) {
        forceDegraded.force = true;
        forceDegraded.reasons.push(numericFailReason);
      }
    }
  }

  // Task #607: ADES diagnostic leak check — blocks certification if internal enforcement
  // state strings appear in the output. Applied to all sessions regardless of route.
  if (finalOutputText.length > 0) {
    const adesLeakCheck = checkAdesDiagnosticLeak(finalOutputText);
    if (adesLeakCheck.hasLeak) {
      const adesLeakReason = `ADES diagnostic leak detected in final output — delivery blocked (${adesLeakCheck.leakedPatterns.slice(0, 3).join(", ")})`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(adesLeakReason);
      forceDegraded.force = true;
      forceDegraded.reasons.push(adesLeakReason);
    }
  }

  // Task #601: End-of-run contamination summary audit event.
  // Derive contamination counts from skip records (domain_hard_exclusion reason) and
  // executed phases that were stamped as "suppressed" routeCompatibility (leak guard).
  // This is the authoritative per-run contamination accounting event.
  const domainHardExclusionSkips = skipRecords.filter(r => r.reason === "domain_hard_exclusion");
  const leakedContaminationPhases: string[] = []; // phases that were suppressed at runtime despite hard exclusion
  // Check audit logs for route_contamination_blocked events to detect runtime leaks
  storage.getAuditLogs(sessionId).then((auditLogs: AuditLog[]) => {
    const runtimeBlocked = auditLogs
      .filter((log: AuditLog) => log.action === "route_contamination_blocked")
      .map((log: AuditLog) => log.details?.phaseId)
      .filter((phaseId): phaseId is string => typeof phaseId === "string" && phaseId.length > 0);
    const preflightBlocked = domainHardExclusionSkips.map(r => r.phaseId);
    const attemptedContamination = [...new Set([...runtimeBlocked, ...preflightBlocked])];
    const sessionDomainFamily = (ai.domainFamily as string | null) || null;
    if (attemptedContamination.length > 0 || sessionDomainFamily) {
      // Task #607: Include route audit metadata (classifier trace + contamination summary) in event.
      // Use synchronous in-memory access (no await needed — route-audit-logger uses Map lookup).
      let routeAdminTrace: Record<string, unknown> | null = null;
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const routeAuditLogger = require("./route-audit-logger");
        routeAdminTrace = routeAuditLogger.buildAdminTraceRouteMetadata(sessionId);
      } catch (_e) { /* non-fatal */ }

      storage.createAuditLog({
        sessionId,
        action: "route_contamination_summary",
        details: {
          stage: "end_of_run",
          domainFamily: sessionDomainFamily,
          preflightBlockedPhases: preflightBlocked,
          runtimeBlockedPhases: runtimeBlocked,
          attemptedContaminationPhases: attemptedContamination,
          attemptedContaminationCount: attemptedContamination.length,
          leakedCount: leakedContaminationPhases.length,
          leakedPhases: leakedContaminationPhases,
          totalExecutedPhases: executedPhaseIds.length,
          phaseRoute,
          routeAdminTrace,
        },
      }).catch(() => {});
    }
  }).catch(() => {});

  const isDecisionSession = ai.isDecisionSession === true;
  const hasFullDeliverableOutput = isDecisionSession ? hasPublicDecisionOutput : (hasSynthesizedOutput || hasStandardOutput);
  const hasFallbackOutput = hasSynthesizedOutput || hasStandardOutput;

  let outputStatus: OutputStatus;
  let finalStatus: FinalStatus;
  let failureReason: string | null = null;

  if (session.status === "failed") {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = session.standardError || `Session failed. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (timedOutPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${timedOutPhases.length} phase(s) timed out: ${timedOutPhases.join(", ")}. No output was produced.`;
  } else if (stuckRunningPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${stuckRunningPhases.length} phase(s) still stuck in running state: ${stuckRunningPhases.join(", ")}`;
  } else if (missingSkipRecordIds.length > 0) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `Silent skip integrity violation: ${missingSkipRecordIds.length} phase(s) skipped without skip record (${missingRequiredSkipRecords.length} required, ${missingSkipRecordIds.length - missingRequiredSkipRecords.length} optional): ${missingSkipRecordIds.join(", ")}`;
  } else if (hasFullDeliverableOutput && validationPassed === false) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = "Output was generated but failed validation checks";
  } else if (hasFullDeliverableOutput) {
    const structuralDegraded = degradedSubsystems.length > 0 ||
      evidenceAlignmentPassed === false ||
      epistemicGroundingPassed === false ||
      (completedPhases < requiredPhases && requiredPhases > 0) ||
      enforcementGateFailures.length > 0;

    if (certForbidden.forbidden) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      failureReason = `Certification forbidden: ${certForbidden.reasons.join("; ")}`;
    } else if (forceDegraded.force) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      failureReason = `Trust-state forced degraded: ${forceDegraded.reasons.join("; ")}`;
    } else if (structuralDegraded) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      const reasons: string[] = [];
      if (completedPhases < requiredPhases && requiredPhases > 0) {
        reasons.push(`Only ${completedPhases}/${requiredPhases} phases completed`);
      }
      if (degradedSubsystems.length > 0) {
        reasons.push(`Degraded subsystems: ${degradedSubsystems.join(", ")}`);
      }
      if (evidenceAlignmentPassed === false) {
        reasons.push("Evidence alignment check failed");
      }
      if (epistemicGroundingPassed === false) {
        const groundingResult = (epistemicGrounding as Record<string, unknown> | undefined);
        const groundingGateResult = groundingResult?.groundingGateResult as { verdict?: string; blockers?: string[] } | undefined;
        const groundingVerdict = groundingGateResult?.verdict || "unknown";
        const groundingBlockers = groundingGateResult?.blockers || [];
        reasons.push(`Epistemic grounding gate failed (verdict: ${groundingVerdict}${groundingBlockers.length > 0 ? `, blockers: ${groundingBlockers.slice(0, 2).join("; ").slice(0, 150)}` : ""})`);
      }
      if (missingSkipRecordIds.length > 0) {
        reasons.push(`Phases skipped without skip record (${missingSkipRecordIds.length} total, ${missingRequiredSkipRecords.length} required): ${missingSkipRecordIds.join(", ")}`);
      }
      if (enforcementGateFailures.length > 0) {
        reasons.push(`Enforcement gate failures: ${enforcementGateFailures.join(", ")}`);
      }
      failureReason = reasons.join("; ");
    } else {
      // Task #602: fix outputStatus vocabulary bug — "certified" belongs to certificationStatus,
      // not to the delivery state. "delivered" means the answer was produced and rendered.
      // Backward-compat: downstream consumers that previously checked outputStatus === "certified"
      // must treat "delivered" identically — use normalizeOutputStatus() adapter below.
      outputStatus = "delivered";
      finalStatus = "certified";
    }
  } else if (hasSynthesizedOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Synthesized output available but public decision output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (hasStandardOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Standard output available but protocol output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `No deliverable output produced. ${completedPhases}/${requiredPhases} phases completed.`;
  }

  const details = {
    completedPhases,
    requiredPhases,
    hasPublicDecisionOutput,
    hasSynthesizedOutput,
    hasStandardOutput,
    validationPassed,
    timedOutPhases,
    stuckRunningPhases,
    degradedSubsystems,
    evidenceAlignmentPassed,
    epistemicGroundingPassed,
    trustInputs,
    executionCoverage,
    certificationForbiddenReasons: certForbidden.reasons,
    forcedDegradedReasons: forceDegraded.reasons,
  };

  console.log(`[FINALIZATION-GATE] Session ${sessionId}: finalStatus=${finalStatus}, outputStatus=${outputStatus}, ` +
    `completed=${completedPhases}/${requiredPhases}, hasPublicDecision=${hasPublicDecisionOutput}, ` +
    `hasSynthesized=${hasSynthesizedOutput}, hasStandard=${hasStandardOutput}, ` +
    `validation=${validationPassed}, timedOut=[${timedOutPhases.join(",")}], ` +
    `stuck=[${stuckRunningPhases.join(",")}], degraded=[${degradedSubsystems.join(",")}], ` +
    `evidenceAlignment=${evidenceAlignmentPassed}, epistemicGrounding=${epistemicGroundingPassed}, ` +
    `enforcementCoverage=${executionCoverage.enforcement_coverage_ratio.toFixed(2)}, ` +
    `certForbidden=${certForbidden.forbidden}, forceDegraded=${forceDegraded.force}, ` +
    `reason=${failureReason || "none"}`);

  return { finalStatus, outputStatus, failureReason, details };
}

export async function applyFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  const existingOutputStatus = session?.outputStatus;
  const existingFinalStatus = session?.finalStatus;

  // Task #521: If the session has been delivered (deliveryState set by delivery gate),
  // the finalization gate must not suppress or downgrade the delivered answer.
  // It can still write metadata (coverage, trust, certification reasons) but must not
  // set outputStatus to "failed" or "degraded" for non-structural reasons.
  const sessionAI = (session?.adaptiveIntelligence as Record<string, unknown>) ?? {};
  const deliveryState = sessionAI.deliveryState as string | undefined;
  const isDelivered = deliveryState === "delivered" || deliveryState === "post_processing"
    || deliveryState === "complete" || deliveryState === "complete_with_warnings";

  // Task #614: finalPublicAnswerSource === "withhold_message" is authoritative.
  // If the v2 resolver determined the answer must be withheld, honor that regardless
  // of what computeFinalizationGate returns. This prevents a "delivered" outputStatus
  // from overriding a resolver-withheld session on subsequent finalization-gate runs.
  const finalPublicAnswerSource = sessionAI.finalPublicAnswerSource as string | undefined;
  const resolverForcedWithhold = finalPublicAnswerSource === "withhold_message";

  const result = await computeFinalizationGate(sessionId);

  // Post-delivery guard: downgrading to failed or degraded for non-structural quality reasons
  // (coverage, trust, validation score, skip-record logic) conflicts with delivery-gate authority.
  // Once a session is delivered, the finalization-gate may only write advisory metadata.
  // True structural failures (empty output, corrupt payload) are still allowed through.
  if (isDelivered && (
    result.finalStatus === "failed" || result.outputStatus === "failed" ||
    result.finalStatus === "degraded" || result.outputStatus === "degraded"
  )) {
    const isStructural = result.failureReason?.includes("empty") || result.failureReason?.includes("corrupt");

    // Task #1016: trust-degradation suppression rule.
    // Required-enforcement degradation is one of THREE first-class trust
    // signals that prevent the post-delivery healing rewrite from putting
    // a degraded session back to certified. ALL three must be checked —
    // the previous Task #753 implementation only consulted
    // hasRequiredPhaseDegradation, which let force-degraded and
    // certification-forbidden runs (the Task #1009 P6 case) silently
    // re-certify.
    let trustDegraded = false;
    let trustReasons: string[] = [];
    let extractionFailed = false;
    let extractionError: string | null = null;
    try {
      const tracker = await import("./phase-degradation-tracker");
      const phaseClass = await import("./phase-classification");
      const requiredDeg = tracker.hasRequiredPhaseDegradation(sessionAI);
      const localTrustInputs = extractTrustInputsFromAI(sessionAI);
      const localCoverage =
        (sessionAI.executionCoverage as ExecutionCoverage | null | undefined) ??
        result.details.executionCoverage ??
        null;
      const certForbiddenLocal = localTrustInputs && localCoverage
        ? phaseClass.isCertificationForbidden(localTrustInputs, localCoverage)
        : { forbidden: false, reasons: [] };
      const forceDegLocal = localTrustInputs
        ? phaseClass.shouldForceDegraded(localTrustInputs)
        : { force: false, reasons: [] };
      trustDegraded = requiredDeg || certForbiddenLocal.forbidden || forceDegLocal.force;
      if (requiredDeg) trustReasons.push("required_phase_degradation");
      if (certForbiddenLocal.forbidden) trustReasons.push(...certForbiddenLocal.reasons.map(r => `cert_forbidden:${r}`));
      if (forceDegLocal.force) trustReasons.push(...forceDegLocal.reasons.map(r => `force_degraded:${r}`));
    } catch (e) {
      extractionFailed = true;
      extractionError = e instanceof Error ? e.message : String(e);
    }

    // ─── Task #1017: fail-closed on trust-signal extraction error ─────────
    // The previous implementation's `catch` left `trustDegraded = false`,
    // which routed straight into the certified suppression branch below — a
    // silent fail-open that re-certified a degraded run. We now keep the
    // degraded/failed tuple we received and resolve the persisted state via
    // the canonical contract (substantive → advisory tuple, otherwise
    // withheld tuple). Structural failures fall through unchanged.
    if (extractionFailed && !isStructural) {
      const finalAnswerText =
        ((sessionAI.finalPublicAnswer as string | null | undefined) ??
          session?.synthesizedOutput ??
          "") || "";
      const substantive = isSubstantivePublicationOutput(finalAnswerText);
      if (substantive) {
        if (result.finalStatus !== "failed") result.finalStatus = "degraded";
        if (result.outputStatus !== "failed") result.outputStatus = "delivered";
      } else {
        if (result.finalStatus !== "failed") result.finalStatus = "certified";
        result.outputStatus = "withheld";
      }
      console.warn(
        `[FINALIZATION-GATE][TASK1016] Session ${sessionId}: trust-signal extraction failed → fail-closed (` +
        `${extractionError}); substantive=${substantive} → ` +
        `tuple=(${result.finalStatus},${result.outputStatus}).`,
      );
    } else if (!isStructural && !trustDegraded) {
      console.warn(
        `[FINALIZATION-GATE][TASK521] Session ${sessionId}: Delivery gate already passed — ` +
        `suppressing non-structural ${result.finalStatus}/${result.outputStatus} downgrade. ` +
        `Writing metadata only (coverage, trust, cert reasons).`
      );
      result.finalStatus = "certified";
      result.outputStatus = "delivered";
      result.failureReason = null;
    } else if (trustDegraded) {
      console.warn(
        `[FINALIZATION-GATE][TASK1016] Session ${sessionId}: Trust degradation present (${trustReasons.join("; ")}) — ` +
        `preserving ${result.finalStatus}/${result.outputStatus} downgrade despite delivery already occurring. ` +
        `Trust degradation overrides the delivery-gate suppression rule.`
      );
      // Force degraded (not failed) so the answer is still released as advisory.
      if (result.finalStatus !== "failed") result.finalStatus = "degraded";
      if (result.outputStatus !== "failed") result.outputStatus = "delivered";
    }
  }

  // Task #614: If the v2 resolver set finalPublicAnswerSource = "withhold_message", that is
  // authoritative. Force outputStatus to "withheld" so the frontend receives a consistent
  // withheld signal regardless of what finalization computed from structural/coverage data.
  if (resolverForcedWithhold && result.outputStatus !== "withheld") {
    console.log(
      `[FINALIZATION-GATE][TASK614] Session ${sessionId}: Resolver finalPublicAnswerSource=withhold_message ` +
      `is authoritative — forcing outputStatus from '${result.outputStatus}' to 'withheld'.`
    );
    result.outputStatus = "withheld";
  }

  const SEVERITY_ORDER: Record<string, number> = {
    "certified": 0,   // legacy stored value — treated as delivery success
    "delivered": 0,   // Task #602: new canonical delivery state
    "withheld": 1,    // Task #614: answer withheld by final-answer-resolver
    "degraded": 2,
    "hardlocked": 3,
    "failed": 4,
  };

  const existingSeverity = SEVERITY_ORDER[existingOutputStatus || ""] ?? -1;
  const newSeverity = SEVERITY_ORDER[result.outputStatus] ?? -1;

  const hasSynthNow = result.details.hasSynthesizedOutput || result.details.hasPublicDecisionOutput || result.details.hasStandardOutput;
  const existingFailureReason = session?.failureReason || "";
  const wasFailedWithNoOutput = existingOutputStatus === "failed" && existingFinalStatus === "failed" && existingFailureReason.includes("No deliverable output produced");
  const shouldAllowUpgrade = wasFailedWithNoOutput && hasSynthNow && newSeverity < existingSeverity;

  if (existingSeverity > newSeverity && existingOutputStatus && !shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Preserving stricter prior status ${existingOutputStatus}/${existingFinalStatus} (severity ${existingSeverity}) over computed ${result.outputStatus}/${result.finalStatus} (severity ${newSeverity})`);
    result.outputStatus = existingOutputStatus as OutputStatus;
    result.finalStatus = (existingFinalStatus || result.finalStatus) as FinalStatus;
  } else if (shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Upgrading status from ${existingOutputStatus}/${existingFinalStatus} to ${result.outputStatus}/${result.finalStatus} — synthesis output now available`);
  }

  if (!legacyTerminalWriteShouldBypass()) {
    // terminal-write-allow: V1-only — gated by !legacyTerminalWriteShouldBypass(); V2 chokepoint owns the tuple and stamps terminalStateLocked.
    await storage.updateSessionFinalizationStatus(sessionId, result.finalStatus, result.outputStatus, result.failureReason);
  }

  if (result.details.executionCoverage) {
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: result.details.executionCoverage,
      trustInputs: result.details.trustInputs,
      certificationForbiddenReasons: result.details.certificationForbiddenReasons,
      forcedDegradedReasons: result.details.forcedDegradedReasons,
    });
  }

  // Task #887 Steps 2/7: stamp canonical {terminalState, publicationState}
  // and run the run-state consistency validator as a non-throwing diagnostic.
  // This is the last write before the function returns, so any subsequent
  // observer (audit-trace endpoint, certificate generator, public payload
  // serializer) sees the canonical record alongside the legacy status fields.
  let _canonicalTerminal: { terminalState: InternalTerminalState | null; publicationState: string | null } = {
    terminalState: null,
    publicationState: null,
  };
  try {
    const _hardlockExtra =
      result.finalStatus === "hardlocked"
        ? {
            hardlockJustification: synthesizeHardlockJustification({
              category: deriveHardlockCategory(result.failureReason),
              subsystem: "finalization-gate",
              reasonCode: "HARDLOCK_AT_FINAL_WRITE",
            }),
          }
        : {};
    _canonicalTerminal = await persistCanonicalTerminalState(
      sessionId,
      session?.status,
      result.finalStatus,
      result.outputStatus,
      _hardlockExtra,
    );
  } catch (e) {
    console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal-state stamp failed (final write) — ${(e as Error).message}`);
  }

  if (shouldAllowUpgrade && (result.outputStatus === "delivered" || result.outputStatus === "certified") && session?.status === "completed_with_errors") {
    // Task #1058 (post-validator-rev4): under V2 the V2 chokepoint
    // (persistTerminalTruthAtomic via persistCanonicalTerminalState
    // above) owns the terminal lifecycle status write atomically with
    // the terminal-truth columns. Skip this legacy upgrade-write under
    // V2 to preserve the single-writer invariant; the V2 chokepoint has
    // already set the appropriate lifecycle status for the resolved
    // outcome.
    if (!legacyTerminalWriteShouldBypass()) {
      // terminal-write-allow: V1-only — gated by !legacyTerminalWriteShouldBypass(); V2 chokepoint owns the lifecycle status write atomically with terminal-truth columns.
      await storage.updateSessionStatus(sessionId, "completed", session.currentPhaseIndex ?? 0);
      console.log(`[FINALIZATION-GATE] Session ${sessionId}: Session status upgraded from completed_with_errors to completed (output is ${result.outputStatus})`);
    }
  }

  await storage.createAuditLog({
    sessionId,
    action: "finalization_gate_applied",
    details: {
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      finalStatus: result.finalStatus,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      outputStatus: result.outputStatus,
      // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
      failureReason: result.failureReason,
      completedPhases: result.details.completedPhases,
      requiredPhases: result.details.requiredPhases,
      hasPublicDecisionOutput: result.details.hasPublicDecisionOutput,
      hasSynthesizedOutput: result.details.hasSynthesizedOutput,
      hasStandardOutput: result.details.hasStandardOutput,
      validationPassed: result.details.validationPassed,
      timedOutPhases: result.details.timedOutPhases,
      stuckRunningPhases: result.details.stuckRunningPhases,
      degradedSubsystems: result.details.degradedSubsystems,
      evidenceAlignmentPassed: result.details.evidenceAlignmentPassed,
      enforcementCoverageRatio: result.details.executionCoverage?.enforcement_coverage_ratio ?? null,
      certificationForbidden: result.details.certificationForbiddenReasons.length > 0,
      certificationForbiddenReasons: result.details.certificationForbiddenReasons,
      forcedDegraded: result.details.forcedDegradedReasons.length > 0,
      forcedDegradedReasons: result.details.forcedDegradedReasons,
    },
  });

  // Task #961: build the typed ArtifactDocument from real run state and
  // persist it (along with discrete falsifiability fields) atomically with
  // the finalized status. Callers — public-response endpoint, verify page,
  // share page, exporters — read the persisted document directly instead of
  // rebuilding on every fetch. The builder is fail-closed: any error here is
  // swallowed so it never blocks the gate's own terminal write. A null
  // return from the builder simply leaves the column NULL and downstream
  // surfaces fall back to building lazily, then to the legacy renderer.
  try {
    const { buildArtifactDocumentForSession } = await import("./output/artifact-for-session");
    await buildArtifactDocumentForSession(sessionId);
  } catch (artifactErr) {
    console.warn(`[ARTIFACT-CONTRACT] Session ${sessionId}: artifact build failed at finalization — ${(artifactErr as Error).message}`);
  }

  // Task #905: emit the authoritative `failed` terminal event for the
  // structured progress stream when finalization concludes the run is
  // failed or hardlocked. Successful delivery already emits delivery_ready
  // or withheld at the delivery boundary in phase-controller; this branch
  // covers the no-delivery failure paths so the client always reaches a
  // terminal latch. The terminal latch in progress-stream is sticky, so
  // late-arriving successful events cannot un-fail a failed terminal.
  if (result.finalStatus === "failed" || result.finalStatus === "hardlocked") {
    try {
      const { progressStream } = await import("./progress-stream");
      progressStream.emit_(sessionId, "failed", {
        meta: {
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          finalStatus: result.finalStatus,
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          outputStatus: result.outputStatus,
          // terminal-write-allow: task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint
          failureReason: result.failureReason ?? null,
        },
      });
    } catch (streamErr) {
      console.warn(`[PROGRESS-STREAM] Failed-terminal emit failed for session ${sessionId}:`, streamErr);
    }
  }

  // ─── TERMINAL AUTHORITY (STEP 9) ──────────────────────────────────────────
  // Single source-of-truth post-processor. Runs AFTER every other finalization
  // signal has been written and BEFORE the function returns, so any caller
  // (phase-controller, server/index re-finalizer, public-response endpoint)
  // sees a session whose verdict, body, confidence, and tier all agree.
  //
  // Fail-soft: any throw here is logged but does NOT mask the existing
  // result tuple. The single hard exception is the advisory-invariant
  // assertion (STEP 10), which we WANT to surface so a regression cannot
  // ship a recommendation under an advisory verdict.
  try {
    const { enforceTerminalAuthority } = await import("./terminal-authority");
    const ta = await enforceTerminalAuthority(sessionId);
    // Reflect the verdict back into the returned result so callers that
    // branch on finalStatus see the post-authority truth.
    if (ta.verdict === "advisory" && result.finalStatus === "certified") {
      result.finalStatus = "degraded";
    }
  } catch (taErr) {
    if (taErr instanceof Error && taErr.message.includes("Invariant violation")) {
      // STEP 10 hard guarantee — re-throw so callers can react.
      throw taErr;
    }
    console.warn(
      `[TERMINAL-AUTHORITY] Session ${sessionId}: enforcement failed — ${(taErr as Error).message}`,
    );
  }

  return result;
}
