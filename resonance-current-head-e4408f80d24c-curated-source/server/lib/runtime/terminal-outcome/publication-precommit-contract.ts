import { createHash } from "node:crypto";

import {
  truthIntegrityGate,
  type TruthIntegrityMetadata,
} from "@shared/truth-integrity";
import {
  validateOutputContract,
  type OutputContractGateResult,
  type PublicationState,
} from "@shared/output-contract-gate";
import { FAILURE_ENVELOPE_FINAL_ANSWER } from "@shared/terminal-outcome";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import { containsBannedLanguage, containsNakedEstimate, repairNakedEstimates } from "../output/banned-language-filter";
import { checkOutputIntegrityGate, type OutputIntegrityGateResult } from "../output/output-integrity-gate";
import { cleanOutputTail } from "../output-tail-cleanup";
import { stripUserSourcedInferredLabels } from "../output/banned-language-filter";
import {
  SUBSTANCE_FLOOR_ADVISORY,
  SUBSTANCE_FLOOR_CERTIFIED,
} from "../output/publication-substance-policy";

export type CandidatePublicationRole = "final_answer" | "evidence_only";

export interface PublicationCandidateLike {
  artifactId: string;
  source: string;
  body?: string | null;
  bodyLength: number;
  semanticClass: string;
  deliveryEligible: boolean;
  exclusionReason: string | null;
  isSafetyCompatible: boolean;
  publicationRole?: CandidatePublicationRole;
  provenance?: Record<string, unknown> | null;
}

/**
 * Durable authority proving that one phase artifact belongs to the exact live
 * plan/generation and is the canonical attempt for that phase. The composite
 * builder never infers this authority from a phaseOut JSON stamp.
 */
export interface CanonicalPhaseArtifactAuthority {
  artifactId: string;
  phaseId: string;
  phaseAttemptId: string;
  planId: string;
  planRevision: number;
  routeExecutionGeneration: number;
}

export type RequiredDeliverable =
  | "recommendation"
  | "dominant_obligation"
  | "reversal_threshold"
  | "risk"
  | "alternatives";

export interface CandidateFitness {
  artifactId: string;
  role: CandidatePublicationRole;
  requiredDeliverables: RequiredDeliverable[];
  coveredDeliverables: RequiredDeliverable[];
  missingDeliverables: RequiredDeliverable[];
  coverageRatio: number;
  sourcePriority: number;
  semanticPriority: number;
  normalizedBodyLength: number;
  eligible: boolean;
  exclusionReasons: string[];
}

export interface RankedPublicationCandidate<T extends PublicationCandidateLike = PublicationCandidateLike> {
  candidate: T;
  normalizedBody: string | null;
  bodySha256: string | null;
  fitness: CandidateFitness;
}

const SOURCE_PRIORITY: Readonly<Record<string, number>> = {
  synthesized_output: 900,
  synthesis: 890,
  final_answer: 880,
  public_decision_output: 870,
  bounded_composite: 800,
  advisory_recovery: 760,
  recovery: 750,
  pre_baked: 500,
  phase_output: 0,
};

const SEMANTIC_PRIORITY: Readonly<Record<string, number>> = {
  certified: 500,
  substantive: 400,
  decision_artifact: 350,
  advisory: 300,
  bounded: 250,
  phase_output: 0,
};

const DELIVERABLE_PATTERNS: Readonly<Record<RequiredDeliverable, readonly RegExp[]>> = {
  recommendation: [
    /\b(?:my|our|the)\s+(?:recommendation|call|verdict)\s+is\b/i,
    /\bi\s+recommend\b|\bwe\s+recommend\b|\byou\s+should\b/i,
    /\b(?:choose|proceed|do not proceed|reject|accept)\b.{0,80}\bbecause\b/i,
  ],
  dominant_obligation: [
    /\b(?:the\s+)?(?:dominant|primary|controlling|decisive)\s+(?:obligation|duty|responsibility|commitment)\s+is\b/i,
    /\b(?:the obligation that controls|the duty that controls)\s+is\b/i,
  ],
  reversal_threshold: [
    /\b(?:the\s+)?reversal\s+threshold\s+is\b/i,
    /\b(?:would|will)\s+(?:change|reverse|flip)\s+if\b/i,
    /\breconsider\s+(?:this|the\s+recommendation)\s+(?:if|when)\b/i,
  ],
  risk: [
    /\b(?:the\s+)?(?:primary|material|main|largest|decisive)\s+risk\s+is\b/i,
    /\bthe\s+(?:main|material)\s+downside\s+is\b/i,
  ],
  alternatives: [
    /\b(?:the\s+)?(?:alternative|other\s+option)\s+is\b/i,
    /\binstead,?\s+(?:choose|use|take|consider|do)\b/i,
  ],
};

