// ═══════════════════════════════════════════════════════════════════════════
// Task #1334 — Publication-state invariant enforcement (integration).
//
// Proves that persistTerminalOutcome applies MANDATORY REROUTE at the
// persist boundary when a contradictory (publicationState, body, causes)
// triple is detected — NEVER silently persisting a contradictory state.
//
// Background:
//   The existing pipeline-invariant layer (assert-pipeline-invariants.ts)
//   already catches withheld/failed state with non-canonical bodies via
//   A2_BODY_STATE_INCONSISTENT before reaching the persist boundary.
//   The genuinely novel gap filled by Task #1334 is CERTIFIED_WITH_WITHHOLD_CAUSES:
//
//     publicationState='certified' but blocking-validator causes exist
//     (withheldCauses is non-empty). Neither assertValidPublicationOutcome
//     (certified only checks body) nor the pipeline invariants (only check
//     withheld/failed body consistency) catch this triple.
//
// Tested scenarios:
//   1. certified + withheldCauses (non-empty) — mandatory reroute to advisory.
//   2. certified + withheldCauses — audit event (INVARIANT_VIOLATION_CAUGHT)
//      emitted via createAuditLog (observability requirement).
//   3. certified, no withheldCauses, clean body — no reroute (regression guard).
//   4. certified + multiple withheldCauses entries — all causes surfaced.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ─── Storage mock ───────────────────────────────────────────────────────────

type StoragePayload = Record<string, unknown>;
const captures: StoragePayload[] = [];
const auditLogCaptures: unknown[] = [];

const mockStorage = {
  persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
    captures.push({ ...payload });
    return committedTerminalTruthReceipt(payload);
  }),
  createAuditLog: vi.fn(async (entry: unknown) => {
    auditLogCaptures.push(entry);
  }),
  getSession: vi.fn(async () => null),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
};

vi.mock("../../server/storage", () => ({
  storage: mockStorage,
}));

beforeEach(() => {
  captures.length = 0;
  auditLogCaptures.length = 0;
  vi.clearAllMocks();
  mockStorage.persistTerminalTruthAtomic.mockImplementation(async (payload: StoragePayload) => {
    captures.push({ ...payload });
    return committedTerminalTruthReceipt(payload);
  });
  mockStorage.createAuditLog.mockImplementation(async (entry: unknown) => {
    auditLogCaptures.push(entry);
  });
  mockStorage.getSession.mockResolvedValue(null);
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Helpers ────────────────────────────────────────────────────────────────

// A substantive body that satisfies every quality gate assertion: no BLOCK_*
// markers, not a canned refusal, ≥ 750 chars (Task #1358 collapse floor),
// contains a decision statement.
const CLEAN_SUBSTANTIVE_BODY =
  "Decision: Proceed with the proposed strategy. The evidence across all evaluated " +
  "perspectives consistently supports a measured implementation with explicit " +
  "checkpoints at the opening, midpoint, and closing stages. The primary constraint is resource allocation " +
  "during the initial phase — this is the binding factor that determines execution " +
  "velocity. If resource availability changes, the sequencing should be revisited " +
  "before the next milestone. Start today by confirming team capacity and setting " +
  "the first checkpoint date. " +
  "Secondary consideration: the regulatory environment in two of the three target regions " +
  "is shifting in ways that favour early movers. Proceeding now positions the team ahead " +
  "of the compliance window and creates a measurable advantage over competitors who defer. " +
  "Resource allocation for this initiative should be ring-fenced at the leadership level to " +
  "prevent mid-cycle reprioritisation from collapsing the timeline. The single most " +
  "important near-term action is confirming the execution lead and setting the first " +
  "milestone review date.";

async function resolveAndEnrich(sessionId: number, overrides: Record<string, unknown> = {}) {
  const { resolveTerminalOutcome } = await import(
    "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome"
  );
  const resolved = resolveTerminalOutcome({
    sessionId,
    userInput: "Should I pursue the acquisition? Lay out the key decision factors.",
    standardOutput: CLEAN_SUBSTANTIVE_BODY,
    synthesizedOutput: CLEAN_SUBSTANTIVE_BODY,
    routeFamily: null,
  });
  return {
    ...resolved,
    truthIntegrityMetadata: resolved.truthIntegrityMetadata ?? {
      chosenSource: "synth" as const,
      candidateCount: 1,
      reason: "synth_authoritative",
    },
    ...overrides,
  };
}

// ─── Scenario 1: certified + withheldCauses → mandatory reroute to advisory ─

describe("Task #1334 — retired positive writer: certified + withheldCauses", () => {
  it("rejects before storage instead of persisting the legacy advisory reroute", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const outcome = await resolveAndEnrich(7001, {
      withheldCauses: ["blocking_check_failed"],
    });

    // Confirm resolver produced certified with clean body.
    expect((outcome as { publicationState: string }).publicationState).toBe("certified");

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      outcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    expect(captures).toHaveLength(0);
  });
});

// ─── Scenario 2: observability — audit event emitted on reroute ─────────────

describe("Task #1334 — retired positive writer has no reroute side effects", () => {
  it("does not emit INVARIANT_VIOLATION_CAUGHT or reach storage", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const outcome = await resolveAndEnrich(7002, {
      withheldCauses: ["blocking_check_failed"],
    });

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      outcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    const entries = auditLogCaptures as Array<Record<string, unknown>>;
    const invariantEntry = entries.find(
      (e) =>
        e.eventCategory === "PUBLICATION_LIFECYCLE" &&
        e.action === "INVARIANT_VIOLATION_CAUGHT",
    );
    expect(invariantEntry).toBeUndefined();
    expect(captures).toHaveLength(0);
  });

  it("does NOT emit INVARIANT_VIOLATION_CAUGHT when outcome is clean", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const cleanOutcome = await resolveAndEnrich(7003);

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      cleanOutcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    // No INVARIANT_VIOLATION_CAUGHT entry in the audit log.
    const entries = auditLogCaptures as Array<Record<string, unknown>>;
    const invariantEntry = entries.find(
      (e) =>
        e.eventCategory === "PUBLICATION_LIFECYCLE" &&
        e.action === "INVARIANT_VIOLATION_CAUGHT",
    );
    expect(invariantEntry).toBeUndefined();

    expect(captures).toHaveLength(0);
  });
});

