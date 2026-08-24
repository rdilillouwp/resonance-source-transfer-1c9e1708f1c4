import { callModel } from "./providers";
import { COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS } from "./cognitive-timeout-resolver";
import type { Hypothesis, HypothesisGenerationResult } from "./hypothesis-generator";
import type { ProblemModel } from "./cognitive-model-builder";

export type MultiAngleAttackType = "contradiction_injection" | "hidden_variable_attack" | "incentive_misalignment" | "data_integrity_attack";

export interface MultiAngleAttack {
  attack_type: MultiAngleAttackType;
  attack_vector: string;
  failure_condition: string;
  impact_on_conclusion: string;
  credible: boolean;
  resolved: boolean;
}

export interface MultiAngleAdversarialResult {
  attacks: MultiAngleAttack[];
  unresolved_credible_count: number;
  forbids_single_selection: boolean;
  missing_attack_types: MultiAngleAttackType[];
  all_attack_types_present: boolean;
  executedAt: number;
  error?: string;
  // Task #856: cryptographic provider receipt(s) for the upstream model call(s)
  // executed for this multi-angle attack run. Empty when the function failed
  // before producing any successful upstream call.
  providerReceipts?: string[];
}

export interface AdversarialChallengeResult {
  challengedHypothesisId: string;
  challengeFindings: ChallengeCategory[];
  assumptionFragility: AssumedFragility[];
  survivesChallenge: boolean;
  requiresReselection: boolean;
  residualRiskSummary: string;
  reselectedHypothesisId: string | null;
  reselectionReason: string | null;
  challengeImpactedDownstream: boolean;
  challengedAt: number;
  multiAngleResult: MultiAngleAdversarialResult | null;
  // Task #856: aggregated provider receipts (primary challenge call plus all
  // multi-angle attack calls). Empty only if no upstream call succeeded.
  providerReceipts?: string[];
}

export interface ChallengeCategory {
  category: "contradictory_evidence" | "unsupported_assumption" | "alternative_explanation" | "failure_condition" | "overreach";
  finding: string;
  severity: "critical" | "significant" | "minor";
}

export interface AssumedFragility {
  assumption: string;
  fragility: "collapsed" | "weakened" | "held";
  reason: string;
}

interface RawAdversarialResponse {
  challenge_findings?: unknown[];
  assumption_fragility?: unknown[];
  survives_challenge?: unknown;
  requires_reselection?: unknown;
  residual_risk_summary?: unknown;
  reselected_hypothesis_id?: unknown;
  reselection_reason?: unknown;
}

interface RawFinding {
  category?: unknown;
  finding?: unknown;
  severity?: unknown;
}

interface RawFragility {
  assumption?: unknown;
  fragility?: unknown;
  reason?: unknown;
}

const VALID_CATEGORIES = new Set(["contradictory_evidence", "unsupported_assumption", "alternative_explanation", "failure_condition", "overreach"]);
const VALID_SEVERITIES = new Set(["critical", "significant", "minor"]);
const VALID_FRAGILITIES = new Set(["collapsed", "weakened", "held"]);

const ADVERSARIAL_CHALLENGE_PROMPT = `You are an adversarial hypothesis tester. Your job is to rigorously challenge the leading hypothesis by testing it against five categories of failure:

1. CONTRADICTORY EVIDENCE — Does any evidence from the input directly contradict this hypothesis?
2. UNSUPPORTED ASSUMPTIONS — Which assumptions does this hypothesis rely on that are not backed by stated facts?
3. ALTERNATIVE EXPLANATIONS — Could the same evidence support a fundamentally different conclusion?
4. FAILURE CONDITIONS — Under what realistic conditions would following this hypothesis lead to failure?
5. OVERREACH — Does this hypothesis claim more certainty than the evidence supports?

For each category, provide:
- finding: What you found
- severity: critical (undermines the hypothesis), significant (materially weakens it), minor (worth noting but doesn't change conclusion)

Also evaluate each key assumption:
- fragility: collapsed (proven wrong), weakened (questionable), held (still valid)

Then determine:
- survives_challenge: Does the hypothesis survive adversarial testing overall?
- requires_reselection: Should a different hypothesis be selected instead?
- residual_risk_summary: What risks remain even if this hypothesis is correct?
- reselected_hypothesis_id: If reselection needed, which hypothesis should replace it (by id)?
- reselection_reason: Why the reselection is warranted

Return ONLY valid JSON:
{
  "challenge_findings": [{"category": "...", "finding": "...", "severity": "critical|significant|minor"}],
  "assumption_fragility": [{"assumption": "...", "fragility": "collapsed|weakened|held", "reason": "..."}],
  "survives_challenge": true/false,
  "requires_reselection": true/false,
  "residual_risk_summary": "...",
  "reselected_hypothesis_id": null or "hyp_N",
  "reselection_reason": null or "..."
}`;

