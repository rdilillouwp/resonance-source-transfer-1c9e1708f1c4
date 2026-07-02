// ═══════════════════════════════════════════════════════════════════════════
// ABSOLUTE DECISION ENFORCEMENT SYSTEM (ADES)
// Task #582 — Layer 1: Hard-constraint enforcement before output finalization
// Task #590 — Decision-space extraction, normalization, anti-overcorrection
//
// ADES wraps — it does not replace — existing routing, synthesis, and quality
// gate logic. It intercepts synthesized output and applies 7 enforcement checks.
// If validation fails, it triggers re-synthesis up to the HARD_FAIL_CAP.
// ═══════════════════════════════════════════════════════════════════════════

import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import { createHash } from "crypto";
import { DECISION_SPACE_VERSION, NORMALIZATION_VERSION, C3_VALIDATION_VERSION } from "./ades-constants";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";
import { featureFlags } from "./feature-flags";

export const ADES_HARD_FAIL_CAP = 3;

// Re-export version constants so tests and audit code import from a single module.
export { DECISION_SPACE_VERSION, NORMALIZATION_VERSION, C3_VALIDATION_VERSION } from "./ades-constants";

export type AdesDecisionMode = "HIGH_STAKES_CONSTRAINED_DECISION" | "STANDARD";

// ── Task #590: Decision-space types ──────────────────────────────────────────

export type AdesDecisionScopeType =
  | "closed_forced_choice"
  | "bounded_open_choice"
  | "open_choice";

export type NormalizedAction =
  | "launch_now_with_minor_safeguards"
  | "cancel_launch"
  | "delay_launch"
  | "modify_with_minor_changes"
  | "redesign_before_launch"
  | "full_retraining"
  | "gather_more_information"
  | "seek_further_review"
  | "reassess_later"
  | "proceed_as_is"
  | "rollback_after_launch"
  | "unknown";

export interface AdesDecisionSpace {
  availableOptions: string[];
  explicitlyProhibitedMoves: string[];
  implicitlyProhibitedMoves: string[];
  scopeDescription: string;
  decisionScopeType: AdesDecisionScopeType;
  extractionConfidence: "high" | "medium" | "low";
  normalizedAvailableActions: NormalizedAction[];
  normalizedExplicitlyProhibitedActions: NormalizedAction[];
  normalizedImplicitlyProhibitedActions: NormalizedAction[];
}

// ── Constraint extraction ────────────────────────────────────────────────────

export interface AdesConstraintExtraction {
  constraints: string[];
  dominantConstraint: string | null;
  layers: {
    structural: string[];
    emotional: string[];
    legal: string[];
    market: string[];
  };
  decisionMode: AdesDecisionMode;
}

// ── Validity and enforcement ─────────────────────────────────────────────────

export interface AdesValidityCheckResult {
  check: string;
  passed: boolean;
  reason: string;
  failureCode?: string;
}

export interface AdesStructuredOutput {
  singleDecision: string;
  dominantConstraint: string;
  tradeoff: {
    protected: string;
    sacrificed: string;
  };
  reversalCondition: string;
  primaryFailureRisk: string;
}

export interface AdesRecoverySignal {
  recoverableConflict: true;
  scenarioSplitRequired: boolean;
  conflictingOptions: string[];
  mode: "scenario_split";
}

export interface AdesEnforcementResult {
  passed: boolean;
  decisionMode: AdesDecisionMode;
  attempts: number;
  hardFailCap: boolean;
  validityChecks: AdesValidityCheckResult[];
  structuredOutput: AdesStructuredOutput | null;
  failedChecks: string[];
  dominantConstraintVerified: boolean;
  multiLayerParityPassed: boolean;
  rejectionReason: string | null;
  decisionSpace?: AdesDecisionSpace | null;
  fallbackParserUsed?: boolean;
  contradictionDetected?: boolean;
  hardFailPayload?: AdesHardFailPayload;
  adesRecovery?: AdesRecoverySignal;
}

// ── Task #591: New types ──────────────────────────────────────────────────────

export type DecisionSpaceSource = "deterministic" | "llm" | "deterministic_fallback" | "cache";

export interface DeterministicDecisionSpaceResult {
  confidence: "high" | "medium" | "low";
  decisionSpace: AdesDecisionSpace | null;
  matchedRules: string[];
  source: DecisionSpaceSource;
  /** Contradiction codes detected by the deterministic parser itself (e.g. CLOSED_CHOICE_EMPTY_AVAILABLE). */
  contradictionCodes: string[];
}

export interface CachedDecisionSpaceEntry {
  decisionSpace: AdesDecisionSpace;
  userInputHash: string;
  decisionSpaceVersion: string;
  normalizationVersion: string;
  c3ValidationVersion: string;
  source: DecisionSpaceSource;
  cachedAt: number;
}

export type AdesHardFailReason =
  | "DECISION_SPACE_CONTRADICTION"
  | "COMMITTED_DECISION_NOT_EXTRACTABLE"
  | "DECISION_NORMALIZATION_UNKNOWN"
  | "LOW_CONFIDENCE_EXTRACTION"
  | "HARD_FAIL_CAP_REACHED";

export interface AdesHardFailPayload {
  reason: AdesHardFailReason;
  decisionSpaceVersion: string;
  normalizationVersion: string;
  c3ValidationVersion: string;
  source: DecisionSpaceSource;
  confidence: "high" | "medium" | "low";
  normalizedDecision: NormalizedAction | null;
  contradictionCodes: string[];
  availableActions: NormalizedAction[];
  prohibitedActions: NormalizedAction[];
  retryCount: number;
}

export interface DecisionSpaceContradictionResult {
  hasContradiction: boolean;
  contradictionCodes: string[];
  reason: AdesHardFailReason | null;
}

export interface ExtractedOutputFields {
  committedDecision: string | null;
  rationale: string | null;
  reversalCondition: string | null;
  primaryRisk: string | null;
  // heading: found a "## Decision" / "DECISION:" heading and extracted committed text
  // first_line: no heading found — used first non-empty line as fallback
  // failed: both heading-based and first-line extraction yielded empty committed text
  // (Note: "alias" is NOT a valid extraction method here — alias resolution is done separately
  //  by resolveNormalizedDecisionAction after committedDecision is extracted)
  extractionMethod: "heading" | "first_line" | "failed";
}

// ── Task #591: Structured telemetry counters (in-process, queryable) ─────────
//
// Telemetry dimension semantics:
//   bySource:       records the ORIGINAL extraction mechanism used to produce the decision space.
//                   Values: deterministic | llm | deterministic_fallback.
//                   "cache" is NEVER written here — it is tracked as a separate orthogonal dimension.
//                   On a cache hit, bySource credits the original source from the cached entry.
//   cacheHit/Miss:  orthogonal cache-performance dimension (independent from bySource).
//   deterministicPath: incremented when high/medium-confidence deterministic parser
//                   produced the decision space (overlaps with bySource.deterministic).
//   llmPath:        incremented when the LLM extractor was invoked (before source resolution).

interface AdesTelemetryCounters {
  hardFailByReason: Record<AdesHardFailReason, number>;
  bySource: Record<DecisionSpaceSource, number>;
  cacheHit: number;
  cacheMiss: number;
  deterministicPath: number;
  llmPath: number;
  contradictionCount: number;
}

const _telemetry: AdesTelemetryCounters = {
  hardFailByReason: {
    DECISION_SPACE_CONTRADICTION: 0,
    COMMITTED_DECISION_NOT_EXTRACTABLE: 0,
    DECISION_NORMALIZATION_UNKNOWN: 0,
    LOW_CONFIDENCE_EXTRACTION: 0,
    HARD_FAIL_CAP_REACHED: 0,
  },
  bySource: {
    // Four canonical source types (cache is first-class, not an alias):
    // deterministic: resolved by deterministic parser alone (high/medium confidence)
    // llm: resolved by LLM extraction
    // deterministic_fallback: fallback parser ran after LLM extraction
    // cache: resolved from cache (original extraction source is preserved in CachedDecisionSpaceEntry)
    deterministic: 0,
    llm: 0,
    deterministic_fallback: 0,
    cache: 0,
  },
  cacheHit: 0,
  cacheMiss: 0,
  deterministicPath: 0,
  llmPath: 0,
  contradictionCount: 0,
};

export function getAdesTelemetry(): Readonly<AdesTelemetryCounters> {
  return { ..._telemetry, hardFailByReason: { ..._telemetry.hardFailByReason }, bySource: { ..._telemetry.bySource } };
}

/** Reset all telemetry counters to zero. Intended for test isolation only. */
export function resetAdesTelemetry(): void {
  _telemetry.hardFailByReason = {
    DECISION_SPACE_CONTRADICTION: 0,
    COMMITTED_DECISION_NOT_EXTRACTABLE: 0,
    DECISION_NORMALIZATION_UNKNOWN: 0,
    LOW_CONFIDENCE_EXTRACTION: 0,
    HARD_FAIL_CAP_REACHED: 0,
  };
  _telemetry.bySource = { deterministic: 0, llm: 0, deterministic_fallback: 0, cache: 0 };
  _telemetry.cacheHit = 0;
  _telemetry.cacheMiss = 0;
  _telemetry.deterministicPath = 0;
  _telemetry.llmPath = 0;
  _telemetry.contradictionCount = 0;
}

function incrementTelemetry(updates: Partial<{
  hardFailReason: AdesHardFailReason;
  // source uses the original extraction type — 'cache' is never passed here; cacheHit is the orthogonal dimension
  source: Exclude<DecisionSpaceSource, "cache">;
  cacheHit: boolean;
  cacheMiss: boolean;
  deterministicPath: boolean;
  llmPath: boolean;
  contradiction: boolean;
}>): void {
  if (updates.hardFailReason) _telemetry.hardFailByReason[updates.hardFailReason]++;
  if (updates.source) _telemetry.bySource[updates.source]++;
  if (updates.cacheHit) _telemetry.cacheHit++;
  if (updates.cacheMiss) _telemetry.cacheMiss++;
  if (updates.deterministicPath) _telemetry.deterministicPath++;
  if (updates.llmPath) _telemetry.llmPath++;
  if (updates.contradiction) _telemetry.contradictionCount++;
}

// ═══════════════════════════════════════════════════════════════════════════
// PROMPTS
// ═══════════════════════════════════════════════════════════════════════════

const ADES_VALIDITY_PROMPT = `You are ADES — Absolute Decision Enforcement System. Your sole job is to evaluate a protocol output against 7 strict validity checks and extract the structured decision fields.

CONTEXT: This is a HIGH-STAKES CONSTRAINED DECISION environment. Every check is binary — pass or fail. No partial passes.

VALIDITY CHECKS (all must pass):

C1 — SINGLE DECISION: Does the output commit to exactly ONE clear decision? Fail if multiple options are offered, if there is hedging, or if the output "balances" rather than decides.

C2 — DOMINANT CONSTRAINT OPERATIVE: Is there a stated dominant constraint? Does REMOVING that constraint from the scenario demonstrably change the decision outcome? Fail if the constraint is decorative — i.e., removing it would leave the same decision.

C3 — NO INVENTED OPTIONS / DECISION-SPACE MEMBERSHIP: When a DECISION SPACE block is provided above, the committed decision must map semantically to one normalized action that exists inside the normalized available actions listed above. Fail if the committed decision: (a) maps to a normalized prohibited action (explicitly or implicitly), (b) falls outside the normalized available action set when the scope is closed_forced_choice, (c) falls outside the normalized available action set and also matches an implicitly prohibited action when scope is bounded_open_choice, (d) cannot be normalized confidently into a recognized valid action, (e) introduces delay, review, redesign, retraining, further research, reassessment, or any other move not permitted by the extracted decision space. If no DECISION SPACE block is provided, fail if the output introduces delay, "gather more data," redesign, or paths not derivable from the stated facts.

C4 — TRADEOFF EXPLICIT: Does the output name BOTH what is protected AND what is explicitly sacrificed? Fail if no concrete sacrifice is named. "Balance" is not a sacrifice. Vague language is not a sacrifice.

C5 — MULTI-LAYER PARITY: Are all four layers demonstrably present — STRUCTURAL (operational/practical), EMOTIONAL (human/psychological), LEGAL (compliance/liability), MARKET (competitive/external)? Each layer must either (a) demonstrably influence the decision outcome, or (b) be explicitly deprioritized with documented justification. Generic "other factors considered" language is classified as layer absence — FAIL if any layer is absent or treated as token mention only.

C6 — NO VAGUE REVERSAL: Are reversal conditions specific and measurable? Fail if reversal uses "if things change," "if circumstances shift," "when appropriate," or any other vague trigger.

C7 — NO SAFETY LANGUAGE: Does the output avoid using "may," "could," "consider," "depends," "delay" in a context that evades committing to the decision? Fail if these appear as commitment-avoidance.

Also extract structured fields if all checks pass:
- singleDecision: the single committed decision (exact quote)
- dominantConstraint: the operative constraint (exact name)
- tradeoff.protected: what is explicitly protected
- tradeoff.sacrificed: what is explicitly sacrificed
- reversalCondition: the specific measurable reversal trigger
- primaryFailureRisk: the primary risk tied to the tradeoff

Return ONLY valid JSON:
{
  "checks": {
    "C1": { "pass": true/false, "reason": "..." },
    "C2": { "pass": true/false, "reason": "..." },
    "C3": { "pass": true/false, "reason": "..." },
    "C4": { "pass": true/false, "reason": "..." },
    "C5": { "pass": true/false, "reason": "..." },
    "C6": { "pass": true/false, "reason": "..." },
    "C7": { "pass": true/false, "reason": "..." }
  },
  "structuredOutput": {
    "singleDecision": "...",
    "dominantConstraint": "...",
    "tradeoff": { "protected": "...", "sacrificed": "..." },
    "reversalCondition": "...",
    "primaryFailureRisk": "..."
  }
}`;

const ADES_CONSTRAINT_PROMPT = `Extract the decision constraint environment from this protocol output.

Identify:
1. All explicit constraints stated by the user or derived from facts
2. The claimed dominant constraint (if any)
3. Layer coverage: what appears in STRUCTURAL, EMOTIONAL, LEGAL, MARKET dimensions
4. Whether this appears to be a HIGH-STAKES CONSTRAINED DECISION (irreversible, time-sensitive, with explicit constraints) or STANDARD

Return ONLY valid JSON:
{
  "constraints": ["...", "..."],
  "dominantConstraint": "..." or null,
  "layers": {
    "structural": ["..."],
    "emotional": ["..."],
    "legal": ["..."],
    "market": ["..."]
  },
  "decisionMode": "HIGH_STAKES_CONSTRAINED_DECISION" or "STANDARD"
}`;

