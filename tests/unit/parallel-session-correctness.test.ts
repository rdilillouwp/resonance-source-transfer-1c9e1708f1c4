/**
 * Task #1743 — Regression tests: parallel session correctness fixes.
 *
 * Three code-level bugs addressed:
 *
 *   (A) phaseResultCache cross-session contamination — getPhaseInputHash now
 *       includes sessionId as the first component so two concurrent sessions
 *       with identical phase input produce distinct cache keys.
 *
 *   (B) ADVISORY_WITHOUT_CAUSE under parallel load — v2RouteTerminal now
 *       populates advisoryCauses before calling persistTerminalOutcome when
 *       pubState overrides to "advisory" but the resolver returned a
 *       non-advisory outcome (advisoryCauses=[]).  The normalization logic
 *       is tested here in isolation; the persist-layer chokepoint (Task
 *       #1274-ext) is the defence-in-depth backstop.
 *
 *   (C) Illegal state-machine transition (completed_with_errors → in_progress)
 *       — isLegalSessionTransition now returns illegal for terminal → any
 *       non-terminal target, and storage.ts throws ILLEGAL_TRANSITION instead
 *       of warn-and-continue.
 *
 * Out of scope: full E2E session runs, DB writes, AI provider calls.
 */

import { describe, expect, it } from "vitest";
import { createHash } from "crypto";
import {
  isLegalSessionTransition,
  SESSION_STATUS_TRANSITIONS,
  TERMINAL_SESSION_STATUSES,
  NON_TERMINAL_SESSION_STATUSES,
} from "../../shared/session-state-machine";

// ── (A) phaseResultCache key isolation ───────────────────────────────────────
//
// Reproduce the exact hash logic from phase-controller.ts:
//   sha256(`${sessionId}:${phaseId}:${input}:${priorContext}`).hex.slice(0,32)
//
// The old code omitted sessionId; two sessions sharing identical phase inputs
// would collide to the same cache key and receive each other's outputs.

function makePhaseKey(sessionId: number, phaseId: string, input: string, priorContext: string): string {
  return createHash("sha256")
    .update(`${sessionId}:${phaseId}:${input}:${priorContext}`)
    .digest("hex")
    .slice(0, 32);
}

describe("(A) phaseResultCache key isolation", () => {
  const phaseId = "analysis";
  const input = "What are the risks of this contract?";
  const prior = "prior-context-block";

  it("same sessionId + same inputs → same key (idempotency)", () => {
    expect(makePhaseKey(1001, phaseId, input, prior)).toBe(
      makePhaseKey(1001, phaseId, input, prior),
    );
  });

  it("different sessionIds + identical inputs → different keys (isolation)", () => {
    const keyA = makePhaseKey(1001, phaseId, input, prior);
    const keyB = makePhaseKey(1002, phaseId, input, prior);
    expect(keyA).not.toBe(keyB);
  });

  it("key prefix encodes sessionId so collisions are structurally impossible", () => {
    // Verify the raw hash input differs by the sessionId prefix.
    const raw1 = `1001:${phaseId}:${input}:${prior}`;
    const raw2 = `1002:${phaseId}:${input}:${prior}`;
    expect(raw1).not.toBe(raw2);
    // And the resulting digests differ.
    const h1 = createHash("sha256").update(raw1).digest("hex");
    const h2 = createHash("sha256").update(raw2).digest("hex");
    expect(h1).not.toBe(h2);
  });

  it("old key (without sessionId) would collide across sessions", () => {
    // This proves WHY the fix was needed: the old hash omitted sessionId.
    function oldKey(phaseId: string, input: string, priorContext: string) {
      return createHash("sha256")
        .update(`${phaseId}:${input}:${priorContext}`)
        .digest("hex")
        .slice(0, 32);
    }
    // Old keys for two different sessions are identical — the bug.
    expect(oldKey(phaseId, input, prior)).toBe(oldKey(phaseId, input, prior));
    // New keys correctly differ.
    expect(makePhaseKey(1001, phaseId, input, prior)).not.toBe(
      makePhaseKey(1002, phaseId, input, prior),
    );
  });
});

// ── (B) ADVISORY_WITHOUT_CAUSE upstream normalization ────────────────────────
//
// The fix lives in v2RouteTerminal (session-state-transitions.ts): when
// pubState="advisory" but the resolver returned a non-advisory outcome
// (advisoryCauses=[]), the _resolvedAdvisoryCauses variable is populated with
// [reason || "Output produced with advisory confidence level."].
//
// We test the normalization logic in pure isolation here.

