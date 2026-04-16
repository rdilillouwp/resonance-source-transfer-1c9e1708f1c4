/**
 * Canonical refusal-detection patterns — single source of truth.
 *
 * Used in two distinct contexts with intentionally different detection logic:
 *
 *   Server (final-answer-resolver.ts) — two-stage: lexical scan here PLUS a
 *   structural check for embedded BLOCK_CORE_READ uncertainty markers. During
 *   finalization the canonical shell blocks are present so the structural pass
 *   is meaningful.
 *
 *   Client (comparison-panels.tsx) — lexical-only via containsLiveRefusal().
 *   During a live run there are no canonical shell blocks, so the structural
 *   pass would never match and is correctly omitted.
 *
 * Pattern authorship note: patterns 1–7 originated on the server (#87 failure
 * class); patterns 8–9 were added client-side for live display. All nine are
 * now active in both finalization and live rendering.
 */
export const REFUSAL_PATTERNS: RegExp[] = [
  /\bcannot\s+(?:be\s+fully?\s+)?(?:resolved|answered|addressed)\b/i,
  /\bplease\s+clarify\b/i,
  /\bcannot\s+provide\s+(?:a\s+)?(?:definitive|confident|complete|reliable)\b/i,
  /\bnot\s+possible\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
  /\binsufficient\s+information\s+to\s+(?:fully?\s+)?(?:resolve|answer)\b/i,
  /\bwould\s+require\s+(?:more\s+)?clarity\s+that\s+is\s+not\s+(?:currently\s+)?achievable\b/i,
  /\bmore\s+(?:specific\s+)?(?:information|context|detail)\s+(?:is\s+)?(?:needed|required|necessary)\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
  /\btry\s+again\b/i,
  /\bplease\s+(?:rephrase|reword|restate)\b/i,
];
