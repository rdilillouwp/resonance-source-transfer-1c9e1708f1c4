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

// ─────────────────────────────────────────────────────────────────────────────
// Rerun actionKind — explicit delivery gate behavior (Task #1786)
//
// Policy: a rerun is a fresh execution whose output must pass the same
// structural delivery checks as any first-run session. The certification
// state of the original run is irrelevant.  The gate must NOT treat "rerun"
// as a block (like "withhold"/"escalate") nor bypass structural checks.
// ─────────────────────────────────────────────────────────────────────────────
describe("runDeliveryGate — actionKind=rerun explicit semantics", () => {

  test("passes: rerun with valid non-decision output applies standard structural checks and delivers", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: ["rule-a"],
        skipCode: "RERUN_REQUESTED",
      },
    });
    // A rerun with clean output must be delivered — it is NOT treated as withhold/escalate.
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
    expect(result.structuralFailureReason).toBeNull();
  });

  test("passes: rerun with valid decision output applies standard structural checks and delivers", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: VALID_DECISION_OUTPUT,
      isDecisionSession: true,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: [],
        skipCode: null,
      },
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
    expect(result.structuralFailureReason).toBeNull();
  });

  test("blocks: rerun with structurally corrupt output is blocked — same checks apply as any session", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "undefined",  // structural corruption sentinel
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: [],
        skipCode: null,
      },
    });
    // Structural checks still apply — a corrupt rerun must not pass the gate.
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("blocks: rerun with null synthesized output is blocked — no empty-output bypass", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: [],
        skipCode: null,
      },
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("blocks: rerun that is also hardlocked is blocked — hardlock takes precedence", () => {
    const result = runDeliveryGate({
      isHardlocked: true,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: [],
        skipCode: null,
      },
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/hardlocked/i);
  });

  test("rerun does NOT suppress structural failure for missing decision fields", () => {
    const missingDecisionOutput = ["## Why", "Rationale.", "## Risk", "Some risk.", "## Next Step", "Do it."].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: missingDecisionOutput,
      isDecisionSession: true,
      sessionFailed: false,
      crossPhaseRefereeHold: {
        actionKind: "rerun",
        blockingRuleIds: [],
        skipCode: null,
      },
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toMatch(/decision/i);
  });

});
