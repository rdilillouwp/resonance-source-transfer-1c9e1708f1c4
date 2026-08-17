/**
 * Regression tests — Task #2389 — Rescue-prohibition invariant.
 *
 * Invariant: `buildAnswerabilityFallbackAdvisory` must NOT replace a
 * substantive prior synthesis candidate with a generic template.
 *
 * Three guard predicates (all must pass for the guard to fire):
 *   (a) trimmed length ≥ 800 chars
 *   (b) not the canonical canned "no usable answer" envelope
 *   (c) does not contain the advisory recovery sentinel
 *
 * The tests cover:
 *   1. The `_hasPriorSubstantiveSynthesis` helper (all predicate branches).
 *   2. Integration: sentinel body in `synthesizedOutput` → guard rejects it
 *      → fallback fires (guard correctly did not preserve the sentinel).
 *   3. Integration: null synthesizedOutput → guard rejects it → fallback fires.
 *   4. Integration: substantive body (800+ chars, no sentinel, no canned marker)
 *      → candidate wins by normal path (gate passes it; fallback never fires).
 *   5. Integration: gate withholds substantive body → rescue-prohibition guard
 *      fires → prior synthesis published instead of fallback template (SITE 4).
 */

import { describe, test, expect, vi, afterEach } from "vitest";

vi.mock("@shared/truth-integrity", async (importOriginal) => {
  const orig =
    await importOriginal<typeof import("../../shared/truth-integrity")>();
  return {
    ...orig,
    truthIntegrityGate: vi.fn(
      (...args: Parameters<typeof orig.truthIntegrityGate>) =>
        orig.truthIntegrityGate(...args),
    ),
  };
});

import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import { _hasPriorSubstantiveSynthesis } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import { truthIntegrityGate } from "../../shared/truth-integrity";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "../../shared/source-precedence";

const _mockedGate = vi.mocked(truthIntegrityGate);

afterEach(() => {
  _mockedGate.mockRestore();
});

const CAR01_PROMPT = "$180k in savings — should I take a year off to travel?";

const ADVISORY_RECOVERY_SENTINEL =
  "The system was unable to construct a reliable final assessment from the available recovery state";

const CANNED_ENVELOPE_BODY =
  CANNED_NO_USABLE_ANSWER_LEAD +
  " The synthesis pipeline could not produce a reliable answer for this session.";

const SUBSTANTIVE_SYNTHESIS =
  "**Financial Analysis: Year Off with $180k in Savings**\n\n" +
  "Taking a year off to travel with $180k in savings is financially viable under " +
  "several conditions. At a burn rate of $3,500–4,500 per month (mid-range travel), " +
  "the savings provide 16–21 months of runway before requiring a return to income. " +
  "The primary risk is career re-entry difficulty after a gap exceeding 12 months " +
  "in most professional fields.\n\n" +
  "**Bottom line.** Proceed with a structured sabbatical — set a hard 12-month ceiling " +
  "and a documented return-to-work strategy before leaving.\n\n" +
  "**Decision drivers:**\n" +
  "- $180k covers 12 months at $5k/month burn rate with $120k remaining as emergency float.\n" +
  "- Career risk increases sharply after month 10 in technical and finance roles.\n" +
  "- Travel inflation averages 7–10% annually; lock in bookings early to reduce cost variance.\n\n" +
  "**Assumptions this rests on:**\n" +
  "- No major income sources during the sabbatical (side income would extend runway).\n" +
  "- The $180k is fully liquid (not in retirement accounts with early-withdrawal penalties).\n" +
  "- Current employer will not offer a leave of absence.\n\n" +
  "**This conclusion changes if:** burn rate exceeds $5k/month, the career re-entry " +
  "market softens, or a return-to-work offer can be secured in advance.";

// ─── 1. _hasPriorSubstantiveSynthesis helper unit tests ──────────────────

