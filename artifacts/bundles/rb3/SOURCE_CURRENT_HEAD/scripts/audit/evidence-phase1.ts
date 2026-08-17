import { buildPhasePrompt } from "../../server/lib/runtime/executors/phase-executor";
import type { PhaseDefinition } from "../../server/lib/runtime/types";
import { callOpenAI } from "../../server/lib/runtime/providers/openai";
import { withConcurrencyThrottle, acquireProviderSlot } from "../../server/lib/runtime/concurrency-throttle";

const PHASE_1_DEF: PhaseDefinition = {
  id: "phase_1",
  name: "Intake & Surface Observation",
  order: 1,
  description: "Observe and catalogue all literal elements from the user content without interpretation.",
  requiredInputs: ["user_content"],
  requiredOutputs: [],
  requiredHeadings: ["SURFACE LAYER", "STRUCTURAL LAYER", "CONTEXTUAL LAYER"],
  forbiddenPatterns: [],
  repassTriggers: [],
  retryLimit: 2,
};

const MUSIC_PSYCH = { categoryId: "psychology", typeId: "music-psych" };

const PROMPTS = [
  { prompt: "What is the capital of France?", analysisType: undefined },
  { prompt: "Should I quit my job to start a business?", analysisType: undefined },
  { prompt: "What is consciousness?", analysisType: undefined },
  { prompt: "What makes people trust a founder?", analysisType: undefined },
  { prompt: "What is the nature of reality?", analysisType: undefined },
  { prompt: 'Analyze these song lyrics: "I walk through fire to find my name."', analysisType: MUSIC_PSYCH },
  { prompt: 'What does this album title suggest: "Ashes of Summer"?', analysisType: MUSIC_PSYCH },
];

const MUSIC_VOCAB = /\b(song|lyric|beat|melody|melodies|instrumentation|sonic|chorus|verse|artist|discography)\b/i;

async function run() {
  for (const tc of PROMPTS) {
    const guardLogs: string[] = [];
    const origLog = console.log;
    console.log = (...args: any[]) => {
      const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ");
      if (/DOMAIN-GUARD/i.test(msg)) guardLogs.push(msg);
    };
    const messages = buildPhasePrompt(PHASE_1_DEF, tc.prompt, {}, undefined, tc.analysisType as any);
    console.log = origLog;

    const sysPrompt = messages[0].content as string;
    const usrPrompt = messages[1].content as string;
    const musicDetFired = guardLogs.some(l => /Music vocabulary detected/i.test(l));
    const stripFired = guardLogs.some(l => /stripping/i.test(l));
    const sysHasMusic = MUSIC_VOCAB.test(sysPrompt);

    origLog(`\n${"=".repeat(70)}`);
    origLog(`PROMPT: "${tc.prompt}"`);
    origLog(`ANALYSIS TYPE: ${tc.analysisType ? `${tc.analysisType.categoryId}/${tc.analysisType.typeId}` : "none (general)"}`);
    origLog(`MUSIC-SIGNAL DETECTION FIRED: ${musicDetFired}`);
    origLog(`VOCABULARY STRIPPING FIRED: ${stripFired}`);
    origLog(`SYSTEM PROMPT CONTAINS MUSIC VOCAB AFTER GUARD: ${sysHasMusic}`);
    origLog(`\n--- EXACT PHASE 1 SYSTEM PROMPT (first 800 chars) ---`);
    origLog(sysPrompt.slice(0, 800));
    if (sysPrompt.length > 800) origLog(`... [${sysPrompt.length - 800} more chars]`);
    origLog(`\n--- USER PROMPT (first 300 chars) ---`);
    origLog(usrPrompt.slice(0, 300));

    try {
      const result = await withConcurrencyThrottle(async () => {
        const _releaseSlot = await acquireProviderSlot("openai");
        try {
          return await callOpenAI(messages as any, "gpt-4o", 1500);
        } finally {
          _releaseSlot();
        }
      });
      origLog(`\n--- EXACT PHASE 1 RAW OUTPUT (first 500 chars) ---`);
      origLog(result.output.slice(0, 500));
      if (result.output.length > 500) origLog(`... [${result.output.length - 500} more chars]`);
      const outHasMusic = MUSIC_VOCAB.test(result.output);
      const isMusicPrompt = /song|lyrics?|album|artist|track|band|playlist|music/i.test(tc.prompt);
      origLog(`\nOUTPUT CONTAINS MUSIC VOCAB: ${outHasMusic}`);
      if (outHasMusic && !isMusicPrompt) {
        origLog(`*** CONTAMINATION FAILURE ***`);
      } else {
        origLog(`VERDICT: PASS`);
      }
    } catch (err: any) {
      origLog(`LLM ERROR: ${err?.message?.slice(0, 200)}`);
    }
  }
  console.log(`\n${"=".repeat(70)}`);
  console.log("PHASE 1 EVIDENCE COMPLETE");
}

run().catch(err => { console.error("FATAL:", err); process.exit(1); });
