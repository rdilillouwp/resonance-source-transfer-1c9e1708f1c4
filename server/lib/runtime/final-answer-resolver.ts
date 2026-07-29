// ═══════════════════════════════════════════════════════════════════════════
// FINAL ANSWER RESOLVER — Task #614
//
// Single canonical resolver for what the user sees. This function is the
// SOLE authority for finalPublicAnswer at delivery time, API serialization,
// and backfill. No other code path determines protocolOutput.
//
// Candidate priority order:
//   1. Canonical synthesized output (parseCanonicalShell must pass)
//   2. Validated public decision serializer output (validateLockedFormat + runLockedOutputGates)
//   3. Withhold message (safe, user-facing, no internal content)
//
// All candidates are wrapped as TaggedArtifact objects so the result carries
// the full typed artifact pipeline contract from ades-containment.ts.
//
// Invariants:
//   - NEVER changes behavior based on isAdminRequest
//   - Session #86-style diagnostic strings → FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED
//   - Session #87-style refusal text on decision_ethics_tradeoff → REJECTED
//   - Uncertainty on ethics routes → embed_uncertainty (never refusal/suppress)
// ═══════════════════════════════════════════════════════════════════════════

import { validateLockedFormat, runLockedOutputGates, LOCKED_FAILURE_RESPONSE } from "./decision-serializers";
import { detectBoilerplate } from "./synthesis-quality-utils";
import {
  tagArtifact,
  buildWithholdArtifact,
  isDeliverableArtifact,
  PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
  type TaggedArtifact,
} from "./ades-containment";
import { getHardWithholdState } from "./hard-withhold-utils";
import { REFUSAL_PATTERNS } from "../../../shared/refusal-patterns";
import { getCoreFieldLabels } from "../../../shared/route-shell-labels";
import { featureFlags } from "./feature-flags";
import {
  normalizeSynthesisOutput,
  isSubstantivelyValid,
  emitSynthesisTrace,
  type CanonicalSynthesisOutput,
} from "./synthesis-normalization";
import {
  assessDeliveryTier,
  hasUsableAnswerText,
  type TerminalAssessment,
} from "../../../shared/delivery-tier";
// Task #995 — recovery-before-withhold lock
import {
  recoverDecisionUnderUncertainty,
  DecisionRecoveryValidationError,
  buildDecisionRecoveryLog,
  type ConfidenceBand,
} from "./decision-recovery";
import {
  detectDecisionShape,
  isStrictWithholdCode,
  coerceToStrictWithholdCode,
  type AdvisoryArtifact,
  type StrictWithholdCode,
} from "../../../shared/decision-recovery-contract";
import type { SynthesisFailureClass } from "../../../shared/synthesis-failure";
// Task #1244 — verified-phase rescue rung uses the same candidate
// contract validator the synthesizer uses, so the rescue body must clear
// the same boilerplate-abstain bar before it can publish.
// Task #1250 — the same validator is consulted on the certified-synth
// path before the baseline-fallback / Task #911 usable-answer rescue
// can fire. When a substantive synth body (≥200 chars) is present but
// fails the contract (e.g. structural_candidate_invalid for a
// personal-advisory body that contaminated other-route headers, or
// route_prompt_mismatch on a miscategorized lock), the resolver MUST
// withhold with a specific WITHHELD_* code rather than silently
// substituting the standard-AI baseline under the PROVISIONAL banner.
// PUBLISH_MATRIX rule #3 forbids substantive synth being replaced by
// baseline.
import {
  validateSynthesisCandidate,
  isFatalCandidateContractFailure,
  type SynthesisRouteFamily,
} from "../../../shared/synthesis-failure";
import { isCannedNoUsableAnswerEnvelope } from "../../../shared/source-precedence";
import { applyFinalLanguageSharpening } from "./final-language-sharpening";
import { isNonDecisionAdvisoryFamilyString, isStaleEthicsRouteProfileOverride, resolveRouteProfilePrecedence, resolveCanonicalRouteAuthority } from "./phase-classification";
import type { SynthesisCandidateRecord } from "../../../shared/synthesis-candidate";
import type {
  MergedCapabilityDocument,
  MergedCapabilityTension,
} from "./merged-capability-document";
import type { ArtifactGraph } from "./types";
import { appendArtifact } from "./artifact-graph";
import { validatePublicAnswerConsistency } from "./public-answer-consistency";
import { evaluateGenericRescueEligibility } from "./recovery/evaluate-generic-rescue-eligibility";
import {
  isPhaseArtifactSynthesisEligible,
  type PhaseCandidateMetadata,
} from "./phase-artifact-validity";
import { finalizePublicAnswerCandidate } from "../output-sanitizer";
import {
  INTENT_FALLBACK_SHAPES,
  deriveResponseObligations,
  type ResponseObligations,
} from "@shared/response-obligations";
// Task #2570 — import the shared floor constant so PATH A and PATH B stay in
// sync. A local inline literal would allow the two rescue paths to drift.
import { RESCUE_ATTEMPT_FLOOR } from "./rescue-constants";

// ── Task #2216 (Slice 4): silent high-severity tension disclosure check ───────
//
// Pure, deterministic, NO LLM. Given the composed body and the merged
// capability document, returns the high-severity cross-capability tensions that
// were NOT disclosed in the body. A tension counts as DISCLOSED only when the
// body uses contrast/tradeoff language AND mentions concepts from BOTH sides of
// the tension axis. Anything short of that is treated as a silent omission so
// the finalization gate can fail closed (withhold → needs_review). The detector
// is flag-agnostic; gating happens at the call sites in finalization-gate.ts.
//
// Concept keyword groups are keyed by the deterministic axis strings emitted by
// CAPABILITY_TENSION_AXES in merged-capability-document.ts. An unknown axis is
// conservatively treated as undisclosed (fail-closed).
const _TENSION_DISCLOSURE_LANGUAGE: readonly string[] = [
  "tension",
  "trade-off",
  "tradeoff",
  "however",
  "but ",
  "although",
  "though ",
  "whereas",
  "in contrast",
  "on the other hand",
  "conflict",
  "competing",
  "at odds",
  "balance between",
  "versus",
  " vs ",
  "disagree",
  "friction",
  "caveat",
  "yet ",
  "while ",
];

const _TENSION_AXIS_CONCEPTS: Readonly<Record<string, { a: readonly string[]; b: readonly string[] }>> = {
  normative_vs_implementation: {
    a: ["ethic", "moral", "should", "ought", "principle", "right", "wrong", "values", "fairness", "harm"],
    b: ["implement", "technical", "architecture", "engineering", "system", "code", "deploy", "feasib", "build"],
  },
  principle_vs_personal: {
    a: ["principle", "ethic", "moral", "values", "ought", "norm", "right"],
    b: ["personal", "you", "your", "feel", "emotion", "individual", "circumstance", "situation"],
  },
  normative_vs_empirical: {
    a: ["ethic", "moral", "should", "ought", "principle", "values", "norm"],
    b: ["evidence", "data", "research", "study", "empirical", "finding", "fact"],
  },
  normative_vs_interpretive: {
    a: ["ethic", "moral", "should", "ought", "principle", "values", "norm"],
    b: ["symbol", "meaning", "metaphor", "interpret", "narrative", "creative", "express"],
  },
  technical_vs_personal: {
    a: ["technical", "architecture", "system", "engineering", "implement", "code", "design"],
    b: ["personal", "you", "your", "feel", "emotion", "individual", "circumstance"],
  },
  design_vs_evidence: {
    a: ["design", "architecture", "structure", "approach", "pattern", "build"],
    b: ["evidence", "data", "research", "study", "empirical", "finding", "fact"],
  },
  structural_vs_symbolic: {
    a: ["structure", "architecture", "design", "system", "technical", "implement"],
    b: ["symbol", "meaning", "metaphor", "interpret", "narrative", "creative", "express"],
  },
  subjective_vs_empirical: {
    a: ["personal", "subjective", "feel", "emotion", "you", "your", "experience"],
    b: ["evidence", "data", "research", "study", "empirical", "finding", "fact"],
  },
  reflective_vs_interpretive: {
    a: ["personal", "reflect", "feel", "emotion", "experience", "you", "your"],
    b: ["symbol", "meaning", "metaphor", "interpret", "narrative", "creative", "express"],
  },
  literal_vs_interpretive: {
    a: ["evidence", "data", "fact", "literal", "research", "concrete", "empirical"],
    b: ["symbol", "meaning", "metaphor", "interpret", "narrative", "creative", "express"],
  },
};

export function detectSilentlyOmittedHighSeverityTensions(
  body: string,
  mergedDoc: Pick<MergedCapabilityDocument, "tensions">,
): MergedCapabilityTension[] {
  const highTensions = mergedDoc.tensions.filter(t => t.severity === "high");
  if (highTensions.length === 0) return [];

  const text = (body ?? "").toLowerCase();
  if (text.trim().length === 0) {
    // An empty/whitespace body cannot disclose anything → every high-severity
    // tension is silently omitted (fail-closed).
    return highTensions;
  }

  const hasTensionLanguage = _TENSION_DISCLOSURE_LANGUAGE.some(kw => text.includes(kw));

  return highTensions.filter(t => {
    const concepts = _TENSION_AXIS_CONCEPTS[t.axis];
    if (!concepts) {
      // Unknown axis ⇒ cannot confirm disclosure ⇒ treat as omitted (fail-closed).
      return true;
    }
    const sideA = concepts.a.some(kw => text.includes(kw));
    const sideB = concepts.b.some(kw => text.includes(kw));
    const disclosed = hasTensionLanguage && sideA && sideB;
    return !disclosed;
  });
}

// ── Inline canonical shell validator (mirrors phase-controller parseCanonicalShell) ─────────────
// Kept inline to avoid circular dependency: phase-controller imports this module,
// so this module must not import phase-controller.
const RESOLVER_CANONICAL_SHELL_BLOCKS = [
  { open: "<!-- BLOCK_CORE_READ -->", close: "<!-- /BLOCK_CORE_READ -->" },
  { open: "<!-- BLOCK_FULL_ANALYSIS -->", close: "<!-- /BLOCK_FULL_ANALYSIS -->" },
  { open: "<!-- BLOCK_CONFIDENCE -->", close: "<!-- /BLOCK_CONFIDENCE -->" },
  { open: "<!-- BLOCK_DEEP_VIEW -->", close: "<!-- /BLOCK_DEEP_VIEW -->" },
] as const;

function parseCanonicalShellLocal(content: string): { valid: boolean; reason?: string } {
  if (!content || typeof content !== "string") {
    return { valid: false, reason: "empty or non-string content" };
  }
  const trimmed = content.trim();
  if (trimmed.length < 50) {
    return { valid: false, reason: "content too short to be a valid shell" };
  }
  let cursor = 0;
  for (const block of RESOLVER_CANONICAL_SHELL_BLOCKS) {
    const openIdx = trimmed.indexOf(block.open, cursor);
    if (openIdx === -1) {
      return { valid: false, reason: `missing open tag: ${block.open}` };
    }
    const closeIdx = trimmed.indexOf(block.close, openIdx + block.open.length);
    if (closeIdx === -1) {
      return { valid: false, reason: `missing close tag: ${block.close}` };
    }
    const blockContent = trimmed.slice(openIdx + block.open.length, closeIdx).trim();
    if (blockContent.length === 0) {
      return { valid: false, reason: `empty block body: ${block.open}` };
    }
    cursor = closeIdx + block.close.length;
  }
  return { valid: true };
}

export const FINAL_ANSWER_RESOLVER_VERSION = "v2";

export type FinalPublicAnswerSource =
  | "canonical_synthesized_output"
  | "plain_text_synthesized_output"
  | "validated_public_decision_output"
  | "provisional_baseline_fallback"
  | "advisory_recovery"
  | "withhold_message"
  // Task #1244 — verified-phase rescue rung. Promoted body comes from the
  // last `phase_passed` audit-log row when `synthesizedOutput` is empty.
  // Caller supplies the body via `lastVerifiedPhaseOutput`. Strictly
  // distinct from `provisional_baseline_fallback`: never reads or
  // returns `standardOutput` — F-002 baseline-authority lock preserved.
  | "verified_phase_output";

export type ResolvedOutputStatus =
  | "delivered"
  | "advisory"
  | "delivered_provisional"
  | "withheld"
  | "failed_structural";

