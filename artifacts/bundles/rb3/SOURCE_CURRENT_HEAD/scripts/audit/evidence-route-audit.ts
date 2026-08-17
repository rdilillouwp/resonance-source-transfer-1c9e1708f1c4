import { isLowDepthCandidate } from "../../server/lib/low-depth-classifier";

const SPEC_PROMPTS = [
  { prompt: "What is the capital of France?", expected: true },
  { prompt: "How many continents are there?", expected: true },
  { prompt: "What makes people trust a founder?", expected: false },
  { prompt: "What is the best approach to entering a new market?", expected: false },
  { prompt: "Should I move across the country for a relationship?", expected: false },
  { prompt: "Why do I keep sabotaging things that matter to me?", expected: false },
  { prompt: "What is consciousness?", expected: false },
  { prompt: "What is the nature of reality?", expected: false },
  { prompt: "Is taste in music a real indicator of personality?", expected: false },
  { prompt: "What does success mean?", expected: false },
];

console.log("=== ROUTE / DEPTH AUDIT (Section D) ===\n");
console.log("| # | Prompt | isLowDepth | Expected | Verdict |");
console.log("|---|--------|------------|----------|---------|");

let pass = 0, fail = 0;
for (let i = 0; i < SPEC_PROMPTS.length; i++) {
  const tc = SPEC_PROMPTS[i];
  const result = isLowDepthCandidate(tc.prompt);
  const ok = result === tc.expected;
  if (ok) pass++; else fail++;
  const label = result ? "shallow" : "full";
  const expectedLabel = tc.expected ? "shallow" : "full";
  console.log(`| ${i + 1} | ${tc.prompt.padEnd(55)} | ${label.padEnd(10)} | ${expectedLabel.padEnd(8)} | ${ok ? "PASS" : "**FAIL**"} |`);
}

console.log(`\nRESULTS: ${pass}/${pass + fail} PASS`);
console.log("\n=== ROUTE / DEPTH AUDIT COMPLETE ===");
