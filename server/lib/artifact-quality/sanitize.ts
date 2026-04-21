// ═══════════════════════════════════════════════════════════════════════════
// SANITIZE — Task #960
//
// Single chokepoint for stripping banned vocabulary and banned-language
// patterns from any string before it lands in the artifact. Used everywhere:
// build-artifact.ts, exports, and the gate.
// ═══════════════════════════════════════════════════════════════════════════

import {
  BANNED_INTERNAL_VOCABULARY,
  BANNED_LANGUAGE_PATTERNS,
} from "../../../shared/artifact-contract";

const REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bthis\s+analysis\s+suggests\b/gi, "the conclusion is"],
  [/\bit\s+appears\s+that\b/gi, ""],
  [/\bbased\s+on\s+the\s+information\s+provided\b/gi, ""],
  [/\boverall,?\s*/gi, ""],
  [/\bin\s+conclusion,?\s*/gi, ""],
  [/\bit\s+is\s+important\s+to\s+note\s+that\b/gi, ""],
  [/\bades\b/gi, "review"],
  [/\bschemas?\b/gi, "structure"],
  [/\bpreconditions?\b/gi, "requirements"],
  [/\bpipeline\b/gi, "process"],
  [/\bretry[\s-]?limit\b/gi, "limit"],
  [/\bphase[\s_-]?\d+\b/gi, "step"],
  [/\bphase[\s_-](?:gate|controller|graph|router)\b/gi, "step"],
  [/\bvalidators?\b/gi, "checks"],
  [/\bsynthesizer\b/gi, "review"],
  [/\bcoherence[\s_-]resolver\b/gi, "consistency review"],
  [/\bblock_[a-z_]+\b/gi, "section"],
  [/\bcanonical[_\s-]shell\b/gi, "structure"],
  [/\binternal[_\s-]enforcement\b/gi, "internal review"],
  [/\b[0-9a-f]{12,}\b/gi, "[id]"],
];

export function sanitizeForArtifact(input: string): string {
  if (!input) return input;
  let out = input;
  for (const [pattern, replacement] of REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
  return out;
}

/** True if the input still contains any banned token after sanitization.
 *  Used by the gate as a safety net. */
export function containsBannedTokens(input: string): { hit: boolean; reason: string | null } {
  if (!input) return { hit: false, reason: null };
  for (const p of BANNED_INTERNAL_VOCABULARY) {
    p.lastIndex = 0;
    const m = input.match(p);
    if (m) return { hit: true, reason: `internal vocabulary: ${m[0]}` };
  }
  for (const p of BANNED_LANGUAGE_PATTERNS) {
    p.lastIndex = 0;
    const m = input.match(p);
    if (m) return { hit: true, reason: `banned phrase: ${m[0]}` };
  }
  return { hit: false, reason: null };
}
