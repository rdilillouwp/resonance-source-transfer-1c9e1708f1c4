export type RequiredSeed = {
  name: string;
  run: () => Promise<unknown>;
};

export type RequiredSeedFailure = {
  name: string;
  reason: string;
};

/**
 * Runs startup seeds serially to avoid a cold-start burst of competing
 * database queries. All seeds are still attempted so operators receive the
 * complete failure set, and callers remain responsible for failing closed.
 */
export async function runRequiredSeedsSequentially(
  requiredSeeds: readonly RequiredSeed[],
): Promise<RequiredSeedFailure[]> {
  const failures: RequiredSeedFailure[] = [];

  for (const seed of requiredSeeds) {
    try {
      await seed.run();
    } catch (error) {
      failures.push({
        name: seed.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return failures;
}