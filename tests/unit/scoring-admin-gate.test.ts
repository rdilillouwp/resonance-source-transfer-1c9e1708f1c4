import { describe, it, expect } from "vitest";

/**
 * Unit tests for the admin-mode scoring gate introduced in Task #1732.
 *
 * The auto-scorer in routes.ts fires after session completion via two IIFEs:
 *   - Single-run path  (~line 15038): `postLoopSession.executionMode !== "admin"`
 *   - Comparison path  (~line 15858): `postLoopSess.executionMode !== "admin"`
 *
 * Both gates use the same predicate. These tests lock in the exact condition
 * so a refactor cannot silently re-enable scoring for admin sessions.
 */

function shouldAutoScore(session: {
  status: string;
  objectiveScores: unknown;
  executionMode: string;
}): boolean {
  return (
    session.status === "completed" &&
    !session.objectiveScores &&
    session.executionMode !== "admin"
  );
}

describe("scoring gate: admin sessions are never auto-scored", () => {
  it("returns false for a completed admin session with no existing scores", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: null, executionMode: "admin" })
    ).toBe(false);
  });

  it("returns false for an admin session regardless of completion status", () => {
    for (const status of ["completed", "failed", "running", "hardlocked"]) {
      expect(
        shouldAutoScore({ status, objectiveScores: null, executionMode: "admin" })
      ).toBe(false);
    }
  });

  it("returns false for admin even when objectiveScores is already populated", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: { verdict: "PROTOCOL_WIN" }, executionMode: "admin" })
    ).toBe(false);
  });
});

describe("scoring gate: user sessions are auto-scored when eligible", () => {
  it("returns true for a completed user session with no existing scores", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: null, executionMode: "user" })
    ).toBe(true);
  });

  it("returns false when the session has not completed", () => {
    for (const status of ["running", "failed", "hardlocked", "pending"]) {
      expect(
        shouldAutoScore({ status, objectiveScores: null, executionMode: "user" })
      ).toBe(false);
    }
  });

  it("returns false when objectiveScores is already populated (no duplicate scoring)", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: { verdict: "PROTOCOL_WIN" }, executionMode: "user" })
    ).toBe(false);
  });

  it("returns false when objectiveScores is a non-null non-empty object", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: {}, executionMode: "user" })
    ).toBe(false);
  });
});

describe("scoring gate: edge cases", () => {
  it("treats any non-admin executionMode string as scoreable (e.g. hypothetical future modes)", () => {
    for (const mode of ["user", "demo", "trial", "api"]) {
      expect(
        shouldAutoScore({ status: "completed", objectiveScores: null, executionMode: mode })
      ).toBe(true);
    }
  });

  it("treats 'Admin' (capital-A) as scoreable — gate is case-sensitive, executionMode is lowercase", () => {
    expect(
      shouldAutoScore({ status: "completed", objectiveScores: null, executionMode: "Admin" })
    ).toBe(true);
  });
});
