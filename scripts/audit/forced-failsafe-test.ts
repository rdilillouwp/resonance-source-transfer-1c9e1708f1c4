import * as fs from "fs";

const srcPath = "server/lib/runtime/final-answer-synthesizer.ts";
const src = fs.readFileSync(srcPath, "utf-8");

const markerPrimary = "const primary = await attemptPrimarySynthesis(input, systemPrompt);";
const markerRetry = "const retry1 = await attemptPrimarySynthesis(input, systemPrompt);";
const markerReduced = "const reduced = await attemptReducedSynthesis(input, systemPrompt);";
const markerFallback = "const fallback = await attemptFallbackSynthesis(input, systemPrompt);";

let patched = src;
patched = patched.replace(markerPrimary, "const primary = null as any; // FORCED-FAILSAFE-TEST");
patched = patched.replace(markerRetry, "const retry1 = null as any; // FORCED-FAILSAFE-TEST");
patched = patched.replace(markerReduced, "const reduced = null as any; // FORCED-FAILSAFE-TEST");
patched = patched.replace(markerFallback, "const fallback = null as any; // FORCED-FAILSAFE-TEST");

const failsafeMarker = "if (output.trim().length < minLen) {\n    const quality = runQualityCheck(output, \"\", originalUserInput);";
const failsafeReplacement = `console.log("[SYNTHESIS] Failsafe raw output: " + JSON.stringify(output) + " (" + output.trim().length + " chars, minLen=" + minLen + ")");\n  if (output.trim().length < minLen) {\n    const quality = runQualityCheck(output, "", originalUserInput);`;
patched = patched.replace(failsafeMarker, failsafeReplacement);

fs.writeFileSync(srcPath, patched);
console.log("Patched — modes 1-4 nulled, failsafe debug logging added");

import("../../server/lib/runtime/final-answer-synthesizer").then(async (mod) => {
  const { synthesizeFinalAnswer } = mod;

  const prompt = "What drives long-term customer loyalty?";
  const input = {
    originalUserInput: prompt,
    phaseOutputs: [
      { phaseId: "phase_1", output: "Trust, consistent value delivery, emotional connection, and personalized experiences are the core drivers of customer loyalty. Trust is the single strongest predictor." },
    ],
    standardOutput: "Long-term customer loyalty is primarily driven by consistently delivering value that exceeds expectations, building trust through reliability and transparency, and creating emotional connections that go beyond transactional relationships. Companies that achieve this create switching costs rooted in genuine satisfaction rather than contractual obligation.",
    routeProfile: "harness",
    integrityScore: 100,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 1,
  };

  const capturedLogs: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...args: any[]) => {
    const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
    capturedLogs.push(msg);
    origLog(msg);
  };
  console.error = (...args: any[]) => {
    const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
    capturedLogs.push("[ERR] " + msg);
    origErr(msg);
  };

  let attempts = 0;
  const maxAttempts = 5;
  let succeeded = false;

  while (attempts < maxAttempts && !succeeded) {
    attempts++;
    origLog(`\n--- Attempt ${attempts}/${maxAttempts} ---`);
    try {
      const r = await synthesizeFinalAnswer(input as any);
      console.log = origLog;
      console.error = origErr;

      console.log("\n" + "=".repeat(60));
      console.log("FORCED FAILSAFE DIAGNOSTIC REPORT");
      console.log("=".repeat(60));
      console.log("1. Prompt: \"" + prompt + "\"");
      console.log("2. Packet: clean standardOutput, modes 1-4 force-nulled");
      console.log("3. Synthesis log trace:");
      for (const log of capturedLogs.filter(l => /SYNTHESIS/i.test(l))) {
        console.log("   " + log);
      }
      console.log("4. Final output: " + JSON.stringify(r.synthesizedOutput));
      console.log("5. Final output length: " + r.synthesizedOutput.length);
      console.log("6. usedFailsafe: " + r.usedFailsafe);
      console.log("7. failsafeQualityEvaluated: " + r.failsafeQualityEvaluated);
      console.log("8. qualityPass: " + r.qualityPass);
      console.log("9. synthesisModeUsed: " + r.synthesisModeUsed);
      console.log("10. synthesisFailureReason: " + r.synthesisFailureReason);
      succeeded = true;
    } catch (err: any) {
      console.log = origLog;
      console.error = origErr;
      console.log("Attempt " + attempts + " failed: " + err.message?.slice(0, 100));
      console.log("Failsafe logs from this attempt:");
      for (const log of capturedLogs.filter(l => /Failsafe raw/i.test(l))) {
        console.log("   " + log);
      }
      capturedLogs.length = 0;
    }
  }

  fs.writeFileSync(srcPath, src);
  console.log("\nSource restored.");
}).catch(err => {
  fs.writeFileSync(srcPath, src);
  console.error("IMPORT ERROR:", err.message);
  console.log("Source restored.");
});