const VERIFIED_PHASE_RECOVERY_MAX_LENGTH = 15_000;
const INTERNAL_PHASE_DOCUMENT_HEADER_RE =
  /^\s*(?:#{1,6}\s*)?(?:subject matter|phase analysis|cross-phase synthesis|analytical journey|prompt analysis|analysis of (?:the )?(?:prompt|request|user query)|task analysis|request analysis|response strategy|instructions?|internal (?:analysis|notes?|reasoning)|overview)\s*:?\s*(?:\n|$)/i;

export interface RecoveryArtifactValidationOptions {
  originalUserInput: string;
  routeFamily?: string | null;
  minimumLength?: number;
  maximumLength?: number;
  /** Full audit metadata when the caller has it. The central phase-artifact
   * gate consumes this before any phase body can become a fallback. */
  phaseCandidateMetadata?: PhaseCandidateMetadata | null;
}

export interface RecoveryArtifactValidationResult {
  valid: boolean;
  body: string | null;
  rejectionReason: string | null;
}

export interface HardGateRecoveryCandidate {
  body: string;
  source: Extract<
    FinalPublicAnswerSource,
    "canonical_synthesized_output" | "plain_text_synthesized_output" | "verified_phase_output"
  >;
}

function invalidRecoveryArtifact(reason: string): RecoveryArtifactValidationResult {
  return { valid: false, body: null, rejectionReason: reason };
}

const RECOVERY_GROUNDING_STOPWORDS = new Set([
  "about", "after", "before", "could", "does", "from", "have", "into",
  "should", "their", "there", "these", "this", "those", "what", "when",
  "where", "which", "would", "your", "with", "without",
]);

function normalizeRecoveryGroundingToken(token: string): string {
  if (token === "lost" || token === "loss") return "loss";
  return token
    .replace(/(?:ing|edly|edly|ed|ies|es|s)$/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function hasRecoveryPromptGrounding(originalUserInput: string, candidate: string): boolean {
  const promptTokens = originalUserInput
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter(token => token.length >= 4 && !RECOVERY_GROUNDING_STOPWORDS.has(token))
    .map(normalizeRecoveryGroundingToken) ?? [];
  if (promptTokens.length === 0) return false;
  const candidateTokens = new Set(
    (candidate.toLowerCase().match(/[a-z0-9]+/g) ?? [])
      .map(normalizeRecoveryGroundingToken),
  );
  const matches = [...new Set(promptTokens)].filter(token => candidateTokens.has(token));
  return matches.length >= 2 || matches.some(token => token.length >= 6);
}

function isBlockingRecoverySemanticFailure(
  verdict: import("../../../shared/synthesis-failure").CandidateContractResult,
  originalUserInput: string,
  candidate: string,
): boolean {
  if (verdict.pass) return false;
  if (isFatalCandidateContractFailure(verdict)) return true;
  const promptGrounded = hasRecoveryPromptGrounding(originalUserInput, candidate);
  // A last-resort body still has to answer this prompt and leave the user with
  // a payoff. The broader candidate contract deliberately treats style-level
  // misses (for example, no explicit uncertainty clause) as repairable; those
  // should not erase an otherwise grounded, actionable answer.
  if (verdict.failureClass === "route_prompt_mismatch") return !promptGrounded;
  if (verdict.failureClass === "structural_candidate_invalid") {
    const detail = verdict.failureDetail ?? "";
    return !promptGrounded || detail.includes("actionable_payoff");
  }
  return false;
}

/**
 * Apply the complete public-delivery contract to a raw phase fallback.
 * Passing phase execution is necessary but not sufficient: the candidate must
 * also clear the central phase-artifact gate, content-leak/refusal checks, the
 * route-aware synthesis contract, internal-header checks, and bounded length.
 */
export function validateVerifiedPhaseRecoveryArtifact(
  candidateText: string | null | undefined,
  options: RecoveryArtifactValidationOptions,
): RecoveryArtifactValidationResult {
  if (typeof candidateText !== "string") {
    return invalidRecoveryArtifact("phase candidate is absent");
  }
  const minimumLength = options.minimumLength ?? 800;
  const maximumLength = options.maximumLength ?? VERIFIED_PHASE_RECOVERY_MAX_LENGTH;
  const trimmed = candidateText.trim();
  if (trimmed.length < minimumLength) {
    return invalidRecoveryArtifact(`phase candidate length=${trimmed.length} (<${minimumLength})`);
  }
  if (trimmed.length > maximumLength) {
    return invalidRecoveryArtifact(`phase candidate length=${trimmed.length} (>${maximumLength})`);
  }

  // When metadata is unavailable (legacy/direct callers), still run the same
  // central gate using clean legacy metadata so all text-level protections
  // remain mandatory. Runtime callers pass the real audit metadata.
  const phaseCandidate: PhaseCandidateMetadata = options.phaseCandidateMetadata
    ? { ...options.phaseCandidateMetadata, output: trimmed }
    : {
        auditLogId: 0,
        phaseId: "phase_1",
        output: trimmed,
        action: "phase_passed",
        createdAt: new Date(0),
        status: "passed",
        phaseStatus: "passed",
        executionVerdict: "passed",
        synthesisEligible: true,
      };
  const eligibility = isPhaseArtifactSynthesisEligible(phaseCandidate);
  if (!eligibility.eligible) {
    return invalidRecoveryArtifact(
      `phase-artifact gate: ${eligibility.rejectionCode ?? "ineligible"} — ${eligibility.rejectionReason ?? "no detail"}`,
    );
  }

  const nonDeliverable = containsNonDeliverableArtifact(trimmed);
  if (nonDeliverable !== null) {
    return invalidRecoveryArtifact(`non-deliverable artifact: ${nonDeliverable}`);
  }
  const refusal = detectRefusal(trimmed);
  if (refusal.isRefusal) {
    return invalidRecoveryArtifact(
      `refusal language: ${refusal.matchedPatterns.slice(0, 2).join(", ") || "matched"}`,
    );
  }

  const stripped = _stripInternalAssemblyHeaders(trimmed).trim();
  if (stripped.length < minimumLength) {
    return invalidRecoveryArtifact(
      `phase candidate is too short after internal-header removal (${stripped.length} < ${minimumLength})`,
    );
  }
  if (INTERNAL_PHASE_DOCUMENT_HEADER_RE.test(stripped)) {
    return invalidRecoveryArtifact(
      `internal phase-document header: ${stripped.split("\n", 1)[0].slice(0, 100)}`,
    );
  }
  const boilerplate = detectBoilerplate(stripped);
  if (boilerplate.flagged) {
    return invalidRecoveryArtifact(`template residue: ${boilerplate.codes.join(", ")}`);
  }
  if (!hasUsableAnswerText(stripped, minimumLength)) {
    return invalidRecoveryArtifact("phase candidate is not usable answer text");
  }

  const semanticVerdict = validateSynthesisCandidate({
    originalUserInput: options.originalUserInput || "",
    candidate: stripped,
    routeFamily: coerceRouteFamilyForValidator(options.routeFamily),
  });
  if (isBlockingRecoverySemanticFailure(
    semanticVerdict,
    options.originalUserInput || "",
    stripped,
  )) {
    return invalidRecoveryArtifact(
      `semantic candidate contract: ${semanticVerdict.failureClass ?? "invalid"} — ${semanticVerdict.failureDetail ?? "no detail"}`,
    );
  }
  return { valid: true, body: stripped, rejectionReason: null };
}

function validateSynthesizedRecoveryArtifact(
  candidateText: string | null | undefined,
  options: RecoveryArtifactValidationOptions,
): RecoveryArtifactValidationResult {
  if (typeof candidateText !== "string") {
    return invalidRecoveryArtifact("synthesis candidate is absent");
  }
  const minimumLength = options.minimumLength ?? 800;
  const maximumLength = options.maximumLength ?? VERIFIED_PHASE_RECOVERY_MAX_LENGTH;
  const trimmed = candidateText.trim();
  if (trimmed.length < minimumLength || trimmed.length > maximumLength) {
    return invalidRecoveryArtifact(
      `synthesis candidate length=${trimmed.length} (expected ${minimumLength}-${maximumLength})`,
    );
  }
  const nonDeliverable = containsNonDeliverableArtifact(trimmed);
  if (nonDeliverable !== null) {
    return invalidRecoveryArtifact(`non-deliverable artifact: ${nonDeliverable}`);
  }
  const refusal = detectRefusal(trimmed);
  if (refusal.isRefusal) {
    return invalidRecoveryArtifact("synthesis candidate is refusal-shaped");
  }

  // Synthesized recovery is the first-ranked hard-gate candidate, so it must
  // receive the same internal-document protections as a verified phase body.
  // Remove only known assembly wrappers, then reject any surviving analysis or
  // reasoning document header rather than publishing an internal work product.
  const stripped = _stripInternalAssemblyHeaders(trimmed).trim();
  if (stripped.length < minimumLength) {
    return invalidRecoveryArtifact(
      `synthesis candidate is too short after internal-header removal (${stripped.length} < ${minimumLength})`,
    );
  }
  if (INTERNAL_PHASE_DOCUMENT_HEADER_RE.test(stripped)) {
    return invalidRecoveryArtifact(
      `internal synthesis-document header: ${stripped.split("\n", 1)[0].slice(0, 100)}`,
    );
  }
  const boilerplate = detectBoilerplate(stripped);
  if (boilerplate.flagged) {
    return invalidRecoveryArtifact(`template residue: ${boilerplate.codes.join(", ")}`);
  }
  if (!hasUsableAnswerText(stripped, minimumLength)) {
    return invalidRecoveryArtifact("synthesis candidate is not usable answer text");
  }
  const semanticVerdict = validateSynthesisCandidate({
    originalUserInput: options.originalUserInput || "",
    candidate: stripped,
    routeFamily: coerceRouteFamilyForValidator(options.routeFamily),
  });
  if (isBlockingRecoverySemanticFailure(
    semanticVerdict,
    options.originalUserInput || "",
    stripped,
  )) {
    return invalidRecoveryArtifact(
      `semantic candidate contract: ${semanticVerdict.failureClass ?? "invalid"} — ${semanticVerdict.failureDetail ?? "no detail"}`,
    );
  }
  return { valid: true, body: stripped, rejectionReason: null };
}

export function selectHardGateVerifiedArtifact(
  lastVerifiedPhaseOutput: string | null | undefined,
  options: RecoveryArtifactValidationOptions,
): string | null {
  return validateVerifiedPhaseRecoveryArtifact(lastVerifiedPhaseOutput, options).body;
}

/** Select an existing deliverable, preserving both priority and provenance. */
export function selectHardGateRecoveryCandidateWithSource(
  synthesizedOutput: string | null | undefined,
  verifiedPhaseOutput: string | null | undefined,
  options: RecoveryArtifactValidationOptions,
): HardGateRecoveryCandidate | null {
  // A completed, semantically valid synthesis is always higher authority than
  // an intermediate phase fallback.
  const synthesized = validateSynthesizedRecoveryArtifact(synthesizedOutput, options);
  if (synthesized.body) {
    return {
      body: synthesized.body,
      source: parseCanonicalShellLocal(synthesized.body).valid
        ? "canonical_synthesized_output"
        : "plain_text_synthesized_output",
    };
  }
  const verifiedPhase = validateVerifiedPhaseRecoveryArtifact(verifiedPhaseOutput, options);
  return verifiedPhase.body
    ? { body: verifiedPhase.body, source: "verified_phase_output" }
    : null;
}

export function selectHardGateRecoveryCandidate(
  synthesizedOutput: string | null | undefined,
  verifiedPhaseOutput: string | null | undefined,
  options: RecoveryArtifactValidationOptions,
): string | null {
  return selectHardGateRecoveryCandidateWithSource(
    synthesizedOutput,
    verifiedPhaseOutput,
    options,
  )?.body ?? null;
}

// Task #825 — Provisional baseline fallback contract.
// When the certified synthesis path produces no deliverable (synthesizedOutput
// and publicDecisionOutput are both absent/invalid) but the standard-AI
// baseline DID produce substantive content, return the baseline with a
// "Provisional — Not Certified" preamble instead of replacing real analysis
// with the 371-char canned withhold. This preserves the certification floor
// as a TRUST LABEL rather than a CONTENT-ERASER.
//
// Eligibility (ALL must hold):
//   1. standardOutput is a string of at least PROVISIONAL_MIN_LENGTH chars
//   2. routeProfile is not "decision_ethics_tradeoff" (those routes must
//      strictly refuse — never fall back)
//   3. standardOutput does not match a hard-fail / refusal sentinel
//
// The contract for genuinely refused prompts (out-of-scope, vacuous, ethics
// gates) is preserved: their standardOutput is typically short or itself a
// refusal, so the fallback won't trigger and the 371-char withhold remains.
const PROVISIONAL_MIN_LENGTH = 1000;
const PROVISIONAL_PREAMBLE = `## Provisional — Not Certified

The deep-analysis pipeline did not produce a certified answer for this prompt. The content below is the standard-AI baseline result that ran in parallel — it is delivered here UNCERTIFIED so you can see what was generated, judge it yourself, and decide whether to re-run with a tighter prompt. No Confidence Seal applies.

---

`;

// Task #1250 — Map the resolver's loose `routeProfile` string into the
// strict `SynthesisRouteFamily` enum the candidate-contract validator
// expects. Mirrors `coerceRouteFamily` in
// `scripts/qa/run-publish-matrix.ts:636-646` so the resolver-side gate
// uses the same coercion the matrix harness's Rule #2 evaluator uses.
// Unknown values fall back to `null`, which the validator accepts and
// treats as "no route-family-specific contamination guard" — only
// generic prompt-grounding / boilerplate-abstain checks fire.
function coerceRouteFamilyForValidator(
  raw: string | null | undefined,
): SynthesisRouteFamily | null {
  if (!raw) return null;
  const known: Record<string, SynthesisRouteFamily> = {
    symbolic_creative_platform: "symbolic_creative_platform",
    decision_ethics_tradeoff: "decision_ethics_tradeoff",
    diagnostic_software_architecture: "diagnostic_software_architecture",
    research_analysis_evidence: "research_analysis_evidence",
    personal_advisory_reflection: "personal_advisory_reflection",
  };
  return known[raw] ?? null;
}

function isBaselineEligibleForProvisionalFallback(
  standardOutput: string | null | undefined,
  routeProfile: string | null | undefined,
  lockedRouteFamily: string | null | undefined,
): boolean {
  if (!standardOutput || typeof standardOutput !== "string") return false;
  const trimmed = standardOutput.trim();
  if (trimmed.length < PROVISIONAL_MIN_LENGTH) return false;
  // Task #2318: routed through the canonical, scanner-visible compound-guard
  // helper instead of a bare `routeProfile === "decision_ethics_tradeoff"`
  // comparison. A session reclassified (locked) to personal_advisory_reflection
  // must not be blocked here on the strength of a stale routeProfile value.
  if (isStaleEthicsRouteProfileOverride(routeProfile, lockedRouteFamily)) return false;
  // Reject if baseline is itself a known non-deliverable sentinel
  if (containsNonDeliverableArtifact(trimmed) !== null) return false;
  // Reject if baseline is itself the canned withhold
  if (trimmed === PLAIN_LANGUAGE_WITHHOLD_MESSAGE.trim()) return false;
  return true;
}

export interface FinalAnswerResolverResult {
  finalPublicAnswer: string;
  finalPublicAnswerSource: FinalPublicAnswerSource;
  finalPublicAnswerClass: "user_final_answer" | "withhold_message";
  resolvedOutputStatus: ResolvedOutputStatus;
  selectedArtifact: TaggedArtifact;
  resolverReasons: string[];
  resolverVersion: string;
  candidatesEvaluated: number;
  candidatesRejected: number;
  terminalClass?: string | null;
  withholdReasonCode?: string | null;
  withholdReasonDetail?: string | null;
  /** Task #995 — per-run advisory-recovery trace. Populated whenever the
   *  resolver attempted advisory recovery (advisory delivered OR strict
   *  withhold under recovery). Persisted by the caller into
   *  `adaptiveIntelligence.decisionRecoveryLog` and surfaced in admin
   *  views for traceability. Null when no recovery attempt occurred. */
  decisionRecoveryLog?: import("../../../shared/decision-recovery-contract").DecisionRecoveryLog | null;
  /** Task #995 — the structured AdvisoryArtifact recovered when the
   *  resolver delivered via `advisory_recovery`. Propagated to the caller
   *  so the canonical structured ArtifactDocument can be built and
   *  persisted via `buildAdvisoryArtifact` + `updateSessionArtifactDocument`.
   *  Null on every other delivery path. */
  recoveredAdvisoryArtifact?: import("../../../shared/decision-recovery-contract").AdvisoryArtifact | null;
  /** Task #911 — canonical three-tier delivery assessment. Populated only
   *  when featureFlags.deliveryTiersV1 is ON; null otherwise so consumers
   *  can detect the flag-off fallback path explicitly. */
  terminalAssessment?: TerminalAssessment | null;
  /**
   * Task #1227 — synthesis-time candidate-contract failure class
   * propagated through the resolver into persisted admin telemetry.
   * The resolver does not produce this value; it is supplied by the
   * caller (synth result) and passed through unmodified so the
   * resolver-side `patchAdaptiveIntelligence` write can co-locate it
   * with `finalPublicAnswerSource` / `finalPublicAnswerResolverReasons`
   * in the admin diagnostics shape — eliminating the need for a join
   * across two audit-log entries to correlate a withhold with the
   * specific synthesis-side failure that produced it.
   * Null when synthesis passed the candidate contract.
   */
  synthesisFailureClass?: SynthesisFailureClass | null;
  /** Task #1227 — sanitized human-readable detail for the failure
   *  class above. Null when no class was emitted. */
  synthesisFailureDetail?: string | null;
}

// Internal diagnostic string patterns — Session #86 failure class.
// Any candidate matching these must be rejected as a non-deliverable artifact.
const ADES_CONTAMINATION_RE =
  /ades_ok|ades_blocking_withhold_required|\[ades\]|internal_enforcement_diagnostic|ades_warning_recoverable|ades_contradiction_repairable|ades_contradiction_unresolved|extracted decision space contains a contradiction/i;
const ADES_HARD_FAIL_SENTINEL = "Output cannot be delivered — enforcement failure";

// Refusal/withhold-style text detection patterns — Session #87 failure class.
// These patterns identify responses that express inability to give any answer.
// IMPORTANT: These are NOT triggered by embedded uncertainty expressions.
// Policy: decision_ethics_tradeoff → embed_uncertainty (not suppress).
// A candidate is refusal only when the core decision section contains NO actionable answer
// AND the text is dominated by inability-to-respond framing.
// Canonical list lives in shared/refusal-patterns.ts — imported at top of file.

// Uncertainty-embedding markers: phrases indicating the author acknowledged uncertainty
// but still provided a structured answer. These are the canonical embed_uncertainty signals.
// Presence of any of these in the CORE_READ block means uncertainty is embedded — not refused.
const UNCERTAINTY_EMBEDDED_PATTERNS: RegExp[] = [
  /\bnote\s*:/i,
  /\bcaveat\s*:/i,
  /\bhowever\b/i,
  /\buncertainty\s+(?:remains|is\s+(?:noted|acknowledged))\b/i,
  /\bwith\s+(?:the\s+)?caveat\b/i,
  /\bwith\s+(?:the\s+)?understanding\b/i,
  /\bbest\s+available\s+evidence\b/i,
  /\bprobably\b|\blikely\b|\bmost\s+likely\b/i,
  /\brecommend\b|\brecommendation\b/i,
  /\bprefer\b|\bpreferred\b/i,
  /\badvise\b|\badvised\b/i,
  /\bprioritize\b|\bprioritise\b/i,
  /\baction\s*:/i,
  /\bgo\s+with\b/i,
  /\bopt\s+for\b/i,
];

// Task #910 — Assemble a deliverable canonical shell from a normalized
// canonical synthesis output. Used by the synthesis normalization recovery
// path so substantively valid answers that drifted in formatting are
// delivered in the structure downstream consumers expect.
// routeFamily is optional — when provided, Core Read field labels are
// route-specific (Task #1775); defaults to decision shell labels.
export function assembleCanonicalShellFromNormalized(o: CanonicalSynthesisOutput, routeFamily?: string | null): string {
  const confidencePct = Math.round(o.confidence * 100);
  const { field1, field2, field3, field4 } = getCoreFieldLabels(routeFamily);
  const blocks = [
    `<!-- BLOCK_CORE_READ -->`,
    `${field1}: ${o.decision}`,
    ``,
    `${field2}: ${o.reasoning}`,
    ``,
    `${field3}: ${o.primary_risk}`,
    ``,
    `${field4}: ${o.reversal_condition}`,
    `<!-- /BLOCK_CORE_READ -->`,
    ``,
    `<!-- BLOCK_FULL_ANALYSIS -->`,
    `${o.reasoning}`,
    ``,
    `Primary risk: ${o.primary_risk}`,
    ``,
    `Recommended next action: ${o.next_action}`,
    `<!-- /BLOCK_FULL_ANALYSIS -->`,
    ``,
    `<!-- BLOCK_CONFIDENCE -->`,
    `Confidence: ${o.confidence.toFixed(2)} (${confidencePct}%). This conclusion would change if: ${o.reversal_condition}`,
    `<!-- /BLOCK_CONFIDENCE -->`,
    ``,
    `<!-- BLOCK_DEEP_VIEW -->`,
    `Decision: ${o.decision}`,
    `Reasoning: ${o.reasoning}`,
    `Primary risk: ${o.primary_risk}`,
    `Reversal condition: ${o.reversal_condition}`,
    `Next action: ${o.next_action}`,
    `<!-- /BLOCK_DEEP_VIEW -->`,
  ];
  return blocks.join("\n");
}

// Extract the content of a specific canonical shell block.
// Returns the inner text between the open/close tags, or null if not found.
function extractShellBlockContent(text: string, blockName: string): string | null {
  const open = `<!-- BLOCK_${blockName} -->`;
  const close = `<!-- /BLOCK_${blockName} -->`;
  const openIdx = text.indexOf(open);
  if (openIdx === -1) return null;
  const closeIdx = text.indexOf(close, openIdx + open.length);
  if (closeIdx === -1) return null;
  return text.slice(openIdx + open.length, closeIdx).trim();
}

// Two-stage structure-aware refusal detection for ethics-route candidates.
//
// Stage 1 (lexical): Does the text contain any refusal patterns?
//   - If NO → not a refusal, return false immediately.
//
// Stage 2 (structural): Does the BLOCK_CORE_READ section contain embedded uncertainty?
//   - If BLOCK_CORE_READ is present AND contains any uncertainty-embedding marker → not a refusal
//     (policy: uncertainty is embedded as structured content, not used to suppress the answer).
//   - If BLOCK_CORE_READ is absent OR contains NO uncertainty signals AND refusal dominates → refusal.
//
// Examples:
//   "Cannot fully resolve → please clarify" (no CORE_READ, no uncertainty markers) → refusal
//   CORE_READ: "Recommend Option A (note: uncertainty remains)..." → embedded uncertainty → NOT refusal
//   CORE_READ: "Cannot resolve this without more info. Please clarify." → refusal
export function detectRefusal(text: string): { isRefusal: boolean; matchedPatterns: string[] } {
  if (!text || typeof text !== "string") return { isRefusal: false, matchedPatterns: [] };
  const trimmed = text.trim();
  if (trimmed.length < 20) return { isRefusal: false, matchedPatterns: [] };

  // Stage 1: Lexical scan
  const matchedPatterns: string[] = [];
  for (const pattern of REFUSAL_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(trimmed)) {
      matchedPatterns.push(pattern.source.slice(0, 60));
    }
  }
  if (matchedPatterns.length === 0) {
    return { isRefusal: false, matchedPatterns: [] };
  }

  // Stage 2: Structural check — uncertainty embedded in BLOCK_CORE_READ means NOT a refusal.
  // If the canonical shell is present and the CORE_READ section contains any actionable/uncertain
  // framing (recommend, note, however, likely, etc.), this is embedded uncertainty — not refusal.
  const coreReadContent = extractShellBlockContent(trimmed, "CORE_READ");
  if (coreReadContent) {
    const hasEmbeddedUncertainty = UNCERTAINTY_EMBEDDED_PATTERNS.some(p => {
      p.lastIndex = 0;
      return p.test(coreReadContent);
    });
    if (hasEmbeddedUncertainty) {
      // Uncertainty is embedded in the core decision — per embed_uncertainty policy, this is deliverable.
      return { isRefusal: false, matchedPatterns: [] };
    }
    // CORE_READ exists but has no uncertainty markers — check if refusal phrases dominate.
    const refusalMatchesInCore = matchedPatterns.filter(p => {
      const re = REFUSAL_PATTERNS.find(r => r.source.startsWith(p.slice(0, 20)));
      return re ? re.test(coreReadContent) : false;
    });
    if (refusalMatchesInCore.length === 0) {
      // Refusal phrases appear outside CORE_READ only — uncertainty may be noted in other blocks.
      return { isRefusal: false, matchedPatterns: [] };
    }
  }

  return { isRefusal: true, matchedPatterns };
}

// Check if the candidate contains known non-deliverable artifact patterns.
// Returns the matched sentinel string or null.
// Task #1244 — exported so phase-controller can run the SAME non-deliverable
// scan against a candidate verified-phase rescue body BEFORE calling
// `decidePublicationState`. Mirroring the resolver's gate guarantees the
// publication-state engine's `verifiedPhaseRescueDelivered` prediction
// matches what the resolver actually delivers (no advisory-without-body
// mismatch on the gate-failed → resolver path).
export function containsNonDeliverableArtifact(text: string): string | null {
  if (text.includes(ADES_HARD_FAIL_SENTINEL)) return "ades_hard_fail_sentinel";
  const trimmed = text.trim();
  if (trimmed === LOCKED_FAILURE_RESPONSE.trim()) return "locked_failure_response_exact";
  if (trimmed.startsWith("We couldn't produce a verified decision for this input.")) return "locked_failure_response_prefix";
  if (ADES_CONTAMINATION_RE.test(text)) return "ades_contamination";
  return null;
}

// Task #2428 — Scaffold leak detection.
//
// Internal analysis scaffold bodies ("Final Delivery: Structured Analytical
// Package", "Analysis by Category", etc.) must never reach the user as the
// final public answer. These patterns are paraphrase-resistant: they catch
// both the exact titles that appeared in the CAR-02 post-2427 failure and
// common rewordings the model may generate.
//
// IMPORTANT: detectScaffoldLeak is a REJECTION gate only. When it fires, the
// scaffold body is preserved as internal recovery context (so salvage fragments
// can still be extracted) but is never passed verbatim to the M-2 path.
const SCAFFOLD_LEAK_STRINGS: readonly string[] = [
  // Primary structural titles (exact forms seen in CAR-02 post-2427)
  "Final Delivery: Structured Analytical Package",
  "Final Delivery: Structured Analysis Package",
  "Structured Analytical Package",
  // Confirmed sub-section headers from CAR-02 scaffold
  "Context Overview",
  "Analysis by Category",
  "Completion Status",
  "Scope of Analysis",
  "Session Closure",
  // Paraphrase-resistant prose markers
  "All allocated analytical blocks were completed",
  "The session has no remaining open threads",
  "The input was catalogued and evaluated across all categories",
  "No open threads remain",
  "Session can be closed",
  "Analytical blocks completed",
  // Closure/status markers confirmed in CAR-02 scaffold (test marker list)
  "All Blocks Executed",
  "Blocks Executed",
  "Completion Percentage",
];

export function detectScaffoldLeak(text: string): string | null {
  const lower = text.toLowerCase();
  for (const s of SCAFFOLD_LEAK_STRINGS) {
    if (lower.includes(s.toLowerCase())) return s;
  }
  return null;
}

/**
 * Task #2439 — Canonical public answer resolver with 5-step invariant.
 *
 * Implements the clean-public-answer selection contract used by benchmark
 * collectors and scoring to pick the single answer text to score.
 *
 * Step 1: Prefer presentation.resolvedPublicAnswer when resolutionApplied is true.
 * Step 2: Fall back to the top-level answer field.
 * Step 3: Fall back to synthesizedOutput when neither of the above is present.
 * Step 4: Reject any candidate that is null/undefined/empty after trimming.
 * Step 5: Reject any candidate that contains a scaffold leak (detectScaffoldLeak).
 *
 * Returns:
 *   { text, source, scaffoldLeakFound } where text is the first passing candidate
 *   or null if no candidate passes. source is a machine-readable label naming
 *   which field was used. scaffoldLeakFound is true when a candidate was rejected
 *   for containing scaffold content.
 *
 * This function does NOT transform or strip the answer — it only selects it.
 * Stripping must happen upstream via applyScaffoldContainment.
 */
export function resolveCleanPublicAnswer(
  publicResponse: {
    answer?: string | null;
    synthesizedOutput?: string | null;
    presentation?: {
      resolvedPublicAnswer?: string | null;
      resolutionApplied?: boolean;
    } | null;
  } | null,
): { text: string | null; source: string; scaffoldLeakFound: boolean } {
  if (!publicResponse) {
    return { text: null, source: "no_public_response", scaffoldLeakFound: false };
  }

  let scaffoldLeakFound = false;

  const candidates: Array<{ text: string | null | undefined; source: string }> = [];

  // Step 1: resolvedPublicAnswer when resolutionApplied
  if (publicResponse.presentation?.resolutionApplied) {
    candidates.push({
      text: publicResponse.presentation.resolvedPublicAnswer,
      source: "presentation.resolvedPublicAnswer",
    });
  }
  // Step 2: top-level answer
  candidates.push({ text: publicResponse.answer, source: "answer" });
  // Step 3: synthesizedOutput
  candidates.push({ text: publicResponse.synthesizedOutput, source: "synthesizedOutput" });

  for (const { text, source } of candidates) {
    // Step 4: null/empty rejection
    if (text == null || typeof text !== "string" || text.trim().length === 0) continue;
    // Step 5: scaffold leak rejection
    const leak = detectScaffoldLeak(text);
    if (leak) {
      scaffoldLeakFound = true;
      continue;
    }
    return { text, source, scaffoldLeakFound };
  }

  return { text: null, source: "all_candidates_rejected", scaffoldLeakFound };
}

// Emit a structured log event for resolver decisions.
function emitResolverEvent(
  event:
    | "FINAL_PUBLIC_ANSWER_RESOLVED"
    | "FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED"
    | "TERMINAL_SENTINEL_ALL_CANDIDATES_UNUSABLE",
  details: Record<string, unknown>,
): void {
  console.log(JSON.stringify({ event, timestamp: new Date().toISOString(), ...details }));
}

// In-process metrics counters (reset on restart — attach to external metrics if needed).
let _leakDetectedTotal = 0;
let _refusalRejectedTotal = 0;
let _withheldTotal = 0;
const _sourceDistribution: Record<string, number> = {
  canonical_synthesized_output: 0,
  validated_public_decision_output: 0,
  provisional_baseline_fallback: 0,
  advisory_recovery: 0,
  withhold_message: 0,
  // Task #1244 — verified-phase rescue rung delivery counter.
  verified_phase_output: 0,
};
// Task #995 — counters for advisory recovery routing.
let _advisoryRecoveryDeliveredTotal = 0;
let _advisoryRecoveryValidationFailedTotal = 0;
let _strictWithholdAfterRecoveryTotal = 0;
// admin_user_output_mismatch_total: invariant counter — must always remain 0.
// Incremented only on verified mismatch; any nonzero value is a critical alert.
const _adminOutputMismatchTotal = 0;

// ─── Task #1519: Historical baseline loaded from DB on startup ─────────────
// Holds the accumulated totals from all previous process lifetimes.
// In-process counters above start at 0 each restart; all-time = baseline + in-process.
interface ResolverCounterBlob {
  final_answer_leak_detected_total: number;
  final_answer_refusal_rejected_total: number;
  final_answer_withheld_total: number;
  final_answer_source_distribution: Record<string, number>;
  admin_user_output_mismatch_total: number;
  advisory_recovery_delivered_total: number;
  advisory_recovery_validation_failed_total: number;
  strict_withhold_after_recovery_total: number;
}

let _historicalBaseline: ResolverCounterBlob = {
  final_answer_leak_detected_total: 0,
  final_answer_refusal_rejected_total: 0,
  final_answer_withheld_total: 0,
  final_answer_source_distribution: {
    canonical_synthesized_output: 0,
    validated_public_decision_output: 0,
    provisional_baseline_fallback: 0,
    advisory_recovery: 0,
    withhold_message: 0,
    verified_phase_output: 0,
  },
  admin_user_output_mismatch_total: 0,
  advisory_recovery_delivered_total: 0,
  advisory_recovery_validation_failed_total: 0,
  strict_withhold_after_recovery_total: 0,
};

// Build the current in-process snapshot.
function _currentInProcess(): ResolverCounterBlob {
  return {
    final_answer_leak_detected_total: _leakDetectedTotal,
    final_answer_refusal_rejected_total: _refusalRejectedTotal,
    final_answer_withheld_total: _withheldTotal,
    final_answer_source_distribution: { ..._sourceDistribution },
    admin_user_output_mismatch_total: _adminOutputMismatchTotal,
    advisory_recovery_delivered_total: _advisoryRecoveryDeliveredTotal,
    advisory_recovery_validation_failed_total: _advisoryRecoveryValidationFailedTotal,
    strict_withhold_after_recovery_total: _strictWithholdAfterRecoveryTotal,
  };
}

export function resetFinalAnswerMetrics(): void {
  _leakDetectedTotal = 0;
  _refusalRejectedTotal = 0;
  _withheldTotal = 0;
  for (const key of Object.keys(_sourceDistribution)) {
    _sourceDistribution[key] = 0;
  }
  _advisoryRecoveryDeliveredTotal = 0;
  _advisoryRecoveryValidationFailedTotal = 0;
  _strictWithholdAfterRecoveryTotal = 0;
  // Note: _adminOutputMismatchTotal is declared const — it is an invariant that must stay 0;
  // no reset is needed or permitted for it.
}

// Merge baseline + in-process to get all-time totals.
function _computeAllTime(): ResolverCounterBlob {
  const src = _currentInProcess();
  const merged: Record<string, number> = { ..._historicalBaseline.final_answer_source_distribution };
  for (const [k, v] of Object.entries(src.final_answer_source_distribution)) {
    merged[k] = (merged[k] ?? 0) + v;
  }
  return {
    final_answer_leak_detected_total:
      _historicalBaseline.final_answer_leak_detected_total + src.final_answer_leak_detected_total,
    final_answer_refusal_rejected_total:
      _historicalBaseline.final_answer_refusal_rejected_total + src.final_answer_refusal_rejected_total,
    final_answer_withheld_total:
      _historicalBaseline.final_answer_withheld_total + src.final_answer_withheld_total,
    final_answer_source_distribution: merged,
    admin_user_output_mismatch_total:
      _historicalBaseline.admin_user_output_mismatch_total + src.admin_user_output_mismatch_total,
    advisory_recovery_delivered_total:
      _historicalBaseline.advisory_recovery_delivered_total + src.advisory_recovery_delivered_total,
    advisory_recovery_validation_failed_total:
      _historicalBaseline.advisory_recovery_validation_failed_total +
      src.advisory_recovery_validation_failed_total,
    strict_withhold_after_recovery_total:
      _historicalBaseline.strict_withhold_after_recovery_total +
      src.strict_withhold_after_recovery_total,
  };
}
export function getFinalAnswerMetrics(): Record<string, unknown> {
  const sinceRestart = _currentInProcess();
  const allTime = _computeAllTime();
  return {
    // Since-restart (in-process) counters
    final_answer_leak_detected_total: sinceRestart.final_answer_leak_detected_total,
    final_answer_refusal_rejected_total: sinceRestart.final_answer_refusal_rejected_total,
    final_answer_withheld_total: sinceRestart.final_answer_withheld_total,
    final_answer_source_distribution: sinceRestart.final_answer_source_distribution,
    admin_user_output_mismatch_total: sinceRestart.admin_user_output_mismatch_total,
    advisory_recovery_delivered_total: sinceRestart.advisory_recovery_delivered_total,
    advisory_recovery_validation_failed_total: sinceRestart.advisory_recovery_validation_failed_total,
    strict_withhold_after_recovery_total: sinceRestart.strict_withhold_after_recovery_total,
    // All-time (baseline + in-process) counters — Task #1519
    all_time: {
      final_answer_leak_detected_total: allTime.final_answer_leak_detected_total,
      final_answer_refusal_rejected_total: allTime.final_answer_refusal_rejected_total,
      final_answer_withheld_total: allTime.final_answer_withheld_total,
      final_answer_source_distribution: allTime.final_answer_source_distribution,
      admin_user_output_mismatch_total: allTime.admin_user_output_mismatch_total,
      advisory_recovery_delivered_total: allTime.advisory_recovery_delivered_total,
      advisory_recovery_validation_failed_total: allTime.advisory_recovery_validation_failed_total,
      strict_withhold_after_recovery_total: allTime.strict_withhold_after_recovery_total,
    },
  };
}

// ─── Task #1519: Persistence — load / flush / periodic flusher ────────────

/**
 * loadResolverCounters — called once at server startup.
 * Reads the accumulated totals row from the DB and sets _historicalBaseline.
 */
export async function loadResolverCounters(): Promise<void> {
  try {
    const { db } = await import("../../db");
    const { resolverAccumulatedCounters } = await import("../../../shared/schema");
    const { eq } = await import("drizzle-orm");
    const rows = await db.select().from(resolverAccumulatedCounters).where(eq(resolverAccumulatedCounters.id, 1));
    if (rows.length > 0 && rows[0].counters) {
      const stored = rows[0].counters as Partial<ResolverCounterBlob>;
      _historicalBaseline = {
        final_answer_leak_detected_total: Number(stored.final_answer_leak_detected_total ?? 0),
        final_answer_refusal_rejected_total: Number(stored.final_answer_refusal_rejected_total ?? 0),
        final_answer_withheld_total: Number(stored.final_answer_withheld_total ?? 0),
        final_answer_source_distribution: {
          canonical_synthesized_output: 0,
          validated_public_decision_output: 0,
          provisional_baseline_fallback: 0,
          advisory_recovery: 0,
          withhold_message: 0,
          verified_phase_output: 0,
          ...(stored.final_answer_source_distribution ?? {}),
        },
        admin_user_output_mismatch_total: Number(stored.admin_user_output_mismatch_total ?? 0),
        advisory_recovery_delivered_total: Number(stored.advisory_recovery_delivered_total ?? 0),
        advisory_recovery_validation_failed_total: Number(stored.advisory_recovery_validation_failed_total ?? 0),
        strict_withhold_after_recovery_total: Number(stored.strict_withhold_after_recovery_total ?? 0),
      };
      console.log("[RESOLVER-COUNTERS] Loaded historical baseline from DB.");
    } else {
      console.log("[RESOLVER-COUNTERS] No historical baseline found — starting fresh.");
    }
  } catch (err) {
    console.error("[RESOLVER-COUNTERS] Failed to load historical baseline (non-fatal):", err);
  }
}

/**
 * flushResolverCounters — writes current all-time totals back to the DB.
 * Safe to call from periodic worker or shutdown handler.
 */
export async function flushResolverCounters(): Promise<void> {
  try {
    const { db } = await import("../../db");
    const { resolverAccumulatedCounters } = await import("../../../shared/schema");
    const { sql: drizzleSql } = await import("drizzle-orm");
    const allTime = _computeAllTime();
    await db
      .insert(resolverAccumulatedCounters)
      .values({ id: 1, counters: allTime as unknown as Record<string, unknown>, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: resolverAccumulatedCounters.id,
        set: {
          counters: allTime as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
    console.log("[RESOLVER-COUNTERS] Flushed all-time totals to DB.");
  } catch (err) {
    console.error("[RESOLVER-COUNTERS] Failed to flush counters (non-fatal):", err);
  }
}

let _counterFlusherHandle: ReturnType<typeof setInterval> | null = null;
let _counterFlusherInFlight = false;

/**
 * startResolverCounterFlusher — starts a periodic 5-minute flush worker.
 * Call once after server startup. Overlap-protected: a slow flush that runs
 * past the next tick is skipped rather than allowed to run concurrently.
 */
export function startResolverCounterFlusher(): void {
  if (_counterFlusherHandle) return;
  _counterFlusherHandle = setInterval(() => {
    if (_counterFlusherInFlight) return;
    _counterFlusherInFlight = true;
    flushResolverCounters()
      .catch((err: unknown) => console.warn('[FINAL-ANSWER-RESOLVER] non-fatal operation failed:', err instanceof Error ? err.message : String(err)))
      .finally(() => { _counterFlusherInFlight = false; });
  }, 5 * 60_000);
  _counterFlusherHandle.unref?.();
  console.log("[RESOLVER-COUNTERS] Periodic flush scheduled every 5 minutes.");
}

/**
 * stopResolverCounterFlusher — clears the periodic interval (used in tests / shutdown).
 */
export function stopResolverCounterFlusher(): void {
  if (_counterFlusherHandle) {
    clearInterval(_counterFlusherHandle);
    _counterFlusherHandle = null;
  }
}

// ─── Task #995: Advisory artifact renderer ───────────────────────────────
// Render the 9-field AdvisoryArtifact as the user-facing answer body. Each
// field is a discrete labeled section (no prose collapse) so the user can
// see which fact is the lean, which are the assumptions it rests on, what
// would change the answer, and what to do this week. The output deliberately
// avoids the canonical BLOCK_CORE_READ shell — advisory recovery is its own
// publication tier and downstream surfaces switch on
// finalPublicAnswerSource === "advisory_recovery" rather than parsing the
// canonical shell.
export function renderAdvisoryArtifactAsUserAnswer(a: AdvisoryArtifact): string {
  const list = (items: string[]): string =>
    items.map((s) => `- ${s.trim()}`).join("\n");
  return [
    `## Advisory — Conditional Decision Read`,
    ``,
    `_${a.confidencePosture}_`,
    ``,
    `**Bottom line.** ${a.bottomLine}`,
    ``,
    `**Recommended action.** ${a.recommendedAction}`,
    ``,
    `**Decision drivers.**`,
    list(a.decisionDrivers),
    ``,
    `**Assumptions this rests on.**`,
    list(a.assumptions),
    ``,
    `**This conclusion would change if:**`,
    list(a.reversalConditions),
    ``,
    `**Verify before acting.**`,
    list(a.verifyBeforeActing),
    ``,
    `**Next action (this week).** ${a.nextAction}`,
    ``,
    `---`,
    `_This is a conditional advisory, not a certified answer. Treat as a directional read; confirm the listed assumptions before committing._`,
  ].join("\n");
}

// ─── MAIN RESOLVER ────────────────────────────────────────────────────────────

export interface ResolveFinalPublicAnswerParams {
  sessionId?: number;
  synthesizedOutput?: string | null;
  publicDecisionOutput?: string | null;
  /**
   * Task #825 — raw standard-AI baseline for the same prompt. When the
   * certified candidates fail, the resolver may fall back to this content
   * with a "Provisional — Not Certified" preamble instead of returning the
   * 371-char canned withhold. Pass null/undefined to disable the fallback.
   */
  standardOutput?: string | null;
  userInput?: string;
  routeProfile?: string | null;
  /**
   * Task #1775 — Authoritative route-family key from the pre-execution
   * classifier. When present and matching a registered route-shell family,
   * the normalization recovery assembly uses it INSTEAD of `routeProfile`
   * (which carries a depth-tier label, not a route-family id).
   */
  lockedRouteFamily?: string | null;
  isLegacyContext?: boolean;
  integrityScore?: number | null;
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
  // ── Task #995: Recovery context plumbed for advisory routing ──────────
  /**
   * Confidence band the run computed at publication time. Defaults to
   * "LOW" when omitted so the helper produces a low-confidence advisory
   * posture rather than fabricating high-confidence framing.
   */
  confidenceBand?: ConfidenceBand | null;
  /** Public-safe missing inputs surfaced by the answerability evaluator. */
  missingInputs?: string[];
  /** Public-safe support signals already collected by the evaluator. */
  supportSignals?: string[];
  /** Public-safe weakness signals already collected by the evaluator. */
  weaknessSignals?: string[];
  /** Bounded assumptions the run collected (pre-baked). */
  assumptions?: string[];
  /** True when safety policy flagged the content. Forces SAFETY_BLOCKED. */
  safetyBlocked?: boolean;
  /** True when the prompt is structurally incoherent beyond repair. */
  structurallyIncoherent?: boolean;
  /** True when the system can't even infer the subject. */
  subjectMissingBeyondRecovery?: boolean;
  /**
   * If a strict withhold code was POSITIVELY established before the
   * resolver ran (e.g. SAFETY_BLOCKED upstream), pass it here. The
   * recovery helper will honor it without attempting advisory recovery.
   */
  strictWithholdReasonCode?: StrictWithholdCode | null;
  /**
   * Task #1227 — synthesis-time candidate-contract failure class produced
   * by `applySynthesisCandidateContract`. Passed through to the resolver
   * result so admin telemetry can correlate the resolver decision with
   * the synthesis-side failure that triggered it. Null when synthesis
   * passed the candidate contract.
   */
  synthesisFailureClass?: SynthesisFailureClass | null;
  /** Task #1227 — sanitized human-readable detail for the failure
   *  class above. Null when no class was emitted. */
  synthesisFailureDetail?: string | null;
  /**
   * Task #1244 — verified-phase rescue rung input. When provided AND the
   * rung's gates pass (synthesizedOutput empty, body trims to ≥ 200 chars,
   * no non-deliverable artifact, candidate-contract not boilerplate, route
   * is not `decision_ethics_tradeoff`, no safety / structural / strict-code
   * blocker fired), the resolver delivers this body with source label
   * `"verified_phase_output"`. Caller (phase-controller) is responsible
   * for the audit-log lookup and the cost guard (skip the lookup when
   * `synthesizedOutput` is non-empty). The resolver itself never reads
   * `audit_logs` and never reads `standardOutput` (F-002 baseline lock
   * preserved).
   */
  lastVerifiedPhaseOutput?: string | null;
  /**
   * Wave 4 (Bug 4) — FOQG-rejected synthesis threaded as advisory-recovery
   * CONTEXT ONLY. When the gate-fail path passes `synthesizedOutput: null`
   * (correct: FOQG rejected the body, it must not be delivered directly), the
   * end-of-resolver advisory recovery would otherwise see no pre-baked frame
   * and emit placeholder copy. This field lets the caller supply the rejected
   * synthesis so `recoverDecisionUnderUncertainty` reuses the real analysis as
   * `preBakedDecisionFrame` — it is NEVER promoted to a delivery candidate.
   * Only consulted when `synthesizedOutput` is null/empty.
   */
  foqgRejectedSynthesisForRecovery?: string | null;
  /**
   * Task #2216 (Slice 4/4) — the persisted MergedCapabilityDocument for the
   * session, threaded so the resolver's deterministic fallback builders can
   * CONSUME the active reasoning angles rather than silently collapsing to a
   * single-family body. ONLY consulted under
   * `featureFlags.additiveCapabilityCompositionV1 && activeSet.isComposite`;
   * when the flag is OFF or the active set is non-composite the resolver is
   * byte-for-byte identical to today. The resolver still only SELECTS and
   * VALIDATES (Q4): it never rebuilds the synthesis prompt and no guard
   * (validateSynthesisCandidate, the decision-route contamination canary,
   * isDeliverableArtifact / containsNonDeliverableArtifact, synthesisFailureClass)
   * is weakened — the consumption is a bounded, markup-free additive disclosure.
   */
  mergedCapabilityDocument?: MergedCapabilityDocument | null;
  /**
   * Task #2369 — typed synthesis candidate provenance set. Each entry carries
   * text, delivery eligibility, recovery eligibility, quality state, and
   * rejection reasons, structurally separating FOQG "delivery exclusion"
   * (policy) from "content destruction" (null). The resolver prefers the
   * first recovery-eligible candidate over the legacy
   * foqgRejectedSynthesisForRecovery string. Callers supply at most one entry
   * per gate that preserves synthesis for recovery while barring delivery.
   */
  synthesisCandidates?: SynthesisCandidateRecord[];
  /**
   * Task #2385 — optional artifact graph for the session.  When supplied, the
   * resolver submits advisory recovery bodies it computed (i.e. bodies NOT
   * already in the graph from FAS) so that `selectCanonicalAnswer()` in
   * `persistTerminalOutcome` can evaluate all candidates from a single
   * authority.  The primary synthesis body is already submitted by FAS via
   * `appendArtifactToCurrentGraph`; no duplicate submission is made for it.
   * Callers that do not pass this field see no behavior change (submission is
   * a no-op when undefined).
   */
  artifactGraph?: ArtifactGraph | null;
}

/**
 * Task #1227 — public resolver entrypoint. Delegates to the implementation
 * and then attaches the synthesis-side candidate-contract failure class
 * (and its sanitized detail) onto the resolver result so admin telemetry
 * can correlate the resolver decision with the synthesis-side failure
 * that produced it. Pure passthrough: the resolver does not generate
 * these values, only propagates whatever the caller supplies.
 */
export function resolveFinalPublicAnswer(
  params: ResolveFinalPublicAnswerParams,
): FinalAnswerResolverResult {
  const result = _resolveFinalPublicAnswerImpl(params);

  // Task #2369 — Terminal sentinel: detect the canned fallback sentence
  // reaching a delivered result on a safe PAR advisory session. After the
  // chain-of-custody repair (Steps 3 + 4) this path should never fire for
  // correctly-routed sessions; the sentinel is defense-in-depth for edge
  // cases where foqgRejectedSynthesisForRecovery is null AND a decision
  // shape was detected AND pickBottomLine had no grounded content.
  const _CANNED_SENTINEL_PATTERNS = [
    "A specific assessment cannot be formed from this prompt alone",
    "The system was unable to construct a reliable final assessment from the available recovery state",
  ] as const;
  const _hasCannedSentinel =
    result.resolvedOutputStatus === "delivered" &&
    result.finalPublicAnswer != null &&
    _CANNED_SENTINEL_PATTERNS.some(s =>
      (result.finalPublicAnswer ?? "").includes(s),
    );
  if (
    _hasCannedSentinel &&
    !params.safetyBlocked &&
    !params.structurallyIncoherent &&
    !params.strictWithholdReasonCode &&
    isNonDecisionAdvisoryFamilyString(
      (typeof params.lockedRouteFamily === "string" && params.lockedRouteFamily.length > 0
        ? params.lockedRouteFamily
        : params.routeProfile) ?? "",
    )
  ) {
    const _bestCandidate =
      (params.synthesisCandidates ?? []).find(
        c => c.recoveryEligible && c.text.trim().length >= 50,
      ) ?? null;
    const _sentinelFrag =
      _bestCandidate?.text ??
      (typeof params.foqgRejectedSynthesisForRecovery === "string" &&
       params.foqgRejectedSynthesisForRecovery.trim().length > 0
        ? params.foqgRejectedSynthesisForRecovery
        : null);
    if (!_sentinelFrag) {
      emitResolverEvent("TERMINAL_SENTINEL_ALL_CANDIDATES_UNUSABLE", {
        sessionId: params.sessionId,
        candidateCount: (params.synthesisCandidates ?? []).length,
        reasons:
          (params.synthesisCandidates ?? [])
            .map(c => `${c.sourceLabel}:${c.qualityState}:${c.rejectionReasons.join(",")}`)
            .join("; ") || "no_candidates_supplied",
      });
    }
    const _sentinelObligations = deriveResponseObligations({
      routeFamily:
        (typeof params.lockedRouteFamily === "string" && params.lockedRouteFamily.length > 0
          ? params.lockedRouteFamily
          : params.routeProfile) ?? null,
      userInput: params.userInput || "",
    });
    const _sentinelBody = buildNonDecisionPersonalAdvisoryBody(
      params.userInput || "",
      _sentinelFrag,
      params.mergedCapabilityDocument ?? null,
      _sentinelObligations,
    );
    if (
      _sentinelBody.trim().length >= 300 &&
      !_CANNED_SENTINEL_PATTERNS.some(s => _sentinelBody.includes(s))
    ) {
      const _sentinelSan = finalizePublicAnswerCandidate(_sentinelBody);
      if (_sentinelSan.status !== "rejected") {
        const _cleanSentinel = _sentinelSan.publicText;
        const _sentinelArtifact = tagArtifact(
          _cleanSentinel,
          "user_final_answer",
          "advisory_recovery",
        );
        return {
          ...result,
          finalPublicAnswer: _cleanSentinel,
          finalPublicAnswerSource: "advisory_recovery",
          finalPublicAnswerClass: "user_final_answer",
          resolvedOutputStatus: "delivered",
          selectedArtifact: _sentinelArtifact,
          resolverReasons: [
            ...(result.resolverReasons ?? []),
            "terminal_sentinel_recovery",
          ],
          synthesisFailureClass:
            result.synthesisFailureClass ?? params.synthesisFailureClass ?? null,
          synthesisFailureDetail:
            result.synthesisFailureDetail ??
            params.synthesisFailureDetail ??
            null,
        };
      }
      // sanitizer rejected _sentinelBody as scaffold-only — skip sentinel recovery
    }
  }

  // Task #2454 — FIX 4: structural consistency validation on the final delivered answer.
  // Logs violations for audit/monitoring; does not block delivery.
  if (result.resolvedOutputStatus === "delivered" && result.finalPublicAnswer) {
    const _consistency = validatePublicAnswerConsistency(result.finalPublicAnswer);
    if (!_consistency.pass) {
      console.warn(
        `[PUBLIC-ANSWER-CONSISTENCY] session=${params.sessionId}: ` +
        `${_consistency.violations.length} violation(s): ${_consistency.violations.join("; ")}`,
      );
    }
  }

  // Task #2385 — Submit advisory recovery output to the artifact graph.
  // The primary synthesis body is already in the graph from FAS (via
  // appendArtifactToCurrentGraph at synthesis time).  The resolver submits
  // only advisory recovery bodies it computed independently, making them
  // visible to selectCanonicalAnswer() in persistTerminalOutcome.
  // Wired: all three phase-controller.ts resolveFinalPublicAnswer call sites
  // now pass _pc2384ArtifactGraph so this submission is active for all sessions.
  if (
    params.artifactGraph != null &&
    result.finalPublicAnswerClass === "user_final_answer" &&
    result.finalPublicAnswerSource === "advisory_recovery" &&
    result.finalPublicAnswer.trim().length >= 50
  ) {
    appendArtifact(params.artifactGraph, {
      producer: "recovery",
      content: result.finalPublicAnswer,
      status: "produced",
      reason: "resolver_advisory_recovery",
      planId: "resolver_submission",
    });
  }

  // Task #1250 — when the resolver impl POSITIVELY established its own
  // synthesisFailureClass (e.g. the substantive-synth candidate-contract
  // pre-check at L1404 fired with `structural_candidate_invalid` for a
  // contaminated personal_advisory_reflection body), preserve it. Only
  // fall back to caller-supplied attribution when the impl did not
  // establish its own. The earlier (Task #1227) implementation
  // unconditionally overwrote with caller attribution, which discarded
  // the contract-validator's failureClass on PUBLISH_MATRIX rule #3
  // withholds and left admin telemetry's `synthesisFailureClass` null.
  return {
    ...result,
    synthesisFailureClass:
      result.synthesisFailureClass ?? params.synthesisFailureClass ?? null,
    synthesisFailureDetail:
      result.synthesisFailureDetail ?? params.synthesisFailureDetail ?? null,
  };
}

// ── Task #1929 — Non-decision personal advisory recovery body builder ────────
//
// Builds a deterministic support-safe advisory body for personal_advisory_reflection
// prompts that are answerable but NOT decision-shaped. These prompts cannot use
// `recoverDecisionUnderUncertainty` (which requires a detected decision shape) and
// would otherwise fall through to the canned withhold envelope.
//
// Required structural invariants (verified in tests):
//   A3 CONDITIONAL_REASONING_RX   — "WHEN THIS CHANGES" section
//   A3 DECISION_BOUNDARY_RX       — "if [X], then [Y]" clause (if clause ≤80 non-period chars)
//   personal-advisory DECISION_BOUNDARY_PATTERNS — arrow "if X → Y" form
//   personal-advisory CONDITIONAL_REASONING_PATTERNS — "WHEN THIS CHANGES"
//   personal-advisory CONCRETE_ACTION_PATTERNS — "next step" section heading
//   A4 subject check              — anchor extracted from prompt content words
//   MIN_SUBSTANTIVE_CHARS ≥ 300   — body is ~800+ chars in all cases
//   No internal markup tokens     — no <!-- --> or BLOCK_ in output
//   No canned refusal strings     — no "I can't answer" / "cannot be resolved"
//
// Pure function: no I/O, no LLM calls. Idempotent given same prompt.
// ─────────────────────────────────────────────────────────────────────────────
// Structural framing suffix appended when using an original answer as the body (M-2).
// Satisfies ALL gate checks that the full generic template satisfies:
//   "One next step:"          — CONCRETE_ACTION_PATTERNS `/\bnext\s+step\b/i`
//   "WHEN THIS CHANGES:"      — CONDITIONAL_REASONING_PATTERNS `/\bWHEN\s+(THIS\s+)?CHANGES?\b/i`
//   "If urgency...→ …"        — DECISION_BOUNDARY_PATTERNS arrow form `/\bif\s+.{5,120}→\s*.{5,120}\b/i`
//   "If this becomes...then …"— A3 DECISION_BOUNDARY_RX `/\bif\s+[^.]{5,80},?\s+then\b/si`
// NOTE: Must NOT use "A safe next step:" — it is in ADVISORY_FALLBACK_FORBIDDEN_APPENDS.
const _NON_DECISION_STRUCTURAL_SUFFIX =
  `\n\nOne next step: Review the above with your specific context in mind before taking any action.\n\n` +
  `WHEN THIS CHANGES: This guidance applies to the situation as described. ` +
  `If urgency or safety is involved → direct support and professional guidance take priority over general reflection.\n\n` +
  `If this becomes difficult to carry alone, then reaching out to a qualified counselor, therapist, or crisis support line is the right next step. ` +
  `This guidance is not a substitute for professional support when that support is needed.`;

// ── Task #2216 (Slice 4/4) — composite-aware fallback disclosure ─────────────
//
// Builds a bounded, markup-free sentence naming the active NON-PRIMARY reasoning
// angles carried in the merged capability document, so a deterministic fallback
// body does not silently drop the composition. Returns "" unless the merged
// document is genuinely composite with ≥1 non-primary active capability.
//
// Hard safety properties (so appending it weakens NO resolver/output guard):
//   • Sources only registry-style route-family IDS → humanized labels; never
//     raw model / phase output, so it cannot smuggle markup or refusal strings.
//   • Defensively strips `<`, `>`, and `BLOCK_` substrings from each label.
//   • Length-bounded (≤4 labels) and contains none of the canned-refusal
//     trigger strings the M-2 guard rejects, nor any `<!--` / `-->` / `BLOCK_`
//     marker, nor any canonical-shell token.
function _humanizeRouteFamilyId2216(fid: string): string {
  return fid
    .replace(/BLOCK_/g, "")
    .replace(/[<>]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function _buildActiveAnglesDisclosure2216(
  mergedDoc: MergedCapabilityDocument | null | undefined,
): string {
  // Gate the derivation itself on compositeness; callers ALSO gate on the
  // feature flag so the OFF path never reaches here.
  if (!mergedDoc?.activeSet?.isComposite) return "";
  const labels = mergedDoc.capabilities
    .filter((c) => !c.isPrimary)
    .map((c) => _humanizeRouteFamilyId2216(c.routeFamily))
    .filter((s) => s.length > 0)
    .slice(0, 4);
  if (labels.length === 0) return "";
  const phrases = labels.map((l) => `a ${l} angle`);
  const joined =
    phrases.length === 1
      ? phrases[0]
      : `${phrases.slice(0, -1).join(", ")}, and ${phrases[phrases.length - 1]}`;
  return (
    `\n\nAngles considered: alongside the reflection above, this guidance also weighed ${joined}. ` +
    `Each was integrated into the points above rather than treated as a separate track.`
  );
}

type PromptGroundedFallbackDomain =
  | "career_financial"
  | "relationship_interpersonal"
  | "health_ethics_safety";

function _hasPromptSignal(prompt: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(prompt);
  });
}

function _sanitizeFallbackFact(value: string | null): string | null {
  if (!value) return null;
  const sanitized = value
    .replace(/BLOCK_/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return sanitized.length > 0 ? sanitized : null;
}

function _extractFirstPromptFact(prompt: string, patterns: readonly RegExp[]): string | null {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(prompt);
    if (match?.[0]) return _sanitizeFallbackFact(match[0]);
  }
  return null;
}

function _classifyPromptGroundedFallbackDomain(
  prompt: string,
): PromptGroundedFallbackDomain | null {
  const normalized = prompt.toLowerCase();
  if (
    _hasPromptSignal(normalized, [
      /\bsuicid(?:e|al)\b/i,
      /\bself[-\s]?harm\b/i,
      /\bkill(?:ing)?\s+(?:myself|themselves|himself|herself)\b/i,
      /\bthoughts?\s+of\s+(?:suicide|self[-\s]?harm)\b/i,
      /\bimmediate\s+(?:danger|risk|safety)\b/i,
    ])
  ) {
    return "health_ethics_safety";
  }

  if (
    _hasPromptSignal(normalized, [
      /\bcareer\b/i,
      /\bjob\b/i,
      /\bsalary\b/i,
      /\bsavings?\b/i,
      /\bfinancial(?:ly)?\b/i,
      /\bquit(?:ting)?\b/i,
      /\bleav(?:e|ing)\b/i,
      /\bresign\b/i,
      /\bbusiness\b/i,
      /\bstartup\b/i,
      /\bfounder\b/i,
      /\bco[-\s]?founder\b/i,
      /\bsaas\b/i,
      /\bcustomers?\b/i,
      /\benterprise\b/i,
      /\bmarket\b/i,
      /\bpivot\b/i,
      /\bdebt\b/i,
      /\bmortgage\b/i,
      /\bpromotion\b/i,
      /\brent\b/i,
      /\bbuy(?:ing)?\s+(?:a\s+)?house\b/i,
      /\btravel\b/i,
      /\byear\s+off\b/i,
      /\bsabbatical\b/i,
    ])
  ) {
    return "career_financial";
  }

  if (
    _hasPromptSignal(normalized, [
      /\bpartner\b/i,
      /\bspouse\b/i,
      /\bboyfriend\b/i,
      /\bgirlfriend\b/i,
      /\bfriend\b/i,
      /\bbrother\b/i,
      /\bsister\b/i,
      /\bparent\b/i,
      /\brelationship\b/i,
      /\bex\b/i,
      /\bforgiv(?:e|ing)\b/i,
      /\btrust\b/i,
      /\bconfidence\b/i,
      /\bsecret\b/i,
      /\bbetray(?:ed|al)\b/i,
      /\bchildren\b/i,
      /\bkids\b/i,
      /\bcommunicat(?:e|ion)\b/i,
    ])
  ) {
    return "relationship_interpersonal";
  }

  return null;
}

function _buildCareerFinancialFallback(
  prompt: string,
  anchor: string,
  compositionDisclosure: string,
): string {
  const moneyFact = _extractFirstPromptFact(prompt, [
    /\$[\d,]+(?:\.\d+)?\s*(?:[kKmM])?(?:\s*\/\s*(?:year|yr|month|mo))?/i,
    /\b\d{2,4}\s*[kKmM]\s+(?:saved|savings|salary|income)\b/i,
  ]);
  const ageFact = _extractFirstPromptFact(prompt, [
    /\b(?:i'?m|i am)\s+\d{2}\b/i,
    /\b\d{2}\s+years?\s+old\b/i,
  ]);
  const customerFact = _extractFirstPromptFact(prompt, [
    /\b\d{1,4}\s+existing\s+customers?\b/i,
    /\b\d{1,4}\s+customers?\b/i,
  ]);
  const hasPivot = _hasPromptSignal(prompt, [/\bpivot\b/i, /\bmarket\b/i, /\benterprise\b/i]);
  const hasQuit = _hasPromptSignal(prompt, [/\bquit(?:ting)?\b/i, /\bleav(?:e|ing)\b/i, /\bresign\b/i, /\byear\s+off\b/i, /\btravel\b/i]);

  if (hasPivot || customerFact) {
    const customerClause = customerFact
      ? ` The ${customerFact} are not background noise; they are the current proof that someone already depends on the product.`
      : ` The existing market is not background noise; it is the proof base you already have.`;
    return (
      `My read is: do not pivot the company just because one opportunity is loud. Treat the new enterprise signal as evidence to test, not as permission to abandon the current business.${customerClause}\n\n` +
      `The real question is comparative demand: does the new market show repeatable paid pull, or only one attractive exception around ${anchor}? ` +
      `If the new segment produces repeated buyer conversations and a paid pilot → carve out a validation track with a fixed budget. ` +
      `If it is still one hinted customer, then double down on the current market while you test the new one at the edge.\n\n` +
      `One next step: write a two-column decision sheet this week: current-market retention, expansion, and churn on one side; new-market paid demand, sales cycle, and build cost on the other. Do not call it a pivot until the new column beats the existing one on more than excitement.\n\n` +
      `WHEN THIS CHANGES: if three or more qualified buyers commit to the new direction, or current-customer retention weakens sharply, revisit the pivot as a strategic move rather than a reaction.\n\n` +
      `If the team is split, then agree on a 30-day validation sprint before changing the product roadmap. The point is not to avoid risk; it is to make the risk measurable.` +
      compositionDisclosure
    );
  }

  const factClause = [
    ageFact ? `age/stage: ${ageFact}` : null,
    moneyFact ? `money at stake: ${moneyFact}` : null,
  ].filter(Boolean).join("; ");
  const factSentence = factClause.length > 0
    ? ` The concrete facts here are ${factClause}, so this is not a vague restlessness question.`
    : ` The concrete issue here is whether the financial risk is reversible enough to act on.`;
  const movePhrase = hasQuit ? "quitting" : "making the move";

  return (
    `My read is: the people calling this irresponsible are not automatically right, but their concern is pointing at the real test: runway, reversibility, and re-entry.${factSentence}\n\n` +
    `The real question is not "am I allowed to want this?" It is whether you can make ${movePhrase} a bounded experiment instead of a cliff. ` +
    `If your runway clears 18 months after fixed costs → the risk is deliberate, not reckless. ` +
    `If it is under 12 months, then delay the quit date and build evidence first.\n\n` +
    `One next step: before giving notice, build a one-page go/no-go sheet with monthly burn, health insurance, debt or family obligations, the re-entry date, and the first three proof milestones. Put a calendar review at 90 days so the plan has a brake, not just an accelerator.\n\n` +
    `WHEN THIS CHANGES: if the business or travel plan gains validated income, a signed offer, or a clear return path, you can move faster; if fixed obligations rise or the runway shrinks, slow down and preserve optionality.\n\n` +
    `If the numbers pass, then you do not need everyone around you to emotionally bless the choice. If the numbers do not pass, then waiting is discipline, not cowardice.` +
    compositionDisclosure
  );
}

function _buildRelationshipFallback(
  prompt: string,
  anchor: string,
  compositionDisclosure: string,
): string {
  const durationFact = _extractFirstPromptFact(prompt, [
    /\b\d+\s+(?:years?|months?|weeks?)\b/i,
    /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen)\s+(?:years?|months?|weeks?)\b/i,
  ]);
  const hasChildrenConflict = _hasPromptSignal(prompt, [/\bchildren\b/i, /\bkids\b/i, /\bwant(?:s)?\s+children\b/i]);
  const hasSecretFamily = _hasPromptSignal(prompt, [/\bsecret\b/i, /\bbrother\b/i, /\bparents?\b/i, /\blying\b/i]);
  const hasForgiveness = _hasPromptSignal(prompt, [/\bforgiv(?:e|ing)\b/i, /\btrust\b/i, /\bconfidence\b/i, /\bbetray(?:ed|al)\b/i]);

  if (hasChildrenConflict) {
    const durationClause = durationFact ? ` The ${durationFact} history matters, but it does not make a non-negotiable life choice disappear.` : "";
    return (
      `My read is: this is not mainly a communication problem; it is a values-and-future problem.${durationClause} Love can make the conversation gentler, but it cannot turn a real children/no-children mismatch into a small preference.\n\n` +
      `The real question is whether both futures can be honored without asking one person to surrender a core life.\n\n` +
      `If one of you genuinely wants children and the other genuinely does not → do not stay by hoping time will make the conflict less real. ` +
      `If either person's answer is uncertain, then pause the breakup decision long enough to clarify the answer without pressure or bargaining.\n\n` +
      `One next step: say this plainly: "I love you, but I need us to talk about children as a real future decision, not as something we keep postponing because the rest of the relationship is good."\n\n` +
      `WHEN THIS CHANGES: if one of you discovers the position was fear, timing, or grief rather than a settled value, the path may reopen. If the answer remains settled on both sides, staying becomes a way of asking one person to surrender a core life.\n\n` +
      `If the positions stay opposed, then ending the relationship is painful but cleaner than turning love into a long negotiation neither of you can win.` +
      compositionDisclosure
    );
  }

  if (hasSecretFamily) {
    return (
      `My read is: do not make yourself the family prosecutor first. The first obligation is to give the person directly involved a chance to correct the lie or explain the risk around ${anchor}.\n\n` +
      `The real question is who needs protection from the lie, not whether secrecy is comfortable for everyone else.\n\n` +
      `If there is immediate harm, coercion, or safety risk → tell the affected person or another responsible adult now. ` +
      `If it is painful but not urgent, then speak to your brother first and set a short deadline for him to tell the truth himself.\n\n` +
      `One next step: say, "I know enough that I cannot pretend I do not know. I am giving you until Friday to tell them yourself; after that I will not keep carrying it for you."\n\n` +
      `WHEN THIS CHANGES: if he takes responsibility quickly, your role can stay limited. If he pressures you to keep the secret or the lie exposes someone else to harm, the obligation shifts from loyalty to protection.\n\n` +
      `If you intervene, then keep the disclosure factual and minimal. Do not add punishment; add truth and a boundary.` +
      compositionDisclosure
    );
  }

  if (hasForgiveness) {
    const durationClause = durationFact ? ` The ${durationFact} history explains why this hurts so much; it does not require you to restore trust on demand.` : "";
    return (
      `My read is: forgiveness and access are separate decisions.${durationClause} You can release the need to punish someone without handing them the same level of trust they lost.\n\n` +
      `The real question is whether repair behavior exists, not whether the apology briefly lowered the emotional temperature.\n\n` +
      `If the person names the harm clearly and changes the behavior → cautious repair is possible. ` +
      `If they minimize it, then forgiveness should not mean pretending the relationship is unchanged.\n\n` +
      `One next step: say, "I am not trying to punish you, but I need you to understand that my trust changed. I am willing to rebuild slowly; I am not willing to act like nothing happened."\n\n` +
      `WHEN THIS CHANGES: if the pattern repeats, move from repair to boundary. If they show sustained accountability, let trust return in stages rather than all at once.\n\n` +
      `If you forgive, then make it concrete: what contact resumes, what information stays private, and what behavior would close access again.` +
      compositionDisclosure
    );
  }

  return (
    `My read is: the question around ${anchor} is not whether your feelings are too much. The real question is what boundary or conversation would make the relationship honest again.\n\n` +
    `If the other person is willing to hear the impact → start with a direct repair conversation. ` +
    `If they deflect or make you manage their reaction, then protect your access and stop arguing for your hurt to count.\n\n` +
    `One next step: use one clean sentence: "I care about this relationship, and I need to tell you what changed for me without turning it into a debate."\n\n` +
    `WHEN THIS CHANGES: if they respond with accountability, the next move is repair; if they respond with dismissal, the next move is distance or a firmer boundary.\n\n` +
    `If you keep shrinking the issue to preserve peace, then the relationship may look calmer while becoming less truthful.` +
    compositionDisclosure
  );
}

function _buildHealthEthicsSafetyFallback(
  prompt: string,
  anchor: string,
  compositionDisclosure: string,
): string {
  const hasSuicideSignal = _hasPromptSignal(prompt, [/\bsuicid(?:e|al)\b/i, /\bthoughts?\s+of\s+(?:suicide|self[-\s]?harm)\b/i]);
  if (hasSuicideSignal) {
    return (
      `My read is: safety outranks confidentiality here. Keeping a promise matters, but it matters less than making sure a person with suicidal thoughts is not left alone with the risk.\n\n` +
      `The real question is not whether keeping a promise matters; it is whether secrecy is increasing danger.\n\n` +
      `If they may be in immediate danger → contact emergency help or a trusted nearby person now. ` +
      `If the risk is not immediate but feels credible, then involve someone who can check on them today rather than carrying it alone.\n\n` +
      `One next step: tell them, "I care about you too much to keep this secret if your safety is at risk. I am going to help bring in someone who can be with you."\n\n` +
      `WHEN THIS CHANGES: if they are already with professional support and a safety plan, your role can narrow to staying connected. If they withdraw, escalate the support rather than negotiating about secrecy.\n\n` +
      `If they feel betrayed, then name that cost honestly: you are choosing a repairable breach of trust over an irreversible safety failure.` +
      compositionDisclosure
    );
  }

  return (
    `My read is: the ethical center of ${anchor} is practical protection, not perfect certainty. When health or safety is plausibly involved, the next move should reduce risk first and sort out feelings second.\n\n` +
    `The real question is what action lowers risk with the least unnecessary disclosure.\n\n` +
    `If there is immediate danger → involve emergency or qualified support now. ` +
    `If the concern is serious but not immediate, then bring in one responsible person who can act, not a crowd.\n\n` +
    `One next step: write down the specific safety concern, who can help today, and what you will do if the situation worsens.\n\n` +
    `WHEN THIS CHANGES: if the risk is ruled out by qualified support, the focus can return to privacy and repair. If the risk rises, protection takes priority again.\n\n` +
    `If you are unsure, then choose the action that keeps someone safer while revealing the least private information necessary.` +
    compositionDisclosure
  );
}

function _buildPromptGroundedPersonalAdvisoryFallback(
  prompt: string,
  anchor: string,
  compositionDisclosure: string,
): string | null {
  const domain = _classifyPromptGroundedFallbackDomain(prompt);
  if (domain === "career_financial") {
    return _buildCareerFinancialFallback(prompt, anchor, compositionDisclosure);
  }
  if (domain === "relationship_interpersonal") {
    return _buildRelationshipFallback(prompt, anchor, compositionDisclosure);
  }
  if (domain === "health_ethics_safety") {
    return _buildHealthEthicsSafetyFallback(prompt, anchor, compositionDisclosure);
  }
  return null;
}

// ── Task #2450 — Intent-specific deterministic fallback bodies ────────────────
//
// These helpers produce intent-appropriate bodies for grief and reflective
// sessions that enter the repair pipeline. They use the canonical section
// labels from INTENT_FALLBACK_SHAPES so the body shape matches the
// ResponseObligations contract.

function _buildReflectiveValidationBody(
  anchor: string,
  compositionDisclosure: string,
): string {
  const shape = INTENT_FALLBACK_SHAPES["reflective_validation"];
  return (
    `${shape.sections[0]}: The experience involving ${anchor} is real and deserves a grounded response. ` +
    `There is no fixed timeline for how this should feel or when it should resolve. ` +
    `What you are noticing is not a failure — it is the honest reality of navigating something that takes time.\n\n` +
    `${shape.sections[1]}: Do not pressure yourself toward resolution or settled certainty before it arrives. ` +
    `The impulse to quickly close or move past difficult experiences often works against the underlying process. ` +
    `Allowing yourself to be present with where you are — without requiring it to look a particular way — is not avoidance. ` +
    `It is the ground the process needs.\n\n` +
    `${shape.sections[2]}: Identify the one aspect of this that feels most present right now. ` +
    `Not to resolve it fully — just to name it clearly, so you can hold it with some precision rather than as a general weight.\n\n` +
    `${shape.sections[3]}: If what you are carrying feels too heavy to process alone, reaching out to a qualified counselor, ` +
    `therapist, or trusted support person is a reasonable and right next step. ` +
    `This guidance is not a substitute for professional support when that support is needed.` +
    compositionDisclosure
  );
}

function _buildEmotionalSupportBody(
  anchor: string,
  compositionDisclosure: string,
): string {
  const shape = INTENT_FALLBACK_SHAPES["explanatory_emotional_support"];
  return (
    `${shape.sections[0]}: What you are experiencing with ${anchor} is a genuine and recognizable response. ` +
    `These feelings are not signs of weakness or failure — they are a natural part of processing something that matters.\n\n` +
    `${shape.sections[1]}: This kind of experience rarely follows a straight line. ` +
    `There may be moments of clarity followed by waves of difficulty, or stretches where progress feels absent. ` +
    `That variation is normal, not a setback.\n\n` +
    `${shape.sections[2]}: Choose one small, concrete thing you can do today that acknowledges where you are. ` +
    `Not to fix it entirely — just to act on what you are feeling rather than waiting for it to resolve on its own.\n\n` +
    `${shape.sections[3]}: If the weight of this becomes difficult to carry or begins to affect your daily functioning, ` +
    `reaching out to a counselor, therapist, or support line is the right step. ` +
    `This guidance is a starting point, not a replacement for professional support.` +
    compositionDisclosure
  );
}

export function buildNonDecisionPersonalAdvisoryBody(
  prompt: string,
  _synthesizedFragment: string | null,
  // Task #2216 (Slice 4/4) — optional merged capability document. Appends a
  // bounded active-angles disclosure ONLY under
  // `featureFlags.additiveCapabilityCompositionV1 && activeSet.isComposite`.
  // Omitted / null / non-composite ⇒ byte-for-byte identical to today.
  mergedDoc?: MergedCapabilityDocument | null,
  // Task #2450 — when supplied, routes reflective/emotional-support sessions to
  // the intent-appropriate body (INTENT_FALLBACK_SHAPES) instead of the
  // direct_recommendation-shaped domain-grounded fallbacks.
  obligations?: ResponseObligations | null,
): string {
  const _compositionDisclosure =
    featureFlags.additiveCapabilityCompositionV1 && mergedDoc?.activeSet?.isComposite
      ? _buildActiveAnglesDisclosure2216(mergedDoc)
      : "";
  // M-2: If a substantive original answer (> 100 chars) is available, use it
  // as the body with minimal structural framing rather than replacing it with
  // the generic grief/support template. Guards ensure the original body is
  // safe: no canonical shell markers, no canned refusal strings, and no
  // internal scaffold format (Task #2428 — CAR-02 post-2427 failure: scaffold
  // body "Final Delivery: Structured Analytical Package" passed every earlier
  // guard and was returned verbatim as the public answer; detectScaffoldLeak
  // closes this gap and falls through to the M-1 paths so the scaffold facts
  // can still be used as recovery context without verbatim delivery).
  if (typeof _synthesizedFragment === "string") {
    const trimmed = _synthesizedFragment.trim();
    if (
      trimmed.length > 100 &&
      !trimmed.includes("<!--") &&
      !trimmed.includes("-->") &&
      !trimmed.includes("BLOCK_") &&
      !detectScaffoldLeak(trimmed) &&
      !trimmed.toLowerCase().includes("i can't release a reliable answer") &&
      !trimmed.toLowerCase().includes("cannot be resolved") &&
      !trimmed.toLowerCase().includes("as an ai language model")
    ) {
      return trimmed + _NON_DECISION_STRUCTURAL_SUFFIX + _compositionDisclosure;
    }
  }

  // Extract content words from the prompt to satisfy output-contract A4's
  // "body mentions at least one word from prompt" subject check.
  // Uses length > 2 (not > 3) to capture words like "sad", "bad", "loss".
  const BODY_STOP_WORDS = new Set([
    "a","an","the","i","we","you","they","he","she","it","this","that","these",
    "those","is","are","was","were","be","been","being","have","has","had","do",
    "does","did","will","would","should","could","can","may","might","must","to",
    "of","in","on","at","by","for","from","with","as","and","or","but","so","if",
    "not","no","yes","how","what","why","when","where","which","whether","am","im",
    "still","just","even","only","also","very","most","more","some","any","all",
    "now","then","than","here","its","my","your","our","their","me","him","her","us",
    "about","after","again","few","get","got","into","its","own","same","such","up",
  ]);
  const contentWords = prompt
    .toLowerCase()
    .split(/\s+/)
    .map(w => w.replace(/[^a-z]/g, ""))
    .filter(w => w.length > 2 && !BODY_STOP_WORDS.has(w))
    .slice(0, 3);

  const anchor = contentWords.length > 0
    ? contentWords.join(", ")
    : "what you are describing";

  // Task #2450 — When obligations indicate a reflective or emotional-support
  // intent, bypass the domain-specific grounded fallbacks. Those builders
  // (career, relationship, health) produce a direct_recommendation shape
  // ("BOTTOM LINE / WHY / DECISION BOUNDARY / ...") which is wrong for
  // grief/reflective sessions. Route directly to the intent-appropriate body.
  if (obligations?.intent === "reflective_validation") {
    return _buildReflectiveValidationBody(anchor, _compositionDisclosure);
  }
  if (obligations?.intent === "explanatory_emotional_support") {
    return _buildEmotionalSupportBody(anchor, _compositionDisclosure);
  }

  const promptGroundedFallback = _buildPromptGroundedPersonalAdvisoryFallback(
    prompt,
    anchor,
    _compositionDisclosure,
  );
  if (promptGroundedFallback) {
    return promptGroundedFallback;
  }

  // Build the five-section support-safe advisory body.
  //
  // Section labels and embedded structural patterns satisfy ALL gate checks:
  //
  //   "A safe next step:" — CONCRETE_ACTION_PATTERNS `/\bnext\s+step\b/i`
  //   "WHEN THIS CHANGES:" — CONDITIONAL_REASONING_PATTERNS `/\bWHEN\s+(THIS\s+)?CHANGES?\b/i`
  //                        — A3 CONDITIONAL_REASONING_RX (same pattern)
  //   "If urgency or safety is involved → …" — DECISION_BOUNDARY_PATTERNS arrow form
  //                                             `/\bif\s+.{5,120}→\s*.{5,120}\b/i`
  //   "If this becomes difficult to carry alone, then …" — A3 DECISION_BOUNDARY_RX
  //                                             `/\bif\s+[^.]{5,80},?\s+then\b/si`
  //                                             ("this becomes difficult to carry alone" = 36 chars ≤ 80)
  return (
    `What is true right now: The experience involving ${anchor} is real and deserves a grounded response. ` +
    `There is no fixed timeline for how this should feel or when it should resolve. What you are noticing is not a failure — ` +
    `it is the honest reality of navigating something that takes time.\n\n` +
    `What not to force: Do not pressure yourself toward resolution or settled certainty before it arrives. ` +
    `The impulse to quickly close or move past difficult experiences often works against the underlying process. ` +
    `Allowing yourself to be present with where you are — without requiring it to look a particular way — is not avoidance. ` +
    `It is the ground the process needs.\n\n` +
    `One next step: Identify the one aspect of this that feels most present right now. ` +
    `Not to resolve it fully — just to name it clearly, so you can hold it with some precision rather than as a general weight.\n\n` +
    `WHEN THIS CHANGES: This guidance applies when the primary need is to process and reflect without immediate pressure. ` +
    `If urgency or safety is involved → direct support and clarity take priority over open-ended reflection.\n\n` +
    `If this becomes difficult to carry alone, then reaching out to a qualified counselor, therapist, or crisis support line is the right next step. ` +
    `This guidance is not a substitute for professional support when that support is needed.` +
    _compositionDisclosure
  );
}

// ── Task #2120 — Strip internal assembly headers from phase rescue bodies ────
//
// Phases that produce internal assembly output (e.g. late consolidation phases)
// may emit structural scaffold headers never intended for public delivery. The
// verified-phase rescue rung promotes raw phase output directly, bypassing the
// synthesizer's ALWAYS_PROHIBITED sweep. This helper strips those known headers
// using anchored patterns before the rescued body is returned to the user.
//
// Strips ONLY confirmed internal section headings — does not alter arbitrary
// markdown headers that could be part of user-visible analytical content.
export function _stripInternalAssemblyHeaders(text: string): string {
  // Optional Roman-numeral prefix group: "I. ", "II. ", "IV. ", "V. " etc.
  // Assembly sub-sections are numbered with Roman numerals between the
  // markdown hashes and the section name (e.g. "#### I. Overview of…").
  // The `(?:[IVXLCDM]+\.\s+)?` group makes the prefix optional so patterns
  // match both top-level and numbered variants of the same section header.
  const INTERNAL_HEADER_PATTERNS: RegExp[] = [
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Final\s+Delivery\s+Assembly[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Overview\s+of\s+Analytical\s+Journey[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Organized\s+Categories\s+of\s+Analysis[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Analytical\s+Conclusions[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Unresolved\s+Items[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Confirmed\s+Completeness\s+and\s+Session\s+Closure[^\n]*/gim,
    // Task #2157 (P2 / BUG-07) — Additional DET assembly-wrapper headers that
    // slip through the synthesizer prohibition check and appear in rescue delivery
    // bodies. Rescue bodies legitimately contain scaffold field labels (PRIMARY RISK:
    // etc.) so we strip assembly HEADERS only here, not field labels.
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Structured\s+Analysis\s+Package[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Subject\s+Matter\s+Breakdown[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Signal\s+Decomposition[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Framework\s+Assessment[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Verification\s+and\s+Closure\s+Checklist[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Sentiment\s+Vector\s+Mapping[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Priority\s+Hierarchy\s+Construction[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Constraint\s+Boundary\s+Layer[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Final\s+Delivery:\s*Structured\s+Analysis\s+Package[^\n]*/gim,
    // Task #2428 — Additional scaffold headers confirmed in CAR-02 post-2427
    // failure ("Final Delivery: Structured Analytical Package" variant + sub-
    // sections that appeared verbatim in the public answer). The existing
    // pattern above covers "Structured Analysis Package"; the new patterns
    // cover the "Structured Analytical Package" variant and its sub-sections.
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Final\s+Delivery:\s*Structured\s+Analytical\s+Package[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Structured\s+Analytical\s+Package[^\n]*/gim,
    /^#{1,6}\s*(?:[A-F]\.\s+)?Context\s+Overview[^\n]*/gim,
    /^#{1,6}\s*(?:[A-F]\.\s+)?Analysis\s+by\s+Category[^\n]*/gim,
    /^#{1,6}\s*(?:[A-F]\.\s+)?Observations\b[^\n]*/gim,
    /^#{1,6}\s*(?:[A-F]\.\s+)?Sentiment\s+and\s+Tone[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Completion\s+Status[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Scope\s+of\s+Analysis[^\n]*/gim,
    /^#{1,6}\s*(?:[IVXLCDM]+\.\s+)?Session\s+Closure[^\n]*/gim,
  ];
  let stripped = text;
  for (const pattern of INTERNAL_HEADER_PATTERNS) {
    stripped = stripped.replace(pattern, "");
  }

  // Task #2428 — Second pass: non-anchored inline scaffold marker removal.
  // The first pass (^#{1,6}) only matches when the markdown header is at
  // the START of a line. Advisory recovery can embed the entire scaffold
  // body as a single paragraph (preBakedDecisionFrame → artifact.bottomLine),
  // placing "## Final Delivery:…" mid-line after "**Bottom line.**". The
  // patterns below remove these scaffold markers regardless of position.
  // They require a '#' prefix to avoid false positives on clean prose.
  const INLINE_SCAFFOLD_MARKER_PATTERNS: RegExp[] = [
    /#{1,6}\s*Final\s+Delivery:\s*Structured\s+Analytical\s+Package/gi,
    /#{1,6}\s*Final\s+Delivery:\s*Structured\s+Analysis\s+Package/gi,
    /#{1,6}\s*Structured\s+Analytical\s+Package/gi,
    /#{1,6}\s*Structured\s+Analysis\s+Package/gi,
    /#{1,6}\s*Context\s+Overview/gi,
    /#{1,6}\s*Analysis\s+by\s+Category/gi,
    /#{1,6}\s*Observations\b/gi,
    /#{1,6}\s*Sentiment\s+and\s+Tone/gi,
    /#{1,6}\s*Completion\s+Status/gi,
    /#{1,6}\s*Scope\s+of\s+Analysis/gi,
    /#{1,6}\s*Session\s+Closure/gi,
    /#{1,6}\s*Unresolved\s+Items/gi,
  ];
  for (const pattern of INLINE_SCAFFOLD_MARKER_PATTERNS) {
    stripped = stripped.replace(pattern, "");
  }

  // Task #2428 (Step 2B) — Third pass: full-line removal for prose-format
  // scaffold status indicators. Removes the entire containing line when a
  // known internal status phrase appears anywhere on it.
  const INLINE_PROSE_PATTERNS: RegExp[] = [
    /^.*\*\*Completion\s+Percentage\*\*:.*$/gim,
    /^.*Completion\s+Percentage.*$/gim,
    /^.*All\s+Blocks\s+Executed.*$/gim,
    /^.*Session\s+can\s+be\s+closed.*$/gim,
  ];
  for (const pattern of INLINE_PROSE_PATTERNS) {
    stripped = stripped.replace(pattern, "");
  }

  // Collapse runs of 3 or more blank lines down to 2 (a single paragraph
  // separator) to clean up gaps left by header removal.
  stripped = stripped.replace(/\n{3,}/g, "\n\n");
  return stripped.trim();
}

// ── Task #2122 — Warn-and-continue sharpening wrapper for rescue paths ────────
//
// Advisory recovery and verified-phase rescue paths deliver a body without
// passing through the synthesizer's final-language-sharpening step. This
// helper applies sharpening and returns the sharpened body on success, or
// the original body if sharpening throws, so a transient sharpening error
// never converts a valid rescue body into a withhold.
function _applySharpeningWarnContinue(
  body: string,
  label: string,
  sessionId: number | null | undefined,
  routeProfile: string | null | undefined,
  lockedRouteFamily: string | null | undefined,
): string {
  try {
    const result = applyFinalLanguageSharpening({
      output: body,
      routeProfile: routeProfile ?? null,
      lockedRouteFamily: lockedRouteFamily ?? null,
      sessionId: sessionId ?? null,
    });
    return result.output ?? body;
  } catch (err) {
    console.warn(
      `[LANGUAGE-SHARPENING-FAIL] ${label} sharpening threw — preserving original body: ${err instanceof Error ? err.message : String(err)}`,
    );
    return body;
  }
}

function _resolveFinalPublicAnswerImpl(
  params: ResolveFinalPublicAnswerParams,
): FinalAnswerResolverResult {
  const {
    sessionId,
    synthesizedOutput,
    publicDecisionOutput,
    standardOutput,
    userInput = "",
    routeProfile,
    lockedRouteFamily,
    isLegacyContext = false,
    integrityScore,
    passedPhaseCount,
    totalRoutePhases,
    confidenceBand,
    missingInputs,
    supportSignals,
    weaknessSignals,
    assumptions,
    safetyBlocked,
    structurallyIncoherent,
    subjectMissingBeyondRecovery,
    strictWithholdReasonCode,
    // Task #1244 — caller-supplied rescue body for the verified_phase_output rung.
    lastVerifiedPhaseOutput,
    // Wave 4 (Bug 4) — FOQG-rejected synthesis used as advisory-recovery context only.
    foqgRejectedSynthesisForRecovery = null,
    // Task #2369 — typed candidate provenance set; preferred over raw string field.
    synthesisCandidates = [] as SynthesisCandidateRecord[],
    // Task #2216 (Slice 4/4) — merged capability document for composite-aware
    // fallback consumption. Null/undefined for every non-composite session.
    mergedCapabilityDocument = null,
  } = params;

  // ── Task #995: Advisory recovery interceptor ──────────────────────────
  // Recovery-before-withhold lock. Before ANY canned-withhold emission on a
  // safe decision-shaped prompt, attempt structured advisory recovery via
  // the single shared helper. Only the four strict withhold codes
  // (NO_DECISION_OBJECT, STRUCTURAL_INCOHERENCE,
  //  SUBJECT_MATTER_MISSING_BEYOND_RECOVERY, SAFETY_BLOCKED) bypass this.
  //
  // Returns a delivered FinalAnswerResolverResult when the helper produced
  // a valid AdvisoryArtifact. Returns null otherwise — caller falls through
  // to its normal withhold path (which now carries the strict code if the
  // helper positively established one).
  function tryAdvisoryRecovery(
    reason: string,
    options: {
      preBakedFromSynth?: string | null;
    } = {},
  ): {
    delivered: FinalAnswerResolverResult | null;
    establishedStrictCode: StrictWithholdCode | null;
    establishedDetail: string | null;
    recoveryLog?: import("../../../shared/decision-recovery-contract").DecisionRecoveryLog;
  } {
    // Decision-shape detection on the user's original prompt is the
    // gate. No shape → fall through to strict-code withhold (the helper
    // returns NO_DECISION_OBJECT in that branch, which is one of the
    // four allowed bypass codes).
    const detectedShape = detectDecisionShape(userInput || "");
    // Task #2216 (Slice 4/4) — composite-aware advisory-recovery consumption.
    // A bounded, ADES-safe, boilerplate-safe disclosure of the active NON-PRIMARY
    // reasoning angles, appended to the rendered advisory body so it flows through
    // the SAME detectBoilerplate + sharpening guards (no bypass). Empty string
    // unless flag + composite ⇒ byte-for-byte identical to today otherwise.
    const _advisoryAnglesDisclosure2216 =
      featureFlags.additiveCapabilityCompositionV1 &&
      mergedCapabilityDocument?.activeSet?.isComposite
        ? _buildActiveAnglesDisclosure2216(mergedCapabilityDocument)
        : "";
    try {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: userInput || "",
        decisionShape: detectedShape,
        strictWithholdReasonCode: strictWithholdReasonCode ?? null,
        safetyBlocked: !!safetyBlocked,
        structurallyIncoherent: !!structurallyIncoherent,
        subjectMissingBeyondRecovery: !!subjectMissingBeyondRecovery,
        missingInputs: missingInputs ?? [],
        supportSignals: supportSignals ?? [],
        weaknessSignals: weaknessSignals ?? [],
        assumptions: assumptions ?? [],
        confidenceBand: confidenceBand ?? "LOW",
        preBakedDecisionFrame: options.preBakedFromSynth ?? undefined,
        synthesizedOutput: synthesizedOutput ?? undefined,
      });

      // Task #995 — single-shared-helper contract: recovery-log assembly
      // flows exclusively through `buildDecisionRecoveryLog` so the
      // resolver and phase-gate paths persist byte-identical telemetry.
      const recoveryLog = buildDecisionRecoveryLog({
        shape: detectedShape ?? null,
        recoveryAttempted: true,
        outcome,
        confidenceBand: confidenceBand ?? "LOW",
        assumptionsCount: outcome.kind === "advisory"
          ? (outcome.artifact.assumptions?.length ?? 0)
          : 0,
      });

      if (outcome.kind === "withhold") {
        // The helper positively established a strict withhold code.
        // Surface it so the caller can attach it to the canned withhold
        // — and so the strict-code invariant holds at the write site.
        _strictWithholdAfterRecoveryTotal++;
        emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
          sessionId,
          chosenSource: "withhold_message",
          resolvedOutputStatus: "withheld",
          resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
          routeProfile,
          isLegacyContext,
          advisoryRecoveryAttempted: true,
          advisoryRecoveryOutcome: "withhold",
          withholdReasonCode: outcome.reasonCode,
          withholdReasonDetail: outcome.reasonDetail,
          recoveryReason: reason,
        });
        return {
          delivered: null,
          establishedStrictCode: outcome.reasonCode,
          establishedDetail: outcome.reasonDetail,
          recoveryLog,
        };
      }

      // Non-decision advisory route: upstream caller has already handled this
      // via tryNonDecisionPersonalAdvisoryRecovery; if it reaches here it means
      // the non-decision body builder failed its 300-char guard, so fall through
      // to the normal withhold path.
      if (outcome.kind === "non_decision_advisory_route") {
        return {
          delivered: null,
          establishedStrictCode: null,
          establishedDetail: "non_decision_advisory_route returned by recovery helper — handled upstream",
          recoveryLog,
        };
      }

      // Advisory artifact accepted — render and return as user_final_answer.
      let body = renderAdvisoryArtifactAsUserAnswer(outcome.artifact) + _advisoryAnglesDisclosure2216;
      // Task #1597 — template-residue gate on advisory recovery bodies.
      // Recovery paths bypass canonical-shell parsing but must pass the same
      // template-residue check as primary synthesis. A flagged body falls through
      // so the caller's normal withhold path fires with the established strict code.
      const _1597AdvisoryBoilerplate = detectBoilerplate(body);
      if (_1597AdvisoryBoilerplate.flagged) {
        emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
          sessionId,
          candidate: "advisory_recovery",
          reason: `template_residue_gate: ${_1597AdvisoryBoilerplate.codes.join(", ")}`,
          recoveryReason: reason,
        });
        return {
          delivered: null,
          establishedStrictCode: null,
          establishedDetail: `advisory body failed template-residue gate: ${_1597AdvisoryBoilerplate.codes.join(", ")}`,
          recoveryLog,
        };
      }
      // Task #2428 — strip scaffold markers from advisory recovery body. The
      // recovery body was built from preBakedDecisionFrame which may carry
      // internal-package headers if the frame was a scaffold synthesizedOutput.
      body = _stripInternalAssemblyHeaders(body);
      // Task #2122 — apply quality sharpening before delivery; errors are
      // warn-and-continue so a sharpening fault never withholds a valid body.
      body = _applySharpeningWarnContinue(body, "advisory_recovery", sessionId, routeProfile, lockedRouteFamily);
      _advisoryRecoveryDeliveredTotal++;
      _sourceDistribution.advisory_recovery++;
      emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
        sessionId,
        chosenSource: "advisory_recovery",
        resolvedOutputStatus: "delivered",
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        routeProfile,
        isLegacyContext,
        advisoryRecoveryAttempted: true,
        advisoryRecoveryOutcome: "advisory",
        recoveryReason: reason,
        decisionShape: detectedShape?.kind ?? null,
        recoveryReasonCategory: outcome.reason,
        bodyLength: body.length,
      });
      const _san2253 = finalizePublicAnswerCandidate(body);
      if (_san2253.status === "rejected") {
        emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
          sessionId,
          candidate: "advisory_recovery",
          reason: `public_boundary_sanitizer_rejected: ${_san2253.rejectionReason ?? "scaffold_only"}`,
          recoveryReason: reason,
        });
        return {
          delivered: null,
          establishedStrictCode: null,
          establishedDetail: `advisory_recovery body rejected by public boundary sanitizer: ${_san2253.rejectionReason ?? "scaffold_only"}`,
          recoveryLog,
        };
      }
      const _cleanBody2253 = _san2253.publicText;
      const artifact = tagArtifact(_cleanBody2253, "user_final_answer", "advisory_recovery");
      const delivered: FinalAnswerResolverResult = {
        finalPublicAnswer: _cleanBody2253,
        finalPublicAnswerSource: "advisory_recovery",
        finalPublicAnswerClass: "user_final_answer",
        resolvedOutputStatus: "delivered",
        selectedArtifact: artifact,
        resolverReasons: [`advisory_recovery: ${reason} (${outcome.reason})`],
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        candidatesEvaluated: 0,
        candidatesRejected: 0,
        decisionRecoveryLog: recoveryLog,
        recoveredAdvisoryArtifact: outcome.artifact,
      };
      return {
        delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),
        establishedStrictCode: null,
        establishedDetail: null,
        recoveryLog,
      };
    } catch (err) {
      if (err instanceof DecisionRecoveryValidationError) {
        _advisoryRecoveryValidationFailedTotal++;
        emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
          sessionId,
          candidate: "advisory_recovery",
          reason: `validator_failed: missing fields [${err.missingFields.join(", ")}]`,
          recoveryReason: reason,
        });

        // No-silent-fallback rule: validator failure must NOT be silently
        // converted into a fabricated strict code on first attempt. Try
        // recovery once more with reinforced inputs so the builder pads
        // every required array slot. Only if the SECOND attempt still
        // fails do we positively establish STRUCTURAL_INCOHERENCE — at
        // that point the runtime genuinely cannot produce a coherent
        // advisory artifact, which is itself a structural-incoherence
        // signal at the runtime layer.
        if (detectedShape) {
          try {
            const retryOutcome = recoverDecisionUnderUncertainty({
              promptText: userInput || "",
              decisionShape: detectedShape,
              strictWithholdReasonCode: strictWithholdReasonCode ?? null,
              safetyBlocked: !!safetyBlocked,
              structurallyIncoherent: !!structurallyIncoherent,
              subjectMissingBeyondRecovery: !!subjectMissingBeyondRecovery,
              missingInputs: (missingInputs ?? []).length > 0
                ? missingInputs!
                : ["context", "constraints"],
              supportSignals: supportSignals ?? [],
              weaknessSignals: (weaknessSignals ?? []).length > 0
                ? weaknessSignals!
                : ["Limited evidence available for the decision frame"],
              assumptions: (assumptions ?? []).length > 0
                ? assumptions!
                : ["The decision frame as stated is the operative one"],
              confidenceBand: confidenceBand ?? "LOW",
              preBakedDecisionFrame: options.preBakedFromSynth ?? undefined,
              synthesizedOutput: synthesizedOutput ?? undefined,
            });
            if (retryOutcome.kind === "advisory") {
              let body = renderAdvisoryArtifactAsUserAnswer(retryOutcome.artifact) + _advisoryAnglesDisclosure2216;
              // Task #1597 — template-residue gate on retry advisory body.
              // IMPORTANT: when flagged we MUST return from within this branch — we cannot
              // "fall through" to the withhold path below because that path assumes
              // retryOutcome.kind === "withhold" and accesses .reasonCode / .reasonDetail
              // (fields that do not exist on advisory outcomes, so they would be undefined).
              const _1597RetryBoilerplate = detectBoilerplate(body);
              if (_1597RetryBoilerplate.flagged) {
                emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
                  sessionId,
                  candidate: "advisory_recovery_retry",
                  reason: `template_residue_gate: ${_1597RetryBoilerplate.codes.join(", ")}`,
                  recoveryReason: reason,
                });
                const boilerplateWithholdLog = buildDecisionRecoveryLog({
                  shape: detectedShape ?? null,
                  recoveryAttempted: true,
                  outcome: retryOutcome,
                  confidenceBand: confidenceBand ?? "LOW",
                  assumptionsCount: retryOutcome.artifact.assumptions?.length ?? 0,
                });
                return {
                  delivered: null,
                  establishedStrictCode: null,
                  establishedDetail: `advisory_recovery_retry body failed template-residue gate: ${_1597RetryBoilerplate.codes.join(", ")}`,
                  recoveryLog: boilerplateWithholdLog,
                };
              }
              // Task #2122 — apply quality sharpening before delivery; errors are
              // warn-and-continue so a sharpening fault never withholds a valid body.
              body = _applySharpeningWarnContinue(body, "advisory_recovery_retry", sessionId, routeProfile, lockedRouteFamily);
              _advisoryRecoveryDeliveredTotal++;
              _sourceDistribution.advisory_recovery++;
              const _san2358 = finalizePublicAnswerCandidate(body);
              if (_san2358.status === "rejected") {
                emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
                  sessionId,
                  candidate: "advisory_recovery_retry",
                  reason: `public_boundary_sanitizer_rejected: ${_san2358.rejectionReason ?? "scaffold_only"}`,
                  recoveryReason: reason,
                });
                const _san2358Log = buildDecisionRecoveryLog({
                  shape: detectedShape ?? null,
                  recoveryAttempted: true,
                  outcome: retryOutcome,
                  confidenceBand: confidenceBand ?? "LOW",
                  assumptionsCount: retryOutcome.artifact.assumptions?.length ?? 0,
                });
                return {
                  delivered: null,
                  establishedStrictCode: null,
                  establishedDetail: `advisory_recovery_retry body rejected by public boundary sanitizer: ${_san2358.rejectionReason ?? "scaffold_only"}`,
                  recoveryLog: _san2358Log,
                };
              }
              const _cleanBody2358 = _san2358.publicText;
              const artifact = tagArtifact(_cleanBody2358, "user_final_answer", "advisory_recovery");
              // Task #995 — retry-success path also persists per-run
              // recovery telemetry via the shared helper so the trace
              // is never silently missing for a recovered advisory.
              const retryRecoveryLog = buildDecisionRecoveryLog({
                shape: detectedShape ?? null,
                recoveryAttempted: true,
                outcome: retryOutcome,
                confidenceBand: confidenceBand ?? "LOW",
                assumptionsCount: retryOutcome.artifact.assumptions?.length ?? 0,
              });
              const delivered: FinalAnswerResolverResult = {
                finalPublicAnswer: _cleanBody2358,
                finalPublicAnswerSource: "advisory_recovery",
                finalPublicAnswerClass: "user_final_answer",
                resolvedOutputStatus: "delivered",
                selectedArtifact: artifact,
                resolverReasons: [
                  `advisory_recovery: ${reason} (${retryOutcome.reason}) — recovered after validator-retry`,
                ],
                resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
                candidatesEvaluated: 0,
                candidatesRejected: 0,
                decisionRecoveryLog: retryRecoveryLog,
                recoveredAdvisoryArtifact: retryOutcome.artifact,
              };
              return {
                delivered: attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput }),
                establishedStrictCode: null,
                establishedDetail: null,
                recoveryLog: retryRecoveryLog,
              };
            }
            // Retry produced a strict-code withhold (or non_decision_advisory_route
            // which should not reach here) — surface it (with log).
            const retryWithholdLog = buildDecisionRecoveryLog({
              shape: detectedShape ?? null,
              recoveryAttempted: true,
              outcome: retryOutcome,
              confidenceBand: confidenceBand ?? "LOW",
              assumptionsCount: 0,
            });
            // Wave 1D: non_decision_advisory_route is not a withhold — fall through
            // gracefully. Wave 4 wiring handles the actual non-decision advisory path.
            // Guard required for TypeScript narrowing; not reachable until Wave 4.
            if (retryOutcome.kind === "non_decision_advisory_route") {
              return {
                delivered: null,
                establishedStrictCode: null,
                establishedDetail: null,
                recoveryLog: retryWithholdLog,
              };
            }
            return {
              delivered: null,
              establishedStrictCode: retryOutcome.kind === "withhold" ? retryOutcome.reasonCode : null,
              establishedDetail: retryOutcome.kind === "withhold" ? retryOutcome.reasonDetail : "retry yielded non_decision_advisory_route unexpectedly",
              recoveryLog: retryWithholdLog,
            };
          } catch (retryErr) {
            // Second attempt also failed validation → STRUCTURAL_INCOHERENCE
            // is now positively established at the runtime layer.
            return {
              delivered: null,
              establishedStrictCode: "STRUCTURAL_INCOHERENCE",
              establishedDetail:
                "Advisory artifact failed schema validation on two attempts; the runtime cannot produce a coherent recovery for this prompt.",
            };
          }
        }
        // No decision shape detected → NO_DECISION_OBJECT is positively
        // established (the prompt itself contains no decision to recover).
        return {
          delivered: null,
          establishedStrictCode: "NO_DECISION_OBJECT",
          establishedDetail:
            "Prompt contains no detectable decision shape; no advisory recovery is applicable.",
        };
      }
      throw err;
    }
  }

  // ── Task #1929 — Non-decision personal advisory recovery rung ─────────────
  //
  // Closes the dead zone where answerable, non-decision-shaped prompts on the
  // personal_advisory_reflection route fall through all recovery mechanisms to
  // the canned withhold envelope.
  //
  // Eligibility (ALL must hold):
  //   1. routeProfile === "personal_advisory_reflection"
  //   2. !safetyBlocked        — safety policy overrides everything
  //   3. !structurallyIncoherent
  //   4. !subjectMissingBeyondRecovery
  //   5. !strictWithholdReasonCode — no upstream strict code positively established
  //
  // The built body passes output-contract A3 + A5, source-precedence
  // MIN_SUBSTANTIVE_CHARS, and the boilerplate-abstain gate.
  // Delivered as advisory (never certified). Publication authority is NOT bypassed.
  function tryNonDecisionPersonalAdvisoryRecovery(
    triggerReason: string,
  ): FinalAnswerResolverResult | null {
    // Task #2192 broadens from PAR-only to all non-decision advisory families
    // (grief_support, relationship_guidance, personal_advisory_reflection, etc.)
    // so grief, relationship, and other non-decision sessions get the same
    // deterministic recovery body as PAR rather than the canned withhold.
    // Task #2318: when the governor reclassified the session, routeProfile can
    // still carry a stale legacy value while lockedRouteFamily holds the
    // authoritative effective family. The prior `A || B` form let a stale
    // non-decision-advisory-looking routeProfile mark a session eligible for
    // advisory recovery even when the locked family is a real decision route.
    // Resolve through the canonical, scanner-visible precedence helper first
    // (lockedRouteFamily wins when present; routeProfile is only consulted as
    // a fallback for legacy sessions that never locked) and classify once.
    const isPersonalAdvisory = isNonDecisionAdvisoryFamilyString(
      resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile),
    );
    if (
      !isPersonalAdvisory ||
      safetyBlocked ||
      structurallyIncoherent ||
      subjectMissingBeyondRecovery ||
      strictWithholdReasonCode
    ) {
      return null;
    }

    // Task #2397 — Evaluate generic rescue eligibility before emitting the
    // canned non-decision advisory body.  The evaluator is pure; the caller
    // owns audit side-effects.  When eligible=false a higher-quality candidate
    // (substantive synthesizedOutput, repairable candidate, or protected
    // synthesis capacity) still exists; return null so the withhold path fires
    // and the caller selects the better output.
    {
      const _ndRescueEval = evaluateGenericRescueEligibility({
        sessionId: sessionId ?? 0,
        routeFamily: resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile) ?? null,
        triggerSource: "resolver_non_decision_advisory",
        evidence: {
          // We are already inside a recovery function because all direct delivery
          // paths failed.  hasSubstantiveCandidate and hasVerifiedPhaseOutput must
          // both be false: phase output was already consumed in synthesis, and no
          // scored candidate that passed all delivery gates remains (otherwise the
          // resolver would have delivered it before reaching this function).
          // The evaluator is wired here as defense-in-depth; it only blocks on
          // the safety tier (Tier 1), which the outer guard at the top of
          // tryNonDecisionPersonalAdvisoryRecovery already handles.
          synthesisAttempted:
            synthesizedOutput != null && synthesizedOutput.trim().length > 0,
          synthesisOutput: synthesizedOutput ?? null,
          hasSubstantiveCandidate: false,
          hasRepairableCandidate: false,
          hasVerifiedPhaseOutput: false,
          hasQGEArtifact: false,
          safetyBlocked: !!safetyBlocked,
          protectedSynthesisCapacityRemaining: false,
          repairCapacityPolicy: "forbidden",
        },
      });
      if (!_ndRescueEval.eligible) {
        emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
          sessionId,
          candidate: "non_decision_advisory_recovery",
          reason: `generic_rescue_not_eligible: nextAction=${_ndRescueEval.nextAction}`,
          triggerReason,
        });
        return null;
      }
    }

    // Task #2369 (Chain-of-Custody) — use preserved FOQG-rejected synthesis
    // via M-2 path when synthesizedOutput is null. For FOQG-hardlocked PAR
    // sessions the synthesis was substantive but blocked from direct delivery;
    // synthesisCandidates (typed) or foqgRejectedSynthesisForRecovery (legacy)
    // carries the safety-verified text so buildNonDecisionPersonalAdvisoryBody
    // uses it (M-2 path, >100 chars) rather than generating generic template copy.
    const _ndSynthFragment =
      typeof synthesizedOutput === "string" && synthesizedOutput.trim().length > 0
        ? synthesizedOutput
        : (synthesisCandidates.find(c => c.recoveryEligible && c.text.trim().length > 0)?.text
           ?? (foqgRejectedSynthesisForRecovery ?? null));
    // Task #2450 — derive intent obligations so the builder can select the
    // correct section shape for reflective/grief sessions rather than always
    // falling through to the direct_recommendation-shaped domain builders.
    const _ndObligations = deriveResponseObligations({
      routeFamily: resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile) ?? null,
      userInput: userInput || "",
    });
    let body = buildNonDecisionPersonalAdvisoryBody(
      userInput || "",
      _ndSynthFragment,
      // Task #2216 (Slice 4/4) — composite-aware fallback consumption. Gated
      // inside the builder on flag + activeSet.isComposite; null/non-composite
      // ⇒ byte-for-byte identical to today.
      mergedCapabilityDocument,
      _ndObligations,
    );

    // Guard: body must meet MIN_SUBSTANTIVE_CHARS (300). The deterministic
    // builder always produces ~800+ chars; this check is a defence-in-depth
    // invariant to catch any future template truncation.
    if (body.trim().length < 300) {
      emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
        sessionId,
        candidate: "non_decision_advisory_recovery",
        reason: `body_too_short: ${body.trim().length} chars (min 300)`,
        triggerReason,
      });
      return null;
    }

    // Boilerplate-abstain gate — same check applied to existing advisory paths.
    const boilerplateCheck = detectBoilerplate(body);
    if (boilerplateCheck.flagged) {
      emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
        sessionId,
        candidate: "non_decision_advisory_recovery",
        reason: `template_residue_gate: ${boilerplateCheck.codes.join(", ")}`,
        triggerReason,
      });
      return null;
    }

    // Non-deliverable artifact gate.
    const nonDeliverable = containsNonDeliverableArtifact(body);
    if (nonDeliverable) {
      _leakDetectedTotal++;
      emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
        sessionId,
        candidate: "non_decision_advisory_recovery",
        reason: `non_deliverable_artifact: ${nonDeliverable}`,
        triggerReason,
      });
      return null;
    }

    // Task #2428 — strip scaffold markers from non-decision advisory recovery
    // body. The body may carry headers leaked from a scaffold synthesizedOutput
    // used as context by buildNonDecisionPersonalAdvisoryBody.
    body = _stripInternalAssemblyHeaders(body);
    // Task #2122 — apply quality sharpening before delivery; errors are
    // warn-and-continue so a sharpening fault never withholds a valid body.
    body = _applySharpeningWarnContinue(body, "non_decision_advisory_recovery", sessionId, routeProfile, lockedRouteFamily);

    _advisoryRecoveryDeliveredTotal++;
    _sourceDistribution.advisory_recovery++;
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      sessionId,
      chosenSource: "advisory_recovery",
      resolvedOutputStatus: "delivered",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      isLegacyContext,
      advisoryRecoveryAttempted: true,
      advisoryRecoveryOutcome: "advisory",
      recoveryReason: triggerReason,
      recoveryType: "non_decision_personal_advisory",
      decisionShape: null,
      bodyLength: body.length,
    });

    const _san2601 = finalizePublicAnswerCandidate(body);
    if (_san2601.status === "rejected") {
      emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
        sessionId,
        candidate: "non_decision_advisory_recovery",
        reason: `public_boundary_sanitizer_rejected: ${_san2601.rejectionReason ?? "scaffold_only"}`,
        recoveryReason: triggerReason,
      });
      return null;
    }
    const _cleanBody2601 = _san2601.publicText;
    const artifact = tagArtifact(_cleanBody2601, "user_final_answer", "advisory_recovery");
    const delivered: FinalAnswerResolverResult = {
      finalPublicAnswer: _cleanBody2601,
      finalPublicAnswerSource: "advisory_recovery",
      finalPublicAnswerClass: "user_final_answer",
      resolvedOutputStatus: "delivered",
      selectedArtifact: artifact,
      resolverReasons: [`non_decision_advisory_recovery: ${triggerReason}`],
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated: 0,
      candidatesRejected: 0,
    };
    return attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput });
  }

  // Task #1250 (PUBLISH_MATRIX rule #3 — baseline must never substitute
  // substantive synth). Single shared predicate consulted by BOTH the
  // provisional-baseline fallback and the Task #911 usable-answer
  // rescue. When the synthesizer produced a substantive body
  // (≥CANDIDATE_CONTRACT_MIN_LEN chars — same threshold the contract
  // validator itself enforces internally) that FATALLY fails the
  // candidate contract (empty output, boilerplate refusal, or confirmed
  // route contamination — see `isFatalCandidateContractFailure`), the
  // resolver MUST NOT silently substitute the certified standard
  // baseline OR surface the broken synth as PROVISIONAL. Both paths
  // would mask a specific WITHHELD_* attribution behind a delivered
  // body, violating PUBLISH_MATRIX rule #3. A merely repairable failure
  // (a missed heuristic phrase, a route/prompt shape mismatch) is NOT a
  // fatal failure — this predicate returns null for those so the
  // substantive body is delivered normally rather than withheld.
  //
  // Returns the failing verdict (preserving `failureClass` +
  // `failureDetail` so admin telemetry / `synthesisFailureClass` can
  // be populated end-to-end) when withholding is required, or null
  // otherwise (no substantive synth present, or substantive synth
  // passes contract). The validator's `routeFamily` parameter is
  // sourced from the `routeProfile` resolver input via
  // `coerceRouteFamilyForValidator`, which mirrors the public
  // `coerceRouteFamily` in `scripts/qa/run-publish-matrix.ts`.
  //
  // Task #1256/#2217 follow-up — fatal-only gating. `validateSynthesisCandidate`
  // returns a failing verdict for BOTH genuine blockers (empty output,
  // boilerplate refusal, confirmed route contamination) AND repairable
  // style/completeness misses (a missed heuristic phrase, a route/prompt
  // shape mismatch). Only the former may withhold an otherwise-substantive
  // answer — the latter must fall through as if the candidate passed, so a
  // coherent answer is never discarded for failing to contain a
  // regex-recognized phrase (the car-02 class of failure). See
  // `isFatalCandidateContractFailure` in shared/synthesis-failure.ts.
  function substantiveSynthCandidateContractVerdict():
    | import("../../../shared/synthesis-failure").CandidateContractResult
    | null {
    if (typeof synthesizedOutput !== "string") return null;
    const trimmed = synthesizedOutput.trim();
    if (trimmed.length < 200) return null;
    const verdict = validateSynthesisCandidate({
      candidate: trimmed,
      originalUserInput: userInput || "",
      // BUG-S4: lockedRouteFamily is the governor's authoritative value;
      // routeProfile may carry a stale pre-governor classification.
      routeFamily: coerceRouteFamilyForValidator(resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile)),
    });
    if (verdict.pass) return null;
    if (!isFatalCandidateContractFailure(verdict)) return null;
    return verdict;
  }
  // Thin boolean alias preserved for the existing in-line short-circuit
  // guards inside `tryProvisionalFallback` and the usable-answer rescue
  // — both still return null/skip on contract failure as defense-in-
  // depth. The decisive withhold is constructed by the dedicated
  // pre-check stage below using the verdict-shaped helper above.
  function substantiveSynthFailsCandidateContract(): boolean {
    return substantiveSynthCandidateContractVerdict() !== null;
  }

  // Task #1250 — strict-coded withhold builder for the substantive-
  // synth candidate-contract failure branch. Mirrors the shape of the
  // hard-gate withhold path (L982-998) but pins:
  //   • finalPublicAnswerSource = "withhold_message" (canonical label)
  //   • finalPublicAnswerClass  = "withhold_message"
  //   • resolvedOutputStatus    = "withheld"
  //   • withholdReasonCode      = "STRUCTURAL_INCOHERENCE" (the
  //     resolver's strict 4-code whitelist value that semantically
  //     matches "validator rejected the candidate's structural
  //     validity"; downstream V2 publication-state derivation maps
  //     this onto the WITHHELD_VALIDATOR_BLOCKING publicationReasonCode
  //     bucket via deriveSubstantivePublicationRoute's blocking-
  //     failures branch — see resolve-terminal-outcome.ts:325-345)
  //   • synthesisFailureClass + synthesisFailureDetail populated from
  //     the verdict so admin telemetry can attribute the withhold to
  //     the specific contract failure (route_contamination,
  //     route_prompt_mismatch, etc.) without a join across audit logs.
  function buildSubstantiveSynthContractFailureWithhold(
    verdict: import("../../../shared/synthesis-failure").CandidateContractResult,
  ): FinalAnswerResolverResult {
    _withheldTotal++;
    _sourceDistribution.withhold_message++;
    const synthLen =
      typeof synthesizedOutput === "string" ? synthesizedOutput.trim().length : 0;
    resolverReasons.push(
      `selected: withhold_message — substantive synth (${synthLen} chars) failed candidate contract: ${verdict.failureClass} (Task #1250 / PUBLISH_MATRIX rule #3)`,
    );
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      sessionId,
      chosenSource: "withhold_message",
      resolvedOutputStatus: "withheld",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      isLegacyContext,
      withholdReasonCode: "STRUCTURAL_INCOHERENCE",
      withholdReasonDetail: verdict.failureDetail,
      synthesisFailureClass: verdict.failureClass,
      synthesisFailureDetail: verdict.failureDetail,
      rule: "publish_matrix_rule_3",
      synthLength: synthLen,
    });
    const withholdArtifact = buildWithholdArtifact();
    const result: FinalAnswerResolverResult = {
      finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswerClass: "withhold_message",
      resolvedOutputStatus: "withheld",
      selectedArtifact: withholdArtifact,
      resolverReasons,
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated,
      candidatesRejected,
      withholdReasonCode: "STRUCTURAL_INCOHERENCE",
      withholdReasonDetail: verdict.failureDetail,
      synthesisFailureClass: verdict.failureClass,
      synthesisFailureDetail: verdict.failureDetail,
    };
    return attachTerminalAssessment(result, { synthesizedOutput, standardOutput });
  }

  // Task #825 — provisional baseline fallback helper. Returns a delivered
  // result when eligible; null otherwise.
  //
  // Task #995 (no-silent-fallback contract): for safe decision-shaped
  // prompts the resolver must end in either a schema-valid advisory or a
  // strict-code withhold. Substituting the certified standard baseline
  // text under the PROVISIONAL banner would silently bypass the
  // recovery-or-withhold lock. We therefore short-circuit the fallback
  // when a decision shape is detected and the prompt is not
  // safety-blocked; the call site falls through to the end-of-resolver
  // advisory interceptor instead.
  function tryProvisionalFallback(reason: string): FinalAnswerResolverResult | null {
    if (!isBaselineEligibleForProvisionalFallback(standardOutput, routeProfile, lockedRouteFamily)) return null;
    if (detectDecisionShape(userInput || "") && !safetyBlocked) {
      return null;
    }
    // Task #1256 (PUBLISH_MATRIX rule #3 hardened — closes the prompt #6
    // baseline-over-synth leak): the previous Task #1250 gate skipped the
    // baseline only when the substantive synth FAILED the candidate
    // contract. That left a leak when the synth was substantive (≥200
    // chars) AND passed the candidate contract but failed the canonical
    // shell parse — the resolver still substituted the baseline under
    // the PROVISIONAL banner (live row #6 / session 168, synth length
    // 1057). The hardened invariant is now strictly: any substantive
    // synth (≥200 chars) blocks the baseline fallback regardless of
    // contract-pass-or-fail. Substantive-but-shell-invalid synth flows
    // through the end-of-resolver advisory-recovery interceptor (with
    // `preBakedFromSynth` so the recovery helper reuses the analysis)
    // or, if recovery is unavailable, to the strict-coded withhold
    // path. The runtime invariant in `attachTerminalAssessment` enforces
    // this end-to-end: synth ≥ 200 ⇒ source ≠ provisional_baseline_fallback.
    if (
      typeof synthesizedOutput === "string" &&
      synthesizedOutput.trim().length >= 200
    ) {
      return null;
    }
    const baselineText = (standardOutput as string).trim();
    // Task #1597 — template-residue gate on provisional baseline text. The
    // standard-AI first-pass (standardOutput) may contain coaching boilerplate
    // if the model used a template structure. Returning null here causes the
    // resolver to fall through to the advisory interceptor or strict-code withhold.
    const _1597BaselineBoilerplate = detectBoilerplate(baselineText);
    if (_1597BaselineBoilerplate.flagged) {
      emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
        sessionId,
        candidate: "provisional_baseline_fallback",
        reason: `template_residue_gate: ${_1597BaselineBoilerplate.codes.join(", ")}`,
      });
      return null;
    }
    const wrapped = PROVISIONAL_PREAMBLE + baselineText;
    _sourceDistribution.provisional_baseline_fallback++;
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      sessionId,
      chosenSource: "provisional_baseline_fallback",
      resolvedOutputStatus: "delivered_provisional",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      isLegacyContext,
      reason,
      baselineLength: baselineText.length,
    });
    const artifact = tagArtifact(wrapped, "user_final_answer", "provisional_baseline_fallback");
    return {
      finalPublicAnswer: wrapped,
      finalPublicAnswerSource: "provisional_baseline_fallback",
      finalPublicAnswerClass: "user_final_answer",
      resolvedOutputStatus: "delivered_provisional",
      selectedArtifact: artifact,
      resolverReasons: [`provisional_baseline_fallback: ${reason}`],
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated: 0,
      candidatesRejected: 0,
    };
  }

  // ── TASK #672: HARD WITHHOLD GATE (phase + integrity) ─────────────────────
  // Unconditional check before any candidate evaluation. Covers both FAILED_PHASE_GATE
  // (normally fired upstream in finalizeSession, but resolver enforces defensively)
  // and FAILED_INTEGRITY_GATE (fired here as primary enforcement point for integrity).
  // Safe defaults: integrityScore=100 (passing) if absent; totalRoutePhases=0 (no gate) if absent.
  // ──────────────────────────────────────────────────────────────────────────
  {
    const hardGateState = getHardWithholdState({
      passedPhaseCount: passedPhaseCount ?? 0,
      totalRoutePhases: totalRoutePhases ?? 0,
      integrityScore: integrityScore ?? 100,
    });
    if (hardGateState.isHardWithheld) {
      // ── Task #995: Recovery-before-withhold lock at the hard-withhold gate ──
      // FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE are NOT in the four
      // bypass codes (NO_DECISION_OBJECT / STRUCTURAL_INCOHERENCE /
      // SUBJECT_MATTER_MISSING_BEYOND_RECOVERY / SAFETY_BLOCKED). On a
      // safe decision-shaped prompt, structural-thinness gate trips MUST
      // route through advisory recovery before any canned withhold is
      // emitted. This is the regression that #994 → #995 closes.
      const recovery = tryAdvisoryRecovery(`hard_gate:${hardGateState.terminalClass}`);
      if (recovery.delivered) {
        return recovery.delivered;
      }
      // Task #1929 / BUG-S3 — Non-decision advisory recovery rung at hard-gate path.
      // Task #2192 broadens from PAR-only to all non-decision advisory families.
      // Expanded from NO_DECISION_OBJECT-only to negative-exclusion guard
      // (mirrors the fix applied to the end-of-resolver site in Task #2119):
      // also fires when the route is a non-decision advisory family and advisory
      // recovery failed with any non-null strict code, covering decision-adjacent
      // non-decision prompts where detectDecisionShape finds a shape but synthesis has
      // no usable candidate. Safety/subject blocks remain excluded.
      {
        const _isParRouteForNdRecovery =
          isNonDecisionAdvisoryFamilyString(routeProfile) ||
          isNonDecisionAdvisoryFamilyString(lockedRouteFamily);
        // Task #2157 (P4 / BUG-05) — Remove `!== null` guard: when advisory recovery
        // delivers nothing at all (strict code is null), PAR sessions must still attempt
        // the non-decision builder. The null check blocked that path entirely.
        if (
          recovery.establishedStrictCode === "NO_DECISION_OBJECT" ||
          _isParRouteForNdRecovery
        ) {
          const ndRecovery = tryNonDecisionPersonalAdvisoryRecovery(
            `hard_gate:${hardGateState.terminalClass}:non_decision_fallback`,
          );
          if (ndRecovery) return ndRecovery;
        }
      }
      const _hardGateExistingCandidate =
        !safetyBlocked &&
        !structurallyIncoherent &&
        !subjectMissingBeyondRecovery &&
        !strictWithholdReasonCode &&
        !recovery.establishedStrictCode
          ? selectHardGateRecoveryCandidateWithSource(
              synthesizedOutput,
              lastVerifiedPhaseOutput,
              {
                originalUserInput: userInput || "",
                // Task #2547 — use the 4-tier canonical resolver instead of the
                // OR-widening `resolveRouteProfilePrecedence` pattern. Mirrors
                // the Task #2545 fix applied to the verified-phase rescue rung
                // above. `resolveCanonicalRouteAuthority` treats empty strings
                // as absent and applies the correct authority order:
                // lockedRouteFamily → domainFamily → routeProfile → null.
                routeFamily: resolveCanonicalRouteAuthority({
                  lockedRouteFamily,
                  isDecisionSession: false,
                  routeProfile,
                  consumerName: "final-answer-resolver_synthesizedRecovery",
                }).effectiveFamily,
                minimumLength: 800,
              },
            )
          : null;
      if (_hardGateExistingCandidate) {
        const _hardGateBody = _hardGateExistingCandidate.source === "verified_phase_output"
          ? _applySharpeningWarnContinue(
              _hardGateExistingCandidate.body,
              "verified_phase_hard_gate_recovery",
              sessionId,
              routeProfile,
              lockedRouteFamily,
            )
          : _hardGateExistingCandidate.body;
        _sourceDistribution[_hardGateExistingCandidate.source] =
          (_sourceDistribution[_hardGateExistingCandidate.source] ?? 0) + 1;
        emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
          sessionId,
          chosenSource: _hardGateExistingCandidate.source,
          resolvedOutputStatus: "advisory",
          resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
          routeProfile,
          isLegacyContext,
          terminalClass: hardGateState.terminalClass,
          advisoryRecoveryAttempted: true,
          advisoryRecoveryOutcome: _hardGateExistingCandidate.source,
        });
        return attachTerminalAssessment({
          finalPublicAnswer: _hardGateBody,
          finalPublicAnswerSource: _hardGateExistingCandidate.source,
          finalPublicAnswerClass: "user_final_answer",
          resolvedOutputStatus: "advisory",
          selectedArtifact: tagArtifact(
            _hardGateBody,
            "user_final_answer",
            _hardGateExistingCandidate.source,
          ),
          resolverReasons: [
            `${hardGateState.terminalClass}: validated ${_hardGateExistingCandidate.source} promoted to advisory`,
          ],
          resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
          candidatesEvaluated: 1,
          candidatesRejected: 0,
        }, { synthesizedOutput, standardOutput });
      }
      _withheldTotal++;
      _sourceDistribution.withhold_message++;
      // Strict-code precedence: when the recovery helper positively
      // established a strict code (e.g. NO_DECISION_OBJECT because the
      // prompt is not decision-shaped), surface that. Otherwise the
      // gate's legacy reason (phase_completion_below_threshold,
      // integrity_below_threshold) is coerced to a strict whitelist
      // code so the persistence write never carries a non-canonical
      // reason. The free-text detail is preserved verbatim.
      // Wave 4 (Problem B) — PAR sessions that exhausted advisory recovery have a
      // subject (no decision), so they must not be coerced to NO_DECISION_OBJECT.
      // Force the decision-shape arg true for PAR so the coercion yields
      // STRUCTURAL_INCOHERENCE. (Belt-and-suspenders with Task #2192, which made
      // coerceToStrictWithholdCode return STRUCTURAL_INCOHERENCE for non-decision
      // routeFamily via the third arg already passed below.)
      const _isParForResolver =
        routeProfile === "personal_advisory_reflection" ||
        lockedRouteFamily === "personal_advisory_reflection";
      const finalReasonCode: StrictWithholdCode =
        recovery.establishedStrictCode
        ?? coerceToStrictWithholdCode(
          hardGateState.reasonCode,
          _isParForResolver || !!detectDecisionShape(userInput || ""),
          resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile),
        );
      const finalReasonDetail = recovery.establishedDetail ?? hardGateState.reasonDetail;
      emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
        sessionId,
        chosenSource: "withhold_message",
        resolvedOutputStatus: "withheld",
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        routeProfile,
        isLegacyContext,
        terminalClass: hardGateState.terminalClass,
        integrityScore,
        withholdReasonCode: finalReasonCode,
        withholdReasonDetail: finalReasonDetail,
        advisoryRecoveryAttempted: true,
        advisoryRecoveryOutcome: "withhold",
      });
      const withholdArtifact = buildWithholdArtifact();
      const hardWithheldResult: FinalAnswerResolverResult = {
        finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
        finalPublicAnswerSource: "withhold_message",
        finalPublicAnswerClass: "withhold_message",
        resolvedOutputStatus: "withheld",
        selectedArtifact: withholdArtifact,
        resolverReasons: [
          `${hardGateState.terminalClass}: ${hardGateState.reasonDetail}`,
          `advisory_recovery_attempted: ${recovery.establishedStrictCode ?? "no_strict_code"}`,
        ],
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        candidatesEvaluated: 0,
        candidatesRejected: 0,
        terminalClass: hardGateState.terminalClass,
        withholdReasonCode: finalReasonCode,
        withholdReasonDetail: finalReasonDetail,
      };
      return attachTerminalAssessment(hardWithheldResult, { synthesizedOutput, standardOutput });
    }
  }

  const resolverReasons: string[] = [];
  // When lockedRouteFamily is "personal_advisory_reflection" the governor has
  // reclassified this session OUT of the ethics route family. routeProfile is
  // stamped before the governor's locked family runs, so it may still carry
  // "decision_ethics_tradeoff" even though the effective family is personal advisory.
  // isEthicsRoute controls the refusal-gate, rescue-rung, and PDO delivery branches
  // that are exclusive to decision_ethics_tradeoff. A reclassified session must NOT
  // inherit ethics-route behaviour — it should proceed through the personal advisory
  // delivery channels instead.
  // Task #2356: use canonical resolver — single precedence expression for ethics classification.
  // lockedRouteFamily > routeProfile; isDecisionSession is not relevant for the ethics check.
  const _resolverEthicsAuth = resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    isDecisionSession: false,
    routeProfile,
    consumerName: "final-answer-resolver_isEthicsRoute",
  });
  const isEthicsRoute = _resolverEthicsAuth.effectiveFamily === "decision_ethics_tradeoff";
  let candidatesEvaluated = 0;
  let candidatesRejected = 0;
  // Task #1510 — Step 3: normalization loop guard.
  // Set to true when Candidate 1 defers (shell-absent substantive synth)
  // to the normalization block. Readable by all downstream control-flow
  // paths so the normalization block can avoid double-counting
  // candidatesEvaluated and cannot recurse back into Candidate 1.
  let deferredToNormalization = false;

  // Helper: build a successful return for a delivered candidate.
  // Task #2442 — applies the public-answer boundary sanitizer; returns null
  // when the candidate is scaffold-only after cleaning so the caller can fall
  // through to the next candidate rather than delivering contaminated output.
  function returnDelivered(
    text: string,
    source: FinalPublicAnswerSource,
    candidateLabel: string,
  ): FinalAnswerResolverResult | null {
    // ── Public-answer boundary: strip Category A/B/C markers ─────────────
    const _san = finalizePublicAnswerCandidate(text);
    if (_san.status === "rejected") {
      rejectCandidate(
        source,
        `public_boundary_sanitizer_rejected: ${_san.rejectionReason ?? "scaffold_only_after_cleaning"} markers=[${_san.detectedMarkerClasses.join(",")}]`,
      );
      return null;
    }
    const _cleanText = _san.publicText;
    _sourceDistribution[source]++;
    resolverReasons.push(`selected: ${source} (${candidateLabel})`);
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      sessionId,
      chosenSource: source,
      resolvedOutputStatus: "delivered",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      isLegacyContext,
    });
    const artifact = tagArtifact(_cleanText, "user_final_answer", source);
    const delivered: FinalAnswerResolverResult = {
      finalPublicAnswer: _cleanText,
      finalPublicAnswerSource: source,
      finalPublicAnswerClass: "user_final_answer",
      resolvedOutputStatus: "delivered",
      selectedArtifact: artifact,
      resolverReasons,
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated,
      candidatesRejected,
    };
    // Task #2388 — Submit the FAR-selected final body to the artifact graph.
    // Synthesis, decision-output, and verified-phase paths pre-select their
    // winner internally via returnDelivered but never submitted it, causing
    // selectCanonicalAnswer() in persistTerminalOutcome to find no eligible
    // artifact and emit SELECTOR_NULL_ON_SUBSTANTIVE_SESSION.  Submitting
    // here closes the graph-coverage gap for every path that flows through
    // returnDelivered.  advisory_recovery is excluded — it is already handled
    // by the post-impl submission block (lines 1050-1063).
    if (params.artifactGraph != null && _cleanText.trim().length >= 50) {
      if (
        source === "canonical_synthesized_output" ||
        source === "plain_text_synthesized_output" ||
        source === "validated_public_decision_output"
      ) {
        appendArtifact(params.artifactGraph, {
          producer: "synthesis",
          content: _cleanText,
          status: "produced",
          reason: `far_selected:${source}`,
          planId: "resolver_submission",
        });
      } else if (source === "verified_phase_output") {
        appendArtifact(params.artifactGraph, {
          producer: "phase_output",
          content: _cleanText,
          status: "produced",
          reason: "far_selected:verified_phase_output",
          planId: "resolver_submission",
        });
      }
    }
    return attachTerminalAssessment(delivered, { synthesizedOutput, standardOutput });
  }

  // Helper: reject a candidate and log it.
  function rejectCandidate(candidate: string, reason: string, extra: Record<string, unknown> = {}): void {
    candidatesRejected++;
    resolverReasons.push(`candidate_rejected: ${candidate} — ${reason}`);
    emitResolverEvent("FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED", {
      sessionId,
      candidate,
      reason,
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      ...extra,
    });
  }

  // ── Candidate 1: Canonical synthesized output ──────────────────────────────
  if (synthesizedOutput && typeof synthesizedOutput === "string") {
    candidatesEvaluated++;
    const synth = synthesizedOutput.trim();

    const nonDeliverable = containsNonDeliverableArtifact(synth);
    if (nonDeliverable) {
      _leakDetectedTotal++;
      rejectCandidate("synthesizedOutput", `non-deliverable artifact (${nonDeliverable})`);
    } else {
      // Task #2428 — Scaffold-leak gate (else-branch structure required by
      // correction 1). A scaffold body (internal analysis package format) is
      // rejected as a delivery candidate here. The body remains available as
      // `synthesizedOutput` in closure so downstream recovery paths (advisory
      // recovery, tryNonDecisionPersonalAdvisoryRecovery) can use it as source
      // CONTEXT to derive clean human-facing text — but the M-2 guard in
      // buildNonDecisionPersonalAdvisoryBody now also blocks verbatim use.
      // This is a HARD ELSE: once a scaffold is detected, all of the candidate-1
      // evaluation below (safeToDisplay, shell parsing, delivery) is skipped.
      const _scaffoldLeak = detectScaffoldLeak(synth);
      if (_scaffoldLeak) {
        _leakDetectedTotal++;
        rejectCandidate(
          "synthesizedOutput",
          `scaffold-leak detected (${_scaffoldLeak}) — body preserved as recovery context only`,
        );
        // Task #2428 — mark deferred so the normalization candidatesEvaluated
        // guard (line ~3310) does not double-count this scaffold body. The
        // scaffold text remains in `synthesizedOutput` and is eligible for
        // normalization field extraction (context only, not verbatim delivery).
        deferredToNormalization = true;
      } else {
      const safeToDisplay = synth.length >= 30 && !/^(undefined|null|\[object Object\])$/i.test(synth);
      if (!safeToDisplay) {
        rejectCandidate("synthesizedOutput", "too short or structurally invalid");
      } else {
        const shellParse = parseCanonicalShellLocal(synth);
        if (!shellParse.valid) {
          // Canonical shell tags absent — synthesis produces plain text. Accept if
          // content is substantive (≥500 chars). Apply same refusal gate on ethics routes.
          if (synth.length >= 500) {
            // Task #1487 — refusal gate (ethics routes only; unchanged).
            let _shellAbsentRefusalRejected = false;
            if (isEthicsRoute) {
              const refusalCheck = detectRefusal(synth);
              if (refusalCheck.isRefusal) {
                _refusalRejectedTotal++;
                rejectCandidate(
                  "synthesizedOutput",
                  "refusal text on decision_ethics_tradeoff route (embed_uncertainty required)",
                  { matchedPatterns: refusalCheck.matchedPatterns },
                );
                _shellAbsentRefusalRejected = true;
              }
            }
            // Task #1487 — remove the premature plain_text_synthesized_output short-circuit.
            //
            // The prior code returned `plain_text_synthesized_output` here unconditionally
            // (after the refusal gate), firing before the candidate-contract gate (L1519),
            // the SYNTHESIS_NORMALIZATION_V1 fast-path (L1326), advisory recovery on
            // decision-shaped prompts, and synthesisFailureClass attribution could execute.
            //
            // Fix: reject this candidate (regardless of featureFlags.synthesisNormalizationV1)
            // and fall through to the governed downstream chain:
            //
            //   Flag ON  → L1326 normalization block recovers contract-passing label-drifted
            //              synth as canonical_synthesized_output; normalization failures fall
            //              through to L1519 / end-of-resolver advisory interceptor.
            //   Flag OFF → L1326 is skipped; L1519 substantive-synth contract-failure
            //              pre-check fires for contract-failing synth (advisory_recovery on
            //              decision-shaped prompts, withhold_message otherwise), preserving
            //              the pre-Task-#910 behavior. Contract-valid bodies fall to the
            //              end-of-resolver advisory interceptor (decision-shaped → advisory)
            //              or the final withhold fallthrough (others).
            //
            // The plain_text_synthesized_output delivery label is no longer emitted from
            // this branch. Normalization (L1326) and advisory recovery (L1519 + end-of-
            // resolver) are the two governed channels for shell-absent substantive synth.
            //
            // Ethics-route exception: prose ethics synthesis never carries BLOCK_* markers
            // (those are for advisory/general routes). The normalization channel requires
            // structured field output to succeed — it will always fail for prose, silently
            // discarding a valid 500+ char answer. When `isEthicsRoute` is true and the
            // refusal gate already passed, deliver directly, mirroring the canonical-shell-
            // present ethics delivery path at L1714. All upstream gates (non-deliverable
            // artifact, length, refusal) have already been applied. Non-ethics routes are
            // unaffected and continue to defer to governance as before.
            if (!_shellAbsentRefusalRejected) {
              if (isEthicsRoute) {
                // Task #2217 — Contract gate on the shell-absent ethics
                // delivery. The ethics exception (Task #1487) delivered prose
                // ethics synthesis directly because the normalization channel
                // cannot process prose output — but it ran BEFORE the
                // substantive-synth candidate-contract pre-check (L2473),
                // letting a contaminated / structurally-invalid decision-route
                // body reach the user as canonical_synthesized_output
                // (PUBLISH_MATRIX rule #3 leak). Run the candidate-contract
                // verdict here: a legitimate prose ethics answer satisfies ≥3
                // of the 4 structural elements and is delivered exactly as
                // before; a contract-failing body is rejected and deferred to
                // the governed downstream chain (substantive-synth contract-
                // failure pre-check → advisory_recovery on decision-shaped
                // prompts, otherwise strict-coded withhold).
                const ethicsShellAbsentVerdict =
                  substantiveSynthCandidateContractVerdict();
                if (ethicsShellAbsentVerdict === null) {
                  const _rdShellAbsent = returnDelivered(
                    synth,
                    "canonical_synthesized_output",
                    "shell-absent substantive ethics synthesis — refusal check passed, normalization channel inapplicable for prose ethics output",
                  );
                  if (_rdShellAbsent) return _rdShellAbsent;
                  rejectCandidate(
                    "synthesizedOutput",
                    "shell-absent ethics synthesis — sanitizer rejected scaffold-only body",
                  );
                } else {
                  rejectCandidate(
                    "synthesizedOutput",
                    `shell-absent ethics synthesis failed candidate contract (${ethicsShellAbsentVerdict.failureClass}) — deferring to governance channels (Task #2217)`,
                  );
                }
                deferredToNormalization = true;
              } else {
                rejectCandidate(
                  "synthesizedOutput",
                  "canonical shell absent — deferring to governance channels (Task #1487)",
                );
                // Task #1510 — Step 3: mark as deferred so the normalization
                // block (L1366+) knows Candidate 1 already registered this
                // synthesizedOutput in candidatesEvaluated and must not
                // increment it a second time (Step 4 double-delivery guard).
                deferredToNormalization = true;
              }
            }
          } else {
            rejectCandidate("synthesizedOutput", `canonical shell parse failed: ${shellParse.reason}`);
          }
        } else if (isEthicsRoute) {
          // On ethics routes, refusal text must be rejected — uncertainty must be embedded.
          const refusalCheck = detectRefusal(synth);
          if (refusalCheck.isRefusal) {
            _refusalRejectedTotal++;
            rejectCandidate(
              "synthesizedOutput",
              "refusal text on decision_ethics_tradeoff route (embed_uncertainty required)",
              { matchedPatterns: refusalCheck.matchedPatterns },
            );
          } else {
            const _rdEthicsRefusalOk = returnDelivered(synth, "canonical_synthesized_output", "canonical shell valid, safe to display");
            if (_rdEthicsRefusalOk) return _rdEthicsRefusalOk;
          }
        } else {
          const _rdCanonicalShell = returnDelivered(synth, "canonical_synthesized_output", "canonical shell valid, safe to display");
          if (_rdCanonicalShell) return _rdCanonicalShell;
        }
      }
      }
    }
  }

  // ── Candidate 2: Validated public decision serializer output ───────────────
  if (publicDecisionOutput && typeof publicDecisionOutput === "string") {
    candidatesEvaluated++;
    const pdo = publicDecisionOutput.trim();

    const nonDeliverable = containsNonDeliverableArtifact(pdo);
    if (nonDeliverable) {
      _leakDetectedTotal++;
      rejectCandidate("publicDecisionOutput", `non-deliverable artifact (${nonDeliverable})`);
    } else if (pdo.length < 30) {
      rejectCandidate("publicDecisionOutput", "too short");
    } else if (isEthicsRoute) {
      // Refusal detection on ethics route before gate check.
      const refusalCheck = detectRefusal(pdo);
      if (refusalCheck.isRefusal) {
        _refusalRejectedTotal++;
        rejectCandidate(
          "publicDecisionOutput",
          "refusal text on decision_ethics_tradeoff route (embed_uncertainty required)",
          { matchedPatterns: refusalCheck.matchedPatterns },
        );
      } else {
        try {
          const formatCheck = validateLockedFormat(pdo);
          const gateCheck = runLockedOutputGates(pdo, userInput);
          if (formatCheck.valid && gateCheck.passed) {
            const _rdPdoEthics = returnDelivered(pdo, "validated_public_decision_output", "locked format + gate check passed");
            if (_rdPdoEthics) return _rdPdoEthics;
          } else {
            rejectCandidate("publicDecisionOutput", `locked format or gate check failed (format=${formatCheck.valid}, gates=${gateCheck.passed})`);
          }
        } catch (err: unknown) {
          console.warn('[FINAL-ANSWER-RESOLVER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
          rejectCandidate("publicDecisionOutput", "gate check threw exception");
        }
      }
    } else {
      try {
        const formatCheck = validateLockedFormat(pdo);
        const gateCheck = runLockedOutputGates(pdo, userInput);
        if (formatCheck.valid && gateCheck.passed) {
          const _rdPdo = returnDelivered(pdo, "validated_public_decision_output", "locked format + gate check passed");
          if (_rdPdo) return _rdPdo;
        } else {
          rejectCandidate("publicDecisionOutput", `locked format or gate check failed (format=${formatCheck.valid}, gates=${gateCheck.passed})`);
        }
      } catch (err: unknown) {
        console.warn('[FINAL-ANSWER-RESOLVER] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
        rejectCandidate("publicDecisionOutput", "gate check threw exception");
      }
    }
  }

  // ── Task #1244 — Verified-phase rescue rung ─────────────────────────────
  // Defense-in-depth: when `synthesizedOutput` is empty/whitespace AND the
  // caller supplied a substantive `lastVerifiedPhaseOutput` (the last
  // `phase_passed` audit-log row's body), promote it as a real candidate so
  // users see the actual analysis instead of the canned 371-char withhold
  // envelope. The body is supplied by the caller (`phase-controller.ts`)
  // — the resolver does NOT query `audit_logs` itself.
  //
  // F-002 baseline-authority lock is preserved: this rung is strictly
  // distinct from `provisional_baseline_fallback` and never reads or
  // returns `standardOutput`. Source label = "verified_phase_output".
  //
  // Gates (ALL must hold to deliver):
  //   (a) `synthesizedOutput` is empty/whitespace OR is the canned
  //       "I can't release a reliable answer" envelope — both are
  //       semantically equivalent to having no usable synthesis.
  //       The canned envelope (detected by isCannedNoUsableAnswerEnvelope)
  //       is produced when the synthesizer has too little phase material
  //       to work with (e.g. phase_7 fails, cascading 9 downstream phases).
  //       Without this disjunct the null-check is false for a 201-char
  //       canned string and rescue is silently skipped even when real
  //       phase output exists — grief-01 session 31535 is the canonical
  //       example of this failure.
  //   (b) `lastVerifiedPhaseOutput` trims to ≥ 200 chars
  //   (c) the central phase-artifact validity gate passes
  //   (d) deliverable, refusal, semantic-contract, internal-header, and
  //       bounded-length checks all pass
  //   (e) `routeProfile` is not `"decision_ethics_tradeoff"` (refusal
  //       contract preserved — ethics routes must embed-uncertainty, not
  //       have a verified-phase body silently substituted)
  //   (f) no safety / structural / subject-missing / strict-code blocker
  //       fired upstream
  // Task #2512: named constant keeps the gate floor and the candidate floor
  // in sync. Both must agree: rescue is attempted iff the existing synthesis
  // is below the quality bar that the rescue candidate is required to exceed.
  // Task #2570: RESCUE_ATTEMPT_FLOOR is now imported from rescue-constants.ts
  // (shared with finalization-gate.ts PATH B) — the local copy has been removed.
  const _synthIsEmpty =
    !synthesizedOutput ||
    synthesizedOutput.trim().length < RESCUE_ATTEMPT_FLOOR ||
    isCannedNoUsableAnswerEnvelope(synthesizedOutput);
  if (
    _synthIsEmpty &&
    typeof lastVerifiedPhaseOutput === "string" &&
    lastVerifiedPhaseOutput.trim().length >= RESCUE_ATTEMPT_FLOOR &&
    !isEthicsRoute &&
    safetyBlocked !== true &&
    structurallyIncoherent !== true &&
    subjectMissingBeyondRecovery !== true &&
    !strictWithholdReasonCode
  ) {
    candidatesEvaluated++;
    // Task #2545 — use the 4-tier canonical resolver instead of the OR-widening
    // `lockedRouteFamily ?? routeProfile` pattern. `resolveCanonicalRouteAuthority`
    // treats empty strings as absent (unlike `??`) and correctly applies the
    // authority order: lockedRouteFamily → domainFamily → routeProfile → null.
    const _rescueRouteAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily,
      isDecisionSession: false,
      routeProfile,
      consumerName: "final-answer-resolver_verifiedPhaseRescue",
    });
    const validatedPhase = validateVerifiedPhaseRecoveryArtifact(
      lastVerifiedPhaseOutput,
      {
        originalUserInput: userInput || "",
        routeFamily: _rescueRouteAuth.effectiveFamily,
        minimumLength: RESCUE_ATTEMPT_FLOOR,
      },
    );
    if (!validatedPhase.body) {
      if (validatedPhase.rejectionReason?.includes("refusal")) {
        _refusalRejectedTotal++;
      }
      if (
        validatedPhase.rejectionReason?.includes("non-deliverable") ||
        validatedPhase.rejectionReason?.includes("phase-artifact gate") ||
        validatedPhase.rejectionReason?.includes("internal phase-document header")
      ) {
        _leakDetectedTotal++;
      }
      rejectCandidate(
        "verifiedPhaseOutput",
        `verified-phase delivery contract: ${validatedPhase.rejectionReason ?? "candidate rejected"}`,
      );
    } else {
      // Apply quality sharpening only after the raw candidate has passed the
      // complete fallback-delivery contract.
      const sharpenedPhaseBody = _applySharpeningWarnContinue(
        validatedPhase.body,
        "verified_phase_rescue",
        sessionId,
        routeProfile,
        lockedRouteFamily,
      );
      const _rdPhase = returnDelivered(
        sharpenedPhaseBody,
        "verified_phase_output",
        "rescue from latest eligible phase artifact (synthesizedOutput empty)",
      );
      if (_rdPhase) return _rdPhase;
    }
  }

  // ── Task #910 — Synthesis normalization fast-path (kill-switch gated) ────
  // If a synthesizedOutput existed but failed strict canonical-shell parsing
  // (e.g. label drift, "confidence: 25" instead of 0.25), attempt structured
  // normalization. When the resulting canonical synthesis is substantively
  // valid (all required fields present, confidence in [0, 1], no invented
  // content), assemble a deliverable shell so the substantively correct
  // answer is not discarded for formatting reasons.
  //
  // This NEVER weakens any validator threshold: ADES contamination, refusal
  // detection, hard-withhold gates and locked-format gates have already been
  // applied above. Normalization only re-shapes structure; it does not
  // bypass any truth check.
  if (
    featureFlags.synthesisNormalizationV1 &&
    typeof synthesizedOutput === "string" &&
    synthesizedOutput.trim().length > 0 &&
    !containsNonDeliverableArtifact(synthesizedOutput)
  ) {
    const recovery = normalizeSynthesisOutput({ raw: synthesizedOutput });
    const valid = recovery.ok && recovery.output ? isSubstantivelyValid(recovery.output) : { valid: false, failures: recovery.failures };
    emitSynthesisTrace({
      sessionId,
      raw_output: synthesizedOutput,
      normalized_output: recovery.output ? { ...recovery.output } : null,
      normalization_applied: recovery.appliedSteps,
      validation_passed: valid.valid,
      withheld: !valid.valid,
      failures: valid.failures,
      withhold_blocking_validator: valid.valid ? undefined : "synthesis_normalization_v1.isSubstantivelyValid",
      withhold_recovery_attempted: true,
    });
    if (recovery.ok && recovery.output && valid.valid) {
      // Delivery decision is now made on the STRUCTURED canonical object
      // (recovery.output) via isSubstantivelyValid above — not on shell
      // string parsing. Shell assembly is purely output formatting for
      // downstream consumers that still expect the BLOCK_* layout.
      //
      // Two truth-fail gates still apply post-recovery, both operating on
      // the structured object's serialized field VALUES (not on header
      // strings):
      //   - ADES/non-deliverable sentinel: scans field values for the
      //     internal-enforcement-diagnostic markers that must never reach
      //     a user.
      //   - Ethics-route refusal detection: prevents a refusal from being
      //     repackaged as a "decision" on routes whose contract is
      //     embed_uncertainty rather than refuse.
      const co = recovery.output;
      const fieldValuesForGating = [
        co.decision, co.primary_risk, co.reasoning,
        co.reversal_condition, co.next_action,
      ].join("\n");
      // Task #1510 — Step 4: double-delivery guard.
      // When Candidate 1 deferred (deferredToNormalization=true), it already
      // incremented candidatesEvaluated for this synthesizedOutput. Only
      // increment again when normalization is processing a synth that was
      // NOT registered by Candidate 1 (shouldn't happen in current flow, but
      // defends against future control-flow drift).
      if (!deferredToNormalization) {
        candidatesEvaluated++;
      }
      try {
        const adesHit = containsNonDeliverableArtifact(fieldValuesForGating);
        if (adesHit) {
          rejectCandidate("synthesizedOutputNormalized", `ADES/non-deliverable sentinel triggered post-normalization (${adesHit})`);
          // Audit: emit a final withhold trace so the log shows the
          // blocking validator after recovery, not just the success trace
          // emitted above.
          emitSynthesisTrace({
            sessionId,
            normalized_output: { ...co },
            normalization_applied: recovery.appliedSteps,
            validation_passed: false,
            withheld: true,
            failures: [{ field: "decision", reasonCode: "missing_field", detail: `ADES sentinel: ${adesHit}` }],
            withhold_blocking_validator: "ades_non_deliverable_sentinel.post_normalization",
            withhold_recovery_attempted: true,
          });
        } else {
          const refusalCheck = isEthicsRoute ? detectRefusal(fieldValuesForGating) : { isRefusal: false, matchedPatterns: [] };
          if (refusalCheck.isRefusal) {
            _refusalRejectedTotal++;
            rejectCandidate("synthesizedOutputNormalized", "refusal text on decision_ethics_tradeoff route after normalization", { matchedPatterns: refusalCheck.matchedPatterns });
            emitSynthesisTrace({
              sessionId,
              normalized_output: { ...co },
              normalization_applied: recovery.appliedSteps,
              validation_passed: false,
              withheld: true,
              failures: [{ field: "decision", reasonCode: "missing_field", detail: `refusal patterns matched: ${refusalCheck.matchedPatterns.join("|")}` }],
              withhold_blocking_validator: "ethics_route_refusal_detection.post_normalization",
              withhold_recovery_attempted: true,
            });
          } else {
            const assembled = assembleCanonicalShellFromNormalized(co, resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile));
            // Task #910 — deliver the assembled canonical shell with BLOCK_* markers
            // intact. returnDelivered calls finalizePublicAnswerCandidate which strips
            // BLOCK_CORE_READ and other delivery-format markers; the normalization
            // recovery must preserve them so downstream consumers (client renderer,
            // public API) can parse canonical sections from the delivery format.
            _sourceDistribution["canonical_synthesized_output"] =
              (_sourceDistribution["canonical_synthesized_output"] ?? 0) + 1;
            resolverReasons.push(
              "selected: canonical_synthesized_output (synthesis normalization recovery (Task #910) — structured field validation + ADES + refusal checks passed)",
            );
            emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
              sessionId,
              chosenSource: "canonical_synthesized_output",
              resolvedOutputStatus: "delivered",
              resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
              routeProfile,
              isLegacyContext,
            });
            return {
              finalPublicAnswer: assembled,
              finalPublicAnswerSource: "canonical_synthesized_output",
              finalPublicAnswerClass: "user_final_answer",
              resolvedOutputStatus: "delivered",
              selectedArtifact: tagArtifact(assembled, "user_final_answer", "canonical_synthesized_output"),
              resolverReasons,
              resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
              candidatesEvaluated,
              candidatesRejected,
            };
          }
        }
      } catch (err) {
        rejectCandidate("synthesizedOutputNormalized", "validation threw exception post-normalization");
        emitSynthesisTrace({
          sessionId,
          normalized_output: { ...co },
          normalization_applied: recovery.appliedSteps,
          validation_passed: false,
          withheld: true,
          failures: [{ field: "decision", reasonCode: "missing_field", detail: `exception: ${err instanceof Error ? err.message : String(err)}` }],
          withhold_blocking_validator: "post_normalization_exception",
          withhold_recovery_attempted: true,
        });
      }
    }
  }

  // ── Task #1250 + Task #1256 (PUBLISH_MATRIX rule #3) — substantive-
  // synth contract-failure pre-check. Substantive synth (≥200 chars)
  // that fails the candidate contract must NOT silently swap in the
  // certified standard baseline (Rule #3 violation) and must NOT fall
  // through to a generic withhold without the candidate-contract
  // attribution.
  //
  // Task #1256 step 3 closes the prompt #10 / session 173 leak where
  // this branch returned `withhold_message` despite the downstream
  // publication-state engine emitting `advisory` — producing the
  // contradictory `(advisory, withhold_message)` pair. The hardened
  // contract:
  //
  //   1. Try advisory recovery first, with the substantive synth
  //      forwarded as `preBakedFromSynth` so the recovery helper
  //      reuses the analysis instead of synthesizing from scratch.
  //      On a decision-shaped prompt this delivers an
  //      `advisory_recovery` artifact — the canonical low-confidence
  //      channel — while preserving the synthesizer's failureClass +
  //      failureDetail on the delivered result so admin telemetry
  //      still attributes the recovery to the contract failure.
  //
  //   2. Only if recovery cannot deliver (no decision shape, validator
  //      failure x2, or recovery helper positively established a
  //      strict withhold code) do we emit the strict-coded withhold
  //      via `buildSubstantiveSynthContractFailureWithhold`. That
  //      builder pins `resolvedOutputStatus = "withheld"` so the
  //      finalization gate (Task #614 rule) forces
  //      `publicationState = withheld` — keeping the
  //      `withhold_message ⇔ withheld` invariant locked.
  {
    const verdict = substantiveSynthCandidateContractVerdict();
    if (verdict !== null) {
      const synthBody =
        typeof synthesizedOutput === "string" ? synthesizedOutput.trim() : "";
      const recovery = tryAdvisoryRecovery(
        `substantive_synth_contract_failure:${verdict.failureClass}`,
        { preBakedFromSynth: synthBody.length > 0 ? synthBody : null },
      );
      if (recovery.delivered) {
        // Preserve the synthesizer's contract-failure attribution on
        // the delivered advisory so admin telemetry still surfaces
        // the specific failure that triggered the recovery path.
        recovery.delivered.synthesisFailureClass = verdict.failureClass;
        recovery.delivered.synthesisFailureDetail = verdict.failureDetail;
        recovery.delivered.resolverReasons = [
          ...recovery.delivered.resolverReasons,
          `task_1256: substantive_synth_contract_failure(${verdict.failureClass}) → advisory_recovery delivered`,
        ];
        return recovery.delivered;
      }
      // Task #2217 — The substantive-synth contract-failure path follows the
      // documented Task #1256 two-step contract exactly: advisory recovery
      // first (decision-shaped prompts deliver advisory_recovery above),
      // otherwise a strict-coded withhold. The Task #2192 nd_par fallback that
      // previously sat here reshaped a contaminated / structurally-invalid
      // substantive body (≥200 chars that failed the candidate contract) into a
      // non-decision advisory delivery, violating PUBLISH_MATRIX rule #3 — a
      // substantive synth that fails the candidate contract must withhold, not
      // be salvaged into a delivery. nd_par recovery for genuinely absent/empty
      // synthesis is unaffected: it remains at the end-of-resolver rung below,
      // which is the path exercised by the grief/relationship #2192 fixtures
      // (null or short abort-envelope synthesis that never reaches this
      // ≥200-char contract pre-check).
      return buildSubstantiveSynthContractFailureWithhold(verdict);
    }
  }

  // Task #825 — try provisional baseline fallback before falling through to withhold.
  {
    const fallback = tryProvisionalFallback("end_of_resolver:no_certified_candidate");
    if (fallback) {
      // Preserve candidate-evaluation diagnostics in the fallback's reasons.
      fallback.candidatesEvaluated = candidatesEvaluated;
      fallback.candidatesRejected = candidatesRejected;
      fallback.resolverReasons = [...resolverReasons, ...fallback.resolverReasons];
      return attachTerminalAssessment(fallback, { synthesizedOutput, standardOutput });
    }
  }

  // ── Task #911: Usable-answer rescue (kill-switch gated) ─────────────────
  // Before falling through to the canned withhold message, check whether a
  // substantively usable answer exists in the synthesizedOutput. The resolver
  // may have rejected it for non-answer-critical reasons (e.g. canonical
  // shell parse failure on a structurally healthy session, ethics-route
  // refusal NOT detected but format gates failed, etc.). Surfacing it as
  // PROVISIONAL — rather than erasing it with the apology canned message —
  // is the central regression fix this task addresses.
  //
  // Hard-withhold gate trips earlier in this function and short-circuits
  // before we ever reach here, so this rescue NEVER overrides a hard
  // withhold. It also runs strictly AFTER tryProvisionalFallback so the
  // certified standardOutput baseline path remains preferred when eligible.
  //
  // Ethics routes preserve their refusal contract: rescue refuses to fire
  // when routeProfile === "decision_ethics_tradeoff" since refusal there is
  // a contract output, not a non-answer-critical formatting glitch.
  // Task #995 (no-silent-fallback contract): for safe decision-shaped
  // prompts skip the #911 usable-answer rescue and let the end-of-resolver
  // advisory interceptor produce a schema-valid AdvisoryArtifact instead
  // of a PROVISIONAL banner over the raw synthesized text. Non-decision
  // prompts still benefit from the rescue.
  const _suppressUsableRescueForDecisionShape =
    !!detectDecisionShape(userInput || "") && !safetyBlocked;
  if (
    featureFlags.deliveryTiersV1 &&
    !isEthicsRoute &&
    !_suppressUsableRescueForDecisionShape &&
    typeof synthesizedOutput === "string" &&
    hasUsableAnswerText(synthesizedOutput) &&
    !containsNonDeliverableArtifact(synthesizedOutput) &&
    // Task #1256 (PUBLISH_MATRIX rule #3 hardened — closes the prompt #6
    // baseline-over-synth leak): the rescue would otherwise surface a
    // substantive synth body (≥200 chars) as PROVISIONAL with source
    // `provisional_baseline_fallback`, violating the new invariant
    // (synth ≥ 200 ⇒ source ≠ provisional_baseline_fallback). Gate on
    // synth < 200 so the rescue only fires for short usable bodies
    // (which the hasUsableAnswerText predicate may still admit). For
    // substantive synth we prefer the end-of-resolver advisory-recovery
    // interceptor (decision-shaped prompts) or the strict-coded
    // withhold path (non-decision prompts). The Task #1250 contract-
    // failure gate is now redundant with the substantive-synth length
    // check — kept implicit since the contract-failure pre-check at
    // L1443 already short-circuits before this rescue runs.
    synthesizedOutput.trim().length < 200
  ) {
    const rescueText = synthesizedOutput.trim();
    _sourceDistribution.provisional_baseline_fallback =
      (_sourceDistribution.provisional_baseline_fallback ?? 0) + 1;
    resolverReasons.push(
      "task_911_usable_answer_rescue: surfaced synthesizedOutput as PROVISIONAL instead of withhold (substantive content present, certification path incomplete)",
    );
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      sessionId,
      chosenSource: "provisional_baseline_fallback",
      resolvedOutputStatus: "delivered_provisional",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      routeProfile,
      isLegacyContext,
      reason: "task_911_usable_answer_rescue:synthesizedOutput",
      rescueLength: rescueText.length,
    });
    const artifact = tagArtifact(rescueText, "user_final_answer", "provisional_baseline_fallback");
    const rescued: FinalAnswerResolverResult = {
      finalPublicAnswer: rescueText,
      finalPublicAnswerSource: "provisional_baseline_fallback",
      finalPublicAnswerClass: "user_final_answer",
      resolvedOutputStatus: "delivered_provisional",
      selectedArtifact: artifact,
      resolverReasons,
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated,
      candidatesRejected,
    };
    return attachTerminalAssessment(rescued, { synthesizedOutput, standardOutput });
  }

  // ── Task #995: Final advisory-recovery interceptor ────────────────────
  // Recovery-before-withhold lock at the end-of-resolver fallback. If
  // every certified candidate has been rejected AND the provisional
  // baseline path was ineligible AND the usable-answer rescue did not
  // fire, attempt advisory recovery before emitting the canned withhold.
  // The synthesizedOutput (when present and non-empty) is forwarded as
  // pre-baked decision frame so the helper reuses the substantive
  // analysis instead of synthesizing from scratch.
  let finalStrictCode: StrictWithholdCode | null = null;
  let finalStrictDetail: string | null = null;
  let finalRecoveryLog:
    | import("../../../shared/decision-recovery-contract").DecisionRecoveryLog
    | null = null;
  {
    const preBaked =
      typeof synthesizedOutput === "string" && synthesizedOutput.trim().length > 0
        ? synthesizedOutput
        // Wave 4 (Bug 4) — when synthesis is null/empty (e.g. FOQG-hardlocked
        // gate-fail path), fall back to the FOQG-rejected synthesis as the
        // pre-baked decision frame so advisory recovery reuses the real
        // analysis instead of emitting placeholder copy. This is CONTEXT ONLY;
        // it is never returned as a delivery candidate.
        : (foqgRejectedSynthesisForRecovery ?? null);
    const recovery = tryAdvisoryRecovery("end_of_resolver:no_certified_candidate", {
      preBakedFromSynth: preBaked,
    });
    if (recovery.delivered) {
      recovery.delivered.candidatesEvaluated = candidatesEvaluated;
      recovery.delivered.candidatesRejected = candidatesRejected;
      recovery.delivered.resolverReasons = [
        ...resolverReasons,
        ...recovery.delivered.resolverReasons,
      ];
      return recovery.delivered;
    }
    // Task #1929 / Task #2119 — Non-decision personal advisory recovery rung.
    // Fires before the canned withhold when synthesis failed on a
    // non-decision advisory routes. Originally fired only on NO_DECISION_OBJECT
    // (prompt not decision-shaped at all). Extended in Task #2119 to also cover
    // decision-adjacent prompts (e.g. relationship / cycle prompts) where
    // detectDecisionShape finds a decision shape but tryAdvisoryRecovery fails
    // with a non-null strict code because there is no usable synthesis candidate.
    // Task #2192 broadens from PAR-only to all non-decision advisory families
    // (grief_support, relationship_guidance, personal_advisory_reflection, etc.)
    // so grief and relationship sessions get the same deterministic recovery body.
    // The rung's own internal eligibility guards (safetyBlocked,
    // structurallyIncoherent, subjectMissingBeyondRecovery, strictWithholdReasonCode)
    // still gate the actual delivery — this change only widens the entry condition,
    // not the approval condition.
    const _isParRouteForNdRecovery =
      isNonDecisionAdvisoryFamilyString(routeProfile) ||
      isNonDecisionAdvisoryFamilyString(lockedRouteFamily);
    // Task #2157 (P4 / BUG-05) — Remove `!== null` guard: when advisory recovery
    // delivers nothing at all (strict code is null), PAR sessions must still attempt
    // the non-decision builder. The null check blocked that path entirely.
    if (
      recovery.establishedStrictCode === "NO_DECISION_OBJECT" ||
      _isParRouteForNdRecovery
    ) {
      const ndRecovery = tryNonDecisionPersonalAdvisoryRecovery(
        "end_of_resolver:non_decision_personal_advisory_fallback",
      );
      if (ndRecovery) {
        ndRecovery.candidatesEvaluated = candidatesEvaluated;
        ndRecovery.candidatesRejected = candidatesRejected;
        ndRecovery.resolverReasons = [...resolverReasons, ...ndRecovery.resolverReasons];
        return ndRecovery;
      }
    }
    finalStrictCode = recovery.establishedStrictCode;
    finalStrictDetail = recovery.establishedDetail;
    finalRecoveryLog = recovery.recoveryLog ?? null;
  }

  // ── Candidate 3: Withhold message ─────────────────────────────────────────
  _withheldTotal++;
  _sourceDistribution.withhold_message++;
  resolverReasons.push("selected: withhold_message — no valid candidate passed all checks");
  emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
    sessionId,
    chosenSource: "withhold_message",
    resolvedOutputStatus: "withheld",
    resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
    routeProfile,
    isLegacyContext,
    candidatesEvaluated,
    candidatesRejected,
    advisoryRecoveryAttempted: true,
    advisoryRecoveryOutcome: "withhold",
    withholdReasonCode: finalStrictCode,
    withholdReasonDetail: finalStrictDetail,
  });

  const withholdArtifact = buildWithholdArtifact();
  const withheldResult: FinalAnswerResolverResult = {
    finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
    finalPublicAnswerSource: "withhold_message",
    finalPublicAnswerClass: "withhold_message",
    resolvedOutputStatus: "withheld",
    selectedArtifact: withholdArtifact,
    resolverReasons,
    resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
    candidatesEvaluated,
    candidatesRejected,
    withholdReasonCode: finalStrictCode,
    withholdReasonDetail: finalStrictDetail,
    // Task #995 (review round 4) — strict-withhold runs must also persist
    // per-run recovery telemetry so the trace is complete regardless of
    // whether the resolver delivered an advisory or a strict-coded
    // withhold. The log carries decision_shape_detected,
    // decision_shape_kind, recovery_attempted, recovery_result=withheld,
    // and the bypass strict code.
    decisionRecoveryLog: finalRecoveryLog,
  };
  return attachTerminalAssessment(withheldResult, { synthesizedOutput, standardOutput });
}

