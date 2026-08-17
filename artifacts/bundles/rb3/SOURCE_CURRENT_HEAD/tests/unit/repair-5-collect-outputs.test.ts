/**
 * tests/unit/repair-5-collect-outputs.test.ts
 *
 * Repair 5 — extractCleanPublicOutput: Priority 3 (publicDecisionOutput) removed.
 * Sessions whose only clean output was publicDecisionOutput must now return
 * NO_CLEAN_PUBLIC_OUTPUT, not a valid scored output.
 *
 * NOTE: collect-outputs.ts has top-level argument-parsing side effects (process.exit)
 * that fire when the module is imported in a test environment. The logic under test is
 * self-contained; this file replicates it here to avoid the side-effect import.
 *
 * 5 tests total.
 */

import { describe, it, expect, vi } from "vitest";

// ── Replicate extractCleanPublicOutput logic (Repair 5 version) ──────────────
// Any change to the production function must be mirrored here to catch regressions.

interface CleanOutputExtracted { valid: true; output: string }
interface NoCleanOutput { valid: false; reason: "NO_CLEAN_PUBLIC_OUTPUT" }
type ExtractResult = CleanOutputExtracted | NoCleanOutput;

function extractCleanPublicOutput(pubResp: any): ExtractResult {
  const pr = pubResp?.publicResponse ?? {};

  // Priority 0: publication.benchmarkPayload
  if (typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim().length > 0) {
    return { valid: true, output: pubResp.publication.benchmarkPayload };
  }

  // Priority 1: presentation.resolvedPublicAnswer
  if (typeof pr.presentation?.resolvedPublicAnswer === "string" && pr.presentation.resolvedPublicAnswer.trim().length > 0) {
    return { valid: true, output: pr.presentation.resolvedPublicAnswer };
  }

  // Priority 2: answer field
  if (typeof pr.answer === "string" && pr.answer.trim().length > 0) {
    return { valid: true, output: pr.answer };
  }

  // Repair 5: Priority 3 (publicDecisionOutput) intentionally removed.
  // Diagnostic provenance:
  const _internalSynthesisLength = typeof pubResp?.synthesizedOutput === "string"
    ? (pubResp.synthesizedOutput as string).length
    : 0;
  const _publicAnswerLength =
    typeof (pr as any)?.presentation?.resolvedPublicAnswer === "string"
      ? ((pr as any).presentation.resolvedPublicAnswer as string).length
      : typeof (pr as any)?.answer === "string"
        ? ((pr as any).answer as string).length
        : 0;
  if (_internalSynthesisLength > 0 && _publicAnswerLength === 0) {
    console.debug(
      `[collect-outputs] extractCleanPublicOutput: internalSynthesisPresent=true ` +
      `internalSynthesisLength=${_internalSynthesisLength} publicAnswerLength=0 ` +
      `publicInternalMismatch=true — session has internal synthesis but no clean public answer`,
    );
  }

  return { valid: false, reason: "NO_CLEAN_PUBLIC_OUTPUT" };
}

// ─────────────────────────────────────────────────────────────────────────────

describe("Repair 5 — extractCleanPublicOutput removes publicDecisionOutput Priority 3", () => {
  it("R5-01: resolvedPublicAnswer present → valid output returned (Priority 1 path intact)", () => {
    const pubResp = {
      publicResponse: {
        presentation: { resolvedPublicAnswer: "A substantive answer here." },
      },
    };
    const result = extractCleanPublicOutput(pubResp);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.output).toBe("A substantive answer here.");
  });

  it("R5-02: publication.benchmarkPayload present → valid output returned (Priority 0 path intact)", () => {
    const pubResp = {
      publication: { benchmarkPayload: "Scored benchmark answer here." },
      publicResponse: {},
    };
    const result = extractCleanPublicOutput(pubResp);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.output).toBe("Scored benchmark answer here.");
  });

  it("R5-03: ONLY publicDecisionOutput present → NO_CLEAN_PUBLIC_OUTPUT (not scored)", () => {
    // Before Repair 5, this would return { valid: true, output: "..." }.
    // After Repair 5, Priority 3 is gone — sessions must have a real public answer.
    const pubResp = {
      publicDecisionOutput: "This was the old decision-route output.",
      publicResponse: {},
    };
    const result = extractCleanPublicOutput(pubResp);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.reason).toBe("NO_CLEAN_PUBLIC_OUTPUT");
  });

  it("R5-04: no output at all → NO_CLEAN_PUBLIC_OUTPUT", () => {
    const result = extractCleanPublicOutput({ publicResponse: {} });
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.reason).toBe("NO_CLEAN_PUBLIC_OUTPUT");
  });

  it("R5-05: internal synthesizedOutput present but no clean public answer → diagnostic logged + NO_CLEAN_PUBLIC_OUTPUT", () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const pubResp = {
      synthesizedOutput: "A".repeat(800), // internal synthesis present
      publicResponse: {},
    };
    const result = extractCleanPublicOutput(pubResp);
    expect(result.valid).toBe(false);
    expect(debugSpy).toHaveBeenCalledWith(
      expect.stringContaining("publicInternalMismatch=true"),
    );
    debugSpy.mockRestore();
  });
});
