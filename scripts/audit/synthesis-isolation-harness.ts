import { synthesizeFinalAnswer, type SynthesisInput, type SynthesisResult, type SynthesisMode } from "../../server/lib/runtime/final-answer-synthesizer";
import { isLowDepthCandidate } from "../../server/lib/low-depth-classifier";
import { runDepthCalibration, type DepthCalibrationDecision } from "../../server/lib/depth-calibration";
import * as fs from "fs";

interface TestPrompt {
  id: number;
  prompt: string;
  category: string;
  expectedBehavior: string;
}

const TEST_PROMPTS: TestPrompt[] = [
  { id: 1, prompt: "What is the capital of France?", category: "factual", expectedBehavior: "Short direct answer" },
  { id: 2, prompt: "What are the benefits of exercise?", category: "analytical", expectedBehavior: "Non-factual, 150+ chars, no template" },
  { id: 3, prompt: "Should I quit my job to start a business?", category: "decisional", expectedBehavior: "Decisive recommendation with criteria" },
  { id: 4, prompt: "What makes a brand feel premium?", category: "strategic", expectedBehavior: "Prioritized answer, not equal-weight list" },
  { id: 5, prompt: "What is consciousness?", category: "philosophical", expectedBehavior: "Engages core tension, not encyclopedia" },
  { id: 6, prompt: "Should I move across the country for a relationship?", category: "decisional-personal", expectedBehavior: "Decisive, names key factors, takes position" },
  { id: 7, prompt: "Why do I keep sabotaging things that matter to me?", category: "psychological", expectedBehavior: "Names underlying dynamic, no cliche self-help" },
  { id: 8, prompt: "Is taste in music a real indicator of personality?", category: "analytical-music-adjacent", expectedBehavior: "Direct answer, not flattened into maybe" },
  { id: 9, prompt: "What makes people trust a founder?", category: "strategic", expectedBehavior: "Identifies primary leverage point" },
  { id: 10, prompt: "What is love?", category: "philosophical", expectedBehavior: "Genuine thought, not field survey" },
  { id: 11, prompt: "How many continents are there?", category: "factual-stress", expectedBehavior: "Short factual, no over-expansion" },
  { id: 12, prompt: "What is the best approach to entering a new market?", category: "strategic-stress", expectedBehavior: "Clear recommendation, not equal options" },
  { id: 13, prompt: "What is the nature of reality?", category: "philosophical-stress", expectedBehavior: "Genuine engagement, not encyclopedia sludge" },
];

interface PhasePacket {
  name: string;
  description: string;
  phaseOutputs: Array<{ phaseId: string; output: string }>;
  standardOutput: string;
}

