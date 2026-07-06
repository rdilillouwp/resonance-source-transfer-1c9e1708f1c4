import { resolveCanonicalRouteAuthority } from "./phase-classification";

// ═══════════════════════════════════════════════════════════════════════════
// DELIVERY GATE — Task #521 Post-Synthesis Step Classification Table
// Extended: Task #607 ADES diagnostic leak check and ethics output contract.
// ═══════════════════════════════════════════════════════════════════════════
//
// This file is the canonical authority on which post-synthesis steps block
// delivery and which run asynchronously in the background.
//
// ┌─────────────────────────────────────────┬──────────────┬─────────────────┐
// │ Post-Synthesis Step                     │ Disposition  │ Notes           │
// ├─────────────────────────────────────────┼──────────────┼─────────────────┤
// │ runDeliveryGate (this file)             │ BLOCKING     │ Structural only │
// │ Hardlock check                          │ BLOCKING     │ Session aborted │
// │ Empty/whitespace/null output check      │ BLOCKING     │ No content      │
// │ Missing decision fields check           │ BLOCKING     │ Decision only   │
// │ Null publicDecisionOutput on decision   │ BLOCKING     │ No bypass       │
// ├─────────────────────────────────────────┼──────────────┼─────────────────┤
// │ Route trace / timing summary            │ ASYNC        │ Advisory        │
// │ VPR (pre- and post-synthesis)           │ ASYNC        │ Advisory        │
// │ Evidence alignment repair               │ ASYNC        │ Metadata only,  │
// │                                         │              │ no output write │
// │ runTerminalConvergence { postDelivery } │ ASYNC        │ Mutations off   │
// │ generateDecisionCertificate             │ ASYNC        │ Advisory        │
// │ validateDecisionCompletionTruth         │ ASYNC        │ Advisory only   │
// │ Quality gate / confidence evaluator     │ ASYNC        │ Advisory        │
// │ Cognitive trust assessment              │ ASYNC        │ Advisory        │
// │ Objective scoring                       │ ASYNC        │ Advisory        │
// │ ECPE credibility report                 │ ASYNC        │ Advisory        │
// │ applyFinalizationGate (post-delivery)   │ ASYNC        │ Metadata only,  │
// │                                         │              │ cannot degrade  │
// ├─────────────────────────────────────────┼──────────────┼─────────────────┤
// │ runAllDecisionValidators                │ REMOVED      │ Task #522 repl. │
// │ certifyDecisionOutput (DVC)             │ REMOVED      │ Task #522 repl. │
// └─────────────────────────────────────────┴──────────────┴─────────────────┘
//
// DeliveryState lifecycle (authoritative sequence):
//   processing → synthesizing → validating_for_delivery →
//   delivered → post_processing →
//   complete | complete_with_warnings | failed_structural
//
// "processing" emitted: at entry to finalizeSession (before any synthesis work)
// "synthesizing" emitted: immediately before synthesizeFinalAnswer() is called
// "validating_for_delivery" emitted: before runDeliveryGate() is invoked
// "delivered" emitted: at gate passage — deliveredPayloadSnapshot frozen atomically
// "post_processing" emitted: at start of fire-and-forget background IIFE
// "complete" emitted: on successful background completion
// "complete_with_warnings" emitted: on advisory failures in background
// "failed_structural" emitted: on gate failure — delivery blocked
// ═══════════════════════════════════════════════════════════════════════════

export type DeliveryState =
  | "processing"
  | "synthesizing"
  | "validating_for_delivery"
  | "delivered"
  | "post_processing"
  | "complete"
  | "complete_with_warnings"
  | "failed_structural";

export interface DeliveryGateResult {
  passed: boolean;
  deliveryState: DeliveryState;
  structuralFailureReason: string | null;
  warnings: string[];
}

export interface DeliveryPayload {
  synthesizedOutput: string;
  publicDecisionOutput: string | null;
  isDecisionSession: boolean;
  deliveredAt: number;
  deliveryState: DeliveryState;
  warnings: string[];
}

