#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Idempotent benchmark invite code provisioner — Task #1433, updated Task #1871.
//
// Creates a dedicated long-lived invite code for the benchmark harness,
// or tops up the remaining uses when the code exists but is running low.
//
// This script and the seedDatabase() call in server/routes.ts are two
// complementary provisioning paths:
//   • seedDatabase() runs on every server startup (including production deploy)
//     and ensures the code exists with 2-year expiry + 1000 uses.
//   • This script is called from scripts/post-merge.sh after every merge and
//     can also be run manually to top up the code outside a deploy cycle.
//
// Both paths are idempotent and safe to run concurrently.
//
// Retention-protection: sessions created via BENCH-BASELINE are automatically
// excluded from the stale-cleanup sweep because the `benchmark_eligible` column
// on the `sessions` table defaults to TRUE (see shared/schema.ts:2085) and
// the stale-cleanup query at server/storage.ts:2739 filters
//   NOT COALESCE(benchmark_eligible, FALSE).
// No additional per-code annotation is needed.
//
// Environment:
//   BENCH_CODE   custom invite code string  (default: BENCH-BASELINE)
//   BENCH_USES   minimum remaining uses to guarantee  (default: 100)
//   BENCH_TOPUP  uses to add when topping up an exhausted code  (default: 1000)
//
// Workflow command references (confirmed, no changes required):
//   scripts/benchmarks/competitive/collect-track2.ts  --invite-code BENCH-BASELINE
//   scripts/benchmarks/run-suite.ts                   --invite-code BENCH-BASELINE (default)
//
// Usage:
//   tsx scripts/benchmarks/ensure-bench-invite.ts
// ═══════════════════════════════════════════════════════════════════════════

import { db } from "../../server/db";
import { inviteCodes } from "../../shared/schema";
import { eq } from "drizzle-orm";

const CODE = process.env.BENCH_CODE ?? "BENCH-BASELINE";
const MIN_USES = Math.max(1, Number(process.env.BENCH_USES ?? 100));
const TOPUP_USES = Math.max(1, Number(process.env.BENCH_TOPUP ?? 1000));

async function main(): Promise<void> {
  const [existing] = await db
    .select()
    .from(inviteCodes)
    .where(eq(inviteCodes.code, CODE));

  if (!existing) {
    const expiresAt = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000);
    const [created] = await db
      .insert(inviteCodes)
      .values({
        code: CODE,
        label: "Benchmark harness — auto-provisioned (Task #1433)",
        maxUses: TOPUP_USES,
        useCount: 0,
        adaptiveCalibrationEnabled: false,
        expiresAt,
      })
      .returning();
    console.log(
      JSON.stringify({
        action: "created",
        code: created.code,
        maxUses: created.maxUses,
        useCount: created.useCount,
        remainingUses: created.maxUses - created.useCount,
        expiresAt: created.expiresAt,
      }),
    );
    return;
  }

  const remaining = existing.maxUses - existing.useCount;
  const nearExpiry = existing.expiresAt
    ? new Date(existing.expiresAt).getTime() < Date.now() + 30 * 24 * 60 * 60 * 1000
    : false;

  if (remaining >= MIN_USES && !nearExpiry) {
    console.log(
      JSON.stringify({
        action: "ok",
        code: existing.code,
        maxUses: existing.maxUses,
        useCount: existing.useCount,
        remainingUses: remaining,
        expiresAt: existing.expiresAt,
      }),
    );
    return;
  }

  const newMaxUses = remaining < MIN_USES ? existing.useCount + TOPUP_USES : existing.maxUses;
  const newExpiry = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000);
  const [updated] = await db
    .update(inviteCodes)
    .set({ maxUses: newMaxUses, expiresAt: newExpiry })
    .where(eq(inviteCodes.id, existing.id))
    .returning();
  console.log(
    JSON.stringify({
      action: "topped_up",
      code: updated.code,
      maxUses: updated.maxUses,
      useCount: updated.useCount,
      remainingUses: updated.maxUses - updated.useCount,
      previousRemaining: remaining,
      nearExpiryRefresh: nearExpiry,
      expiresAt: updated.expiresAt,
    }),
  );
}

import { pool } from "../../server/db";

main()
  .then(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  })
  .catch(async (e) => {
    console.error("[ensure-bench-invite] Error:", (e as Error).message ?? e);
    await pool.end().catch(() => {});
    process.exit(1);
  });
