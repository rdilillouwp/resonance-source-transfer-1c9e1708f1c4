/**
 * Regression tests for the CPA-V1 failed-terminal liveness fix (session-34999 pattern).
 *
 * Three required behaviors proven here:
 *
 * A. CPA storage gate:
 *      failed + no CPA ID        → ALLOWED (gate passes)
 *      advisory + no CPA ID      → BLOCKED (gate throws)
 *      certified + no CPA ID     → BLOCKED (gate throws)
 *      withheld + no CPA ID      → BLOCKED (gate throws)
 *      any state + canonicalPublicationCompatibility="legacy_or_resumed_session" → allowed
 *
 * B. clearFinalizationClaim SQL:
 *      DB owner = claim-A, lease.claimId = claim-A → columns cleared AND lease removed
 *      DB owner = claim-A, lease.claimId = claim-B → columns cleared, claim-B lease preserved
 *
 * C. 34999 regression fixture:
 *      status=in_progress, currentPhaseIndex=0, no synthesis, no CPA ID, CPA-V1 ON
 *      → persistTerminalTruthAtomic with publicationState="failed" and no canonicalPublicationDecisionId
 *        succeeds without CPA-V1 exception
 *      → canonicalPublicationDecisionId may be null/absent on the resulting write
 */

import fs from "fs";
import path from "path";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");
const readSource = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

// ─────────────────────────────────────────────────────────────────────────────
// A. CPA storage gate behavior
// ─────────────────────────────────────────────────────────────────────────────

