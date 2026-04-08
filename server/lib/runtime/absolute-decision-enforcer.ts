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

export const ADES_HARD_FAIL_CAP = 3;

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
- C3 fail: The committed decision is outside the valid option envelope. Remove the invented option completely. When a DECISION SPACE CONSTRAINT block is present below, rewrite the decision so it commits to exactly one of the listed normalized available actions; do not introduce delay, review, redesign, further research, reassessment, or any action semantically equivalent to the listed prohibited moves. Repair must not output pseudo-compromise language. Repair must commit to one valid option.
- C4 fail: name the explicit sacrifice (what is given up)
- C5 fail: add substantive coverage for the missing layer(s) — must demonstrably influence the decision
- C6 fail: replace vague reversal conditions with specific measurable triggers
- C7 fail: replace evasive language with direct commitment

Return the complete repaired output. Maintain all sections and structure.`;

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
  { pattern: /\b(cancel|abort|halt|do not launch|do not ship|do not release|do not deploy|stop launch|not launch|not ship|not proceed|no launch|kill the launch|shut down launch|do not go live)\b/i, action: "cancel_launch" },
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
// TASK #590 — DETERMINISTIC FALLBACK PARSER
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
  const hasTimePressure = /must decide now|must act now|no time|immediate decision|deadline/i.test(text);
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
): Promise<AdesDecisionSpace> {
  const truncatedInput = userInput.slice(0, 3000);

  try {
    const result = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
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
  } catch {
    // LLM call failed — try deterministic fallback
    const fallback = deterministicFallbackParser(userInput);
    if (fallback) return fallback;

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
      model: "gpt-4.1-mini",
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
  } catch {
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
      model: "gpt-4.1-mini",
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
  } catch {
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
      model: "gpt-4.1-mini",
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
  } catch {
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

  let prompt = ADES_REPAIR_PROMPT
    .replace("{FAILURES}", failureList)
    .replace("{OUTPUT}", output.slice(0, 15000));

  const c3Failed = failures.some(c => !c.passed && c.check.startsWith("C3"));
  if (c3Failed && decisionSpace && decisionSpace.normalizedAvailableActions.length > 0) {
    const dsConstraint = [
      "",
      "DECISION SPACE CONSTRAINT (use for C3 repair — do not violate):",
      `Available options: ${decisionSpace.availableOptions.join("; ")}`,
      `Normalized available actions: ${decisionSpace.normalizedAvailableActions.join(", ")}`,
      `Explicitly prohibited moves: ${decisionSpace.explicitlyProhibitedMoves.join("; ")}`,
      `Implicitly prohibited moves: ${decisionSpace.implicitlyProhibitedMoves.join("; ")}`,
      `Normalized explicitly prohibited actions: ${decisionSpace.normalizedExplicitlyProhibitedActions.join(", ")}`,
      `Normalized implicitly prohibited actions: ${decisionSpace.normalizedImplicitlyProhibitedActions.join(", ")}`,
      `Scope: ${decisionSpace.scopeDescription}`,
      "The repaired decision must commit to exactly one of the normalized available actions listed above.",
      "Do not introduce any action equivalent to any prohibited action.",
      "Repair must not output pseudo-compromise language. Repair must commit to one valid option.",
    ].join("\n");
    prompt = prompt + dsConstraint;
  }

  try {
    const result = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
      messages: [
        {
          role: "system",
          content: "You are the ADES repair engine. Fix ONLY the specified failures in the output. Do not rewrite sections that passed. Return the complete repaired output.",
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
  } catch {
    return output;
  }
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
  const normalizedCommitted = normalizeDecisionToAction(committedDecision);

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

  // ── Task #590: Extract decision space ONCE from userInput before retry loop.
  // The extractor must not see output — it defines the allowed option envelope
  // independently. Low-confidence + empty options → hard-fail immediately.
  // Contradiction (action both available and prohibited) → hard-fail immediately.
  const decisionSpace = await extractDecisionSpace(userInput);
  let fallbackParserUsed = false;
  let contradictionDetected = false;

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
    }).catch(() => {});
  }

  // Contradiction check: same action in available AND prohibited → hard-fail
  if (effectiveDecisionSpace && detectContradiction(effectiveDecisionSpace)) {
    contradictionDetected = true;
    const contradictionOutput = [
      "ADES HARD FAIL — CONTRADICTION DETECTED",
      "",
      "The extracted decision space contains a contradiction: one or more actions appear in both the available action set and the prohibited action set.",
      "ADES cannot enforce a coherent decision envelope against contradictory constraints.",
      "The decision space must be re-derived from non-contradictory input before enforcement can proceed.",
    ].join("\n");

    const enforcement: AdesEnforcementResult = {
      passed: false,
      decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
      attempts: 0,
      hardFailCap: true,
      validityChecks: [{
        check: "ADES Contradiction Gate",
        passed: false,
        reason: "Decision space contradiction: action appears in both available and prohibited sets",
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
    };

    if (sessionId) {
      await logSessionEvent(sessionId, "ades_enforcement_contradiction", {
        decisionSpace: effectiveDecisionSpace,
      }).catch(() => {});
    }

    return { output: contradictionOutput, enforcement };
  }

  // Low-confidence after both LLM extraction AND deterministic fallback → hard-fail.
  // Per spec 1.4: "Low-confidence extraction must never silently pass."
  // extractDecisionSpace() already ran the deterministic fallback internally.
  // If confidence is still "low" (regardless of whether options were extracted), both paths failed.
  if (isLowConfidence) {
    fallbackParserUsed = true;
    const lowConfOutput = [
      "ADES HARD FAIL — DECISION SPACE UNRESOLVABLE",
      "",
      "Both the primary extraction and deterministic fallback parser failed to produce a reliable decision space from the user input.",
      "ADES cannot enforce a coherent decision envelope without a valid action set.",
      "The scenario must provide enough constraint information to determine the available decision options before enforcement can proceed.",
    ].join("\n");

    const enforcement: AdesEnforcementResult = {
      passed: false,
      decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
      attempts: 0,
      hardFailCap: true,
      validityChecks: [{
        check: "ADES Decision-Space Gate",
        passed: false,
        reason: "Extraction confidence remained low after LLM extraction and deterministic fallback. Cannot enforce without a valid decision envelope.",
        failureCode: "ADES_LOW_CONFIDENCE",
      }],
      structuredOutput: null,
      failedChecks: ["ADES Decision-Space Gate"],
      dominantConstraintVerified: false,
      multiLayerParityPassed: false,
      rejectionReason: "Decision-space extraction confidence too low — enforcement aborted",
      decisionSpace: null,
      fallbackParserUsed: true,
      contradictionDetected: false,
    };

    if (sessionId) {
      await logSessionEvent(sessionId, "ades_enforcement_low_confidence_fail", {
        decisionSpace,
        fallbackParserUsed: true,
      }).catch(() => {});
    }

    return { output: lowConfOutput, enforcement };
  }

  if (sessionId) {
    await logSessionEvent(sessionId, "ades_decision_space_extracted", {
      availableOptions: decisionSpace.availableOptions,
      explicitlyProhibitedMoves: decisionSpace.explicitlyProhibitedMoves,
      implicitlyProhibitedMoves: decisionSpace.implicitlyProhibitedMoves,
      decisionScopeType: decisionSpace.decisionScopeType,
      extractionConfidence: decisionSpace.extractionConfidence,
      normalizedAvailableActions: decisionSpace.normalizedAvailableActions,
      effectiveSpaceApplied: effectiveDecisionSpace !== null,
      fallbackParserUsed,
    }).catch(() => {});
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
    // The LLM C3 result is advisory. This deterministic gate overrides it.
    // It compares the normalized committed decision against the normalized
    // available/prohibited action sets from the extracted decision space.
    // If the deterministic gate says fail, the output must not pass regardless
    // of what the LLM validity check returned for C3.
    if (effectiveDecisionSpace && effectiveDecisionSpace.normalizedAvailableActions.length > 0) {
      const committedDecision = extractCommittedDecision(currentOutput, structuredOutput);
      const c3Gate = deterministicC3Check(committedDecision, effectiveDecisionSpace);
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
      };

      if (sessionId) {
        await logSessionEvent(sessionId, "ades_enforcement_passed", {
          attempts,
          structuredOutput,
          decisionSpace: effectiveDecisionSpace,
        }).catch(() => {});
      }

      return { output: finalOutput, enforcement };
    }

    if (attempts < ADES_HARD_FAIL_CAP) {
      const repaired = await repairOutput(currentOutput, failedChecks, effectiveDecisionSpace);
      currentOutput = repaired;
    }
  }

  // Hard-fail cap reached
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
  };

  if (sessionId) {
    await logSessionEvent(sessionId, "ades_enforcement_hard_fail", {
      attempts,
      failedChecks,
      rejectionReason,
      decisionSpace: effectiveDecisionSpace,
    }).catch(() => {});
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
