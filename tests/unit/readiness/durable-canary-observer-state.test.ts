import { describe, expect, it } from "vitest";
import { observerShouldKeepWaiting } from "../../../scripts/readiness/durable-canary-observer-state";

describe("durable canary observer", () => {
  it("keeps waiting regardless of total age while durable liveness is fresh", () => {
    const now = Date.now();
    expect(observerShouldKeepWaiting({ terminal: false, newestDurableLivenessAt: new Date(now - 30_000).toISOString(), now, inactivityThresholdMs: 180_000 })).toBe(true);
  });
  it("stops only after terminal state or stale liveness", () => {
    const now = Date.now();
    expect(observerShouldKeepWaiting({ terminal: true, newestDurableLivenessAt: new Date(now).toISOString(), now, inactivityThresholdMs: 180_000 })).toBe(false);
    expect(observerShouldKeepWaiting({ terminal: false, newestDurableLivenessAt: new Date(now - 181_000).toISOString(), now, inactivityThresholdMs: 180_000 })).toBe(false);
  });
});
