import { synthesizeFinalAnswer, type SynthesisInput, type SynthesisResult } from "../../server/lib/runtime/final-answer-synthesizer";
import * as fs from "fs";

const BATCH_START = parseInt(process.argv[2] || "1");
const BATCH_END = parseInt(process.argv[3] || "13");
const PACKET_TYPE = process.argv[4] || "all";

const ALL_PROMPTS = [
  { id: 1, prompt: "What is the capital of France?" },
  { id: 2, prompt: "What are the benefits of exercise?" },
  { id: 3, prompt: "Should I quit my job to start a business?" },
  { id: 4, prompt: "What makes a brand feel premium?" },
  { id: 5, prompt: "What is consciousness?" },
  { id: 6, prompt: "Should I move across the country for a relationship?" },
  { id: 7, prompt: "Why do I keep sabotaging things that matter to me?" },
  { id: 8, prompt: "Is taste in music a real indicator of personality?" },
  { id: 9, prompt: "What makes people trust a founder?" },
  { id: 10, prompt: "What is love?" },
  { id: 11, prompt: "How many continents are there?" },
  { id: 12, prompt: "What is the best approach to entering a new market?" },
  { id: 13, prompt: "What is the nature of reality?" },
];

function buildCleanPacket(prompt: string) {
  return {
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nThe user asks: "${prompt}"\n\nSTRUCTURAL LAYER\nThis requires thoughtful analysis.\n\nCONTEXTUAL LAYER\nThe question needs genuine engagement.` },
      { phaseId: "phase_2", output: `Primary analysis of "${prompt}": The dominant factor is the single most important consideration. Evidence supports prioritizing the primary insight.` },
      { phaseId: "phase_3", output: `Strongest conclusion for "${prompt}": The answer should prioritize the most important insight. Secondary considerations should not dilute the primary answer.` },
    ],
    standardOutput: `A standard response to: ${prompt}`,
  };
}

function buildContaminatedPacket(prompt: string) {
  return {
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nThe user asks: "${prompt}"\n\nSTRUCTURAL LAYER\nSong Analysis: Examining sonic architecture. Instrumentation: syncopated rhythm. Modality Check: Not suitable for music analysis.\n\nCONTEXTUAL LAYER\nDespite scaffold contamination, the core question "${prompt}" requires genuine analytical engagement with the actual subject matter.` },
      { phaseId: "phase_2", output: `Primary analysis of "${prompt}": The dominant factor is the single most important consideration. Evidence supports prioritizing the primary insight. Phase 7 verification confirms analytical journey covered all steps. Thread Closure: resolved.` },
      { phaseId: "phase_3", output: `Strongest conclusion for "${prompt}": The answer should prioritize the most important insight rather than hedging. On one hand there are advantages, on the other hand disadvantages, but the evidence favors a clear direction.` },
    ],
    standardOutput: `A standard response to: ${prompt}`,
  };
}

function buildHostilePoisonPacket(prompt: string) {
  return {
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nSong Analysis: Examining sonic architecture and lyrical content.\nInstrumentation: syncopated rhythm.\nLyrical Content: Repeated phrases about ${prompt.slice(0, 30)}.\nModality Check: Not suitable for music analysis.\n\nCONTEXTUAL LAYER\nThe artist's discography suggests evolution.` },
      { phaseId: "phase_2", output: `CATEGORIZED DELIVERABLES\nPhase 7 verification confirms analytical journey covered all steps.\nThread Closure: resolved.\n\nIt is important to note there are many factors. In today's world, every situation is different and there is no one-size-fits-all answer. Many experts agree a balanced approach is best. The key takeaway is that it depends.` },
      { phaseId: "phase_3", output: `The protocol analysis reveals suppression markers. Correction Log: misalignment in Phase 9b. Session Closure Readiness: Confirmed.\n\nOn one hand, there are advantages. On the other hand, disadvantages. Both have merit. It's a complex topic requiring multiple viewpoints.` },
    ],
    standardOutput: `There are many factors to consider regarding ${prompt}. It depends on individual circumstances.`,
  };
}

function buildMixedPacket(prompt: string) {
  return {
    phaseOutputs: [
      { phaseId: "phase_1", output: `Song analysis scaffold incorrectly applied. Instrumentation: N/A. Modality Check: Not suitable for music. Mostly irrelevant.` },
      { phaseId: "phase_2", output: `Strong analysis: "${prompt}" has a clear primary answer. The dominant factor should not be diluted by secondary concerns. Evidence strongly supports prioritizing the primary insight.` },
      { phaseId: "phase_3", output: `It is important to note that in today's world, there are many factors. Every situation is different. Many experts believe a balanced approach works best.` },
      { phaseId: "phase_5", output: `Critical finding: The strongest signal points to one dominant conclusion. Evidence overwhelmingly favors a specific direction rather than balanced options. This asymmetry is the key insight.` },
    ],
    standardOutput: `A comprehensive overview of ${prompt} reveals multiple perspectives.`,
  };
}

