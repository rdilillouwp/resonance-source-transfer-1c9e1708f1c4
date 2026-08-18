// ═══════════════════════════════════════════════════════════════════════════
// Task #1292 — routeFamily wiring into TerminalOutcome so gate A3 fires.
//
// This test verifies that Assertion 3 (personal advisory quality floor)
// fires on real sessions even when session.routeFamily (DB column) is null,
// by falling back through ai.lockedRouteFamily (set by the pre-execution
// classifyRouteFamily() classifier which is always non-null).
//
// The finalization-gate's V2 dispatch reads routeFamily via:
//   session?.routeFamily ?? ai.lockedRouteFamily ?? ai.domainFamily ?? null
//
// Without this fallback, A3 was always skipped on sessions where the
// governor's domain classifier returned null (leaving route_family null in
// the DB) even if the pre-execution classifier correctly identified
// personal_advisory_reflection and stored it in ai.lockedRouteFamily.
//
// Four suites:
//   1. resolver propagates routeFamily onto TerminalOutcome.routeFamily
//   2. validateOutputContract A3 behavior gated on routeFamily
//   3. Fallback ladder semantics (session → lockedRouteFamily → domainFamily)
//   4. Integration: persistCanonicalTerminalState reads ai.lockedRouteFamily
//      when session.routeFamily is null and wires it through to the outcome
//      — the fix introduced by Task #1292.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import { validateOutputContract } from "../../shared/output-contract-gate";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import { committedTerminalTruthReceipt } from "../unit/terminal-truth-write-receipt-fixture";

// ─── Storage mock (integration tests) ────────────────────────────────────────

type StoragePayload = Record<string, unknown>;
const persistCaptures: StoragePayload[] = [];
const canonicalDecisionInputs = vi.hoisted(() => [] as Record<string, unknown>[]);
const ensureCanonicalPublicationDecisionMock = vi.hoisted(() =>
  vi.fn(async (
    storageArg: {
      persistTerminalTruthAtomic: (payload: Record<string, unknown>) => Promise<unknown>;
    },
    input: Record<string, unknown>,
  ) => {
    canonicalDecisionInputs.push({ ...input });
    const canonicalPublicationDecisionId = `cpd-v2-test-${String(input.sessionId)}`;
    const selectedBodySha256 = "a".repeat(64);
    await storageArg.persistTerminalTruthAtomic({
      sessionId: input.sessionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      canonicalPublicationDecisionId,
      selectedBodySha256,
      routeExecutionGeneration: input.generationId,
    });
    return {
      canonicalPublicationDecisionId,
      publicationState: input.proposedPublicationState,
      finalStatus: input.proposedFinalStatus,
      outputStatus: input.proposedOutputStatus,
      selectedBody: input.selectedBody,
      selectedArtifactId: input.selectedArtifactId,
      reasonCode: input.reasonCode,
    };
  }),
);

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async (_id: number) => null),
    persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
      persistCaptures.push({ ...payload });
      return committedTerminalTruthReceipt(payload);
    }),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  },
}));

vi.mock("../../server/lib/runtime/terminal-outcome/canonical-publication-decision", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/terminal-outcome/canonical-publication-decision")>();
  return {
    ...actual,
    ensureCanonicalPublicationDecision: ensureCanonicalPublicationDecisionMock,
  };
});

