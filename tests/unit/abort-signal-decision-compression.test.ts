/**
 * Task #2562 — Abort-signal regression tests for compressDecisionOutput.
 *
 * Verifies that passing a pre-aborted externalSignal causes compressDecisionOutput
 * to return the deterministic artifact-removed text rather than a successful LLM
 * result.  This prevents a future refactor from silently disconnecting the signal
 * from the callOpenAI call.
 *
 * Mechanism being tested (decision-compression.ts):
 *   1. externalSignal.aborted → abortController.abort() is called immediately.
 *   2. callOpenAI is invoked with the already-aborted abortController.signal.
 *   3. callOpenAI throws (AbortError) because the signal is aborted.
 *   4. The catch block returns `artifactRemoved` (deterministic pre-pass output).
 *
 * The spy on callOpenAI:
 *   - confirms the signal flows through (callOpenAI IS called — no early-exit before it)
 *   - is forced to throw an AbortError, matching what the real implementation does
 *     when its AbortSignal parameter is already aborted
 *   - ensures the function falls back to artifact-removed text, not a stale/empty string
 */

import { describe, test, expect, vi, afterEach } from "vitest";
import {
  compressDecisionOutput,
  applyArtifactRemoval,
} from "../../server/lib/runtime/decision-compression";

// ── Fixture helpers ────────────────────────────────────────────────────────────

function makeLockedOutput(overrides: {
  why?: string;
} = {}): string {
  const why =
    overrides.why ??
    "The compensation gap is material and the offer is structurally better. " +
    "The current employer counter doesn't close the gap, which signals the ceiling is real.";

  return [
    "Status strip",
    "Decision: Take the new offer  |  Confidence: High  |  Domain: Career  |  Mode: Decisive",
    "",
    "Decision",
    "Take the new job offer.",
    "",
    "Why this is the right call",
    why,
    "",
    "Main risk",
    "If the new company culture is misrepresented, integration risk is high.",
    "",
    "What would change the answer",
    "If counter-offer matches salary and scope; If new role has undisclosed structural problems",
    "",
    "What to do next",
    "Request final offer documentation before end of week.",
    "",
    "Trust line",
    "The numbers and structure both point the same direction.",
  ].join("\n");
}