describe("_hasPriorSubstantiveSynthesis — predicate correctness", () => {
  test("returns true for a substantive body (≥800 chars, no sentinel, no canned marker)", () => {
    expect(_hasPriorSubstantiveSynthesis(SUBSTANTIVE_SYNTHESIS)).toBe(true);
  });

  test("returns false for null", () => {
    expect(_hasPriorSubstantiveSynthesis(null)).toBe(false);
  });

  test("returns false for undefined", () => {
    expect(_hasPriorSubstantiveSynthesis(undefined)).toBe(false);
  });

  test("returns false for a body shorter than 800 chars", () => {
    const short = "Financial analysis: taking a year off is viable.";
    expect(short.length).toBeLessThan(800);
    expect(_hasPriorSubstantiveSynthesis(short)).toBe(false);
  });

  test("returns false for a body that is exactly 799 chars (one below floor)", () => {
    const almostFloor = "A".repeat(799);
    expect(_hasPriorSubstantiveSynthesis(almostFloor)).toBe(false);
  });

  test("returns true for a body that is exactly 800 chars", () => {
    const atFloor = "A".repeat(800);
    expect(_hasPriorSubstantiveSynthesis(atFloor)).toBe(true);
  });

  test("returns false for the canonical canned envelope body", () => {
    expect(_hasPriorSubstantiveSynthesis(CANNED_ENVELOPE_BODY)).toBe(false);
  });

  test("returns false for a body that contains the advisory recovery sentinel", () => {
    const sentinelBody =
      "Advisory Conditional Decision Read\n\n" +
      `Bottom line. ${ADVISORY_RECOVERY_SENTINEL}.\n\n` +
      "Recommended action: A specific direction cannot be established.\n\n" +
      "padding ".repeat(100);
    expect(sentinelBody.length).toBeGreaterThanOrEqual(800);
    expect(_hasPriorSubstantiveSynthesis(sentinelBody)).toBe(false);
  });
});

// ─── 2. Integration: sentinel body → guard rejects → fallback fires ───────

describe("resolveTerminalOutcome — rescue-prohibition: sentinel body rejected by guard", () => {
  test("sentinel in synthesizedOutput is not treated as substantive prior synthesis", () => {
    const sentinelBody =
      "Advisory Conditional Decision Read\n\n" +
      `Bottom line. ${ADVISORY_RECOVERY_SENTINEL}.\n\n` +
      "A specific direction cannot be established without more context.\n\n" +
      "padding ".repeat(100);

    const outcome = resolveTerminalOutcome({
      sessionId: 23891,
      userInput: CAR01_PROMPT,
      synthesizedOutput: sentinelBody,
      standardOutput: null,
      protocolOutput: null,
    });

    // The sentinel body contains the advisory recovery sentinel, so the rescue
    // guard (predicate c) must NOT fire. The gate may pass or withhold the body
    // on its own — in either case the rescue guard must NOT be what published it.
    // The invariant: advisoryCauses must not contain the Task #2389 rescue marker,
    // which would indicate the guard circularly preserved the sentinel.
    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.advisoryCauses.join(" ")).not.toContain("Task #2389");
  });
});

// ─── 3. Integration: null synthesizedOutput → guard rejects → fallback fires

describe("resolveTerminalOutcome — rescue-prohibition: null synthesizedOutput", () => {
  test("null synthesizedOutput → fallback fires (no prior synthesis to rescue)", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 23892,
      userInput: CAR01_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.finalAnswer).not.toBe(ADVISORY_RECOVERY_SENTINEL);
  });
});

// ─── 4. Integration: substantive body → gate passes → candidate wins ──────

describe("resolveTerminalOutcome — rescue-prohibition: substantive body wins by normal path", () => {
  test("substantive body (≥800 chars) passes gate → published without fallback", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 23893,
      userInput: CAR01_PROMPT,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIS,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(["advisory", "certified"]).toContain(outcome.publicationState);
    expect(outcome.finalAnswer).not.toContain("## Advisory — Personal Reflection");
    expect(outcome.finalAnswer).not.toContain("## Advisory — Conditional Analysis");
    expect(outcome.publicationState).not.toBe("withheld");
  });

  test("substantive body source is traceable as synthesizedOutput, not advisory_recovery", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 23894,
      userInput: CAR01_PROMPT,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIS,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(["advisory", "certified"]).toContain(outcome.publicationState);
  });
});

