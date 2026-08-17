/**
 * tests/unit/decision-state-confidence-backfill.test.ts
 *
 * Task #2228 (WS3) — "One confidence number".
 *
 * Regression coverage proving a coarse *label* cannot become a Medium/High
 * measured-looking numeric confidence score without a real measurement.
 *
 * generatePublicOutputFields() is a degraded rescue path: it asks the model to
 * generate the missing public fields (including a coarse confidence label). That
 * label is not a live confidence measurement, so the label->score backfill must be
 * capped at the cautious floor (Low). Prior to the fix a generated "High" became 85
 * and "Medium" became 55.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

import { callModel } from "../../server/lib/runtime/providers";
import {
  generatePublicOutputFields,
  createInitialDecisionState,
  confidenceLabelToScore,
} from "../../server/lib/runtime/decision-state";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

function fieldGenJson(confidence: string): string {
  return JSON.stringify({
    decision: "Keep your current job and run a 3-month side test of the business.",
    primary_risk: "Loss of stable income impacts dependents before the side test validates revenue.",
    why: "Financial dependency forces income protection because dependents rely on it. The rejected alternative fails because it removes the safety net prematurely.",
    reversal_condition: "Side test fails to reach $5K MRR within 6 months of part-time operation.",
    action: "Block 15 hours this week for business development outreach.",
    confidence,
  });
}

describe("generatePublicOutputFields — label-to-score backfill caps at Low (Task #2228 WS3)", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
  });

  it("REGRESSION: a generated 'High' label must not become 85 — caps at Low", async () => {
    mockCallModel.mockResolvedValue({ output: fieldGenJson("High") });
    const state = createInitialDecisionState(1, "Should I quit my job to start a business?", "decision_ethics_tradeoff");
    const result = await generatePublicOutputFields(state, "SYNTHESIS BODY", "Should I quit my job to start a business?");
    expect(result.stability.confidenceScore).toBe(confidenceLabelToScore("Low"));
    expect(result.stability.confidenceScore).not.toBe(85);
    expect(result.stability.confidenceScore).not.toBe(55);
  });

  it("REGRESSION: a generated 'Medium' label must not become 55 — caps at Low", async () => {
    mockCallModel.mockResolvedValue({ output: fieldGenJson("Medium") });
    const state = createInitialDecisionState(2, "Should I relocate for a new role?", "decision_ethics_tradeoff");
    const result = await generatePublicOutputFields(state, "SYNTHESIS BODY", "Should I relocate for a new role?");
    expect(result.stability.confidenceScore).toBe(confidenceLabelToScore("Low"));
    expect(result.stability.confidenceScore).not.toBe(55);
  });

  it("a genuinely low generated label still maps to Low (no upgrade, no regression)", async () => {
    mockCallModel.mockResolvedValue({ output: fieldGenJson("Low") });
    const state = createInitialDecisionState(3, "Should I sign this vague contract?", "decision_ethics_tradeoff");
    const result = await generatePublicOutputFields(state, "SYNTHESIS BODY", "Should I sign this vague contract?");
    expect(result.stability.confidenceScore).toBe(confidenceLabelToScore("Low"));
  });
});