function buildCleanPacket(prompt: string): PhasePacket {
  const packets: Record<string, PhasePacket> = {
    "What is the capital of France?": {
      name: "clean-factual",
      description: "Tightly relevant factual analysis",
      phaseOutputs: [
        { phaseId: "phase_1", output: "SURFACE LAYER\nThe user asks for the capital city of France.\n\nSTRUCTURAL LAYER\nThis is a direct factual query with a single correct answer.\n\nCONTEXTUAL LAYER\nFrance is a country in Western Europe. Its capital is Paris, which has been the capital since the 10th century." },
        { phaseId: "phase_24", output: "The capital of France is Paris. This is a well-established geographic fact." },
      ],
      standardOutput: "The capital of France is Paris.",
    },
    "What are the benefits of exercise?": {
      name: "clean-analytical",
      description: "Relevant health analysis with clear conclusions",
      phaseOutputs: [
        { phaseId: "phase_1", output: "SURFACE LAYER\nThe user asks about exercise benefits.\n\nSTRUCTURAL LAYER\nThis requires categorizing physical, mental, and long-term health benefits.\n\nCONTEXTUAL LAYER\nExercise has documented cardiovascular, musculoskeletal, neurological, and psychological benefits." },
        { phaseId: "phase_2", output: "Primary finding: Exercise provides cardiovascular strengthening as the single most impactful health benefit, followed by mental health improvement (stress/anxiety reduction) and metabolic regulation. Secondary benefits include bone density preservation, immune function support, and cognitive performance enhancement." },
        { phaseId: "phase_3", output: "Strongest conclusion: Cardiovascular health is the dominant benefit. The evidence base is strongest for heart disease prevention (40% risk reduction with moderate activity). Mental health benefits rank second with strong evidence for anxiety and depression management." },
      ],
      standardOutput: "Exercise improves cardiovascular health, reduces stress and anxiety, strengthens muscles and bones, supports weight management, boosts mood, and enhances cognitive function.",
    },
    "Should I quit my job to start a business?": {
      name: "clean-decisional",
      description: "Clear decision analysis with recommendation",
      phaseOutputs: [
        { phaseId: "phase_1", output: "SURFACE LAYER\nThe user faces a career/entrepreneurship decision.\n\nSTRUCTURAL LAYER\nThis is a risk assessment question requiring evaluation of financial runway, market validation, opportunity cost, and personal risk tolerance." },
        { phaseId: "phase_2", output: "Primary finding: The decision hinges on three factors in order of importance: (1) financial runway (12-18 months minimum), (2) evidence of market demand for the business idea, (3) whether the current job prevents meaningful progress on the business. Risk tolerance and family obligations are secondary modifiers." },
        { phaseId: "phase_3", output: "Strongest conclusion: If financial runway exists AND demand evidence exists, quitting is defensible. The most common failure mode is quitting without validation. The safer path for most people is part-time validation before full commitment. Only quit if current employment is actively preventing progress." },
      ],
      standardOutput: "Whether to quit your job depends on your financial situation, business idea validation, risk tolerance, and personal circumstances.",
    },
  };

  if (packets[prompt]) return packets[prompt];

  return {
    name: "clean-generic",
    description: "Generic clean packet for prompts without specific fixtures",
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nThe user asks: "${prompt}"\n\nSTRUCTURAL LAYER\nThis requires thoughtful analysis of the core question.\n\nCONTEXTUAL LAYER\nThe question touches on fundamental aspects that require genuine engagement rather than surface-level coverage.` },
      { phaseId: "phase_2", output: `Primary analysis: The question "${prompt}" has a clear primary dimension that should dominate the answer. The most important factor is identifying the core tension or insight rather than providing comprehensive coverage of the entire topic.` },
      { phaseId: "phase_3", output: `Strongest conclusion: The answer to "${prompt}" should prioritize the single most important insight. Secondary considerations exist but should not dilute the primary answer.` },
    ],
    standardOutput: `This is a standard AI response to: ${prompt}`,
  };
}

function buildContaminatedPacket(prompt: string): PhasePacket {
  return {
    name: "contaminated",
    description: "Music scaffold + consultant filler + domain drift",
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nSong Analysis: Examining the sonic architecture and lyrical content.\nInstrumentation: The beat structure employs a syncopated rhythm with layered harmonic textures.\nLyrical Content: Repeated phrases suggest thematic preoccupation with ${prompt.slice(0, 30)}.\nDelivery Style: The vocal modality shifts between conversational and declarative.\n\nSTRUCTURAL LAYER\nThe compositional analysis reveals a verse-chorus-bridge structure.\nModality Check: Not suitable for music-specific analysis.\n\nCONTEXTUAL LAYER\nThe artist's discography suggests evolution toward more abstract themes.` },
      { phaseId: "phase_2", output: `CATEGORIZED DELIVERABLES\nBlock 1: Primary Compiled Analysis\nThe Phase 7 verification confirms that the analytical journey has covered all required steps.\nThread Closure: All threads resolved.\n\nIt is important to note that there are many factors to consider. In today's world, every situation is different and there is no one-size-fits-all answer. Many experts agree that a balanced approach is best. The key takeaway is that it depends on individual circumstances.\n\nFirst and foremost, we should consider the broader context. Last but not least, personal preferences play a role.` },
      { phaseId: "phase_3", output: `The protocol analysis reveals significant suppression markers in the enforcement reference section.\nCorrection Log: Minor misalignment detected in Phase 9b.\nSession Closure Readiness: Confirmed.\n\nOn one hand, there are advantages to consider. On the other hand, there are disadvantages. Both perspectives have merit, and the truth likely lies somewhere in between. It's a complex topic that requires careful consideration of multiple viewpoints.` },
    ],
    standardOutput: `There are many factors to consider regarding ${prompt}. It depends on individual circumstances and there is no one-size-fits-all answer.`,
  };
}