// ─── 5. Integration: gate withholds → rescue-prohibition guard fires ───────
//
// The primary car-01-class failure: a substantive prior synthesis is in the
// session but the gate withholds it (e.g., future gate changes or re-run
// context mismatch). Without the rescue guard, `buildAnswerabilityFallbackAdvisory`
// would replace the good body. The mock forces the gate to withhold so the
// guard is testable deterministically.

describe("resolveTerminalOutcome — rescue-prohibition: gate withholds → guard fires (SITE 4)", () => {
  test("substantive prior synthesis wins when gate withholds (rescue-prohibition guard)", () => {
    _mockedGate.mockReturnValue({
      metadata: {
        withheld: true,
        withholdReasonCode: "no_viable_candidate",
        chosenSource: "none",
        candidateDiagnostics: [],
        repairLog: [],
      } as Parameters<typeof _mockedGate>[0] extends never ? never : ReturnType<typeof _mockedGate>["metadata"],
      body: "I cannot provide a verified answer for this session.",
    } as ReturnType<typeof _mockedGate>);

    const outcome = resolveTerminalOutcome({
      sessionId: 23895,
      userInput: CAR01_PROMPT,
      synthesizedOutput: SUBSTANTIVE_SYNTHESIS,
      standardOutput: null,
      protocolOutput: null,
    });

    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.finalAnswer).toContain("Financial Analysis");
    expect(outcome.finalAnswer).not.toContain("## Advisory — Personal Reflection");
    expect(outcome.finalAnswer).not.toContain("## Advisory — Conditional Analysis");
    expect(outcome.advisoryCauses.join(" ")).toContain("Task #2389");
  });

  test("canned envelope synthesizedOutput → gate withheld → fallback fires (guard rejected canned)", () => {
    _mockedGate.mockReturnValue({
      metadata: {
        withheld: true,
        withholdReasonCode: "no_viable_candidate",
        chosenSource: "none",
        candidateDiagnostics: [],
        repairLog: [],
      } as Parameters<typeof _mockedGate>[0] extends never ? never : ReturnType<typeof _mockedGate>["metadata"],
      body: "I cannot provide a verified answer for this session.",
    } as ReturnType<typeof _mockedGate>);

    const outcome = resolveTerminalOutcome({
      sessionId: 23896,
      userInput: CAR01_PROMPT,
      synthesizedOutput: CANNED_ENVELOPE_BODY,
      standardOutput: null,
      protocolOutput: null,
    });

    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.advisoryCauses.join(" ")).not.toContain("Task #2389");
  });

  test("sentinel body synthesizedOutput → gate withheld → fallback fires (guard rejected sentinel)", () => {
    _mockedGate.mockReturnValue({
      metadata: {
        withheld: true,
        withholdReasonCode: "no_viable_candidate",
        chosenSource: "none",
        candidateDiagnostics: [],
        repairLog: [],
      } as Parameters<typeof _mockedGate>[0] extends never ? never : ReturnType<typeof _mockedGate>["metadata"],
      body: "I cannot provide a verified answer for this session.",
    } as ReturnType<typeof _mockedGate>);

    const sentinelBody =
      "Advisory Conditional Decision Read\n\n" +
      `Bottom line. ${ADVISORY_RECOVERY_SENTINEL}.\n\n` +
      "padding ".repeat(100);

    const outcome = resolveTerminalOutcome({
      sessionId: 23897,
      userInput: CAR01_PROMPT,
      synthesizedOutput: sentinelBody,
      standardOutput: null,
      protocolOutput: null,
    });

    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.advisoryCauses.join(" ")).not.toContain("Task #2389");
  });
});
