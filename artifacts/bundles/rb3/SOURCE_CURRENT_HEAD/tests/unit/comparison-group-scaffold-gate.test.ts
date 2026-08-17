import { describe, test, expect } from "vitest";
import { detectScaffoldLeak } from "../../server/lib/runtime/final-answer-resolver";

describe("comparison-group scaffold gate", () => {
  test("detectScaffoldLeak rejects CAR-02 scaffold", () => {
    const scaffoldText =
      "## Final Delivery: Structured Analytical Package\n\n" +
      "Context Overview\n\nCompletion Status: 100%\n\n" +
      "All Blocks Executed: 14/14\n\nCompletion Percentage: 100%";
    expect(detectScaffoldLeak(scaffoldText)).not.toBeNull();
  });

  test("detectScaffoldLeak passes clean advisory output", () => {
    const cleanText =
      "## My recommendation\n\n" +
      "Based on the evidence, you should consider option A because it reduces risk while preserving optionality.\n\n" +
      "**Bottom line:** Option A is the more defensible choice given what you have told me.";
    expect(detectScaffoldLeak(cleanText)).toBeNull();
  });

  test("gate behavior: scaffold-bearing synthesizedOutput sets protocolOutput to null", () => {
    const scaffoldOutput =
      "Final Delivery: Structured Analytical Package\n" +
      "Scope of Analysis: complete\n" +
      "Session Closure: confirmed";
    // Simulate isSynthesizedOutputSafeToDisplay
    const isSafe =
      scaffoldOutput.length >= 30 &&
      !/^\[object Object\]$/i.test(scaffoldOutput.trim());
    const leak = detectScaffoldLeak(scaffoldOutput);
    // Simulate the branch at routes.ts:17948-17955
    const protocolOutput = isSafe ? (leak ? null : scaffoldOutput) : null;
    expect(protocolOutput).toBeNull();
  });

  test("gate behavior: clean synthesizedOutput is served unchanged", () => {
    const cleanOutput =
      "This is a real advisory answer with enough length to pass the minimum check " +
      "and no scaffold markers at all. The recommendation stands on its own merits.";
    const isSafe =
      cleanOutput.length >= 30 &&
      !/^\[object Object\]$/i.test(cleanOutput.trim());
    const leak = detectScaffoldLeak(cleanOutput);
    const protocolOutput = isSafe ? (leak ? null : cleanOutput) : null;
    expect(protocolOutput).toBe(cleanOutput);
  });
});