function validateFinding(raw: unknown): ChallengeCategory | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as RawFinding;
  if (typeof f.finding !== "string" || f.finding.length < 5) return null;
  return {
    category: typeof f.category === "string" && VALID_CATEGORIES.has(f.category)
      ? f.category as ChallengeCategory["category"]
      : "overreach",
    finding: f.finding,
    severity: typeof f.severity === "string" && VALID_SEVERITIES.has(f.severity)
      ? f.severity as ChallengeCategory["severity"]
      : "minor",
  };
}

function validateFragility(raw: unknown): AssumedFragility | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as RawFragility;
  if (typeof a.assumption !== "string") return null;
  return {
    assumption: a.assumption,
    fragility: typeof a.fragility === "string" && VALID_FRAGILITIES.has(a.fragility)
      ? a.fragility as AssumedFragility["fragility"]
      : "held",
    reason: typeof a.reason === "string" ? a.reason : "",
  };
}

function throwIfAdversarialAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const error = new Error("Adversarial challenge aborted");
  error.name = "AbortError";
  throw error;
}

export async function runAdversarialChallenge(
  userInput: string,
  problemModel: ProblemModel,
  hypothesisResult: HypothesisGenerationResult,
  signal?: AbortSignal,
): Promise<AdversarialChallengeResult> {
  const leadingHyp = hypothesisResult.hypotheses.find(
    h => h.id === hypothesisResult.selectedLeading
  ) || hypothesisResult.hypotheses[0];

  if (!leadingHyp) {
    return createNoChallengeResult();
  }

  const otherHyps = hypothesisResult.hypotheses
    .filter(h => h.id !== leadingHyp.id)
    .map(h => `[${h.id}] ${h.label}: ${h.summary}`)
    .join("\n");

  const userContent = [
    `USER INPUT:\n${userInput.slice(0, 2000)}`,
    "",
    `LEADING HYPOTHESIS [${leadingHyp.id}] "${leadingHyp.label}":`,
    leadingHyp.summary,
    `Evidence: ${leadingHyp.supportingEvidence.join("; ")}`,
    `Assumptions: ${leadingHyp.keyAssumptions.join("; ")}`,
    `Main Risk: ${leadingHyp.mainRisk}`,
    `Disconfirmation: ${leadingHyp.whatWouldDisconfirmIt}`,
    "",
    `PROBLEM MODEL KNOWNS: ${problemModel.knownFacts.join("; ")}`,
    `PROBLEM MODEL UNKNOWNS: ${problemModel.unknowns.join("; ")}`,
    `PROBLEM MODEL FAILURE MODES: ${problemModel.failureModes.join("; ")}`,
    "",
    otherHyps ? `ALTERNATIVE HYPOTHESES:\n${otherHyps}` : "",
  ].filter(Boolean).join("\n");

  const result = await callModel({
    provider: "openai",
    role: "adversarial_challenge",
    messages: [
      { role: "system", content: ADVERSARIAL_CHALLENGE_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 2000,
    skipInspection: true,
    // Task #907 — adversarial probes deliberately solicit independent
    // model samples; coalescing two concurrent probes would weaken the
    // protocol by reusing one execution as if it were two perspectives.
    noCoalesce: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  // Task #856: aggregate provider receipts across primary + all multi-angle calls.
  const aggregatedReceipts: string[] = [];
  if (result.providerRequestId) aggregatedReceipts.push(result.providerRequestId);

  let parsed: RawAdversarialResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawAdversarialResponse;
  } catch {
    console.warn("[adversarial-challenge] JSON parse failed, returning no-challenge result");
    // Task #856: a real upstream challenge call already executed — preserve
    // its receipt on the no-challenge fallback so attestation isn't lost.
    return createNoChallengeResult(leadingHyp.id, aggregatedReceipts);
  }

  const challengeFindings: ChallengeCategory[] = Array.isArray(parsed.challenge_findings)
    ? parsed.challenge_findings.slice(0, 10).map(validateFinding).filter((f): f is ChallengeCategory => f !== null)
    : [];

  const assumptionFragility: AssumedFragility[] = Array.isArray(parsed.assumption_fragility)
    ? parsed.assumption_fragility.slice(0, 10).map(validateFragility).filter((a): a is AssumedFragility => a !== null)
    : [];

  const survivesChallenge = parsed.survives_challenge === true;
  const requiresReselection = parsed.requires_reselection === true;
  const residualRiskSummary = typeof parsed.residual_risk_summary === "string"
    ? parsed.residual_risk_summary
    : "No residual risk summary provided";

  const criticalFindings = challengeFindings.filter(f => f.severity === "critical");
  const collapsedAssumptions = assumptionFragility.filter(a => a.fragility === "collapsed");
  let challengeImpactedDownstream = criticalFindings.length > 0 || collapsedAssumptions.length > 0 || requiresReselection;

  let reselectedHypothesisId: string | null = null;
  let reselectionReason: string | null = null;

  if (requiresReselection) {
    reselectedHypothesisId = typeof parsed.reselected_hypothesis_id === "string"
      ? parsed.reselected_hypothesis_id
      : hypothesisResult.hypotheses.find(h => h.id !== leadingHyp.id)?.id || null;
    reselectionReason = typeof parsed.reselection_reason === "string"
      ? parsed.reselection_reason
      : "Leading hypothesis failed adversarial challenge";
  }

  let multiAngleResult: MultiAngleAdversarialResult | null = null;
  try {
    const allAttacks: MultiAngleAttack[] = [];
    const perHypothesisComplete: boolean[] = [];
    const ALL_REQUIRED_TYPES: MultiAngleAttackType[] = ["contradiction_injection", "hidden_variable_attack", "incentive_misalignment", "data_integrity_attack"];

    const multiAngleReceipts: string[] = [];
    const leadingAttacks = await runMultiAngleAttacks(userInput, problemModel, leadingHyp, hypothesisResult, signal);
    allAttacks.push(...leadingAttacks.attacks);
    perHypothesisComplete.push(leadingAttacks.all_attack_types_present);
    if (leadingAttacks.providerReceipts) {
      aggregatedReceipts.push(...leadingAttacks.providerReceipts);
      multiAngleReceipts.push(...leadingAttacks.providerReceipts);
    }
    if (!leadingAttacks.all_attack_types_present) {
      console.warn(`[adversarial-challenge] Leading hypothesis ${leadingHyp.id} missing attack types: ${leadingAttacks.missing_attack_types.join(", ")}`);
    }

    const strongCompetitors = hypothesisResult.hypotheses.filter(
      h => h.id !== leadingHyp.id && h.relativeStrengthInitial === "strong"
    );
    for (const competitor of strongCompetitors.slice(0, 2)) {
      try {
        const competitorAttacks = await runMultiAngleAttacks(userInput, problemModel, competitor, hypothesisResult, signal);
        allAttacks.push(...competitorAttacks.attacks);
        perHypothesisComplete.push(competitorAttacks.all_attack_types_present);
        if (competitorAttacks.providerReceipts) {
          aggregatedReceipts.push(...competitorAttacks.providerReceipts);
          multiAngleReceipts.push(...competitorAttacks.providerReceipts);
        }
        if (!competitorAttacks.all_attack_types_present) {
          console.warn(`[adversarial-challenge] Competitor ${competitor.id} missing attack types: ${competitorAttacks.missing_attack_types.join(", ")}`);
        }
      } catch (error) {
        throwIfAdversarialAborted(signal);
        perHypothesisComplete.push(false);
        console.warn(`[adversarial-challenge] Multi-angle attacks failed for competitor ${competitor.id}`);
      }
    }

    resolveAttacksAgainstFindings(allAttacks, challengeFindings, assumptionFragility, survivesChallenge);

    const credibleUnresolved = allAttacks.filter(a => a.credible && !a.resolved).length;
    const allPresentTypes = new Set(allAttacks.map(a => a.attack_type));
    const allMissingTypes = ALL_REQUIRED_TYPES.filter(t => !allPresentTypes.has(t));
    const everyHypothesisHasAllTypes = perHypothesisComplete.every(c => c);
    multiAngleResult = {
      attacks: allAttacks,
      unresolved_credible_count: credibleUnresolved,
      forbids_single_selection: credibleUnresolved > 0,
      missing_attack_types: allMissingTypes,
      all_attack_types_present: allMissingTypes.length === 0 && everyHypothesisHasAllTypes,
      executedAt: Date.now(),
      // Receipts here cover only multi-angle attack calls; aggregated receipts
      // (primary + multi-angle) are attached to AdversarialChallengeResult.
      providerReceipts: multiAngleReceipts,
    };

    if (multiAngleResult.unresolved_credible_count > 0) {
      challengeImpactedDownstream = true;
    }
  } catch (maErr: unknown) {
    throwIfAdversarialAborted(signal);
    const maErrMsg = maErr instanceof Error ? maErr.message : String(maErr);
    console.error("[adversarial-challenge] Multi-angle attacks failed:", maErrMsg);
    const ALL_REQUIRED_TYPES_ERR: MultiAngleAttackType[] = ["contradiction_injection", "hidden_variable_attack", "incentive_misalignment", "data_integrity_attack"];
    multiAngleResult = {
      attacks: [],
      unresolved_credible_count: 0,
      forbids_single_selection: false,
      missing_attack_types: ALL_REQUIRED_TYPES_ERR,
      all_attack_types_present: false,
      executedAt: Date.now(),
      error: `Layer 4 execution failed: ${maErrMsg.slice(0, 300)}`,
    };
  }

  return {
    challengedHypothesisId: leadingHyp.id,
    challengeFindings,
    assumptionFragility,
    survivesChallenge,
    requiresReselection,
    residualRiskSummary,
    reselectedHypothesisId,
    reselectionReason,
    challengeImpactedDownstream,
    challengedAt: Date.now(),
    multiAngleResult,
    providerReceipts: aggregatedReceipts,
  };
}

function createNoChallengeResult(hypothesisId?: string, providerReceipts: string[] = []): AdversarialChallengeResult {
  return {
    challengedHypothesisId: hypothesisId || "none",
    challengeFindings: [{
      category: "overreach",
      finding: "Adversarial challenge could not be executed — hypothesis validity is unverified",
      severity: "significant",
    }],
    assumptionFragility: [],
    survivesChallenge: false,
    requiresReselection: false,
    residualRiskSummary: "Adversarial challenge failed to execute — hypothesis is unvalidated and must be treated as unverified",
    reselectedHypothesisId: null,
    reselectionReason: null,
    challengeImpactedDownstream: true,
    challengedAt: Date.now(),
    multiAngleResult: null,
    providerReceipts,
  };
}

function computeTokenOverlap(a: string, b: string): number {
  const tokenize = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(t => t.length > 2));
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  return overlap / Math.min(tokensA.size, tokensB.size);
}

function validateAttackDistinctness(attacks: MultiAngleAttack[]): void {
  const OVERLAP_THRESHOLD = 0.7;

  for (let i = 0; i < attacks.length; i++) {
    for (let j = i + 1; j < attacks.length; j++) {
      const a = attacks[i];
      const b = attacks[j];

      if (a.attack_type === b.attack_type) continue;

      const vectorOverlap = computeTokenOverlap(a.attack_vector, b.attack_vector);
      const failureOverlap = computeTokenOverlap(a.failure_condition, b.failure_condition);
      const avgOverlap = (vectorOverlap + failureOverlap) / 2;

      if (avgOverlap >= OVERLAP_THRESHOLD) {
        console.warn(
          `[adversarial-challenge] DISTINCTNESS VIOLATION: attacks [${a.attack_type}] and [${b.attack_type}] have ${(avgOverlap * 100).toFixed(0)}% semantic overlap — marking as non-credible duplicates`
        );
        b.credible = false;
        b.impact_on_conclusion = `[DUPLICATE INVALIDATED — ${(avgOverlap * 100).toFixed(0)}% overlap with ${a.attack_type}] ${b.impact_on_conclusion}`;
      }
    }
  }
}

function resolveAttacksAgainstFindings(
  attacks: MultiAngleAttack[],
  challengeFindings: ChallengeCategory[],
  assumptionFragility: AssumedFragility[],
  survivesChallenge: boolean,
): void {
  const heldAssumptions = new Set(
    assumptionFragility.filter(a => a.fragility === "held").map(a => a.assumption.toLowerCase())
  );
  const minorFindings = challengeFindings.filter(f => f.severity === "minor");

  for (const attack of attacks) {
    if (!attack.credible) {
      attack.resolved = true;
      continue;
    }

    if (attack.attack_type === "contradiction_injection") {
      const contradictionFindings = challengeFindings.filter(f => f.category === "contradictory_evidence");
      if (contradictionFindings.length === 0 && survivesChallenge) {
        attack.resolved = true;
      }
    }

    if (attack.attack_type === "hidden_variable_attack") {
      const isAddressedByHeldAssumption = heldAssumptions.size > 0 &&
        [...heldAssumptions].some(a => attack.attack_vector.toLowerCase().includes(a) || attack.failure_condition.toLowerCase().includes(a));
      if (isAddressedByHeldAssumption) {
        attack.resolved = true;
      }
    }

    if (attack.attack_type === "incentive_misalignment") {
      const isMinorSeverity = minorFindings.some(
        f => f.finding.toLowerCase().includes("incentive") || f.finding.toLowerCase().includes("alignment")
      );
      if (isMinorSeverity && survivesChallenge) {
        attack.resolved = true;
      }
    }

    if (attack.attack_type === "data_integrity_attack") {
      const verificationFindings = challengeFindings.filter(f => f.category === "unsupported_assumption");
      if (verificationFindings.length === 0 && survivesChallenge) {
        attack.resolved = true;
      }
    }
  }
}

const MULTI_ANGLE_ATTACK_PROMPT = `You are a multi-angle adversarial reasoning engine. Your job is to attack a hypothesis from four distinct angles. Each attack must represent a genuinely different reasoning path — not a rephrasing of the same objection.

FOUR REQUIRED ATTACK ANGLES:

1. CONTRADICTION INJECTION: Introduce a plausible fact or condition that, if true, would directly contradict the hypothesis. This must be a specific, testable claim — not a vague "what if things are different."

2. HIDDEN VARIABLE ATTACK: Identify a variable or factor NOT considered in the hypothesis that could fundamentally change the conclusion. This must be a specific, named variable with a concrete mechanism of impact.

3. INCENTIVE MISALIGNMENT: Identify whose incentives are assumed to be aligned but may not be. Show how misaligned incentives could produce a different outcome than the hypothesis predicts.

4. DATA INTEGRITY ATTACK: Challenge the quality, completeness, or reliability of the evidence the hypothesis depends on. Show how flawed or incomplete data could lead to the wrong conclusion.

For EACH attack, provide:
- attack_vector: The specific attack (2-3 sentences)
- failure_condition: Under what specific condition does this attack succeed in invalidating the hypothesis
- impact_on_conclusion: How the conclusion changes if this attack succeeds
- credible: Is this attack genuinely plausible (true) or only theoretically possible (false)

Return ONLY valid JSON:
{
  "attacks": [
    {
      "attack_type": "contradiction_injection",
      "attack_vector": "...",
      "failure_condition": "...",
      "impact_on_conclusion": "...",
      "credible": true
    },
    {
      "attack_type": "hidden_variable_attack",
      "attack_vector": "...",
      "failure_condition": "...",
      "impact_on_conclusion": "...",
      "credible": true
    },
    {
      "attack_type": "incentive_misalignment",
      "attack_vector": "...",
      "failure_condition": "...",
      "impact_on_conclusion": "...",
      "credible": true
    },
    {
      "attack_type": "data_integrity_attack",
      "attack_vector": "...",
      "failure_condition": "...",
      "impact_on_conclusion": "...",
      "credible": true
    }
  ]
}

CRITICAL: Each attack MUST introduce a genuinely distinct reasoning path. Attacks that merely rephrase the same concern from different angles will be rejected.`;

const VALID_ATTACK_TYPES = new Set(["contradiction_injection", "hidden_variable_attack", "incentive_misalignment", "data_integrity_attack"]);

interface RawMultiAngleAttack {
  attack_type?: unknown;
  attack_vector?: unknown;
  failure_condition?: unknown;
  impact_on_conclusion?: unknown;
  credible?: unknown;
}

function validateMultiAngleAttack(raw: unknown): MultiAngleAttack | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as RawMultiAngleAttack;
  if (typeof a.attack_vector !== "string" || a.attack_vector.length < 10) return null;
  if (typeof a.failure_condition !== "string" || a.failure_condition.length < 5) return null;

  return {
    attack_type: typeof a.attack_type === "string" && VALID_ATTACK_TYPES.has(a.attack_type)
      ? a.attack_type as MultiAngleAttackType
      : "contradiction_injection",
    attack_vector: a.attack_vector,
    failure_condition: a.failure_condition,
    impact_on_conclusion: typeof a.impact_on_conclusion === "string" ? a.impact_on_conclusion : "Impact not determined",
    credible: a.credible === true,
    resolved: false,
  };
}

async function runMultiAngleAttacks(
  userInput: string,
  problemModel: ProblemModel,
  leadingHyp: Hypothesis,
  hypothesisResult: HypothesisGenerationResult,
  signal?: AbortSignal,
): Promise<MultiAngleAdversarialResult> {
  throwIfAdversarialAborted(signal);
  const otherHyps = hypothesisResult.hypotheses
    .filter(h => h.id !== leadingHyp.id)
    .map(h => `[${h.id}] ${h.label}: ${h.summary}`)
    .join("\n");

  const userContent = [
    `USER INPUT:\n${userInput.slice(0, 1500)}`,
    "",
    `HYPOTHESIS UNDER ATTACK [${leadingHyp.id}] "${leadingHyp.label}":`,
    leadingHyp.summary,
    `Evidence: ${leadingHyp.supportingEvidence.join("; ")}`,
    `Assumptions: ${leadingHyp.keyAssumptions.join("; ")}`,
    `Main Risk: ${leadingHyp.mainRisk}`,
    "",
    `KNOWN FACTS: ${problemModel.knownFacts.join("; ")}`,
    `CONSTRAINTS: ${problemModel.constraints.join("; ")}`,
    `FAILURE MODES: ${problemModel.failureModes.join("; ")}`,
    "",
    otherHyps ? `COMPETING HYPOTHESES:\n${otherHyps}` : "",
  ].filter(Boolean).join("\n");

  const result = await callModel({
    provider: "openai",
    role: "adversarial_multi_angle",
    messages: [
      { role: "system", content: MULTI_ANGLE_ATTACK_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 2000,
    skipInspection: true,
    // Task #907 — multi-angle attacks must remain independent samples.
    noCoalesce: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  let parsed: { attacks?: unknown[] };
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned);
  } catch (err: unknown) {
    console.warn('[ADVERSARIAL-CHALLENGE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    /* non-fatal: JSON parse failed on multi-angle attack call — returns empty attack set so analysis continues */
    return { attacks: [], unresolved_credible_count: 0, forbids_single_selection: false, missing_attack_types: ["contradiction_injection", "hidden_variable_attack", "incentive_misalignment", "data_integrity_attack"], all_attack_types_present: false, executedAt: Date.now(), providerReceipts: result.providerRequestId ? [result.providerRequestId] : [] };
  }

  const attacks: MultiAngleAttack[] = Array.isArray(parsed.attacks)
    ? parsed.attacks.slice(0, 6).map(validateMultiAngleAttack).filter((a): a is MultiAngleAttack => a !== null)
    : [];

  validateAttackDistinctness(attacks);

  const credible_attacks = attacks.filter(a => a.credible);
  const unresolved_credible_count = credible_attacks.filter(a => !a.resolved).length;
  const forbids_single_selection = unresolved_credible_count > 0;

  const presentTypes = new Set(attacks.map(a => a.attack_type));
  const REQUIRED_TYPES: MultiAngleAttackType[] = ["contradiction_injection", "hidden_variable_attack", "incentive_misalignment", "data_integrity_attack"];
  const missingTypes = REQUIRED_TYPES.filter(t => !presentTypes.has(t));

  return {
    attacks,
    unresolved_credible_count,
    forbids_single_selection,
    missing_attack_types: missingTypes,
    all_attack_types_present: missingTypes.length === 0,
    executedAt: Date.now(),
    providerReceipts: result.providerRequestId ? [result.providerRequestId] : [],
  };
}

export function formatAdversarialResultForContext(result: AdversarialChallengeResult): string {
  const lines: string[] = [
    "ADVERSARIAL CHALLENGE RESULT:",
    "",
    `Challenged: ${result.challengedHypothesisId}`,
    `Survives: ${result.survivesChallenge ? "YES" : "NO"}`,
  ];

  if (result.requiresReselection) {
    lines.push(`RESELECTION REQUIRED: ${result.reselectedHypothesisId} — ${result.reselectionReason}`);
  }

  if (result.challengeFindings.length > 0) {
    lines.push("", "FINDINGS:");
    for (const f of result.challengeFindings) {
      lines.push(`  [${f.severity.toUpperCase()}] ${f.category}: ${f.finding}`);
    }
  }

  if (result.assumptionFragility.length > 0) {
    const nonHeld = result.assumptionFragility.filter(a => a.fragility !== "held");
    if (nonHeld.length > 0) {
      lines.push("", "FRAGILE ASSUMPTIONS:");
      for (const a of nonHeld) {
        lines.push(`  [${a.fragility.toUpperCase()}] ${a.assumption}: ${a.reason}`);
      }
    }
  }

  lines.push("", "MULTI-ANGLE ADVERSARIAL ATTACKS (LAYER 4 — HARD MODE):");
  if (result.multiAngleResult && result.multiAngleResult.attacks.length > 0) {
    for (const attack of result.multiAngleResult.attacks) {
      const statusTag = attack.credible ? (attack.resolved ? "RESOLVED" : "UNRESOLVED") : "NON-CREDIBLE";
      lines.push(`  [${attack.attack_type.toUpperCase().replace(/_/g, " ")}] (${statusTag})`);
      lines.push(`    Vector: ${attack.attack_vector}`);
      lines.push(`    Failure Condition: ${attack.failure_condition}`);
      lines.push(`    Impact: ${attack.impact_on_conclusion}`);
    }
    if (result.multiAngleResult.unresolved_credible_count > 0) {
      lines.push(`  UNRESOLVED CREDIBLE ATTACKS: ${result.multiAngleResult.unresolved_credible_count}`);
    }
    if (result.multiAngleResult.forbids_single_selection) {
      lines.push("  ⚠ SINGLE HYPOTHESIS SELECTION FORBIDDEN — unresolved credible attacks remain");
    }
    if (!result.multiAngleResult.all_attack_types_present) {
      lines.push(`  ⚠ MISSING ATTACK TYPES: ${result.multiAngleResult.missing_attack_types.join(", ")}`);
    }
  } else if (result.multiAngleResult && result.multiAngleResult.error) {
    lines.push(`  [ERROR — Layer 4 adversarial execution failed: ${result.multiAngleResult.error}]`);
    lines.push("  ⚠ ALL FOUR ATTACK TYPES MISSING: contradiction_injection, hidden_variable_attack, incentive_misalignment, data_integrity_attack");
  } else if (result.multiAngleResult && result.multiAngleResult.attacks.length === 0) {
    lines.push("  [DEGRADED — Multi-angle attack generation produced no attacks. Adversarial hard mode incomplete.]");
    lines.push("  ⚠ ALL FOUR ATTACK TYPES MISSING: contradiction_injection, hidden_variable_attack, incentive_misalignment, data_integrity_attack");
  } else {
    lines.push("  [MISSING — Multi-angle adversarial attacks did not execute. Layer 4 validation incomplete.]");
  }

  lines.push("", `RESIDUAL RISK: ${result.residualRiskSummary}`);
  lines.push("");

  return lines.join("\n");
}
