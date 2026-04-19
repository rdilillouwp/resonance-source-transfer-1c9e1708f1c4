/**
 * Banned-language list mirrored on the frontend for the PublicResponseCard
 * leak test (task #775). The authoritative server-side lists live in
 * `server/lib/runtime/decision-serializers.ts` (CLEANLINESS_BANNED_KEYWORDS)
 * and `server/lib/runtime/output/banned-language-filter.ts`. This subset
 * focuses on the categories the card itself can leak into rendered DOM:
 *
 *   - Phase / layer / governor / synthesis terminology
 *   - Internal report-section names ("EXECUTIVE SUMMARY", etc)
 *   - Validator / sharpening / correction-layer jargon
 *   - Unresolved placeholder markers
 *
 * If you add a banned term to the server list, add it here too.
 */
export const BANNED_PUBLIC_LANGUAGE: RegExp[] = [
  /\bPHASE\s+(?:EXECUTOR|RUNNER|CONTROLLER|OUTPUT|RESULT|LOOP|CHAIN|BLOCK|GATE|ID|INDEX)\b/i,
  /\bSYNTHESIS\b/i,
  /\bGOVERNOR\b/i,
  /\bVALIDATOR\b/i,
  /\bSHARPENING\b/i,
  /\bCORRECTION\s+LAYER\b/i,
  /\bDECISION[_-]STACK\b/i,
  /\bSCAN[_-]LAYER\b/i,
  /\bHARD[_-]OVERRIDE\b/i,
  /\bCONSTRAINT\s+DOMINANCE\b/i,
  /\bAUTHORITY\s+TIER\b/i,
  /\bCDL\b/,
  /\bPRESSURE\s+TEST\b/i,
  /\bTERMINAL[_-]CONVERGENCE\b/i,
  /\bPROGRESSIVE[_-]DS\b/i,
  /^EXECUTIVE\s+SUMMARY/im,
  /^OVERALL\s+ASSESSMENT/im,
  /\[INSERT[^\]]*\]/i,
  /\[PLACEHOLDER[^\]]*\]/i,
  /\[TODO[^\]]*\]/i,
  /\bTBD\b/,
];
