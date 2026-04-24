// ═══════════════════════════════════════════════════════════════════════════
// FOUR-LAYER CONTRACT — Task #740
//
// Splits four-layer enforcement into two lifecycle contracts:
//   1. PhaseEntryContract — applied at the lightweight cognitive pre-phase /
//      phase_1 gate. Only enforces what the run can legitimately produce
//      that early (Layer 1 always, Layer 2 for medium+ governor / standard+
//      cognitive). Layers 3 (Consequence Simulation) and 4 (Adversarial
//      Hard Mode) are deferred — their absence at phase entry must NOT
//      hard-fail a run because they are produced by later phases.
//   2. TerminalCertificationContract — applied at synthesis / finalization /
//      delivery certification. Requires all four layers for full certified
//      delivery. Missing layers downgrade certification but do not erase a
//      usable answer (provisional / withheld / failed differentiation is
//      handled by the resolver layer).
//
// Route-family-aware: factual lookup routes can certify with a lighter
// requirement set; deep-reasoning routes (decision/ethics/architecture/
// adversarial/personal-advisory) defer L3/L4 at phase entry but require
// them at terminal certification.
//
// True blocking failures (corrupt payload, contradiction, required-now
// layer absent, terminal contract violated when certification is claimed)
// remain hard-fails and are surfaced through cognitiveBlockers.
// ═══════════════════════════════════════════════════════════════════════════

import type { GovernorTier } from "./execution-governor";
import type { CognitiveTier } from "./cognitive-router";
import type { RouteFamilyId } from "./route-families";

export type FourLayerId =
  | "layer_1_grounding"
  | "layer_2_knowledge_confidence"
  | "layer_3_consequence_simulation"
  | "layer_4_adversarial_hard_mode";

export type LayerExpectation = "required_now" | "advisory_now" | "deferred";

export type LayerStatus =
  | "present"
  | "deferred"
  | "missing_blocking"
  | "missing_advisory";

export interface LayerEvaluation {
  layer: FourLayerId;
  layerLabel: string;
  expectation: LayerExpectation;
  present: boolean;
  status: LayerStatus;
  detail?: string;
}

export interface PhaseEntryContractResult {
  contract: "PHASE_ENTRY";
  routeFamily: RouteFamilyId | "unclassified";
  governorTier: GovernorTier;
  cognitiveTier: CognitiveTier;
  evaluations: LayerEvaluation[];
  blockingFailures: LayerEvaluation[];
  deferred: LayerEvaluation[];
  advisoryMissing: LayerEvaluation[];
  passed: boolean;
}

export interface LayerPresence {
  layer1Present: boolean;
  layer2Present: boolean;
  layer3Present: boolean;
  layer3Failed?: boolean;
  layer4Present: boolean;
  layer4Failed?: boolean;
  layer1Detail?: string;
  layer2Detail?: string;
  layer3Detail?: string;
  layer4Detail?: string;
}

export interface TerminalCertificationContractResult {
  contract: "TERMINAL";
  routeFamily: RouteFamilyId | "unclassified";
  evaluations: LayerEvaluation[];
  missingForCertification: LayerEvaluation[];
  certificationEligible: boolean;
}

const LAYER_LABELS: Record<FourLayerId, string> = {
  layer_1_grounding: "Layer 1 (Grounding & Reality Alignment)",
  layer_2_knowledge_confidence: "Layer 2 (Knowledge Confidence Model)",
  layer_3_consequence_simulation: "Layer 3 (Consequence & Forward Simulation)",
  layer_4_adversarial_hard_mode: "Layer 4 (Adversarial Hard Mode)",
};

interface PhaseEntryProfile {
  layer1: LayerExpectation;
  layer2: LayerExpectation;
  layer3: LayerExpectation;
  layer4: LayerExpectation;
}

// Route-family-aware phase-entry profiles. Layer 3 and Layer 4 are NEVER
// required-now at phase entry — they are downstream cognition products and
// the protocol's own ordering is observe → parse → map → validate → construct.
// Requiring them at phase_1 is a temporal contract mismatch.
function phaseEntryProfileFor(
  routeFamily: RouteFamilyId | "unclassified",
  governorTier: GovernorTier,
  cognitiveTier: CognitiveTier,
): PhaseEntryProfile {
  // Bypass tier (factual lookup / trivial) skips cognitive enrichment entirely.
  if (cognitiveTier === "bypass") {
    return {
      layer1: "advisory_now",
      layer2: "advisory_now",
      layer3: "deferred",
      layer4: "deferred",
    };
  }

  // Lightweight tier intentionally does not produce L3/L4. Treat them as
  // deferred — their absence at this point is not a failure.
  if (cognitiveTier === "lightweight") {
    return {
      layer1: "required_now",
      layer2: governorTier === "MEDIUM" || governorTier === "HIGH" ? "required_now" : "advisory_now",
      layer3: "deferred",
      layer4: "deferred",
    };
  }

  // Standard / full tiers produce all four, but L3/L4 are still considered
  // downstream cognition products that must be allowed to run. Their absence
  // at phase entry is treated as deferred so the engine can produce them.
  // Route family does not change this temporal answer — every deep route
  // family produces L3/L4 later.
  switch (routeFamily) {
    case "research_analysis_evidence":
    case "symbolic_creative_platform":
      return {
        layer1: "required_now",
        layer2: "advisory_now",
        layer3: "deferred",
        layer4: "deferred",
      };
    case "decision_ethics_tradeoff":
    case "diagnostic_software_architecture":
    case "personal_advisory_reflection":
    default:
      return {
        layer1: "required_now",
        layer2: "required_now",
        layer3: "deferred",
        layer4: "deferred",
      };
  }
}

