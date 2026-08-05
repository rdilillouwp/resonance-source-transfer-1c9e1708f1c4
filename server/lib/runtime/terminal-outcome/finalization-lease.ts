export interface FinalizationLeaseState {
  claimId: string;
  heartbeatAt: string;
  stage: string;
  candidateSha256: string | null;
  generationId: number | null;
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