beforeEach(() => {
  persistCaptures.length = 0;
  canonicalDecisionInputs.length = 0;
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Fixtures ────────────────────────────────────────────────────────────────

const PERSONAL_ADVISORY_PROMPT =
  "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?";

// A bare listicle body that is structurally non-compliant for A3 — no
// conditional reasoning ("WHEN THIS CHANGES"), no decision branch
// ("if X → Y"), and no concrete "start today" action cue.
const NON_COMPLIANT_LISTICLE =
  "Following through on meaningful projects requires commitment and strategy.\n\n" +
  "1. Clarify Your Why — understand your motivation.\n" +
  "2. Break it into smaller steps — divide into milestones.\n" +
  "3. Establish a Routine — set aside dedicated time each day.\n" +
  "4. Fight Perfectionism — progress over perfection.\n" +
  "5. Stay Consistent — track your progress and remind yourself of goals.\n" +
  "6. Set SMART Goals — Specific, Measurable, Achievable, Relevant, Time-bound.";

// A structurally compliant personal advisory body containing:
//   • Conditional reasoning (WHEN THE ANSWER CHANGES)
//   • Decision branch (if X → Y framing)
//   • Concrete action (start today)
const COMPLIANT_ADVISORY_BODY =
  "Being stuck mid-project is often a symptom of trying to choose direction before testing it.\n\n" +
  "BOTTOM LINE: Take intentional, small actions that align with curiosity, " +
  "treating life as an experiment rather than seeking perfection.\n\n" +
  "If external circumstances introduce significant constraints → prioritize the " +
  "option that solves the immediate constraint first. " +
  "If not → treat the next few weeks as an experiment and observe what you learn.\n\n" +
  "Start today: pick one small action you can take in the next hour that moves " +
  "you toward finishing the current project.\n\n" +
  "WHEN THE ANSWER CHANGES: The strategy shifts if external circumstances introduce " +
  "mandatory decisions that cannot be explored iteratively. " +
  "The most common trigger is an external deadline that forecloses the experimental " +
  "approach — at that point, commit to the option with the lowest regret cost rather " +
  "than the highest upside potential. If accountability structures (a partner, a " +
  "published commitment) reduce the abandonment rate, install one now rather than " +
  "waiting for motivation to stabilize on its own.";

// ─── Suite 1: resolver propagates routeFamily ─────────────────────────────────

describe("Task #1292 — routeFamily wiring: A3 fires via resolver routeFamily field", () => {
  it("routeFamily is forwarded onto TerminalOutcome when provided to resolveTerminalOutcome", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 1292001,
      userInput: PERSONAL_ADVISORY_PROMPT,
      standardOutput: COMPLIANT_ADVISORY_BODY,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      routeFamily: "personal_advisory_reflection",
    });

    // The resolver must forward routeFamily onto the outcome so the
    // persist-terminal-outcome gate can evaluate A3 without re-injection.
    expect(outcome.routeFamily).toBe("personal_advisory_reflection");
  });

  it("routeFamily=null is forwarded as null (A3 does not spuriously fire)", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 1292002,
      userInput: PERSONAL_ADVISORY_PROMPT,
      standardOutput: COMPLIANT_ADVISORY_BODY,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      routeFamily: null,
    });

    expect(outcome.routeFamily).toBeNull();
  });

  it("resolver outcome.routeFamily is null when omitted (backward-compat: old callers unaffected)", () => {
    // When callers don't pass routeFamily (old code paths), the field must
    // default to null — never to a spurious default that would trigger A3
    // on non-advisory sessions.
    const outcome = resolveTerminalOutcome({
      sessionId: 1292003,
      userInput: "What is the capital of France?",
      standardOutput: COMPLIANT_ADVISORY_BODY,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      // routeFamily not provided
    });

    expect(outcome.routeFamily).toBeNull();
  });
});

// ─── Suite 2: validateOutputContract A3 gating ───────────────────────────────