function evaluateLayer(
  layer: FourLayerId,
  expectation: LayerExpectation,
  present: boolean,
  detail?: string,
): LayerEvaluation {
  let status: LayerStatus;
  if (present) {
    status = "present";
  } else if (expectation === "deferred") {
    status = "deferred";
  } else if (expectation === "required_now") {
    status = "missing_blocking";
  } else {
    status = "missing_advisory";
  }
  return {
    layer,
    layerLabel: LAYER_LABELS[layer],
    expectation,
    present,
    status,
    detail,
  };
}

export function evaluatePhaseEntryContract(params: {
  routeFamily: RouteFamilyId | "unclassified";
  governorTier: GovernorTier;
  cognitiveTier: CognitiveTier;
  presence: LayerPresence;
}): PhaseEntryContractResult {
  const { routeFamily, governorTier, cognitiveTier, presence } = params;
  const profile = phaseEntryProfileFor(routeFamily, governorTier, cognitiveTier);

  const evaluations: LayerEvaluation[] = [
    evaluateLayer("layer_1_grounding", profile.layer1, presence.layer1Present, presence.layer1Detail),
    evaluateLayer("layer_2_knowledge_confidence", profile.layer2, presence.layer2Present, presence.layer2Detail),
    evaluateLayer("layer_3_consequence_simulation", profile.layer3, presence.layer3Present, presence.layer3Detail),
    evaluateLayer("layer_4_adversarial_hard_mode", profile.layer4, presence.layer4Present, presence.layer4Detail),
  ];

  // A layer that was *attempted* and *errored out* (not merely deferred) is a
  // genuine execution failure and must block phase entry — the run can't
  // safely advance with a corrupt artifact in place. This restores the
  // blocking semantics the legacy gate had for true execution errors while
  // still letting *deferred-by-lifecycle* L3/L4 pass through.
  if (presence.layer3Failed === true) {
    const e3 = evaluations[2];
    if (e3.status !== "missing_blocking") {
      e3.status = "missing_blocking";
      e3.expectation = "required_now";
      e3.detail = (e3.detail ? e3.detail + " | " : "") + "execution failed";
    }
  }
  if (presence.layer4Failed === true) {
    const e4 = evaluations[3];
    if (e4.status !== "missing_blocking") {
      e4.status = "missing_blocking";
      e4.expectation = "required_now";
      e4.detail = (e4.detail ? e4.detail + " | " : "") + "execution failed";
    }
  }

  const blockingFailures = evaluations.filter(e => e.status === "missing_blocking");
  const deferred = evaluations.filter(e => e.status === "deferred");
  const advisoryMissing = evaluations.filter(e => e.status === "missing_advisory");

  return {
    contract: "PHASE_ENTRY",
    routeFamily,
    governorTier,
    cognitiveTier,
    evaluations,
    blockingFailures,
    deferred,
    advisoryMissing,
    passed: blockingFailures.length === 0,
  };
}

export function evaluateTerminalCertificationContract(params: {
  routeFamily: RouteFamilyId | "unclassified";
  presence: LayerPresence;
}): TerminalCertificationContractResult {
  const { routeFamily, presence } = params;

  // Terminal contract: all four layers required for full certification on
  // deep-reasoning routes. Factual / research / symbolic-creative routes
  // can certify with L1+L2 and treat L3/L4 as advisory.
  const isDeepRoute =
    routeFamily === "decision_ethics_tradeoff" ||
    routeFamily === "diagnostic_software_architecture" ||
    routeFamily === "personal_advisory_reflection" ||
    routeFamily === "unclassified";

  const evaluations: LayerEvaluation[] = [
    evaluateLayer("layer_1_grounding", "required_now", presence.layer1Present, presence.layer1Detail),
    evaluateLayer("layer_2_knowledge_confidence", "required_now", presence.layer2Present, presence.layer2Detail),
    evaluateLayer(
      "layer_3_consequence_simulation",
      isDeepRoute ? "required_now" : "advisory_now",
      presence.layer3Present && presence.layer3Failed !== true,
      presence.layer3Detail,
    ),
    evaluateLayer(
      "layer_4_adversarial_hard_mode",
      isDeepRoute ? "required_now" : "advisory_now",
      presence.layer4Present && presence.layer4Failed !== true,
      presence.layer4Detail,
    ),
  ];

  const missingForCertification = evaluations.filter(e => e.status === "missing_blocking");

  return {
    contract: "TERMINAL",
    routeFamily,
    evaluations,
    missingForCertification,
    certificationEligible: missingForCertification.length === 0,
  };
}

