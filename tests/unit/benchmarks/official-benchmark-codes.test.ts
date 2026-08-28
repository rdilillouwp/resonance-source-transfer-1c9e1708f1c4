/**
 * Task #2696 — Official benchmark invite code regression tests.
 *
 * Covers:
 *   1. Code creation when absent in DB (all three OC slots).
 *   2. Exact createInviteCode arguments: adaptiveCalibrationEnabled=false,
 *      runMode=null, creditGrant=0, correct code string, future expiresAt.
 *   3. Idempotent no-op when code is healthy (remaining >= floor, expiry far).
 *   4. Expiry refresh when within 30-day window.
 *   5. Top-up when remaining uses fall below the floor.
 *   6. newMaxUses computation on top-up (useCount + maxUses).
 *   7. maxUses preserved on expiry-only refresh (no top-up).
 *   8. Workflow command: exact codes BENCH-OC1,BENCH-OC2,BENCH-OC3 in .replit.
 *   9. Workflow command: restart-safe durable run root and resume are configured.
 */

import { describe, it, expect, vi, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  NATURALISTIC_BENCHMARK_CODES,
  seedOfficialBenchmarkCode,
  type BenchCodeStorage,
  type SeedBenchmarkCodeOpts,
} from "../../../server/lib/seed-benchmark-codes";

// ── helpers ─────────────────────────────────────────────────────────────────

function makeStorage(
  existing?: { id: number; maxUses: number; useCount: number; expiresAt: Date | null },
): {
  getInviteCodeByCode: ReturnType<typeof vi.fn>;
  createInviteCode: ReturnType<typeof vi.fn>;
  updateInviteCodeForBenchmark: ReturnType<typeof vi.fn>;
} & BenchCodeStorage {
  return {
    getInviteCodeByCode: vi.fn().mockResolvedValue(existing),
    createInviteCode: vi.fn().mockResolvedValue({}),
    updateInviteCodeForBenchmark: vi.fn().mockResolvedValue(undefined),
  };
}

const FAR_FUTURE = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000);
const NEAR_EXPIRY = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);   // 10 d — inside 30-d window
const FAR_EXPIRY  = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);   // 60 d — outside 30-d window

const BASE_OPTS: SeedBenchmarkCodeOpts = {
  maxUses: 1000,
  refreshWindowMs: 30 * 24 * 60 * 60 * 1000,
  minRemainingUses: 100,
  expiresAt: FAR_FUTURE,
};

// ── 1–2. Creation ────────────────────────────────────────────────────────────

describe("seedOfficialBenchmarkCode — creation (code absent)", () => {
  it.each(["BENCH-OC1", "BENCH-OC2", "BENCH-OC3"])(
    "returns 'created' for %s when no existing row",
    async (code) => {
      const s = makeStorage(undefined);
      const result = await seedOfficialBenchmarkCode(s, code, `label for ${code}`, BASE_OPTS);
      expect(result).toBe("created");
    },
  );

  it("calls createInviteCode exactly once per absent code", async () => {
    const s = makeStorage(undefined);
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "slot 1", BASE_OPTS);
    expect(s.createInviteCode).toHaveBeenCalledOnce();
    expect(s.updateInviteCodeForBenchmark).not.toHaveBeenCalled();
  });

  it("passes adaptiveCalibrationEnabled=false (arg[3])", async () => {
    const s = makeStorage(undefined);
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "slot 1", BASE_OPTS);
    const args: unknown[] = s.createInviteCode.mock.calls[0] as unknown[];
    // createInviteCode(label, maxUses, code, adaptiveCalibrationEnabled, runMode, creditGrant, expiresAt)
    expect(args[3]).toBe(false);
  });

  it("passes runMode=null (arg[4])", async () => {
    const s = makeStorage(undefined);
    await seedOfficialBenchmarkCode(s, "BENCH-OC2", "slot 2", BASE_OPTS);
    const args: unknown[] = s.createInviteCode.mock.calls[0] as unknown[];
    expect(args[4]).toBeNull();
  });

  it("passes creditGrant=0 (arg[5])", async () => {
    const s = makeStorage(undefined);
    await seedOfficialBenchmarkCode(s, "BENCH-OC3", "slot 3", BASE_OPTS);
    const args: unknown[] = s.createInviteCode.mock.calls[0] as unknown[];
    expect(args[5]).toBe(0);
  });

  it("passes the exact code string as arg[2]", async () => {
    for (const code of ["BENCH-OC1", "BENCH-OC2", "BENCH-OC3"] as const) {
      const s = makeStorage(undefined);
      await seedOfficialBenchmarkCode(s, code, "lbl", BASE_OPTS);
      const args: unknown[] = s.createInviteCode.mock.calls[0] as unknown[];
      expect(args[2]).toBe(code);
    }
  });

  it("passes opts.expiresAt as the expiry (arg[6])", async () => {
    const customExpiry = new Date(Date.now() + 500 * 24 * 60 * 60 * 1000);
    const s = makeStorage(undefined);
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", { ...BASE_OPTS, expiresAt: customExpiry });
    const args: unknown[] = s.createInviteCode.mock.calls[0] as unknown[];
    expect(args[6]).toBe(customExpiry);
  });
});

