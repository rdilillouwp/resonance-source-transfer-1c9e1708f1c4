import { callModel } from "./providers";
import type { Hypothesis, HypothesisGenerationResult } from "./hypothesis-generator";
import type { ProblemModel } from "./cognitive-model-builder";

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

export async function runAdversarialChallenge(
  userInput: string,
  problemModel: ProblemModel,
  hypothesisResult: HypothesisGenerationResult,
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
    model: "gpt-4.1-mini",
    messages: [
      { role: "system", content: ADVERSARIAL_CHALLENGE_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 2000,
    skipInspection: true,
  });

  let parsed: RawAdversarialResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawAdversarialResponse;
  } catch {
    console.warn("[adversarial-challenge] JSON parse failed, returning no-challenge result");
    return createNoChallengeResult(leadingHyp.id);
  }

  const challengeFindings: ChallengeCategory[] = Array.isArray(parsed.challenge_findings)
    ? parsed.challenge_findings.slice(0, 10).map(validateFinding).filter((f): f is ChallengeCategory => f !== null)
    : [];

  const assumptionFragility: AssumedFragility[] = Array.isArray(parsed.assumption_fragility)
    ? parsed.assumption_fragility.slice(0, 10).map(validateFragility).filter((a): a is AssumedFragility => a !== null)
    : [];

  const survivesChallenge = parsed.survives_challenge !== false;
  const requiresReselection = parsed.requires_reselection === true;
  const residualRiskSummary = typeof parsed.residual_risk_summary === "string"
    ? parsed.residual_risk_summary
    : "No residual risk summary provided";

  const criticalFindings = challengeFindings.filter(f => f.severity === "critical");
  const collapsedAssumptions = assumptionFragility.filter(a => a.fragility === "collapsed");
  const challengeImpactedDownstream = criticalFindings.length > 0 || collapsedAssumptions.length > 0 || requiresReselection;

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
  };
}

function createNoChallengeResult(hypothesisId?: string): AdversarialChallengeResult {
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

  lines.push("", `RESIDUAL RISK: ${result.residualRiskSummary}`);
  lines.push("");

  return lines.join("\n");
}
