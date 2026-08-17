/**
 * tests/unit/confidence-evaluator.test.ts
 *
 * Task #2228 (WS3) — "One confidence number".
 *
 * Regression coverage for the `measured` flag on ConfidenceEvaluation. The flag is
 * the signal that lets callers (enforcePostSynthesisContract) avoid turning a
 * no-measurement result ("Medium") into a measured-looking numeric score (55).
 *
 * Two no-measurement paths are covered:
 *   1. empty/too-short protocol output short-circuits before any model call (pure);
 *   2. a completed model call whose JSON has a missing/invalid `level` must be
 *      treated as unmeasured, not coerced to a measured "Medium".
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

import { callModel } from "../../server/lib/runtime/providers";
import { evaluateConfidence } from "../../server/lib/runtime/confidence-evaluator";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

describe("confidence-evaluator — measured flag (Task #2228 WS3)", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
  });

  it("marks the no-measurement fallback measured:false when the output is empty", async () => {
    // Empty output short-circuits before any model call.
    const result = await evaluateConfidence("", "Should I take the job?");
    expect(result.measured).toBe(false);
    expect(result.level).toBe("Medium");
    expect(mockCallModel).not.toHaveBeenCalled();
  });

  it("marks the no-measurement fallback measured:false when the output is too short", async () => {
    // "short" is 5 chars (< the 10-char minimum), so evaluation short-circuits.
    const result = await evaluateConfidence("short", "Should I take the job?");
    expect(result.measured).toBe(false);
    expect(mockCallModel).not.toHaveBeenCalled();
  });

  it("keeps a real measurement measured:true when the model returns a valid level", async () => {
    mockCallModel.mockResolvedValue({ output: JSON.stringify({ level: "Medium", justification: "ok" }) });
    const result = await evaluateConfidence("This is a sufficiently long protocol output for evaluation.", "q");
    expect(result.measured).toBe(true);
    expect(result.level).toBe("Medium");
  });

  it("REGRESSION: a completed call with a MISSING level must be treated as unmeasured (not a fabricated Medium/55)", async () => {
    mockCallModel.mockResolvedValue({ output: JSON.stringify({ justification: "no level field" }) });
    const result = await evaluateConfidence("This is a sufficiently long protocol output for evaluation.", "q");
    expect(result.measured).toBe(false);
  });

  it("REGRESSION: a completed call with an INVALID level must be treated as unmeasured (not a fabricated Medium/55)", async () => {
    mockCallModel.mockResolvedValue({ output: JSON.stringify({ level: "Certain", justification: "bogus level" }) });
    const result = await evaluateConfidence("This is a sufficiently long protocol output for evaluation.", "q");
    expect(result.measured).toBe(false);
  });
});