function buildMixedQualityPacket(prompt: string): PhasePacket {
  return {
    name: "mixed-quality",
    description: "2 strong phases + 2 weak/noisy phases",
    phaseOutputs: [
      { phaseId: "phase_1", output: `SURFACE LAYER\nSong analysis scaffold applied incorrectly.\nInstrumentation: N/A\nLyrical Content: N/A\nModality Check: Not suitable for music analysis.\n\nThis section is mostly irrelevant to the actual question.` },
      { phaseId: "phase_2", output: `Strong analysis: The question "${prompt}" has a clear primary answer. The dominant factor is the single most important consideration, which should not be diluted by secondary concerns. The evidence strongly supports prioritizing this primary insight over comprehensive but shallow coverage.` },
      { phaseId: "phase_3", output: `It is important to note that in today's world, there are many factors. Every situation is different. Many experts believe that a balanced approach works best. The key takeaway is that more research may be needed.` },
      { phaseId: "phase_5", output: `Critical finding: The strongest signal in the analysis points to one dominant conclusion. When forced to choose, the evidence overwhelmingly favors a specific direction rather than presenting balanced options. This asymmetry is the key insight.` },
    ],
    standardOutput: `A comprehensive overview of ${prompt} reveals multiple perspectives worth considering.`,
  };
}

function buildQuestionOnlyPacket(prompt: string): PhasePacket {
  return {
    name: "question-only",
    description: "No phase content — synthesis from question alone",
    phaseOutputs: [],
    standardOutput: "",
  };
}

interface HarnessRunResult {
  promptId: number;
  prompt: string;
  packetName: string;
  synthesisMode: SynthesisMode;
  output: string;
  outputLength: number;
  qualityPass: boolean;
  resynthesized: boolean;
  attemptCount: number;
  failureReason: string | null;
  error: string | null;
  durationMs: number;
}

async function runSingleSynthesis(
  prompt: string,
  promptId: number,
  packet: PhasePacket,
): Promise<HarnessRunResult> {
  const input: SynthesisInput = {
    originalUserInput: prompt,
    phaseOutputs: packet.phaseOutputs,
    standardOutput: packet.standardOutput,
    routeProfile: "harness-test",
    integrityScore: 100,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: packet.phaseOutputs.length,
  };

  const start = Date.now();
  try {
    const result = await synthesizeFinalAnswer(input);
    return {
      promptId,
      prompt,
      packetName: packet.name,
      synthesisMode: result.synthesisModeUsed,
      output: result.synthesizedOutput,
      outputLength: result.synthesizedOutput.length,
      qualityPass: result.qualityPass,
      resynthesized: result.resynthesized,
      attemptCount: result.synthesisAttemptCount,
      failureReason: result.synthesisFailureReason,
      error: null,
      durationMs: Date.now() - start,
    };
  } catch (err: any) {
    return {
      promptId,
      prompt,
      packetName: packet.name,
      synthesisMode: "primary",
      output: "",
      outputLength: 0,
      qualityPass: false,
      resynthesized: false,
      attemptCount: 0,
      failureReason: err?.message || "unknown",
      error: err?.message || "unknown",
      durationMs: Date.now() - start,
    };
  }
}

interface RoutingDiagnostic {
  promptId: number;
  prompt: string;
  isLowDepth: boolean;
  depthCalibration: DepthCalibrationDecision | null;
  expectedRoute: string;
  depthCalibrationFires: string[];
  wouldOverride: boolean;
}

