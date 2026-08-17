/**
 * Resolves the controlled-arm worker count without importing the collector CLI.
 *
 * An explicit --concurrency value is authoritative even when multiple invite
 * codes are supplied.  This is required for readiness pilots, which deliberately
 * provide a code pool while serializing sessions to avoid provider throttling.
 */
export function resolveCollectorConcurrency(
  explicitValue: string | undefined,
  inviteCodeCount: number,
  defaultConcurrency = 1,
): number {
  if (!Number.isInteger(inviteCodeCount) || inviteCodeCount < 0) {
    throw new Error(`inviteCodeCount must be a non-negative integer; received ${inviteCodeCount}`);
  }
  if (!Number.isInteger(defaultConcurrency) || defaultConcurrency < 1) {
    throw new Error(`defaultConcurrency must be a positive integer; received ${defaultConcurrency}`);
  }

  if (explicitValue !== undefined) {
    const normalized = explicitValue.trim();
    if (!/^[1-9]\d*$/.test(normalized)) {
      throw new Error(`--concurrency must be a positive integer; received ${JSON.stringify(explicitValue)}`);
    }
    const parsed = Number(normalized);
    if (!Number.isSafeInteger(parsed)) {
      throw new Error(`--concurrency exceeds the safe integer range; received ${normalized}`);
    }
    return parsed;
  }

  return inviteCodeCount > 1 ? inviteCodeCount : defaultConcurrency;
}
