export interface FinalizationLeaseState {
  claimId: string;
  heartbeatAt: string;
  stage: string;
  candidateSha256: string | null;
  generationId: number | null;
}

/**
 * Null-safe snapshot of the finalizationLease field stored in the session's
 * adaptive_intelligence JSONB blob. Every field is nullable so callers never
 * crash on malformed or legacy JSON.
 */
export interface FinalizationLeaseSnapshot {
  claimId: string | null;
  heartbeatAt: string | null;
  stage: string | null;
  candidateSha256: string | null;
  generationId: number | null;
}

/**
 * Safely reads the finalizationLease sub-object from the adaptive_intelligence
 * blob. Returns all-null when the blob is absent, malformed, or the field is
 * missing (legacy sessions written before lease tracking was added).
 *
 * Never throws — malformed JSON is treated as no-lease-present.
 */
export function readFinalizationLeaseSnapshot(
  adaptiveIntelligence: unknown,
): FinalizationLeaseSnapshot {
  const empty: FinalizationLeaseSnapshot = {
    claimId: null,
    heartbeatAt: null,
    stage: null,
    candidateSha256: null,
    generationId: null,
  };
  if (
    !adaptiveIntelligence ||
    typeof adaptiveIntelligence !== "object"
  ) {
    return empty;
  }
  const lease = (
    adaptiveIntelligence as Record<string, unknown>
  ).finalizationLease;
  if (!lease || typeof lease !== "object") {
    return empty;
  }
  const record = lease as Record<string, unknown>;
  return {
    claimId:
      typeof record.claimId === "string"
        ? record.claimId
        : null,
    heartbeatAt:
      typeof record.heartbeatAt === "string"
        ? record.heartbeatAt
        : null,
    stage:
      typeof record.stage === "string"
        ? record.stage
        : null,
    candidateSha256:
      typeof record.candidateSha256 === "string"
        ? record.candidateSha256
        : null,
    generationId:
      typeof record.generationId === "number" &&
      Number.isFinite(record.generationId)
        ? record.generationId
        : null,
  };
}

/**
 * Canonical resolver for the finalization stale-claim timeout.
 * Used by both finalization-watchdog.ts and routes.ts so the value
 * is derived from a single code path and both callers stay in sync.
 */
export function resolveFinalizationLeaseTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS ??
      "300000",
    10,
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : 300_000;
}

export async function refreshFinalizationLease(params: {
  storage: {
    patchAdaptiveIntelligence(
      sessionId: number,
      patch: Record<string, unknown>,
    ): Promise<unknown>;
  };
  sessionId: number;
  claimId: string;
  stage: string;
  candidateSha256?: string | null;
  generationId?: number | null;
}): Promise<void> {
  const lease: FinalizationLeaseState = {
    claimId: params.claimId,
    heartbeatAt: new Date().toISOString(),
    stage: params.stage,
    candidateSha256:
      params.candidateSha256 ?? null,
    generationId:
      params.generationId ?? null,
  };
  await params.storage.patchAdaptiveIntelligence(
    params.sessionId,
    {
      finalizationLease: lease,
    },
  );
}
