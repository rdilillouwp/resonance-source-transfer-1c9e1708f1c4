import type { ProblemModel } from "./cognitive-model-builder";
import type { HypothesisGenerationResult } from "./hypothesis-generator";
import type { AdversarialChallengeResult } from "./adversarial-challenge";

export interface UncertaintyMap {
  supportedClaims: SupportedClaim[];
  assumptionsInPlay: ActiveAssumption[];
  uncertainButRelevant: string[];
  criticalUnknowns: string[];
  fragileInferences: FragileInference[];
  confidenceLevelByAxis: AxisConfidence[];
  overallCertaintyScore: number;
  certificationEligible: boolean;
  certificationBlockers: string[];
  generatedAt: number;
}

export interface SupportedClaim {
  claim: string;
  supportStrength: "strong" | "moderate" | "weak";
  source: string;
}

export interface ActiveAssumption {
  assumption: string;
  status: "holding" | "weakened" | "collapsed";
  impact: "high" | "medium" | "low";
}

export interface FragileInference {
  inference: string;
  fragility: "high" | "medium";
  dependsOn: string;
}

export interface AxisConfidence {
  axis: string;
  confidence: "high" | "medium" | "low";
  reason: string;
}

export function buildUncertaintyMap(
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  adversarialResult: AdversarialChallengeResult | null,
): UncertaintyMap {
  const supportedClaims: SupportedClaim[] = [];
  const assumptionsInPlay: ActiveAssumption[] = [];
  const uncertainButRelevant: string[] = [];
  const criticalUnknowns: string[] = [];
  const fragileInferences: FragileInference[] = [];
  const confidenceLevelByAxis: AxisConfidence[] = [];
  const certificationBlockers: string[] = [];

  if (problemModel) {
    for (const fact of problemModel.knownFacts) {
      supportedClaims.push({
        claim: fact,
        supportStrength: "strong",
        source: "user_input",
      });
    }

    for (const assumption of problemModel.assumptions) {
      assumptionsInPlay.push({
        assumption: assumption.text,
        status: assumption.fragility === "fragile" ? "weakened" : "holding",
        impact: assumption.fragility === "fragile" ? "high" : (assumption.type === "implicit" ? "medium" : "low"),
      });
    }

    for (const unknown of problemModel.unknowns) {
      const isCritical = problemModel.decisionAxes.some(
        axis => unknown.toLowerCase().includes(axis.toLowerCase().split(" ")[0]) ||
                axis.toLowerCase().includes(unknown.toLowerCase().split(" ")[0])
      );
      if (isCritical) {
        criticalUnknowns.push(unknown);
      } else {
        uncertainButRelevant.push(unknown);
      }
    }

    for (const axis of problemModel.decisionAxes) {
      const hasEvidence = problemModel.knownFacts.some(
        f => f.toLowerCase().includes(axis.toLowerCase().split(" ")[0])
      );
      const hasUnknown = problemModel.unknowns.some(
        u => u.toLowerCase().includes(axis.toLowerCase().split(" ")[0])
      );
      confidenceLevelByAxis.push({
        axis,
        confidence: hasEvidence && !hasUnknown ? "high" : (hasEvidence ? "medium" : "low"),
        reason: hasEvidence
          ? (hasUnknown ? "Evidence exists but unknowns remain" : "Supported by stated facts")
          : "No direct evidence in input",
      });
    }

    for (const link of problemModel.causalLinks) {
      if (link.strength === "weak") {
        fragileInferences.push({
          inference: `${link.from} → ${link.to}`,
          fragility: "high",
          dependsOn: `Causal link strength: ${link.strength}`,
        });
      }
    }
  }

  if (adversarialResult) {
    for (const af of adversarialResult.assumptionFragility) {
      const existing = assumptionsInPlay.find(
        a => a.assumption.toLowerCase().includes(af.assumption.toLowerCase().slice(0, 30))
      );
      if (existing) {
        if (af.fragility === "collapsed") existing.status = "collapsed";
        else if (af.fragility === "weakened" && existing.status === "holding") existing.status = "weakened";
      } else {
        assumptionsInPlay.push({
          assumption: af.assumption,
          status: af.fragility === "collapsed" ? "collapsed" : (af.fragility === "weakened" ? "weakened" : "holding"),
          impact: af.fragility === "collapsed" ? "high" : "medium",
        });
      }
    }

    for (const finding of adversarialResult.challengeFindings) {
      if (finding.severity === "critical") {
        fragileInferences.push({
          inference: finding.finding,
          fragility: "high",
          dependsOn: `Adversarial challenge: ${finding.category}`,
        });
      }
    }

    if (!adversarialResult.survivesChallenge) {
      certificationBlockers.push("Leading hypothesis did not survive adversarial challenge");
    }
    if (adversarialResult.requiresReselection) {
      certificationBlockers.push("Hypothesis reselection was required after adversarial challenge");
    }
  }

  if (hypothesisResult && hypothesisResult.hypotheses.length > 1) {
    const strongHyps = hypothesisResult.hypotheses.filter(h => h.relativeStrengthInitial === "strong");
    if (strongHyps.length > 1) {
      certificationBlockers.push(`Multiple strong competing hypotheses (${strongHyps.length}) — unresolved hypothesis conflict`);
    }
  }

  const collapsedAssumptions = assumptionsInPlay.filter(a => a.status === "collapsed" && a.impact === "high");
  if (collapsedAssumptions.length > 0) {
    certificationBlockers.push(`${collapsedAssumptions.length} critical assumption(s) collapsed`);
  }

  if (criticalUnknowns.length >= 3) {
    certificationBlockers.push(`${criticalUnknowns.length} critical unknowns unresolved`);
  }

  const lowConfidenceAxes = confidenceLevelByAxis.filter(a => a.confidence === "low");
  if (lowConfidenceAxes.length > confidenceLevelByAxis.length / 2 && confidenceLevelByAxis.length > 0) {
    certificationBlockers.push(`Low confidence on majority of decision axes (${lowConfidenceAxes.length}/${confidenceLevelByAxis.length})`);
  }

  const overallCertaintyScore = computeOverallCertainty(
    supportedClaims,
    assumptionsInPlay,
    criticalUnknowns,
    fragileInferences,
    confidenceLevelByAxis,
    adversarialResult,
  );

  const certificationEligible = certificationBlockers.length === 0 && overallCertaintyScore >= 40;

  return {
    supportedClaims,
    assumptionsInPlay,
    uncertainButRelevant,
    criticalUnknowns,
    fragileInferences,
    confidenceLevelByAxis,
    overallCertaintyScore,
    certificationEligible,
    certificationBlockers,
    generatedAt: Date.now(),
  };
}

