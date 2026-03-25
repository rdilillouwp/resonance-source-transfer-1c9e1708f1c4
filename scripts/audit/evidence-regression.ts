import { synthesizeFinalAnswer, type SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

const FACTUAL_PROMPT = "What is the capital of France?";
const NON_FACTUAL_PROMPTS = [
  "What is consciousness?",
  "What is love?",
  "What makes people trust a founder?",
];

const TEMPLATE_MARKERS = [
  "Direct Answer", "Key Insights", "Actionable Guidance", "Tradeoffs and Risks",
  "Edge Considerations", "Tradeoffs", "Key Insight",
];

async function run() {
  console.log("=== REGRESSION SAFETY TESTS (Section G) ===\n");

  const factualInput: SynthesisInput = {
    originalUserInput: FACTUAL_PROMPT,
    phaseOutputs: [{ phaseId: "phase_1", output: "The capital of France is Paris, the largest city and primary administrative center." }],
    standardOutput: "The capital of France is Paris.",
    routeProfile: "harness", integrityScore: 100, totalRetries: 0, completionStatus: "completed", phaseCount: 1,
  };

  const fr = await synthesizeFinalAnswer(factualInput);
  console.log(`FACTUAL: "${FACTUAL_PROMPT}"`);
  console.log(`  output (${fr.synthesizedOutput.length} chars): "${fr.synthesizedOutput}"`);
  console.log(`  factual stays short: ${fr.synthesizedOutput.length < 100 ? "PASS" : "WARN (>100 chars)"}`);
  const hasTemplate = TEMPLATE_MARKERS.some(m => fr.synthesizedOutput.includes(m));
  console.log(`  no old template: ${hasTemplate ? "**FAIL**" : "PASS"}`);
  console.log(`  metadata truthful: modeUsed=${fr.synthesisModeUsed}, qualityPass=${fr.qualityPass}, usedFailsafe=${fr.usedFailsafe}`);

  for (const prompt of NON_FACTUAL_PROMPTS) {
    const input: SynthesisInput = {
      originalUserInput: prompt,
      phaseOutputs: [{ phaseId: "phase_1", output: `Deep analysis of "${prompt}" reveals fundamental insights across multiple dimensions requiring careful examination.` }],
      standardOutput: `A thorough exploration of "${prompt}" providing genuine insight.`,
      routeProfile: "harness", integrityScore: 100, totalRetries: 0, completionStatus: "completed", phaseCount: 1,
    };

    const r = await synthesizeFinalAnswer(input);
    console.log(`\nNON-FACTUAL: "${prompt}"`);
    console.log(`  output (${r.synthesizedOutput.length} chars): "${r.synthesizedOutput.slice(0, 250)}${r.synthesizedOutput.length > 250 ? '...' : ''}"`);
    console.log(`  ≥150 or completion rescued: ${r.synthesizedOutput.length >= 150 || r.completionAccepted ? "PASS" : "**FAIL**"}`);
    const hasT = TEMPLATE_MARKERS.some(m => r.synthesizedOutput.includes(m));
    console.log(`  no old template: ${hasT ? "**FAIL**" : "PASS"}`);
    const hasMusicScaffold = /\b(song|lyric|beat|melody|instrumentation|sonic|chorus|verse|artist|discography)\b/i.test(r.synthesizedOutput);
    console.log(`  no music scaffold: ${hasMusicScaffold ? "**FAIL**" : "PASS"}`);
    console.log(`  metadata truthful: modeUsed=${r.synthesisModeUsed}, qualityPass=${r.qualityPass}, usedFailsafe=${r.usedFailsafe}`);
  }

  console.log("\n=== REGRESSION SAFETY TESTS COMPLETE ===");
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