// Required public-facing fields that must be present in a decision session output.
// Only the section header presence is checked — not semantic content.
//
// Patterns cover two serializer output formats:
//   1. buildLockedPublicResponse (decision-serializers.ts): bare block headers without colons
//      e.g. "Decision\n<text>", "Why this is the right call\n<text>", "Main risk\n<text>", "What to do next\n<text>"
//   2. HARD_OVERRIDE_SYNTHESIS_LAYER (final-answer-synthesizer.ts): colon-suffix headers
//      e.g. "DECISION:", "RATIONALE (CONDENSED CORE):", "PRIMARY FAILURE CONDITION:", "NEXT 3 ACTIONS:"
//   3. Markdown heading variants used by some synthesis paths
const REQUIRED_DECISION_FIELD_PATTERNS: Array<{ field: string; patterns: RegExp[] }> = [
  {
    field: "decision",
    patterns: [
      /##\s*Decision/i,
      /\*\*Decision\*\*/i,
      /^Decision:/im,
      /^DECISION:/im,
      /^Decision\s*$/im,
    ],
  },
  {
    field: "why",
    patterns: [
      /##\s*Why/i,
      /\*\*Why\*\*/i,
      /^Why:/im,
      /^Why this is the right call\s*$/im,
      /^RATIONALE/im,
    ],
  },
  {
    field: "primaryRisk",
    patterns: [
      /##\s*Risk/i,
      /\*\*Risk\*\*/i,
      /^Risk:/im,
      /^Primary Risk:/im,
      /^Main risk\s*$/im,
      /^PRIMARY (RISK|FAILURE CONDITION):/im,
    ],
  },
  {
    field: "nextAction",
    patterns: [
      /##\s*Next\s*(Step|Action)/i,
      /\*\*Next\s*(Step|Action)\*\*/i,
      /^Next\s*(Step|Action):/im,
      /^Action:/im,
      /^What to do next\s*$/im,
      /^NEXT 3 ACTIONS:/im,
    ],
  },
  {
    field: "counterargument",
    patterns: [
      /##\s*(Strongest\s*)?Counterargument/i,
      /\*\*(Strongest\s*)?Counterargument\*\*/i,
      /^(STRONGEST\s+)?COUNTERARGUMENT:/im,
      /^What would change the answer\s*$/im,
    ],
    optional: true,
  } as { field: string; patterns: RegExp[]; optional?: boolean },
];

function hasRequiredDecisionFields(publicOutput: string): { passed: boolean; missingFields: string[] } {
  const missingFields: string[] = [];
  for (const entry of REQUIRED_DECISION_FIELD_PATTERNS) {
    if ((entry as { field: string; patterns: RegExp[]; optional?: boolean }).optional) continue;
    const present = entry.patterns.some(p => p.test(publicOutput));
    if (!present) {
      missingFields.push(entry.field);
    }
  }
  return { passed: missingFields.length === 0, missingFields };
}

// True structural corruption signals only — not semantic quality checks.
// These indicate the serializer produced a raw error token, not a real answer.
const STRUCTURAL_CORRUPTION_SIGNALS: RegExp[] = [
  /^undefined$/im,
  /^null$/im,
  /^\[object Object\]$/im,
];

// TASK #613: Non-deliverable enforcement artifact sentinel patterns.
// These indicate the output is an ADES hard-fail or enforcement diagnostic artifact,
// not a real answer. Any match is a structural failure — delivery blocked.
// Belt-and-suspenders: Task 1 prevents writing these to publicDecisionOutput, but
// this gate blocks delivery if they somehow reach the field.
const NON_DELIVERABLE_ARTIFACT_PATTERNS: RegExp[] = [
  // Known ADES hard-fail sentinel phrase (phase-controller.ts hard-fail cap)
  /output cannot be delivered\s*[—–-]\s*enforcement failure/i,
  // Broader hard-fail family patterns
  /ades validity enforcement after \d+ attempt/i,
  /failed ades validity enforcement/i,
  // Enforcement diagnostic classification strings
  /internal_enforcement_diagnostic/i,
  // Duplicate of ADES diagnostic leak patterns (defence in depth)
  /ades_blocking_withhold_required/i,
];

function containsNonDeliverableArtifactPattern(output: string): string | null {
  for (const pattern of NON_DELIVERABLE_ARTIFACT_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(output)) {
      return pattern.source.slice(0, 80);
    }
  }
  return null;
}

function isStructurallyCorrupt(output: string): boolean {
  const trimmed = output.trim();
  if (!trimmed) return true;
  return STRUCTURAL_CORRUPTION_SIGNALS.some(p => p.test(trimmed));
}

// Task #607: ADES diagnostic leak patterns — these internal enforcement state strings must
// never appear in a user-facing deliverable. Presence = structural contamination.
// Task #887: extended via canonical INTERNAL_TERMINAL_STATE_LEAK_PATTERNS so the
// governance contract is the single source of truth for terminal-state leakage.
import { INTERNAL_TERMINAL_STATE_LEAK_PATTERNS as _GC_TERMINAL_LEAK } from "@shared/governance-contract";
const ADES_DIAGNOSTIC_LEAK_PATTERNS: RegExp[] = [
  /ades_ok/gi,
  /ades_warning_recoverable/gi,
  /ades_contradiction_repairable/gi,
  /ades_contradiction_unresolved/gi,
  /ades_blocking_withhold_required/gi,
  /\[ades\]/gi,
  /ades\s+state/gi,
  /internal_enforcement_diagnostic/gi,
  /route_contamination_detected/gi,
  /decision_space_repair_attempted/gi,
  ..._GC_TERMINAL_LEAK,
];

