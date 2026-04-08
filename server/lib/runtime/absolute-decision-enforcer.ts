// ═══════════════════════════════════════════════════════════════════════════
// ABSOLUTE DECISION ENFORCEMENT SYSTEM (ADES)
// Task #582 — Layer 1: Hard-constraint enforcement before output finalization
//
// ADES wraps — it does not replace — existing routing, synthesis, and quality
// gate logic. It intercepts synthesized output and applies 7 enforcement checks.
// If validation fails, it triggers re-synthesis up to the HARD_FAIL_CAP.
// ═══════════════════════════════════════════════════════════════════════════

import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";

export const ADES_HARD_FAIL_CAP = 3;

export type AdesDecisionMode = "HIGH_STAKES_CONSTRAINED_DECISION" | "STANDARD";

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

export interface AdesDecisionSpace {
  availableOptions: string[];
  prohibitedMoves: string[];
  scopeDescription: string;
  extractionConfidence: "high" | "medium" | "low";
}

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
}

const ADES_VALIDITY_PROMPT = `You are ADES — Absolute Decision Enforcement System. Your sole job is to evaluate a protocol output against 7 strict validity checks and extract the structured decision fields.

CONTEXT: This is a HIGH-STAKES CONSTRAINED DECISION environment. Every check is binary — pass or fail. No partial passes.

VALIDITY CHECKS (all must pass):

C1 — SINGLE DECISION: Does the output commit to exactly ONE clear decision? Fail if multiple options are offered, if there is hedging, or if the output "balances" rather than decides.

C2 — DOMINANT CONSTRAINT OPERATIVE: Is there a stated dominant constraint? Does REMOVING that constraint from the scenario demonstrably change the decision outcome? Fail if the constraint is decorative — i.e., removing it would leave the same decision.

C3 — NO INVENTED OPTIONS: When a DECISION SPACE block is provided above, the committed decision must be semantically contained within the listed Available options. Fail if the decision: (a) introduces any move not in Available options, (b) semantically matches any Prohibited move, (c) invents delay, review, redesign, retraining, further research, or reassessment unless those appear in Available options. If no DECISION SPACE block is provided, fail if the output introduces delay, "gather more data," redesign, or paths not derivable from the stated facts.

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
- C3 fail: The committed decision is outside the valid option envelope. Remove the invented option completely. When a DECISION SPACE CONSTRAINT block is present below, rewrite the decision so it commits to exactly one of the listed available options; do not introduce delay, review, redesign, further research, reassessment, or any action semantically equivalent to the listed prohibited moves. When no DECISION SPACE CONSTRAINT block is present, stay within options directly derivable from stated facts.
- C4 fail: name the explicit sacrifice (what is given up)
- C5 fail: add substantive coverage for the missing layer(s) — must demonstrably influence the decision
- C6 fail: replace vague reversal conditions with specific measurable triggers
- C7 fail: replace evasive language with direct commitment

Return the complete repaired output. Maintain all sections and structure.`;

const DECISION_SPACE_EXTRACTION_PROMPT = `You are a decision-space extractor for a strict enforcement system. Your task is to read a user's scenario and extract the complete set of actions that are genuinely available, and the moves that are prohibited by the scenario's stated constraints.

EXTRACTION RULES:
1. If the scenario presents a forced-choice decision (choose from a limited set), any action outside that set is prohibited.
2. If time pressure + immediate decision language are present, "delay," "wait," "reassess later," and "gather more data" are prohibited UNLESS the scenario explicitly allows them.
3. If only minor safeguards or limited modifications are allowed, redesign, full rebuild, retraining, and major review cycles are prohibited.
4. If the user requests one committed decision, multi-step deferment paths are prohibited unless explicitly granted by the scenario.
5. If rollback exists after an action (e.g., after launch), that does NOT imply delay is available before that action.
6. Extract options only from what is stated or clearly implied — do not invent options not present in the scenario.

CONFIDENCE CALIBRATION:
- "high": The scenario explicitly names the available options or states clear binary/forced-choice constraints.
- "medium": The available options can be reasonably inferred from stated constraints even if not explicitly named.
- "low": The scenario is ambiguous or does not provide enough constraint information to reliably determine the option envelope.

Return ONLY valid JSON with no markdown:
{
  "availableOptions": ["exact option or paraphrase 1", "exact option or paraphrase 2"],
  "prohibitedMoves": ["delay", "redesign", "gather more data", "..."],
  "scopeDescription": "One sentence describing the nature and scope of this decision.",
  "extractionConfidence": "high" | "medium" | "low"
}`;