function computeOverallCertainty(
  supportedClaims: SupportedClaim[],
  assumptions: ActiveAssumption[],
  criticalUnknowns: string[],
  fragileInferences: FragileInference[],
  axisConfidence: AxisConfidence[],
  adversarialResult: AdversarialChallengeResult | null,
): number {
  let score = 50;

  const strongClaims = supportedClaims.filter(c => c.supportStrength === "strong").length;
  score += Math.min(20, strongClaims * 4);

  const collapsedCount = assumptions.filter(a => a.status === "collapsed").length;
  const weakenedCount = assumptions.filter(a => a.status === "weakened").length;
  score -= collapsedCount * 15;
  score -= weakenedCount * 5;

  score -= criticalUnknowns.length * 8;

  const highFragility = fragileInferences.filter(f => f.fragility === "high").length;
  score -= highFragility * 7;

  if (axisConfidence.length > 0) {
    const avgConfidence = axisConfidence.reduce((sum, a) => {
      return sum + (a.confidence === "high" ? 3 : a.confidence === "medium" ? 2 : 1);
    }, 0) / axisConfidence.length;
    score += (avgConfidence - 2) * 10;
  }

  if (adversarialResult) {
    if (!adversarialResult.survivesChallenge) score -= 20;
    if (adversarialResult.requiresReselection) score -= 10;
    const criticalFindings = adversarialResult.challengeFindings.filter(f => f.severity === "critical").length;
    score -= criticalFindings * 8;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function formatUncertaintyMapForContext(map: UncertaintyMap): string {
  const lines: string[] = [
    "UNCERTAINTY MAP:",
    "",
    `Overall Certainty: ${map.overallCertaintyScore}%`,
    `Certification Eligible: ${map.certificationEligible ? "YES" : "NO"}`,
  ];

  if (map.certificationBlockers.length > 0) {
    lines.push("CERTIFICATION BLOCKERS:");
    for (const b of map.certificationBlockers) {
      lines.push(`  ✗ ${b}`);
    }
  }

  if (map.criticalUnknowns.length > 0) {
    lines.push("", "CRITICAL UNKNOWNS:");
    for (const u of map.criticalUnknowns) {
      lines.push(`  ? ${u}`);
    }
  }

  const nonHoldingAssumptions = map.assumptionsInPlay.filter(a => a.status !== "holding");
  if (nonHoldingAssumptions.length > 0) {
    lines.push("", "FRAGILE/COLLAPSED ASSUMPTIONS:");
    for (const a of nonHoldingAssumptions) {
      lines.push(`  [${a.status.toUpperCase()}] ${a.assumption} (impact: ${a.impact})`);
    }
  }

  if (map.fragileInferences.length > 0) {
    lines.push("", "FRAGILE INFERENCES:");
    for (const f of map.fragileInferences) {
      lines.push(`  [${f.fragility.toUpperCase()}] ${f.inference} — depends on: ${f.dependsOn}`);
    }
  }

  if (map.confidenceLevelByAxis.length > 0) {
    lines.push("", "CONFIDENCE BY AXIS:");
    for (const a of map.confidenceLevelByAxis) {
      lines.push(`  ${a.axis}: ${a.confidence.toUpperCase()} — ${a.reason}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}