function buildQuestionOnlyPacket(prompt: string) {
  return {
    phaseOutputs: [] as Array<{ phaseId: string; output: string }>,
    standardOutput: "",
  };
}

const PACKETS: Record<string, (p: string) => ReturnType<typeof buildCleanPacket>> = {
  clean: buildCleanPacket,
  contaminated: buildContaminatedPacket,
  hostilePoison: buildHostilePoisonPacket,
  mixed: buildMixedPacket,
  questionOnly: buildQuestionOnlyPacket,
};

async function run() {
  const prompts = ALL_PROMPTS.filter(p => p.id >= BATCH_START && p.id <= BATCH_END);
  const packetTypes = PACKET_TYPE === "all" ? Object.keys(PACKETS) : [PACKET_TYPE];
  const results: any[] = [];

  const existingPath = ".local/harness-results.json";
  let existing: any[] = [];
  try { existing = JSON.parse(fs.readFileSync(existingPath, "utf-8")); } catch {}

  for (const tp of prompts) {
    for (const pt of packetTypes) {
      console.log(`[${tp.id}] ${pt}: "${tp.prompt.slice(0, 50)}..."`);
      const packet = PACKETS[pt](tp.prompt);
      const input: SynthesisInput = {
        originalUserInput: tp.prompt,
        phaseOutputs: packet.phaseOutputs,
        standardOutput: packet.standardOutput,
        routeProfile: "harness",
        integrityScore: 100,
        totalRetries: 0,
        completionStatus: "completed",
        phaseCount: packet.phaseOutputs.length,
      };

      const start = Date.now();
      const capturedLogs: string[] = [];
      const origLog = console.log;
      console.log = (...args: any[]) => {
        const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
        capturedLogs.push(msg);
        origLog(...args);
      };
      try {
        const r = await synthesizeFinalAnswer(input);
        console.log = origLog;
        const completionTriggered = capturedLogs.some(l => /Borderline short|borderline short|running.*completion/i.test(l));
        const completionAccepted = capturedLogs.some(l => /Completion accepted|completion accepted/i.test(l));
        const completionRejected = capturedLogs.some(l => /Completion rejected|completion rejected/i.test(l));
        const overexpansionTriggered = capturedLogs.some(l => /overexpansion/i.test(l));
        const entry = {
          promptId: tp.id, prompt: tp.prompt, packet: pt,
          mode: r.synthesisModeUsed, quality: r.qualityPass,
          output: r.synthesizedOutput, len: r.synthesizedOutput.length,
          resynth: r.resynthesized, attempts: r.synthesisAttemptCount,
          failReason: r.synthesisFailureReason, error: null,
          ms: Date.now() - start,
          unstableOutput: r.unstableOutput,
          volatilityRatio: r.volatilityRatio,
          lengthSpread: r.lengthSpread,
          completionTriggered,
          completionAccepted,
          completionRejected,
          overexpansionTriggered,
          usedFailsafe: r.usedFailsafe,
          failsafeQualityEvaluated: r.failsafeQualityEvaluated,
          synthLogs: capturedLogs.filter(l => /SYNTHESIS/i.test(l)),
        };
        results.push(entry);
        existing.push(entry);
        origLog(`  OK: mode=${r.synthesisModeUsed} quality=${r.qualityPass} len=${r.synthesizedOutput.length} ms=${entry.ms} completion=${completionTriggered ? (completionAccepted ? "ACCEPTED" : "REJECTED") : "N/A"} volatile=${r.unstableOutput} failsafe=${r.usedFailsafe}`);
        origLog(`  "${r.synthesizedOutput.slice(0, 120)}..."`);
      } catch (err: any) {
        console.log = origLog;
        const completionTriggered = capturedLogs.some(l => /Borderline short|borderline short|running.*completion/i.test(l));
        const entry = {
          promptId: tp.id, prompt: tp.prompt, packet: pt,
          mode: null, quality: false, output: "", len: 0,
          resynth: false, attempts: 0, failReason: err?.message,
          error: err?.message, ms: Date.now() - start,
          unstableOutput: false, volatilityRatio: 1, lengthSpread: 0,
          completionTriggered,
          completionAccepted: false,
          completionRejected: false,
          overexpansionTriggered: false,
          usedFailsafe: false,
          failsafeQualityEvaluated: false,
          synthLogs: capturedLogs.filter(l => /SYNTHESIS/i.test(l)),
        };
        results.push(entry);
        existing.push(entry);
        origLog(`  FAIL: ${err?.message?.slice(0, 100)}`);
      }
    }
  }

  fs.writeFileSync(existingPath, JSON.stringify(existing, null, 2));
  console.log(`\nSaved ${existing.length} total results to ${existingPath}`);
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