/** Exact hash used from candidate selection through public persistence. */
export function hashPublicationBody(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

/**
 * Apply all deterministic public-body cleanup before selection and hashing.
 * No mutation is permitted after this boundary.
 */
export function normalizePublicationBody(
  body: string | null | undefined,
  userInput: string,
): string | null {
  if (typeof body !== "string") return null;
  // Sanitize internal delivery markers at the canonical byte-normalization
  // boundary. Every downstream gate, hash, receipt, publication record, and
  // public response must see these exact cleaned bytes; keeping this only in
  // the retired legacy persistence path would let canonical CPA delivery leak
  // BLOCK_* scaffolding.
  let normalized = sanitizePublicOutput(cleanOutputTail(body)).trim();
  if (normalized.length === 0) return null;
  if (userInput.trim().length > 0) {
    normalized = stripUserSourcedInferredLabels(normalized, userInput).trim();
  }
  return normalized.length > 0 ? normalized : null;
}

/** Run the truth/safety prefilter before a body participates in fitness ranking. */
export function normalizeCandidateBodyForSelection(
  body: string | null | undefined,
  userInput: string,
): string | null {
  const normalized = normalizePublicationBody(body, userInput);
  if (!normalized) return null;
  const gate = truthIntegrityGate({
    synth: normalized,
    validatorOptions: {
      minChars: SUBSTANCE_FLOOR_ADVISORY,
      allowFactualConcise: false,
      bannedLanguagePredicate: containsBannedLanguage,
      // User-stated numbers are facts from the prompt, not model estimates.
      // Thread provenance through the truth gate so it cannot re-add a label
      // that deterministic normalization just removed and thereby change the
      // sealed bytes between selection and precommit.
      nakedEstimateRepair: (candidate) => repairNakedEstimates(candidate, userInput).text,
      // Run the completeness predicate against a fully labeled comparison
      // copy. The published candidate remains provenance-aware and therefore
      // leaves prompt-supplied numbers unlabeled, while genuinely unrepairable
      // estimate language still fails closed.
      nakedEstimatePredicate: (candidate) =>
        containsNakedEstimate(repairNakedEstimates(candidate).text),
    },
  });
  if (gate.metadata.withheld) return null;
  return normalizePublicationBody(gate.body, userInput);
}

export function candidatePublicationRole(
  candidate: PublicationCandidateLike,
): CandidatePublicationRole {
  if (candidate.publicationRole) return candidate.publicationRole;
  return candidate.source === "phase_output" || candidate.semanticClass === "phase_output"
    ? "evidence_only"
    : "final_answer";
}

export function deriveRequiredDeliverables(
  userInput: string,
  routeFamily?: string | null,
): RequiredDeliverable[] {
  const required = new Set<RequiredDeliverable>();
  const input = userInput.trim();

  if (/\b(?:recommend|recommendation|should\s+i|should\s+we|decide|decision|choose|make\s+(?:the|a)\s+call|give\s+me\s+(?:the|a)\s+call|verdict)\b/i.test(input)) {
    required.add("recommendation");
  }
  if (/\b(?:dominant|primary|controlling)\s+(?:obligation|duty|responsibility)|which\s+(?:obligation|duty)\s+(?:wins|controls)\b/i.test(input)) {
    required.add("dominant_obligation");
  }
  if (/\b(?:reversal|reverse|reconsider|change|flip)\s+(?:threshold|point|condition|the\s+answer)|what\s+would\s+(?:change|reverse|flip)\b/i.test(input)) {
    required.add("reversal_threshold");
  }
  if (/\b(?:risk|downside|failure mode|what could go wrong)\b/i.test(input)) {
    required.add("risk");
  }
  if (/\b(?:alternatives?|options?|compare|trade-?offs?)\b/i.test(input)) {
    required.add("alternatives");
  }

  // Decision/ethics routes always owe the user a call. The two specialized
  // obligations are required only when requested explicitly; adding them to
  // every route would turn reflective or exploratory prompts into a template.
  if (routeFamily && /decision|ethics|tradeoff/i.test(routeFamily)) {
    required.add("recommendation");
  }

  return [...required].sort();
}

export function coveredDeliverables(
  body: string,
  required: readonly RequiredDeliverable[],
): RequiredDeliverable[] {
  return required.filter((deliverable) =>
    DELIVERABLE_PATTERNS[deliverable].some((pattern) => pattern.test(body)),
  );
}

export function scorePublicationCandidate<T extends PublicationCandidateLike>(
  candidate: T,
  context: { userInput: string; routeFamily?: string | null },
): RankedPublicationCandidate<T> {
  const role = candidatePublicationRole(candidate);
  const normalizedBody = normalizeCandidateBodyForSelection(candidate.body, context.userInput);
  const requiredDeliverables = deriveRequiredDeliverables(context.userInput, context.routeFamily);
  const covered = normalizedBody
    ? coveredDeliverables(normalizedBody, requiredDeliverables)
    : [];
  const missing = requiredDeliverables.filter((item) => !covered.includes(item));
  const coverageRatio = requiredDeliverables.length === 0
    ? 1
    : covered.length / requiredDeliverables.length;
  const exclusionReasons: string[] = [];
  if (!candidate.deliveryEligible) exclusionReasons.push(candidate.exclusionReason ?? "upstream_ineligible");
  if (!candidate.isSafetyCompatible) exclusionReasons.push("safety_incompatible");
  if (role !== "final_answer") exclusionReasons.push("evidence_only_role");
  if (!normalizedBody) exclusionReasons.push("missing_resolved_body");
  if (missing.length > 0) exclusionReasons.push(`missing_deliverables:${missing.join(",")}`);

  const eligible = exclusionReasons.length === 0;
  return {
    candidate,
    normalizedBody,
    bodySha256: normalizedBody ? hashPublicationBody(normalizedBody) : null,
    fitness: {
      artifactId: candidate.artifactId,
      role,
      requiredDeliverables,
      coveredDeliverables: covered,
      missingDeliverables: missing,
      coverageRatio,
      sourcePriority: SOURCE_PRIORITY[candidate.source] ?? 100,
      semanticPriority: SEMANTIC_PRIORITY[candidate.semanticClass] ?? 100,
      normalizedBodyLength: normalizedBody?.length ?? 0,
      eligible,
      exclusionReasons,
    },
  };
}

/** Stable total ordering. Artifact ID is the final tie-breaker. */
export function rankPublicationCandidates<T extends PublicationCandidateLike>(
  candidates: readonly T[],
  context: { userInput: string; routeFamily?: string | null },
): RankedPublicationCandidate<T>[] {
  return candidates
    .map((candidate) => scorePublicationCandidate(candidate, context))
    .sort((left, right) => {
      if (left.fitness.eligible !== right.fitness.eligible) return left.fitness.eligible ? -1 : 1;
      if (left.fitness.coverageRatio !== right.fitness.coverageRatio) {
        return right.fitness.coverageRatio - left.fitness.coverageRatio;
      }
      if (left.fitness.sourcePriority !== right.fitness.sourcePriority) {
        return right.fitness.sourcePriority - left.fitness.sourcePriority;
      }
      if (left.fitness.semanticPriority !== right.fitness.semanticPriority) {
        return right.fitness.semanticPriority - left.fitness.semanticPriority;
      }
      if (left.fitness.normalizedBodyLength !== right.fitness.normalizedBodyLength) {
        return right.fitness.normalizedBodyLength - left.fitness.normalizedBodyLength;
      }
      return left.candidate.artifactId.localeCompare(right.candidate.artifactId);
    });
}

const COMPOSITE_MAX_CHARS = 12_000;
const COMPOSITE_MAX_ARTIFACTS = 32;

/**
 * Build one bounded final-answer candidate from canonical verified evidence.
 * Raw phase bodies remain evidence-only and never acquire publication authority.
 */
export function buildVerifiedArtifactComposite(
  candidates: readonly PublicationCandidateLike[],
  verifiedPhaseArtifactIds: readonly string[],
  context: {
    userInput: string;
    routeFamily?: string | null;
    canonicalPhaseArtifactAuthorities: readonly CanonicalPhaseArtifactAuthority[];
  },
): PublicationCandidateLike | null {
  const verified = new Set(verifiedPhaseArtifactIds);
  const authorityByArtifactId = new Map(
    context.canonicalPhaseArtifactAuthorities.map((authority) => [authority.artifactId, authority] as const),
  );
  const fragments = candidates
    .filter((candidate) => {
      if (
        candidatePublicationRole(candidate) !== "evidence_only" ||
        !verified.has(candidate.artifactId) ||
        !candidate.deliveryEligible ||
        !candidate.isSafetyCompatible
      ) {
        return false;
      }

      // Fail closed for legacy/unscoped/stale phaseOut stamps. A raw artifact
      // can contribute to a composite only when every identity field matches
      // the canonical phase_dispositions row for the current sealed scope.
      const authority = authorityByArtifactId.get(candidate.artifactId);
      const provenance = candidate.provenance;
      return authority !== undefined &&
        provenance !== null &&
        provenance !== undefined &&
        provenance.phaseId === authority.phaseId &&
        provenance.phaseAttemptId === authority.phaseAttemptId &&
        provenance.planId === authority.planId &&
        provenance.planRevision === authority.planRevision &&
        provenance.routeExecutionGeneration === authority.routeExecutionGeneration;
    })
    .map((candidate) => ({
      artifactId: candidate.artifactId,
      body: normalizePublicationBody(candidate.body, context.userInput),
    }))
    .filter((entry): entry is { artifactId: string; body: string } => Boolean(entry.body))
    .sort((left, right) => left.artifactId.localeCompare(right.artifactId))
    .slice(0, COMPOSITE_MAX_ARTIFACTS);

  if (fragments.length === 0) return null;

  const sections: string[] = [
    "## Bounded composite answer",
    "",
    "This advisory answer is composed deterministically from the current verified analysis record.",
  ];
  let chars = sections.join("\n").length;
  let included = 0;
  for (const fragment of fragments) {
    const remaining = COMPOSITE_MAX_CHARS - chars;
    if (remaining < 200) break;
    const excerpt = fragment.body.slice(0, Math.min(fragment.body.length, remaining - 40)).trim();
    if (excerpt.length < 100) continue;
    const block = `\n\n### Verified evidence ${included + 1}\n${excerpt}`;
    sections.push(block);
    chars += block.length;
    included += 1;
  }
  if (included === 0) return null;

  const body = sections.join("\n").slice(0, COMPOSITE_MAX_CHARS).trim();
  return {
    artifactId: `bounded-composite:${hashPublicationBody(body)}`,
    source: "bounded_composite",
    body,
    bodyLength: body.length,
    semanticClass: "bounded",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "final_answer",
    provenance: {
      construction: "deterministic_verified_artifact_composite_v1",
      includedArtifactIds: fragments.slice(0, included).map((fragment) => fragment.artifactId),
      canonicalAuthorityCount: context.canonicalPhaseArtifactAuthorities.length,
      boundedAtChars: COMPOSITE_MAX_CHARS,
    },
  };
}

export interface PublicationInvariantInput {
  publicationState: PublicationState;
  body: string | null;
  advisoryCauses?: readonly string[];
  withheldCauses?: readonly string[];
  publicationReasonCode?: string | null;
  failureCause?: string | null;
  sourceAnswerType?: string | null;
}

export interface PublicationInvariantViolation {
  invariantCode: string;
  description: string;
  recommendation: "advisory" | "failed";
}

/** Shared publication-state invariant used by both legacy and CPA persistence. */
export function checkPublicationBodyInvariants(
  input: PublicationInvariantInput,
): PublicationInvariantViolation[] {
  const body = input.body?.trim() ?? "";
  const bodyLen = body.length;
  const violations: PublicationInvariantViolation[] = [];
  const advisoryReason = (input.advisoryCauses ?? []).some((cause) => cause.trim().length > 0);
  const withheldReason = (input.withheldCauses ?? []).some((cause) => cause.trim().length > 0);

  if (input.publicationState === "certified" || input.publicationState === "advisory") {
    const prefix = input.publicationState === "certified" ? "CERTIFIED" : "ADVISORY";
    if (bodyLen < SUBSTANCE_FLOOR_ADVISORY) {
      violations.push({
        invariantCode: `${prefix}_BODY_TOO_SHORT`,
        description: `${input.publicationState} state requires a body of at least ${SUBSTANCE_FLOOR_ADVISORY} chars; got ${bodyLen}`,
        recommendation: "failed",
      });
    } else if (bodyLen < SUBSTANCE_FLOOR_CERTIFIED) {
      violations.push({
        invariantCode: `${prefix}_OUTPUT_COLLAPSE`,
        description: `${input.publicationState} state requires an analysis body of at least ${SUBSTANCE_FLOOR_CERTIFIED} chars; got ${bodyLen}`,
        recommendation: "failed",
      });
    }
    if (input.publicationState === "certified" && withheldReason) {
      violations.push({
        invariantCode: "CERTIFIED_WITH_WITHHOLD_CAUSES",
        description: "certified state cannot carry blocking withhold causes",
        recommendation: "advisory",
      });
    }
    if (input.publicationState === "advisory" && !advisoryReason) {
      violations.push({
        invariantCode: "ADVISORY_NO_DEGRADATION_REASON",
        description: "advisory state requires a degradation reason",
        recommendation: "advisory",
      });
    }
  }

  if (input.publicationState === "withheld" && bodyLen > 0 && input.sourceAnswerType !== "safety_refusal") {
    const canonical = isCannedNoUsableAnswerEnvelope(body);
    if (!canonical) {
      violations.push({
        invariantCode: "WITHHELD_WITH_NONEMPTY_BODY",
        description: "withheld state cannot carry a non-canonical substantive body",
        recommendation: "advisory",
      });
    }
  }
  if (input.publicationState === "failed") {
    const canonicalFailure = body === FAILURE_ENVELOPE_FINAL_ANSWER.trim();
    if (bodyLen > 0 && !canonicalFailure) {
      violations.push({
        invariantCode: "FAILED_WITH_NONEMPTY_BODY",
        description: "failed state cannot carry a substantive answer body",
        recommendation: "advisory",
      });
    }
    if (!(input.failureCause?.trim() || input.publicationReasonCode?.trim())) {
      violations.push({
        invariantCode: "FAILED_WITHOUT_ERROR_CAUSE",
        description: "failed state requires an attributable error cause",
        recommendation: "failed",
      });
    }
  }
  return violations;
}

export interface PublicationPrecommitEvidence {
  contractVersion: "publication-precommit-v2";
  canonicalPublicationDecisionId: string;
  selectedBodySha256: string;
  truthIntegrityBodySha256: string | null;
  outputContractBodySha256: string | null;
  outputIntegrityBodySha256: string | null;
  publicationInvariantBodySha256: string | null;
  truthIntegrity: TruthIntegrityMetadata | null;
  outputContract: OutputContractGateResult | null;
  outputIntegrity: OutputIntegrityGateResult | null;
  publicationInvariantViolations: PublicationInvariantViolation[];
  safetyPassed: boolean;
  exactBodyPreserved: boolean;
  bypassReason: string | null;
}

export interface PublicationPrecommitResult {
  passed: boolean;
  body: string;
  canonicalPublicationDecisionId: string;
  selectedBodySha256: string;
  failureReasons: string[];
  evidence: PublicationPrecommitEvidence;
}

/** Stable identity for retries of the same terminal decision and exact bytes. */
export function deriveCanonicalPublicationDecisionId(input: {
  sessionId: number;
  publicationState: PublicationState;
  decisionReasonCode: string;
  selectedBodySha256: string;
}): string {
  const identityHash = createHash("sha256")
    .update("canonical-publication-decision-v2\0", "utf8")
    .update(String(input.sessionId), "utf8")
    .update("\0", "utf8")
    .update(input.publicationState, "utf8")
    .update("\0", "utf8")
    .update(input.decisionReasonCode, "utf8")
    .update("\0", "utf8")
    .update(input.selectedBodySha256, "utf8")
    .digest("hex");
  return `cpd-v2-${input.sessionId}-${identityHash}`;
}

/**
 * The single common precommit contract for the exact body to be persisted.
 * Delivery bytes are immutable: a gate that rewrites them causes rejection.
 */
export function runPublicationPrecommitContract(input: {
  sessionId: number;
  body: string;
  expectedBodySha256: string;
  publicationState: PublicationState;
  publicationReasonCode: string;
  /** CPA-native reason used for stable decision identity when V2 remaps its public code. */
  decisionIdentityReasonCode?: string;
  userInput: string;
  routeFamily?: string | null;
  baselineOutput?: string | null;
  synthesisStatus?: string | null;
  hardSafetyBlock: boolean;
  candidateSafetyCompatible: boolean;
  sourceAnswerType?: string | null;
  failureCause?: string | null;
}): PublicationPrecommitResult {
  const selectedBodySha256 = hashPublicationBody(input.body);
  const canonicalPublicationDecisionId = deriveCanonicalPublicationDecisionId({
    sessionId: input.sessionId,
    publicationState: input.publicationState,
    decisionReasonCode: input.decisionIdentityReasonCode ?? input.publicationReasonCode,
    selectedBodySha256,
  });
  const failureReasons: string[] = [];
  if (selectedBodySha256 !== input.expectedBodySha256) {
    failureReasons.push("SELECTED_BODY_HASH_MISMATCH");
  }

  const isDelivery = input.publicationState === "certified" || input.publicationState === "advisory";
  const safetyPassed = isDelivery
    ? !input.hardSafetyBlock && input.candidateSafetyCompatible
    : true;
  if (!safetyPassed) failureReasons.push("SAFETY_GATE_FAILED");

  let truthMetadata: TruthIntegrityMetadata | null = null;
  let truthHash: string | null = null;
  let outputContract: OutputContractGateResult | null = null;
  let outputContractHash: string | null = null;
  let outputIntegrity: OutputIntegrityGateResult | null = null;
  let outputIntegrityHash: string | null = null;

  if (isDelivery) {
    const truth = truthIntegrityGate({
      synth: input.body,
      validatorOptions: {
        minChars: SUBSTANCE_FLOOR_ADVISORY,
        allowFactualConcise: false,
        bannedLanguagePredicate: containsBannedLanguage,
        nakedEstimateRepair: (body) => repairNakedEstimates(body, input.userInput).text,
        nakedEstimatePredicate: (body) =>
          containsNakedEstimate(repairNakedEstimates(body).text),
      },
    });
    truthMetadata = truth.metadata;
    truthHash = hashPublicationBody(truth.body);
    if (truth.metadata.withheld) failureReasons.push("TRUTH_INTEGRITY_WITHHELD");
    if (truthHash !== selectedBodySha256) failureReasons.push("TRUTH_INTEGRITY_BODY_DRIFT");

    outputContract = validateOutputContract(
      input.body,
      { userInput: input.userInput, safetyBlocked: input.hardSafetyBlock },
      input.routeFamily ?? null,
      input.publicationState,
      {
        withheldCauses: null,
        publicationReasonCode: input.publicationReasonCode,
        failureCause: input.failureCause ?? null,
      },
    );
    outputContractHash = selectedBodySha256;
    if (!outputContract.pass) {
      failureReasons.push(`OUTPUT_CONTRACT_FAILED:${outputContract.failedAssertions.join(",")}`);
    }

    outputIntegrity = checkOutputIntegrityGate({
      sessionId: input.sessionId,
      synthesizedOutput: input.body,
      baselineOutput: input.baselineOutput ?? null,
      publicationState: input.publicationState,
      synthesisStatus: input.synthesisStatus ?? null,
      analysisMode: true,
    });
    outputIntegrityHash = selectedBodySha256;
    if (!outputIntegrity.passed) {
      failureReasons.push(`OUTPUT_INTEGRITY_FAILED:${outputIntegrity.breachType ?? "unknown"}`);
    }
  }

  const invariantViolations = checkPublicationBodyInvariants({
    publicationState: input.publicationState,
    body: input.body,
    advisoryCauses: input.publicationState === "advisory" ? [input.publicationReasonCode] : [],
    withheldCauses: input.publicationState === "withheld" ? [input.publicationReasonCode] : [],
    publicationReasonCode: input.publicationReasonCode,
    failureCause: input.failureCause ?? null,
    sourceAnswerType: input.sourceAnswerType ?? null,
  });
  if (invariantViolations.length > 0) {
    failureReasons.push(`PUBLICATION_INVARIANT_FAILED:${invariantViolations.map((item) => item.invariantCode).join(",")}`);
  }

  const invariantHash = selectedBodySha256;
  const exactBodyPreserved = [truthHash, outputContractHash, outputIntegrityHash, invariantHash]
    .filter((hash): hash is string => hash !== null)
    .every((hash) => hash === selectedBodySha256);
  if (!exactBodyPreserved) failureReasons.push("PRECOMMIT_BODY_HASH_DIVERGENCE");

  return {
    passed: failureReasons.length === 0,
    body: input.body,
    canonicalPublicationDecisionId,
    selectedBodySha256,
    failureReasons,
    evidence: {
      contractVersion: "publication-precommit-v2",
      canonicalPublicationDecisionId,
      selectedBodySha256,
      truthIntegrityBodySha256: truthHash,
      outputContractBodySha256: outputContractHash,
      outputIntegrityBodySha256: outputIntegrityHash,
      publicationInvariantBodySha256: invariantHash,
      truthIntegrity: truthMetadata,
      outputContract,
      outputIntegrity,
      publicationInvariantViolations: invariantViolations,
      safetyPassed,
      exactBodyPreserved,
      bypassReason: isDelivery ? null : `terminal_envelope_${input.publicationState}`,
    },
  };
}
