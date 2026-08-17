import { describe, it, expect, afterAll } from "vitest";
import { pool } from "../../server/db";
import { storage } from "../../server/storage";
import { grantReward } from "../../server/lib/rewards";
import type { RewardType } from "../../shared/schema";

// Invite code IDs created in this test file — cleaned up in afterAll.
const _createdInviteCodeIds: number[] = [];

afterAll(async () => {
  if (_createdInviteCodeIds.length === 0) return;
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '30s'");
    // Delete in FK-safe order: rewards_claimed before invite_codes.
    await client.query(
      `DELETE FROM rewards_claimed WHERE invite_code_id = ANY($1::int[])`,
      [_createdInviteCodeIds],
    ).catch((e: unknown) =>
      console.warn("[reward-atomicity-cleanup] rewards_claimed:", (e as Error).message),
    );
    await client.query(
      `DELETE FROM audit_logs
       WHERE session_id IS NULL
         AND action = 'reward_granted'
         AND (details->>'inviteCodeId')::int = ANY($1::int[])`,
      [_createdInviteCodeIds],
    ).catch((e: unknown) =>
      console.warn("[reward-atomicity-cleanup] audit_logs:", (e as Error).message),
    );
    await client.query(
      `DELETE FROM invite_codes WHERE id = ANY($1::int[])`,
      [_createdInviteCodeIds],
    ).catch((e: unknown) =>
      console.warn("[reward-atomicity-cleanup] invite_codes:", (e as Error).message),
    );
  } finally {
    client.release();
  }
});

async function createTestInviteCode(maxUses = 10): Promise<number> {
  const code = await storage.createInviteCode(
    `test-reward-atomicity-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    maxUses,
  );
  _createdInviteCodeIds.push(code.id);
  return code.id;
}

/**
 * Run `tasks` with at most `maxConcurrent` in flight at once.
 * This prevents pool-exhaustion (pool max=20) while still running all
 * tasks concurrently relative to each other within the window.
 */
async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  maxConcurrent: number,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const idx = next++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: maxConcurrent }, worker));
  return results;
}

// Safe concurrency: leave headroom for pre-reads, audit log writes, and
// other test infrastructure. Pool max = 20; each transaction uses 1 slot.
const SAFE_CONCURRENT = 15;

describe("Reward grant atomicity", () => {
  it(
    "100 grants with bounded concurrency produce final maxUses = initial + 100 (no lost increments)",
    async () => {
      const TOTAL = 100;
      const INITIAL_MAX_USES = 5;

      const inviteCodeId = await createTestInviteCode(INITIAL_MAX_USES);

      // Use unique reward-type strings per call so the idempotency guard
      // (unique index on invite_code_id + reward_type) does not block any
      // grant — the purpose is to stress the atomic SQL increment itself.
      const tasks = Array.from({ length: TOTAL }, (_, i) => () =>
        grantReward(
          inviteCodeId,
          `test_concurrent_${i}` as RewardType,
          { testRun: true, index: i },
        ),
      );

      const results = await runWithConcurrency(tasks, SAFE_CONCURRENT);

      const successCount = results.filter((r) => r.granted).length;
      expect(successCount).toBe(TOTAL);

      const code = await storage.getInviteCodeById(inviteCodeId);
      expect(code).toBeDefined();
      // Every grant must have contributed exactly 1 to maxUses — no lost increments.
      expect(code!.maxUses).toBe(INITIAL_MAX_USES + TOTAL);
    },
    120_000,
  );

  it(
    "100 concurrent grants and 100 concurrent credit deductions reconcile exactly",
    async () => {
      const CONCURRENCY = 100;
      // Start with enough headroom so all deductions succeed even before
      // any grants land. Initial maxUses = 200 >> 100 deductions of cost 1.
      const INITIAL_MAX_USES = 200;

      const inviteCodeId = await createTestInviteCode(INITIAL_MAX_USES);

      const grantTasks = Array.from({ length: CONCURRENCY }, (_, i) => () =>
        grantReward(
          inviteCodeId,
          `test_mixed_grant_${i}` as RewardType,
          { testRun: true },
        ),
      );

      const deductTasks = Array.from({ length: CONCURRENCY }, () => () =>
        storage.deductInviteCodeCredits(inviteCodeId, 1),
      );

      // Interleave grant and deduct tasks so they overlap in the concurrency window.
      const allTasks: Array<() => Promise<{ granted?: boolean } | boolean>> = [];
      for (let i = 0; i < CONCURRENCY; i++) {
        allTasks.push(grantTasks[i]);
        allTasks.push(deductTasks[i]);
      }

      const allResults = await runWithConcurrency(allTasks, SAFE_CONCURRENT);

      const grantResults = allResults.filter((_, idx) => idx % 2 === 0) as Array<{ granted: boolean }>;
      const deductResults = allResults.filter((_, idx) => idx % 2 === 1) as boolean[];

      const successfulGrants = grantResults.filter((r) => r.granted).length;
      const successfulDeductions = deductResults.filter(Boolean).length;

      // Every grant uses a unique rewardType so all CONCURRENCY grants must succeed.
      expect(successfulGrants).toBe(CONCURRENCY);

      // All deductions must succeed — initial maxUses (200) >> 100 deductions.
      expect(successfulDeductions).toBe(CONCURRENCY);

      const code = await storage.getInviteCodeById(inviteCodeId);
      expect(code).toBeDefined();

      // maxUses must equal initial + all successful grants (atomic increments, no lost writes).
      expect(code!.maxUses).toBe(INITIAL_MAX_USES + successfulGrants);

      // useCount must equal all successful deductions.
      expect(code!.useCount).toBe(successfulDeductions);

      // Invariant: useCount must never exceed maxUses at rest.
      expect(code!.useCount).toBeLessThanOrEqual(code!.maxUses);
    },
    120_000,
  );

  it("invalid invite code ID throws and leaves unrelated invite codes untouched", async () => {
    const UNRELATED_MAX_USES = 42;
    const unrelatedId = await createTestInviteCode(UNRELATED_MAX_USES);

    // Use an ID that does not exist.
    const nonExistentId = 2_000_000_000;

    await expect(
      grantReward(nonExistentId, "referral"),
    ).rejects.toThrow(/not found/i);

    // The unrelated invite code must be completely untouched.
    const unrelated = await storage.getInviteCodeById(unrelatedId);
    expect(unrelated).toBeDefined();
    expect(unrelated!.maxUses).toBe(UNRELATED_MAX_USES);
  });

  it("every successful grant emits an audit record with operation=grantReward and atomic=true", async () => {
    const inviteCodeId = await createTestInviteCode(5);

    const result = await grantReward(inviteCodeId, "verified_profile", {
      testAudit: true,
    });
    expect(result.granted).toBe(true);

    // Retrieve the audit log written by grantReward.
    const client = await pool.connect();
    try {
      const { rows } = await client.query<{
        details: Record<string, unknown>;
      }>(
        `SELECT details FROM audit_logs
         WHERE session_id IS NULL
           AND action = 'reward_granted'
           AND (details->>'inviteCodeId')::int = $1
         ORDER BY id DESC
         LIMIT 1`,
        [inviteCodeId],
      );

      expect(rows.length).toBe(1);
      const details = rows[0].details;
      expect(details.inviteCodeId).toBe(inviteCodeId);
      expect(details.operation).toBe("grantReward");
      expect(details.atomic).toBe(true);
      expect(typeof details.delta).toBe("number");
      expect(details.delta).toBe(1);
      expect(typeof details.newMaxUses).toBe("number");
    } finally {
      client.release();
    }
  });
});
