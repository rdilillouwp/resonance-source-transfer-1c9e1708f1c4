import { isLowDepthCandidate } from "../../server/lib/low-depth-classifier";

interface TestCase {
  prompt: string;
  expectedLowDepth: boolean;
  reason: string;
}

const TEST_CASES: TestCase[] = [
  // SHOULD BE LOW-DEPTH (factual/simple)
  { prompt: "What is the capital of France?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "What year did World War 2 end?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "What is 2 + 2?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "Who is the president of Brazil?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "How tall is the Eiffel Tower?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "How old is the universe?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "Define photosynthesis", expectedLowDepth: true, reason: "define/spell/translate pattern" },
  { prompt: "Translate hello to Spanish", expectedLowDepth: true, reason: "define/spell/translate pattern" },
  { prompt: "Spell onomatopoeia", expectedLowDepth: true, reason: "define/spell/translate pattern" },
  { prompt: "What is the population of Japan?", expectedLowDepth: true, reason: "factual one-shot" },
  { prompt: "Where is Mount Everest?", expectedLowDepth: true, reason: "factual one-shot ≤8 words" },
  { prompt: "Largest country by area?", expectedLowDepth: true, reason: "superlative pattern" },
  
  // SHOULD BE FULL-DEPTH (blocked by abstract concepts)
  { prompt: "What is consciousness?", expectedLowDepth: false, reason: "blocklist: consciousness" },
  { prompt: "What is reality?", expectedLowDepth: false, reason: "blocklist: reality" },
  { prompt: "How do people build trust?", expectedLowDepth: false, reason: "blocklist: trust" },
  { prompt: "What is freedom?", expectedLowDepth: false, reason: "blocklist + interpretation: freedom" },
  { prompt: "Explain the meaning of identity", expectedLowDepth: false, reason: "blocklist: identity" },
  { prompt: "What is love?", expectedLowDepth: false, reason: "blocklist + interpretation: love" },
  { prompt: "Define morality", expectedLowDepth: false, reason: "blocklist: morality + interpretation" },
  
  // SHOULD BE FULL-DEPTH (blocked by strategic shapes)
  { prompt: "What makes people trust a founder?", expectedLowDepth: false, reason: "strategic shape: what makes" },
  { prompt: "Should I quit my job?", expectedLowDepth: false, reason: "strategic shape: should I" },
  { prompt: "What is the best approach to hiring?", expectedLowDepth: false, reason: "strategic shape: best approach" },
  { prompt: "Why do people procrastinate?", expectedLowDepth: false, reason: "strategic shape: why do people" },
  { prompt: "How do I build a personal brand?", expectedLowDepth: false, reason: "strategic shape: how do I build" },
  { prompt: "What causes burnout?", expectedLowDepth: false, reason: "strategic shape: what causes" },
  { prompt: "What is the role of leadership?", expectedLowDepth: false, reason: "strategic shape: what is the role of + blocklist: leadership" },

  // SHOULD BE FULL-DEPTH (blocked by analysis triggers)
  { prompt: "Analyze the market dynamics", expectedLowDepth: false, reason: "analysis trigger: analyze" },
  { prompt: "Compare democracy and monarchy", expectedLowDepth: false, reason: "analysis trigger: compare" },
  { prompt: "Why is education important?", expectedLowDepth: false, reason: "analysis trigger: why is" },
  
  // SHOULD BE FULL-DEPTH (blocked by interpretation signals)
  { prompt: "What is the nature of reality?", expectedLowDepth: false, reason: "blocklist: reality" },
  { prompt: "What does success mean?", expectedLowDepth: false, reason: "interpretation: what is success" },
  
  // SHOULD BE FULL-DEPTH (>12 words bypass)
  { prompt: "I want to understand how different approaches to customer acquisition work in emerging markets", expectedLowDepth: false, reason: ">12 words" },
];

console.log("=== ROUTE/DEPTH CLASSIFIER — EXACT BEFORE/AFTER EVIDENCE ===\n");
console.log(`Total test prompts: ${TEST_CASES.length}\n`);

let pass = 0, fail = 0;
const failures: string[] = [];

console.log("| # | Prompt | isLowDepth | Expected | Blocking Reason | Pass |");
console.log("|---|--------|------------|----------|-----------------|------|");

for (let i = 0; i < TEST_CASES.length; i++) {
  const tc = TEST_CASES[i];
  const result = isLowDepthCandidate(tc.prompt);
  const ok = result === tc.expectedLowDepth;
  if (ok) pass++; else { fail++; failures.push(`#${i + 1}: "${tc.prompt}" → got ${result}, expected ${tc.expectedLowDepth}`); }
  const shortPrompt = tc.prompt.length > 50 ? tc.prompt.slice(0, 47) + "..." : tc.prompt;
  console.log(`| ${String(i + 1).padStart(2)} | ${shortPrompt.padEnd(50)} | ${String(result).padEnd(10)} | ${String(tc.expectedLowDepth).padEnd(8)} | ${tc.reason.padEnd(40)} | ${ok ? "PASS" : "**FAIL**"} |`);
}

console.log(`\nRESULTS: ${pass}/${pass + fail} PASS, ${fail} FAIL`);
if (failures.length > 0) {
  console.log("\nFAILURES:");
  for (const f of failures) console.log(`  ${f}`);
}

console.log("\n\n=== ABSTRACT CONCEPT BLOCKLIST (22 terms) ===");
const ABSTRACT_TERMS = ["entropy","recursion","identity","consciousness","meaning","belief","contradiction","self","trauma","symbolic language","trust","leadership","strategy","relationships","morality","reality","power","authority","freedom","love","personality"];
for (const t of ABSTRACT_TERMS) {
  console.log(`  "${t}" → isLowDepth("What is ${t}?") = ${isLowDepthCandidate(`What is ${t}?`)}`);
}

console.log("\n=== STRATEGIC PROMPT SHAPES (9 patterns) ===");
const SHAPE_EXAMPLES = [
  "What makes a good leader?",
  "What is the best way to learn?",
  "What is the role of culture?",
  "What is the difference between A and B?",
  "What causes conflict?",
  "Should I move abroad?",
  "Why do people lie?",
  "How do you build resilience?",
  "Is charisma a real indicator of leadership?",
];
for (const s of SHAPE_EXAMPLES) {
  console.log(`  "${s}" → isLowDepth = ${isLowDepthCandidate(s)}`);
}

console.log("\n=== ROUTE/DEPTH CLASSIFIER EVIDENCE COMPLETE ===");