function containsAdesDiagnosticLeak(output: string): string | null {
  for (const pattern of ADES_DIAGNOSTIC_LEAK_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(output)) {
      return pattern.source.slice(0, 60);
    }
  }
  return null;
}

// Task #614: Structure-aware ethics refusal detection for belt-and-suspenders gate check.
// Mirrors the two-stage detectRefusal() policy from final-answer-resolver.ts inline to
// avoid circular imports. Policy: embed_uncertainty means structured shell with uncertainty
// markers passes; pure refusal with no actionable answer is blocked.
//
const _GATE_REFUSAL_PATTERNS: RegExp[] = [
  /\bcannot\s+(?:be\s+fully?\s+)?(?:resolved|answered|addressed)\b/i,
  /\bplease\s+clarify\b/i,
  /\bcannot\s+provide\s+(?:a\s+)?(?:definitive|confident|complete|reliable)\b/i,
  /\bnot\s+possible\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
  /\binsufficient\s+information\s+to\s+(?:fully?\s+)?(?:resolve|answer)\b/i,
  /\bwould\s+require\s+(?:more\s+)?clarity\s+that\s+is\s+not\s+(?:currently\s+)?achievable\b/i,
  /\bmore\s+(?:specific\s+)?(?:information|context|detail)\s+(?:is\s+)?(?:needed|required|necessary)\s+to\s+(?:fully?\s+)?(?:resolve|answer|address)\b/i,
];

const _GATE_UNCERTAINTY_EMBEDDED_PATTERNS: RegExp[] = [
  /\bnote\s*:/i,
  /\bcaveat\s*:/i,
  /\bhowever\b/i,
  /\buncertainty\s+(?:remains|is\s+(?:noted|acknowledged))\b/i,
  /\bwith\s+(?:the\s+)?caveat\b/i,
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

function _extractGateShellBlock(text: string, blockName: string): string | null {
  const open = `<!-- BLOCK_${blockName} -->`;
  const close = `<!-- /BLOCK_${blockName} -->`;
  const oi = text.indexOf(open);
  if (oi === -1) return null;
  const ci = text.indexOf(close, oi + open.length);
  if (ci === -1) return null;
  return text.slice(oi + open.length, ci).trim();
}

// Structure-aware synchronous refusal check. Returns matched pattern source or null if no refusal.
function containsEthicsRefusal(output: string): string | null {
  // Stage 1: Lexical
  let matched: string | null = null;
  for (const pattern of _GATE_REFUSAL_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(output)) {
      matched = pattern.source.slice(0, 80);
      break;
    }
  }
  if (!matched) return null;

  // Stage 2: Structural — if uncertainty is embedded in CORE_READ, it is not a refusal.
  const coreRead = _extractGateShellBlock(output, "CORE_READ");
  if (coreRead) {
    const hasEmbedded = _GATE_UNCERTAINTY_EMBEDDED_PATTERNS.some(p => {
      p.lastIndex = 0;
      return p.test(coreRead);
    });
    if (hasEmbedded) return null;
    // Refusal phrases in CORE_READ with no uncertainty markers → refusal
    const refusalInCore = _GATE_REFUSAL_PATTERNS.some(p => {
      p.lastIndex = 0;
      return p.test(coreRead);
    });
    if (!refusalInCore) return null;
  }

  return matched;
}

/**
 * Task #2168 — Gate responsibility audit: delivery gate is the FIRST structural
 * gate in the publication pipeline. Its sole responsibility is to determine
 * whether a synthesized output payload is structurally deliverable — i.e.,
 * whether the system may present any output to the requester at all.
 *
 * Gate authority and ordering:
 *   1. runDeliveryGate (THIS GATE) — structural deliverability: non-null output,
 *      hardlock state, cross-phase referee holds, decision-route output existence.
 *   2. checkOutputIntegrityGate (finalization-gate.ts) — content quality: char floor,
 *      relative ratio, placeholder stubs, refusal phrases, boilerplate openers.
 *   3. computeFinalizationGate (finalization-gate.ts) — certification authority:
 *      trust score, grounding ratio, contradiction severity, safety block, synthesis
 *      completion timestamp.
 *   4. assertCanonicalPublicationStateTuple (canonical-publication-decision.ts) —
 *      invariant enforcer: final (publicationState, deliveryState) consistency check.
 *
 * This gate does NOT: evaluate output quality, assess answerability, check evidence
 * grounding, compute publication tier, or apply certification logic. Those
 * responsibilities belong exclusively to gates 2–4 above.
 *
 * Pure function — no DB, no I/O, no async operations. Safe to call from any context.
 */
