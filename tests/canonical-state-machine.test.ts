import { describe, it, expect } from "vitest";
import {
  isCanonicalCombination,
  isLegalSessionTransition,
  CANONICAL_TERMINAL_COMBINATIONS,
  SESSION_STATUS,
  FINAL_STATUS,
  OUTPUT_STATUS,
  TERMINAL_SESSION_STATUSES,
  NON_TERMINAL_SESSION_STATUSES,
} from "../shared/session-state-machine";

describe("Canonical session state machine — Task #760", () => {
  describe("isCanonicalCombination", () => {
    it("accepts every documented terminal combination", () => {
      for (const combo of CANONICAL_TERMINAL_COMBINATIONS) {
        for (const out of combo.outputStatuses) {
          const r = isCanonicalCombination(combo.status, combo.finalStatus, out);
          expect(r.valid, `expected (${combo.status}, ${combo.finalStatus}, ${out}) to be valid: ${r.reason}`).toBe(true);
        }
      }
    });

    it("accepts every non-terminal status with null finalization", () => {
      for (const s of NON_TERMINAL_SESSION_STATUSES) {
        expect(isCanonicalCombination(s, null, null).valid).toBe(true);
      }
    });

    it("accepts the watchdog-produced 'interrupted' state with null finalization", () => {
      expect(isCanonicalCombination(SESSION_STATUS.INTERRUPTED, null, null).valid).toBe(true);
    });

    it("rejects finalization or publication verdicts on a recoverably interrupted row", () => {
      expect(isCanonicalCombination(
        SESSION_STATUS.INTERRUPTED,
        FINAL_STATUS.FAILED,
        OUTPUT_STATUS.FAILED,
      ).valid).toBe(false);
      expect(isCanonicalCombination(
        SESSION_STATUS.INTERRUPTED,
        null,
        null,
        "failed",
      ).valid).toBe(false);
    });

    it("rejects status='completed' with finalStatus='failed' (the historic bug)", () => {
      const r = isCanonicalCombination(SESSION_STATUS.COMPLETED, FINAL_STATUS.FAILED, OUTPUT_STATUS.FAILED);
      expect(r.valid).toBe(false);
      expect(r.reason).toMatch(/finalStatus/);
    });

    it("rejects status='knowledge_gap' with outputStatus='delivered'", () => {
      const r = isCanonicalCombination(SESSION_STATUS.KNOWLEDGE_GAP, FINAL_STATUS.KNOWLEDGE_GAP, OUTPUT_STATUS.DELIVERED);
      expect(r.valid).toBe(false);
      expect(r.reason).toMatch(/outputStatus/);
    });

    it("rejects a terminal status with null finalization", () => {
      const r = isCanonicalCombination(SESSION_STATUS.COMPLETED, null, null);
      expect(r.valid).toBe(false);
    });

    it("rejects an unknown status string", () => {
      const r = isCanonicalCombination("totally_made_up", null, null);
      expect(r.valid).toBe(false);
    });
  });

  describe("isLegalSessionTransition", () => {
    it("permits in_progress → finalizing → completed", () => {
      expect(isLegalSessionTransition(SESSION_STATUS.IN_PROGRESS, SESSION_STATUS.FINALIZING).legal).toBe(true);
      expect(isLegalSessionTransition(SESSION_STATUS.FINALIZING, SESSION_STATUS.COMPLETED).legal).toBe(true);
    });

    it("rejects any transition out of a terminal state", () => {
      for (const t of TERMINAL_SESSION_STATUSES) {
        const r = isLegalSessionTransition(t, SESSION_STATUS.RUNNING);
        expect(r.legal, `${t} → running should be illegal`).toBe(false);
      }
    });

    it("allows only the explicit interrupted → in_progress resume edge", () => {
      expect(isLegalSessionTransition(
        SESSION_STATUS.INTERRUPTED,
        SESSION_STATUS.IN_PROGRESS,
      ).legal).toBe(true);
      expect(isLegalSessionTransition(
        SESSION_STATUS.INTERRUPTED,
        SESSION_STATUS.RUNNING,
      ).legal).toBe(false);
      expect(TERMINAL_SESSION_STATUSES.has(SESSION_STATUS.INTERRUPTED)).toBe(false);
      expect(NON_TERMINAL_SESSION_STATUSES.has(SESSION_STATUS.INTERRUPTED)).toBe(true);
    });

    it("permits self-transitions (idempotent writes)", () => {
      expect(isLegalSessionTransition(SESSION_STATUS.RUNNING, SESSION_STATUS.RUNNING).legal).toBe(true);
      expect(isLegalSessionTransition(SESSION_STATUS.COMPLETED, SESSION_STATUS.COMPLETED).legal).toBe(true);
    });

    it("rejects an illegal short-circuit (finalizing → awaiting_clarification)", () => {
      const r = isLegalSessionTransition(SESSION_STATUS.FINALIZING, SESSION_STATUS.AWAITING_CLARIFICATION);
      expect(r.legal).toBe(false);
    });

    it("rejects unknown source statuses", () => {
      expect(isLegalSessionTransition("nonsense", SESSION_STATUS.RUNNING).legal).toBe(false);
    });
  });

  describe("regression — every legal session row matches one canonical combination", () => {
    // Hardcoded snapshot of every (status, finalStatus, outputStatus) tuple
    // the writers in storage.ts and the transition helpers can produce. If a
    // new tuple is added in the codebase without updating the canonical
    // matrix, this test catches it.
    const writerTuples: Array<[string, string | null, string | null]> = [
      // updateSessionStatus terminal mappings
      ["failed", "failed", "failed"],
      ["hardlocked", "hardlocked", "hardlocked"],
      ["hardlocked_reviewable", "hardlocked", "hardlocked"],
      ["knowledge_gap", "knowledge_gap", "withheld"],
      ["completed", "certified", "delivered"],
      ["completed", "certified", "certified"], // legacy outputStatus
      // atomicFinalizeSession success path
      ["completed", "certified", "delivered"],
      // atomicFinalizeSession failure path (synthesized output missing)
      ["failed", "failed", "failed"],
      // degraded path produced by transition helper
      ["completed_with_errors", "degraded", "degraded"],
      // baseline-missing-at-completion variant produced by storage.ts
      // (updateSessionStatus line ~942 and atomicFinalizeSession line ~1114)
      ["degraded", "degraded", "degraded"],
      // non-terminal rows are accepted with null finalization
      ["in_progress", null, null],
      ["running", null, null],
      ["finalizing", null, null],
      ["awaiting_clarification", null, null],
      ["interrupted", null, null],
    ];

    for (const [s, f, o] of writerTuples) {
      it(`accepts (${s}, ${f ?? "null"}, ${o ?? "null"})`, () => {
        const r = isCanonicalCombination(s, f, o);
        expect(r.valid, r.reason).toBe(true);
      });
    }
  });

  describe("regression — every persisted session row matches a canonical combination", () => {
    // Live-database scan. Only runs when DATABASE_URL is configured (i.e. in
    // the dev/CI environment that has access to the real sessions table).
    // Skipped automatically in environments without a database so the unit
    // suite stays green in pure-logic CI.
    const hasDb = Boolean(process.env.DATABASE_URL);

    it.skipIf(!hasDb)("scans every sessions row and asserts canonical (status, finalStatus, outputStatus)", async () => {
      const { db } = await import("../server/db");
      const { sessions } = await import("../shared/schema");
      const rows = await db.select({
        id: sessions.id,
        status: sessions.status,
        finalStatus: sessions.finalStatus,
        outputStatus: sessions.outputStatus,
      }).from(sessions);

      const violations: Array<{ id: number; tuple: [string, string | null, string | null]; reason?: string }> = [];
      for (const row of rows) {
        const r = isCanonicalCombination(row.status, row.finalStatus ?? null, row.outputStatus ?? null);
        if (!r.valid) {
          violations.push({
            id: row.id,
            tuple: [row.status, row.finalStatus ?? null, row.outputStatus ?? null],
            reason: r.reason,
          });
        }
      }
      expect(violations, `Non-canonical rows found in sessions table:\n${violations.map(v => `  id=${v.id} (${v.tuple.join(", ")}): ${v.reason}`).join("\n")}`).toEqual([]);
    });
  });
});