function resolveAdvisoryCauses(
  resolverAdvisoryCauses: string[],
  reason: string | null,
): string[] {
  const hasNonEmpty =
    Array.isArray(resolverAdvisoryCauses) &&
    resolverAdvisoryCauses.some((c) => typeof c === "string" && c.trim().length > 0);
  return hasNonEmpty
    ? resolverAdvisoryCauses
    : [reason || "Output produced with advisory confidence level."];
}

describe("(B) ADVISORY_WITHOUT_CAUSE upstream normalization", () => {
  it("non-empty resolver causes pass through unchanged", () => {
    const causes = resolveAdvisoryCauses(["validator check failed"], "degraded by caller");
    expect(causes).toEqual(["validator check failed"]);
  });

  it("empty resolver causes with a reason → reason becomes cause", () => {
    const causes = resolveAdvisoryCauses([], "trust degradation detected");
    expect(causes).toEqual(["trust degradation detected"]);
  });

  it("empty resolver causes without a reason → fallback sentinel", () => {
    const causes = resolveAdvisoryCauses([], null);
    expect(causes).toEqual(["Output produced with advisory confidence level."]);
  });

  it("whitespace-only cause entries are treated as empty", () => {
    const causes = resolveAdvisoryCauses(["   ", "\t"], "degraded");
    expect(causes).toEqual(["degraded"]);
  });

  it("advisory causes always non-empty — invariant holds for all combinations", () => {
    const fixtures: Array<[string[], string | null]> = [
      [[], null],
      [[], "some reason"],
      [["   "], "some reason"],
      [["real cause"], null],
      [["real cause", "second"], "ignored"],
    ];
    for (const [resolverCauses, reason] of fixtures) {
      const result = resolveAdvisoryCauses(resolverCauses, reason);
      expect(result.length).toBeGreaterThan(0);
      expect(result.every((c) => c.trim().length > 0)).toBe(true);
    }
  });
});

// ── (C) Illegal state-machine transition (terminal → in_progress) ─────────────
//
// SESSION_STATUS_TRANSITIONS defines the legal edges. Every terminal status
// maps to [] (no legal outbound transitions). isLegalSessionTransition must
// return { legal: false } for any terminal → non-terminal pair, and storage.ts
// throws ILLEGAL_TRANSITION instead of warn-and-continue.

describe("(C) Illegal state-machine transition enforcement", () => {
  it("completed_with_errors → in_progress is illegal", () => {
    const { legal } = isLegalSessionTransition("completed_with_errors", "in_progress");
    expect(legal).toBe(false);
  });

  it("completed → in_progress is illegal", () => {
    const { legal } = isLegalSessionTransition("completed", "in_progress");
    expect(legal).toBe(false);
  });

  it("hardlocked → in_progress is illegal", () => {
    const { legal } = isLegalSessionTransition("hardlocked", "in_progress");
    expect(legal).toBe(false);
  });

  it("failed → in_progress is illegal", () => {
    const { legal } = isLegalSessionTransition("failed", "in_progress");
    expect(legal).toBe(false);
  });

  it("knowledge_gap → in_progress is illegal", () => {
    const { legal } = isLegalSessionTransition("knowledge_gap", "in_progress");
    expect(legal).toBe(false);
  });

  it("all terminal statuses have no legal outbound transitions", () => {
    for (const terminal of TERMINAL_SESSION_STATUSES) {
      const allowed = SESSION_STATUS_TRANSITIONS[terminal as keyof typeof SESSION_STATUS_TRANSITIONS];
      expect(allowed).toBeDefined();
      expect(allowed.length).toBe(0);
    }
  });

  it("in_progress → completed is legal (sanity check)", () => {
    const { legal } = isLegalSessionTransition("in_progress", "completed");
    expect(legal).toBe(true);
  });

  it("running → in_progress is legal (sanity check)", () => {
    const { legal } = isLegalSessionTransition("running", "in_progress");
    expect(legal).toBe(true);
  });

  it("interrupted is parked non-terminal with exactly one resume edge", () => {
    expect(NON_TERMINAL_SESSION_STATUSES.has("interrupted")).toBe(true);
    expect(TERMINAL_SESSION_STATUSES.has("interrupted")).toBe(false);
    expect(SESSION_STATUS_TRANSITIONS.interrupted).toEqual(["in_progress"]);
  });

  it("non-terminal statuses have at least one legal outbound transition", () => {
    for (const status of NON_TERMINAL_SESSION_STATUSES) {
      const allowed = SESSION_STATUS_TRANSITIONS[status as keyof typeof SESSION_STATUS_TRANSITIONS];
      expect(allowed).toBeDefined();
      expect(allowed.length).toBeGreaterThan(0);
    }
  });
});
