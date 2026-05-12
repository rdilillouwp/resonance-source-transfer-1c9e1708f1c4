#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Idempotent benchmark invite code provisioner — Task #1433.
//
// Creates a dedicated long-lived invite code for the benchmark harness,
// or tops up the remaining uses when the code exists but is running low.
// Designed to be called from the post-merge setup script so there is always
// a valid code available for baseline capture.
//
// Environment:
//   BENCH_CODE   custom invite code string  (default: BENCH-BASELINE)
//   BENCH_USES   minimum remaining uses to guarantee  (default: 50)
//   BENCH_TOPUP  uses to add when topping up an exhausted code  (default: 50)
//
// Usage:
//   tsx scripts/benchmarks/ensure-bench-invite.ts
// ═══════════════════════════════════════════════════════════════════════════

import { db } from "../../server/db";
import { inviteCodes } from "../../shared/schema";
import { eq } from "drizzle-orm";

const CODE = process.env.BENCH_CODE ?? "BENCH-BASELINE";
const MIN_USES = Math.max(1, Number(process.env.BENCH_USES ?? 50));
const TOPUP_USES = Math.max(1, Number(process.env.BENCH_TOPUP ?? 50));

async function main(): Promise<void> {
  const [existing] = await db
    .select()
    .from(inviteCodes)
    .where(eq(inviteCodes.code, CODE));

  if (!existing) {
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const [created] = await db
      .insert(inviteCodes)
      .values({
        code: CODE,
        label: "Benchmark harness — auto-provisioned (Task #1433)",
        maxUses: MIN_USES,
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
      }),
    );
    return;
  }

  const remaining = existing.maxUses - existing.useCount;
  if (remaining >= MIN_USES) {
    console.log(
      JSON.stringify({
        action: "ok",
        code: existing.code,
        maxUses: existing.maxUses,
        useCount: existing.useCount,
        remainingUses: remaining,
      }),
    );
    return;
  }

  const newMaxUses = existing.useCount + TOPUP_USES;
  const newExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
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
