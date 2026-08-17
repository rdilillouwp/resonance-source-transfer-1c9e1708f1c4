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
  // AI cop-out patterns: model self-identification combined with inability framing.
  // These are rescue-path specific additions — raw phase output that opens with
  // "as an AI language model" or "I'm not able to help" is never a real advisory
  // answer and must be caught before promotion via either rescue path.
  //
  // Pattern 10: AI self-identification ("as an AI language model / assistant / system")
  /\bas\s+an\s+AI\s+(?:language\s+model|assistant|system|chatbot)\b/i,
  // Pattern 11: inability framing scoped to help/assist/respond/provide/answer.
  // INTENTIONALLY narrower than a bare "I'm not able to" match — grief and
  // reflective advisory outputs legitimately say "I'm not able to tell you when
  // grief ends" or "I am not able to prescribe a timeline for healing." Those
  // contextual-limitation statements are not AI cop-outs; they are real advisory
  // content. Only flag when the inability is explicitly directed at the act of
  // helping, assisting, responding, providing, or answering — the canonical
  // cop-out vocabulary that is never substantive advisory content.
  /\bI(?:'m|\s+am)\s+not\s+able\s+to\s+(?:help|assist|respond|provide|answer)\b/i,
  // Pattern 12: cannot/can't/am unable to help/assist/respond/provide (context-scoped)
  /\b(?:I\s+)?(?:cannot|can't|am\s+unable\s+to)\s+(?:help|assist|respond|provide\s+(?:a\s+)?(?:response|answer|guidance))\s+(?:with\s+)?(?:this|that|your|the)\b/i,
];