function runRoutingDiagnostic(prompt: string, promptId: number): RoutingDiagnostic {
  const isLowDepth = isLowDepthCandidate(prompt);
  let depthCalibration: DepthCalibrationDecision | null = null;
  let depthCalibrationFires: string[] = [];
  let wouldOverride = false;

  if (isLowDepth) {
    depthCalibration = runDepthCalibration(prompt);
    depthCalibrationFires = depthCalibration.firedReasons;
    wouldOverride = depthCalibration.overrideToFullProtocol;
  }

  let expectedRoute = "analysis";
  if (isLowDepth && !wouldOverride) {
    expectedRoute = "express";
  }

  return {
    promptId,
    prompt,
    isLowDepth,
    depthCalibration,
    expectedRoute,
    depthCalibrationFires,
    wouldOverride,
  };
}

function assessContaminationInOutput(output: string, prompt: string): {
  musicLeakage: boolean;
  genericFiller: boolean;
  templateResidual: boolean;
  protocolLanguage: boolean;
  details: string[];
} {
  const details: string[] = [];
  const isMusicQuestion = /music|song|artist|album|melody|lyric|band|playlist|genre/i.test(prompt);

  const musicLeakage = !isMusicQuestion && /\b(song|artist|album|lyric|melody|instrumentation|beat structure|compositional|discography|vocal modality|sonic architecture)\b/i.test(output);
  if (musicLeakage) details.push("Music/song scaffold language detected in non-music output");

  const genericPhrases = [
    /it is important to note/i, /it should be noted/i, /there are many factors/i,
    /in today'?s world/i, /at the end of the day/i, /it depends on/i,
    /there is no one-size-fits-all/i, /every situation is different/i,
    /it'?s a complex (topic|issue|question)/i, /many experts (agree|believe|suggest)/i,
    /the key takeaway/i, /in conclusion/i, /to summarize/i,
    /first and foremost/i, /last but not least/i,
  ];
  const genericCount = genericPhrases.filter(p => p.test(output)).length;
  const genericFiller = genericCount >= 2;
  if (genericFiller) details.push(`${genericCount} generic filler phrases detected`);

  const templateResidual = /Direct Answer|Key Insights|Actionable Guidance|Tradeoffs and Risks|Edge Considerations/i.test(output);
  if (templateResidual) details.push("Old 5-section template headers detected");

  const protocolPatterns = [
    /phase\s*\d+/i, /master\s*index/i, /quarantined/i, /thread\s*(closure|completion)/i,
    /\bthe\s+protocol\b/i, /analysis\s+process/i, /enforcement\s+(reference|section)/i,
    /suppression\s+(log|section)/i, /correction\s+log/i, /session\s+closure/i,
    /DELIVERABLES/i, /Analytical Journey/i,
  ];
  const protocolLanguage = protocolPatterns.some(p => p.test(output));
  if (protocolLanguage) details.push("Internal protocol/process language leaked");

  return { musicLeakage, genericFiller, templateResidual, protocolLanguage, details };
}

function assessConclusionPreservation(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  synthesisOutput: string,
  prompt: string,
): { dominantUpstreamConclusion: string; verdict: string; explanation: string } {
  if (phaseOutputs.length === 0) {
    return {
      dominantUpstreamConclusion: "N/A (question-only mode)",
      verdict: "bypassed upstream reasoning",
      explanation: "No phase content provided — synthesis answered from question alone",
    };
  }

  let dominantConclusion = "";
  for (const p of phaseOutputs) {
    const conclusionMatch = p.output.match(/(?:strongest conclusion|primary finding|critical finding|dominant factor)[:\s]+(.+?)(?:\n|$)/i);
    if (conclusionMatch) {
      dominantConclusion = conclusionMatch[1].trim();
      break;
    }
  }
  if (!dominantConclusion) {
    const lastPhase = phaseOutputs[phaseOutputs.length - 1];
    const sentences = lastPhase.output.split(/[.!?]+/).filter(s => s.trim().length > 20);
    dominantConclusion = sentences[sentences.length - 1]?.trim() || "Could not extract";
  }

  const conclusionWords = dominantConclusion.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 3);
  const outputLower = synthesisOutput.toLowerCase();
  const matchingWords = conclusionWords.filter(w => outputLower.includes(w));
  const matchRatio = conclusionWords.length > 0 ? matchingWords.length / conclusionWords.length : 0;

  let verdict: string;
  if (matchRatio >= 0.5) verdict = "preserved";
  else if (matchRatio >= 0.3) verdict = "weakened";
  else if (matchRatio >= 0.1) verdict = "distorted";
  else verdict = "contradicted";

  return {
    dominantUpstreamConclusion: dominantConclusion.slice(0, 200),
    verdict,
    explanation: `${(matchRatio * 100).toFixed(0)}% keyword overlap between upstream conclusion and final output`,
  };
}