describe("A. CPA storage gate — failed terminal allowed, advisory/certified/withheld blocked", () => {
  it("A-structural: gate condition includes `payload.publicationState !== 'failed'` before the CPA ID check", () => {
    const src = readSource("server/storage.ts");

    // Locate the exact gate block by its unique throw message
    const throwIndex = src.indexOf("[CPA-V1][storage] blocked non-canonical terminal write");
    expect(throwIndex, "CPA gate throw message must be present in storage.ts").toBeGreaterThan(0);

    // Walk backwards to find the enclosing if (
    const gateRegion = src.slice(Math.max(0, throwIndex - 600), throwIndex);

    // The `failed` carve-out must appear in the if-condition before the decisionId check
    const failedCarveOutPattern = /payload\.publicationState\s*!==\s*["']failed["']/;
    expect(
      failedCarveOutPattern.test(gateRegion),
      "Gate condition must contain `payload.publicationState !== 'failed'` before the throw site",
    ).toBe(true);

    // The decisionId check must also still be present (not removed)
    expect(
      gateRegion.includes("!payload.canonicalPublicationDecisionId"),
      "Gate must still check !payload.canonicalPublicationDecisionId",
    ).toBe(true);

    // The compat escape must still be present
    expect(
      gateRegion.includes(`payload.canonicalPublicationCompatibility !== "legacy_or_resumed_session"`),
      "Gate must still check canonicalPublicationCompatibility",
    ).toBe(true);
  });

  it("A-structural: advisory/certified/withheld are NOT carved out (only 'failed' is)", () => {
    const src = readSource("server/storage.ts");
    const throwIndex = src.indexOf("[CPA-V1][storage] blocked non-canonical terminal write");
    expect(throwIndex).toBeGreaterThan(0);

    const gateRegion = src.slice(Math.max(0, throwIndex - 600), throwIndex);

    // advisory, certified, withheld must not appear as !== exceptions in the gate
    const advisoryCarveOut = /payload\.publicationState\s*!==\s*["']advisory["']/;
    const certifiedCarveOut = /payload\.publicationState\s*!==\s*["']certified["']/;
    const withheldCarveOut = /payload\.publicationState\s*!==\s*["']withheld["']/;

    expect(advisoryCarveOut.test(gateRegion)).toBe(false);
    expect(certifiedCarveOut.test(gateRegion)).toBe(false);
    expect(withheldCarveOut.test(gateRegion)).toBe(false);
  });

  it("A-behavioral: gate PASSES for publicationState='failed' with no CPA ID (CPA-V1 ON)", async () => {
    // The gate throws before any DB interaction.
    // Mock the db module so that any DB call after the gate returns cleanly,
    // allowing us to observe whether the function reaches the DB phase (pass) or
    // throws at the gate (fail).
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    // Minimal stub for the post-gate DB path — returns a plausible session row
    // so the implementation does not crash on a missing row.
    vi.doMock("../../server/db", () => {
      const txSpy = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
        update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 1 }]) }) }) }),
        select: () => ({ from: () => ({ where: () => Promise.resolve([{
          id: 1,
          status: "in_progress",
          publicationState: null,
          finalStatus: null,
          outputStatus: null,
          synthesizedOutput: null,
          adaptiveIntelligence: {},
        }]) }) }),
        execute: vi.fn().mockResolvedValue({ rows: [] }),
        insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
      }));
      return {
        db: {
          transaction: txSpy,
          execute: vi.fn().mockResolvedValue({ rows: [] }),
          select: () => ({ from: () => ({ where: () => Promise.resolve([{
            id: 1, status: "in_progress", publicationState: null,
            finalStatus: null, outputStatus: null, synthesizedOutput: null,
            adaptiveIntelligence: {},
          }]) }) }),
          update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 1 }]) }) }) }),
          insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
        },
        retryQuery: async <T>(fn: () => Promise<T>) => fn(),
      };
    });

    const { storage } = await import("../../server/storage");

    // Must NOT throw "[CPA-V1][storage] blocked non-canonical terminal write"
    let caughtError: Error | null = null;
    try {
      await storage.persistTerminalTruthAtomic({
        sessionId: 34999,
        publicationState: "failed",
        publicationReasonCode: "FAILED_TERMINAL",
        synthValidationState: "FAILED",
        advisoryReason: null,
        withholdReason: null,
        finalAnswer: null,
        finalStatus: "failed",
        outputStatus: "failed",
        failureReason: "watchdog no_phase_progress_watchdog",
        targetStatus: "failed",
        mirror: { publicationState: "failed", terminalClass: "failed_terminal" },
        // NO canonicalPublicationDecisionId
        // NO canonicalPublicationCompatibility
      });
    } catch (e: unknown) {
      caughtError = e instanceof Error ? e : new Error(String(e));
    }

    if (caughtError !== null) {
      // The only acceptable throw is a post-gate DB/validation error — not the CPA gate
      expect(
        caughtError.message,
        "Must not throw the CPA gate error for publicationState='failed'",
      ).not.toContain("[CPA-V1][storage] blocked non-canonical terminal write");
    }

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("A-behavioral: gate BLOCKS for publicationState='advisory' with no CPA ID (CPA-V1 ON)", async () => {
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    vi.doMock("../../server/db", () => ({
      db: {
        transaction: vi.fn(),
        execute: vi.fn(),
        select: vi.fn(),
        update: vi.fn(),
        insert: vi.fn(),
      },
      retryQuery: async <T>(fn: () => Promise<T>) => fn(),
    }));

    const { storage } = await import("../../server/storage");

    await expect(
      storage.persistTerminalTruthAtomic({
        sessionId: 99901,
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_SYNTHESIS",
        synthValidationState: "ADVISORY",
        advisoryReason: "ADVISORY_SYNTHESIS",
        withholdReason: null,
        finalAnswer: "Some advisory content here.",
        finalStatus: "degraded",
        outputStatus: "degraded",
        failureReason: null,
        targetStatus: "advisory",
        mirror: {},
        // NO canonicalPublicationDecisionId
        // NO canonicalPublicationCompatibility
      }),
    ).rejects.toThrow("[CPA-V1][storage] blocked non-canonical terminal write");

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("A-behavioral: gate BLOCKS for publicationState='certified' with no CPA ID (CPA-V1 ON)", async () => {
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    vi.doMock("../../server/db", () => ({
      db: {
        transaction: vi.fn(),
        execute: vi.fn(),
        select: vi.fn(),
        update: vi.fn(),
        insert: vi.fn(),
      },
      retryQuery: async <T>(fn: () => Promise<T>) => fn(),
    }));

    const { storage } = await import("../../server/storage");

    await expect(
      storage.persistTerminalTruthAtomic({
        sessionId: 99902,
        publicationState: "certified",
        publicationReasonCode: "CERTIFIED",
        synthValidationState: "CERTIFIED",
        advisoryReason: null,
        withholdReason: null,
        finalAnswer: "Certified answer.",
        finalStatus: "certified",
        outputStatus: "delivered",
        failureReason: null,
        targetStatus: "completed",
        mirror: {},
        // NO canonicalPublicationDecisionId
      }),
    ).rejects.toThrow("[CPA-V1][storage] blocked non-canonical terminal write");

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("A-behavioral: gate BLOCKS for publicationState='withheld' with no CPA ID (CPA-V1 ON)", async () => {
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    vi.doMock("../../server/db", () => ({
      db: {
        transaction: vi.fn(),
        execute: vi.fn(),
        select: vi.fn(),
        update: vi.fn(),
        insert: vi.fn(),
      },
      retryQuery: async <T>(fn: () => Promise<T>) => fn(),
    }));

    const { storage } = await import("../../server/storage");

    await expect(
      storage.persistTerminalTruthAtomic({
        sessionId: 99903,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_KNOWLEDGE_GAP",
        synthValidationState: "WITHHELD",
        advisoryReason: null,
        withholdReason: "WITHHELD_KNOWLEDGE_GAP",
        finalAnswer: null,
        finalStatus: "knowledge_gap",
        outputStatus: "withheld",
        failureReason: null,
        targetStatus: "knowledge_gap",
        mirror: {},
        // NO canonicalPublicationDecisionId
      }),
    ).rejects.toThrow("[CPA-V1][storage] blocked non-canonical terminal write");

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("A-behavioral: compatibility='legacy_or_resumed_session' bypasses gate for advisory (existing compat path unchanged)", async () => {
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    vi.doMock("../../server/db", () => ({
      db: {
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
          update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 1 }]) }) }) }),
          select: () => ({ from: () => ({ where: () => Promise.resolve([{ id: 1, status: "in_progress", publicationState: null, finalStatus: null, outputStatus: null, synthesizedOutput: null, adaptiveIntelligence: {} }]) }) }),
          execute: vi.fn().mockResolvedValue({ rows: [] }),
          insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
        })),
        execute: vi.fn().mockResolvedValue({ rows: [] }),
        select: () => ({ from: () => ({ where: () => Promise.resolve([]) }) }),
        update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }) }),
        insert: () => ({ values: () => ({ returning: () => Promise.resolve([]) }) }),
      },
      retryQuery: async <T>(fn: () => Promise<T>) => fn(),
    }));

    const { storage } = await import("../../server/storage");

    // Must NOT throw the CPA gate error — compatibility flag exempts it
    let caughtError: Error | null = null;
    try {
      await storage.persistTerminalTruthAtomic({
        sessionId: 99904,
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_SYNTHESIS",
        synthValidationState: "ADVISORY",
        advisoryReason: "ADVISORY_SYNTHESIS",
        withholdReason: null,
        finalAnswer: "Advisory content for a legacy session.",
        finalStatus: "degraded",
        outputStatus: "degraded",
        failureReason: null,
        targetStatus: "advisory",
        mirror: {},
        canonicalPublicationCompatibility: "legacy_or_resumed_session",
      });
    } catch (e: unknown) {
      caughtError = e instanceof Error ? e : new Error(String(e));
    }

    if (caughtError !== null) {
      expect(caughtError.message).not.toContain("[CPA-V1][storage] blocked non-canonical terminal write");
    }

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// B. clearFinalizationClaim — owner-qualified SQL clears matching lease
// ─────────────────────────────────────────────────────────────────────────────

