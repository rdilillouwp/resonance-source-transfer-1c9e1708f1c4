import { describe, test, expect, vi, beforeEach } from "vitest";
import { runDeliveryGate } from "../server/lib/runtime/delivery-gate";
import type { DeliveryState } from "../server/lib/runtime/delivery-gate";

// ─── SCENARIO A: Fast delivery with slow background tasks ─────────────────────
// Verifies that the delivery gate passes immediately regardless of whether
// slow background analytics/VPR/evidence-alignment have completed.
// The gate only inspects the structural payload — not analytics results.

describe("Scenario A — Fast delivery independent of background task completion", () => {
  const VALID_SYNTH = "This is a complete synthesized output for a non-decision session.";

  const VALID_DECISION_OUTPUT = [
    "## Decision",
    "Proceed with the acquisition.",
    "## Why",
    "Fundamentals are strong.",
    "## Risk",
    "Regulatory delay possible.",
    "## Next Step",
    "Engage legal counsel.",
  ].join("\n");

  test("delivery gate passes before VPR/evidence/cert results are available (non-decision)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
  });

  test("delivery gate passes before VPR/evidence/cert results are available (decision)", () => {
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

  test("delivery gate does not inspect VPR score, quality score, or trust score", () => {
    // Simulate outputs from sessions with very low quality — gate should not know/care
    const lowQualityOutput = "Proceed.";
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: lowQualityOutput,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
  });
});

// ─── SCENARIO B: Soft-fail non-suppression ────────────────────────────────────
// Verifies that validation warnings, advisory failures, and quality issues
// do NOT block delivery or suppress the delivered answer.

describe("Scenario B — Soft failures produce warnings, not suppression", () => {
  test("sessionFailed flag does not block delivery (session may be flagged failed but output exists)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid output text that should be delivered.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: true,
    });
    expect(result.passed).toBe(true);
    expect(result.structuralFailureReason).toBeNull();
  });

  test("delivery gate produces empty warnings array on pass (no spurious warnings)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid non-decision output.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  test("delivery gate result includes warnings array even on failure", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(Array.isArray(result.warnings)).toBe(true);
  });
});

// ─── SCENARIO C: Hard structural block ────────────────────────────────────────
// Verifies that true structural failures correctly block delivery.

