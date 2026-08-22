/**
 * Resolves the controlled-arm worker count without importing the collector CLI.
 *
 * Automatic concurrency is bounded by both invite-code capacity and the
 * provider-safe ceiling. An explicit --concurrency value may lower that plan
 * (for readiness pilots), but may never exceed either safety boundary.
 */
export const MAX_CONTROLLED_COLLECTOR_CONCURRENCY = 3;

export function resolveCollectorConcurrency(
  explicitValue: string | undefined,
  inviteCodeCount: number,
  defaultConcurrency = MAX_CONTROLLED_COLLECTOR_CONCURRENCY,
): number {
  if (!Number.isInteger(inviteCodeCount) || inviteCodeCount < 0) {
    throw new Error(`inviteCodeCount must be a non-negative integer; received ${inviteCodeCount}`);
  }
  if (!Number.isInteger(defaultConcurrency) || defaultConcurrency < 1) {
    throw new Error(`defaultConcurrency must be a positive integer; received ${defaultConcurrency}`);
  }

  const inviteCodeCapacity = inviteCodeCount === 0 ? 1 : inviteCodeCount;
  const safeConcurrencyCeiling = Math.min(
    inviteCodeCapacity,
    defaultConcurrency,
    MAX_CONTROLLED_COLLECTOR_CONCURRENCY,
  );

  if (explicitValue !== undefined) {
    const normalized = explicitValue.trim();
    if (!/^[1-9]\d*$/.test(normalized)) {
      throw new Error(`--concurrency must be a positive integer; received ${JSON.stringify(explicitValue)}`);
    }
    const parsed = Number(normalized);
    if (!Number.isSafeInteger(parsed)) {
      throw new Error(`--concurrency exceeds the safe integer range; received ${normalized}`);
    }
    if (parsed > safeConcurrencyCeiling) {
      throw new Error(
        `--concurrency=${parsed} exceeds the safe collector capacity of ${safeConcurrencyCeiling} ` +
        `(invite codes=${inviteCodeCount}, provider ceiling=${MAX_CONTROLLED_COLLECTOR_CONCURRENCY})`,
      );
    }
    return parsed;
  }

  return safeConcurrencyCeiling;
}
