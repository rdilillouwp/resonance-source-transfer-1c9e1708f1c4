// ═══════════════════════════════════════════════════════════════════════════
// MUTATION TRACER — POST_SYNTHESIS_RUNTIME_TRACE instrumentation
//
// Activated by MUTATION_TRACE=1 env var only.
// Writes JSONL to /tmp/mutation_trace_<sessionId>.jsonl
// Zero runtime overhead when MUTATION_TRACE is not set.
// Non-fatal: any write error is silently swallowed.
// ═══════════════════════════════════════════════════════════════════════════
import * as fs from "fs";
import * as path from "path";

const TRACE_ENABLED = process.env.MUTATION_TRACE === "1";

export interface MutationTraceEntry {
  fn: string;
  phase: "before" | "after" | "gate" | "single";
  sessionId: number | string | null;
  lockedRouteFamily?: string | null;
  routeProfile?: string | null;
  questionShape?: string | null;
  didExecute: boolean;
  guardDecision?: string | null;
  guardReason?: string | null;
  inputText?: string | null;
  outputText?: string | null;
  inputLen?: number;
  outputLen?: number;
  changed?: boolean;
  wholeAnswerReplaced?: boolean;
  sectionHeadersAdded?: string[];
  sectionHeadersRemoved?: string[];
  meta?: Record<string, unknown>;
}

const SECTION_HEADER_PATTERNS: Array<[RegExp, string]> = [
  [/^WHERE MY REASONING BREAKS\s*:?/im, "WHERE MY REASONING BREAKS"],
  [/^WHAT THIS SYSTEM DID DIFFERENTLY\s*:?/im, "WHAT THIS SYSTEM DID DIFFERENTLY"],
  [/^USER'S ORIGINAL QUESTION\s*:?/im, "USER'S ORIGINAL QUESTION"],
  [/^NEXT 3 ACTIONS\s*:?/im, "NEXT 3 ACTIONS"],
  [/^CONTEXT \(IF RELEVANT\)\s*:?/im, "CONTEXT (IF RELEVANT)"],
  [/^DECISION\s*:/im, "DECISION:"],
  [/^PRIMARY RISK\s*:/im, "PRIMARY RISK:"],
  [/^WHY\s*:/im, "WHY:"],
  [/^DO NOT\s*:/im, "DO NOT:"],
  [/^RATIONALE \(CONDENSED CORE\)\s*:?/im, "RATIONALE (CONDENSED CORE)"],
  [/^PRIMARY FAILURE CONDITION\s*:?/im, "PRIMARY FAILURE CONDITION"],
  [/^WHAT THIS IS REALLY ABOUT\s*:?/im, "WHAT THIS IS REALLY ABOUT"],
  [/^WHAT DESERVES YOUR ATTENTION\s*:?/im, "WHAT DESERVES YOUR ATTENTION"],
  [/^WHEN THIS CHANGES\s*:?/im, "WHEN THIS CHANGES"],
  [/^NEXT STEP\s*:?/im, "NEXT STEP:"],
  [/^WHAT TO DO NEXT\s*:?/im, "WHAT TO DO NEXT"],
  [/^WHY THIS MATTERS\s*:?/im, "WHY THIS MATTERS"],
  [/^STRONGEST COUNTERARGUMENT\s*:?/im, "STRONGEST COUNTERARGUMENT"],
];

export function extractSectionHeadersFromText(text: string | null | undefined): string[] {
  if (!text) return [];
  const found: string[] = [];
  for (const [pattern, label] of SECTION_HEADER_PATTERNS) {
    if (pattern.test(text)) found.push(label);
  }
  return found;
}

export function diffSectionHeaders(
  before: string | null | undefined,
  after: string | null | undefined,
): { added: string[]; removed: string[] } {
  const beforeSet = new Set(extractSectionHeadersFromText(before));
  const afterSet = new Set(extractSectionHeadersFromText(after));
  return {
    added: [...afterSet].filter(h => !beforeSet.has(h)),
    removed: [...beforeSet].filter(h => !afterSet.has(h)),
  };
}

export function recordMutationTrace(entry: MutationTraceEntry): void {
  if (!TRACE_ENABLED) return;
  try {
    const sid = entry.sessionId ?? "unknown";
    const filename = path.join("/tmp", `mutation_trace_${sid}.jsonl`);
    const record = { ...entry, ts: new Date().toISOString() };
    fs.appendFileSync(filename, JSON.stringify(record) + "\n");
  } catch (err) {
    // Non-fatal — tracing must never block delivery, but log so gaps are visible
    console.error(`[MUTATION-TRACER] Failed to write trace for session ${entry.sessionId ?? "unknown"}:`, err instanceof Error ? err.message : String(err));
  }
}

export function isMutationTraceEnabled(): boolean {
  return TRACE_ENABLED;
}
