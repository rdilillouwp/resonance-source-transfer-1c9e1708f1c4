import { synthesizeFinalAnswer, type SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

const PROMPTS = [
  "What is consciousness?",
  "What is love?",
  "What makes people trust a founder?",
  "What is the best approach to entering a new market?",
  "What is the nature of reality?",
];

async function run() {
  console.log("=== SYNTHESIS STABILITY RETEST (Section B) ===\n");

  for (const prompt of PROMPTS) {
    const input: SynthesisInput = {
      originalUserInput: prompt,
      phaseOutputs: [
        { phaseId: "phase_1", output: `Analysis of "${prompt}" reveals multiple dimensions requiring careful examination across structural, conceptual, and practical layers. The core question touches on fundamental aspects that demand nuanced exploration rather than surface-level treatment.` },
      ],
      standardOutput: `A thoughtful exploration of "${prompt}" covering the key dimensions and providing genuine insight rather than generic coverage.`,
      routeProfile: "harness",
      integrityScore: 100,
      totalRetries: 0,
      completionStatus: "completed",
      phaseCount: 1,
    };

    try {
      const r = await synthesizeFinalAnswer(input);
      console.log(`\nPROMPT: "${prompt}"`);
      console.log(`  factualLookup: ${r.qualityPass !== undefined ? "evaluated" : "unknown"}`);
      console.log(`  synthesisModeUsed: ${r.synthesisModeUsed}`);
      console.log(`  qualityPass: ${r.qualityPass}`);
      console.log(`  outputLength: ${r.synthesizedOutput.length}`);
      console.log(`  completionTriggered: ${r.completionTriggered}`);
      console.log(`  completionAccepted: ${r.completionAccepted}`);
      console.log(`  usedFailsafe: ${r.usedFailsafe}`);
      console.log(`  unstableOutput: ${r.unstableOutput}`);
      console.log(`  output: "${r.synthesizedOutput.slice(0, 300)}${r.synthesizedOutput.length > 300 ? '...' : ''}"`);
      
      if (r.synthesizedOutput.length < 150 && !r.completionAccepted) {
        console.log(`  *** WARNING: Non-factual sub-150 output without completion rescue ***`);
      } else {
        console.log(`  VERDICT: PASS`);
      }
    } catch (err: any) {
      console.log(`\nPROMPT: "${prompt}" — FAILED: ${err?.message?.slice(0, 200)}`);
    }
  }

  console.log("\n=== SYNTHESIS STABILITY RETEST COMPLETE ===");
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
