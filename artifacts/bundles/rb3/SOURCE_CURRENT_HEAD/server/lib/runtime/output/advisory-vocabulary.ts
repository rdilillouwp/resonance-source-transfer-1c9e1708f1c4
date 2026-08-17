/**
 * advisory-vocabulary.ts
 *
 * Shared structural vocabulary for personal_advisory_reflection quality enforcement.
 *
 * Both the PAR quality gate (personal-advisory-quality-gate.ts) and the resolver
 * (final-answer-resolver.ts) import from here to ensure required phrases and
 * forbidden phrases never diverge between the two enforcement points.
 *
 * Purpose of each export:
 *   ADVISORY_CONDITIONAL_FRAMING_PHRASES — canonical keywords the gate requires
 *     to satisfy the conditional_reasoning structural element. Listed for reference;
 *     the gate uses its own compiled regex array — do not drive gate logic from this
 *     list directly. This is an authoritative documentation reference.
 *
 *   ADVISORY_FALLBACK_FORBIDDEN_APPENDS — context-blind strings that must NEVER be
 *     appended to deterministic fallback output. Appending these:
 *       (1) creates context-blind advice unrelated to the user's actual situation
 *       (2) can match TEMPLATE_RESIDUE_PHRASES causing detectBoilerplate rejection
 *       (3) inflates output length without adding situation-specific value
 *
 *   ADVISORY_BINARY_CAREER_ROUTE_FAMILIES — route families where binary detection applies.
 */

/**
 * Canonical conditional-framing keywords that satisfy the conditional_reasoning
 * structural requirement. Listed for documentation and shared reference.
 */
export const ADVISORY_CONDITIONAL_FRAMING_PHRASES = [
  "WHEN THIS CHANGES",
  "when to reconsider",
  "this advice does not apply",
  "except when",
  "this would change if",
  "this breaks when",
] as const;

/**
 * Context-blind hardcoded strings that must never be appended as fallback boilerplate.
 * These were historically used as structural scaffolding in buildDeterministicAdvisoryFallback
 * but create a guaranteed quality/rejection problem:
 *   - They are not grounded in the user's specific situation
 *   - Future additions to TEMPLATE_RESIDUE_PHRASES may reject them
 *   - The first phrase ("WHEN THIS CHANGES: This applies when the core barrier...")
 *     is so generic it is indistinguishable from template output in admin review
 */
export const ADVISORY_FALLBACK_FORBIDDEN_APPENDS = [
  "A safe next step:",
  "WHEN THIS CHANGES: This applies when the core barrier",
  "Start today: write one sentence describing what the outcome",
  "If the path itself feels right and the main obstacle is execution",
] as const;

/**
 * Binary career prompt indicators. When the user's prompt is structurally a yes/no
 * career decision (stay vs leave, accept vs decline), conditional framing is already
 * embedded in the binary frame itself — requiring "WHEN THIS CHANGES" forces redundant
 * framing onto an already-directional recommendation.
 *
 * Used by M-10: binary career fast-pass in runPersonalAdvisoryQualityGate.
 */
export const BINARY_CAREER_PROMPT_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(should\s+i|do\s+i)\s+(stay|leave|quit|resign|accept|decline|take|turn\s+down)\b/i,
  /\b(stay|leave|quit|resign)\s+(or|vs\.?)\s+(leave|stay|go|accept|decline)\b/i,
  /\b(accept|decline|take|pass\s+on)\s+(the|this|a)\s+(job|offer|position|role|promotion)\b/i,
  /\bshould\s+i\s+(take|leave)\s+(this|the|my)\s+(job|role|position|opportunity)\b/i,
  /\b(job\s+offer|career\s+move|new\s+role|new\s+job|promotion)\b.*\b(accept|decline|take|leave|stay|turn\s+down)\b/i,
  /\b(leave|quit|resign(?:ing)?\s+from|walk(?:ing)?\s+away\s+from)\s+(my|the|this)\s+(job|company|role|position|employer)\b/i,
  // Gerund form ("quitting/leaving") only triggers when paired with an explicit decision-request marker.
  // "I'm thinking about quitting my job. Should I?" is binary.
  // "I'm considering leaving my job, but can't tell if it's burnout..." is NOT — it's analytical.
  /\b(thinking\s+about|want\s+to)\s+(quitting|leaving)\b.*\bshould\s+i\b/i,
];
