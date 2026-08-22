/**
 * Idempotent seeding helper for official benchmark invite codes.
 *
 * Extracted from server/routes.ts seedDatabase() so the logic can be
 * unit-tested without pulling in the full Express application.
 *
 * Semantics (mirrors BENCH-BASELINE in routes.ts Task #1871):
 *   • Creates the code if absent.
 *   • Refreshes the expiry when within refreshWindowMs of expiration.
 *   • Tops up maxUses when remaining uses fall below minRemainingUses.
 *   • Always sets adaptiveCalibrationEnabled=false for automated harness use.
 *   • Always sets runMode=null and creditGrant=0.
 */

export interface BenchCodeStorage {
  getInviteCodeByCode(
    code: string,
  ): Promise<
    | { id: number; maxUses: number; useCount: number; expiresAt: Date | null | undefined }
    | undefined
  >;
  createInviteCode(
    label: string,
    maxUses: number,
    code: string,
    adaptiveCalibrationEnabled: boolean,
    runMode: string | null,
    creditGrant: number,
    expiresAt: Date,
  ): Promise<unknown>;
  updateInviteCodeForBenchmark(id: number, expiresAt: Date, maxUses: number): Promise<void>;
}

export interface SeedBenchmarkCodeOpts {
  /** Uses to set on creation; added to useCount on top-up. */
  maxUses: number;
  /** Refresh expiry when fewer than this many milliseconds remain. */
  refreshWindowMs: number;
  /** Trigger a top-up when remaining uses fall below this floor. */
  minRemainingUses: number;
  /** Target expiry date — used both on creation and on every refresh. */
  expiresAt: Date;
}

export const NATURALISTIC_BENCHMARK_CODES = [
  { code: "BENCH-NAT1", label: "Naturalistic benchmark — Human & Psychological Reasoning" },
  { code: "BENCH-NAT2", label: "Naturalistic benchmark — Quantitative & Business Reasoning" },
  { code: "BENCH-NAT3", label: "Naturalistic benchmark — Evidence & Causal Analysis" },
  { code: "BENCH-NAT4", label: "Naturalistic benchmark — Diagnostic & Organizational Reasoning" },
  { code: "BENCH-NAT5", label: "Naturalistic benchmark — Symbolic, Emotional & Integrated Reasoning" },
] as const;

/**
 * Idempotently ensures a single benchmark invite code exists in the database
 * with the given label and options.
 *
 * Returns:
 *   "created"   — code was absent and has been inserted.
 *   "refreshed" — code existed but needed expiry refresh and/or top-up.
 *   "ok"        — code existed and is healthy; nothing was written.
 */
export async function seedOfficialBenchmarkCode(
  s: BenchCodeStorage,
  code: string,
  label: string,
  opts: SeedBenchmarkCodeOpts,
): Promise<"created" | "refreshed" | "ok"> {
  const existing = await s.getInviteCodeByCode(code);

  if (!existing) {
    await s.createInviteCode(
      label,
      opts.maxUses,
      code,
      false,   // adaptiveCalibrationEnabled — must be false for automated harness
      null,    // runMode
      0,       // creditGrant
      opts.expiresAt,
    );
    return "created";
  }

  const nearExpiry = existing.expiresAt
    ? new Date(existing.expiresAt).getTime() < Date.now() + opts.refreshWindowMs
    : false;
  const remaining = existing.maxUses - existing.useCount;
  const needsTopUp = remaining < opts.minRemainingUses;

  if (nearExpiry || needsTopUp) {
    // Top-up: new ceiling = current consumed + full allowance.
    // Expiry-only refresh: keep existing maxUses unchanged.
    const newMaxUses = needsTopUp ? existing.useCount + opts.maxUses : existing.maxUses;
    await s.updateInviteCodeForBenchmark(existing.id, opts.expiresAt, newMaxUses);
    return "refreshed";
  }

  return "ok";
}