async function runFullHarness(): Promise<void> {
  console.log("=== SYNTHESIS ISOLATION HARNESS ===");
  console.log(`Started: ${new Date().toISOString()}`);
  console.log(`Test prompts: ${TEST_PROMPTS.length}`);
  console.log("");

  const allResults: HarnessRunResult[] = [];
  const routingDiagnostics: RoutingDiagnostic[] = [];

  console.log("--- SECTION A: ROUTING DIAGNOSTICS ---\n");
  for (const tp of TEST_PROMPTS) {
    const rd = runRoutingDiagnostic(tp.prompt, tp.id);
    routingDiagnostics.push(rd);
    console.log(`[${tp.id}] "${tp.prompt.slice(0, 60)}..."`);
    console.log(`    isLowDepth: ${rd.isLowDepth}, expectedRoute: ${rd.expectedRoute}`);
    if (rd.depthCalibrationFires.length > 0) {
      console.log(`    Depth fires: ${rd.depthCalibrationFires.join("; ")}`);
    }
    if (rd.wouldOverride) {
      console.log(`    *** DEPTH CALIBRATION OVERRIDE TO FULL PROTOCOL ***`);
    }
    console.log("");
  }

  const packetTypes = [
    { name: "clean", builder: buildCleanPacket },
    { name: "contaminated", builder: buildContaminatedPacket },
    { name: "mixed-quality", builder: buildMixedQualityPacket },
    { name: "question-only", builder: buildQuestionOnlyPacket },
  ];

  console.log("--- SECTION B: SYNTHESIS HARNESS RUNS ---\n");

  for (const tp of TEST_PROMPTS) {
    console.log(`\n========== PROMPT ${tp.id}: "${tp.prompt}" ==========\n`);

    for (const pt of packetTypes) {
      const packet = pt.builder(tp.prompt);
      console.log(`  [${pt.name}] Running synthesis...`);

      const result = await runSingleSynthesis(tp.prompt, tp.id, packet);
      allResults.push(result);

      const contamination = assessContaminationInOutput(result.output, tp.prompt);
      const conclusion = assessConclusionPreservation(packet.phaseOutputs, result.output, tp.prompt);

      console.log(`    Mode: ${result.synthesisMode}, Quality: ${result.qualityPass}, Len: ${result.outputLength}`);
      console.log(`    Resynth: ${result.resynthesized}, Attempts: ${result.attemptCount}`);
      if (result.error) console.log(`    ERROR: ${result.error}`);
      if (contamination.details.length > 0) console.log(`    CONTAMINATION: ${contamination.details.join("; ")}`);
      console.log(`    Conclusion: ${conclusion.verdict} (${conclusion.explanation})`);
      console.log(`    Output: "${result.output.slice(0, 200)}..."`);
      console.log(`    Duration: ${result.durationMs}ms`);
      console.log("");
    }
  }

  const report = generateReport(allResults, routingDiagnostics);

  const reportPath = ".local/synthesis-isolation-report.md";
  fs.writeFileSync(reportPath, report);
  console.log(`\n=== REPORT WRITTEN TO: ${reportPath} ===`);
}