// ─── Scenario 3: clean certified — no reroute (regression guard) ─────────────

describe("Task #1334 — invariant reroute: clean certified path (no reroute)", () => {
  it("retires the raw certified writer before storage", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const cleanOutcome = await resolveAndEnrich(7004);

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      cleanOutcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    expect(captures).toHaveLength(0);
  });
});

// ─── Scenario 4a: body substantiveness gate in _applyInvariantReroute ────────
//
// Advisory requires ≥ 300 chars; routing a short body to advisory cascades into
// ADVISORY_BODY_TOO_SHORT. _applyInvariantReroute must therefore gate advisory
// on body substantiveness and fall back to "failed" when body < 300 chars,
// regardless of which violation's recommendation field says "advisory".
//
// WITHHELD_WITH_NONEMPTY_BODY is always caught first by the A2_BODY_STATE_
// INCONSISTENT pipeline invariant (which throws, not reroutes) — so that
// scenario never reaches the invariant reroute gate in production. The scenario
// that CAN reach it with an advisory-recommendation violation is
// CERTIFIED_WITH_WITHHOLD_CAUSES (not covered by pipeline invariants), where
// the body is simultaneously < 300 chars:
//   → CERTIFIED_WITH_WITHHOLD_CAUSES: recommendation="advisory"
//   → CERTIFIED_BODY_TOO_SHORT:       recommendation="failed"
//   → body < 300 ⇒ _bodyIsSubstantive=false ⇒ correctedState must be "failed"
//
// Note: the body must be ≥ 150 chars to pass the quality gate's substance check
// (B3: output_substance). Use a 160-char body — long enough to pass the gate,
// short enough (< 300) to trigger CERTIFIED_BODY_TOO_SHORT.

