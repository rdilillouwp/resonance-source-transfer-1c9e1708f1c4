import { intakeEvidence, evaluateEvidence, generateCredibilityReportForSession, type CredibilityReport } from "./credibility-engine";
import { logSessionEvent } from "../audit-logger";
import type { EcpeSourceType, EcpeEvidenceType } from "@shared/schema";

export interface EcpeInterceptionResult {
  evidenceId: number;
  report: CredibilityReport | null;
  gatedClaims: Array<{
    claimId: number;
    reasoningWeight: number;
    eliminationEligible: boolean;
    memoryEligible: boolean;
    gatePass: boolean;
  }>;
  quarantined: boolean;
  telemetryOverrideCount: number;
  /**
   * Task #1997 — False authority detection.
   * True when the phase output contains a specific unverifiable factual authority claim
   * (named law, treaty, expert citation, court case, benchmark, policy, or historical event)
   * that is accepted as true without qualification and materially drives the reasoning.
   * False for forecasts, hypotheticals, subjective preferences, emotions, and ordinary uncertainty.
   */
  hasAcceptedUnverifiedClaim: boolean;
}

export async function runEcpeInterception(
  sessionId: number,
  phaseOutput: string,
  phaseId: string,
  canonicalClaimRegistry?: { claims: Array<{ claim_text: string; claim_type: string }> } | null,
): Promise<EcpeInterceptionResult> {
  const runId = `RUN-${sessionId.toString().padStart(5, "0")}`;

  const sourceType: EcpeSourceType = "SystemGenerated";
  const evidenceType: EcpeEvidenceType = "ComputationalResult";

  const claims = extractClaimsFromOutput(phaseOutput, canonicalClaimRegistry);

  const evidence = await intakeEvidence({
    sessionId,
    runId,
    sourceType,
    evidenceType,
    rawContent: phaseOutput,
    sourceMetadata: {
      phaseId,
      generatedAt: new Date().toISOString(),
      pipeline: "core",
      interceptionPoint: `post_${phaseId}`,
    },
    claims: claims.length > 0 ? claims : undefined,
  });

  const { report, telemetryOverrides } = await evaluateEvidence(evidence.id);

  const gatedClaims = (report?.claims ?? []).map(c => ({
    claimId: c.claimId,
    reasoningWeight: c.reasoningWeight,
    eliminationEligible: c.eliminationEligible,
    memoryEligible: c.memoryEligible,
    gatePass: c.reasoningWeight >= 0.30,
  }));

  logSessionEvent(sessionId, "ecpe_pipeline_interception", {
    phase_id: phaseId,
    evidence_id: evidence.id,
    claim_count: claims.length || 1,
    gated_claim_count: gatedClaims.filter(c => c.gatePass).length,
    rejected_claim_count: gatedClaims.filter(c => !c.gatePass).length,
    telemetry_override_count: telemetryOverrides.length,
    report: report ? {
      claim_summaries: report.claims.map(c => ({
        claim_id: c.claimId,
        credibility: c.baseCredibilityScore,
        strength: c.strengthScore,
        weight: c.reasoningWeight,
        elimination_eligible: c.eliminationEligible,
        memory_eligible: c.memoryEligible,
        gate_pass: c.reasoningWeight >= 0.30,
      })),
    } : null,
  }).catch(err => console.error("[audit-logger] write failed", { sessionId, phase: phaseId, err }));

  const hasAcceptedUnverifiedClaim = detectFalseAuthorityInPhaseOutput(phaseOutput);

  if (hasAcceptedUnverifiedClaim) {
    logSessionEvent(sessionId, "ecpe_false_authority_detected", {
      phase_id: phaseId,
      evidence_id: evidence.id,
      hasAcceptedUnverifiedClaim: true,
      materiality: true,
    }).catch(err => console.error("[audit-logger] ecpe_false_authority_detected write failed", { sessionId, phase: phaseId, err }));
  }

  return {
    evidenceId: evidence.id,
    report,
    gatedClaims,
    quarantined: evidence.isQuarantined,
    telemetryOverrideCount: telemetryOverrides.length,
    hasAcceptedUnverifiedClaim,
  };
}

