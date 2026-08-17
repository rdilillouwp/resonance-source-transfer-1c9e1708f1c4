/**
 * Task #2913 / #2562 — abort propagation through the canonical callModel
 * waterfall used by decision compression.
 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

const callModelMock = vi.hoisted(() => vi.fn());
vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: callModelMock,
}));

import { _resetForTests } from "../../server/lib/runtime/concurrency-throttle";
import {
  compressDecisionOutput,
  applyArtifactRemoval,
} from "../../server/lib/runtime/decision-compression";

function makeLockedOutput(overrides: { why?: string } = {}): string {
  const why =
    overrides.why ??
    "The compensation gap is material and the offer is structurally better. " +
      "The current employer counter does not close the gap, which signals the ceiling is real.";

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
    "If the counter-offer matches salary and scope; If the new role has undisclosed structural problems",
    "",
    "What to do next",
    "Request final offer documentation before end of week.",
    "",
    "Trust line",
    "The numbers and structure both point the same direction.",
  ].join("\n");
}

function makeVerboseLockedOutput(): string {
  const verboseWhy = Array(70)
    .fill(
      "It is important to note that the compensation gap is material and that is why the offer is better.",
    )
    .join(" ");
  return makeLockedOutput({ why: verboseWhy });
}

function makeAcceptableCompressedOutput(): string {
  const why = Array(24)
    .fill(
      "The offer has materially better compensation, broader scope, clearer authority, and bounded downside while the current counter confirms the existing ceiling.",
    )
    .join(" ");
  return makeLockedOutput({ why });
}

function abortError(): Error {
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

function modelResult(output: string) {
  return {
    output,
    promptTokens: 100,
    completionTokens: 250,
    model: "gpt-5",
    provider: "openai",
    finishReason: "stop",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests();
  callModelMock.mockImplementation(async (options: { signal?: AbortSignal }) => {
    if (options.signal?.aborted) throw abortError();
    return modelResult(makeAcceptableCompressedOutput());
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  _resetForTests();
});

describe("compressDecisionOutput — canonical model waterfall signal", () => {
  test("returns artifact-removed text when externalSignal is pre-aborted", async () => {
    const verboseOutput = makeVerboseLockedOutput();
    const controller = new AbortController();
    controller.abort();

    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: controller.signal },
    );

    expect(result).toBe(applyArtifactRemoval(verboseOutput));
    expect(callModelMock).toHaveBeenCalledOnce();
    expect(callModelMock.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      role: "decision_compression",
      signal: expect.any(AbortSignal),
    });
    expect(callModelMock.mock.calls[0][0]).not.toHaveProperty("model");
  });

  test("preserves all seven section titles after abort fallback", async () => {
    const verboseOutput = makeVerboseLockedOutput();
    const controller = new AbortController();
    controller.abort();

    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: controller.signal },
    );

    for (const title of [
      "Status strip",
      "Decision",
      "Why this is the right call",
      "Main risk",
      "What would change the answer",
      "What to do next",
      "Trust line",
    ]) {
      expect(result).toContain(title);
    }
  });

  test("does not publish an LLM payload after a pre-abort", async () => {
    const sentinel = "SENTINEL_LLM_OUTPUT_SHOULD_NOT_APPEAR";
    callModelMock.mockImplementationOnce(async (options: { signal?: AbortSignal }) => {
      if (options.signal?.aborted) throw abortError();
      return modelResult(makeLockedOutput({ why: sentinel }));
    });

    const verboseOutput = makeVerboseLockedOutput();
    const controller = new AbortController();
    controller.abort();

    const result = await compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: controller.signal },
    );

    expect(result).not.toContain(sentinel);
  });

  test("mid-flight abort reaches callModel and returns the deterministic fallback", async () => {
    let rejectCall!: (reason: unknown) => void;
    callModelMock.mockImplementationOnce((options: { signal?: AbortSignal }) => {
      return new Promise((_, reject) => {
        rejectCall = reject;
        options.signal?.addEventListener("abort", () => reject(abortError()), { once: true });
      });
    });

    const verboseOutput = makeVerboseLockedOutput();
    const controller = new AbortController();
    const resultPromise = compressDecisionOutput(
      verboseOutput,
      "Should I take the new job offer?",
      { externalSignal: controller.signal },
    );

    await vi.waitFor(() => expect(callModelMock).toHaveBeenCalledOnce());
    const passedSignal = callModelMock.mock.calls[0][0].signal as AbortSignal;
    expect(passedSignal.aborted).toBe(false);

    controller.abort();
    expect(passedSignal.aborted).toBe(true);
    // Defensive fallback for mock implementations that do not observe the signal.
    rejectCall(abortError());

    await expect(resultPromise).resolves.toBe(applyArtifactRemoval(verboseOutput));
  });

  test("a live signal reaches callModel without a role-local model pin", async () => {
    const controller = new AbortController();
    await compressDecisionOutput(
      makeVerboseLockedOutput(),
      "Should I take the new job offer?",
      { externalSignal: controller.signal, sessionId: 4242 },
    );

    expect(callModelMock).toHaveBeenCalledOnce();
    const options = callModelMock.mock.calls[0][0];
    expect(options).toMatchObject({
      provider: "openai",
      role: "decision_compression",
      sessionId: 4242,
      signal: expect.any(AbortSignal),
    });
    expect(options.signal.aborted).toBe(false);
    expect(options).not.toHaveProperty("model");
  });
});
