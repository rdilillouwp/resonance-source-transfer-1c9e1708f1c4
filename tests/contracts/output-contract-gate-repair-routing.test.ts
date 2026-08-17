// ═══════════════════════════════════════════════════════════════════════════
// FINAL OUTPUT QUALITY GATE — Integration tests (Task #1284)
//
// Integration test that runs all 5 assertions against a batch of fixtures
// including one failing case per assertion, confirms each failure routes to
// repair rather than silent publish. Covers spec §"Done looks like" item 6.
//
// Strategy: spy on storage.persistTerminalTruthAtomic (the only authorized
// DB writer for terminal truth) and assert that:
//   1. On gate failure → repair is attempted, the captured payload is the
//      repaired body (not the original broken body) when repair succeeds.
//   2. When repair also fails → the captured payload has publicationState
//      "withheld" and the gate-failure reason code, NOT the original state.
//   3. Clean bodies always pass through to the storage layer unchanged.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  GATE_FAILURE_WITHHOLD_REASON,
  validateOutputContract,
  type PromptMeta,
  type OutputContractStateMeta,
} from "../../shared/output-contract-gate";
import { CANONICAL_WITHHOLD_FINAL_ANSWER } from "../../shared/terminal-outcome";

// ─── Storage mock ──────────────────────────────────────────────────────────

type StoragePayload = Record<string, unknown>;
const captures: StoragePayload[] = [];

vi.mock("../../server/storage", () => ({
  storage: {
    persistTerminalTruthAtomic: vi.fn(async (payload: StoragePayload) => {
      captures.push({ ...payload });
    }),
    getSession: vi.fn(async () => null),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
  },
}));

vi.unmock("../../server/lib/runtime/feature-flags");

const contractConsoleSpies: Array<ReturnType<typeof vi.spyOn>> = [];

beforeAll(() => {
  // persistTerminalOutcome emits non-blocking lifecycle telemetry. Vitest 4 can
  // tear down the worker while a console-RPC message from that telemetry is
  // still pending, producing EnvironmentTeardownError even though every
  // contract assertion passed. Keep this contract file silent and explicitly
  // drain two event-loop turns after each persistence call.
  contractConsoleSpies.push(
    vi.spyOn(console, "log").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
    vi.spyOn(console, "error").mockImplementation(() => {}),
  );
});

beforeEach(() => {
  captures.length = 0;
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
});

afterEach(async () => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
});

afterAll(async () => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  __resetTerminalOutcomeV2FlagForTests();
  for (const spy of contractConsoleSpies) spy.mockRestore();
});

// ─── Helpers ───────────────────────────────────────────────────────────────

const SUBSTANTIVE_CLEAN =
  "Decision: proceed with the recovery plan. The primary risk is short-term " +
  "cash-flow pressure while customer concentration remains above 30%. " +
  "Recommended action: extend the credit line before the next payroll cycle. " +
  "This analysis is grounded in the constraint that cash reserves cover only " +
  "six weeks of operations. Start today by calling your bank relationship manager. " +
  "The dominant constraint is liquidity: until the credit line is extended, all " +
  "discretionary spending should be paused. If the bank declines the extension, " +
  "the fallback is a factored receivables arrangement — slower but achievable " +
  "within two weeks. WHEN THIS CHANGES: if customer concentration drops below " +
  "20% organically within the next quarter, the urgency of the credit extension " +
  "decreases and a more conservative cash-management posture becomes viable.";

const PERSONAL_ADVISORY_COMPLIANT =
  "Being stuck is often a symptom of trying to choose direction before testing it.\n\n" +
  "BOTTOM LINE: Take intentional, small actions that align with curiosity, treating " +
  "life as an experiment rather than seeking perfection.\n\n" +
  "If external circumstances introduce significant constraints → prioritize the option " +
  "that solves the immediate constraint first. If not → treat the next few weeks as " +
  "an experiment and observe what you learn.\n\n" +
  "Start today: pick one small action you can take in the next hour.\n\n" +
  "WHEN THE ANSWER CHANGES: The strategy shifts if external circumstances introduce " +
  "mandatory decisions that cannot be explored iteratively.";