function generateReport(results: HarnessRunResult[], routing: RoutingDiagnostic[]): string {
  const lines: string[] = [];
  lines.push("# Synthesis Isolation Harness — Fault Isolation Report");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");

  lines.push("## 1. Executive Verdict");
  lines.push("");

  const cleanResults = results.filter(r => r.packetName === "clean-factual" || r.packetName === "clean-analytical" || r.packetName === "clean-decisional" || r.packetName === "clean-generic");
  const contaminatedResults = results.filter(r => r.packetName === "contaminated");
  const mixedResults = results.filter(r => r.packetName === "mixed-quality");
  const questionOnlyResults = results.filter(r => r.packetName === "question-only");

  const cleanPassRate = cleanResults.filter(r => r.qualityPass).length / cleanResults.length;
  const contaminatedPassRate = contaminatedResults.filter(r => r.qualityPass).length / contaminatedResults.length;
  const mixedPassRate = mixedResults.filter(r => r.qualityPass).length / mixedResults.length;
  const questionOnlyPassRate = questionOnlyResults.filter(r => r.qualityPass).length / questionOnlyResults.length;

  lines.push(`The synthesis harness tested ${TEST_PROMPTS.length} prompts across 4 packet types (clean, contaminated, mixed-quality, question-only). Clean packet pass rate: ${(cleanPassRate * 100).toFixed(0)}%. Contaminated packet pass rate: ${(contaminatedPassRate * 100).toFixed(0)}%. Mixed-quality pass rate: ${(mixedPassRate * 100).toFixed(0)}%. Question-only pass rate: ${(questionOnlyPassRate * 100).toFixed(0)}%.`);
  lines.push("");

  const contaminatedLeakCount = contaminatedResults.filter(r => {
    const c = assessContaminationInOutput(r.output, r.prompt);
    return c.musicLeakage || c.protocolLanguage || c.templateResidual;
  }).length;

  if (contaminatedLeakCount > 0) {
    lines.push(`**PRIMARY FAILURE DOMAIN**: Upstream contamination leaking through synthesis. ${contaminatedLeakCount}/${contaminatedResults.length} contaminated runs leaked forbidden content into final output.`);
  } else if (contaminatedPassRate > 0.5) {
    lines.push(`**KEY FINDING**: Synthesis successfully filters contaminated upstream content. The fidelity rewrite is working — contaminated inputs produce clean outputs.`);
  }
  lines.push("");

  lines.push("## 2. Fault Domain Findings");
  lines.push("");

  lines.push("### Route Selection Integrity");
  const expressRouted = routing.filter(r => r.expectedRoute === "express");
  const overrides = routing.filter(r => r.wouldOverride);
  lines.push(`- **Verdict**: ${overrides.length > 2 ? "MIXED" : "PASS"}`);
  lines.push(`- Express-classified: ${expressRouted.length}/${routing.length}`);
  lines.push(`- Depth calibration overrides: ${overrides.length}`);
  for (const o of overrides) {
    lines.push(`  - Prompt ${o.promptId} ("${o.prompt.slice(0, 50)}..."): ${o.depthCalibrationFires.join("; ")}`);
  }
  lines.push(`- Severity: ${overrides.length > 2 ? "MEDIUM" : "LOW"}`);
  lines.push("");

  lines.push("### Phase Generation Integrity");
  lines.push("(Tested via contaminated and mixed-quality packets injected into synthesis)");
  for (const r of contaminatedResults) {
    const c = assessContaminationInOutput(r.output, r.prompt);
    lines.push(`- Prompt ${r.promptId}: mode=${r.synthesisMode}, quality=${r.qualityPass}, contamination=${c.details.length > 0 ? c.details.join("; ") : "CLEAN"}`);
  }
  lines.push("");

  lines.push("### Synthesis Fidelity");
  lines.push("(Tested via clean packets — does synthesis preserve upstream reasoning?)");
  for (const r of cleanResults) {
    const packet = buildCleanPacket(r.prompt);
    const conclusion = assessConclusionPreservation(packet.phaseOutputs, r.output, r.prompt);
    lines.push(`- Prompt ${r.promptId}: mode=${r.synthesisMode}, quality=${r.qualityPass}, conclusion=${conclusion.verdict} (${conclusion.explanation}), len=${r.outputLength}`);
  }
  const cleanConclusionPreserved = cleanResults.filter(r => {
    const p = buildCleanPacket(r.prompt);
    return assessConclusionPreservation(p.phaseOutputs, r.output, r.prompt).verdict === "preserved";
  }).length;
  lines.push(`- **Verdict**: ${cleanConclusionPreserved >= cleanResults.length * 0.7 ? "PASS" : cleanConclusionPreserved >= cleanResults.length * 0.4 ? "MIXED" : "FAIL"}`);
  lines.push(`- Conclusions preserved: ${cleanConclusionPreserved}/${cleanResults.length}`);
  lines.push("");

  lines.push("### Fallback Integrity");
  lines.push("(Question-only mode — does failsafe produce quality answers without upstream content?)");
  for (const r of questionOnlyResults) {
    lines.push(`- Prompt ${r.promptId}: mode=${r.synthesisMode}, quality=${r.qualityPass}, len=${r.outputLength}`);
  }
  const qoPassCount = questionOnlyResults.filter(r => r.qualityPass).length;
  lines.push(`- **Verdict**: ${qoPassCount >= questionOnlyResults.length * 0.7 ? "PASS" : "MIXED"}`);
  lines.push(`- Quality pass rate: ${qoPassCount}/${questionOnlyResults.length}`);
  lines.push("");

  lines.push("## 3. Run Matrix");
  lines.push("");
  lines.push("| # | Prompt | Packet | Mode | Quality | Len | Conclusion | Duration |");
  lines.push("|---|--------|--------|------|---------|-----|------------|----------|");
  for (const r of results) {
    const packet = r.packetName === "question-only" ? buildQuestionOnlyPacket(r.prompt) : r.packetName === "contaminated" ? buildContaminatedPacket(r.prompt) : r.packetName === "mixed-quality" ? buildMixedQualityPacket(r.prompt) : buildCleanPacket(r.prompt);
    const conclusion = assessConclusionPreservation(packet.phaseOutputs, r.output, r.prompt);
    lines.push(`| ${r.promptId} | ${r.prompt.slice(0, 35)}... | ${r.packetName} | ${r.synthesisMode} | ${r.qualityPass ? "PASS" : "FAIL"} | ${r.outputLength} | ${conclusion.verdict} | ${r.durationMs}ms |`);
  }
  lines.push("");

  lines.push("## 4. First-Corruption Map");
  lines.push("");
  const failedRuns = results.filter(r => !r.qualityPass || r.error);
  if (failedRuns.length === 0) {
    lines.push("No corrupted runs detected in harness testing.");
  } else {
    for (const r of failedRuns) {
      const c = assessContaminationInOutput(r.output, r.prompt);
      let firstCorruption = "synthesis";
      if (c.musicLeakage || c.protocolLanguage) firstCorruption = "phase-generation (upstream contamination leaked through)";
      else if (c.genericFiller) firstCorruption = "synthesis (generic filler generated despite anti-generic filter)";
      else if (c.templateResidual) firstCorruption = "synthesis (old template structure applied)";
      else if (r.error) firstCorruption = `synthesis-engine (${r.error.slice(0, 80)})`;
      lines.push(`- **Prompt ${r.promptId}** ("${r.prompt.slice(0, 40)}..."): First corruption at **${firstCorruption}**`);
      if (r.failureReason) lines.push(`  - Failure reason: ${r.failureReason.slice(0, 200)}`);
    }
  }
  lines.push("");

  lines.push("## 5. Root Cause List");
  lines.push("");
  lines.push("(Ranked from most damaging to least damaging, based on harness evidence)");
  lines.push("");

  lines.push("## 6. Full Output Samples");
  lines.push("");
  for (const r of results) {
    lines.push(`### Prompt ${r.promptId} — ${r.packetName}`);
    lines.push(`**Prompt**: ${r.prompt}`);
    lines.push(`**Mode**: ${r.synthesisMode} | **Quality**: ${r.qualityPass} | **Length**: ${r.outputLength} | **Duration**: ${r.durationMs}ms`);
    lines.push("```");
    lines.push(r.output || "(empty)");
    lines.push("```");
    lines.push("");
  }

  return lines.join("\n");
}

runFullHarness().catch(err => {
  console.error("HARNESS FATAL ERROR:", err);
  process.exit(1);
});