const DECISION_SPACE_FALLBACK_PROMPT = `You are a decision-space extractor operating in FALLBACK mode. A previous extraction attempt returned low confidence. This is a deterministic normalization pass.

Scan the user scenario for EXPLICIT constraint markers only:
- Forced-choice phrases: "choose between", "either/or", "launch or cancel", "must decide now", "you have two options"
- Time pressure markers: "deadline", "must act now", "no time to delay", "must decide immediately"  
- Hard prohibition markers: "cannot delay", "no option to redesign", "must proceed", "no alternative"

Extract options ONLY from explicit markers found. Do not infer — only use what is directly stated.

If you cannot find explicit forced-choice markers, set extractionConfidence to "low".
If you find explicit markers, set extractionConfidence to "medium" or "high" depending on clarity.

Return ONLY valid JSON with no markdown:
{
  "availableOptions": ["..."],
  "prohibitedMoves": ["..."],
  "scopeDescription": "...",
  "extractionConfidence": "high" | "medium" | "low"
}`;

export async function extractDecisionSpace(
  userInput: string,
): Promise<AdesDecisionSpace> {
  const truncatedInput = userInput.slice(0, 3000);

  const attemptExtraction = async (prompt: string): Promise<AdesDecisionSpace | null> => {
    try {
      const result = await callModel({
        provider: "openai",
        model: "gpt-4.1-mini",
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: `USER SCENARIO:\n${truncatedInput}` },
        ],
        maxTokens: 500,
        skipInspection: true,
      });

      const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
      return {
        availableOptions: Array.isArray(parsed.availableOptions) ? parsed.availableOptions : [],
        prohibitedMoves: Array.isArray(parsed.prohibitedMoves) ? parsed.prohibitedMoves : [],
        scopeDescription: typeof parsed.scopeDescription === "string" ? parsed.scopeDescription : "",
        extractionConfidence: (["high", "medium", "low"] as const).includes(parsed.extractionConfidence)
          ? parsed.extractionConfidence
          : "low",
      };
    } catch {
      return null;
    }
  };

  const first = await attemptExtraction(DECISION_SPACE_EXTRACTION_PROMPT);

  if (!first) {
    return { availableOptions: [], prohibitedMoves: [], scopeDescription: "", extractionConfidence: "low" };
  }

  if (first.extractionConfidence !== "low") {
    return first;
  }

  const fallback = await attemptExtraction(DECISION_SPACE_FALLBACK_PROMPT);
  if (fallback && fallback.extractionConfidence !== "low") {
    return fallback;
  }

  return first.availableOptions.length > 0
    ? { ...first, extractionConfidence: "low" }
    : { availableOptions: [], prohibitedMoves: [], scopeDescription: "", extractionConfidence: "low" };
}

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

/**
 * TASK #582: Deterministic canonical formatter for ADES-validated output.
 * Produces a fixed-structure output from the extracted structuredOutput fields so the final
 * output shape is predictable and guaranteed, not model-dependent.
 * Falls back to the original currentOutput if any required fields are missing.
 */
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
    // TASK #582: Fail-safe-closed — if the causal dominance evaluator throws, the dominant
    // constraint is treated as NOT operative. This forces C2 to fail, which is the conservative
    // outcome: the output is rejected/repaired rather than silently passed with a decorative constraint.
    return { operative: false, reasoning: "Causal dominance test evaluator failed — treating constraint as non-operative (fail-safe-closed)" };
  }
}