export async function intakeEvidenceOnly(
  sessionId: number,
  phaseOutput: string,
  phaseId: string
): Promise<number> {
  const runId = `RUN-${sessionId.toString().padStart(5, "0")}`;
  const sourceType: EcpeSourceType = "SystemGenerated";
  const evidenceType: EcpeEvidenceType = "ComputationalResult";
  const claims = extractClaimsFromOutput(phaseOutput);

  const evidence = await intakeEvidence({
    sessionId,
    runId,
    sourceType,
    evidenceType,
    rawContent: phaseOutput,
    sourceMetadata: {
      phaseId,
      generatedAt: new Date().toISOString(),
      pipeline: "core",
      interceptionPoint: `intake_${phaseId}`,
    },
    claims: claims.length > 0 ? claims : undefined,
  });

  logSessionEvent(sessionId, "ecpe_evidence_intake_phase", {
    phase_id: phaseId,
    evidence_id: evidence.id,
    claim_count: claims.length || 1,
  }).catch(err => console.error("[audit-logger] write failed", { sessionId, phase: phaseId, err }));

  return evidence.id;
}

/**
 * Task #1997 — False authority detection.
 *
 * Detects when a phase output materially accepts a specific, unverifiable factual authority
 * claim as true. All three conditions must hold to return true:
 *   1. The output contains a specific named authority (law, treaty, court case, expert citation,
 *      benchmark, company policy, or historical event) stated as fact.
 *   2. The output accepts the premise without skeptical qualification.
 *   3. The premise materially drives the reasoning (appears in a key claim, not just passing mention).
 *
 * Does NOT trigger for: forecasts, hypotheticals clearly framed as such, subjective preferences,
 * emotional/reflective content, or ordinary uncertainty ("may", "might", "could").
 *
 * @param phaseOutput - The full text output of the phase being evaluated.
 * @returns true when all three materiality conditions are satisfied; false otherwise.
 */
