import * as fs from "fs";
import { execSync } from "child_process";

const SRC = "server/lib/runtime/final-answer-synthesizer.ts";
const origSrc = fs.readFileSync(SRC, "utf-8");

const M1 = "const primary = await attemptPrimarySynthesis(input, systemPrompt);";
const M2 = "const retry1 = await attemptPrimarySynthesis(input, systemPrompt);";
const M3 = "const reduced = await attemptReducedSynthesis(input, systemPrompt);";
const M4 = "const fallback = await attemptFallbackSynthesis(input, systemPrompt);";

interface TestCase {
  label: string;
  prompt: string;
  nullSteps: string[];
  standardOutput: string;
  phases: { phaseId: string; output: string }[];
}

const cases: TestCase[] = [
  {
    label: "PRIMARY",
    prompt: "What makes people trust a founder?",
    nullSteps: [],
    phases: [{ phaseId: "phase_1", output: "Trust in founders is built through demonstrated competence, consistency between promises and actions, and transparency about both successes and failures." }],
    standardOutput: "People trust founders who demonstrate competence, show consistency between words and actions, and maintain transparency.",
  },
  {
    label: "REDUCED (steps 1-2 force-nulled)",
    prompt: "What is the best approach to entering a new market?",
    nullSteps: [M1, M2],
    phases: [
      { phaseId: "phase_1", output: "Market entry strategy requires evaluating competitive landscape, regulatory barriers, customer acquisition costs, and local partnerships." },
      { phaseId: "phase_2", output: "Partnership-first entry dominates when regulatory complexity is high; direct entry when barriers are low and digital penetration is high." },
    ],
    standardOutput: "Entering a new market requires careful evaluation of competition, regulations, and customer needs. Partnership-first entry is the safest approach for regulatory-heavy markets.",
  },
  {
    label: "FALLBACK (steps 1-3 force-nulled)",
    prompt: "Should I quit my job to start a business?",
    nullSteps: [M1, M2, M3],
    phases: [
      { phaseId: "phase_1", output: "Career transition to entrepreneurship depends on financial runway, validated market demand, and whether current employment prevents meaningful progress." },
    ],
    standardOutput: "Whether to quit depends on financial runway, business validation, and personal risk tolerance. Most successful founders validate their idea while still employed.",
  },
  {
    label: "FAILSAFE (steps 1-4 force-nulled)",
    prompt: "What drives long-term customer loyalty?",
    nullSteps: [M1, M2, M3, M4],
    phases: [{ phaseId: "phase_1", output: "Trust, consistent value delivery, emotional connection, and personalized experiences are core drivers of customer loyalty." }],
    standardOutput: "Long-term customer loyalty is primarily driven by consistently delivering value that exceeds expectations and building trust through reliability and transparency.",
  },
];

function writeRunner(tc: TestCase) {
  const runner = `
import { synthesizeFinalAnswer } from "../../server/lib/runtime/final-answer-synthesizer";
async function go() {
  const r = await synthesizeFinalAnswer({
    originalUserInput: ${JSON.stringify(tc.prompt)},
    phaseOutputs: ${JSON.stringify(tc.phases)},
    standardOutput: ${JSON.stringify(tc.standardOutput)},
    routeProfile: "harness", integrityScore: 100, totalRetries: 0, completionStatus: "completed", phaseCount: ${tc.phases.length},
  });
  console.log("RESULT_JSON:" + JSON.stringify({
    mode: r.synthesisModeUsed,
    qualityPass: r.qualityPass,
    usedFailsafe: r.usedFailsafe,
    failsafeQualityEvaluated: r.failsafeQualityEvaluated,
    completionTriggered: r.completionTriggered,
    completionAccepted: r.completionAccepted,
    overexpansionTriggered: r.overexpansionTriggered,
    breachTrace: r.breachTrace,
    outputLen: r.synthesizedOutput.length,
    attemptCount: r.synthesisAttemptCount,
    failureReason: r.synthesisFailureReason,
    output: r.synthesizedOutput.slice(0, 400),
  }));
}
go().catch(e => { console.error("ERR:" + e.message); process.exit(1); });
`;
  fs.writeFileSync("scripts/audit/_synth_runner.ts", runner);
}

console.log("=== SYNTHESIS PATH EVIDENCE ===\n");

for (const tc of cases) {
  let patched = origSrc;
  for (const m of tc.nullSteps) {
    patched = patched.replace(m, m.replace(/= await .+;/, "= null as any;"));
  }
  fs.writeFileSync(SRC, patched);
  writeRunner(tc);

  console.log(`\n${"=".repeat(60)}`);
  console.log(`PATH: ${tc.label}`);
  console.log(`PROMPT: "${tc.prompt}"`);
  console.log(`NULLED STEPS: ${tc.nullSteps.length === 0 ? "none" : tc.nullSteps.length}`);

  try {
    const out = execSync("npx tsx scripts/audit/_synth_runner.ts 2>&1", { timeout: 30000 }).toString();
    const jsonLine = out.split("\n").find(l => l.startsWith("RESULT_JSON:"));
    if (jsonLine) {
      const r = JSON.parse(jsonLine.replace("RESULT_JSON:", ""));
      console.log(`WHY IT REACHED THIS PATH: ${r.failureReason || "Primary succeeded on first attempt"}`);
      console.log(`SYNTHESIS MODE USED: ${r.mode}`);
      console.log(`QUALITY PASS: ${r.qualityPass}`);
      console.log(`USED FAILSAFE: ${r.usedFailsafe}`);
      console.log(`FAILSAFE QUALITY EVALUATED: ${r.failsafeQualityEvaluated}`);
      console.log(`COMPLETION TRIGGERED: ${r.completionTriggered}`);
      console.log(`COMPLETION ACCEPTED: ${r.completionAccepted}`);
      console.log(`OVEREXPANSION TRIGGERED: ${r.overexpansionTriggered}`);
      console.log(`BREACH TRACE: ${JSON.stringify(r.breachTrace)}`);
      console.log(`OUTPUT LENGTH: ${r.outputLen}`);
      console.log(`ATTEMPT COUNT: ${r.attemptCount}`);
      console.log(`FINAL OUTPUT: "${r.output}"`);
    } else {
      console.log("RAW OUTPUT:");
      console.log(out.slice(-500));
    }
  } catch (err: any) {
    console.log(`EXECUTION FAILED: ${err?.stderr?.toString().slice(-300) || err?.message?.slice(0, 300)}`);
  }
}

fs.writeFileSync(SRC, origSrc);
try { fs.unlinkSync("scripts/audit/_synth_runner.ts"); } catch {}
console.log(`\n${"=".repeat(60)}`);
console.log("Source restored. SYNTHESIS PATH EVIDENCE COMPLETE.");