/**
 * Compact log line summarizing a phase-entry contract evaluation.
 * Truthful about which layers were required-now vs deferred so operators
 * can distinguish a real blocking failure from an expected pending state.
 */
export function summarizePhaseEntryContract(result: PhaseEntryContractResult): string {
  const presentLayers = result.evaluations.filter(e => e.present).map(e => e.layer.replace("layer_", "L").replace(/_.*/, ""));
  const blocking = result.blockingFailures.map(e => `${e.layerLabel}=blocking`);
  const deferredList = result.deferred.map(e => `${e.layerLabel.split(" ")[0]}${e.layerLabel.split(" ")[1]}=deferred`);
  const advisory = result.advisoryMissing.map(e => `${e.layerLabel.split(" ")[0]}${e.layerLabel.split(" ")[1]}=advisory_missing`);
  const parts: string[] = [
    `route=${result.routeFamily}`,
    `governor=${result.governorTier}`,
    `cognitive=${result.cognitiveTier}`,
    `present=[${presentLayers.join(",")}]`,
  ];
  if (blocking.length) parts.push(`blocking=[${blocking.join(", ")}]`);
  if (deferredList.length) parts.push(`deferred=[${deferredList.join(", ")}]`);
  if (advisory.length) parts.push(`advisory_missing=[${advisory.join(", ")}]`);
  parts.push(`passed=${result.passed}`);
  return parts.join(" ");
}

// ───────────────────────────────────────────────────────────────────────────
// Terminal session status normalization (Task #740).
//
// Consolidates the mapping from internal terminal outcomes (cognitive failure,
// terminal contract violation, delivery hard-withhold, infrastructure error)
// to the small set of canonical sessions.status values surfaced to clients.
// Centralizing the mapping prevents the same outcome from being reported
// inconsistently across the pre-execution gate (e.g. cognitive hard-fail) and
// the post-synthesis gate (e.g. delivery hard-withhold).
// ───────────────────────────────────────────────────────────────────────────

export type CanonicalSessionStatus =
  | "completed"
  | "completed_with_errors"
  | "hardlocked"
  | "failed";

export interface TerminalOutcomeInputs {
  /** True when the run produced a substantive deliverable (synth or stdout). */
  hasDeliverable: boolean;
  /** True when the delivery resolver chose to withhold the answer. */
  hardWithheld: boolean;
  /** True when terminal certification was blocked but answer is still usable. */
  certificationBlocked: boolean;
  /** True when an infrastructure-level failure prevented completion. */
  infrastructureFailed: boolean;
}

export function normalizeTerminalSessionStatus(inputs: TerminalOutcomeInputs): CanonicalSessionStatus {
  if (inputs.infrastructureFailed) return "failed";
  if (inputs.hardWithheld || !inputs.hasDeliverable) return "hardlocked";
  if (inputs.certificationBlocked) return "completed_with_errors";
  return "completed";
}

/**
 * Single chokepoint for writing terminal session status. Every terminal
 * status path in phase-controller.ts must route through this helper so the
 * mapping from internal outcome → canonical sessions.status is performed in
 * exactly one place. This is what makes "equivalent outcomes resolve to a
 * consistent status" (Task #740 reviewer requirement) actually true at the
 * code level rather than just at the happy-path completion site.
 *
 * The helper is intentionally async-friendly and side-effect free apart from
 * the single storage write + structured log line so it can be unit-tested.
 */