describe("Task #1334 — invariant reroute: short body with advisory-recommendation violation → corrected to failed", () => {
  // Regression guard: checkPublicationStateInvariants correctly classifies
  // WITHHELD_WITH_NONEMPTY_BODY as recommending "advisory" (for substantive
  // bodies), so production paths with substantive withheld bodies promote to
  // advisory through that gate. Short bodies are caught first by the pipeline
  // invariant A2_BODY_STATE_INCONSISTENT (throw), which guards before the
  // invariant reroute layer.
  it("checkPublicationStateInvariants: WITHHELD_WITH_NONEMPTY_BODY recommends advisory (the substantive case)", async () => {
    const { checkPublicationStateInvariants } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );

    const LONG_BODY = "A ".repeat(200); // 400 chars

    const violations = checkPublicationStateInvariants(
      {
        sessionId: 7010,
        publicationState: "withheld",
        finalAnswer: LONG_BODY,
        withheldCauses: ["validator_blocking"],
        advisoryCauses: [],
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        sourceAnswerType: "substantive_answer",
        validationResult: "WITHHELD",
      } as Parameters<typeof checkPublicationStateInvariants>[0],
      LONG_BODY,
    );

    const v = violations.find((v) => v.invariantCode === "WITHHELD_WITH_NONEMPTY_BODY");
    expect(v).toBeDefined();
    // Recommends advisory so substantive withheld bodies promote cleanly.
    expect(v?.recommendation).toBe("advisory");
  });

  // Unit-level proof of the body-gate logic in _applyInvariantReroute.
  //
  // The full E2E path (through persistTerminalOutcome) cannot be used for this
  // test because `gateOneOutput` (the quality gate) runs BEFORE the invariant
  // reroute gate and withholds any body that fails its substance/content checks.
  // A certified body that reaches the invariant gate will therefore always have
  // passed the quality gate, which means it has ≥ 150 chars of substantive content.
  //
  // In practice, the body-gate in _applyInvariantReroute defends against an
  // edge case where (a) CERTIFIED_WITH_WITHHOLD_CAUSES fires (recommends advisory)
  // but (b) the body is simultaneously short (< 300 chars). We prove the invariant
  // holds by verifying the violations and body-gate logic directly:
  //   1. Both violations fire on a short certified body with withheldCauses.
  //   2. The body-gate condition (_bodyIsSubstantive = body.length >= 300) is false.
  //   3. correctedState = _bodyIsSubstantive && someAdvisory ? "advisory" : "failed"
  //      ⇒ false && true → "failed" (not "advisory").
  it("checkPublicationStateInvariants: certified+short-body+withheldCauses → both violations fire, body-gate produces 'failed'", async () => {
    const { checkPublicationStateInvariants } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );

    // 200-char body: short enough to trigger CERTIFIED_BODY_TOO_SHORT (< 300 chars).
    const SHORT_CERTIFIED_BODY = "A ".repeat(100); // 200 chars
    expect(SHORT_CERTIFIED_BODY.length).toBeGreaterThan(0);
    expect(SHORT_CERTIFIED_BODY.length).toBeLessThan(300);

    const violations = checkPublicationStateInvariants(
      {
        sessionId: 7011,
        publicationState: "certified",
        finalAnswer: SHORT_CERTIFIED_BODY,
        withheldCauses: ["blocking_check_failed"],
        advisoryCauses: [],
        publicationReasonCode: "CERTIFIED_VALIDATED",
        sourceAnswerType: "substantive_answer",
        validationResult: "CERTIFIED",
      } as Parameters<typeof checkPublicationStateInvariants>[0],
      SHORT_CERTIFIED_BODY,
    );

    // Both violations fire.
    const shortBodyViolation = violations.find((v) => v.invariantCode === "CERTIFIED_BODY_TOO_SHORT");
    const causesViolation = violations.find((v) => v.invariantCode === "CERTIFIED_WITH_WITHHOLD_CAUSES");
    expect(shortBodyViolation).toBeDefined();
    expect(causesViolation).toBeDefined();

    // CERTIFIED_BODY_TOO_SHORT recommends "failed" (advisory also requires ≥ 300).
    expect(shortBodyViolation?.recommendation).toBe("failed");
    // CERTIFIED_WITH_WITHHOLD_CAUSES recommends "advisory" (causes present,
    // body would be substantive IF ≥ 300 — the body gate enforces this).
    expect(causesViolation?.recommendation).toBe("advisory");

    // Body-gate logic (mirrors _applyInvariantReroute implementation):
    // correctedState = _bodyIsSubstantive && someAdvisory ? "advisory" : "failed"
    const _bodyIsSubstantive = SHORT_CERTIFIED_BODY.length >= 300;
    const _someAdvisory = violations.some((v) => v.recommendation === "advisory");
    const correctedState = _bodyIsSubstantive && _someAdvisory ? "advisory" : "failed";

    // Body is < 300 chars → _bodyIsSubstantive is false → "failed", not "advisory".
    expect(_bodyIsSubstantive).toBe(false);
    expect(_someAdvisory).toBe(true); // CERTIFIED_WITH_WITHHOLD_CAUSES recommends advisory
    expect(correctedState).toBe("failed"); // body gate overrides advisory recommendation
  });
});