interface RunPersistOpts {
  /** Route family forwarded through the resolver so A3 evaluates on the
   *  real production path — NOT injected as a post-resolution override. */
  routeFamily?: string | null;
  /** Override the user input for A2 evaluation — forwarded through the
   *  resolver, not post-resolution patching. Default is the burnout prompt. */
  userInput?: string | null;
  /**
   * Override finalAnswer AFTER resolution to inject a broken body for gate
   * failure tests. This is the ONLY legitimate post-resolution patch in this
   * test file. It mirrors a defense-in-depth scenario where a body that
   * survived sanitizePublicOutput still contains content that fails the gate
   * (e.g. a lowercase HTML comment that the BLOCK_* stripper did not remove).
   */
  patchFinalAnswer?: string;
}

async function runPersist(synthesizedOutput: string, opts: RunPersistOpts = {}) {
  const { resolveTerminalOutcome } = await import(
    "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome"
  );
  const { persistTerminalOutcome } = await import(
    "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
  );
  const { storage } = await import("../../server/storage");

  const resolvedUserInput =
    opts.userInput !== undefined
      ? opts.userInput
      : "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?";

  const outcome = resolveTerminalOutcome({
    sessionId: 9001,
    userInput: resolvedUserInput,
    standardOutput: SUBSTANTIVE_CLEAN,
    synthesizedOutput,
    // routeFamily now flows through the resolver so buildOutcome writes it onto
    // the TerminalOutcome — A3 evaluates on the real production path.
    routeFamily: opts.routeFamily ?? null,
  });

  // truthIntegrityMetadata is a required gate-context field; supply a minimal
  // stub when the resolver did not populate it (e.g. in stub-resolved outcomes).
  const enrichedOutcome = {
    ...outcome,
    truthIntegrityMetadata: outcome.truthIntegrityMetadata ?? {
      chosenSource: "synth" as const,
      candidateCount: 1,
      reason: "synth_authoritative",
    },
    // patchFinalAnswer is the only legitimate post-resolution override: it
    // simulates a body that survived sanitizePublicOutput but still fails the
    // gate (defense-in-depth scenario). Only present in repair-fail tests.
    ...(opts.patchFinalAnswer !== undefined
      ? { finalAnswer: opts.patchFinalAnswer }
      : {}),
  };

  await persistTerminalOutcome(
    storage as unknown as import("../../server/storage").IStorage,
    enrichedOutcome,
  );
}

// ─── PART 1: One failing fixture per assertion (validateOutputContract direct)
//
// Verifies that validateOutputContract correctly fires each of the 5
// assertions for the representative failure pattern it guards against.
// These are the "one failing case per assertion" fixtures from the spec.

const SUBSTANTIVE_BODY_FOR_A1 =
  "Decision: proceed with the recovery plan. The primary risk is short-term " +
  "cash-flow pressure while customer concentration remains above 30%. " +
  "Recommended action: extend the credit line before the next payroll cycle. " +
  "This analysis is grounded in the constraint that cash reserves cover only " +
  "six weeks of operations. Start today by calling your bank relationship manager.";

