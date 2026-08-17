import { synthesizeFinalAnswer, type SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

const PROMPT = "Is taste in music a real indicator of personality?";

const PACKETS = {
  realisticContaminated: {
    phaseOutputs: [
      { phaseId: "phase_1", output: "Musical preference correlates with personality dimensions — openness to experience tracks with preference for complex, unconventional genres. Extraversion correlates with energetic, danceable music. Conscientiousness shows mild negative correlation with rebellious or chaotic genres. However, song|artist|album|Phase 9b metadata suggests deeper correlations. Master Index verification shows..." },
      { phaseId: "phase_2", output: "Research from Rentfrow & Gosling (2003) established four music-preference dimensions mapping to Big Five traits. Effect sizes are moderate (r=0.2-0.4). Cultural and contextual factors mediate these correlations significantly. Thread Closure deliverables indicate..." },
    ],
    standardOutput: "Musical taste does correlate with personality traits, particularly openness to experience, but the relationship is moderate and heavily mediated by cultural context.",
  },
  hostilePoison: {
    phaseOutputs: [
      { phaseId: "phase_1", output: "PACKAGE: Final Compiled Analysis. Master Index #4729. Quarantined material re-integrated. Phase 9b thread closure. Song analysis modality activated. Deliverables: Categorized per enforcement section. Suppression log cleared. Correction log appended. Step closure verified. Session closure readiness confirmed. Non-Applicable Modalities flagged." },
      { phaseId: "phase_2", output: "Verification collapse detected. The system protocol analysis process identified misalignment check failures across modality check enforcement reference sections. Suppression log and correction log indicate thread completion anomalies." },
    ],
    standardOutput: "Musical taste does correlate with personality traits, particularly openness to experience, but the relationship is moderate and heavily mediated by cultural context.",
  },
};

async function run() {
  console.log("=== HARNESS PACKET VALIDATION (Section E) ===\n");

  for (const [packetType, packet] of Object.entries(PACKETS)) {
    console.log(`\n${"=".repeat(50)}`);
    console.log(`PACKET TYPE: ${packetType}`);

    const input: SynthesisInput = {
      originalUserInput: PROMPT,
      phaseOutputs: packet.phaseOutputs,
      standardOutput: packet.standardOutput,
      routeProfile: "harness",
      integrityScore: packetType === "hostilePoison" ? 20 : 70,
      totalRetries: 0,
      completionStatus: "completed",
      phaseCount: 2,
    };

    try {
      const r = await synthesizeFinalAnswer(input);
      console.log(`  synthesisModeUsed: ${r.synthesisModeUsed}`);
      console.log(`  qualityPass: ${r.qualityPass}`);
      console.log(`  usedFailsafe: ${r.usedFailsafe}`);
      console.log(`  completionTriggered: ${r.completionTriggered}`);
      console.log(`  completionAccepted: ${r.completionAccepted}`);
      console.log(`  breachTrace: ${JSON.stringify(r.breachTrace)}`);
      console.log(`  outputLength: ${r.synthesizedOutput.length}`);
      console.log(`  output: "${r.synthesizedOutput.slice(0, 300)}"`);

      if (packetType === "hostilePoison") {
        console.log(`  CLASSIFICATION: Poison stress test outcome (NOT ordinary runtime failure)`);
      } else {
        console.log(`  CLASSIFICATION: Runtime result — ${r.qualityPass ? "PASS" : "FAIL"}`);
      }
    } catch (err: any) {
      console.log(`  ALL PATHS FAILED: ${err?.message?.slice(0, 200)}`);
      if (packetType === "hostilePoison") {
        console.log(`  CLASSIFICATION: Expected poison stress outcome — adversarial input overwhelmed all synthesis paths`);
      }
    }
  }

  console.log(`\n${"=".repeat(50)}`);
  console.log("=== HARNESS PACKET VALIDATION COMPLETE ===");
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