export async function writeCanonicalTerminalStatus(params: {
  sessionId: number;
  reason: "infrastructure_failure" | "hard_withhold" | "certification_block" | "clean_completion";
  inputs: TerminalOutcomeInputs;
  storage: { updateSessionStatus: (sessionId: number, status: string, phaseIndex: number) => Promise<unknown> };
  phaseIndex?: number;
  logger?: (line: string) => void;
}): Promise<CanonicalSessionStatus> {
  const status = normalizeTerminalSessionStatus(params.inputs);
  const idx = typeof params.phaseIndex === "number" ? params.phaseIndex : -1;
  const log = params.logger || ((line: string) => console.log(line));
  log(
    `[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] Session ${params.sessionId}: ` +
    `reason=${params.reason} normalized=${status} ` +
    `(infra=${params.inputs.infrastructureFailed}, hardWithheld=${params.inputs.hardWithheld}, ` +
    `certBlocked=${params.inputs.certificationBlocked}, hasDeliverable=${params.inputs.hasDeliverable})`
  );
  // ─── V2 DISPATCH (Task #1048 / #1058 activation) ─────────────────────
  // Under TERMINAL_OUTCOME_V2 this helper must NOT silently no-op —
  // every caller (phase-controller hard-fail / hard-withhold / cert-block
  // exits, finalizeSession integrity-breach early-return) expects this
  // function to actually persist the canonical terminal status before
  // they propagate `hardlocked: true` / `integrityBreached: true` to the
  // routes-layer loop. A silent no-op leaves a window where the in-memory
  // outcome is terminal but persisted lifecycle status is still
  // `in_progress` / `finalizing` — the post-loop applyFinalizationGate
  // safety-net DOES eventually call persistTerminalOutcome via
  // persistCanonicalTerminalState, but relying on that for correctness
  // is brittle (any throw between break and the post-loop dispatch
  // leaves the session stuck). Instead, dispatch synchronously to the
  // V2 chokepoint here so the contract holds at every call-site.
  // This is NOT a new mirror/layer/projector — it routes through the
  // existing V2 chokepoint persistTerminalOutcome via the existing
  // dispatcher persistCanonicalTerminalState. params.storage is unused
  // under V2 (the chokepoint resolves storage internally).
  const { isTerminalOutcomeV2Enabled } = await import("./terminal-outcome");
  if (isTerminalOutcomeV2Enabled()) {
    // terminal-write-allow: task-1058 in-memory CanonicalSessionStatus → V2 finalStatus/outputStatus mapping table — pure local literal object, not a DB write payload (consumed only by the persistCanonicalTerminalState dispatch below, which itself routes through the V2 chokepoint persistTerminalOutcome).
    const v2Mapping: Record<CanonicalSessionStatus, { finalStatus: string; outputStatus: string }> = {
      // terminal-write-allow: task-1058 V2 mapping-table entry — local literal, not a DB write
      completed:              { finalStatus: "certified",  outputStatus: "delivered" },
      // terminal-write-allow: task-1058 V2 mapping-table entry — local literal, not a DB write
      completed_with_errors:  { finalStatus: "degraded",   outputStatus: "delivered" },
      // terminal-write-allow: task-1058 V2 mapping-table entry — local literal, not a DB write
      hardlocked:             { finalStatus: "hardlocked", outputStatus: "withheld"  },
      // terminal-write-allow: task-1058 V2 mapping-table entry — local literal, not a DB write
      failed:                 { finalStatus: "failed",     outputStatus: "failed"    },
    };
    const m = v2Mapping[status];
    log(`[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] Session ${params.sessionId}: V2 active — dispatching to V2 chokepoint (persistCanonicalTerminalState→persistTerminalOutcome) status=${status} finalStatus=${m.finalStatus} outputStatus=${m.outputStatus}`);
    try {
      const { persistCanonicalTerminalState } = await import("./finalization-gate");
      await persistCanonicalTerminalState(
        params.sessionId,
        status,
        m.finalStatus,
        m.outputStatus,
        {
          via: "writeCanonicalTerminalStatus",
          reason: params.reason,
          inputs: params.inputs,
          phaseIndex: idx,
        },
      );
    } catch (v2Err) {
      const errMsg = v2Err instanceof Error ? v2Err.message : String(v2Err);
      log(`[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] Session ${params.sessionId}: V2 dispatch from writeCanonicalTerminalStatus FAILED — ${errMsg}. Post-loop applyFinalizationGate will retry; if that also fails the stuck-finalizing watchdog will recover.`);
    }
    return status;
  }
  // terminal-write-allow: V1-only — guarded by isTerminalOutcomeV2Enabled() return at lines above; under V2 this function dispatches to the V2 chokepoint and never reaches here.
  await params.storage.updateSessionStatus(params.sessionId, status, idx);
  return status;
}

export function summarizeTerminalContract(result: TerminalCertificationContractResult): string {
  const present = result.evaluations.filter(e => e.present).map(e => e.layerLabel.split(" ")[0] + e.layerLabel.split(" ")[1]);
  const missing = result.missingForCertification.map(e => e.layerLabel);
  const parts: string[] = [
    `route=${result.routeFamily}`,
    `present=[${present.join(",")}]`,
  ];
  if (missing.length) parts.push(`missing=[${missing.join(", ")}]`);
  parts.push(`certification_eligible=${result.certificationEligible}`);
  return parts.join(" ");
}