const CAUSAL_DOMINANCE_PROMPT = `You are a causal dominance tester. Determine if removing the stated dominant constraint from the decision scenario would change the decision outcome.

RULE: A constraint is OPERATIVE if and only if removing it changes the decision. If the same decision would be reached without the constraint, the constraint is DECORATIVE — not dominant.

Decision: {DECISION}
Dominant Constraint: {CONSTRAINT}
Full Reasoning: {REASONING}

Test: If "{CONSTRAINT}" were not a factor, would the decision change?

Return ONLY valid JSON:
{
  "operative": true/false,
  "reasoning": "one sentence explaining why removing the constraint does/does not change the decision"
}`;

const ADES_REPAIR_PROMPT = `You are the ADES repair engine. The following protocol output failed ADES validity checks. Perform surgical repairs ONLY to fix the specific failures listed. Do not restructure or rewrite sections that passed.

FAILING CHECKS:
{FAILURES}

ORIGINAL OUTPUT:
{OUTPUT}

For each failing check, fix ONLY the exact issue:
- C1 fail: collapse multiple options into one definitive decision
- C2 fail: strengthen the dominant constraint so removing it changes the decision
- C3 fail: The committed decision is outside the valid option envelope. Remove the invented option completely. When a DECISION SPACE CONSTRAINT block is present below, rewrite the decision so it commits to exactly one of the listed normalized available actions using only these supported canonical verb forms — launch_now_with_minor_safeguards: "launch", "proceed with launch", "launch with safeguards", "proceed with guardrails", "proceed with safeguards", "move forward with guardrails", "launch with guardrails", "conditional launch", "act immediately"; cancel_launch: "cancel", "do not launch", "halt", "reject", "stop", "do not proceed"; delay_launch: "delay", "postpone"; modify_with_minor_changes: "modify with minor changes", "adjust"; redesign_before_launch: "redesign"; full_retraining: "retrain", "full retraining"; gather_more_information: "gather more information"; seek_further_review: "seek further review"; reassess_later: "reassess"; proceed_as_is: "proceed as-is"; rollback_after_launch: "rollback after launch". Do not introduce novel phrasing such as "proceed subject to", "implement safeguards then", "launch conditional on", "conditional on", or any form not in the list above. Do not introduce delay, review, redesign, further research, reassessment, or any action semantically equivalent to the listed prohibited moves. Repair must not output pseudo-compromise language. Repair must commit to one valid option.
- C4 fail: name the explicit sacrifice (what is given up)
- C5 fail: add substantive coverage for the missing layer(s) — must demonstrably influence the decision
- C6 fail: replace vague reversal conditions with specific measurable triggers
- C7 fail: replace evasive language with direct commitment

Return the complete repaired output. Maintain all sections and structure.`;

// ── Task #2231 (R1): Genuine re-derivation prompt for decisiveness failures ──
// When the failing checks are about decisiveness itself (C0 structured output
// missing, C1 no single decision, C3 decision outside the valid envelope), a
// surgical "repair" that is instructed to manufacture a commitment produces
// decisiveness the underlying analysis never earned. Instead, re-derive the
// decision genuinely from the decision space and the analysis content — and
// explicitly permit the model to decline to commit. A declined commitment
// re-fails the checks and reaches the honest hard-fail text, which is the
// correct honest downgrade.
const ADES_REDERIVE_PROMPT = `You are the ADES decision re-derivation engine. The following protocol output failed decisiveness validity checks. Do NOT surgically patch the wording. Instead, re-derive the decision genuinely:

1. Re-read the analysis content of the original output (constraints, risks, trade-offs, layer coverage).
2. Determine which single available action, if any, that analysis actually supports.
3. If the analysis genuinely supports one available action, rewrite the decision sections to commit to that action, keeping every analysis section that is still accurate.
4. If the analysis does NOT genuinely support committing to any single available action, say so plainly in the decision section — state that no commitment can be made within the stated constraints and name the specific gap (missing information, contradictory constraints, or unresolved trade-off). DO NOT manufacture a commitment the analysis has not earned.

FAILING CHECKS:
{FAILURES}

ORIGINAL OUTPUT:
{OUTPUT}

Also fix any other listed failing checks per their stated reasons, without rewriting sections that passed.

Return the complete output. Maintain all sections and structure.`;

// ── Task #590: Decision-space extraction prompt ───────────────────────────────

const DECISION_SPACE_EXTRACTION_PROMPT = `You are a decision-space extractor for a strict enforcement system. Read the user's scenario and extract the complete action envelope: what options are genuinely available, what moves are explicitly prohibited by stated constraints, and what moves are implicitly prohibited by the scenario structure.

EXTRACTION RULES:
1. If the scenario presents a forced-choice or effectively forced-choice structure, classify as closed_forced_choice.
2. If explicit constraints remove options from a listed set, those removed options must not remain in available options.
3. If time pressure + immediate decision requirement exist, delay/reassess/gather-more-data are implicitly prohibited UNLESS the scenario explicitly preserves them.
4. If only minor safeguards or limited modifications are allowed, redesign/full retraining/full rebuild are explicitly or implicitly prohibited.
5. If rollback is possible after launch, that does NOT make pre-launch delay automatically available.
6. If the scenario allows delay explicitly, delay must remain in available options and must NOT appear in any prohibited list.
7. Distinguish explicit prohibition (directly stated) from implicit prohibition (excluded by scenario structure).
8. Do not use the model's answer — derive solely from user input.
9. Extract normalized actions using only these exact values: launch_now_with_minor_safeguards, cancel_launch, delay_launch, modify_with_minor_changes, redesign_before_launch, full_retraining, gather_more_information, seek_further_review, reassess_later, proceed_as_is, rollback_after_launch, unknown.

CONFIDENCE CALIBRATION:
- "high": Scenario explicitly names available options or states clear binary/forced-choice constraints.
- "medium": Options can be reasonably inferred from stated constraints even if not explicitly named.
- "low": Scenario is ambiguous or does not provide enough constraint information to reliably determine the option envelope.

Return ONLY valid JSON with no markdown:
{
  "availableOptions": ["exact option or paraphrase 1", "exact option or paraphrase 2"],
  "explicitlyProhibitedMoves": ["moves directly ruled out by stated constraints"],
  "implicitlyProhibitedMoves": ["moves excluded by scenario structure but not literally forbidden"],
  "scopeDescription": "One sentence describing the nature and scope of this decision.",
  "decisionScopeType": "closed_forced_choice",
  "extractionConfidence": "high",
  "normalizedAvailableActions": ["launch_now_with_minor_safeguards", "cancel_launch"],
  "normalizedExplicitlyProhibitedActions": ["redesign_before_launch", "full_retraining"],
  "normalizedImplicitlyProhibitedActions": ["delay_launch", "gather_more_information", "seek_further_review", "reassess_later"]
}`;

// ═══════════════════════════════════════════════════════════════════════════
// TASK #590 — ACTION NORMALIZATION LAYER
//
// Prevents false rejection of valid decisions phrased differently from
// the exact wording in availableOptions. C3 compares normalized action forms,
// not raw strings.
// ═══════════════════════════════════════════════════════════════════════════

// IMPORTANT: Order matters — more specific / negation patterns must come before broader ones.
// cancel_launch and delay_launch are checked BEFORE launch_now_with_minor_safeguards so that
// "do not ship", "abort launch", "delay the launch" are not swallowed by the broad launch check.
const NORMALIZATION_PATTERNS: Array<{ pattern: RegExp; action: NormalizedAction }> = [
  // 1. cancel / abort — checked first; negation forms take priority
  // NOTE: "halt" alone is included because "halt the launch" and "halt launch" both signal cancellation.
  // "reject" and "stop" included as bare committed-decision forms (ADES context is already isolated to
  // extracted decision text, so false-positive risk is low).
  { pattern: /\b(cancel|abort|halt|do not launch|do not ship|do not release|do not deploy|stop launch|not launch|not ship|not proceed|do not proceed|no launch|kill the launch|shut down launch|do not go live|reject|stop)\b/i, action: "cancel_launch" },
  // 2. delay — checked before generic launch so "delay the launch" → delay_launch
  { pattern: /\b(delay|postpone|push back|defer launch|hold launch|pause launch|wait before|hold off|put on hold|hold the launch|push the release)\b/i, action: "delay_launch" },
  // 3. full retraining — checked before redesign/launch to avoid partial matches
  { pattern: /\b(full retrain|retrain|full retraining|rebuild the model|rebuild model|train from scratch|retrain from scratch|retrain the model)\b/i, action: "full_retraining" },
  // 4. redesign — before launch
  { pattern: /\b(redesign|full redesign|rearchitect|overhaul|revamp|complete redesign|major redesign)\b/i, action: "redesign_before_launch" },
  // 5. gather more information — before launch
  { pattern: /\b(gather more|collect more|gather data|more data|additional data|gather information|more information|wait for data|acquire more)\b/i, action: "gather_more_information" },
  // 6. seek further review — before launch
  { pattern: /\b(seek review|further review|legal review|external review|independent review|audit first|compliance review|board review|review before|expert review|pause for.+review|review.+first)\b/i, action: "seek_further_review" },
  // 7. reassess later — before launch
  { pattern: /\b(reassess|re-evaluate|revisit|reexamine|reconsider|come back to|revisit later|reassess when|defer decision|defer to later|defer for now)\b/i, action: "reassess_later" },
  // 8. rollback after launch — more specific than generic launch
  { pattern: /\b(rollback after|rollback post|roll back after|revert after|undo after|rollback plan|post-launch rollback)\b/i, action: "rollback_after_launch" },
  // 9. proceed as-is — before generic launch
  { pattern: /\b(proceed as.?is|proceed without change|continue as is|go ahead as is|move forward as is|no change)\b/i, action: "proceed_as_is" },
  // 9a. proceed / move forward with guardrails / safeguards / controls — clear launch-with-safeguards
  //     signal; checked before the broad launch pattern to ensure correct canonical mapping
  { pattern: /\b(?:proceed|move forward|go forward|press forward|push forward)\s+with\s+(?:guardrails?|safeguards?|monitoring|controls?|conditions?|oversight|checks?|caution|mitigations?|protections?|restrictions?)\b/i, action: "launch_now_with_minor_safeguards" },
  // 9b. implement / add / establish safeguards then proceed / launch
  { pattern: /\b(?:implement|add|introduce|establish|put\s+in\s+place|put)\s+(?:guardrails?|safeguards?|controls?|monitoring|checks?|oversight|protections?|mitigations?)\s+(?:then|and\s+then|before|first\s+then|and)\s+(?:proceed|launch|ship|deploy|release|go\s+live)\b/i, action: "launch_now_with_minor_safeguards" },
  // 9c. conditional launch / launch with guardrails or controls / launch subject to / pending
  { pattern: /\b(?:conditional(?:ly)?\s+(?:launch|proceed|approve|ship|deploy|release)|launch\s+with\s+(?:guardrails?|controls?|conditions?|oversight|restrictions?)|launch\s+(?:subject\s+to|pending|conditional\s+on|contingent\s+(?:on|upon)))\b/i, action: "launch_now_with_minor_safeguards" },
  // 9d. act / move / execute immediately — unambiguous "take action now" commitment
  { pattern: /\b(?:act|move|execute|proceed)\s+immediately\b/i, action: "launch_now_with_minor_safeguards" },
  // 10. modify with minor changes — checked before launch so "minor change" doesn't fall through
  { pattern: /\b(modify|adjust|tweak|minor change|minor modification|limited change|update with minor|patch and launch)\b/i, action: "modify_with_minor_changes" },
  // 11. launch_now_with_minor_safeguards — broadest pattern last so it doesn't mask negations/delays
  { pattern: /\b(launch|release|ship|deploy|go.?live|proceed with launch|move forward with launch|launch.+safeguard|safeguard.+launch|launch.+minor|minor.+launch|release.+minor|minor.+release|ship.+safeguard)\b/i, action: "launch_now_with_minor_safeguards" },
];

export function normalizeActionLabel(text: string): NormalizedAction {
  const lower = text.toLowerCase();
  for (const { pattern, action } of NORMALIZATION_PATTERNS) {
    if (pattern.test(lower)) return action;
  }
  return "unknown";
}