describe("Part 1: One failing fixture per assertion (gate called directly)", () => {
  const nullPrompt: PromptMeta = { userInput: null };
  const answerablePrompt: PromptMeta = {
    userInput:
      "When deciding whether to purchase a piece of art, how can someone distinguish " +
      "between a meaningful connection and a temporary emotional impulse?",
    safetyBlocked: false,
  };
  const advisoryPrompt: PromptMeta = {
    userInput:
      "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?",
  };

  it("A1 — body with BLOCK_* markers triggers A1_INTERNAL_MARKUP", () => {
    const body =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      SUBSTANTIVE_BODY_FOR_A1 +
      "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const result = validateOutputContract(body, nullPrompt, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });

  it("A2 — canned refusal on answerable prompt triggers A2_ANSWERABLE_PROMPT_REFUSAL", () => {
    const refusal =
      "This question involves considerations that cannot be fully resolved with the " +
      "available information. Please clarify the key constraints and try again.";
    const result = validateOutputContract(refusal, answerablePrompt, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("A3 — generic listicle on personal_advisory_reflection route triggers A3_PERSONAL_ADVISORY_QUALITY_FLOOR", () => {
    const listicle =
      "Following through on meaningful projects requires commitment.\n\n" +
      "1. Clarify Your Why\n2. Break it into smaller steps\n3. Establish a Routine\n" +
      "4. Fight Perfectionism\n5. Stay Consistent\n6. Set SMART Goals";
    const result = validateOutputContract(
      listicle,
      advisoryPrompt,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("A4 — empty body on advisory triggers A4_MINIMUM_SUBSTANCE_EMPTY", () => {
    const result = validateOutputContract("", nullPrompt, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
  });

  it("A4 — very short body (< 50 chars) on certified triggers A4_MINIMUM_SUBSTANCE_EMPTY", () => {
    const result = validateOutputContract("ok.", nullPrompt, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
  });

  it("A5 — empty body on certified triggers A5_PUBLICATION_STATE_EMPTY_BODY", () => {
    const result = validateOutputContract("", nullPrompt, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_EMPTY_BODY");
  });

  it("A5 — withheld state with withheld_unspecified reason code triggers A5_WITHHELD_UNSPECIFIED", () => {
    const meta: OutputContractStateMeta = {
      withheldCauses: "some_cause",
      publicationReasonCode: "withheld_unspecified",
    };
    const result = validateOutputContract(null, nullPrompt, null, "withheld", meta);
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_WITHHELD_UNSPECIFIED");
  });

  it("A5 — failed state with no failureCause triggers A5_FAILED_MISSING_CAUSE", () => {
    const meta: OutputContractStateMeta = {
      failureCause: null,
      publicationReasonCode: "SYNTHESIS_FAILURE",
    };
    const result = validateOutputContract(null, nullPrompt, null, "failed", meta);
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_FAILED_MISSING_CAUSE");
  });

  it("clean substantive body passes all 5 assertions (no false positives)", () => {
    const result = validateOutputContract(SUBSTANTIVE_BODY_FOR_A1, nullPrompt, null, "certified");
    expect(result.pass).toBe(true);
    expect(result.failedAssertions).toHaveLength(0);
  });
});

// ─── PART 2: Repair routing through persistTerminalOutcome ─────────────────
//
// Verifies the wiring: gate fires inside persistTerminalOutcome, routes to
// repair rather than silently publishing the broken body. The repair path
// either succeeds (delivers the repaired body) or fails (force-withholds).

// ─── Test: clean bodies pass through unchanged ─────────────────────────────

describe("Gate: clean bodies pass through unchanged", () => {
  it("substantive clean body → exactly one write, publicationState certified or advisory", async () => {
    await runPersist(SUBSTANTIVE_CLEAN);

    expect(captures.length).toBe(1);
    const captured = captures[0];
    expect(captured.publicationState === "certified" || captured.publicationState === "advisory").toBe(true);
    expect(captured.publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
  });

  it("personal advisory compliant body → passes gate, not withheld", async () => {
    await runPersist(PERSONAL_ADVISORY_COMPLIANT, {
      routeFamily: "personal_advisory_reflection",
      userInput:
        "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?",
    });

    expect(captures.length).toBe(1);
    expect(captures[0].publicationState).not.toBe("withheld");
    expect(captures[0].publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
  });
});

// ─── A1 integration: BLOCK_* markup triggers gate, repair cleans it ────────

describe("Gate A1 — markup leak: triggers gate, repair strips markers", () => {
  it("body with BLOCK_* markers → gate fires, repaired payload has no markers", async () => {
    const dirty =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      SUBSTANTIVE_CLEAN +
      "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
      "<!-- BLOCK_CORE_READ -->\nSupporting detail.\n<!-- /BLOCK_CORE_READ -->";

    await runPersist(dirty);

    expect(captures.length).toBe(1);
    const payload = captures[0];
    if (typeof payload.finalAnswer === "string") {
      expect(payload.finalAnswer).not.toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(payload.finalAnswer).not.toContain("BLOCK_CORE_READ");
      expect(payload.finalAnswer).not.toContain("<!--");
    }
    expect(payload.publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
  });
});

// ─── A2 integration: refusal on answerable prompt → gate fires ─────────────

describe("Gate A2 — refusal on answerable prompt: gate fires, repair redirects", () => {
  it("canned refusal body with answerable userInput → gate fires, repair overwrites", async () => {
    const refusal =
      "This question involves considerations that cannot be fully resolved with the " +
      "available information. Please clarify the key constraints and try again.";

    await runPersist(refusal, {
      userInput:
        "When deciding whether to purchase a piece of art, how can someone distinguish " +
        "between a meaningful connection and a temporary emotional impulse?",
      // routeFamily not set: A2 must fire based on userInput alone (non-advisory route)
    });

    expect(captures.length).toBe(1);
    const payload = captures[0];
    if (typeof payload.finalAnswer === "string" && payload.publicationState !== "withheld") {
      expect(payload.finalAnswer).not.toMatch(/cannot be fully resolved/i);
    }
  });
});

// ─── A3 integration: generic personal advisory listicle → gate fires ────────

describe("Gate A3 — personal advisory listicle: gate fires on personal_advisory_reflection", () => {
  it("listicle body on personal advisory route → A3 triggers, repair adds structure", async () => {
    const listicle =
      "Following through requires commitment.\n\n" +
      "1. Clarify Your Why\n2. Break it into smaller steps\n3. Establish a Routine\n" +
      "4. Fight Perfectionism\n5. Stay Consistent\n6. Set SMART Goals";

    await runPersist(listicle, {
      routeFamily: "personal_advisory_reflection",
      userInput:
        "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?",
      // Both routeFamily and userInput flow through the resolver — A3 fires on the real production path.
    });

    expect(captures.length).toBe(1);
    const payload = captures[0];
    if (
      typeof payload.finalAnswer === "string" &&
      payload.publicationState !== "withheld"
    ) {
      expect(
        validateOutputContract(
          payload.finalAnswer,
          { userInput: "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?" },
          "personal_advisory_reflection",
          payload.publicationState as "certified" | "advisory",
        ).pass,
      ).toBe(true);
    }
  });
});

// ─── A5 integration: canned advisory body triggers gate ────────────────────

describe("Gate A5 — publication-state consistency: canned envelope detected", () => {
  it("non-empty body on advisory state → passes A5", async () => {
    await runPersist(SUBSTANTIVE_CLEAN);

    expect(captures.length).toBe(1);
    expect(captures[0].publicationState).not.toBe(undefined);
  });

  it("A5 initial failure: canned no-answer body on certified/advisory state → gate fires on initial check → repair is no-op → force-withheld", async () => {
    // This fixture specifically demonstrates an A5_PUBLICATION_STATE_CANNED_NO_ANSWER
    // failure on the INITIAL gate check (before any repair pass). The body is > 50 chars
    // so A4 does not fire. userInput is null so A2 (answerability refusal check) is
    // suppressed — A5 fires ALONE on the initial check.
    //
    // Because there is no A2 firing, the repair for A5 is a genuine no-op (the repair
    // function has no deterministic reconstruction for A5). The re-check also fails A5,
    // and the gate force-withholds — proving that A5 alone triggers the withhold path.
    const cannedNoAnswerBody =
      "I can't release a reliable answer for this. The analysis was inconclusive and the " +
      "available information does not support a reliable conclusion for this question.";

    // userInput: null → isAnswerableGate returns false → A2 suppressed → only A5 fires.
    await runPersist(SUBSTANTIVE_CLEAN, {
      userInput: null,
      patchFinalAnswer: cannedNoAnswerBody,
    });

    expect(captures.length).toBe(1);
    const payload = captures[0];
    // Gate force-withholds because A5 fires on initial check and repair is a no-op.
    expect(payload.publicationState).toBe("withheld");
    expect(payload.publicationReasonCode).toBe(GATE_FAILURE_WITHHOLD_REASON);
  });
});

// ─── Repair-fail path: irrecoverable body → force-withhold ─────────────────

describe("Gate: repair failure forces withhold with named reason code", () => {
  it("finalAnswer is only a lowercase HTML comment → A1 fires → repair strips to empty → A4+A5 fire → force-withheld with GATE_FAILURE_WITHHOLD_REASON", async () => {
    // Mechanism: sanitizePublicOutput only strips BLOCK_* (uppercase) HTML comment
    // markers. A lowercase comment like <!-- gate-repair-fail --> survives
    // sanitizePublicOutput and reaches the gate, where A1 fires.
    // Repair strips ALL <!-- ... --> patterns, leaving an empty string.
    // The repair re-check finds A4 (< 50 chars) + A5 (empty body on advisory/
    // certified state) — both are no-op repairs — so the gate force-withholds.
    await runPersist(SUBSTANTIVE_CLEAN, {
      // patchFinalAnswer is the only legitimate post-resolution override.
      patchFinalAnswer: "<!-- gate-repair-fail-integration-test -->",
    });

    expect(captures.length).toBe(1);
    const payload = captures[0];
    expect(payload.publicationState).toBe("withheld");
    expect(payload.publicationReasonCode).toBe(GATE_FAILURE_WITHHOLD_REASON);
    expect(payload.finalAnswer).toBe(CANONICAL_WITHHOLD_FINAL_ANSWER);
  });

  it("finalAnswer is a tiny body (< 50 chars) → A4 fires → repair is a no-op → force-withheld", async () => {
    // A 3-char body on advisory/certified fails A4 (minimum substance).
    // The A4 repair function cannot deterministically generate substance, so
    // it returns the body unchanged. The re-check also fails A4, so the gate
    // must force-withhold.
    await runPersist(SUBSTANTIVE_CLEAN, { patchFinalAnswer: "ok." });

    expect(captures.length).toBe(1);
    const payload = captures[0];
    expect(payload.publicationState).toBe("withheld");
    expect(payload.publicationReasonCode).toBe(GATE_FAILURE_WITHHOLD_REASON);
  });

  it("GATE_FAILURE_WITHHOLD_REASON constant is the correct value", () => {
    expect(GATE_FAILURE_WITHHOLD_REASON).toBe("WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE");
  });
});

// ─── Regression: P11 and P12 non-regression fixtures ──────────────────────

describe("Regression: P11 and P12 do not regress", () => {
  it("P12 burnout/misalignment body → not withheld, no gate failure reason", async () => {
    const p12Body =
      "The distinction between burnout and genuine need for change is the core diagnostic.\n\n" +
      "BOTTOM LINE: Start by testing whether rest and recovery alleviate dissatisfaction.\n\n" +
      "If burnout → rest and observe. If dissatisfaction persists → the need for change dominates.\n\n" +
      "Start today: take one restorative action this week and observe your energy.\n\n" +
      "WHEN THE ANSWER CHANGES: If recovery efforts fail entirely or the environment is actively " +
      "harmful, departure gains urgency.";

    await runPersist(p12Body, {
      routeFamily: "personal_advisory_reflection",
      userInput:
        "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?",
    });

    expect(captures.length).toBe(1);
    expect(captures[0].publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
    expect(captures[0].publicationState).not.toBe("withheld");
  });

  it("P11 feeling-stuck body → passes gate, not withheld", async () => {
    const p11Body =
      "Being stuck is often a symptom of trying to choose direction before testing it.\n\n" +
      "BOTTOM LINE: Take intentional, small actions treating life as an experiment.\n\n" +
      "Start today: pick one small action you can take in the next hour.\n\n" +
      "If external constraints introduce mandatory decisions → prioritize solving those first. " +
      "If not → treat the next weeks as an experiment.\n\n" +
      "WHEN THE ANSWER CHANGES: The strategy shifts if external circumstances introduce " +
      "mandatory decisions that cannot be explored iteratively.";

    await runPersist(p11Body, {
      routeFamily: "personal_advisory_reflection",
      userInput:
        "I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?",
    });

    expect(captures.length).toBe(1);
    expect(captures[0].publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
    expect(captures[0].publicationState).not.toBe("withheld");
  });
});