// ── 3. Idempotent no-op ──────────────────────────────────────────────────────

describe("seedOfficialBenchmarkCode — idempotent no-op (code healthy)", () => {
  it("returns 'ok' when remaining >= floor and expiry is far", async () => {
    const s = makeStorage({ id: 1, maxUses: 1000, useCount: 100, expiresAt: FAR_EXPIRY });
    const result = await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    expect(result).toBe("ok");
  });

  it("calls neither createInviteCode nor updateInviteCodeForBenchmark when healthy", async () => {
    const s = makeStorage({ id: 1, maxUses: 1000, useCount: 100, expiresAt: FAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    expect(s.createInviteCode).not.toHaveBeenCalled();
    expect(s.updateInviteCodeForBenchmark).not.toHaveBeenCalled();
  });

  it("treats null expiresAt as not-near-expiry (no expiry = never expires)", async () => {
    // remaining = 900 >= 100, expiresAt = null → nearExpiry = false, no top-up needed
    const s = makeStorage({ id: 2, maxUses: 1000, useCount: 100, expiresAt: null });
    const result = await seedOfficialBenchmarkCode(s, "BENCH-OC2", "lbl", BASE_OPTS);
    expect(result).toBe("ok");
    expect(s.updateInviteCodeForBenchmark).not.toHaveBeenCalled();
  });
});

// ── 4. Expiry refresh ────────────────────────────────────────────────────────

describe("seedOfficialBenchmarkCode — expiry refresh (near expiry, uses OK)", () => {
  it("returns 'refreshed' when expiry is within the refresh window", async () => {
    // remaining = 900 >= 100 (no top-up), but expiry is 10d away (inside 30d window)
    const s = makeStorage({ id: 3, maxUses: 1000, useCount: 100, expiresAt: NEAR_EXPIRY });
    const result = await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    expect(result).toBe("refreshed");
  });

  it("calls updateInviteCodeForBenchmark once on near-expiry", async () => {
    const s = makeStorage({ id: 3, maxUses: 1000, useCount: 100, expiresAt: NEAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    expect(s.updateInviteCodeForBenchmark).toHaveBeenCalledOnce();
    expect(s.createInviteCode).not.toHaveBeenCalled();
  });

  it("preserves existing maxUses when only expiry needs refresh (remaining >= floor)", async () => {
    // remaining = 900 — no top-up needed; maxUses should stay at 1000
    const s = makeStorage({ id: 3, maxUses: 1000, useCount: 100, expiresAt: NEAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    const [, , passedMaxUses] = s.updateInviteCodeForBenchmark.mock.calls[0] as [number, Date, number];
    expect(passedMaxUses).toBe(1000);
  });

  it("passes opts.expiresAt as the new expiry to updateInviteCodeForBenchmark", async () => {
    const s = makeStorage({ id: 3, maxUses: 1000, useCount: 100, expiresAt: NEAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    const [, passedExpiry] = s.updateInviteCodeForBenchmark.mock.calls[0] as [number, Date, number];
    expect(passedExpiry).toBe(BASE_OPTS.expiresAt);
  });
});

// ── 5–7. Top-up ──────────────────────────────────────────────────────────────

describe("seedOfficialBenchmarkCode — top-up (remaining uses below floor)", () => {
  it("returns 'refreshed' when remaining < minRemainingUses", async () => {
    // remaining = 50 < 100 → needs top-up
    const s = makeStorage({ id: 4, maxUses: 200, useCount: 150, expiresAt: FAR_EXPIRY });
    const result = await seedOfficialBenchmarkCode(s, "BENCH-OC3", "lbl", BASE_OPTS);
    expect(result).toBe("refreshed");
  });

  it("calls updateInviteCodeForBenchmark on top-up", async () => {
    const s = makeStorage({ id: 4, maxUses: 200, useCount: 150, expiresAt: FAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC3", "lbl", BASE_OPTS);
    expect(s.updateInviteCodeForBenchmark).toHaveBeenCalledOnce();
    expect(s.createInviteCode).not.toHaveBeenCalled();
  });

  it("sets newMaxUses = useCount + opts.maxUses on top-up", async () => {
    // useCount=150, opts.maxUses=1000 → newMaxUses=1150
    const s = makeStorage({ id: 4, maxUses: 200, useCount: 150, expiresAt: FAR_EXPIRY });
    await seedOfficialBenchmarkCode(s, "BENCH-OC3", "lbl", BASE_OPTS);
    const [, , passedMaxUses] = s.updateInviteCodeForBenchmark.mock.calls[0] as [number, Date, number];
    expect(passedMaxUses).toBe(150 + 1000);
  });

  it("triggers both top-up and expiry refresh simultaneously when both conditions are true", async () => {
    // remaining=50 < 100 AND expiry 10d away — both conditions fire at once
    const s = makeStorage({ id: 5, maxUses: 200, useCount: 150, expiresAt: NEAR_EXPIRY });
    const result = await seedOfficialBenchmarkCode(s, "BENCH-OC1", "lbl", BASE_OPTS);
    expect(result).toBe("refreshed");
    expect(s.updateInviteCodeForBenchmark).toHaveBeenCalledOnce();
    const [, , passedMaxUses] = s.updateInviteCodeForBenchmark.mock.calls[0] as [number, Date, number];
    expect(passedMaxUses).toBe(150 + 1000); // top-up takes precedence for maxUses
  });
});

// ── 8–9. Unified benchmark workflow invariants ───────────────────────────────

describe(".replit benchmark workflow command", () => {
  let args: string;

  beforeAll(() => {
    const content = fs.readFileSync(path.resolve(".replit"), "utf-8");
    // Extract the args line for the unified benchmark workflow.
    // TOML structure: name = "benchmark" ... args = "..."
    const match = content.match(
      /name\s*=\s*"benchmark"[\s\S]*?args\s*=\s*"([^"]+)"/,
    );
    if (!match) throw new Error("benchmark workflow not found in .replit");
    args = match[1];
  });

  it("uses the configured official invite-code pool", () => {
    const codesMatch = args.match(/--invite-codes\s+(\S+)/);
    expect(codesMatch, "--invite-codes flag not found in benchmark args").toBeTruthy();
    expect(codesMatch![1]).toBe("$BENCHMARK_INVITE_CODES");
  });

  it("provides the same official invite pool to the local readiness preflight", () => {
    const content = fs.readFileSync(path.resolve(".replit"), "utf-8");
    expect(content).toMatch(
      /BENCHMARK_INVITE_CODES\s*=\s*"BENCH-OC1,BENCH-OC2,BENCH-OC3"/,
    );
  });

  it("does not contain --run-dir (stale partial-run resume argument)", () => {
    expect(args).not.toContain("--run-dir");
  });

  it("uses persistent workspace state and resumes the active logical run", () => {
    expect(args).toContain("--run-root benchmarks/unified/runs");
    expect(args).toContain("--resume-active");
    expect(args).not.toContain("/tmp");
  });

  it("runs the historical and real-life benchmark sections", () => {
    expect(args).toContain("--sections historical,real-life");
  });

  it("runs the configured comparison model set against the published external server", () => {
    expect(args).toContain("--models resonance,gpt-5,claude-sonnet-4-5");
    expect(args).toContain("--server-mode external");
    expect(args).toContain("--base-url https://urbanwolfprotocol.com");
    expect(args).not.toContain("--server-mode managed");
    expect(args).not.toContain("127.0.0.1");
  });

  it("keeps the benchmark run bounded and reproducible", () => {
    expect(args).toContain("--repetitions 1");
    expect(args).toContain("--concurrency 3");
  });
});

describe("naturalistic benchmark invite-code pool", () => {
  it("defines one dedicated code for each of the five naturalistic tracks", () => {
    expect(NATURALISTIC_BENCHMARK_CODES.map(({ code }) => code)).toEqual([
      "BENCH-NAT1",
      "BENCH-NAT2",
      "BENCH-NAT3",
      "BENCH-NAT4",
      "BENCH-NAT5",
    ]);
  });

  it("includes the naturalistic pool in server startup provisioning", () => {
    const routes = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
    expect(routes).toContain("...NATURALISTIC_BENCHMARK_CODES");
  });
});
