/**
 * Task #2226: Independent proof re-verification library.
 *
 * Recomputes a session's proof chain from STORED phase-execution data
 * (phaseInputHash / phaseOutputHash / stepHash / stepHashTimestamp / proofVersion)
 * and delegates the comparison to the canonical verifier (verifyCanonicalProofChain).
 *
 * Hard rules (North Star P1/P2 + constitution #12/#13):
 *   - NEVER trusts a client-supplied chain. The only inputs are the session row
 *     and its persisted phase_executions.
 *   - NEVER synthesizes a placeholder hash (e.g. sha256("phaseId:status")). If a
 *     proof-bearing phase is missing its content hashes — or the timestamp a
 *     pre-v5 chain needs, or its recorded proof version — verification FAILS
 *     CLOSED with missingContent=true rather than inventing a value.
 *   - Sources protocolVersion / executionVersion from the session row using the
 *     exact same fallback the certificate generator applies ("1.1" / "legacy"),
 *     so the recomputation mirrors the inputs the chain was originally built with.
 *
 * Read-only. No LLM calls (constitution #14). Safe to call from any surface; the
 * surfaces themselves are wired in a later task in this chain.
 */
import { storage } from "../../../storage";
import type { PhaseExecution } from "@shared/schema";
import {
  verifyCanonicalProofChain,
  CURRENT_PROOF_VERSION,
  PROOF_VERSION_DETERMINISTIC,
} from "./step-hash";

export interface ProofRecheckResult {
  /** True only when every stored step hash matches the recomputation. */
  valid: boolean;
  /** Number of proof-bearing steps that were verified. */
  stepCount: number;
  /** Total phase_executions rows for the session (proof-bearing or not). */
  phaseExecutionCount: number;
  /** 1-indexed step where verification failed, or null. */
  failedAtStep: number | null;
  /** Human-readable failure reason (never contains user content), or null when valid. */
  reason: string | null;
  /** True when the chain could not be recomputed because stored content was missing. */
  missingContent: boolean;
  /** Proof version used for recomputation, or null when undeterminable. */
  proofVersion: number | null;
  /** Root hash after recomputation (equals the stored root iff valid), or null. */
  recomputedRootHash: string | null;
  /** Root hash as stored (last step hash in chain order), or null. */
  storedRootHash: string | null;
  verifiedAt: string;
}

function fail(
  partial: Partial<ProofRecheckResult> & { reason: string; missingContent: boolean },
  phaseExecutionCount: number,
): ProofRecheckResult {
  return {
    valid: false,
    stepCount: partial.stepCount ?? 0,
    phaseExecutionCount,
    failedAtStep: partial.failedAtStep ?? null,
    reason: partial.reason,
    missingContent: partial.missingContent,
    proofVersion: partial.proofVersion ?? null,
    recomputedRootHash: null,
    storedRootHash: partial.storedRootHash ?? null,
    verifiedAt: new Date().toISOString(),
  };
}

/** Parse the stored (text) step-hash timestamp into epoch ms; null if unparseable. */
function parseStepTimestamp(raw: string | null): number | null {
  if (raw === null || raw === "") return null;
  const asNumber = Number(raw);
  if (Number.isFinite(asNumber)) return asNumber;
  const asDate = Date.parse(raw);
  return Number.isNaN(asDate) ? null : asDate;
}

/**
 * Recompute and verify the proof chain for a single session from its own
 * persisted data. Fails closed on any missing content rather than fabricating.
 */