/** Build a locked output whose word count exceeds every mode's maxWords (>500w). */
function makeVerboseLockedOutput(): string {
  const verboseWhy = Array(70)
    .fill(
      "It's important to note that the compensation gap is material and that is why the offer is better.",
    )
    .join(" ");
  return makeLockedOutput({ why: verboseWhy });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

afterEach(() => {
  vi.restoreAllMocks();
});

describe("compressDecisionOutput — pre-aborted externalSignal", () => {
  test("returns artifact-removed text when externalSignal is pre-aborted", async () => {
    // Arrange
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );
    const abortError = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    const spy = vi
      .spyOn(openaiMod, "callOpenAI")
      .mockRejectedValueOnce(abortError);

    const verboseOutput = makeVerboseLockedOutput();
    const abortController = new AbortController();
    abortController.abort(); // pre-abort before the call

    // Act
    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: abortController.signal },
    );

    // Assert: result must equal the deterministic artifact-removed text
    const expected = applyArtifactRemoval(verboseOutput);
    expect(result).toBe(expected);

    // Assert: callOpenAI was reached (signal is wired to callOpenAI, not an early-exit guard)
    expect(spy).toHaveBeenCalledOnce();

    // Assert: callOpenAI was called with an already-aborted AbortSignal
    const passedSignal = spy.mock.calls[0][3] as AbortSignal;
    expect(passedSignal).toBeInstanceOf(AbortSignal);
    expect(passedSignal.aborted).toBe(true);
  });

  test("result structure is preserved (all 7 section titles present) after abort fallback", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );
    const abortError = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    vi.spyOn(openaiMod, "callOpenAI").mockRejectedValueOnce(abortError);

    const verboseOutput = makeVerboseLockedOutput();
    const abortController = new AbortController();
    abortController.abort();

    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: abortController.signal },
    );

    const SECTION_TITLES = [
      "Status strip",
      "Decision",
      "Why this is the right call",
      "Main risk",
      "What would change the answer",
      "What to do next",
      "Trust line",
    ];
    for (const title of SECTION_TITLES) {
      expect(result, `Section title "${title}" must be present after abort fallback`).toContain(title);
    }
  });

  test("abort fallback result does not contain the LLM mock's output", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    // If LLM were reached and succeeded, it would return this sentinel
    const LLM_SENTINEL = "SENTINEL_LLM_OUTPUT_SHOULD_NOT_APPEAR";
    const successResult = {
      output: makeLockedOutput({ why: LLM_SENTINEL }),
      promptTokens: 100,
      completionTokens: 50,
      model: "gpt-4o",
      finishReason: "stop",
    };

    // Spy that throws on first call (abort path), but would return success on
    // subsequent calls — ensuring the abort path, not a timing race, is tested.
    const abortError = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    vi.spyOn(openaiMod, "callOpenAI")
      .mockRejectedValueOnce(abortError)
      .mockResolvedValue(successResult as never);

    const verboseOutput = makeVerboseLockedOutput();
    const abortController = new AbortController();
    abortController.abort();

    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: abortController.signal },
    );

    expect(result).not.toContain(LLM_SENTINEL);
  });

  test("mid-flight abort: returns artifact-removed when signal fires while callOpenAI is pending", async () => {
    // This test exercises the event-listener path in decision-compression.ts:
    //   externalSignal.addEventListener("abort", () => abortController.abort(), { once: true })
    // The listener fires when we abort mid-flight, propagating to the internal controller.
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    // A never-resolving promise that we control — simulates an in-flight LLM call.
    let rejectCall!: (reason: unknown) => void;
    const neverResolvingCall = new Promise<never>((_, reject) => {
      rejectCall = reject;
    });

    const spy = vi
      .spyOn(openaiMod, "callOpenAI")
      .mockReturnValueOnce(neverResolvingCall as never);

    const verboseOutput = makeVerboseLockedOutput();
    const abortController = new AbortController();

    // Start the function with a live (non-aborted) signal — event listener is registered
    // synchronously before the first `await callOpenAI`.
    const resultPromise = compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: abortController.signal },
    );

    // Confirm callOpenAI was reached before we abort.
    // withConcurrencyThrottle + acquireProviderSlot are async, so we waitFor
    // rather than asserting synchronously on the next line.
    await vi.waitFor(() => expect(spy).toHaveBeenCalledOnce());

    // Verify the signal passed to callOpenAI is the composed internal one (not yet aborted)
    const passedSignal = spy.mock.calls[0][3] as AbortSignal;
    expect(passedSignal).toBeInstanceOf(AbortSignal);
    expect(passedSignal.aborted).toBe(false);

    // Fire the external signal mid-flight.
    // AbortSignal event listeners fire synchronously on abort(), so the internal
    // abortController is aborted immediately by the registered listener.
    abortController.abort();

    // The internal signal must now be aborted (proving the listener fired)
    expect(passedSignal.aborted).toBe(true);

    // Simulate the provider honouring the abort (real callOpenAI would do this automatically)
    const abortError = Object.assign(
      new Error("The operation was aborted"),
      { name: "AbortError" },
    );
    rejectCall(abortError);

    // Function must resolve to artifact-removed text, not hang or throw
    const result = await resultPromise;
    const expected = applyArtifactRemoval(verboseOutput);
    expect(result).toBe(expected);
  });

  test("non-aborted signal does not short-circuit — callOpenAI is reached", async () => {
    const openaiMod = await import(
      "../../server/lib/runtime/providers/openai"
    );

    const verboseOutput = makeVerboseLockedOutput();

    // Build a compressed output with 200+ words so it passes the floor check.
    const richWhy = [
      "The compensation gap is material and the offer is structurally better than the current role.",
      "The current employer counter does not close the gap, which signals the salary ceiling is real.",
      "An asymmetric offer where the upside is clear and the downside is bounded by a solid re-entry",
      "profile is a rare configuration. The new company has a demonstrably larger scope and the team",
      "composition is more senior. Role clarity is higher and the reporting line is direct. Combined,",
      "these structural signals point in the same direction as the financial analysis.",
    ].join(" ");
    const compressedBody = makeLockedOutput({ why: richWhy });

    const mockResult = {
      output: compressedBody,
      promptTokens: 100,
      completionTokens: 50,
      model: "gpt-4o",
      finishReason: "stop",
    };
    const spy = vi
      .spyOn(openaiMod, "callOpenAI")
      .mockResolvedValueOnce(mockResult as never);

    // Live (non-aborted) controller
    const abortController = new AbortController();

    await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: abortController.signal },
    );

    // LLM was called (signal was live, not aborted)
    expect(spy).toHaveBeenCalledOnce();

    // Signal passed to callOpenAI must NOT be aborted
    const passedSignal = spy.mock.calls[0][3] as AbortSignal;
    expect(passedSignal).toBeInstanceOf(AbortSignal);
    expect(passedSignal.aborted).toBe(false);
  });
});
