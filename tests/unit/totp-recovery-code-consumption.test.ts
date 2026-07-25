/**
 * tests/unit/totp-recovery-code-consumption.test.ts
 *
 * Behavioral coverage for `DatabaseStorage.consumeRecoveryCode` (server/storage.ts).
 *
 * Two test layers:
 *   1. DB-mocked integration — calls the real `storage.consumeRecoveryCode`
 *      method via a mocked `server/db` module, verifying end-to-end behavior
 *      including audit event emission, the CAS conflict check, and the
 *      concurrent-retry semantics.
 *
 *   2. Pure-logic simulator — exercises the state machine contract in isolation
 *      (no I/O), used for exhaustive edge-case enumeration including the
 *      CAS-triggered retry path.
 *
 * The DB mock uses `vi.hoisted()` to ensure that mock function references are
 * available in the vi.mock factory (which is hoisted above all static imports).
 * This is the recommended vitest pattern when a factory needs to reference
 * variables that are used in test setup code (beforeEach / it blocks).
 *
 * CAS check semantics (mirrors storage.ts):
 *   Attempt 0: Compare (lockedCodes.length, lockedCodes[0]) against the
 *              pre-read snapshot. Any difference → CAS conflict → return false
 *              → retry with fresh locked row.
 *   Attempt 1: No CAS check. Use fresh locked row directly. Code absent →
 *              "already_used"; code present → consume.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  hashRecoveryCode,
  compareRecoveryCode,
} from "../../server/lib/auth/recovery-codes";

// ─────────────────────────────────────────────────────────────────────────────
// vi.hoisted() — runs BEFORE vi.mock factories so its return value is
// accessible both inside the factory and in test body / beforeEach.
// ─────────────────────────────────────────────────────────────────────────────

const {
  mockDbSelect,
  mockSelectFrom,
  mockSelectWhere,
  mockDbTransaction,
  mockDbInsert,
  mockInsertValues,
  mockInsertReturning,
  mockRetryQuery,
} = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockSelectFrom: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockDbTransaction: vi.fn(),
  mockDbInsert: vi.fn(),
  mockInsertValues: vi.fn(),
  mockInsertReturning: vi.fn(),
  mockRetryQuery: vi.fn(),
}));

// ─────────────────────────────────────────────────────────────────────────────
// vi.mock factory — references ONLY the vi.hoisted() values above.
// ─────────────────────────────────────────────────────────────────────────────

vi.mock("../../server/db", () => {
  mockDbSelect.mockReturnValue({ from: mockSelectFrom });
  mockSelectFrom.mockReturnValue({ where: mockSelectWhere });

  mockDbInsert.mockReturnValue({ values: mockInsertValues });
  mockInsertValues.mockReturnValue({ returning: mockInsertReturning });
  mockInsertReturning.mockResolvedValue([{
    id: 99, sessionId: null, action: "test", details: {}, createdAt: new Date(),
  }]);

  mockRetryQuery.mockImplementation((fn: () => unknown) => fn());

  return {
    db: {
      select: mockDbSelect,
      transaction: mockDbTransaction,
      insert: mockDbInsert,
    },
    retryQuery: mockRetryQuery,
  };
});

vi.mock("drizzle-orm", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  return {
    ...actual,
    eq: vi.fn(() => ({})),
    and: vi.fn(() => ({})),
    or: vi.fn(() => ({})),
    sql: Object.assign(
      ((..._args: unknown[]) => ({})) as unknown as typeof actual.sql,
      { raw: vi.fn(() => ({})) },
    ) as unknown as typeof actual.sql,
  };
});

// Import storage AFTER vi.mock — the hoisted mock intercepts server/db.
import { storage } from "../../server/storage";

// ─────────────────────────────────────────────────────────────────────────────
// DB-mocked integration tests
// ─────────────────────────────────────────────────────────────────────────────

describe("storage.consumeRecoveryCode — DB-mocked integration", () => {
  let currentCodes: string[] = [];
  let capturedUpdateCodes: Array<string[] | null> = [];
  let capturedAuditActions: string[] = [];

  /**
   * Wire up all mock implementations for a single test scenario.
   *
   * @param opts.txCodesOverrides — map of {transactionAttemptNumber: codesArray}
   *   controlling what the FOR UPDATE locked read returns on each attempt.
   *   Keys are 1-based (tx call 1, 2, …). Defaults to returning `currentCodes`.
   * @param opts.preReadCodes — override what the unlocked pre-read returns.
   *   Defaults to a snapshot of `currentCodes` at setupMocks() call time.
   */
  function setupMocks(opts: {
    txCodesOverrides?: Record<number, string[]>;
    preReadCodes?: string[];
  } = {}) {
    let txCallCount = 0;
    const preReadSnapshot = opts.preReadCodes ?? [...currentCodes];

    // Pre-read: unlocked SELECT (no FOR UPDATE).
    mockSelectWhere.mockResolvedValue([{ recoveryCodes: preReadSnapshot }]);

    // Audit insert: record the action string for assertion.
    mockInsertValues.mockImplementation((row: Record<string, unknown>) => {
      if (typeof row?.action === "string") capturedAuditActions.push(row.action);
      return { returning: mockInsertReturning };
    });

    // Transaction: each invocation uses its own per-call locked-read result.
    mockDbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      txCallCount++;
      const callNo = txCallCount;
      const codes =
        opts.txCodesOverrides?.[callNo] !== undefined
          ? opts.txCodesOverrides[callNo]
          : [...currentCodes];

      const txSelectFor = vi.fn().mockResolvedValue([{ recoveryCodes: codes }]);
      const txSelectWhere = vi.fn().mockReturnValue({ for: txSelectFor });
      const txSelectFrom = vi.fn().mockReturnValue({ where: txSelectWhere });
      const txSelect = vi.fn().mockReturnValue({ from: txSelectFrom });

      const txUpdateWhere = vi.fn().mockResolvedValue(undefined);
      const txUpdateSet = vi.fn().mockImplementation((data: Record<string, unknown>) => {
        const written = (data.recoveryCodes as string[] | null) ?? null;
        capturedUpdateCodes.push(written);
        if (written !== null) currentCodes = written;
        return { where: txUpdateWhere };
      });
      const txUpdate = vi.fn().mockReturnValue({ set: txUpdateSet });

      const tx = { select: txSelect, update: txUpdate, insert: mockDbInsert };
      return fn(tx);
    });
  }

  beforeEach(() => {
    currentCodes = [];
    capturedUpdateCodes = [];
    capturedAuditActions = [];

    mockDbSelect.mockReturnValue({ from: mockSelectFrom });
    mockSelectFrom.mockReturnValue({ where: mockSelectWhere });
    mockDbInsert.mockReturnValue({ values: mockInsertValues });
    mockInsertReturning.mockResolvedValue([{
      id: 99, sessionId: null, action: "test", details: {}, createdAt: new Date(),
    }]);
    mockRetryQuery.mockImplementation((fn: () => unknown) => fn());
  });

  // ── Happy path ──────────────────────────────────────────────────────────

  it('returns "consumed" when the submitted code matches a stored hash', async () => {
    const plain = "A1B2C3D4";
    currentCodes = [await hashRecoveryCode(plain)];
    setupMocks();

    const result = await storage.consumeRecoveryCode(1, plain);

    expect(result).toBe("consumed");
  });

  it("removes the consumed code from the DB — single code yields empty array", async () => {
    const plain = "DEADBEEF";
    currentCodes = [await hashRecoveryCode(plain)];
    setupMocks();

    await storage.consumeRecoveryCode(1, plain);

    expect(capturedUpdateCodes).toHaveLength(1);
    expect(capturedUpdateCodes[0]).toEqual([]);
  });

  it("removes only the matched code when multiple codes are stored", async () => {
    const plain = "AAAABBBB";
    const otherHash = await hashRecoveryCode("CCCCDDDD");
    const consumedHash = await hashRecoveryCode(plain);
    currentCodes = [consumedHash, otherHash];
    setupMocks();

    await storage.consumeRecoveryCode(1, plain);

    expect(capturedUpdateCodes[0]).toEqual([otherHash]);
  });

  it("emits totp_recovery_code_consumed audit event on success", async () => {
    const plain = "AUDITME1";
    currentCodes = [await hashRecoveryCode(plain)];
    setupMocks();

    await storage.consumeRecoveryCode(1, plain);

    expect(capturedAuditActions).toContain("totp_recovery_code_consumed");
  });

  // ── Wrong code ─────────────────────────────────────────────────────────

  it('returns "not_found" when submitted code matches no stored hash', async () => {
    currentCodes = [await hashRecoveryCode("STORED01")];
    setupMocks();

    const result = await storage.consumeRecoveryCode(1, "WRONGONE");

    expect(result).toBe("not_found");
  });

  it('returns "not_found" for an empty codes array', async () => {
    currentCodes = [];
    setupMocks();

    const result = await storage.consumeRecoveryCode(1, "A1B2C3D4");

    expect(result).toBe("not_found");
  });

  it("does not write to the DB when the code is wrong", async () => {
    currentCodes = [await hashRecoveryCode("RIGHTONE")];
    setupMocks();

    await storage.consumeRecoveryCode(1, "WRONGONE");

    expect(capturedUpdateCodes).toHaveLength(0);
  });

  it("emits totp_recovery_code_failed (not consumed) on wrong code", async () => {
    currentCodes = [await hashRecoveryCode("STORED00")];
    setupMocks();

    await storage.consumeRecoveryCode(1, "NOTRIGHT");

    expect(capturedAuditActions).toContain("totp_recovery_code_failed");
    expect(capturedAuditActions).not.toContain("totp_recovery_code_consumed");
  });

  // ── CAS conflict — array modified between pre-read and lock ────────────

  it("CAS mismatch on attempt 0 (array grew) → retries → consumes from fresh locked row", async () => {
    const plain = "CASGROW1";
    const hash = await hashRecoveryCode(plain);
    const extraHash = await hashRecoveryCode("XTRA0001");

    // Pre-read sees [hash] (length=1, first=hash).
    // Attempt 1 locked read: [hash, extraHash] — CAS mismatch (length 2 ≠ 1).
    // Attempt 2 locked read: [hash, extraHash] — no CAS; find hash → consume.
    setupMocks({
      preReadCodes: [hash],
      txCodesOverrides: { 1: [hash, extraHash], 2: [hash, extraHash] },
    });

    const result = await storage.consumeRecoveryCode(1, plain);

    expect(result).toBe("consumed");
  });

  it("CAS mismatch on attempt 0 (first hash changed) → retries → consumes from fresh locked row", async () => {
    const plain = "CASF1RST";
    const hash = await hashRecoveryCode(plain);
    const differentFirstHash = await hashRecoveryCode("DIFFFRST");

    // Pre-read sees [differentFirstHash, hash] — first hash = differentFirstHash.
    // Attempt 1 locked read: [hash, differentFirstHash] — first hash changed → CAS mismatch.
    // Attempt 2 locked read: [hash, differentFirstHash] — no CAS; find hash → consume.
    setupMocks({
      preReadCodes: [differentFirstHash, hash],
      txCodesOverrides: { 1: [hash, differentFirstHash], 2: [hash, differentFirstHash] },
    });

    const result = await storage.consumeRecoveryCode(1, plain);

    expect(result).toBe("consumed");
  });

  it("CAS mismatch on attempt 0 → attempt 1 code not found → already_used", async () => {
    const plain = "CASCNFLT";
    const hash = await hashRecoveryCode(plain);
    const otherHash = await hashRecoveryCode("OTHRCODE");

    // Pre-read sees [hash] (CAS fingerprint: length=1, first=hash).
    // Attempt 1: [hash, otherHash] — CAS mismatch (length 2 ≠ 1) → retry.
    // Attempt 2: [] — no CAS; code not found → already_used.
    setupMocks({
      preReadCodes: [hash],
      txCodesOverrides: { 1: [hash, otherHash], 2: [] },
    });

    const result = await storage.consumeRecoveryCode(1, plain);

    expect(result).toBe("already_used");
  });

  it("runs exactly 2 transaction attempts when CAS mismatch fires on attempt 0", async () => {
    const plain = "CNTCAS01";
    const hash = await hashRecoveryCode(plain);
    const extra = await hashRecoveryCode("EXTRA002");
    let txCount = 0;

    mockSelectWhere.mockResolvedValue([{ recoveryCodes: [hash] }]);
    mockDbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      txCount++;
      const codes = txCount === 1 ? [hash, extra] : [hash, extra];
      const txFor = vi.fn().mockResolvedValue([{ recoveryCodes: codes }]);
      const txWhere = vi.fn().mockReturnValue({ for: txFor });
      const txFrom = vi.fn().mockReturnValue({ where: txWhere });
      const txSel = vi.fn().mockReturnValue({ from: txFrom });
      const txUpd = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
      });
      return fn({ select: txSel, update: txUpd, insert: mockDbInsert });
    });

    await storage.consumeRecoveryCode(1, plain);

    expect(txCount).toBe(2);
  });

  // ── Concurrent consumption — locked-read misses ─────────────────────────

  it('returns "already_used" when pre-read found the code but both locked reads miss', async () => {
    const plain = "C0FFEE12";
    const hash = await hashRecoveryCode(plain);
    currentCodes = [hash];

    // Both locked-read attempts see empty array (CAS would fire on attempt 0
    // because length 0 ≠ 1, then attempt 1 also finds code absent).
    setupMocks({ txCodesOverrides: { 1: [], 2: [] } });

    const result = await storage.consumeRecoveryCode(1, plain);

    expect(result).toBe("already_used");
  });

  it("concurrent calls: exactly one gets consumed, the other gets already_used", async () => {
    const plain = "ONCONLY1";
    const hash = await hashRecoveryCode(plain);
    currentCodes = [hash];

    // Call-order controlled: tx-1 (caller A) passes CAS and finds code;
    // tx-2 (caller B attempt 0) sees empty array (CAS: length 0 ≠ 1);
    // tx-3 (caller B attempt 1) still sees empty array → already_used.
    setupMocks({ txCodesOverrides: { 1: [hash], 2: [], 3: [] } });

    const [r1, r2] = await Promise.all([
      storage.consumeRecoveryCode(1, plain),
      storage.consumeRecoveryCode(1, plain),
    ]);

    const sorted = [r1, r2].sort();
    expect(sorted).toEqual(["already_used", "consumed"]);
  });

  it("emits totp_recovery_code_failed (not consumed) when returning already_used", async () => {
    const plain = "AABBCCDD";
    const hash = await hashRecoveryCode(plain);
    currentCodes = [hash];
    setupMocks({ txCodesOverrides: { 1: [], 2: [] } });

    await storage.consumeRecoveryCode(1, plain);

    expect(capturedAuditActions).toContain("totp_recovery_code_failed");
    expect(capturedAuditActions).not.toContain("totp_recovery_code_consumed");
  });

  // ── Legacy plaintext detection ──────────────────────────────────────────

  it('returns "not_found" and emits legacy_recovery_codes_invalidated for a plaintext code', async () => {
    currentCodes = ["PLAINTEXT"];
    setupMocks();

    const result = await storage.consumeRecoveryCode(1, "PLAINTEXT");

    expect(result).toBe("not_found");
    expect(capturedAuditActions).toContain("legacy_recovery_codes_invalidated");
    expect(capturedAuditActions).toContain("totp_recovery_code_failed");
    expect(capturedAuditActions).not.toContain("totp_recovery_code_consumed");
  });

  it("nulls the codes array in the DB during legacy invalidation", async () => {
    currentCodes = ["BADPLAIN"];
    setupMocks();

    await storage.consumeRecoveryCode(1, "ANYTHING");

    expect(capturedUpdateCodes).toContain(null);
  });

  it("triggers invalidation when only some codes in the array lack a hash prefix (mixed array)", async () => {
    const goodHash = await hashRecoveryCode("GOODCODE");
    currentCodes = [goodHash, "BADPLAIN"];
    setupMocks();

    const result = await storage.consumeRecoveryCode(1, "GOODCODE");

    expect(result).toBe("not_found");
    expect(capturedAuditActions).toContain("legacy_recovery_codes_invalidated");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Pure-logic simulator — tests the state machine in isolation without any I/O.
//
// Mirrors the consumeRecoveryCode state machine including the CAS check:
//   - Attempt 0: CAS fingerprint check (length + first hash vs pre-read).
//     Mismatch → return false → retry.
//   - Attempt 1: No CAS check. Fresh locked state used directly.
// ─────────────────────────────────────────────────────────────────────────────

const KNOWN_HASH_PREFIXES = ["$2b$", "$2a$", "$argon2"];

function hasLegacyPlaintextCodes(codes: string[]): boolean {
  return codes.length > 0 &&
    codes.some((c) => !KNOWN_HASH_PREFIXES.some((p) => c.startsWith(p)));
}

async function findMatchIndex(submitted: string, codes: string[]): Promise<number> {
  for (let i = 0; i < codes.length; i++) {
    if (await compareRecoveryCode(submitted, codes[i])) return i;
  }
  return -1;
}

/**
 * Mirror of the consumeRecoveryCode state machine with injectable I/O.
 *
 * @param preReadCodes  — codes the unlocked pre-read returns
 * @param txCodesSeq    — per-attempt locked-read result (index 0 = attempt 0,
 *                        index 1 = attempt 1 / retry)
 * @param submitted     — the code the user submitted
 * @param emitted       — accumulates audit action names emitted
 */
async function simulateConsume(
  preReadCodes: string[],
  txCodesSeq: string[][],
  submitted: string,
  emitted: string[],
): Promise<"consumed" | "not_found" | "already_used"> {
  if (hasLegacyPlaintextCodes(preReadCodes)) {
    emitted.push("legacy_recovery_codes_invalidated", "totp_recovery_code_failed");
    return "not_found";
  }

  const preMatch = await findMatchIndex(submitted, preReadCodes);
  if (preMatch === -1) {
    emitted.push("totp_recovery_code_failed");
    return "not_found";
  }

  // CAS fingerprint captured from pre-read.
  const casLength = preReadCodes.length;
  const casFirstHash = preReadCodes[0] ?? null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const lockedCodes = txCodesSeq[attempt] ?? [];

    // Attempt 0: CAS conflict check.
    if (attempt === 0) {
      const lockedFirstHash = lockedCodes[0] ?? null;
      if (lockedCodes.length !== casLength || lockedFirstHash !== casFirstHash) {
        // Array modified between pre-read and lock — retry.
        continue;
      }
    }

    // Find and consume.
    const matchIndex = await findMatchIndex(submitted, lockedCodes);
    if (matchIndex !== -1) {
      emitted.push("totp_recovery_code_consumed");
      return "consumed";
    }
  }

  emitted.push("totp_recovery_code_failed");
  return "already_used";
}

describe("simulateConsume — standard consumption (no CAS conflict)", () => {
  it('returns "consumed" when both pre-read and locked read find the code', async () => {
    const plain = "A1B2C3D4";
    const hash = await hashRecoveryCode(plain);
    const emitted: string[] = [];
    const result = await simulateConsume([hash], [[hash]], plain, emitted);
    expect(result).toBe("consumed");
    expect(emitted).toEqual(["totp_recovery_code_consumed"]);
  });
});

describe("simulateConsume — wrong code (not_found)", () => {
  it('returns "not_found" when submitted code matches no hash', async () => {
    const hash = await hashRecoveryCode("REALCODE");
    const emitted: string[] = [];
    const result = await simulateConsume([hash], [[hash]], "WRONGONE", emitted);
    expect(result).toBe("not_found");
    expect(emitted).toEqual(["totp_recovery_code_failed"]);
  });

  it('returns "not_found" for an empty codes array', async () => {
    const emitted: string[] = [];
    const result = await simulateConsume([], [[], []], "ANYTHNG1", emitted);
    expect(result).toBe("not_found");
  });
});

describe("simulateConsume — CAS conflict (array modified between pre-read and lock)", () => {
  it("CAS mismatch (length grew) → retry with fresh row → code found → consumed", async () => {
    const plain = "CASGROW2";
    const hash = await hashRecoveryCode(plain);
    const extra = await hashRecoveryCode("XTRA9999");
    const emitted: string[] = [];

    // Pre-read: [hash] (CAS: length=1, first=hash)
    // Attempt 0 locked: [hash, extra] — length 2 ≠ 1 → CAS mismatch → retry
    // Attempt 1 locked: [hash, extra] — no CAS; find hash → consume
    const result = await simulateConsume([hash], [[hash, extra], [hash, extra]], plain, emitted);

    expect(result).toBe("consumed");
    expect(emitted).toEqual(["totp_recovery_code_consumed"]);
  });

  it("CAS mismatch (first hash changed) → retry with fresh row → code found → consumed", async () => {
    const plain = "CASF1RST";
    const hash = await hashRecoveryCode(plain);
    const otherHash = await hashRecoveryCode("OTHRHASH");
    const emitted: string[] = [];

    // Pre-read: [otherHash, hash] (first = otherHash)
    // Attempt 0 locked: [hash, otherHash] — first hash changed → CAS mismatch → retry
    // Attempt 1 locked: [hash, otherHash] — no CAS; find hash → consume
    const result = await simulateConsume(
      [otherHash, hash],
      [[hash, otherHash], [hash, otherHash]],
      plain,
      emitted,
    );

    expect(result).toBe("consumed");
    expect(emitted).toEqual(["totp_recovery_code_consumed"]);
  });

  it("CAS mismatch on attempt 0 → retry → code absent → already_used", async () => {
    const plain = "CASCNFL2";
    const hash = await hashRecoveryCode(plain);
    const extra = await hashRecoveryCode("XTRA8888");
    const emitted: string[] = [];

    // Pre-read: [hash] (CAS: length=1, first=hash)
    // Attempt 0 locked: [hash, extra] — length 2 ≠ 1 → CAS mismatch → retry
    // Attempt 1 locked: [] — no CAS; code absent → already_used
    const result = await simulateConsume([hash], [[hash, extra], []], plain, emitted);

    expect(result).toBe("already_used");
    expect(emitted).toEqual(["totp_recovery_code_failed"]);
  });
});

describe("simulateConsume — locked-read miss (concurrent consumption, no CAS)", () => {
  it('returns "consumed" when first locked attempt sees code (CAS passes)', async () => {
    const plain = "RACE0001";
    const hash = await hashRecoveryCode(plain);
    const emitted: string[] = [];
    const result = await simulateConsume([hash], [[hash], []], plain, emitted);
    expect(result).toBe("consumed");
  });

  it('returns "consumed" on retry when attempt 0 misses (CAS mismatch → retry finds code)', async () => {
    const plain = "RACE0002";
    const hash = await hashRecoveryCode(plain);
    const emitted: string[] = [];
    // Attempt 0: [] → CAS mismatch (length 0 ≠ 1) → retry
    // Attempt 1: [hash] → no CAS → consume
    const result = await simulateConsume([hash], [[], [hash]], plain, emitted);
    expect(result).toBe("consumed");
    expect(emitted).toEqual(["totp_recovery_code_consumed"]);
  });

  it('returns "already_used" when both locked attempts miss', async () => {
    const plain = "RACE0003";
    const hash = await hashRecoveryCode(plain);
    const emitted: string[] = [];
    const result = await simulateConsume([hash], [[], []], plain, emitted);
    expect(result).toBe("already_used");
    expect(emitted).toEqual(["totp_recovery_code_failed"]);
  });

  it("concurrent callers: first gets consumed, second gets already_used", async () => {
    const plain = "C0FFEE12";
    const hash = await hashRecoveryCode(plain);
    const emitted1: string[] = [];
    const emitted2: string[] = [];

    // Caller A: attempt 0 finds code (CAS passes, no concurrent mod yet)
    // Caller B: attempt 0 sees [] (CAS mismatch: length 0 ≠ 1) → retry;
    //           attempt 1 also sees [] → already_used
    const [r1, r2] = await Promise.all([
      simulateConsume([hash], [[hash], []], plain, emitted1),
      simulateConsume([hash], [[], []], plain, emitted2),
    ]);
    expect(r1).toBe("consumed");
    expect(r2).toBe("already_used");
  });
});

describe("simulateConsume — legacy plaintext detection", () => {
  it('returns "not_found" and emits legacy_recovery_codes_invalidated on plaintext', async () => {
    const emitted: string[] = [];
    const result = await simulateConsume(["PLAINTEXT"], [[], []], "PLAINTEXT", emitted);
    expect(result).toBe("not_found");
    expect(emitted).toContain("legacy_recovery_codes_invalidated");
    expect(emitted).toContain("totp_recovery_code_failed");
    expect(emitted).not.toContain("totp_recovery_code_consumed");
  });

  it("does not emit consumed on invalidation even if code would match", async () => {
    const emitted: string[] = [];
    const result = await simulateConsume(["ABCD1234"], [[], []], "ABCD1234", emitted);
    expect(result).toBe("not_found");
    expect(emitted).not.toContain("totp_recovery_code_consumed");
  });

  it("triggers invalidation when mixed array has any plaintext code", async () => {
    const goodHash = await hashRecoveryCode("GOODCODE");
    const emitted: string[] = [];
    const result = await simulateConsume([goodHash, "BADPLAIN"], [[], []], "GOODCODE", emitted);
    expect(result).toBe("not_found");
    expect(emitted).toContain("legacy_recovery_codes_invalidated");
  });
});