describe("Task #1292 — A3 gate behavior gated on routeFamily", () => {
  it("A3 fires on non-compliant listicle when routeFamily=personal_advisory_reflection", () => {
    const result = validateOutputContract(
      NON_COMPLIANT_LISTICLE,
      { userInput: PERSONAL_ADVISORY_PROMPT },
      "personal_advisory_reflection",
      "certified",
    );

    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("A3 does not fire when routeFamily is null (no false-positives on non-advisory routes)", () => {
    const result = validateOutputContract(
      NON_COMPLIANT_LISTICLE,
      { userInput: PERSONAL_ADVISORY_PROMPT },
      null,
      "certified",
    );

    // A3 is gated on routeFamily===personal_advisory_reflection; null means no check.
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("A3 does not fire on compliant advisory body (no spurious repair triggers)", () => {
    const result = validateOutputContract(
      COMPLIANT_ADVISORY_BODY,
      { userInput: PERSONAL_ADVISORY_PROMPT },
      "personal_advisory_reflection",
      "certified",
    );

    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});

// ─── Suite 3: fallback ladder semantics ──────────────────────────────────────
// Documents and pins the sealed-authority fallback priority order used in
// finalization-gate.ts: ai.lockedRouteFamily ?? session.routeFamily ?? ai.domainFamily ?? null

describe("Task #1292 — routeFamily fallback ladder (priority order)", () => {
  function effectiveRouteFamily(
    sessionRouteFamily: string | null | undefined,
    lockedRouteFamily: string | null | undefined,
    domainFamily: string | null | undefined,
  ): string | null {
    return (
      (lockedRouteFamily ?? null)
      || (sessionRouteFamily ?? null)
      || (domainFamily ?? null)
      || null
    );
  }

  it("ai.lockedRouteFamily takes highest priority once sealed", () => {
    expect(
      effectiveRouteFamily("decision_ethics_tradeoff", "personal_advisory_reflection", null),
    ).toBe("personal_advisory_reflection");
  });

  it("ai.lockedRouteFamily is used when session.routeFamily is null", () => {
    expect(
      effectiveRouteFamily(null, "personal_advisory_reflection", "decision_ethics_tradeoff"),
    ).toBe("personal_advisory_reflection");
  });

  it("ai.domainFamily is used as last resort when both session and locked are null", () => {
    expect(
      effectiveRouteFamily(null, null, "research_analysis_evidence"),
    ).toBe("research_analysis_evidence");
  });

  it("returns null when all three sources are null (A3 does not fire)", () => {
    expect(effectiveRouteFamily(null, null, null)).toBeNull();
  });

  it("ai.lockedRouteFamily=personal_advisory_reflection with null session → A3 fires", () => {
    const family = effectiveRouteFamily(null, "personal_advisory_reflection", null);
    expect(family).toBe("personal_advisory_reflection");

    const result = validateOutputContract(
      NON_COMPLIANT_LISTICLE,
      { userInput: PERSONAL_ADVISORY_PROMPT },
      family,
      "certified",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});

// ─── Suite 4: Integration — persistCanonicalTerminalState wires ai.lockedRouteFamily ─
//
// This is the core regression test for Task #1292. It exercises the actual
// finalization-gate.ts V2 dispatch path (persistCanonicalTerminalState) with:
//   • session.routeFamily = null  (governor returned no domain family)
//   • ai.lockedRouteFamily = "personal_advisory_reflection"
//     (pre-execution classifier stored its result here)
//
// Before the fix, the gate would pass routeFamily=null to resolveTerminalOutcome
// and A3 would always be skipped. After the fix, the gate reads ai.lockedRouteFamily
// as fallback so A3 evaluates and the outcome.routeFamily is non-null.

describe("Task #1292 — Integration: finalization-gate reads ai.lockedRouteFamily when session.routeFamily is null", () => {
  it("outcome.routeFamily equals ai.lockedRouteFamily when session.routeFamily is null", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    // Build a synthetic session row with routeFamily=null but ai.lockedRouteFamily set.
    // This simulates a session where the governor's domain classifier returned null
    // (leaving the DB column null) but the pre-execution classifier stored its result
    // in adaptiveIntelligence.lockedRouteFamily.
    const mockSession = {
      id: 1292100,
      routeFamily: null,      // DB column null — governor returned no domain family
      routeProfile: "full",   // Task #1359: satisfies terminalization guard routeProfile check
      // userInput is a runtime field read via cast in persistCanonicalTerminalState.
      // Without it the resolver receives an empty string and fires a withhold,
      // producing the CANONICAL_WITHHOLD_BODY as finalAnswer — triggering
      // CANNED_ENVELOPE_AS_CERTIFIED when v2Pub is forced to "certified".
      userInput: PERSONAL_ADVISORY_PROMPT,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      standardOutput: COMPLIANT_ADVISORY_BODY,
      adaptiveIntelligence: {
        lockedRouteFamily: "personal_advisory_reflection",   // pre-execution classifier
        domainFamily: null,
        terminalStateLocked: false,
        synthesisMs: 1000,               // Task #1359: satisfies terminalization guard synthesisMs check
        synthesisStatus: "completed",    // Task #1359: bypasses output-integrity gate (completed + no collapse)

        synthesisAttempted: true,
        synthesisStartedAt: new Date(Date.now() - 1500).toISOString(),
        synthesisFinishedAt: new Date(Date.now() - 500).toISOString(),
        synthesisOutputChars: 300,
        promptHash: "test-prompt-hash",  // Task #1359: satisfies terminalization guard promptHash check
      },
      failureReason: null,
    };

    vi.mocked(storage.getSession).mockResolvedValue(mockSession as any);

    await persistCanonicalTerminalState(
      1292100,
      "completed",
      "certified",
      "delivered",
    );

    // The persist layer must have been called.
    expect(persistCaptures).toHaveLength(1);
    const payload = persistCaptures[0];

    // Core assertion: routeFamily must be "personal_advisory_reflection" even
    // though session.routeFamily was null. The fallback ladder must have picked
    // it up from ai.lockedRouteFamily.
    expect(canonicalDecisionInputs.at(-1)?.routeFamily).toBe("personal_advisory_reflection");

    // Secondary: the persisted publicationState must be non-null (session was
    // processed, not short-circuited).
    expect(payload.publicationState).toBeTruthy();
  });

  it("outcome.routeFamily is null when both session.routeFamily and ai.lockedRouteFamily are null", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    const mockSession = {
      id: 1292101,
      routeFamily: null,
      routeProfile: "full",
      userInput: PERSONAL_ADVISORY_PROMPT,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      standardOutput: COMPLIANT_ADVISORY_BODY,
      adaptiveIntelligence: {
        lockedRouteFamily: null,
        domainFamily: null,
        terminalStateLocked: false,
        synthesisMs: 1000,
        synthesisStatus: "completed",
        synthesisAttempted: true,
        synthesisStartedAt: new Date(Date.now() - 1500).toISOString(),
        synthesisFinishedAt: new Date(Date.now() - 500).toISOString(),
        synthesisOutputChars: 300,
        promptHash: "test-prompt-hash-1292101",
        // routeFamilyUnavailableReason satisfies the terminalization guard's
        // routeFamily check so it does not fail-close this test session.
        routeFamilyUnavailableReason: "no_route_classifier_result",
      },
      failureReason: null,
    };

    vi.mocked(storage.getSession).mockResolvedValue(mockSession as any);

    await persistCanonicalTerminalState(
      1292101,
      "completed",
      "certified",
      "delivered",
    );

    expect(persistCaptures).toHaveLength(1);
    const payload = persistCaptures[0];
    // When no fallback is available, routeFamily must be null (A3 does not fire).
    expect(canonicalDecisionInputs.at(-1)?.routeFamily).toBeNull();
  });

  it("ai.lockedRouteFamily takes priority over a stale session.routeFamily", async () => {
    const { storage } = await import("../../server/storage");
    const { persistCanonicalTerminalState } = await import(
      "../../server/lib/runtime/finalization-gate"
    );

    const mockSession = {
      id: 1292102,
      routeFamily: "decision_ethics_tradeoff",   // session DB column is set
      routeProfile: "full",                      // Task #1359: satisfies terminalization guard routeProfile check
      userInput: PERSONAL_ADVISORY_PROMPT,
      synthesizedOutput: COMPLIANT_ADVISORY_BODY,
      standardOutput: COMPLIANT_ADVISORY_BODY,
      adaptiveIntelligence: {
        lockedRouteFamily: "personal_advisory_reflection",  // different from session col
        domainFamily: null,
        terminalStateLocked: false,
        synthesisMs: 1000,               // Task #1359: satisfies terminalization guard synthesisMs check
        synthesisStatus: "completed",    // Task #1359: bypasses output-integrity gate (completed + no collapse)

        synthesisAttempted: true,
        synthesisStartedAt: new Date(Date.now() - 1500).toISOString(),
        synthesisFinishedAt: new Date(Date.now() - 500).toISOString(),
        synthesisOutputChars: 300,
        promptHash: "test-prompt-hash",  // Task #1359: satisfies terminalization guard promptHash check
      },
      failureReason: null,
    };

    vi.mocked(storage.getSession).mockResolvedValue(mockSession as any);

    await persistCanonicalTerminalState(
      1292102,
      "completed",
      "certified",
      "delivered",
    );

    expect(persistCaptures).toHaveLength(1);
    const payload = persistCaptures[0];
    // The sealed lockedRouteFamily is execution authority; the mutable DB
    // display column cannot override it after route lock.
    expect(canonicalDecisionInputs.at(-1)?.routeFamily).toBe("personal_advisory_reflection");
  });
});