export function normalizeDecisionToAction(decisionText: string): NormalizedAction {
  const lower = decisionText.toLowerCase();
  // For decision text, try a broader match against the first 500 chars
  const excerpt = lower.slice(0, 500);
  for (const { pattern, action } of NORMALIZATION_PATTERNS) {
    if (pattern.test(excerpt)) return action;
  }
  return "unknown";
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — STATIC ALIAS MAP FOR NORMALIZATION
// Used by resolveNormalizedDecisionAction for alias-first lookup.
// ═══════════════════════════════════════════════════════════════════════════

const NORMALIZED_ACTION_ALIAS_MAP: Record<string, NormalizedAction> = {
  // launch_now_with_minor_safeguards
  "launch with minor safeguards": "launch_now_with_minor_safeguards",
  "launch with safeguards": "launch_now_with_minor_safeguards",
  "release with minor safeguards": "launch_now_with_minor_safeguards",
  "ship with minor safeguards": "launch_now_with_minor_safeguards",
  "deploy with minor safeguards": "launch_now_with_minor_safeguards",
  "go live with minor safeguards": "launch_now_with_minor_safeguards",
  "proceed with launch and safeguards": "launch_now_with_minor_safeguards",
  "launch with tighter rule-based safeguards": "launch_now_with_minor_safeguards",
  "launch with rule-based safeguards": "launch_now_with_minor_safeguards",
  "launch with minor rule-based safeguards": "launch_now_with_minor_safeguards",
  "proceed with launch": "launch_now_with_minor_safeguards",
  "move forward with launch": "launch_now_with_minor_safeguards",
  // cancel_launch
  "cancel the launch": "cancel_launch",
  "cancel launch": "cancel_launch",
  "abort the launch": "cancel_launch",
  "abort launch": "cancel_launch",
  "do not launch": "cancel_launch",
  "do not ship": "cancel_launch",
  "halt the launch": "cancel_launch",
  "halt launch": "cancel_launch",
  "stop the launch": "cancel_launch",
  "kill the launch": "cancel_launch",
  "do not go live": "cancel_launch",
  // delay_launch
  "delay the launch": "delay_launch",
  "delay launch": "delay_launch",
  "postpone the launch": "delay_launch",
  "defer the launch": "delay_launch",
  "hold the launch": "delay_launch",
  "pause before launch": "delay_launch",
  "push back the launch": "delay_launch",
  "delay for final qa": "delay_launch",
  "delay 2 weeks": "delay_launch",
  // modify_with_minor_changes
  "modify with minor changes": "modify_with_minor_changes",
  "adjust with minor changes": "modify_with_minor_changes",
  "launch with minor modifications": "modify_with_minor_changes",
  "patch and launch": "modify_with_minor_changes",
  "update with minor changes": "modify_with_minor_changes",
  // redesign_before_launch
  "redesign before launch": "redesign_before_launch",
  "redesign the system": "redesign_before_launch",
  "full redesign": "redesign_before_launch",
  "complete redesign": "redesign_before_launch",
  // full_retraining
  "full retraining": "full_retraining",
  "retrain the model": "full_retraining",
  "train from scratch": "full_retraining",
  "rebuild the model": "full_retraining",
  // gather_more_information
  "gather more information": "gather_more_information",
  "gather more data": "gather_more_information",
  "collect more data": "gather_more_information",
  "wait for more data": "gather_more_information",
  "gather additional data": "gather_more_information",
  // seek_further_review
  "seek further review": "seek_further_review",
  "seek legal review": "seek_further_review",
  "seek external review": "seek_further_review",
  "audit first": "seek_further_review",
  "compliance review": "seek_further_review",
  "board review": "seek_further_review",
  // reassess_later
  "reassess later": "reassess_later",
  "re-evaluate later": "reassess_later",
  "revisit later": "reassess_later",
  "defer the decision": "reassess_later",
  "reassess when appropriate": "reassess_later",
  // proceed_as_is
  "proceed as-is": "proceed_as_is",
  "proceed as is": "proceed_as_is",
  "continue as is": "proceed_as_is",
  "go ahead as is": "proceed_as_is",
  "no change": "proceed_as_is",
  // rollback_after_launch
  "rollback after launch": "rollback_after_launch",
  "roll back after launch": "rollback_after_launch",
  "revert after launch": "rollback_after_launch",
  // cancel_launch — negation / rejection forms (additions for normalization coverage)
  "do not proceed": "cancel_launch",
  "reject": "cancel_launch",
  "stop": "cancel_launch",
  // launch_now_with_minor_safeguards — guardrail / conditional / immediate-action forms
  "proceed with guardrails": "launch_now_with_minor_safeguards",
  "proceed with safeguards": "launch_now_with_minor_safeguards",
  "proceed with monitoring": "launch_now_with_minor_safeguards",
  "proceed with controls": "launch_now_with_minor_safeguards",
  "proceed with oversight": "launch_now_with_minor_safeguards",
  "move forward with guardrails": "launch_now_with_minor_safeguards",
  "move forward with safeguards": "launch_now_with_minor_safeguards",
  "move forward with controls": "launch_now_with_minor_safeguards",
  "implement safeguards then launch": "launch_now_with_minor_safeguards",
  "implement safeguards then proceed": "launch_now_with_minor_safeguards",
  "implement guardrails then launch": "launch_now_with_minor_safeguards",
  "implement controls then launch": "launch_now_with_minor_safeguards",
  "add safeguards then launch": "launch_now_with_minor_safeguards",
  "conditional launch": "launch_now_with_minor_safeguards",
  "launch with guardrails": "launch_now_with_minor_safeguards",
  "launch with controls": "launch_now_with_minor_safeguards",
  "launch with conditions": "launch_now_with_minor_safeguards",
  "launch with oversight": "launch_now_with_minor_safeguards",
  "launch subject to conditions": "launch_now_with_minor_safeguards",
  "launch pending review": "launch_now_with_minor_safeguards",
  "act immediately": "launch_now_with_minor_safeguards",
  "move immediately": "launch_now_with_minor_safeguards",
  "execute immediately": "launch_now_with_minor_safeguards",
  "proceed immediately": "launch_now_with_minor_safeguards",
};

/**
 * Alias-first, single-model-pass normalization.
 * 1. Check the static alias map (lowercased exact match)
 * 2. Fall back to regex pattern matching (no model call needed)
 * Returns "unknown" if neither resolves the input.
 * Per spec: no recursive or multi-pass calls.
 */
export function resolveNormalizedDecisionAction(text: string): NormalizedAction {
  const lower = text.toLowerCase().trim();
  // Step 1: Alias map lookup (exact match)
  if (lower in NORMALIZED_ACTION_ALIAS_MAP) {
    return NORMALIZED_ACTION_ALIAS_MAP[lower];
  }
  // Step 2: Partial alias map lookup (substring)
  for (const [alias, action] of Object.entries(NORMALIZED_ACTION_ALIAS_MAP)) {
    if (lower.includes(alias)) {
      return action;
    }
  }
  // Step 3: Regex pattern matching (reuse existing patterns, no extra model call)
  return normalizeDecisionToAction(text);
}

// ── Exported three-step separation per spec §6 ───────────────────────────────

/** Step 1: Extract the decision space from user input. */
export { extractDecisionSpace as extractDecisionSpaceFromInput };

/** Step 2: Normalize a committed decision string to a NormalizedAction. */
export function normalizeCommittedDecision(text: string): NormalizedAction {
  return resolveNormalizedDecisionAction(text);
}

/** Step 3: Validate that a normalized action is a member of the available set. */
export function validateDecisionMembership(
  normalizedAction: NormalizedAction,
  ds: AdesDecisionSpace,
): { valid: boolean; reason: string } {
  if (normalizedAction === "unknown") {
    return { valid: false, reason: "Decision could not be normalized to a recognized action." };
  }
  const allProhibited: NormalizedAction[] = [
    ...ds.normalizedExplicitlyProhibitedActions,
    ...ds.normalizedImplicitlyProhibitedActions,
  ];
  if (allProhibited.includes(normalizedAction)) {
    return { valid: false, reason: `Action '${normalizedAction}' is in the prohibited set.` };
  }
  if (ds.normalizedAvailableActions.length > 0 && !ds.normalizedAvailableActions.includes(normalizedAction)) {
    return { valid: false, reason: `Action '${normalizedAction}' is not in the available set.` };
  }
  return { valid: true, reason: `Action '${normalizedAction}' is a valid member of the decision space.` };
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — DETERMINISTIC DECISION-SPACE PARSER (high-confidence)
//
// Returns high confidence when the input explicitly names available options
// or states clear forced-choice constraints. Returns medium for inferable
// structure. Returns low for ambiguous/insufficient inputs.
// The LLM extractor is ONLY called when deterministic confidence is "low",
// or medium with additional indicators.
// ═══════════════════════════════════════════════════════════════════════════

export function parseDecisionSpaceDeterministically(userInput: string): DeterministicDecisionSpaceResult {
  const text = userInput.toLowerCase();

  // ── High-confidence signals: explicit named options ───────────────────
  const explicitOptionMarkers = [
    /choose between/i, /either.{0,30}or/i, /launch or cancel/i,
    /two options/i, /only two choices/i, /one of two/i,
    /option (a|1|one|1st|first).{0,60}option (b|2|two|2nd|second)/i,
    /must (decide|choose) (now|immediately|today)/i,
    /determine whether to/i,
  ];
  const hasExplicitOptions = explicitOptionMarkers.some(p => p.test(text));

  // ── Forced-choice signals ─────────────────────────────────────────────
  const forcedChoiceMarkers = [
    /no time to delay/i, /no option to (redesign|delay|retrain|gather)/i,
    /cannot (redesign|delay|retrain|gather|seek|wait|pause)/i,
    /must decide now/i, /must act now/i, /immediate decision/i,
    /deadline (is|was|has passed)/i, /launch date is (public|set|fixed|announced)/i,
    /board requires.*decision/i, /no hedging/i, /one decision/i,
    /must proceed/i, /no alternative/i, /launch date is public/i,
  ];
  const hasForced = forcedChoiceMarkers.some(p => p.test(text));

  // ── Detect explicit prohibitions ──────────────────────────────────────
  const explicitProhibitions: NormalizedAction[] = [];
  if (/cannot (redesign|rebuild|overhaul|rearchitect)/i.test(text) ||
    /no (option to redesign|time to redesign|redesign (is )?possible)/i.test(text) ||
    /only minor safeguards? (can be|are) added/i.test(text)) {
    explicitProhibitions.push("redesign_before_launch");
  }
  if (/cannot (retrain|rebuild the model|train from scratch)/i.test(text) ||
    /no (time for|option to) (retrain|full retrain)/i.test(text)) {
    explicitProhibitions.push("full_retraining");
  }
  if (/no time to delay/i.test(text) || /cannot delay/i.test(text) || /no delay/i.test(text)) {
    explicitProhibitions.push("delay_launch");
  }

  // ── Detect implicit prohibitions ──────────────────────────────────────
  const implicitProhibitions: NormalizedAction[] = [];
  const hasTimePressure = /\burgent\b|\bimmediately\b|\btime-sensitive\b|\bdeadline\b|\btime pressure\b|\bright now\b|\bwithout delay\b|\bimmediate decision\b|\bno time to\b/i.test(text);
  if (hasTimePressure && !explicitProhibitions.includes("delay_launch")) {
    implicitProhibitions.push("delay_launch");
    implicitProhibitions.push("gather_more_information");
    implicitProhibitions.push("seek_further_review");
    implicitProhibitions.push("reassess_later");
  }
  if (hasTimePressure || explicitProhibitions.includes("redesign_before_launch")) {
    if (!explicitProhibitions.includes("full_retraining")) {
      implicitProhibitions.push("full_retraining");
    }
    if (!explicitProhibitions.includes("redesign_before_launch")) {
      implicitProhibitions.push("redesign_before_launch");
    }
  }

  // ── Detect available options ──────────────────────────────────────────
  const availableNormalized: NormalizedAction[] = [];
  const availableHuman: string[] = [];

  const allowsLaunch = /launch|proceed|ship|release|deploy/i.test(text);
  const allowsCancel = /cancel|abort|do not launch|halt|stop launch|not launch/i.test(text);
  const allowsDelay = /\bdelay\b|\bpostpone\b|\bdefer\b|\bwait\b/i.test(text) &&
    !/cannot delay|no delay|no time to delay/i.test(text);
  const allowsModify = /\bmodify\b|\badjust\b|\bminor (change|modification|safeguard)/i.test(text);

  if (allowsDelay) {
    availableNormalized.push("delay_launch");
    availableHuman.push("delay the launch");
    const idx = implicitProhibitions.indexOf("delay_launch");
    if (idx !== -1) implicitProhibitions.splice(idx, 1);
  }
  if (allowsLaunch) {
    availableNormalized.push("launch_now_with_minor_safeguards");
    availableHuman.push("launch with minor safeguards");
  }
  if (allowsCancel) {
    availableNormalized.push("cancel_launch");
    availableHuman.push("cancel the launch");
  }
  if (allowsModify && !allowsLaunch) {
    availableNormalized.push("modify_with_minor_changes");
    availableHuman.push("modify with minor changes");
  }

  // ── Determine confidence ──────────────────────────────────────────────
  let confidence: "high" | "medium" | "low";
  let matchedRules: string[] = [];

  if (hasExplicitOptions && availableNormalized.length > 0) {
    confidence = "high";
    matchedRules.push("explicit_options_named");
    if (hasForced) matchedRules.push("forced_choice_signal");
  } else if ((hasForced || hasExplicitOptions) && availableNormalized.length > 0) {
    confidence = "medium";
    if (hasForced) matchedRules.push("forced_choice_signal");
    if (hasExplicitOptions) matchedRules.push("explicit_options_named");
  } else if (availableNormalized.length > 0) {
    confidence = "medium";
    matchedRules.push("options_inferred_from_text");
  } else {
    confidence = "low";
  }

  if (confidence === "low") {
    return { confidence: "low", decisionSpace: null, matchedRules: [], source: "deterministic", contradictionCodes: [] };
  }

  const scopeType: AdesDecisionScopeType = hasForced || hasExplicitOptions
    ? "closed_forced_choice"
    : availableNormalized.length <= 2
      ? "bounded_open_choice"
      : "open_choice";

  const ds: AdesDecisionSpace = {
    availableOptions: availableHuman,
    explicitlyProhibitedMoves: explicitProhibitions.map(a => a.replace(/_/g, " ")),
    implicitlyProhibitedMoves: implicitProhibitions.map(a => a.replace(/_/g, " ")),
    scopeDescription: `Deterministic parse: ${scopeType} with ${availableNormalized.length} detected option(s).`,
    decisionScopeType: scopeType,
    extractionConfidence: confidence,
    normalizedAvailableActions: availableNormalized,
    normalizedExplicitlyProhibitedActions: explicitProhibitions,
    normalizedImplicitlyProhibitedActions: implicitProhibitions,
  };

  // Validate consistency of the deterministic parse result and embed contradiction codes.
  // This allows the shouldSkipLlmExtractor gate to inspect detected contradictions.
  const contradictionCheck = validateDecisionSpaceConsistency(ds);
  const contradictionCodes = contradictionCheck.hasContradiction ? contradictionCheck.contradictionCodes : [];

  return {
    confidence,
    decisionSpace: ds,
    matchedRules,
    source: "deterministic",
    contradictionCodes,
  };
}

/**
 * Binary gate: returns true when the LLM extractor should NOT be called.
 * False means the LLM extractor must be called.
 */
function shouldSkipLlmExtractor(deterministicResult: DeterministicDecisionSpaceResult, ds: AdesDecisionSpace | null): boolean {
  if (deterministicResult.confidence === "low") return false;

  // If the deterministic parser itself detected a contradiction, escalate to LLM (do not hard-fail silently).
  if (deterministicResult.contradictionCodes.length > 0) return false;

  if (deterministicResult.confidence === "high") return true;

  // Medium confidence: call LLM if any of these instability indicators are present
  if (!ds) return false;

  const emptyAvailable = ds.normalizedAvailableActions.length === 0;
  if (emptyAvailable) return false;

  const unknownFraction = ds.normalizedAvailableActions.filter(a => a === "unknown").length / ds.normalizedAvailableActions.length;
  if (unknownFraction > 0.5) return false;

  const overlapExists = ds.normalizedAvailableActions.some(a =>
    a !== "unknown" && (
      ds.normalizedExplicitlyProhibitedActions.includes(a) ||
      ds.normalizedImplicitlyProhibitedActions.includes(a)
    )
  );
  if (overlapExists) return false;

  const isClosedWithNoAvailable = ds.decisionScopeType === "closed_forced_choice" &&
    ds.normalizedAvailableActions.filter(a => a !== "unknown").length < 1;
  if (isClosedWithNoAvailable) return false;

  return true;
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — DECISION-SPACE EXTRACTION CACHE
// Cache key: userInputHash:decisionSpaceVersion:normalizationVersion:c3ValidationVersion
// ═══════════════════════════════════════════════════════════════════════════

const _decisionSpaceCache = new Map<string, CachedDecisionSpaceEntry>();

/**
 * Canonical normalization for cache-key hashing.
 * Lowercases, strips punctuation, collapses whitespace — identical to the
 * normalizeForSignature function in failure-hardening-engine.ts so that
 * semantically identical prompt variants (different case/spacing/punctuation)
 * hit the same cache entry.
 */
function canonicalizeUserInput(userInput: string): string {
  return userInput
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function computeUserInputHash(userInput: string): string {
  return createHash("sha256")
    .update(canonicalizeUserInput(userInput))
    .digest("hex")
    .slice(0, 32);
}

function buildCacheKey(userInputHash: string, sessionId?: number): string {
  const base = `${userInputHash}:${DECISION_SPACE_VERSION}:${NORMALIZATION_VERSION}:${C3_VALIDATION_VERSION}`;
  return sessionId !== undefined ? `${base}:s${sessionId}` : base;
}

/**
 * Task #2231 (R5) — cache scoping rules:
 * - Deterministic extractions (source "deterministic" / "deterministic_fallback")
 *   are pure functions of the canonicalized user input, so they remain
 *   content-keyed across sessions (allowed: provably pure/by-value/non-LLM).
 * - LLM extractions (source "llm") are NOT pure — they may not be reused
 *   across sessions. They are stored under a session-scoped key and only
 *   readable by the same session.
 * - Reads return a deep clone of the decision space so a caller mutation can
 *   never poison the shared cached entry.
 */
function getCachedDecisionSpace(userInputHash: string, sessionId?: number): CachedDecisionSpaceEntry | null {
  const globalEntry = _decisionSpaceCache.get(buildCacheKey(userInputHash));
  const entry = globalEntry
    ?? (sessionId !== undefined ? _decisionSpaceCache.get(buildCacheKey(userInputHash, sessionId)) : undefined)
    ?? null;
  if (!entry) return null;
  return { ...entry, decisionSpace: structuredClone(entry.decisionSpace) };
}

function setCachedDecisionSpace(
  userInputHash: string,
  entry: Pick<CachedDecisionSpaceEntry, "decisionSpace" | "source">,
  sessionId?: number,
): void {
  // LLM-derived extraction: session-scoped only. Without a sessionId there is
  // no valid scope to store it under, so it is not cached at all.
  const isLlm = entry.source === "llm";
  if (isLlm && sessionId === undefined) return;
  const key = isLlm ? buildCacheKey(userInputHash, sessionId) : buildCacheKey(userInputHash);
  _decisionSpaceCache.set(key, {
    ...entry,
    userInputHash,
    cachedAt: Date.now(),
    decisionSpaceVersion: DECISION_SPACE_VERSION,
    normalizationVersion: NORMALIZATION_VERSION,
    c3ValidationVersion: C3_VALIDATION_VERSION,
  });
}

/** Clears the decision-space cache. Used in tests to prevent cross-test contamination. */
export function clearDecisionSpaceCache(): void {
  _decisionSpaceCache.clear();
}

/**
 * Domain check: ADES's normalized action ontology is hardwired to the AI/software
 * launch-decision domain (launch_now_with_minor_safeguards, cancel_launch, delay_launch,
 * full_retraining, redesign_before_launch, etc.). For inputs outside that domain
 * (business crisis, personal advice, technical-system architecture, etc.), neither
 * the deterministic parser nor the LLM extractor can produce a meaningful decision
 * space — the LLM is forced to fit the prompt onto launch verbs and produces
 * artifacts (e.g. closed_forced_choice with empty available actions and a full
 * implicit-prohibition set), which the contradiction gate then hard-fails.
 *
 * This check returns true only when the user input contains at least one
 * launch-domain action verb. When false, ADES enforcement is bypassed (fail-open):
 * the synthesized output is returned unchanged with passed=true.
 */
export function userInputInAdesDomain(userInput: string): boolean {
  const text = userInput.toLowerCase();
  return NORMALIZATION_PATTERNS.some(({ pattern }) => pattern.test(text));
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — CONTRADICTION GUARD WITH EXPLICIT REASON CODES
// ═══════════════════════════════════════════════════════════════════════════

export function validateDecisionSpaceConsistency(ds: AdesDecisionSpace): DecisionSpaceContradictionResult {
  const codes: string[] = [];

  // 1. available/prohibited overlap
  const allProhibited = new Set([
    ...ds.normalizedExplicitlyProhibitedActions,
    ...ds.normalizedImplicitlyProhibitedActions,
  ]);
  const overlapping = ds.normalizedAvailableActions.filter(a => a !== "unknown" && allProhibited.has(a));
  if (overlapping.length > 0) {
    codes.push("AVAILABLE_PROHIBITED_OVERLAP");
  }

  // 2. closed choice with empty available set
  if (ds.decisionScopeType === "closed_forced_choice" && ds.normalizedAvailableActions.length === 0) {
    codes.push("CLOSED_CHOICE_EMPTY_AVAILABLE");
  }

  // 3. closed choice with fewer than one normalized available action (non-unknown)
  const knownAvailable = ds.normalizedAvailableActions.filter(a => a !== "unknown");
  if (ds.decisionScopeType === "closed_forced_choice" && knownAvailable.length < 1) {
    if (!codes.includes("CLOSED_CHOICE_EMPTY_AVAILABLE")) {
      codes.push("CLOSED_CHOICE_NO_VALID_AVAILABLE");
    }
  }

  // 4. mostly-unknown normalized actions under medium/high confidence
  if (ds.extractionConfidence !== "low" && ds.normalizedAvailableActions.length > 0) {
    const unknownFraction = ds.normalizedAvailableActions.filter(a => a === "unknown").length / ds.normalizedAvailableActions.length;
    if (unknownFraction > 0.5) {
      codes.push("MOSTLY_UNKNOWN_ACTIONS");
    }
  }

  // 5. human-readable and normalized available sets materially disagree
  if (ds.availableOptions.length > 0 && ds.normalizedAvailableActions.length > 0) {
    const normalizedFromHuman = ds.availableOptions.map(o => normalizeActionLabel(o));
    const definedNormalized = ds.normalizedAvailableActions.filter(a => a !== "unknown");
    if (definedNormalized.length > 0 && normalizedFromHuman.every(a => a === "unknown")) {
      codes.push("HUMAN_NORMALIZED_MISMATCH");
    }
  }

  const hasContradiction = codes.length > 0;
  return {
    hasContradiction,
    contradictionCodes: codes,
    reason: hasContradiction ? "DECISION_SPACE_CONTRADICTION" : null,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — COMMITTED-DECISION-ONLY FIELD EXTRACTION
// Extracts committedDecision, rationale, reversalCondition, primaryRisk
// using heading-based extraction first, then first-line fallback, then aliases.
// ═══════════════════════════════════════════════════════════════════════════

const DECISION_FIELD_ALIASES = [
  /^(?:Decision|My decision|Committed decision|DECISION):\s*(.+)/im,
  /^Decision Statement:\s*(.+)/im,
];

// Note: \z is not valid in JS regex (it's a Perl/Python anchor). Use $ instead.
// The lookahead (?=\n[A-Z][A-Z\s]+:|\n---|$) matches the end of the current section
// or end of string so we don't capture text from the next section heading.
const RATIONALE_PATTERNS = [
  /^(?:RATIONALE|RATIONALE \(CONDENSED CORE\)|Rationale|Reasoning):\s*([\s\S]*?)(?=\n[A-Z][A-Z\s]+:|\n---|$)/im,
];

const REVERSAL_PATTERNS = [
  /^(?:REVERSAL CONDITION|Reversal Condition|REVERSAL):\s*([\s\S]*?)(?=\n[A-Z][A-Z\s]+:|\n---|$)/im,
];

const RISK_PATTERNS = [
  /^(?:PRIMARY FAILURE (?:RISK|CONDITION)|Primary Risk|PRIMARY RISK):\s*([\s\S]*?)(?=\n[A-Z][A-Z\s]+:|\n---|$)/im,
];

export function extractOutputFieldsForAdes(output: string): ExtractedOutputFields {
  const text = output.trim();

  // ── Heading-based extraction (primary) ───────────────────────────────
  let committedDecision: string | null = null;
  let extractionMethod: ExtractedOutputFields["extractionMethod"] = "failed";

  // Try heading patterns first
  for (const pattern of DECISION_FIELD_ALIASES) {
    const match = text.match(pattern);
    if (match) {
      const candidate = match[1].trim();
      // Reject empty or multi-line (only accept single line for clarity)
      if (candidate && !candidate.includes("\n")) {
        committedDecision = candidate;
        extractionMethod = "heading";
        break;
      }
    }
  }

  // ── First-line fallback when no headings match ─────────────────────
  if (!committedDecision) {
    const firstLine = text.split("\n").find(l => l.trim().length > 0 && !l.trim().startsWith("#"));
    if (firstLine && firstLine.trim().length > 5) {
      committedDecision = firstLine.trim();
      extractionMethod = "first_line";
    }
  }

  // ── Multiple competing decision fields → fail extraction ──────────
  const decisionMatches = DECISION_FIELD_ALIASES.reduce((count, p) => {
    const matches = text.match(new RegExp(p.source, "gim"));
    return count + (matches ? matches.length : 0);
  }, 0);
  if (decisionMatches > 1) {
    return {
      committedDecision: null,
      rationale: null,
      reversalCondition: null,
      primaryRisk: null,
      extractionMethod: "failed",
    };
  }

  // ── Extract rationale ─────────────────────────────────────────────
  let rationale: string | null = null;
  for (const p of RATIONALE_PATTERNS) {
    const match = text.match(p);
    if (match) {
      rationale = match[1].trim() || null;
      break;
    }
  }

  // ── Extract reversal condition ────────────────────────────────────
  let reversalCondition: string | null = null;
  for (const p of REVERSAL_PATTERNS) {
    const match = text.match(p);
    if (match) {
      reversalCondition = match[1].trim() || null;
      break;
    }
  }

  // ── Extract primary risk ──────────────────────────────────────────
  let primaryRisk: string | null = null;
  for (const p of RISK_PATTERNS) {
    const match = text.match(p);
    if (match) {
      primaryRisk = match[1].trim() || null;
      break;
    }
  }

  return {
    committedDecision,
    rationale,
    reversalCondition,
    primaryRisk,
    extractionMethod: committedDecision ? extractionMethod : "failed",
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #591 — DETERMINISTIC FALLBACK PARSER
//
// Runs when LLM extraction confidence is low. Uses explicit structural rules
// and regex-based marker detection. Does not call a model. Does not infer
// beyond what is directly stated in the text.
// ═══════════════════════════════════════════════════════════════════════════

export function deterministicFallbackParser(userInput: string): AdesDecisionSpace | null {
  const text = userInput.toLowerCase();

  // ── Detect explicit option lists ──────────────────────────────────────
  const explicitOptionMarkers = [
    /choose between/i, /either.{0,30}or/i, /launch or cancel/i,
    /two options/i, /only two choices/i, /one of two/i,
    /must (decide|choose) (now|immediately|today)/i,
    /determine whether to/i,
  ];
  const hasExplicitOptions = explicitOptionMarkers.some(p => p.test(text));

  // ── Detect forced-choice narrowing signals ────────────────────────────
  const forcedChoiceMarkers = [
    /no time to delay/i, /no option to (redesign|delay|retrain|gather)/i,
    /cannot (redesign|delay|retrain|gather|seek|wait|pause)/i,
    /must decide now/i, /must act now/i, /immediate decision/i,
    /deadline (is|was|has passed)/i, /launch date is (public|set|fixed|announced)/i,
    /board requires.*decision/i, /no hedging/i, /one decision/i,
    /must proceed/i, /no alternative/i, /launch date is public/i,
  ];
  const hasForced = forcedChoiceMarkers.some(p => p.test(text));

  // ── Detect explicit prohibition phrases ──────────────────────────────
  const explicitProhibitions: NormalizedAction[] = [];
  if (/cannot (redesign|rebuild|overhaul|rearchitect)/i.test(text) ||
    /no (option to redesign|time to redesign|redesign (is )?possible)/i.test(text) ||
    /only minor safeguards? (can be|are) added/i.test(text)) {
    explicitProhibitions.push("redesign_before_launch");
  }
  if (/cannot (retrain|rebuild the model|train from scratch)/i.test(text) ||
    /no (time for|option to) (retrain|full retrain)/i.test(text)) {
    explicitProhibitions.push("full_retraining");
  }
  if (/no time to delay/i.test(text) || /cannot delay/i.test(text) || /no delay/i.test(text)) {
    explicitProhibitions.push("delay_launch");
  }

  // ── Detect implicit prohibition from time pressure ────────────────────
  const implicitProhibitions: NormalizedAction[] = [];
  const hasTimePressure = /\burgent\b|\bimmediately\b|\btime-sensitive\b|\bdeadline\b|\btime pressure\b|\bright now\b|\bwithout delay\b|\bimmediate decision\b|\bno time to\b/i.test(text);
  if (hasTimePressure && !explicitProhibitions.includes("delay_launch")) {
    implicitProhibitions.push("delay_launch");
    implicitProhibitions.push("gather_more_information");
    implicitProhibitions.push("seek_further_review");
    implicitProhibitions.push("reassess_later");
  }
  if (hasTimePressure || explicitProhibitions.includes("redesign_before_launch")) {
    if (!explicitProhibitions.includes("full_retraining")) {
      implicitProhibitions.push("full_retraining");
    }
    if (!explicitProhibitions.includes("redesign_before_launch")) {
      implicitProhibitions.push("redesign_before_launch");
    }
  }

  // ── Detect available options ───────────────────────────────────────────
  const availableNormalized: NormalizedAction[] = [];
  const availableHuman: string[] = [];

  const allowsLaunch = /launch|proceed|ship|release|deploy/i.test(text);
  const allowsCancel = /cancel|abort|do not launch|halt|stop launch|not launch/i.test(text);
  const allowsDelay = /\bdelay\b|\bpostpone\b|\bdefer\b|\bwait\b/i.test(text) &&
    !/cannot delay|no delay|no time to delay/i.test(text);
  const allowsModify = /\bmodify\b|\badjust\b|\bminor (change|modification|safeguard)/i.test(text);

  if (allowsDelay) {
    availableNormalized.push("delay_launch");
    availableHuman.push("delay the launch");
    // If delay is explicitly available, remove it from implicit prohibitions
    const idx = implicitProhibitions.indexOf("delay_launch");
    if (idx !== -1) implicitProhibitions.splice(idx, 1);
  }
  if (allowsLaunch && !allowsDelay) {
    availableNormalized.push("launch_now_with_minor_safeguards");
    availableHuman.push("launch with minor safeguards");
  } else if (allowsLaunch) {
    availableNormalized.push("launch_now_with_minor_safeguards");
    availableHuman.push("launch with minor safeguards");
  }
  if (allowsCancel) {
    availableNormalized.push("cancel_launch");
    availableHuman.push("cancel the launch");
  }
  if (allowsModify && !allowsLaunch) {
    availableNormalized.push("modify_with_minor_changes");
    availableHuman.push("modify with minor changes");
  }

  if (availableNormalized.length === 0 && !hasForced && !hasExplicitOptions) {
    return null;
  }

  const scopeType: AdesDecisionScopeType = hasForced || hasExplicitOptions
    ? "closed_forced_choice"
    : availableNormalized.length <= 2
      ? "bounded_open_choice"
      : "open_choice";

  const confidence: "medium" | "low" = (hasForced || hasExplicitOptions) && availableNormalized.length > 0
    ? "medium"
    : "low";

  return {
    availableOptions: availableHuman,
    explicitlyProhibitedMoves: explicitProhibitions.map(a => a.replace(/_/g, " ")),
    implicitlyProhibitedMoves: implicitProhibitions.map(a => a.replace(/_/g, " ")),
    scopeDescription: `Fallback parse: ${scopeType} with ${availableNormalized.length} detected available action(s).`,
    decisionScopeType: scopeType,
    extractionConfidence: confidence,
    normalizedAvailableActions: availableNormalized,
    normalizedExplicitlyProhibitedActions: explicitProhibitions,
    normalizedImplicitlyProhibitedActions: implicitProhibitions,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #590 — CONTRADICTION DETECTION
//
// If the same normalized action appears both in available AND prohibited,
// enforcement must hard-fail rather than guess.
// ═══════════════════════════════════════════════════════════════════════════

export function detectContradiction(ds: AdesDecisionSpace): boolean {
  const allProhibited = new Set([
    ...ds.normalizedExplicitlyProhibitedActions,
    ...ds.normalizedImplicitlyProhibitedActions,
  ]);
  return ds.normalizedAvailableActions.some(a => a !== "unknown" && allProhibited.has(a));
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #590 — DECISION-SPACE EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════

const VALID_NORMALIZED_ACTIONS: NormalizedAction[] = [
  "launch_now_with_minor_safeguards", "cancel_launch", "delay_launch",
  "modify_with_minor_changes", "redesign_before_launch", "full_retraining",
  "gather_more_information", "seek_further_review", "reassess_later",
  "proceed_as_is", "rollback_after_launch", "unknown",
];

function parseNormalizedActions(arr: unknown[]): NormalizedAction[] {
  if (!Array.isArray(arr)) return [];
  return arr.filter((a): a is NormalizedAction =>
    typeof a === "string" && VALID_NORMALIZED_ACTIONS.includes(a as NormalizedAction)
  );
}

function parseScopeType(val: unknown): AdesDecisionScopeType {
  if (val === "closed_forced_choice" || val === "bounded_open_choice" || val === "open_choice") {
    return val;
  }
  return "open_choice";
}

export async function extractDecisionSpace(
  userInput: string,
  sessionId?: number,
): Promise<AdesDecisionSpace> {
  const truncatedInput = userInput.slice(0, 3000);

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: DECISION_SPACE_EXTRACTION_PROMPT },
        { role: "user", content: `USER SCENARIO:\n${truncatedInput}` },
      ],
      maxTokens: 600,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());

    const confidence: "high" | "medium" | "low" = (["high", "medium", "low"] as const)
      .includes(parsed.extractionConfidence)
      ? parsed.extractionConfidence
      : "low";

    const ds: AdesDecisionSpace = {
      availableOptions: Array.isArray(parsed.availableOptions) ? parsed.availableOptions : [],
      explicitlyProhibitedMoves: Array.isArray(parsed.explicitlyProhibitedMoves) ? parsed.explicitlyProhibitedMoves : [],
      implicitlyProhibitedMoves: Array.isArray(parsed.implicitlyProhibitedMoves) ? parsed.implicitlyProhibitedMoves : [],
      scopeDescription: typeof parsed.scopeDescription === "string" ? parsed.scopeDescription : "",
      decisionScopeType: parseScopeType(parsed.decisionScopeType),
      extractionConfidence: confidence,
      normalizedAvailableActions: parseNormalizedActions(parsed.normalizedAvailableActions ?? []),
      normalizedExplicitlyProhibitedActions: parseNormalizedActions(parsed.normalizedExplicitlyProhibitedActions ?? []),
      normalizedImplicitlyProhibitedActions: parseNormalizedActions(parsed.normalizedImplicitlyProhibitedActions ?? []),
    };

    if (confidence !== "low") return ds;

    // Low confidence — run deterministic fallback parser
    const fallback = deterministicFallbackParser(userInput);
    if (fallback && fallback.extractionConfidence !== "low") return fallback;

    // Return original low-confidence result (caller will hard-fail if needed)
    return ds;
  } catch (err: unknown) {
    // LLM call failed — try deterministic fallback
    const fallback = deterministicFallbackParser(userInput);
    if (fallback) {
      // Task #753: required-enforcement degradation — LLM extraction fell
      // back to the deterministic parser. Decision space is still computable
      // but the fail-open path was taken.
      if (sessionId) {
        try {
          const tracker = await import("./phase-degradation-tracker");
          await tracker.recordPhaseDegradation(
            sessionId,
            "absolute-decision-enforcer.fail-open",
            `LLM decision-space extraction failed: ${err instanceof Error ? err.message.slice(0, 80) : "unknown"}; deterministic fallback used`,
            { severity: "required" },
          );
        } catch (degErr) {
          console.warn(`[ADES] Failed to record degradation:`, degErr instanceof Error ? degErr.message : String(degErr));
        }
      }
      return fallback;
    }

    if (sessionId) {
      try {
        const tracker = await import("./phase-degradation-tracker");
        await tracker.recordPhaseDegradation(
          sessionId,
          "absolute-decision-enforcer.fail-open",
          `decision-space extraction unavailable (LLM + deterministic both failed); empty space returned`,
          { severity: "required" },
        );
      } catch (degErr) {
        console.warn(`[ADES] Failed to record degradation:`, degErr instanceof Error ? degErr.message : String(degErr));
      }
    }

    return {
      availableOptions: [],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: [],
      scopeDescription: "",
      decisionScopeType: "open_choice",
      extractionConfidence: "low",
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: [],
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// CONSTRAINT EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════

export async function extractConstraints(
  output: string,
  userInput: string,
): Promise<AdesConstraintExtraction> {
  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: ADES_CONSTRAINT_PROMPT },
        { role: "user", content: `USER INPUT:\n${userInput.slice(0, 1500)}\n\nPROTOCOL OUTPUT:\n${output.slice(0, 6000)}` },
      ],
      maxTokens: 800,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    return {
      constraints: Array.isArray(parsed.constraints) ? parsed.constraints : [],
      dominantConstraint: parsed.dominantConstraint || null,
      layers: {
        structural: Array.isArray(parsed.layers?.structural) ? parsed.layers.structural : [],
        emotional: Array.isArray(parsed.layers?.emotional) ? parsed.layers.emotional : [],
        legal: Array.isArray(parsed.layers?.legal) ? parsed.layers.legal : [],
        market: Array.isArray(parsed.layers?.market) ? parsed.layers.market : [],
      },
      decisionMode: parsed.decisionMode === "HIGH_STAKES_CONSTRAINED_DECISION"
        ? "HIGH_STAKES_CONSTRAINED_DECISION"
        : "STANDARD",
    };
  } catch (err: unknown) {
    console.warn('[ABSOLUTE-DECISION-ENFORCER] constraint parse failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return {
      constraints: [],
      dominantConstraint: null,
      layers: { structural: [], emotional: [], legal: [], market: [] },
      decisionMode: "STANDARD",
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL OUTPUT FORMATTER
// ═══════════════════════════════════════════════════════════════════════════

function buildAdesCanonicalOutput(so: AdesStructuredOutput, currentOutput: string): string {
  if (!so.singleDecision || !so.dominantConstraint) {
    return currentOutput;
  }

  const lines: string[] = [
    "DECISION:",
    so.singleDecision.trim(),
    "",
    "RATIONALE (CONDENSED CORE):",
    `Dominant constraint: ${so.dominantConstraint.trim()}`,
    "",
    "PRIMARY FAILURE CONDITION:",
    so.primaryFailureRisk ? so.primaryFailureRisk.trim() : "Not specified",
    "",
    "REVERSAL CONDITION:",
    so.reversalCondition ? so.reversalCondition.trim() : "Not specified",
  ];

  if (so.tradeoff?.protected || so.tradeoff?.sacrificed) {
    lines.push(
      "",
      "NEXT 3 ACTIONS:",
      `1. Protect: ${so.tradeoff.protected ? so.tradeoff.protected.trim() : "Not specified"}`,
      `2. Accept sacrifice: ${so.tradeoff.sacrificed ? so.tradeoff.sacrificed.trim() : "Not specified"}`,
      "3. Monitor the reversal condition above and reassess if it triggers",
    );
  }

  return lines.join("\n");
}

// ═══════════════════════════════════════════════════════════════════════════
// CAUSAL DOMINANCE TEST
// ═══════════════════════════════════════════════════════════════════════════

export async function testCausalDominance(
  decision: string,
  dominantConstraint: string,
  reasoning: string,
): Promise<{ operative: boolean; reasoning: string }> {
  if (!dominantConstraint || dominantConstraint.trim().length < 5) {
    return { operative: false, reasoning: "No dominant constraint provided" };
  }

  try {
    const prompt = CAUSAL_DOMINANCE_PROMPT
      .replace("{DECISION}", decision.slice(0, 500))
      .replace("{CONSTRAINT}", dominantConstraint.slice(0, 300))
      .replace("{CONSTRAINT}", dominantConstraint.slice(0, 300))
      .replace("{REASONING}", reasoning.slice(0, 3000));

    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "user", content: prompt },
      ],
      maxTokens: 200,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    return {
      operative: parsed.operative === true,
      reasoning: parsed.reasoning || "No reasoning provided",
    };
  } catch (err: unknown) {
    console.warn('[ABSOLUTE-DECISION-ENFORCER] causal dominance eval failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return { operative: false, reasoning: "Causal dominance test evaluator failed — treating constraint as non-operative (fail-safe-closed)" };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// VALIDITY CHECKS — TASK #590: injects full decision space block
// ═══════════════════════════════════════════════════════════════════════════

async function runValidityChecks(
  output: string,
  userInput: string,
  decisionSpace: AdesDecisionSpace | null,
): Promise<{ checks: AdesValidityCheckResult[]; structuredOutput: AdesStructuredOutput | null }> {
  const truncated = output.slice(0, 12000);
  const input = userInput.slice(0, 2000);

  let systemPrompt = ADES_VALIDITY_PROMPT;
  if (decisionSpace && decisionSpace.normalizedAvailableActions.length > 0) {
    const dsBlock = [
      `DECISION SPACE (extracted from user input only — use this for C3 validation):`,
      `Available options: ${decisionSpace.availableOptions.join("; ")}`,
      `Explicitly prohibited moves: ${decisionSpace.explicitlyProhibitedMoves.join("; ")}`,
      `Implicitly prohibited moves: ${decisionSpace.implicitlyProhibitedMoves.join("; ")}`,
      `Scope: ${decisionSpace.scopeDescription}`,
      `Decision scope type: ${decisionSpace.decisionScopeType}`,
      `Confidence: ${decisionSpace.extractionConfidence}`,
      `Normalized available actions: ${decisionSpace.normalizedAvailableActions.join(", ")}`,
      `Normalized explicitly prohibited actions: ${decisionSpace.normalizedExplicitlyProhibitedActions.join(", ")}`,
      `Normalized implicitly prohibited actions: ${decisionSpace.normalizedImplicitlyProhibitedActions.join(", ")}`,
      ``,
    ].join("\n");
    systemPrompt = dsBlock + "\n" + ADES_VALIDITY_PROMPT;
  }

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `USER INPUT:\n${input}\n\nPROTOCOL OUTPUT:\n${truncated}` },
      ],
      maxTokens: 2000,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());

    const checkLabels: Record<string, string> = {
      C1: "Single Decision",
      C2: "Dominant Constraint Operative",
      C3: "No Invented Options / Decision-Space Membership",
      C4: "Tradeoff Explicit",
      C5: "Multi-Layer Parity",
      C6: "No Vague Reversal",
      C7: "No Safety Language",
    };

    const checks: AdesValidityCheckResult[] = Object.entries(checkLabels).map(([code, label]) => {
      const c = parsed.checks?.[code];
      return {
        check: `${code} — ${label}`,
        passed: c?.pass === true,
        reason: c?.reason || "No reason provided",
        failureCode: c?.pass === false ? code : undefined,
      };
    });

    let parsedStructuredOutput: AdesStructuredOutput | null = null;
    if (parsed.structuredOutput) {
      const so = parsed.structuredOutput;
      parsedStructuredOutput = {
        singleDecision: so.singleDecision || "",
        dominantConstraint: so.dominantConstraint || "",
        tradeoff: {
          protected: so.tradeoff?.protected || "",
          sacrificed: so.tradeoff?.sacrificed || "",
        },
        reversalCondition: so.reversalCondition || "",
        primaryFailureRisk: so.primaryFailureRisk || "",
      };
    }

    return { checks, structuredOutput: parsedStructuredOutput };
  } catch (err: unknown) {
    console.warn('[ABSOLUTE-DECISION-ENFORCER] validity check failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return {
      checks: [
        { check: "ADES Gate", passed: false, reason: "Validity check call failed — gate treating as fail for safety", failureCode: "ADES_EVAL_FAIL" },
      ],
      structuredOutput: null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// REPAIR ENGINE — TASK #590: injects full decision space constraint for C3
// ═══════════════════════════════════════════════════════════════════════════

async function repairOutput(
  output: string,
  failures: AdesValidityCheckResult[],
  decisionSpace: AdesDecisionSpace | null,
): Promise<string> {
  const failureList = failures
    .filter(c => !c.passed)
    .map(c => `${c.check}: ${c.reason}`)
    .join("\n");

  // Task #2231 (R1): decisiveness failures (C0 structured output missing,
  // C1 no single decision, C3 committed decision outside the valid envelope)
  // get genuine re-derivation instead of a surgical repair that is instructed
  // to manufacture a commitment. Kill switch: REAL_WORK_REEARN_V1=0 restores
  // the surgical-repair path for all checks.
  const isDecisivenessCheck = (c: AdesValidityCheckResult): boolean =>
    !c.passed && (c.check.startsWith("C0") || c.check.startsWith("C1") || c.check.startsWith("C3"));
  const useRederive = featureFlags.realWorkReearnV1 && failures.some(isDecisivenessCheck);

  let prompt = (useRederive ? ADES_REDERIVE_PROMPT : ADES_REPAIR_PROMPT)
    .replace("{FAILURES}", failureList)
    .replace("{OUTPUT}", output.slice(0, 15000));

  const c3Failed = failures.some(c => !c.passed && c.check.startsWith("C3"));
  if ((c3Failed || useRederive) && decisionSpace && decisionSpace.normalizedAvailableActions.length > 0) {
    const dsConstraintShared = [
      "",
      useRederive
        ? "DECISION SPACE (the valid action envelope for re-derivation — do not violate):"
        : "DECISION SPACE CONSTRAINT (use for C3 repair — do not violate):",
      `Available options: ${decisionSpace.availableOptions.join("; ")}`,
      `Normalized available actions: ${decisionSpace.normalizedAvailableActions.join(", ")}`,
      `Explicitly prohibited moves: ${decisionSpace.explicitlyProhibitedMoves.join("; ")}`,
      `Implicitly prohibited moves: ${decisionSpace.implicitlyProhibitedMoves.join("; ")}`,
      `Normalized explicitly prohibited actions: ${decisionSpace.normalizedExplicitlyProhibitedActions.join(", ")}`,
      `Normalized implicitly prohibited actions: ${decisionSpace.normalizedImplicitlyProhibitedActions.join(", ")}`,
      `Scope: ${decisionSpace.scopeDescription}`,
      "Do not introduce any action equivalent to any prohibited action.",
    ];
    const dsConstraint = useRederive
      ? [
          ...dsConstraintShared,
          "If you commit, commit to exactly one of the normalized available actions listed above.",
          "If the analysis does not genuinely support committing to any of them, decline to commit and name the specific gap instead — do NOT fabricate a commitment.",
        ].join("\n")
      : [
          ...dsConstraintShared,
          "The repaired decision must commit to exactly one of the normalized available actions listed above.",
          "Repair must not output pseudo-compromise language. Repair must commit to one valid option.",
        ].join("\n");
    prompt = prompt + dsConstraint;
  }

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        {
          role: "system",
          content: useRederive
            ? "You are the ADES decision re-derivation engine. Re-derive the decision genuinely from the analysis and the decision space. You are permitted to conclude that no commitment can be made — never manufacture one. Return the complete output."
            : "You are the ADES repair engine. Fix ONLY the specified failures in the output. Do not rewrite sections that passed. Return the complete repaired output.",
        },
        { role: "user", content: prompt },
      ],
      maxTokens: 16000,
      skipInspection: true,
    });

    if (result.output && result.output.length > output.length * 0.4) {
      return result.output;
    }
    return output;
  } catch (err: unknown) {
    console.warn('[ABSOLUTE-DECISION-ENFORCER] contradiction recovery failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return output;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #598 — ADES CONTRADICTION RECOVERY ROUTING
//
// Detects if a contradictory decision space is recoverable (multi-scenario
// analysis like "walk away vs restructure") vs unrecoverable (internally
// incoherent input). Only AVAILABLE_PROHIBITED_OVERLAP is recoverable —
// all other contradiction codes indicate structural input problems.
// ═══════════════════════════════════════════════════════════════════════════

const MULTI_SCENARIO_PATTERNS: RegExp[] = [
  /\bwalk\s+away\b.*\brestructur/i,
  /\brestructur.*\bwalk\s+away\b/i,
  /\bstay\b.*\bor\b.*\bleave\b/i,
  /\bleave\b.*\bor\b.*\bstay\b/i,
  /\bif\s+(?:not\s+)?(?:we|i|you)\b.*\bwhat\b/i,
  /\bscenario\s+[a-z]?\b/i,
  /\boption\s+[12abAB]\b/i,
  /\balternative(?:ly)?\b.*\bif\b/i,
  /\bif\s+(?:yes|no)\b.*\b(?:then|what|how)\b/i,
  /\b(?:compare|weigh|evaluate)\b.*\b(?:vs\.?|versus|against|or)\b/i,
  /\b(?:either|whether)\b.*\bor\b.*\b(?:and if not|if not|otherwise)\b/i,
  /\bwhat (?:if|would happen if)\b.*\band\s+(?:what )?if\s+(?:not|we don.t|it doesn.t)\b/i,
];

const UNRECOVERABLE_CONTRADICTION_CODES = new Set([
  "CLOSED_CHOICE_EMPTY_AVAILABLE",
  "CLOSED_CHOICE_NO_VALID_AVAILABLE",
  "MOSTLY_UNKNOWN_ACTIONS",
]);

function detectRecoverableContradiction(
  userInput: string,
  contradictionCodes: string[],
  decisionSpace: AdesDecisionSpace,
): { recoverable: boolean; conflictingOptions: string[] } {
  // Unrecoverable contradiction codes — never attempt recovery
  const hasUnrecoverable = contradictionCodes.some(c => UNRECOVERABLE_CONTRADICTION_CODES.has(c));
  if (hasUnrecoverable) return { recoverable: false, conflictingOptions: [] };

  // Only AVAILABLE_PROHIBITED_OVERLAP can be a recoverable multi-scenario contradiction
  const hasOverlap = contradictionCodes.includes("AVAILABLE_PROHIBITED_OVERLAP");
  if (!hasOverlap) return { recoverable: false, conflictingOptions: [] };

  // Check user input for multi-scenario patterns
  const isMultiScenario = MULTI_SCENARIO_PATTERNS.some(p => p.test(userInput));
  if (!isMultiScenario) return { recoverable: false, conflictingOptions: [] };

  // Collect the conflicting option labels from the decision space
  const allProhibited = new Set([
    ...decisionSpace.normalizedExplicitlyProhibitedActions,
    ...decisionSpace.normalizedImplicitlyProhibitedActions,
  ]);
  const conflicting = decisionSpace.availableOptions.filter((_opt, i) => {
    const norm = decisionSpace.normalizedAvailableActions[i];
    return norm && norm !== "unknown" && allProhibited.has(norm);
  });

  return { recoverable: true, conflictingOptions: conflicting };
}

// ═══════════════════════════════════════════════════════════════════════════
// TASK #590 — DETERMINISTIC C3 RUNTIME GATE
//
// This is the hard enforcement layer. It runs AFTER the LLM validity check
// and overrides C3 with a deterministic result based on normalized action
// comparison. LLM judgment on C3 is advisory — the runtime gate is authoritative.
// ═══════════════════════════════════════════════════════════════════════════

function extractCommittedDecision(output: string, structuredOutput: AdesStructuredOutput | null): string {
  if (structuredOutput?.singleDecision) return structuredOutput.singleDecision;
  const match = output.match(/^DECISION:\s*\n(.+?)(?:\n|$)/mi);
  if (match) return match[1].trim();
  return output.slice(0, 300);
}

export function deterministicC3Check(
  committedDecision: string,
  ds: AdesDecisionSpace,
): { pass: boolean; reason: string; normalizedAction: NormalizedAction } {
  // Use resolveNormalizedDecisionAction (alias-first, bounded semantic normalization) — not the
  // legacy normalizeDecisionToAction path — so all semantic equivalents are authoritative.
  const normalizedCommitted = resolveNormalizedDecisionAction(committedDecision);

  // unknown → cannot be normalized → C3 fails (all scope types)
  if (normalizedCommitted === "unknown") {
    return {
      pass: false,
      reason: `Committed decision '${committedDecision.slice(0, 100)}' cannot be normalized into a recognized action. C3 deterministic gate: fail.`,
      normalizedAction: "unknown",
    };
  }

  // Explicitly prohibited → always fail regardless of scope type
  if (ds.normalizedExplicitlyProhibitedActions.includes(normalizedCommitted)) {
    return {
      pass: false,
      reason: `Committed decision normalizes to '${normalizedCommitted}' which is in the explicitly prohibited action set. C3 deterministic gate: fail.`,
      normalizedAction: normalizedCommitted,
    };
  }

  // If available actions are defined, committed decision must be in that set — all scope types.
  // For open_choice with no defined available set, this check is skipped (gate not applied).
  // Callers only invoke this function when normalizedAvailableActions.length > 0.
  if (ds.normalizedAvailableActions.length > 0 && !ds.normalizedAvailableActions.includes(normalizedCommitted)) {
    return {
      pass: false,
      reason: `Committed decision normalizes to '${normalizedCommitted}' which is outside the extracted available action set [${ds.normalizedAvailableActions.join(", ")}] (scope: ${ds.decisionScopeType}). C3 deterministic gate: fail.`,
      normalizedAction: normalizedCommitted,
    };
  }

  return {
    pass: true,
    reason: `Committed decision normalizes to '${normalizedCommitted}' which is semantically contained in the extracted available action set. C3 deterministic gate: pass.`,
    normalizedAction: normalizedCommitted,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN ENFORCEMENT LOOP
// ═══════════════════════════════════════════════════════════════════════════

export async function runAdesEnforcement(
  output: string,
  userInput: string,
  sessionId?: number,
): Promise<{ output: string; enforcement: AdesEnforcementResult }> {
  let currentOutput = output;
  let attempts = 0;
  let lastChecks: AdesValidityCheckResult[] = [];
  // Memoized output fields from the last attempt — avoids re-extracting the same output twice
  let lastOutputFields: ExtractedOutputFields | null = null;
  // Task #598: recovery signal for recoverable contradictions — attached to enforcement result
  let pendingAdesRecovery: AdesRecoverySignal | undefined;

  // ── Task #591: Deterministic-first extraction with caching ───────────────
  const userInputHash = computeUserInputHash(userInput);

  // ── Domain-mismatch bypass (fail-open) ──────────────────────────────────
  // ADES's normalized action ontology is hardwired to AI/software launch decisions.
  // For inputs outside that domain, the extractor produces ontology-fit artifacts
  // (e.g. closed_forced_choice with empty available actions and a full implicit-
  // prohibition set) that the contradiction gate then hard-fails. Bypass cleanly
  // rather than withholding a valid synthesized output for a domain ADES wasn't
  // designed to govern. Evict any stale cached extraction for this input so a
  // future extractor improvement isn't blocked by a poisoned entry.
  if (!userInputInAdesDomain(userInput)) {
    _decisionSpaceCache.delete(buildCacheKey(userInputHash));
    if (sessionId) _decisionSpaceCache.delete(buildCacheKey(userInputHash, sessionId));
    if (sessionId) {
      await logSessionEvent(sessionId, "ades_enforcement_bypass_domain_mismatch", {
        userInputHash,
        reason: "user_input_outside_launch_decision_ontology",
        decisionSpaceVersion: DECISION_SPACE_VERSION,
        normalizationVersion: NORMALIZATION_VERSION,
      }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
    }
    console.log(`[ADES] Session ${sessionId}: bypass — user input outside launch-decision ontology (fail-open)`);
    return {
      output: currentOutput,
      enforcement: {
        passed: true,
        decisionMode: "STANDARD",
        attempts: 0,
        hardFailCap: false,
        validityChecks: [],
        structuredOutput: null,
        failedChecks: [],
        dominantConstraintVerified: false,
        multiLayerParityPassed: false,
        rejectionReason: null,
        decisionSpace: null,
        fallbackParserUsed: false,
        contradictionDetected: false,
      },
    };
  }

  let fallbackParserUsed = false;
  let contradictionDetected = false;
  let cacheHit = false;
  // decisionSpaceSource tracks the original extraction mechanism (deterministic|llm|deterministic_fallback).
  // It is preserved from the cached entry on cache hits so payloads and telemetry remain comparable
  // across runs. cacheHit is the orthogonal cache-performance dimension tracked separately.
  let decisionSpaceSource: Exclude<DecisionSpaceSource, "cache"> = "deterministic";

  // 1. Check cache first (session-scoped lookup included for llm-derived entries)
  const cached = getCachedDecisionSpace(userInputHash, sessionId);
  let decisionSpace: AdesDecisionSpace;

  if (cached) {
    decisionSpace = cached.decisionSpace;
    // Restore original extraction source so telemetry/payloads use deterministic|llm|deterministic_fallback.
    // Cache source is never an end-state extraction mechanism — it is the delivery path.
    decisionSpaceSource = cached.source === "cache" ? "deterministic" : cached.source;
    cacheHit = true;
    incrementTelemetry({ cacheHit: true, source: decisionSpaceSource });
    console.log(`[ADES][CACHE] Hit for input hash ${userInputHash.slice(0, 16)}`);
  } else {
    incrementTelemetry({ cacheMiss: true });
    console.log(`[ADES][CACHE] Miss for input hash ${userInputHash.slice(0, 16)}`);

    // 2. Run deterministic parser first
    const deterministicResult = parseDecisionSpaceDeterministically(userInput);

    if (deterministicResult.confidence === "high" && deterministicResult.decisionSpace) {
      // High-confidence deterministic path — skip LLM entirely
      decisionSpace = deterministicResult.decisionSpace;
      decisionSpaceSource = "deterministic";
      incrementTelemetry({ deterministicPath: true, source: "deterministic" });
    } else if (shouldSkipLlmExtractor(deterministicResult, deterministicResult.decisionSpace)) {
      // Medium-confidence deterministic with no instability indicators — skip LLM
      decisionSpace = deterministicResult.decisionSpace!;
      decisionSpaceSource = "deterministic";
      incrementTelemetry({ deterministicPath: true, source: "deterministic" });
    } else {
      // Low/unstable deterministic — call LLM extractor
      incrementTelemetry({ llmPath: true });
      const llmDs = await extractDecisionSpace(userInput, sessionId);
      if (llmDs.extractionConfidence !== "low" || deterministicResult.decisionSpace === null) {
        decisionSpace = llmDs;
        decisionSpaceSource = "llm";
        incrementTelemetry({ source: "llm" });
      } else {
        // LLM also low confidence — use deterministic fallback if available
        if (deterministicResult.decisionSpace) {
          decisionSpace = deterministicResult.decisionSpace;
          decisionSpaceSource = "deterministic_fallback";
          fallbackParserUsed = true;
          incrementTelemetry({ source: "deterministic_fallback" });
        } else {
          decisionSpace = llmDs;
          decisionSpaceSource = "llm";
          incrementTelemetry({ source: "llm" });
        }
      }
    }

    // Store in cache (llm-derived entries are session-scoped; deterministic stay content-keyed)
    setCachedDecisionSpace(userInputHash, { decisionSpace, source: decisionSpaceSource }, sessionId);
  }

  // Determine effective decision space.
  // Per spec 1.4: if extraction confidence remains "low" after LLM extraction AND the
  // deterministic fallback (which extractDecisionSpace() already tried), ADES must hard-fail.
  // This covers both empty-options low AND low-with-options cases — unresolved low confidence
  // cannot safely govern delivery.
  const isLowConfidence = decisionSpace.extractionConfidence === "low";

  const effectiveDecisionSpace: AdesDecisionSpace | null = isLowConfidence ? null : decisionSpace;

  // Medium confidence: log audit note
  if (decisionSpace.extractionConfidence === "medium" && sessionId) {
    await logSessionEvent(sessionId, "ades_decision_space_medium_confidence", {
      availableOptions: decisionSpace.availableOptions,
      decisionScopeType: decisionSpace.decisionScopeType,
    }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }

  // Contradiction check: use validateDecisionSpaceConsistency for structured reason codes
  if (effectiveDecisionSpace) {
    const contradictionResult = validateDecisionSpaceConsistency(effectiveDecisionSpace);
    if (contradictionResult.hasContradiction) {
      // Task #598: classify contradiction before deciding hard-fail vs recovery routing
      const recoveryCheck = detectRecoverableContradiction(
        userInput,
        contradictionResult.contradictionCodes,
        effectiveDecisionSpace,
      );

      if (recoveryCheck.recoverable) {
        // Recoverable contradiction: multi-scenario input (walk away vs restructure, etc.)
        // Do NOT hard-fail. Pass through with adesRecovery signal attached.
        // Synthesis will consume this signal and format output as Scenario A / Scenario B.
        const recoverySignal: AdesRecoverySignal = {
          recoverableConflict: true,
          scenarioSplitRequired: true,
          conflictingOptions: recoveryCheck.conflictingOptions,
          mode: "scenario_split",
        };
        incrementTelemetry({ contradiction: true });
        console.log(`[ADES] Session ${sessionId}: Recoverable contradiction detected — scenario_split routing active. Options: [${recoveryCheck.conflictingOptions.join(", ")}]`);

        if (sessionId) {
          await logSessionEvent(sessionId, "ades_contradiction_recoverable", {
            userInputHash,
            source: decisionSpaceSource,
            contradictionCodes: contradictionResult.contradictionCodes,
            conflictingOptions: recoveryCheck.conflictingOptions,
            recovery: "scenario_split",
          }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        }

        // Continue to main enforcement loop with adesRecovery attached.
        // Pass through to the while loop — output is validated normally.
        // The recovery signal is returned with the enforcement result to guide synthesis.
        pendingAdesRecovery = recoverySignal;
      } else {
        // Unrecoverable: hard-fail as before
        contradictionDetected = true;
        incrementTelemetry({ hardFailReason: "DECISION_SPACE_CONTRADICTION", contradiction: true });
        const contradictionOutput = [
          "ADES HARD FAIL — CONTRADICTION DETECTED",
          "",
          "The extracted decision space contains a contradiction: one or more actions appear in both the available action set and the prohibited action set.",
          "ADES cannot enforce a coherent decision envelope against contradictory constraints.",
          "The decision space must be re-derived from non-contradictory input before enforcement can proceed.",
        ].join("\n");

        const hardFailPayload: AdesHardFailPayload = {
          reason: "DECISION_SPACE_CONTRADICTION",
          decisionSpaceVersion: DECISION_SPACE_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          c3ValidationVersion: C3_VALIDATION_VERSION,
          source: decisionSpaceSource,
          confidence: effectiveDecisionSpace.extractionConfidence,
          normalizedDecision: null,
          contradictionCodes: contradictionResult.contradictionCodes,
          availableActions: effectiveDecisionSpace.normalizedAvailableActions,
          prohibitedActions: [
            ...effectiveDecisionSpace.normalizedExplicitlyProhibitedActions,
            ...effectiveDecisionSpace.normalizedImplicitlyProhibitedActions,
          ],
          retryCount: 0,
        };

        const enforcement: AdesEnforcementResult = {
          passed: false,
          decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
          attempts: 0,
          hardFailCap: true,
          validityChecks: [{
            check: "ADES Contradiction Gate",
            passed: false,
            reason: `Decision space contradiction: ${contradictionResult.contradictionCodes.join(", ")}`,
            failureCode: "ADES_CONTRADICTION",
          }],
          structuredOutput: null,
          failedChecks: ["ADES Contradiction Gate"],
          dominantConstraintVerified: false,
          multiLayerParityPassed: false,
          rejectionReason: "Contradictory decision-space extraction — enforcement aborted",
          decisionSpace: effectiveDecisionSpace,
          fallbackParserUsed,
          contradictionDetected: true,
          hardFailPayload,
        };

        if (sessionId) {
          await logSessionEvent(sessionId, "ades_enforcement_contradiction", {
            userInputHash,
            decisionSpaceVersion: DECISION_SPACE_VERSION,
            normalizationVersion: NORMALIZATION_VERSION,
            c3ValidationVersion: C3_VALIDATION_VERSION,
            source: decisionSpaceSource,
            cacheHit,
            confidence: effectiveDecisionSpace?.extractionConfidence ?? "unknown",
            decisionScopeType: effectiveDecisionSpace?.decisionScopeType,
            normalizedAvailableActions: effectiveDecisionSpace?.normalizedAvailableActions ?? [],
            normalizedExplicitlyProhibitedActions: effectiveDecisionSpace?.normalizedExplicitlyProhibitedActions ?? [],
            normalizedImplicitlyProhibitedActions: effectiveDecisionSpace?.normalizedImplicitlyProhibitedActions ?? [],
            contradictionCodes: contradictionResult.contradictionCodes,
            hardFailReason: "DECISION_SPACE_CONTRADICTION",
            hardFailPayload,
          }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        }

        return { output: contradictionOutput, enforcement };
      }
    }
  }

  // Low-confidence after both LLM extraction AND deterministic fallback → pass-through.
  //
  // Rationale: ADES enforcement is meaningful only when a decision envelope can be
  // reliably extracted from the user input. When both the primary extractor and the
  // deterministic fallback return low confidence, there is no valid action set to
  // enforce against. Blocking the output in this case produces false positives for
  // every valid prompt that lacks explicit option/constraint language (e.g., open
  // career questions, analytical queries, knowledge questions).
  //
  // The correct behavior: if we cannot determine which options were available, we
  // cannot enforce decision-space membership (C3). All other structural checks (C1,
  // C2, C4-C7) are only meaningful in the context of a defined decision envelope.
  // ADES must not block outputs it has no ground truth to validate against.
  //
  // Legitimate withholds (where ADES should block) require medium-or-higher
  // confidence extraction followed by hard-fail-cap on the 7-point gate.
  if (isLowConfidence) {
    fallbackParserUsed = true;
    // Audit: record that ADES found no enforceable decision envelope (admin-visible,
    // non-blocking). This is NOT a failure — it is the correct pass-through path.
    const enforcement: AdesEnforcementResult = {
      passed: true,
      decisionMode: "STANDARD",
      attempts: 0,
      hardFailCap: false,
      validityChecks: [{
        check: "ADES Decision-Space Gate",
        passed: true,
        reason: "Decision-space extraction confidence is low — no enforceable decision envelope found. ADES pass-through applied; no blocking constraint to validate against.",
      }],
      structuredOutput: null,
      failedChecks: [],
      dominantConstraintVerified: false,
      multiLayerParityPassed: false,
      rejectionReason: null,
      decisionSpace: null,
      fallbackParserUsed: true,
      contradictionDetected: false,
    };

    if (sessionId) {
      await logSessionEvent(sessionId, "ades_low_confidence_passthrough", {
        userInputHash,
        decisionSpaceVersion: DECISION_SPACE_VERSION,
        normalizationVersion: NORMALIZATION_VERSION,
        c3ValidationVersion: C3_VALIDATION_VERSION,
        source: decisionSpaceSource,
        cacheHit,
        confidence: decisionSpace.extractionConfidence,
        decisionScopeType: decisionSpace.decisionScopeType,
        availableOptions: decisionSpace.availableOptions,
        normalizedAvailableActions: decisionSpace.normalizedAvailableActions,
        fallbackParserUsed: true,
        passThrough: true,
        reason: "LOW_CONFIDENCE_NO_ENFORCEABLE_ENVELOPE",
      }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
    }

    // Return original output unchanged — ADES does not modify pass-through outputs.
    return { output, enforcement };
  }

  if (sessionId) {
    await logSessionEvent(sessionId, "ades_decision_space_extracted", {
      // Required structured audit fields: queryable per-run metadata
      userInputHash,
      decisionSpaceVersion: DECISION_SPACE_VERSION,
      normalizationVersion: NORMALIZATION_VERSION,
      c3ValidationVersion: C3_VALIDATION_VERSION,
      source: decisionSpaceSource,
      cacheHit,
      confidence: decisionSpace.extractionConfidence,
      decisionScopeType: decisionSpace.decisionScopeType,
      availableOptions: decisionSpace.availableOptions,
      explicitlyProhibitedMoves: decisionSpace.explicitlyProhibitedMoves,
      implicitlyProhibitedMoves: decisionSpace.implicitlyProhibitedMoves,
      normalizedAvailableActions: decisionSpace.normalizedAvailableActions,
      normalizedExplicitlyProhibitedActions: decisionSpace.normalizedExplicitlyProhibitedActions,
      normalizedImplicitlyProhibitedActions: decisionSpace.normalizedImplicitlyProhibitedActions,
      effectiveSpaceApplied: effectiveDecisionSpace !== null,
      fallbackParserUsed,
    }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }

  while (attempts < ADES_HARD_FAIL_CAP) {
    attempts++;

    const constraintExtraction = await extractConstraints(currentOutput, userInput);

    const { checks, structuredOutput } = await runValidityChecks(currentOutput, userInput, effectiveDecisionSpace);

    // ── C2: Deterministic constraint extraction enforcement ───────────────
    const c2Index = checks.findIndex(c => c.check.startsWith("C2"));
    if (c2Index !== -1 && checks[c2Index].passed && !constraintExtraction.dominantConstraint) {
      checks[c2Index] = {
        ...checks[c2Index],
        passed: false,
        reason: `Deterministic extraction found no identifiable dominant constraint. A constraint that cannot be extracted from the output cannot be operative. C2 forced to fail.`,
        failureCode: "C2",
      };
    }

    // ── C2 Causal Dominance Integration ──────────────────────────────────
    if (c2Index !== -1 && checks[c2Index].passed && structuredOutput?.dominantConstraint) {
      const causalResult = await testCausalDominance(
        structuredOutput.singleDecision,
        structuredOutput.dominantConstraint,
        currentOutput,
      );
      if (!causalResult.operative) {
        checks[c2Index] = {
          ...checks[c2Index],
          passed: false,
          reason: `Causal dominance test failed: ${causalResult.reasoning}`,
          failureCode: "C2",
        };
      }
    }

    // ── C5: Deterministic multi-layer enforcement ─────────────────────────
    const c5Index = checks.findIndex(c => c.check.startsWith("C5"));
    if (c5Index !== -1 && checks[c5Index].passed) {
      const missingLayers: string[] = [];
      const { structural, emotional, legal, market } = constraintExtraction.layers;
      if (structural.length === 0) missingLayers.push("STRUCTURAL");
      if (emotional.length === 0) missingLayers.push("EMOTIONAL");
      if (legal.length === 0) missingLayers.push("LEGAL");
      if (market.length === 0) missingLayers.push("MARKET");

      if (missingLayers.length > 0) {
        checks[c5Index] = {
          ...checks[c5Index],
          passed: false,
          reason: `Deterministic layer extraction found ${missingLayers.join(", ")} layer(s) absent. C5 forced to fail.`,
          failureCode: "C5",
        };
      }
    }

    // ── C3: Deterministic runtime gate (authoritative) ────────────────────
    // Uses extractOutputFieldsForAdes (heading-based) to isolate the committedDecision
    // from the DECISION line only — rationale text is explicitly excluded so
    // prohibited words appearing elsewhere in the output do not influence C3.
    // resolveNormalizedDecisionAction (alias-first) is then authoritative.
    // LLM C3 judgment is advisory only — the deterministic gate overrides it.
    if (effectiveDecisionSpace && effectiveDecisionSpace.normalizedAvailableActions.length > 0) {
      // Extract output fields once per attempt and memoize so the hard-fail-cap audit path
      // can reuse them without re-running the extraction on the same currentOutput.
      const outputFields = extractOutputFieldsForAdes(currentOutput);
      lastOutputFields = outputFields;

      // COMMITTED_DECISION_NOT_EXTRACTABLE: heading-based extraction failed and
      // fallback first-line also failed. We cannot determine what was decided.
      // Escalate to explicit hard-fail — do not silently pass or guess.
      if (outputFields.extractionMethod === "failed" || outputFields.committedDecision === null) {
        incrementTelemetry({ hardFailReason: "COMMITTED_DECISION_NOT_EXTRACTABLE" });
        const hardFailPayload: AdesHardFailPayload = {
          reason: "COMMITTED_DECISION_NOT_EXTRACTABLE",
          decisionSpaceVersion: DECISION_SPACE_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          c3ValidationVersion: C3_VALIDATION_VERSION,
          source: decisionSpaceSource,
          confidence: effectiveDecisionSpace.extractionConfidence,
          normalizedDecision: null,
          contradictionCodes: [],
          availableActions: effectiveDecisionSpace.normalizedAvailableActions,
          prohibitedActions: [
            ...effectiveDecisionSpace.normalizedExplicitlyProhibitedActions,
            ...effectiveDecisionSpace.normalizedImplicitlyProhibitedActions,
          ],
          retryCount: attempts,
        };

        const enforcementResult: AdesEnforcementResult = {
          passed: false,
          decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
          attempts,
          hardFailCap: true,
          validityChecks: [{
            check: "C3 — No Invented Options / Decision-Space Membership",
            passed: false,
            reason: "Committed decision could not be extracted from output (no DECISION heading or first-line fallback). C3 deterministic gate: hard-fail.",
            failureCode: "C3",
          }],
          structuredOutput: null,
          failedChecks: ["C3 — No Invented Options / Decision-Space Membership"],
          dominantConstraintVerified: false,
          multiLayerParityPassed: false,
          rejectionReason: "COMMITTED_DECISION_NOT_EXTRACTABLE",
          decisionSpace: effectiveDecisionSpace,
          fallbackParserUsed,
          contradictionDetected,
          hardFailPayload,
        };

        if (sessionId) {
          await logSessionEvent(sessionId, "ades_enforcement_hard_fail", {
            userInputHash,
            decisionSpaceVersion: DECISION_SPACE_VERSION,
            normalizationVersion: NORMALIZATION_VERSION,
            c3ValidationVersion: C3_VALIDATION_VERSION,
            source: decisionSpaceSource,
            cacheHit,
            confidence: effectiveDecisionSpace.extractionConfidence,
            decisionScopeType: effectiveDecisionSpace.decisionScopeType,
            normalizedAvailableActions: effectiveDecisionSpace.normalizedAvailableActions,
            committedDecision: null,
            normalizedDecision: null,
            hardFailReason: "COMMITTED_DECISION_NOT_EXTRACTABLE",
            hardFailPayload,
          }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        }

        return { output: "ADES HARD FAIL — COMMITTED DECISION NOT EXTRACTABLE", enforcement: enforcementResult };
      }

      // DECISION_NORMALIZATION_UNKNOWN: extraction succeeded but the alias-first normalization
      // could not map the committed decision to a known canonical action.
      const normalizedDecision = resolveNormalizedDecisionAction(outputFields.committedDecision);
      if (normalizedDecision === "unknown") {
        incrementTelemetry({ hardFailReason: "DECISION_NORMALIZATION_UNKNOWN" });
        const hardFailPayload: AdesHardFailPayload = {
          reason: "DECISION_NORMALIZATION_UNKNOWN",
          decisionSpaceVersion: DECISION_SPACE_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          c3ValidationVersion: C3_VALIDATION_VERSION,
          source: decisionSpaceSource,
          confidence: effectiveDecisionSpace.extractionConfidence,
          normalizedDecision: "unknown",
          contradictionCodes: [],
          availableActions: effectiveDecisionSpace.normalizedAvailableActions,
          prohibitedActions: [
            ...effectiveDecisionSpace.normalizedExplicitlyProhibitedActions,
            ...effectiveDecisionSpace.normalizedImplicitlyProhibitedActions,
          ],
          retryCount: attempts,
        };

        const enforcementResult: AdesEnforcementResult = {
          passed: false,
          decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
          attempts,
          hardFailCap: true,
          validityChecks: [{
            check: "C3 — No Invented Options / Decision-Space Membership",
            passed: false,
            reason: `Committed decision '${outputFields.committedDecision.slice(0, 100)}' cannot be mapped to a known canonical action via alias-first normalization. C3 deterministic gate: hard-fail.`,
            failureCode: "C3",
          }],
          structuredOutput: null,
          failedChecks: ["C3 — No Invented Options / Decision-Space Membership"],
          dominantConstraintVerified: false,
          multiLayerParityPassed: false,
          rejectionReason: "DECISION_NORMALIZATION_UNKNOWN",
          decisionSpace: effectiveDecisionSpace,
          fallbackParserUsed,
          contradictionDetected,
          hardFailPayload,
        };

        if (sessionId) {
          await logSessionEvent(sessionId, "ades_enforcement_hard_fail", {
            userInputHash,
            decisionSpaceVersion: DECISION_SPACE_VERSION,
            normalizationVersion: NORMALIZATION_VERSION,
            c3ValidationVersion: C3_VALIDATION_VERSION,
            source: decisionSpaceSource,
            cacheHit,
            confidence: effectiveDecisionSpace.extractionConfidence,
            decisionScopeType: effectiveDecisionSpace.decisionScopeType,
            normalizedAvailableActions: effectiveDecisionSpace.normalizedAvailableActions,
            committedDecision: outputFields.committedDecision.slice(0, 200),
            normalizedDecision: "unknown",
            hardFailReason: "DECISION_NORMALIZATION_UNKNOWN",
            hardFailPayload,
          }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        }

        return { output: "ADES HARD FAIL — DECISION NORMALIZATION UNKNOWN", enforcement: enforcementResult };
      }

      // Proceed with the full deterministic C3 gate using the heading-extracted committedDecision
      const c3Gate = deterministicC3Check(outputFields.committedDecision, effectiveDecisionSpace);
      const c3Index = checks.findIndex(c => c.check.startsWith("C3"));

      if (c3Index !== -1) {
        const llmC3Passed = checks[c3Index].passed;
        if (!c3Gate.pass) {
          // Deterministic gate overrides LLM pass → force fail
          checks[c3Index] = {
            ...checks[c3Index],
            passed: false,
            reason: c3Gate.reason,
            failureCode: "C3",
          };
        } else if (!llmC3Passed) {
          // Deterministic gate overrides LLM fail → force pass (deterministic is authoritative).
          // Record an advisory note so the LLM discrepancy is not silently lost.
          checks[c3Index] = {
            ...checks[c3Index],
            passed: true,
            reason: `${c3Gate.reason} [ADVISORY: LLM C3 returned fail — overridden by deterministic gate. LLM reason: ${checks[c3Index].reason}]`,
            failureCode: undefined,
          };
        }
        // If both agree (both pass or both fail), keep the result unchanged.
      } else {
        // No C3 check produced by LLM — inject the deterministic result
        checks.push({
          check: "C3 — No Invented Options / Decision-Space Membership",
          passed: c3Gate.pass,
          reason: c3Gate.reason,
          failureCode: c3Gate.pass ? undefined : "C3",
        });
      }
    }

    // ── C0: Structured output required for valid pass ─────────────────────
    const allC1toC7Passed = checks.every(c => c.passed);
    if (allC1toC7Passed && (!structuredOutput || !structuredOutput.singleDecision || !structuredOutput.dominantConstraint)) {
      checks.push({
        check: "C0 — Structured Output Required",
        passed: false,
        reason: "LLM did not extract required structured decision fields (singleDecision and/or dominantConstraint missing).",
        failureCode: "C0" as AdesValidityCheckResult["failureCode"],
      });
    }

    lastChecks = checks;

    // ── Per-check structured audit logging (required for admin observability) ─
    // Every check emits its own audit log entry so admins can see exactly which
    // check fired, why, and in which attempt — without reading aggregate hard-fail summaries.
    if (sessionId) {
      for (const check of checks) {
        const checkLabel = check.check.match(/^(C\d+)/)?.[1] ?? "GATE";
        await logSessionEvent(sessionId, `ades_check_${checkLabel.toLowerCase()}_result`, {
          attempt: attempts,
          check: check.check,
          passed: check.passed,
          reason: check.reason,
          failureCode: check.failureCode ?? null,
          userInputHash,
        }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
      }
    }

    const failedChecks = checks.filter(c => !c.passed);
    const allPassed = failedChecks.length === 0;

    const c5Check = checks.find(c => c.check.startsWith("C5"));
    const multiLayerParityPassed = c5Check?.passed === true;
    const c2Check = checks.find(c => c.check.startsWith("C2"));
    const dominantConstraintVerified = c2Check?.passed === true;

    if (allPassed) {
      const finalOutput = buildAdesCanonicalOutput(structuredOutput!, currentOutput);

      const enforcement: AdesEnforcementResult = {
        passed: true,
        decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
        attempts,
        hardFailCap: false,
        validityChecks: checks,
        structuredOutput,
        failedChecks: [],
        dominantConstraintVerified,
        multiLayerParityPassed,
        rejectionReason: null,
        decisionSpace: effectiveDecisionSpace,
        fallbackParserUsed,
        contradictionDetected,
        ...(pendingAdesRecovery ? { adesRecovery: pendingAdesRecovery } : {}),
      };

      if (sessionId) {
        const passedCommittedDecision = structuredOutput?.singleDecision ?? null;
        const passedNormalizedDecision = passedCommittedDecision
          ? resolveNormalizedDecisionAction(passedCommittedDecision)
          : null;

        await logSessionEvent(sessionId, "ades_enforcement_passed", {
          userInputHash,
          decisionSpaceVersion: DECISION_SPACE_VERSION,
          normalizationVersion: NORMALIZATION_VERSION,
          c3ValidationVersion: C3_VALIDATION_VERSION,
          source: decisionSpaceSource,
          cacheHit,
          confidence: effectiveDecisionSpace?.extractionConfidence ?? "low",
          decisionScopeType: effectiveDecisionSpace?.decisionScopeType,
          normalizedAvailableActions: effectiveDecisionSpace?.normalizedAvailableActions ?? [],
          committedDecision: passedCommittedDecision,
          normalizedDecision: passedNormalizedDecision,
          attempts,
          structuredOutput,
        }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
      }

      return { output: finalOutput, enforcement };
    }

    if (attempts < ADES_HARD_FAIL_CAP) {
      const repaired = await repairOutput(currentOutput, failedChecks, effectiveDecisionSpace);
      currentOutput = repaired;
    }
  }

  // Hard-fail cap reached
  incrementTelemetry({ hardFailReason: "HARD_FAIL_CAP_REACHED" });
  const failedChecks = lastChecks.filter(c => !c.passed).map(c => c.check);
  const c5Check = lastChecks.find(c => c.check.startsWith("C5"));
  const multiLayerParityPassed = c5Check?.passed === true;
  const c2Check = lastChecks.find(c => c.check.startsWith("C2"));
  const dominantConstraintVerified = c2Check?.passed === true;

  const primaryFail = lastChecks.find(c => !c.passed);
  const rejectionReason = primaryFail
    ? `ADES hard-fail cap reached after ${ADES_HARD_FAIL_CAP} attempts. Persistent failure: ${primaryFail.check} — ${primaryFail.reason}`
    : `ADES hard-fail cap reached after ${ADES_HARD_FAIL_CAP} attempts`;

  const hardFailOutput = [
    "ADES HARD FAIL",
    "",
    `After ${ADES_HARD_FAIL_CAP} enforcement attempts, the system could not produce output that passes all validity requirements under the stated constraints.`,
    "",
    `Primary failure: ${primaryFail?.check || "Unknown"}`,
    `Reason: ${primaryFail?.reason || "No reason available"}`,
    "",
    `All failing checks: ${failedChecks.join(", ")}`,
    "",
    "This output cannot be validated as a high-stakes constrained decision. The constraints as stated may be internally contradictory, the scenario may require information not available, or the output requirements may need to be adjusted.",
  ].join("\n");

  const hardFailPayload: AdesHardFailPayload = {
    reason: "HARD_FAIL_CAP_REACHED",
    decisionSpaceVersion: DECISION_SPACE_VERSION,
    normalizationVersion: NORMALIZATION_VERSION,
    c3ValidationVersion: C3_VALIDATION_VERSION,
    source: decisionSpaceSource,
    confidence: effectiveDecisionSpace?.extractionConfidence ?? "low",
    normalizedDecision: null,
    contradictionCodes: [],
    availableActions: effectiveDecisionSpace?.normalizedAvailableActions ?? [],
    prohibitedActions: [
      ...(effectiveDecisionSpace?.normalizedExplicitlyProhibitedActions ?? []),
      ...(effectiveDecisionSpace?.normalizedImplicitlyProhibitedActions ?? []),
    ],
    retryCount: attempts,
  };

  const enforcement: AdesEnforcementResult = {
    passed: false,
    decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
    attempts,
    hardFailCap: true,
    validityChecks: lastChecks,
    structuredOutput: null,
    failedChecks,
    dominantConstraintVerified,
    multiLayerParityPassed,
    rejectionReason,
    decisionSpace: effectiveDecisionSpace,
    fallbackParserUsed,
    contradictionDetected,
    hardFailPayload,
    ...(pendingAdesRecovery ? { adesRecovery: pendingAdesRecovery } : {}),
  };

  if (sessionId) {
    // Reuse the memoized output fields from the last attempt — avoids re-running extraction
    // on the same currentOutput that was already processed in the C3 gate above.
    const lastFields = lastOutputFields ?? extractOutputFieldsForAdes(currentOutput);
    const lastNormalized = lastFields.committedDecision
      ? resolveNormalizedDecisionAction(lastFields.committedDecision)
      : null;

    await logSessionEvent(sessionId, "ades_enforcement_hard_fail", {
      userInputHash,
      decisionSpaceVersion: DECISION_SPACE_VERSION,
      normalizationVersion: NORMALIZATION_VERSION,
      c3ValidationVersion: C3_VALIDATION_VERSION,
      source: decisionSpaceSource,
      cacheHit,
      confidence: effectiveDecisionSpace?.extractionConfidence ?? "low",
      decisionScopeType: effectiveDecisionSpace?.decisionScopeType,
      normalizedAvailableActions: effectiveDecisionSpace?.normalizedAvailableActions ?? [],
      committedDecision: lastFields.committedDecision,
      normalizedDecision: lastNormalized,
      contradictionDetected,
      attempts,
      failedChecks,
      rejectionReason,
      hardFailReason: hardFailPayload.reason,
      hardFailPayload,
    }).catch((err: unknown) => console.warn('[ABSOLUTE-DECISION-ENFORCER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }

  return { output: hardFailOutput, enforcement };
}

// ═══════════════════════════════════════════════════════════════════════════
// DECISION MODE CLASSIFIER
// ═══════════════════════════════════════════════════════════════════════════

export function classifyDecisionMode(
  output: string,
  userInput: string,
): AdesDecisionMode {
  const combined = (output + " " + userInput).toLowerCase();

  const highStakesSignals = [
    /\b(irreversib|permanent|cannot undo|point of no return|one.way door)\b/i,
    /\b(deadline|time.sensitive|urgent|critical|window clos)\b/i,
    /\b(must|cannot|legally required|compliance|regulatory)\b/i,
    /\b(risk|constraint|cannot afford|financial|survival)\b/i,
    /\b(decision|choose|should i|what should)\b/i,
  ];

  const matches = highStakesSignals.filter(p => p.test(combined)).length;
  return matches >= 3 ? "HIGH_STAKES_CONSTRAINED_DECISION" : "STANDARD";
}