async function runValidityChecks(
  output: string,
  userInput: string,
  decisionSpace: AdesDecisionSpace | null,
): Promise<{ checks: AdesValidityCheckResult[]; structuredOutput: AdesStructuredOutput | null }> {
  const truncated = output.slice(0, 12000);
  const input = userInput.slice(0, 2000);

  let systemPrompt = ADES_VALIDITY_PROMPT;
  if (decisionSpace && decisionSpace.availableOptions.length > 0) {
    const dsBlock = [
      `DECISION SPACE (extracted from user input only — use this for C3 validation):`,
      `Available options: ${decisionSpace.availableOptions.join("; ")}`,
      `Prohibited moves: ${decisionSpace.prohibitedMoves.join("; ")}`,
      `Scope: ${decisionSpace.scopeDescription}`,
      `Confidence: ${decisionSpace.extractionConfidence}`,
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
      C3: "No Invented Options",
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
  if (c3Failed && decisionSpace && decisionSpace.availableOptions.length > 0) {
    const dsConstraint = [
      "",
      "DECISION SPACE CONSTRAINT (use for C3 repair — do not violate):",
      `Available options: ${decisionSpace.availableOptions.join("; ")}`,
      `Prohibited moves: ${decisionSpace.prohibitedMoves.join("; ")}`,
      `Scope: ${decisionSpace.scopeDescription}`,
      "The repaired decision must commit to exactly one of the available options listed above.",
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

export async function runAdesEnforcement(
  output: string,
  userInput: string,
  sessionId?: number,
): Promise<{ output: string; enforcement: AdesEnforcementResult }> {
  let currentOutput = output;
  let attempts = 0;
  let lastChecks: AdesValidityCheckResult[] = [];

  // TASK #590: Extract the decision space from user input ONCE before the enforcement loop.
  // This must not see the output — it defines the allowed option envelope independently.
  // Low-confidence extractions (no extractable options) produce null to avoid
  // falsely constraining valid sessions. Medium/high confidence extractions are used normally.
  const decisionSpace = await extractDecisionSpace(userInput);
  const effectiveDecisionSpace: AdesDecisionSpace | null =
    (decisionSpace.extractionConfidence === "low" && decisionSpace.availableOptions.length === 0)
      ? null
      : decisionSpace;

  if (sessionId) {
    await logSessionEvent(sessionId, "ades_decision_space_extracted", {
      availableOptions: decisionSpace.availableOptions,
      prohibitedMoves: decisionSpace.prohibitedMoves,
      scopeDescription: decisionSpace.scopeDescription,
      extractionConfidence: decisionSpace.extractionConfidence,
      effectiveSpaceApplied: effectiveDecisionSpace !== null,
    }).catch(() => {});
  }

  while (attempts < ADES_HARD_FAIL_CAP) {
    attempts++;

    // TASK #582: Extract the constraint environment for THIS attempt's output.
    // This runs inside the loop so that each repair attempt is evaluated against its own
    // content — repairs that successfully add layer coverage or a dominant constraint
    // will be recognized by the extraction gate on the next iteration.
    const constraintExtraction = await extractConstraints(currentOutput, userInput);

    const { checks, structuredOutput } = await runValidityChecks(currentOutput, userInput, effectiveDecisionSpace);

    // ── C2: Deterministic constraint extraction enforcement ───────────────
    // If the constraint extractor found no dominant constraint in the scenario,
    // C2 cannot pass regardless of what the LLM validity check says. A constraint
    // that cannot be extracted from the output is not operative.
    const c2Index = checks.findIndex(c => c.check.startsWith("C2"));
    if (c2Index !== -1 && checks[c2Index].passed && !constraintExtraction.dominantConstraint) {
      checks[c2Index] = {
        ...checks[c2Index],
        passed: false,
        reason: `Deterministic extraction found no identifiable dominant constraint. A constraint that cannot be extracted from the output cannot be operative. C2 forced to fail.`,
        failureCode: "C2",
      };
    }

    // ── C2 Causal Dominance Integration ─────────────────────────────────
    // After the extraction gate, run causal dominance test. If C2 passed the extraction
    // check but the causal test fails, downgrade C2 so it feeds the repair loop.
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
    // If the constraint extractor found zero items in any required layer, that layer is
    // absent — override any LLM pass for C5. The LLM cannot grant C5 a pass when the
    // extraction plainly shows a layer has no content.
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
          reason: `Deterministic layer extraction found ${missingLayers.join(", ")} layer(s) absent (no content extracted). Multi-layer parity requires all four layers to have extractable content. C5 forced to fail.`,
          failureCode: "C5",
        };
      }
    }
    // ────────────────────────────────────────────────────────────────────

    // TASK #582: structuredOutput is required for a valid pass.
    // If all C1–C7 checks pass but the LLM failed to extract the required decision fields
    // (singleDecision, dominantConstraint), the pass is incomplete and cannot produce the
    // required canonical output. Inject C0 BEFORE failedChecks is derived so the repair
    // loop receives the C0 failure reason and can produce targeted repair.
    const allC1toC7Passed = checks.every(c => c.passed);
    if (allC1toC7Passed && (!structuredOutput || !structuredOutput.singleDecision || !structuredOutput.dominantConstraint)) {
      checks.push({
        check: "C0 — Structured Output Required",
        passed: false,
        reason: "LLM did not extract required structured decision fields (singleDecision and/or dominantConstraint missing). Output must explicitly state the decision and dominant constraint.",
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
      // TASK #582: Deterministically structure the final output using extracted structuredOutput fields.
      // All passes through here have non-null structuredOutput with singleDecision and dominantConstraint.
      // buildAdesCanonicalOutput produces the required canonical structure.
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
      };

      if (sessionId) {
        await logSessionEvent(sessionId, "ades_enforcement_passed", {
          attempts,
          structuredOutput,
        }).catch(() => {});
      }

      return { output: finalOutput, enforcement };
    }

    if (attempts < ADES_HARD_FAIL_CAP) {
      const repaired = await repairOutput(currentOutput, failedChecks, effectiveDecisionSpace);
      currentOutput = repaired;
    }
  }

  // Hard-fail cap reached: assemble explicit hard-fail output (not prior output)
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
