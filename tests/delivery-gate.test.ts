import { describe, test, expect } from "vitest";
import { runDeliveryGate } from "../server/lib/runtime/delivery-gate";
import type { DeliveryState } from "../server/lib/runtime/delivery-gate";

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

describe("runDeliveryGate — structural corruption checks", () => {
  test("passes for a valid non-decision session", () => {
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

  test("passes for a valid decision session with all required fields", () => {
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

  test("blocks when session is hardlocked", () => {
    const result = runDeliveryGate({
      isHardlocked: true,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/hardlocked/i);
  });

  test("blocks when synthesizedOutput is null", () => {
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

  test("blocks when synthesizedOutput is empty string", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "   ",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("passes when synthesizedOutput is short (short text is not a structural failure)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "short answer",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
  });

  test("blocks when output is literal 'undefined'", () => {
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

  test("blocks when output is literal 'null'", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "null",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
  });
});

describe("runDeliveryGate — decision field checks", () => {
  test("blocks when decision output is missing 'decision' field", () => {
    const output = [
      "## Why",
      "Rationale here.",
      "## Risk",
      "Some risk.",
      "## Next Step",
      "Do something.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/decision/i);
  });

  test("blocks when decision output is missing 'why' field", () => {
    const output = [
      "## Decision",
      "Do the thing.",
      "## Risk",
      "Some risk.",
      "## Next Step",
      "Do something.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/why/i);
  });

  test("blocks when decision output is missing 'primaryRisk' field", () => {
    const output = [
      "## Decision",
      "Do the thing.",
      "## Why",
      "Rationale here.",
      "## Next Step",
      "Do something.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/primaryRisk/i);
  });

  test("blocks when decision output is missing 'nextAction' field", () => {
    const output = [
      "## Decision",
      "Do the thing.",
      "## Why",
      "Rationale here.",
      "## Risk",
      "Some risk.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: output,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/nextAction/i);
  });

  test("blocks when decision session has no publicDecisionOutput (null is not acceptable)", () => {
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
});

describe("runDeliveryGate — non-suppression invariants", () => {
  test("does NOT block a session marked as failed (sessionFailed flag is non-blocking)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: true,
    });
    expect(result.passed).toBe(true);
  });

  test("returns warnings array (empty by default)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(Array.isArray(result.warnings)).toBe(true);
  });
});

describe("DeliveryState type coverage", () => {
  const validStates: DeliveryState[] = [
    "processing",
    "synthesizing",
    "validating_for_delivery",
    "delivered",
    "post_processing",
    "complete",
    "complete_with_warnings",
    "failed_structural",
  ];

  test.each(validStates)("'%s' is a valid DeliveryState", (state) => {
    const s: DeliveryState = state;
    expect(typeof s).toBe("string");
  });
});