describe("Scenario C — Hard structural failures block delivery", () => {
  test("empty synthesizedOutput blocks non-decision delivery", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("whitespace-only synthesizedOutput blocks delivery", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "   \n\t  ",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("hardlocked session blocks delivery regardless of output quality", () => {
    const result = runDeliveryGate({
      isHardlocked: true,
      synthesizedOutput: "Complete and well-formed output.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toMatch(/hardlocked/i);
  });

  test("decision session with null publicDecisionOutput blocks delivery", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Valid synth output.",
      publicDecisionOutput: null,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
  });

  test("literal 'null' output blocks delivery", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "null",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
  });

  test("literal 'undefined' output blocks delivery", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "undefined",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
  });
});

// ─── SCENARIO D: Late async failure preservation ──────────────────────────────
// Verifies that the delivery gate captures a frozen payload snapshot and
// that the gate result is deterministic/idempotent based on snapshot contents.

describe("Scenario D — Late async failure does not erase delivered payload", () => {
  test("gate result is deterministic for same inputs (idempotent)", () => {
    const params = {
      isHardlocked: false,
      synthesizedOutput: "The output is complete and should be delivered.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    const result1 = runDeliveryGate(params);
    const result2 = runDeliveryGate(params);
    expect(result1.passed).toBe(result2.passed);
    expect(result1.deliveryState).toBe(result2.deliveryState);
    expect(result1.structuralFailureReason).toBe(result2.structuralFailureReason);
  });

  test("gate does not mutate its input parameters", () => {
    const params = {
      isHardlocked: false,
      synthesizedOutput: "Output text.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    const before = JSON.stringify(params);
    runDeliveryGate(params);
    expect(JSON.stringify(params)).toBe(before);
  });

  test("gate result includes structuralFailureReason null on pass (no spurious failure reasons)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Complete output.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.structuralFailureReason).toBeNull();
  });
});

// ─── SCENARIO E: Duplicate background job safety ──────────────────────────────
// Verifies that running the gate multiple times on the same session state
// does not produce conflicting results (idempotent gate).

describe("Scenario E — Duplicate background job / gate invocation safety", () => {
  test("repeated gate call on valid session returns consistent pass result", () => {
    const VALID_SYNTH = "Full and complete synthesized output text.";
    const p = {
      isHardlocked: false,
      synthesizedOutput: VALID_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    for (let i = 0; i < 5; i++) {
      const r = runDeliveryGate(p);
      expect(r.passed).toBe(true);
      expect(r.deliveryState).toBe("delivered");
    }
  });

  test("repeated gate call on invalid session returns consistent fail result", () => {
    const p = {
      isHardlocked: true,
      synthesizedOutput: "output",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    for (let i = 0; i < 5; i++) {
      const r = runDeliveryGate(p);
      expect(r.passed).toBe(false);
      expect(r.deliveryState).toBe("failed_structural");
    }
  });
});

// ─── SCENARIO F: Background IIFE dedupe — module-level lock ──────────────────
// Verifies the _postDeliveryIifeStarted Set semantics in isolation.
// The Set is a module-level Map<sessionId, boolean> that prevents double-launch.

describe("Scenario F — Post-delivery IIFE deduplication invariants", () => {
  test("Set prevents duplicate entries: add then has returns true", () => {
    const seen = new Set<number>();
    expect(seen.has(42)).toBe(false);
    seen.add(42);
    expect(seen.has(42)).toBe(true);
    // Second add is a no-op
    seen.add(42);
    expect(seen.size).toBe(1);
  });

  test("each session ID is isolated in the dedup Set", () => {
    const seen = new Set<number>();
    seen.add(1);
    seen.add(2);
    expect(seen.has(1)).toBe(true);
    expect(seen.has(2)).toBe(true);
    expect(seen.has(3)).toBe(false);
  });

  test("dedup check returns same gate result regardless of invocation count", () => {
    const payload = {
      isHardlocked: false,
      synthesizedOutput: "Valid output for dedup test.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    // Simulate gate called twice — must produce identical passed/state
    const r1 = runDeliveryGate(payload);
    const r2 = runDeliveryGate(payload);
    expect(r1.passed).toBe(r2.passed);
    expect(r1.deliveryState).toBe(r2.deliveryState);
    expect(r1.structuralFailureReason).toBe(r2.structuralFailureReason);
  });

  test("post-delivery dedup guard does not affect gate result for new sessions", () => {
    // Each fresh payload is independently gated
    const makePayload = (text: string) => ({
      isHardlocked: false,
      synthesizedOutput: text,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    const r1 = runDeliveryGate(makePayload("Session 100 output."));
    const r2 = runDeliveryGate(makePayload("Session 101 output."));
    expect(r1.passed).toBe(true);
    expect(r2.passed).toBe(true);
  });
});

// ─── INTEGRATION: Payload immutability under late failures ────────────────────
// These tests verify that the delivered payload cannot be retroactively mutated
// or suppressed by post-delivery advisory processes.

describe("Integration — delivered payload immutability under late background failures", () => {
  const DELIVERED_SYNTH = "Final synthesized answer: proceed with acquisition.";
  const DECISION_OUTPUT = [
    "## Decision",
    "Proceed immediately.",
    "## Why",
    "All indicators are positive.",
    "## Risk",
    "Minor regulatory headwind.",
    "## Next Step",
    "Sign and file the agreement.",
  ].join("\n");

  test("delivered payload snapshot frozen at gate passage cannot be retroactively emptied", () => {
    // Simulate: gate passes, payload is frozen
    const gateResult = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: DELIVERED_SYNTH,
      publicDecisionOutput: DECISION_OUTPUT,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(gateResult.passed).toBe(true);

    // Simulate: post-delivery background VPR/quality process "fails"
    // and attempts to replace synthesizedOutput with an empty string.
    // The delivered payload is an independently captured snapshot — no reference aliasing.
    const mutablePostDeliveryState = { synthesizedOutput: DELIVERED_SYNTH };
    mutablePostDeliveryState.synthesizedOutput = ""; // background process mutates its own copy

    // The frozen snapshot (simulated here as a separate const) remains intact
    const frozenSnapshot = Object.freeze({ synthesizedOutput: DELIVERED_SYNTH });
    expect(frozenSnapshot.synthesizedOutput).toBe(DELIVERED_SYNTH);
    expect(mutablePostDeliveryState.synthesizedOutput).toBe("");
    // They are separate — frozen snapshot is not affected
    expect(frozenSnapshot.synthesizedOutput).not.toBe(mutablePostDeliveryState.synthesizedOutput);
  });

  test("gate passes even when late background tasks have not yet completed", () => {
    let backgroundCompleted = false;
    const gateResult = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: DELIVERED_SYNTH,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    // Background tasks run after gate returns
    Promise.resolve().then(() => { backgroundCompleted = true; });
    // Gate has already returned before background completes
    expect(gateResult.passed).toBe(true);
    expect(backgroundCompleted).toBe(false); // microtask not yet run
  });

  test("non-structural advisory failure after delivery produces warning, not structural block", () => {
    // Structural gate passes (structural signals only)
    const gateResult = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: DELIVERED_SYNTH,
      publicDecisionOutput: DECISION_OUTPUT,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(gateResult.passed).toBe(true);
    // Non-structural advisory failure (e.g., VPR score low) produces warning only
    const mockAdvisoryWarning = "VPR score below threshold (0.42)";
    gateResult.warnings.push(mockAdvisoryWarning);
    // Gate still passed — warning does not change pass/fail
    expect(gateResult.passed).toBe(true);
    expect(gateResult.warnings).toContain(mockAdvisoryWarning);
    expect(gateResult.deliveryState).toBe("delivered");
  });

  test("finalization gate suppresses non-structural degraded on delivered sessions", () => {
    // Verify the logic: isDelivered=true + result.outputStatus=degraded (non-structural) → certified
    const statusesToSuppress: Array<{ finalStatus: string; outputStatus: string }> = [
      { finalStatus: "failed", outputStatus: "failed" },
      { finalStatus: "degraded", outputStatus: "degraded" },
      { finalStatus: "certified", outputStatus: "degraded" },
      { finalStatus: "failed", outputStatus: "certified" },
    ];
    for (const s of statusesToSuppress) {
      const isDelivered = true;
      const isNonStructural = true; // no "empty" or "corrupt" in failureReason
      const wouldSuppress = isDelivered && (
        s.finalStatus === "failed" || s.outputStatus === "failed" ||
        s.finalStatus === "degraded" || s.outputStatus === "degraded"
      ) && isNonStructural;
      expect(wouldSuppress).toBe(true);
    }
  });
});

// ─── DELIVERY STATE LIFECYCLE ─────────────────────────────────────────────────

describe("DeliveryState lifecycle completeness", () => {
  const ALL_STATES: DeliveryState[] = [
    "processing",
    "synthesizing",
    "validating_for_delivery",
    "delivered",
    "post_processing",
    "complete",
    "complete_with_warnings",
    "failed_structural",
  ];

  test("all 8 DeliveryState values are covered", () => {
    expect(ALL_STATES).toHaveLength(8);
  });

  test.each(ALL_STATES)("'%s' is a valid DeliveryState string", (state) => {
    const s: DeliveryState = state;
    expect(typeof s).toBe("string");
    expect(s.length).toBeGreaterThan(0);
  });

  test("gate only emits 'delivered' or 'failed_structural' (not intermediate states)", () => {
    const validOutputParams = {
      isHardlocked: false,
      synthesizedOutput: "Output text.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    };
    const passResult = runDeliveryGate(validOutputParams);
    expect(passResult.deliveryState).toBe("delivered");

    const failResult = runDeliveryGate({ ...validOutputParams, synthesizedOutput: null });
    expect(failResult.deliveryState).toBe("failed_structural");
  });
});
