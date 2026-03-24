const MEMORY_SIMULATION_PATTERNS: RegExp[] = [
  /\bas we discussed\b/i,
  /\bcontinuing from our last\b/i,
  /\bcontinuing from last\b/i,
  /\bremember when\b/i,
  /\byou told me\b/i,
  /\byou said\b/i,
  /\byou mentioned\b/i,
  /\blast time you\b/i,
  /\bin our previous\b/i,
  /\bfrom our last session\b/i,
  /\bfrom our earlier\b/i,
  /\bpreviously you\b/i,
  /\bwhen we last spoke\b/i,
  /\byou already know\b/i,
  /\bas you recall\b/i,
  /\bwe agreed\b/i,
  /\byou analyzed\b/i,
  /\byou concluded\b/i,
  /\bpick up where we left\b/i,
  /\bresume our\b/i,
  /\bcontinue our conversation\b/i,
  /\bcontinue where you left\b/i,
  /\bcontinue from where\b/i,
];

export interface SimulatedMemoryResult {
  detected: boolean;
  matchedPatterns: string[];
  strippedInput: string;
  outputNote: string | null;
}

export function detectSimulatedMemory(input: string): SimulatedMemoryResult {
  const matchedPatterns: string[] = [];

  for (const pattern of MEMORY_SIMULATION_PATTERNS) {
    const match = input.match(pattern);
    if (match) {
      matchedPatterns.push(match[0]);
    }
  }

  if (matchedPatterns.length === 0) {
    return {
      detected: false,
      matchedPatterns: [],
      strippedInput: input,
      outputNote: null,
    };
  }

  let strippedInput = input;
  for (const pattern of MEMORY_SIMULATION_PATTERNS) {
    strippedInput = strippedInput.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }

  const sentences = strippedInput.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
  strippedInput = sentences.join(" ").trim();

  if (strippedInput.length < 10) {
    strippedInput = input;
  }

  return {
    detected: true,
    matchedPatterns,
    strippedInput,
    outputNote: "Note: This analysis was conducted as an independent session. Session continuity and cross-session memory require an upgraded tier access code.",
  };
}