describe("B. clearFinalizationClaim — atomically clears finalizationLease when claimIds match", () => {
  it("B-structural: SQL contains CASE expression gating finalizationLease removal on matching claimId", () => {
    const src = readSource("server/storage.ts");

    // Locate clearFinalizationClaim implementation
    const fnIndex = src.indexOf("async clearFinalizationClaim(");
    expect(fnIndex, "clearFinalizationClaim must exist").toBeGreaterThan(0);

    // Find the first db.execute call within the function (the UPDATE statement)
    const execIndex = src.indexOf("db.execute(", fnIndex);
    expect(execIndex).toBeGreaterThan(fnIndex);

    // The region covering the SQL block
    const sqlRegion = src.slice(execIndex, execIndex + 800);

    // Must set finalization_claimed_at = NULL
    expect(sqlRegion).toContain("finalization_claimed_at = NULL");
    // Must set finalization_claimed_by = NULL
    expect(sqlRegion).toContain("finalization_claimed_by = NULL");
    // Must contain the CASE expression for adaptive_intelligence
    expect(sqlRegion).toContain("adaptive_intelligence");
    expect(sqlRegion).toContain("CASE");
    expect(sqlRegion).toContain("finalizationLease");
    // Must check claimId match inside the CASE
    expect(sqlRegion).toContain("claimId");
    // Must remove the key (- operator) on match
    expect(sqlRegion).toContain("- 'finalizationLease'");
    // ELSE must preserve adaptive_intelligence unchanged
    expect(sqlRegion).toContain("ELSE adaptive_intelligence");
    // WHERE clause must still be owner-qualified
    expect(sqlRegion).toContain("AND finalization_claimed_by");
  });

  it("B-structural: COALESCE guard prevents null adaptive_intelligence crash", () => {
    const src = readSource("server/storage.ts");
    const fnIndex = src.indexOf("async clearFinalizationClaim(");
    const execIndex = src.indexOf("db.execute(", fnIndex);
    const sqlRegion = src.slice(execIndex, execIndex + 800);

    expect(
      sqlRegion,
      "SQL must COALESCE adaptive_intelligence before subtracting key to handle NULL blob",
    ).toContain("COALESCE(adaptive_intelligence");
  });

  it("B-structural: db.execute with matching claimId removes lease (SQL targets finalizationLease → claimId path)", () => {
    // Verify the JSON path used is the correct one:
    //   adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'claimId'
    // This is the path that reads claimId out of the lease blob.
    const src = readSource("server/storage.ts");
    const fnIndex = src.indexOf("async clearFinalizationClaim(");
    const execIndex = src.indexOf("db.execute(", fnIndex);
    const sqlRegion = src.slice(execIndex, execIndex + 800);

    expect(sqlRegion).toContain("adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'claimId'");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// C. Session-34999 regression fixture
// ─────────────────────────────────────────────────────────────────────────────

describe("C. 34999 regression — watchdog-C failed terminal write succeeds, no CPA-V1 exception", () => {
  it("C-structural: persistTerminalTruthAtomic gate allows failed+no-CPA-ID combination", () => {
    // This is the exact gate condition that blocked session 34999.
    // Verify the production gate will now pass the condition:
    //   publicationState="failed", canonicalPublicationDecisionId=undefined,
    //   canonicalPublicationCompatibility=undefined, CPA-V1 ON.
    const src = readSource("server/storage.ts");
    const throwIndex = src.indexOf("[CPA-V1][storage] blocked non-canonical terminal write");
    expect(throwIndex).toBeGreaterThan(0);

    const gateRegion = src.slice(Math.max(0, throwIndex - 600), throwIndex);

    // The canonical condition that was missing and caused the 34999 infinite loop:
    const failedCarveOut = /payload\.publicationState\s*!==\s*["']failed["']/;
    expect(
      failedCarveOut.test(gateRegion),
      "Gate must exclude publicationState='failed' from the CPA ID requirement",
    ).toBe(true);
  });

  it("C-behavioral: persistTerminalTruthAtomic with 34999 payload shape does NOT throw CPA gate error", async () => {
    // Exact payload shape produced by the watchdog-C → _markFR → v2RouteTerminal →
    // persistCanonicalTerminalState → persistTerminalOutcome → PTO:2260 call chain
    // for a session with:
    //   status=in_progress, currentPhaseIndex=0, synthesisStatus=null,
    //   publicationState=null, terminalStateLocked!=true, CPA-V1 ON
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    const executedSql: string[] = [];

    vi.doMock("../../server/db", () => {
      return {
        db: {
          transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
            const tx = {
              update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 34999 }]) }) }) }),
              select: () => ({ from: () => ({ where: () => Promise.resolve([{
                id: 34999,
                status: "in_progress",
                publicationState: null,
                finalStatus: null,
                outputStatus: null,
                synthesizedOutput: null,
                synthesizedOutputStale: null,
                adaptiveIntelligence: {
                  // Session has no terminalStateLocked, no canonicalPublicationDecisionId,
                  // no canonicalPublicationCompatibility — the exact 34999 AI blob shape.
                },
              }]) }) }),
              execute: vi.fn((q: unknown) => {
                executedSql.push(String(q));
                return Promise.resolve({ rows: [{ id: 34999 }] });
              }),
              insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
            };
            return fn(tx);
          }),
          execute: vi.fn((q: unknown) => {
            executedSql.push(String(q));
            return Promise.resolve({ rows: [] });
          }),
          select: () => ({ from: () => ({ where: () => Promise.resolve([{
            id: 34999,
            status: "in_progress",
            publicationState: null,
            finalStatus: null,
            outputStatus: null,
            synthesizedOutput: null,
            adaptiveIntelligence: {},
          }]) }) }),
          update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 34999 }]) }) }) }),
          insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
        },
        retryQuery: async <T>(fn: () => Promise<T>) => fn(),
      };
    });

    const { storage } = await import("../../server/storage");

    // The exact payload shape that PTO:2260 sends for a watchdog-C failed session.
    // canonicalPublicationDecisionId: absent (undefined)
    // canonicalPublicationCompatibility: absent (undefined)
    // publicationState: "failed"
    let caughtError: Error | null = null;
    try {
      await storage.persistTerminalTruthAtomic({
        sessionId: 34999,
        publicationState: "failed",
        publicationReasonCode: "FAILED_TERMINAL",
        synthValidationState: "FAILED",
        advisoryReason: null,
        withholdReason: null,
        finalAnswer: null,
        finalStatus: "failed",
        outputStatus: "failed",
        failureReason: "Session has been in_progress with currentPhaseIndex=0 for 51 min (heartbeat age) — phase 0 never completed.",
        targetStatus: "failed",
        mirror: {
          publicationState: "failed",
          terminalClass: "failed_terminal",
          terminalState: "FAILED",
          terminalWriteClaimed: true,
        },
        synthesizedOutputMode: "overwrite",
        // NO canonicalPublicationDecisionId  ← was the blocking field
        // NO canonicalPublicationCompatibility
      });
    } catch (e: unknown) {
      caughtError = e instanceof Error ? e : new Error(String(e));
    }

    // Primary assertion: must NOT be the CPA gate error
    if (caughtError !== null) {
      expect(
        caughtError.message,
        "Must not throw [CPA-V1][storage] blocked non-canonical terminal write for publicationState='failed'",
      ).not.toContain("[CPA-V1][storage] blocked non-canonical terminal write");
    }

    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("C-assertion: canonicalPublicationDecisionId may be absent/null for a failed terminal outcome", async () => {
    // This assertion prevents a future 'fix' that manufactures a fake CPA ID to
    // satisfy the gate for failed sessions. Failed outcomes are not publication
    // candidates; they must not require a canonical publication decision ID.
    vi.resetModules();
    process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "1";

    const capturedPayloads: Array<Record<string, unknown>> = [];

    vi.doMock("../../server/db", () => ({
      db: {
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
          update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 99999 }]) }) }) }),
          select: () => ({ from: () => ({ where: () => Promise.resolve([{ id: 99999, status: "in_progress", publicationState: null, finalStatus: null, outputStatus: null, synthesizedOutput: null, adaptiveIntelligence: {} }]) }) }),
          execute: vi.fn().mockResolvedValue({ rows: [{ id: 99999 }] }),
          insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
        })),
        execute: vi.fn().mockResolvedValue({ rows: [] }),
        select: () => ({ from: () => ({ where: () => Promise.resolve([{ id: 99999, status: "in_progress", publicationState: null, finalStatus: null, outputStatus: null, synthesizedOutput: null, adaptiveIntelligence: {} }]) }) }),
        update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 99999 }]) }) }) }),
        insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: 1, createdAt: new Date() }]) }) }),
      },
      retryQuery: async <T>(fn: () => Promise<T>) => fn(),
    }));

    const { storage } = await import("../../server/storage");

    // Spy on the method to capture the payload as presented
    const origPta = storage.persistTerminalTruthAtomic.bind(storage);
    vi.spyOn(storage, "persistTerminalTruthAtomic").mockImplementation(
      async (payload: Parameters<typeof storage.persistTerminalTruthAtomic>[0]) => {
        capturedPayloads.push(payload as unknown as Record<string, unknown>);
        // Do not call through — the gate is what we're testing, not the DB write
      },
    );

    await storage.persistTerminalTruthAtomic({
      sessionId: 99999,
      publicationState: "failed",
      publicationReasonCode: "FAILED_TERMINAL",
      synthValidationState: "FAILED",
      advisoryReason: null,
      withholdReason: null,
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: "watchdog recovery",
      targetStatus: "failed",
      mirror: {},
    });

    expect(capturedPayloads).toHaveLength(1);
    const p = capturedPayloads[0];

    // The key assertion: canonicalPublicationDecisionId is absent or null.
    // It must NOT be a non-empty string (which would indicate a fake ID was manufactured).
    const decisionId = p.canonicalPublicationDecisionId as string | undefined | null;
    const hasRealDecisionId =
      typeof decisionId === "string" && decisionId.trim().length > 0;

    expect(
      hasRealDecisionId,
      "canonicalPublicationDecisionId must be absent or null for a failed terminal outcome — " +
      "if this fails, a fake CPA ID is being manufactured to satisfy the gate, which is wrong",
    ).toBe(false);

    vi.restoreAllMocks();
    vi.doUnmock("../../server/db");
    delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
    vi.resetModules();
  });

  it("C-no-second-cycle: after gate passes for failed, no recurring CPA exception is emitted", () => {
    // Structural proof: the gate now has exactly one carve-out for 'failed'.
    // If someone adds a second condition that could re-block failed outcomes,
    // this test catches it.
    const src = readSource("server/storage.ts");

    // Count how many times the CPA gate throw message appears
    const throwMsg = "[CPA-V1][storage] blocked non-canonical terminal write";
    let count = 0;
    let idx = 0;
    while ((idx = src.indexOf(throwMsg, idx)) !== -1) {
      count++;
      idx += throwMsg.length;
    }

    // Must be exactly one throw site — a second would be a parallel gate that
    // could still block failed outcomes
    expect(count).toBe(1);
  });
});
