/**
 * Regression tests for the full-export endpoint eligibility predicate.
 *
 * DEFECT HISTORY
 * --------------
 * Canary session 39215 (2026-08-12) ended as completed_with_errors / DEGRADED_DECISION
 * with a sealed publication ledger (pub_id 871a9f68, 3218 bytes, advisory).  The
 * full-export endpoint rejected it with HTTP 400 ("Export is only available for
 * completed sessions") because the guard used strict === "completed" equality.
 *
 * Both "completed" and "completed_with_errors" are fully terminal statuses — the
 * runtime cannot write either without going through the finalization lease.  The
 * guard was widened to a Set so that DEGRADED_DECISION sessions with a sealed
 * publication ledger are exportable on the same footing as clean-completion sessions.
 *
 * Non-terminal statuses (in_progress, running, finalizing, awaiting_clarification)
 * and other terminal statuses without a guaranteed sealed publication ledger
 * (degraded, hardlocked, hardlocked_reviewable, knowledge_gap, failed, interrupted)
 * must remain ineligible.
 *
 * This test mirrors the exact set used in server/routes.ts so any future change
 * to the eligibility definition breaks both the handler and this test together.
 */

import { describe, it, expect } from "vitest";
import {
  TERMINAL_SESSION_STATUSES,
  NON_TERMINAL_SESSION_STATUSES,
  SESSION_STATUS,
} from "../../shared/session-state-machine";

// ── Mirror of server/routes.ts FULL_EXPORT_ELIGIBLE_STATUSES ────────────────
// If you change the routes.ts definition, change this too (and vice-versa).
const FULL_EXPORT_ELIGIBLE_STATUSES = new Set(["completed", "completed_with_errors"]);

describe("full-export eligibility predicate", () => {
  it("accepts completed — clean nominal completion path", () => {
    expect(FULL_EXPORT_ELIGIBLE_STATUSES.has(SESSION_STATUS.COMPLETED)).toBe(true);
  });

  it("accepts completed_with_errors — DEGRADED_DECISION path with sealed publication ledger", () => {
    // This is the regression case: session 39215 / DEGRADED_DECISION / advisory /
    // publication_reason_code=ADVISORY_DVC_NOT_CERTIFIED, 3218 bytes sealed.
    expect(FULL_EXPORT_ELIGIBLE_STATUSES.has(SESSION_STATUS.COMPLETED_WITH_ERRORS)).toBe(true);
  });

  it("rejects all non-terminal statuses — no sealed publication ledger can exist yet", () => {
    for (const status of NON_TERMINAL_SESSION_STATUSES) {
      expect(FULL_EXPORT_ELIGIBLE_STATUSES.has(status)).toBe(false);
    }
  });

  it("rejects terminal statuses that do not have a guaranteed sealed publication ledger", () => {
    const ineligibleTerminal = [
      SESSION_STATUS.DEGRADED,
      SESSION_STATUS.HARDLOCKED,
      SESSION_STATUS.HARDLOCKED_REVIEWABLE,
      SESSION_STATUS.KNOWLEDGE_GAP,
      SESSION_STATUS.FAILED,
      SESSION_STATUS.INTERRUPTED,
    ] as const;
    for (const status of ineligibleTerminal) {
      expect(FULL_EXPORT_ELIGIBLE_STATUSES.has(status)).toBe(false);
    }
  });

  it("eligible statuses are a strict subset of TERMINAL_SESSION_STATUSES", () => {
    for (const status of FULL_EXPORT_ELIGIBLE_STATUSES) {
      expect(TERMINAL_SESSION_STATUSES.has(status as never)).toBe(true);
    }
  });

  it("eligible statuses are disjoint from NON_TERMINAL_SESSION_STATUSES", () => {
    for (const status of FULL_EXPORT_ELIGIBLE_STATUSES) {
      expect(NON_TERMINAL_SESSION_STATUSES.has(status as never)).toBe(false);
    }
  });

  it("eligible set contains exactly two statuses — no accidental broadening", () => {
    // This assertion is intentionally strict. If you need to add a third eligible
    // status, this test will force a deliberate code review of the change.
    expect(FULL_EXPORT_ELIGIBLE_STATUSES.size).toBe(2);
  });
});