export async function recomputeAndVerifySessionProof(
  sessionId: number,
): Promise<ProofRecheckResult> {
  const session = await storage.getSession(sessionId);
  if (session === undefined) {
    return fail({ reason: "session not found", missingContent: true }, 0);
  }

  const allRows = await storage.getPhaseExecutions(sessionId);
  const phaseExecutionCount = allRows.length;

  // Proof-bearing rows are those that claim to be part of the chain (have a step hash).
  const proofRows = allRows
    .filter(
      (r): r is PhaseExecution & { stepHash: string } =>
        typeof r.stepHash === "string" && r.stepHash.length > 0,
    )
    .sort((a, b) => a.id - b.id);

  if (proofRows.length === 0) {
    return fail(
      { reason: "no proof-bearing phase executions (no stored step hashes)", missingContent: true },
      phaseExecutionCount,
    );
  }

  // A proof-bearing row with no recorded proof version cannot be verified: we
  // cannot pick the correct hashing algorithm. Fail closed rather than guess.
  const missingVersionRow = proofRows.find(
    r => r.proofVersion === null || r.proofVersion === undefined,
  );
  if (missingVersionRow) {
    return fail(
      {
        reason: `step (${missingVersionRow.phaseId}) has a stored step hash but no recorded proof version; cannot select verification algorithm`,
        missingContent: true,
        stepCount: proofRows.length,
      },
      phaseExecutionCount,
    );
  }

  // Proof version must be uniform across the chain; a mixed chain is not verifiable here.
  const versions = new Set(proofRows.map(r => r.proofVersion ?? CURRENT_PROOF_VERSION));
  if (versions.size > 1) {
    return fail(
      {
        reason: `inconsistent proof versions across chain: ${Array.from(versions).sort((a, b) => a - b).join(", ")}`,
        missingContent: false,
        stepCount: proofRows.length,
      },
      phaseExecutionCount,
    );
  }
  const proofVersion = proofRows[0].proofVersion ?? CURRENT_PROOF_VERSION;

  // Source protocol/execution version from the session row with the same fallback
  // the certificate generator uses, so recomputation mirrors the build inputs.
  const protocolVersion = session.protocolVersion || "1.1";
  const executionVersion = session.executionVersion || "legacy";
  const needsTimestamp = proofVersion < PROOF_VERSION_DETERMINISTIC;

  const chain: string[] = [];
  const steps: Array<{
    phaseId: string;
    phaseInputHash: string;
    phaseOutputHash: string;
    timestamp: number;
    provider?: string;
    protocolVersion?: string;
    executionVersion?: string;
  }> = [];

  for (let i = 0; i < proofRows.length; i++) {
    const row = proofRows[i];

    // FAIL CLOSED: never fabricate a content hash. If a proof-bearing phase is
    // missing its input/output hash, the chain cannot be honestly recomputed.
    if (!row.phaseInputHash || !row.phaseOutputHash) {
      return fail(
        {
          reason: `step ${i + 1} (${row.phaseId}) is missing stored content hash(es); cannot recompute without fabricating`,
          missingContent: true,
          failedAtStep: i + 1,
          stepCount: proofRows.length,
          proofVersion,
        },
        phaseExecutionCount,
      );
    }

    let timestamp = 0;
    if (needsTimestamp) {
      const parsed = parseStepTimestamp(row.stepHashTimestamp);
      if (parsed === null) {
        return fail(
          {
            reason: `step ${i + 1} (${row.phaseId}) is a pre-deterministic (v${proofVersion}) proof but has no usable stored timestamp; cannot recompute`,
            missingContent: true,
            failedAtStep: i + 1,
            stepCount: proofRows.length,
            proofVersion,
          },
          phaseExecutionCount,
        );
      }
      timestamp = parsed;
    }

    chain.push(row.stepHash);
    steps.push({
      phaseId: row.phaseId,
      phaseInputHash: row.phaseInputHash,
      phaseOutputHash: row.phaseOutputHash,
      timestamp,
      provider: row.providerUsed ?? undefined,
      protocolVersion,
      executionVersion,
    });
  }

  const storedRootHash = chain[chain.length - 1];
  const result = verifyCanonicalProofChain(chain, storedRootHash, steps, proofVersion);

  return {
    valid: result.valid,
    stepCount: result.stepCount,
    phaseExecutionCount,
    failedAtStep: result.failedAtStep,
    reason: result.reason,
    missingContent: false,
    proofVersion: result.proofVersion,
    recomputedRootHash: result.valid ? storedRootHash : null,
    storedRootHash,
    verifiedAt: result.verifiedAt,
  };
}