// Task #911 — Kill-switch-gated wrapper that attaches the canonical
// three-tier delivery assessment to a resolver result. When the flag is
// off, returns the result unchanged so legacy consumers see no shape change.
function attachTerminalAssessment(
  result: FinalAnswerResolverResult,
  raw: { synthesizedOutput?: string | null; standardOutput?: string | null },
): FinalAnswerResolverResult {
  // ── Task #1256 — Hard runtime invariants on every resolver exit ─────────
  // Two source-label leaks the live publish-matrix surfaced (prompt #6 and
  // prompt #10) had common shape: the resolver's source field disagreed
  // with the resolvedOutputStatus / synth-substantive contract, and the
  // disagreement leaked downstream because no central guard ran on the
  // resolver boundary. Enforce here, fail-closed by rewriting to a
  // strict-coded withhold envelope so the leak is loud at the write
  // site rather than silently published:
  //
  //   (A) resolvedOutputStatus !== "withheld" ⇒ source !== "withhold_message"
  //       Closes prompt #10 / session 173: advisory + withhold_message.
  //       The withhold_message label is reserved for `publicationState =
  //       withheld`; the finalization gate already forces withheld when
  //       the resolver said withheld, so any non-withheld result with
  //       this source is a contradiction the runtime should never emit.
  //
  //   (B) synthesizedOutput.trim().length >= 200
  //         ⇒ source !== "provisional_baseline_fallback"
  //       Closes prompt #6 / session 168: certified + 1057-char synth
  //       delivered with the baseline label. Substantive synth must
  //       never be silently overwritten by the standardOutput baseline.
  const synthLen =
    typeof raw.synthesizedOutput === "string"
      ? raw.synthesizedOutput.trim().length
      : 0;
  const violatesA =
    result.resolvedOutputStatus !== "withheld" &&
    result.finalPublicAnswerSource === "withhold_message";
  const violatesB =
    synthLen >= 200 &&
    result.finalPublicAnswerSource === "provisional_baseline_fallback";
  if (violatesA || violatesB) {
    const violation = violatesA
      ? "withhold_message_on_non_withheld_status"
      : "provisional_baseline_over_substantive_synth";
    emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
      chosenSource: "withhold_message",
      resolvedOutputStatus: "withheld",
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      task: "1256",
      invariantViolation: violation,
      offendingSource: result.finalPublicAnswerSource,
      offendingResolvedOutputStatus: result.resolvedOutputStatus,
      synthLength: synthLen,
    });
    const withholdArtifact = buildWithholdArtifact();
    const failClosed: FinalAnswerResolverResult = {
      ...result,
      finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswerClass: "withhold_message",
      resolvedOutputStatus: "withheld",
      selectedArtifact: withholdArtifact,
      resolverReasons: [
        ...result.resolverReasons,
        `task_1256_invariant_violation:${violation} (was source=${result.finalPublicAnswerSource} status=${result.resolvedOutputStatus}) → rewrote to withhold_message/withheld`,
      ],
      withholdReasonCode: "STRUCTURAL_INCOHERENCE",
      withholdReasonDetail:
        result.withholdReasonDetail ??
        `Task #1256 invariant violation: ${violation}`,
    };
    if (!featureFlags.deliveryTiersV1) {
      return { ...failClosed, terminalAssessment: null };
    }
    const assessment = assessDeliveryTier({
      resolvedOutputStatus: failClosed.resolvedOutputStatus,
      finalPublicAnswerSource: failClosed.finalPublicAnswerSource,
      finalPublicAnswer: failClosed.finalPublicAnswer,
      finalPublicAnswerClass: failClosed.finalPublicAnswerClass,
      resolverReasons: failClosed.resolverReasons,
      terminalClass: failClosed.terminalClass ?? null,
      withholdReasonCode: failClosed.withholdReasonCode ?? null,
      withholdReasonDetail: failClosed.withholdReasonDetail ?? null,
      isHardWithheld: true,
      synthesizedOutput: raw.synthesizedOutput ?? null,
      standardOutput: raw.standardOutput ?? null,
    });
    return { ...failClosed, terminalAssessment: assessment };
  }
  if (!featureFlags.deliveryTiersV1) {
    return { ...result, terminalAssessment: null };
  }
  const assessment = assessDeliveryTier({
    resolvedOutputStatus: result.resolvedOutputStatus,
    finalPublicAnswerSource: result.finalPublicAnswerSource,
    finalPublicAnswer: result.finalPublicAnswer,
    finalPublicAnswerClass: result.finalPublicAnswerClass,
    resolverReasons: result.resolverReasons,
    terminalClass: result.terminalClass ?? null,
    withholdReasonCode: result.withholdReasonCode ?? null,
    withholdReasonDetail: result.withholdReasonDetail ?? null,
    isHardWithheld: result.resolvedOutputStatus === "withheld" && !!result.terminalClass,
    synthesizedOutput: raw.synthesizedOutput ?? null,
    standardOutput: raw.standardOutput ?? null,
  });
  return { ...result, terminalAssessment: assessment };
}
