import { describe, expect, it } from "vitest";
import { runInterPhaseSemanticVerification } from "../../../server/lib/runtime/semantic-verifier";

describe("semantic verifier session cancellation", () => {
  it("rejects immediately when canonical terminalization already aborted the session", async () => {
    const controller = new AbortController();
    controller.abort(new Error("canonical terminal commit"));

    await expect(runInterPhaseSemanticVerification(
      43096,
      "phase_19",
      "Current phase output with enough substantive text to pass the trivial input guards.",
      "Prior phase output summary with enough substantive text to reach the verifier call path safely.",
      "Should we accept the acquisition offer?",
      33,
      undefined,
      undefined,
      controller.signal,
    )).rejects.toThrow("canonical terminal commit");
  });
});
