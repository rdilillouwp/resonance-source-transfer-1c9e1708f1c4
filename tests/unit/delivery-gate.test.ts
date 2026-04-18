import { describe, test, expect } from "vitest";
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";

const VALID_SYNTH = "This is a valid synthesized output with sufficient length to pass the gate.";

const VALID_DECISION_OUTPUT = [
  "## Decision",
  "Proceed with the acquisition.",
  "## Why",
  "The fundamentals are strong and timing aligns.",
  "## Risk",
  "Regulatory approval may be delayed.",
  "## Next Step",
  "Engage legal counsel this week.",
].join("\n");

describe("runDeliveryGate — highest-value delivery invariants", () => {

  test("passes: valid non-decision session with synthesized output", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
    expect(result.structuralFailureReason).toBeNull();
  });

  test("passes: valid decision session with all four required sections", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: VALID_DECISION_OUTPUT,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
  });

  test("blocks: synthesizedOutput is null — core empty-output regression guard", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("blocks: synthesizedOutput is literal 'undefined' — serialization corruption guard", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "undefined",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("blocks: decision session has no publicDecisionOutput — decision delivery guard", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/publicDecisionOutput/i);
  });

  test("blocks: decision output missing required Decision section", () => {
    const incompleteOutput = ["## Why", "Rationale.", "## Risk", "Some risk.", "## Next Step", "Act now."].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: incompleteOutput,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/decision/i);
  });

});