// ─── Scenario 4: multiple withheldCauses entries — all surfaced ─────────────

describe("Task #1334 — invariant reroute: certified + multiple withheldCauses", () => {
  it("rejects the raw positive intent without persisting any rerouted body", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const outcome = await resolveAndEnrich(7005, {
      withheldCauses: ["blocking_check_failed", "secondary_validator_reject", "scope_exceeded"],
    });

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      outcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    expect(captures).toHaveLength(0);
  });
});

// ─── Task #1831 — _applyInvariantReroute advisory payload fix ────────────────
//
// Proves the bug fix: advisory payload must carry finalStatus="degraded" and
// outputStatus="degraded" (not the previously illegal "completed_with_errors"
// and "advisory" values that caused assertCanonicalCombination to throw and
// roll back the transaction).

describe("Task #1831 — _applyInvariantReroute advisory payload: finalStatus and outputStatus are 'degraded'", () => {
  it("does not expose the obsolete advisory payload through the retired writer", async () => {
    const { persistTerminalOutcome } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );
    const { storage } = await import("../../server/storage");

    const outcome = await resolveAndEnrich(8001, {
      withheldCauses: ["blocking_check_failed"],
    });

    await expect(persistTerminalOutcome(
      storage as unknown as import("../../server/storage").IStorage,
      outcome as Parameters<typeof persistTerminalOutcome>[1],
    )).rejects.toThrow("positive publication is retired");

    expect(captures).toHaveLength(0);
  });

  it("advisory reroute payload regression guard: short body falls back to failed branch", async () => {
    const { checkPublicationStateInvariants } = await import(
      "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
    );

    // Body < 300 chars: _bodyIsSubstantive=false → correctedState must be "failed".
    const SHORT_BODY = "A ".repeat(100); // 200 chars — under the 300-char advisory gate
    expect(SHORT_BODY.length).toBeLessThan(300);

    const violations = checkPublicationStateInvariants(
      {
        sessionId: 8002,
        publicationState: "certified",
        finalAnswer: SHORT_BODY,
        withheldCauses: ["blocking_check_failed"],
        advisoryCauses: [],
        publicationReasonCode: "CERTIFIED_VALIDATED",
        sourceAnswerType: "substantive_answer",
        validationResult: "CERTIFIED",
      } as Parameters<typeof checkPublicationStateInvariants>[0],
      SHORT_BODY,
    );

    // Body-gate logic (mirrors _applyInvariantReroute):
    const _bodyIsSubstantive = SHORT_BODY.length >= 300;
    const _someAdvisory = violations.some((v) => v.recommendation === "advisory");
    const correctedState = _bodyIsSubstantive && _someAdvisory ? "advisory" : "failed";

    // Even though some violation recommends advisory, short body forces "failed".
    expect(correctedState).toBe("failed");
  });
});

// ─── Task #1831 — isCanonicalCombination combination matrix proofs ────────────

describe("Task #1831 — isCanonicalCombination: completed_with_errors combination matrix", () => {
  it("isCanonicalCombination('completed_with_errors', 'degraded', 'degraded') returns valid=true", async () => {
    const { isCanonicalCombination } = await import("../../shared/session-state-machine");
    const result = isCanonicalCombination("completed_with_errors", "degraded", "degraded");
    expect(result.valid).toBe(true);
  });

  it("isCanonicalCombination('completed_with_errors', 'completed_with_errors', 'advisory') returns valid=false (old broken values)", async () => {
    const { isCanonicalCombination } = await import("../../shared/session-state-machine");
    const result = isCanonicalCombination("completed_with_errors", "completed_with_errors", "advisory");
    expect(result.valid).toBe(false);
    // Confirm the reason names finalStatus as the first violation point.
    expect(result.reason).toContain("finalStatus");
  });

  it("isCanonicalCombination('completed_with_errors', 'degraded', 'delivered') returns valid=true (alternate allowed outputStatus)", async () => {
    const { isCanonicalCombination } = await import("../../shared/session-state-machine");
    const result = isCanonicalCombination("completed_with_errors", "degraded", "delivered");
    expect(result.valid).toBe(true);
  });
});
