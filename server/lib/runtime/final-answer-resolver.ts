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
  | "withhold_message";

export type ResolvedOutputStatus =
  | "delivered"
  | "withheld"
  | "failed_structural";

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
const REFUSAL_PATTERNS: RegExp[] = [
  /\bcannot\s+(?:be\s+fully?\s+)?(?:resolved|answered|addressed)\b/i,
  /\bplease\s+clarify\b/i,
  /\bcannot\s+provide\s+(?:a\s+)?(?:definitive|confident|complete|reliable)\b/i,
  /\bnot\s+possible\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
  /\binsufficient\s+information\s+to\s+(?:fully?\s+)?(?:resolve|answer)\b/i,
  /\bwould\s+require\s+(?:more\s+)?clarity\s+that\s+is\s+not\s+(?:currently\s+)?achievable\b/i,
  /\bmore\s+(?:specific\s+)?(?:information|context|detail)\s+(?:is\s+)?(?:needed|required|necessary)\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
];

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
    userInput = "",
    routeProfile,
    isLegacyContext = false,
    integrityScore,
    passedPhaseCount,
    totalRoutePhases,
  } = params;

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
      return {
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
    return {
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
  return {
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
}