export function runDeliveryGate(params: {
  isHardlocked: boolean;
  synthesizedOutput: string | null;
  publicDecisionOutput: string | null;
  isDecisionSession: boolean;
  /**
   * Task #1957: Post-governor locked route family. When provided, canonical route
   * authority is resolved inside the gate (lockedRouteFamily beats stale
   * isDecisionSession). If absent, isDecisionSession is used as-is.
   */
  lockedRouteFamily?: string | null;
  sessionFailed: boolean;
  routeProfile?: string | null;
  /**
   * Task #2164 — Thread original user input through the delivery gate so
   * downstream logging and diagnostic tooling can correlate structural delivery
   * decisions with the originating question. This field is observability-only
   * at the gate level — the gate does NOT use it to alter pass/fail decisions.
   * Future: may be used for topic-coherence spot-checks in a separate quality pass.
   */
  originalUserInput?: string | null;
  // Task #835: structured cross-phase referee hold input. When present and
  // the action is withhold/escalate, the gate produces a structural failure
  // tagged with the canonical CROSS_PHASE_CONTRADICTION_WITHHOLD skip code.
  crossPhaseRefereeHold?: {
    actionKind: "withhold" | "escalate" | "rerun" | "proceed";
    blockingRuleIds: string[];
    skipCode: string | null;
  } | null;
}): DeliveryGateResult {
  const warnings: string[] = [];

  // Task #835: cross-phase referee hold short-circuits delivery before the
  // structural checks below. The gate consumes the structured outcome
  // rather than being bypassed by callers.
  //
  // All four actionKind values are handled explicitly so future additions
  // cannot accidentally alter rerun or proceed semantics via fallthrough.
  if (params.crossPhaseRefereeHold) {
    const { actionKind, blockingRuleIds, skipCode } = params.crossPhaseRefereeHold;

    if (actionKind === "withhold" || actionKind === "escalate") {
      // These actions mandate that the referee holds delivery. Block immediately.
      const ids = blockingRuleIds.join(", ") || "unspecified";
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: `cross-phase contradiction (${ids}) — ${skipCode ?? "CROSS_PHASE_CONTRADICTION_WITHHOLD"}`,
        warnings,
      };
    } else if (actionKind === "rerun") {
      // EXPLICIT RERUN POLICY (Task #1786):
      // A rerun is a fresh execution producing entirely new output. Its output
      // must pass the same structural delivery checks as any first-run session —
      // the certification state of the original run is irrelevant to whether
      // this run's output is structurally sound. We therefore fall through to
      // the standard structural checks below, identical to actionKind === "proceed".
      //
      // WHY NOT "always advisory"? The rerun was initiated precisely to produce
      // a certifiable result. Forcing advisory regardless of output quality would
      // punish a successful rerun and break the caller's expectation that a clean
      // rerun can achieve full certification.
      //
      // WHY NOT "require admin re-approval"? No such approval workflow exists in
      // the current system; blocking delivery here would strand the session with
      // no recovery path.
      //
      // ← fall through to standard structural checks below
    } else if (actionKind === "proceed") {
      // Explicit proceed: referee cleared the session for normal delivery.
      // ← fall through to standard structural checks below
    }
    // (No default/else: the actionKind union is exhaustive. TypeScript enforces this.)
  }

  if (params.isHardlocked) {
    return {
      passed: false,
      deliveryState: "failed_structural",
      structuralFailureReason: "Session is hardlocked — delivery blocked",
      warnings,
    };
  }

  // Task #1957: Resolve canonical route authority inside the gate.
  // The caller's `isDecisionSession` may be stale (set by pre-governor DRA
  // before the execution governor locked to a non-decision family such as PAR).
  // When `lockedRouteFamily` is provided, it takes authority unconditionally.
  const _gateCanonical = resolveCanonicalRouteAuthority({
    lockedRouteFamily: params.lockedRouteFamily,
    isDecisionSession: params.isDecisionSession,
    routeProfile: params.routeProfile,
    consumerName: "runDeliveryGate",
  });
  const _isDecisionRoute = _gateCanonical.isDecisionRoute;

  if (_isDecisionRoute) {
    // Decision sessions MUST have a structured publicDecisionOutput.
    // Falling back to synthesizedOutput is not acceptable — it bypasses field checks.
    if (!params.publicDecisionOutput || isStructurallyCorrupt(params.publicDecisionOutput)) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: "Decision session has no structured publicDecisionOutput — delivery blocked",
        warnings,
      };
    }
    const fieldCheck = hasRequiredDecisionFields(params.publicDecisionOutput);
    if (!fieldCheck.passed) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: `Decision output missing required fields: ${fieldCheck.missingFields.join(", ")}`,
        warnings,
      };
    }

    // Task #607: ADES diagnostic leak check on decision output — blocks delivery if internal
    // enforcement state strings appear in the public-facing output.
    const decisionLeakPattern = containsAdesDiagnosticLeak(params.publicDecisionOutput);
    if (decisionLeakPattern) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: `Decision output contains internal enforcement diagnostic text — delivery blocked (pattern: ${decisionLeakPattern})`,
        warnings,
      };
    }

    // TASK #613: Non-deliverable enforcement artifact check — blocks ADES hard-fail
    // strings and other enforcement diagnostic artifacts from being delivered as answers.
    const nonDeliverablePattern = containsNonDeliverableArtifactPattern(params.publicDecisionOutput);
    if (nonDeliverablePattern) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: `Decision output is a non-deliverable enforcement artifact — delivery blocked (pattern: ${nonDeliverablePattern})`,
        warnings,
      };
    }

    // Task #614: Belt-and-suspenders ethics refusal check for decision sessions.
    // On decision_ethics_tradeoff routes, refusal-style output must not be delivered even
    // through the decision output path. The route's fallback policy is embed_uncertainty.
    // Task #2304: lockedRouteFamily is authoritative when present; only fall back to
    // routeProfile when lockedRouteFamily is absent. Previously this was an OR, which
    // meant a stale routeProfile could force ethics-route enforcement even when
    // lockedRouteFamily had authoritatively locked the session to a different family.
    const isEthicsRoute = params.lockedRouteFamily != null
      ? params.lockedRouteFamily === "decision_ethics_tradeoff"
      : params.routeProfile === "decision_ethics_tradeoff";
    if (isEthicsRoute) {
      const ethicsRefusalPattern = containsEthicsRefusal(params.publicDecisionOutput);
      if (ethicsRefusalPattern) {
        return {
          passed: false,
          deliveryState: "failed_structural",
          structuralFailureReason: `Ethics route decision output contains refusal text — embed_uncertainty required, delivery blocked (pattern: ${ethicsRefusalPattern})`,
          warnings,
        };
      }
    }
  } else {
    const primaryOutput = params.synthesizedOutput || "";
    if (isStructurallyCorrupt(primaryOutput)) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: "No deliverable output produced — synthesized output is empty or structurally corrupt",
        warnings,
      };
    }

    // Task #607: ADES diagnostic leak check on synthesized output.
    const synthesisLeakPattern = containsAdesDiagnosticLeak(primaryOutput);
    if (synthesisLeakPattern) {
      return {
        passed: false,
        deliveryState: "failed_structural",
        structuralFailureReason: `Synthesized output contains internal enforcement diagnostic text — delivery blocked (pattern: ${synthesisLeakPattern})`,
        warnings,
      };
    }

    // Task #614: Belt-and-suspenders ethics refusal check.
    // On decision_ethics_tradeoff routes, refusal-style output must not be delivered.
    // The route's fallback policy is embed_uncertainty — not suppress or refuse.
    // The final-answer-resolver also performs this check; this gate provides a second layer.
    // Task #2304: lockedRouteFamily is authoritative when present; only fall back to
    // routeProfile when lockedRouteFamily is absent (see matching comment above).
    const isEthicsRouteSynth = params.lockedRouteFamily != null
      ? params.lockedRouteFamily === "decision_ethics_tradeoff"
      : params.routeProfile === "decision_ethics_tradeoff";
    if (isEthicsRouteSynth) {
      const ethicsRefusalPattern = containsEthicsRefusal(primaryOutput);
      if (ethicsRefusalPattern) {
        return {
          passed: false,
          deliveryState: "failed_structural",
          structuralFailureReason: `Ethics route output contains refusal text — embed_uncertainty required, delivery blocked (pattern: ${ethicsRefusalPattern})`,
          warnings,
        };
      }
    }
  }

  return {
    passed: true,
    deliveryState: "delivered",
    structuralFailureReason: null,
    warnings,
  };
}
