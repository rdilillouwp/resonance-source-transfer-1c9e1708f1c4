import { describe, expect, it, vi } from "vitest";
import {
  EnrichedInfraFailure,
  resolvePhaseLoopSafetyNetOnce,
} from "../../../server/lib/runtime/phase-loop-error-classifier";

describe("public route phase-loop safety-net boundary", () => {
  it("reuses an inner handled outcome and never invokes terminal handling twice", async () => {
    const handledOutcome = {
      action: "failed_status",
      terminalReceiptConfirmed: true,
    };
    const enriched = new EnrichedInfraFailure(
      {
        class: "infra",
        matchedMarker: "default_no_route_marker_matched",
        errorClassName: "DatabaseError",
        errorMessage: "write failed",
      },
      new Error("write failed"),
      "inner_phase_controller",
      handledOutcome,
    );
    const outerSafetyNet = vi.fn(async () => ({
      action: "failed_status",
      terminalReceiptConfirmed: false,
    }));

    await expect(
      resolvePhaseLoopSafetyNetOnce(enriched, outerSafetyNet),
    ).resolves.toBe(handledOutcome);
    expect(outerSafetyNet).not.toHaveBeenCalled();
  });

  it("invokes the outer safety net exactly once for an unhandled throw", async () => {
    const expected = {
      action: "route_withhold",
      terminalReceiptConfirmed: true,
    };
    const outerSafetyNet = vi.fn(async () => expected);

    await expect(
      resolvePhaseLoopSafetyNetOnce(new Error("unhandled"), outerSafetyNet),
    ).resolves.toBe(expected);
    expect(outerSafetyNet).toHaveBeenCalledTimes(1);
  });
});