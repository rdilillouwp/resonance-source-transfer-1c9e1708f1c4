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
import {
  tagArtifact,
  buildWithholdArtifact,
  isDeliverableArtifact,
  PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
  type TaggedArtifact,
} from "./ades-containment";
import { getHardWithholdState } from "./hard-withhold-utils";
import { REFUSAL_PATTERNS } from "../../../shared/refusal-patterns";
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
  | "validated_public_decision_output"
  | "provisional_baseline_fallback"
  | "withhold_message";

export type ResolvedOutputStatus =
  | "delivered"
  | "delivered_provisional"
  | "withheld"
  | "failed_structural";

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

function isBaselineEligibleForProvisionalFallback(
  standardOutput: string | null | undefined,
  routeProfile: string | null | undefined,
): boolean {
  if (!standardOutput || typeof standardOutput !== "string") return false;
  const trimmed = standardOutput.trim();
  if (trimmed.length < PROVISIONAL_MIN_LENGTH) return false;
  if (routeProfile === "decision_ethics_tradeoff") return false;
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
  /** Task #911 — canonical three-tier delivery assessment. Populated only
   *  when featureFlags.deliveryTiersV1 is ON; null otherwise so consumers
   *  can detect the flag-off fallback path explicitly. */
  terminalAssessment?: TerminalAssessment | null;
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
function assembleCanonicalShellFromNormalized(o: CanonicalSynthesisOutput): string {
  const confidencePct = Math.round(o.confidence * 100);
  const blocks = [
    `<!-- BLOCK_CORE_READ -->`,
    `BOTTOM LINE: ${o.decision}`,
    ``,
    `WHAT MATTERS MOST: ${o.reasoning}`,
    ``,
    `WHERE THIS GETS UNSTABLE: ${o.primary_risk}`,
    ``,
    `WHEN THE ANSWER CHANGES: ${o.reversal_condition}`,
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
function containsNonDeliverableArtifact(text: string): string | null {
  if (text.includes(ADES_HARD_FAIL_SENTINEL)) return "ades_hard_fail_sentinel";
  const trimmed = text.trim();
  if (trimmed === LOCKED_FAILURE_RESPONSE.trim()) return "locked_failure_response_exact";
  if (trimmed.startsWith("We couldn't produce a verified decision for this input.")) return "locked_failure_response_prefix";
  if (ADES_CONTAMINATION_RE.test(text)) return "ades_contamination";
  return null;
}

// Emit a structured log event for resolver decisions.
function emitResolverEvent(
  event: "FINAL_PUBLIC_ANSWER_RESOLVED" | "FINAL_PUBLIC_ANSWER_CANDIDATE_REJECTED",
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
  withhold_message: 0,
};
// admin_user_output_mismatch_total: invariant counter — must always remain 0.
// Incremented only on verified mismatch; any nonzero value is a critical alert.
const _adminOutputMismatchTotal = 0;

export function getFinalAnswerMetrics(): Record<string, unknown> {
  return {
    final_answer_leak_detected_total: _leakDetectedTotal,
    final_answer_refusal_rejected_total: _refusalRejectedTotal,
    final_answer_withheld_total: _withheldTotal,
    final_answer_source_distribution: { ..._sourceDistribution },
    admin_user_output_mismatch_total: _adminOutputMismatchTotal,
  };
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
  isLegacyContext?: boolean;
  integrityScore?: number | null;
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
}

export function resolveFinalPublicAnswer(
  params: ResolveFinalPublicAnswerParams,
): FinalAnswerResolverResult {
  const {
    sessionId,
    synthesizedOutput,
    publicDecisionOutput,
    standardOutput,
    userInput = "",
    routeProfile,
    isLegacyContext = false,
    integrityScore,
    passedPhaseCount,
    totalRoutePhases,
  } = params;

  // Task #825 — provisional baseline fallback helper. Returns a delivered
  // result when eligible; null otherwise.
  function tryProvisionalFallback(reason: string): FinalAnswerResolverResult | null {
    if (!isBaselineEligibleForProvisionalFallback(standardOutput, routeProfile)) return null;
    const baselineText = (standardOutput as string).trim();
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
      // Task #825 — Hard-withhold precedence is preserved. The provisional
      // baseline fallback is INTENTIONALLY NOT invoked here: when the
      // hard-withhold gate fires (FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE),
      // the system has decided to withhold and that decision must not be
      // bypassed by delivering uncertified baseline content. The fallback only
      // runs at end-of-resolver below, after the hard-withhold gate has been
      // cleared and only when the candidate-evaluation loop has rejected
      // every certified candidate for non-policy reasons (e.g. canonical
      // shell parse failure on a structurally healthy session).
      _withheldTotal++;
      _sourceDistribution.withhold_message++;
      emitResolverEvent("FINAL_PUBLIC_ANSWER_RESOLVED", {
        sessionId,
        chosenSource: "withhold_message",
        resolvedOutputStatus: "withheld",
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        routeProfile,
        isLegacyContext,
        terminalClass: hardGateState.terminalClass,
        integrityScore,
        withholdReasonCode: hardGateState.reasonCode,
        withholdReasonDetail: hardGateState.reasonDetail,
      });
      const withholdArtifact = buildWithholdArtifact();
      const hardWithheldResult: FinalAnswerResolverResult = {
        finalPublicAnswer: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
        finalPublicAnswerSource: "withhold_message",
        finalPublicAnswerClass: "withhold_message",
        resolvedOutputStatus: "withheld",
        selectedArtifact: withholdArtifact,
        resolverReasons: [`${hardGateState.terminalClass}: ${hardGateState.reasonDetail}`],
        resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
        candidatesEvaluated: 0,
        candidatesRejected: 0,
        terminalClass: hardGateState.terminalClass,
        withholdReasonCode: hardGateState.reasonCode,
        withholdReasonDetail: hardGateState.reasonDetail,
      };
      return attachTerminalAssessment(hardWithheldResult, { synthesizedOutput, standardOutput });
    }
  }

  const resolverReasons: string[] = [];
  const isEthicsRoute = routeProfile === "decision_ethics_tradeoff";
  let candidatesEvaluated = 0;
  let candidatesRejected = 0;

  // Helper: build a successful return for a delivered candidate.
  function returnDelivered(
    text: string,
    source: FinalPublicAnswerSource,
    candidateLabel: string,
  ): FinalAnswerResolverResult {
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
    const artifact = tagArtifact(text, "user_final_answer", source);
    const delivered: FinalAnswerResolverResult = {
      finalPublicAnswer: text,
      finalPublicAnswerSource: source,
      finalPublicAnswerClass: "user_final_answer",
      resolvedOutputStatus: "delivered",
      selectedArtifact: artifact,
      resolverReasons,
      resolverVersion: FINAL_ANSWER_RESOLVER_VERSION,
      candidatesEvaluated,
      candidatesRejected,
    };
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
      const safeToDisplay = synth.length >= 30 && !/^(undefined|null|\[object Object\])$/i.test(synth);
      if (!safeToDisplay) {
        rejectCandidate("synthesizedOutput", "too short or structurally invalid");
      } else {
        const shellParse = parseCanonicalShellLocal(synth);
        if (!shellParse.valid) {
          rejectCandidate("synthesizedOutput", `canonical shell parse failed: ${shellParse.reason}`);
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
            return returnDelivered(synth, "canonical_synthesized_output", "canonical shell valid, safe to display");
          }
        } else {
          return returnDelivered(synth, "canonical_synthesized_output", "canonical shell valid, safe to display");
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
            return returnDelivered(pdo, "validated_public_decision_output", "locked format + gate check passed");
          } else {
            rejectCandidate("publicDecisionOutput", `locked format or gate check failed (format=${formatCheck.valid}, gates=${gateCheck.passed})`);
          }
        } catch {
          rejectCandidate("publicDecisionOutput", "gate check threw exception");
        }
      }
    } else {
      try {
        const formatCheck = validateLockedFormat(pdo);
        const gateCheck = runLockedOutputGates(pdo, userInput);
        if (formatCheck.valid && gateCheck.passed) {
          return returnDelivered(pdo, "validated_public_decision_output", "locked format + gate check passed");
        } else {
          rejectCandidate("publicDecisionOutput", `locked format or gate check failed (format=${formatCheck.valid}, gates=${gateCheck.passed})`);
        }
      } catch {
        rejectCandidate("publicDecisionOutput", "gate check threw exception");
      }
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
      candidatesEvaluated++;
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
            const assembled = assembleCanonicalShellFromNormalized(co);
            return returnDelivered(assembled, "canonical_synthesized_output", "synthesis normalization recovery (Task #910) — structured field validation + ADES + refusal checks passed");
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
  if (
    featureFlags.deliveryTiersV1 &&
    !isEthicsRoute &&
    typeof synthesizedOutput === "string" &&
    hasUsableAnswerText(synthesizedOutput) &&
    !containsNonDeliverableArtifact(synthesizedOutput)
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
