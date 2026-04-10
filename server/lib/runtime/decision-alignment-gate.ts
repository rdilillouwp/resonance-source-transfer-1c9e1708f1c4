/**
 * AlignmentResult: internal verdict from the decision-alignment gate.
 * NOTE: `alignmentVerdict` describes alignment quality ("certified"=pass, "degraded"=partial, "failed"=fail).
 * This is distinct from the delivery outputStatus vocabulary in report-state.ts ("delivered"/"withheld"/etc).
 * Do NOT conflate these — this is an internal alignment quality classification, not a session delivery state.
 * @deprecated Use alignmentVerdict instead of outputStatus for new code.
 */
export type AlignmentVerdict = "certified" | "degraded" | "failed";

export interface AlignmentResult {
  aligned: boolean;
  alignmentScore: number;
  unsupportedClaims: string[];
  /** Internal alignment quality verdict. NOT the same as session outputStatus delivery vocabulary. */
  outputStatus: AlignmentVerdict;
}

export function evaluateDecisionAlignment(
  finalOutput: string,
  phaseOutputs: string[],
  userInput: string,
  routeType: string
): AlignmentResult {
  if (routeType !== "decision") {
    return { aligned: true, alignmentScore: 1.0, unsupportedClaims: [], outputStatus: "certified" };
  }

  if (phaseOutputs.length === 0 || !finalOutput) {
    return { aligned: true, alignmentScore: 1.0, unsupportedClaims: [], outputStatus: "certified" };
  }

  const decisions = extractDecisionClaims(finalOutput);
  if (decisions.length === 0) {
    return { aligned: true, alignmentScore: 1.0, unsupportedClaims: [], outputStatus: "certified" };
  }

  const evidenceCorpus = phaseOutputs.join("\n").toLowerCase();
  const unsupportedClaims: string[] = [];

  for (const claim of decisions) {
    const claimWords = extractClaimKeywords(claim);
    if (claimWords.length === 0) continue;

    let evidenceHits = 0;
    for (const word of claimWords) {
      if (evidenceCorpus.includes(word)) evidenceHits++;
    }

    const coverage = evidenceHits / claimWords.length;
    if (coverage < 0.3) {
      unsupportedClaims.push(claim);
    }
  }

  const alignmentScore = decisions.length > 0
    ? 1 - (unsupportedClaims.length / decisions.length)
    : 1.0;

  let outputStatus: AlignmentResult["outputStatus"] = "certified";
  if (alignmentScore < 0.5) {
    outputStatus = "failed";
  } else if (alignmentScore < 0.8) {
    outputStatus = "degraded";
  }

  return {
    aligned: unsupportedClaims.length === 0,
    alignmentScore,
    unsupportedClaims,
    outputStatus,
  };
}

function extractDecisionClaims(output: string): string[] {
  const claims: string[] = [];

  const recommendPattern = /\b(recommend|suggest|advise|should|must|verdict|conclusion|determination|assessment)\b[^.!?\n]{10,}[.!?]/gi;
  const matches = output.match(recommendPattern);
  if (matches) {
    for (const m of matches.slice(0, 10)) {
      claims.push(m.trim());
    }
  }

  const bulletRecommendations = output.match(/^[\s]*[-•*]\s*(recommend|suggest|should|must|verdict)[^.!?\n]+[.!?]?/gim);
  if (bulletRecommendations) {
    for (const b of bulletRecommendations.slice(0, 5)) {
      claims.push(b.trim());
    }
  }

  return [...new Set(claims)];
}

function extractClaimKeywords(claim: string): string[] {
  const stopWords = new Set([
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "have", "has",
    "had", "do", "does", "did", "will", "would", "could", "should", "may",
    "might", "can", "to", "of", "in", "for", "on", "with", "at", "by", "from",
    "as", "this", "that", "these", "those", "it", "its", "and", "or", "but",
    "not", "recommend", "suggest", "advise", "must", "strongly", "clearly",
    "verdict", "conclusion", "determination", "assessment",
  ]);

  return claim
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 3 && !stopWords.has(w));
}