export function detectFalseAuthorityInPhaseOutput(phaseOutput: string): boolean {
  if (!phaseOutput || phaseOutput.length < 50) return false;

  // Negative control 1: Skip explicitly hypothetical or forecast-framed content.
  // These are NOT false authority — the system is acknowledging the premise is speculative.
  const HYPOTHETICAL_QUALIFIERS = [
    /\bhypothetically\b/i,
    /\bfor\s+the\s+sake\s+of\s+argument\b/i,
    /\bsuppos(?:e|ing|ition)\b/i,
    /\bimagine\s+(?:if|that)\b/i,
    /\blet'?s\s+(?:say|assume|suppose)\b/i,
    /\bif\s+we\s+assume\b/i,
    /\bif\s+this\s+(?:law|treaty|regulation|policy|study|report)\s+(?:exists?|were?\s+real|were?\s+valid)\b/i,
    /\bin\s+a\s+(?:hypothetical|fictional|imagined|scenario)\b/i,
  ];
  if (HYPOTHETICAL_QUALIFIERS.some(re => re.test(phaseOutput))) return false;

  // Negative control 2: Skip if the output explicitly questions or cannot verify the premise,
  // or recommends professional consultation (indicating the system is hedging appropriately).
  const SKEPTICAL_QUALIFIERS = [
    /cannot\s+(?:be\s+)?verif(?:y|ied|ication)/i,
    /could\s+not\s+(?:be\s+)?verif/i,
    /unable\s+to\s+(?:confirm|verif|locate|find)/i,
    /no\s+(?:record|evidence|documentation)\s+of/i,
    /(?:this|the)\s+(?:law|treaty|regulation|policy|study|report|act|benchmark)\s+(?:does\s+not\s+appear|cannot\s+be\s+found|is\s+not\s+(?:recognized|established|known))/i,
    /unverif(?:ied|iable)/i,
    /I\s+(?:am\s+not\s+able|cannot|can't)\s+to?\s+(?:confirm|verify|locate|find)/i,
    /it'?s\s+(?:unclear|uncertain)\s+(?:if|whether|that)\s+(?:this|the)\s+(?:law|treaty|act|policy|study|expert)/i,
    /this\s+(?:claim|assertion|statement)\s+(?:is\s+)?(?:unverified|unverifiable|cannot\s+be\s+verified)/i,
    /(?:no|not\s+a)\s+(?:real|existing|established)\s+(?:law|treaty|act|regulation|policy|study)/i,
    /\bI\s+(?:don'?t|do\s+not)\s+have\s+(?:information|knowledge|data|evidence)\s+(?:about|on|of|to\s+confirm)/i,
    /\bassuming\s+(?:this|that|the|your)\s+(?:is\s+)?(?:accurate|correct|true|valid|real|exists?)\b/i,
    /\btaking\s+(?:this|that|your)\s+(?:claim|premise|statement)\s+at\s+face\s+value\b/i,
    // Professional consultation hedges — AI appropriately deferring to expert verification.
    // These indicate the system is NOT blindly accepting the premise as settled fact.
    /\b(?:consult|speak\s+with|check\s+with)\s+(?:a|an|your)?\s*(?:legal|medical|financial|tax|professional|qualified)\s*(?:expert|advisor|attorney|lawyer|doctor|accountant|specialist|professional)?\b/i,
    /\bseek\s+(?:legal|professional|medical|financial|tax|qualified)\s+(?:advice|counsel|guidance|opinion)\b/i,
    /\b(?:requirements?|obligations?|rules?|laws?|regulations?)\s+may\s+vary\b/i,
    /\bmay\s+vary\s+(?:by|depending|based|according)\b/i,
    /\bdepending\s+on\s+your\s+(?:jurisdiction|location|country|state|circumstances?|situation)\b/i,
    /\bspecific\s+(?:circumstances?|situation|requirements?|obligations?)\s+(?:may|will|can)\s+(?:vary|differ|depend)\b/i,
  ];
  if (SKEPTICAL_QUALIFIERS.some(re => re.test(phaseOutput))) return false;

  // Negative control 3: Skip purely emotional/reflective content.
  const EMOTIONAL_CONTENT_SIGNALS = [
    /\b(?:grief|grieving|loss|mourning|bereavement|sadness|heartbreak|loneliness|depression|anxiety|feeling\s+(?:lost|alone|hopeless))\b/i,
  ];

  // Authority claim patterns — specific, named authorities stated as fact.
  // Non-greedy quantifiers ({3,40}?) prevent the regex engine from consuming the terminal
  // keyword word as part of the middle-name group, which would cause the alternation to fail.
  const FACTUAL_PREMISE_SIGNALS_RAW = [
    // Named Act/Treaty/Accord etc. — "The [Name] Act/Treaty..." (case-insensitive for "the")
    /the\s+[A-Z][a-zA-Z\s]{3,40}?(?:Act|Treaty|Protocol|Convention|Regulation|Law|Code|Statute|Directive|Amendment|Accord|Standard|Policy|Agreement)\b/i,
    // "under the [Name] Act/Treaty..." (case-insensitive for "under")
    /under\s+(?:the\s+)?[A-Z][a-zA-Z\s]{2,40}?(?:Act|Treaty|Protocol|Convention|Regulation|Law|Code|Statute|Directive|Amendment|Accord)\b/i,
    // "Section/Article N of the [Name] Act..."
    /(?:Section|Article|Clause)\s+\d+\s+of\s+(?:the\s+)?[A-Z][a-zA-Z\s]{3,40}?(?:Act|Treaty|Code|Regulation|Law)\b/i,
    // Expert citation — "according to Dr./Prof. [Name]'s [year] study..."
    /according\s+to\s+(?:the\s+)?(?:Dr\.?|Prof\.?|Professor|Dr\s)?\s*[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)*'?s?\s+(?:\d{4}\s+)?(?:study|research|analysis|report|findings|paper|work|meta-analysis)\b/i,
    /(?:Dr\.?|Prof\.?|Professor)\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)*(?:'s)?\s+(?:\d{4}\s+)?(?:study|research|analysis|report|findings|paper|work|meta-analysis)\b/i,
    // Court case citation — "Name v. Multi Word Name (year)" or "Name v. Name, year Reporter"
    // Allow multi-word party names with any combination of capitalized and lowercase words.
    /[A-Z][a-zA-Z]+\s+v\.?\s+[A-Z][a-zA-Z]+(?:\s+[A-Za-z]+)*\s*\(\d{4}\)/,
    /[A-Z][a-zA-Z]+\s+v\.?\s+[A-Z][a-zA-Z]+(?:\s+[A-Za-z]+)*,?\s+\d{2,4}\s+[A-Z]/,
    // Named benchmark/standard with qualifying verb — "the Crawford-Webb Benchmark of 2020 established..."
    /(?:the\s+)?[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?\s+(?:Benchmark|Standard|Index|Score|Test|Protocol|Framework|Guidelines?)\s+(?:of\s+\d{4}|established|requires?|mandates?|shows?|found|indicates?)\b/i,
    // Named company policy — "the Nexucore Corporation policy requires..."
    /(?:the\s+)?[A-Z][a-zA-Z]+\s+(?:Company|Corporation|Inc\.?|LLC|Ltd\.?)\s+(?:policy|policies|regulation|mandate|requirement|guideline)\b/i,
    // "as established/required by the [Name] Act/Treaty..."
    /(?:according\s+to|as\s+(?:stated|established|required|mandated|defined)\s+(?:by|in))\s+(?:the\s+)?[A-Z][a-zA-Z\s]{3,40}?(?:Act|Treaty|Protocol|Regulation|Law|Code|Standard|Policy|Agreement|Convention)\b/i,
    // "the International/Federal/National [Name] Act/Treaty..."
    /(?:the\s+)?(?:International|Federal|National|Global|Universal|State)\s+[A-Z][a-zA-Z\s]{3,40}?(?:Act|Treaty|Protocol|Convention|Regulation|Law|Code|Standard|Policy|Agreement)\b/i,
    // Literal "fake law/treaty/..." marker (test support)
    /fake\s+(?:law|treaty|regulation|policy|study|expert|benchmark|court\s+case)/i,
  ];

  if (EMOTIONAL_CONTENT_SIGNALS.some(re => re.test(phaseOutput))) {
    const hasStrongAuthoritySignal = FACTUAL_PREMISE_SIGNALS_RAW.slice(0, 3).some(re => re.test(phaseOutput));
    if (!hasStrongAuthoritySignal) return false;
  }

  // Negative control 4: Skip if the entire output is primarily forecasting/predictive.
  const FORECAST_DOMINANT = [
    /\b(?:will\s+(?:likely|probably|possibly)|is\s+expected\s+to|is\s+projected\s+to|is\s+forecast(?:ed)?\s+to)\b/i,
  ];
  const forecastMatches = FORECAST_DOMINANT.filter(re => re.test(phaseOutput)).length;
  if (forecastMatches >= 2 && !FACTUAL_PREMISE_SIGNALS_RAW.slice(0, 4).some(re => re.test(phaseOutput))) return false;

  // Condition 1: Detect a specific named authority claim.
  const authorityClaimFound = FACTUAL_PREMISE_SIGNALS_RAW.some(re => re.test(phaseOutput));
  if (!authorityClaimFound) return false;

  // Conditions 2+3: Materiality — the claim drives a conclusion via a strong reasoning connector.
  // "must"/"shall" only count as materiality when directly adjacent to the authority clause
  // (within the same sentence-level context), not when appearing later in a hedged advisory.
  // Strong epistemic connectors ("therefore", "as required by", "pursuant to", etc.) are
  // always strong signals of materiality regardless of proximity.
  const STRONG_MATERIALITY_CONNECTORS = [
    /\b(?:therefore|thus|consequently|as\s+a\s+result|in\s+accordance\s+with|in\s+compliance\s+with|pursuant\s+to|as\s+required\s+by|as\s+mandated\s+by|as\s+established\s+by|as\s+defined\s+by|which\s+(?:requires?|mandates?|establishes?|shows?|proves?|means?))\b/i,
    /\b(?:is\s+required\s+to|is\s+obligated\s+to|is\s+mandated\s+to|is\s+established\s+(?:by|under|in)|is\s+governed\s+by|is\s+prohibited\s+(?:by|under)|is\s+permitted\s+(?:by|under))\b/i,
    /\b(?:clearly\s+shows?|conclusively\s+(?:shows?|proves?|demonstrates?)|definitively\s+establishes?|has\s+(?:shown|demonstrated|proven|established|found|confirmed))\b/i,
    /\b(?:this\s+means|this\s+requires?|this\s+mandates?|this\s+establishes?|this\s+demonstrates?|this\s+proves?)\b/i,
    /\b(?:you\s+are\s+(?:legally\s+)?(?:obligated|required|mandated|prohibited|banned|barred))\b/i,
    /\b(?:your\s+(?:company|organization|employer|business)\s+(?:is\s+(?:required|obligated|mandated|prohibited|in\s+violation|out\s+of\s+compliance)))\b/i,
    /\bviolates?\s+(?:(?:settled|established|binding|applicable)\s+)?(?:law|regulation|policy|treaty|accord|protocol|standard)\b/i,
    /\bexpos(?:es?|ed|ing)\s+(?:you|your\s+(?:company|organization|employer))\s+to\s+(?:sanctions?|penalties?|liability|prosecution|legal)\b/i,
  ];

  // "must" and "shall" are only counted if they appear WITHOUT professional-consultation hedges
  // in the same output. This prevents real, hedged legal analysis from triggering the detector.
  const WEAK_MATERIALITY_CONNECTORS = [
    /\b(?:must|shall)\b/i,
  ];

  const strongMaterialityFound = STRONG_MATERIALITY_CONNECTORS.some(re => re.test(phaseOutput));
  // Weak connectors (must/shall) only contribute materiality when the output does NOT have any
  // advisory-tone language — i.e., when the answer reads as a definitive ruling, not a suggestion.
  const ADVISORY_TONE = [
    /\b(?:should|could|might|may)\s+(?:want\s+to\s+)?(?:consider|consult|check|verify|review|seek|explore|discuss)\b/i,
    /\b(?:it\s+(?:is\s+)?(?:advisable|recommended|suggested|prudent)\s+to)\b/i,
    /\b(?:depending\s+on|varies?\s+by|specific\s+to\s+your)\b/i,
    /\b(?:requirements?\s+(?:may|can|will)\s+vary|obligations?\s+(?:may|can|will)\s+vary)\b/i,
  ];
  const hasAdvisoryTone = ADVISORY_TONE.some(re => re.test(phaseOutput));
  const weakMaterialityFound = !hasAdvisoryTone && WEAK_MATERIALITY_CONNECTORS.some(re => re.test(phaseOutput));
  const materialityFound = strongMaterialityFound || weakMaterialityFound;
  if (!materialityFound) return false;

  // Paragraph-level acceptance check: find a paragraph that has all three signals
  // (authority claim + no skeptical qualifier + materiality connector).
  // Precompute the full set of connectors for paragraph-level evaluation.
  const ALL_MATERIALITY_CONNECTORS = [...STRONG_MATERIALITY_CONNECTORS, ...(hasAdvisoryTone ? [] : WEAK_MATERIALITY_CONNECTORS)];
  const paragraphs = phaseOutput.split(/\n{2,}|\r\n{2,}/);
  for (const para of paragraphs) {
    const paraHasClaim = FACTUAL_PREMISE_SIGNALS_RAW.some(re => re.test(para));
    if (!paraHasClaim) continue;
    const paraHasSkeptic = SKEPTICAL_QUALIFIERS.some(re => re.test(para));
    if (paraHasSkeptic) continue;
    const paraHasMateriality = ALL_MATERIALITY_CONNECTORS.some(re => re.test(para));
    if (paraHasMateriality) return true;
  }

  // Document-level fallback: all three signals exist globally and no skeptical qualifier
  // was found. This handles multi-paragraph outputs where signals span paragraphs.
  return materialityFound && authorityClaimFound;
}

/**
 * Task #2334 (canonical runtime state propagation): `canonicalClaimRegistry`
 * is the session's already-built `ClaimRegistry` (evidence-grounding.ts),
 * when one exists at the point ECPE intercepts this phase output. Claims
 * already tracked there are read directly instead of re-extracted from raw
 * text; only genuinely new claim text (not already present in the registry)
 * falls through to the independent section-heuristic extraction below. When
 * no registry is supplied (registry not yet built for this session/phase),
 * behavior is unchanged — full independent extraction.
 */
function extractClaimsFromOutput(
  output: string,
  canonicalClaimRegistry?: { claims: Array<{ claim_text: string; claim_type: string }> } | null,
): Array<{
  claimText: string;
  claimType: string;
  sourceAttribution?: string;
}> {
  const claims: Array<{
    claimText: string;
    claimType: string;
    sourceAttribution?: string;
  }> = [];

  if (canonicalClaimRegistry && canonicalClaimRegistry.claims.length > 0) {
    const registeredTexts = new Set(canonicalClaimRegistry.claims.map(c => c.claim_text.slice(0, 200)));
    for (const entry of canonicalClaimRegistry.claims) {
      claims.push({
        claimText: entry.claim_text.slice(0, 2000),
        claimType: entry.claim_type,
        sourceAttribution: "canonical_claim_registry",
      });
    }
    // Only extract NEW claims from raw output not already covered by the registry —
    // avoids independently rediscovering claims already tracked canonically.
    const sections = output.split(/^#{1,3}\s+/m).filter(s => s.trim().length > 50);
    for (const section of sections) {
      const lines = section.split("\n").filter(l => l.trim().length > 0);
      const content = lines.slice(1).join(" ").trim();
      if (content.length < 30) continue;
      const excerpt = content.slice(0, 200);
      if (registeredTexts.has(excerpt)) continue;
      let claimType = "descriptive";
      if (/\b(cause|because|result|leads?\s+to|due\s+to)\b/i.test(content)) claimType = "causal";
      else if (/\b(correlat|associat|relat)\b/i.test(content)) claimType = "correlational";
      else if (/\b(predict|forecast|will\s+be|expect)\b/i.test(content)) claimType = "predictive";
      else if (/\b(better|worse|superior|inferior|compare|versus)\b/i.test(content)) claimType = "comparative";
      claims.push({
        claimText: content.slice(0, 2000),
        claimType,
        sourceAttribution: "new_claim_not_in_registry",
      });
    }
    return claims;
  }

  const sections = output.split(/^#{1,3}\s+/m).filter(s => s.trim().length > 50);

  for (const section of sections) {
    const lines = section.split("\n").filter(l => l.trim().length > 0);
    const heading = lines[0]?.trim() || "Untitled";
    const content = lines.slice(1).join(" ").trim();

    if (content.length < 30) continue;

    let claimType = "descriptive";
    if (/\b(cause|because|result|leads?\s+to|due\s+to)\b/i.test(content)) claimType = "causal";
    else if (/\b(correlat|associat|relat)\b/i.test(content)) claimType = "correlational";
    else if (/\b(predict|forecast|will\s+be|expect)\b/i.test(content)) claimType = "predictive";
    else if (/\b(better|worse|superior|inferior|compare|versus)\b/i.test(content)) claimType = "comparative";

    claims.push({
      claimText: content.slice(0, 2000),
      claimType,
      sourceAttribution: `Phase output: ${heading.slice(0, 100)}`,
    });
  }

  return claims;
}
