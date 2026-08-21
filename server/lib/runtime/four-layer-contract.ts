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
import type { MergedCapabilityDocument } from "./merged-capability-document";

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
  /**
   * Task #2229 (WS2 — "Certified Means What Was Checked"): set to true only
   * when the grounding phase returned at least one externally retrieved
   * evidence item (not merely user-stated claims that automatically count as
   * VERIFIED_FACT). When false, the session should not receive the Layer 1
   * pass credit even if the gate's numeric verdict was "grounded". When
   * absent (undefined), the caller did not supply evidence-of-retrieval info
   * and the check falls back to the existing layer1Present flag for
   * backward compatibility.
   */
  layer1EvidenceVerified?: boolean;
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

  // Task #2229 (WS2): Layer 1 credit requires real evidence retrieval when
  // the caller supplies `layer1EvidenceVerified`. If the field is explicitly
  // false, Layer 1 fails even if the numeric grounding gate passed — a gate
  // that passes solely on user-stated claims (auto-VERIFIED_FACT) has not
  // performed a real verification step. When absent (backward-compat callers),
  // fall through to the existing layer1Present flag only.
  const layer1Effective =
    presence.layer1EvidenceVerified === false
      ? false
      : presence.layer1Present;

  const evaluations: LayerEvaluation[] = [
    evaluateLayer("layer_1_grounding", "required_now", layer1Effective, presence.layer1Detail),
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
 * Task #2216 (Slice 4) — pure decision used by the composite-aware four-layer
 * coverage check below.
 *
 * The terminal contract derives `isDeepRoute` (and therefore the required-now
 * status of L3 consequence-simulation / L4 adversarial-hard-mode) from the
 * PRIMARY route family ONLY (see `evaluateTerminalCertificationContract`). In a
 * COMPOSITE session whose primary is NOT a deep route but an active SECONDARY
 * capability IS deep, the composed body carries deep reasoning the contract
 * never required deep-layer coverage for. Task #2216 step 6 requires such
 * composed deep content to be covered by the four-layer contract OR to NOT
 * certify; this helper detects the uncovered case so the caller can take the
 * safe (block-certification) branch.
 *
 * The deep-family set is kept in lockstep with `isDeepRoute` above
 * (`"unclassified"` is omitted because it can never be a capability family).
 * Pure and side-effect free so it is unit-testable.
 */
export function compositeDeepContentBlocksCertification(
  doc: Pick<MergedCapabilityDocument, "activeSet" | "capabilities">,
): boolean {
  if (!doc.activeSet.isComposite) return false;
  const isDeepFamily = (rf: RouteFamilyId): boolean =>
    rf === "decision_ethics_tradeoff" ||
    rf === "diagnostic_software_architecture" ||
    rf === "personal_advisory_reflection";
  const primaryDeep = isDeepFamily(doc.activeSet.primary);
  const anyActiveDeep = doc.capabilities.some(c => isDeepFamily(c.routeFamily));
  return !primaryDeep && anyActiveDeep;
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
 *
 * Scope (Task #2257 — narrowed and made explicit after Task #2250's audit
 * found this comment's "every terminal status path" wording read as broader
 * than what was ever implemented):
 *   This chokepoint's guarantee applies ONLY to `sessions.status`
 *   (the canonical session terminal-outcome column). It intentionally does
 *   NOT cover, and was never wired to cover:
 *     - `benchmark_results.status` / `benchmark_runs.status`
 *       (server/routers/benchmarks.ts) — a separate, lower-stakes
 *       bookkeeping data model for offline benchmark scoring runs, not a
 *       user-facing session outcome. These are explicitly allowlisted in
 *       scripts/check-terminal-writer-uniqueness.ts.
 *     - `phase_executions.status` (server/routes.ts, boot-time orphan
 *       cleanup sweep) — per-phase bookkeeping on a child entity, not the
 *       session-level terminal outcome. Also explicitly allowlisted.
 *     - `sessions.status = "interrupted"` writes (server/index.ts, crash
 *       recovery boot). `"interrupted"` is NOT a member of
 *       `TERMINAL_STATUSES` in status-taxonomy.ts — it is a recoverable,
 *       non-terminal state that can transition back to `in_progress` on
 *       resume — so writing it directly via `storage.updateSessionStatus`
 *       is correct and was never in scope for this chokepoint.
 *   If a future task needs "session bookkeeping across all these tables to
 *   be consistent," that is new scope, not this chokepoint's job — extend
 *   it deliberately (and update this comment) rather than assuming it
 *   already covers benchmark/phase-execution entities.
 */
export async function writeCanonicalTerminalStatus(params: {
  sessionId: number;
  reason: "infrastructure_failure" | "hard_withhold" | "certification_block" | "clean_completion";
  inputs: TerminalOutcomeInputs;
  storage: { updateSessionStatus: (sessionId: number, status: string, phaseIndex: number) => Promise<unknown> };
  phaseIndex?: number;
  logger?: (line: string) => void;
  // Task #1062 — Optional override for the V2 publicationReasonCode column
  // value. The V2 chokepoint normally writes a generic default for the
  // resolved publicationState (e.g. ADVISORY_R6_FIELD_PROJECTION_GAP for
  // every advisory). Callers that have a more specific advisory reason
  // (such as ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED for the cap-exhausted
  // phase-gate branch) can pass it here so the V2 mirror surfaces it
  // instead of the generic default. The override is forwarded to
  // persistCanonicalTerminalState via the `extra` payload and validated
  // against the strict V2 reason-code whitelist + bucket.
  publicationReasonCodeOverride?: string;
}): Promise<CanonicalSessionStatus> {
  // NW-3 all-paths enforcement: pre-publication evidence gate as a single chokepoint.
  // Runs for certified/advisory-capable outcomes on decision sessions when the flag is ON,
  // unless the primary finalization path already ran it (guard: evidenceAlignmentPrePublicationRan).
  // This covers ALL writeCanonicalTerminalStatus call sites — rescue, recovery, fallback, etc.
  let effectiveInputs = params.inputs;
  const _wouldCertify = !effectiveInputs.certificationBlocked && !effectiveInputs.hardWithheld
    && !effectiveInputs.infrastructureFailed && effectiveInputs.hasDeliverable;
  const _wouldAdvise = effectiveInputs.certificationBlocked && effectiveInputs.hasDeliverable
    && !effectiveInputs.hardWithheld && !effectiveInputs.infrastructureFailed;
  if (_wouldCertify || _wouldAdvise) {
    try {
      const { featureFlags: _ff } = await import("./feature-flags");
      if (_ff.prePublicationEvidenceAlignmentV1) {
        const { storage: _stor } = await import("../../storage");
        const _sess = await _stor.getSession(params.sessionId);
        const _ai = (_sess?.adaptiveIntelligence ?? {}) as Record<string, unknown>;
        // Skip if the primary finalization path already ran the gate.
        if (!_ai.evidenceAlignmentPrePublicationRan) {
          const _hasDecisionOutput = typeof _ai.publicDecisionOutput === "string"
            && (_ai.publicDecisionOutput as string).length > 0;
          if (_hasDecisionOutput) {
            const { runEvidenceAlignmentGate } = await import("./evidence-alignment-gate");
            const { patchAdaptiveIntelligence: _patch } = await import("./execution-context");
            const _phaseLogs = await _stor.getAuditLogs(params.sessionId);
            const _phaseOutputs = (_phaseLogs as Array<{ action: string; output?: string | null }>)
              .filter(l => l.action === "phase_passed" && l.output)
              .map(l => l.output || "")
              .join("\n---\n");
            const _userInput = (_ai.userInput as string | undefined) ?? "";
            const _gateResult = await runEvidenceAlignmentGate(
              params.sessionId,
              _ai.publicDecisionOutput as string,
              _phaseOutputs,
              _userInput,
            );
            const _downgrade = _gateResult.verdict === "invalid_alignment" && _wouldCertify;
            await _patch(params.sessionId, {
              evidenceAlignmentVersion: 1,
              evidenceAlignmentPrePublicationVerdict: _gateResult.verdict,
              evidenceAlignmentPrePublicationRan: true,
              ...(_downgrade ? { evidenceAlignmentPrePublicationDowngrade: true } : {}),
            });
            const _gateAction = _downgrade
              ? "evidence_alignment_gate_downgraded_publication_state"
              : "evidence_alignment_gate_passed_pre_publication";
            await _stor.createAuditLog({
              sessionId: params.sessionId,
              action: _gateAction,
              details: {
                priorCandidateState: _wouldCertify ? "certified" : "advisory_or_degraded",
                finalPublicationState: _downgrade ? "advisory" : (_wouldCertify ? "certified" : "advisory_or_degraded"),
                verdict: _gateResult.verdict,
                isDecisionSession: true,
                calledFrom: "writeCanonicalTerminalStatus_all_paths_chokepoint",
              },
            });
            if (_downgrade) {
              effectiveInputs = { ...effectiveInputs, certificationBlocked: true };
              console.warn(
                `[EVIDENCE-GATE-ALL-PATHS] Session ${params.sessionId}: invalid_alignment → downgrading certified→advisory`,
              );
            }
          }
        }
      }
    } catch (_gateErr) {
      console.error(
        `[EVIDENCE-GATE-ALL-PATHS] Session ${params.sessionId}: non-fatal gate error — failing safe to advisory:`,
        _gateErr instanceof Error ? _gateErr.message : String(_gateErr),
      );
      // Fail-closed: gate error must not allow certified publication
      if (_wouldCertify) {
        effectiveInputs = { ...effectiveInputs, certificationBlocked: true };
      }
    }
  }

  // Task #2273 ("Make certified mean verified") — terminal-contract backstop.
  //
  // writeCanonicalTerminalStatus is the all-paths chokepoint for every certified
  // terminal write (rescue, recovery, fallback, and the primary finalization path in
  // phase-controller.ts). The primary path has its own consolidation fix (Task #2273,
  // phase-controller.ts `certificationBlockedNow`), but that only covers the specific
  // call site inside the main finalization flow — rescue/recovery/fallback callers can
  // still pass `inputs.certificationBlocked = false` for a session whose Task #2238
  // `evaluateTerminalCertificationContract` result says otherwise, or for a session
  // where that contract was never computed at all (e.g. bypass-tier / trivial sessions
  // that skip the cognitive verification pipeline entirely). This backstop closes that
  // gap for every caller: on a would-certify inputs tuple, re-read the PERSISTED
  // `ai.terminalCertificationContract` and force-block certification unless it is both
  // present and `certificationEligible === true`. Fail-closed, matching the NW-3 /
  // Task #2216 precedents above — a read error or missing contract must never let an
  // unverified session receive a `certified` outcome.
  if (_wouldCertify && !effectiveInputs.certificationBlocked) {
    try {
      const { storage: _stor2273 } = await import("../../storage");
      const _sess2273 = await _stor2273.getSession(params.sessionId);
      const _ai2273 = (_sess2273?.adaptiveIntelligence ?? {}) as Record<string, unknown>;
      const _contract2273 = _ai2273.terminalCertificationContract as
        | TerminalCertificationContractResult
        | undefined;
      if (!_contract2273 || _contract2273.certificationEligible !== true) {
        effectiveInputs = { ...effectiveInputs, certificationBlocked: true };
        console.warn(
          `[four-layer-contract] event=terminal_contract_backstop_cert_block session=${params.sessionId} ` +
          `contractPresent=${!!_contract2273} certificationEligible=${_contract2273?.certificationEligible}`,
        );
      }
    } catch (_contractErr2273) {
      effectiveInputs = { ...effectiveInputs, certificationBlocked: true };
      console.error(
        `[four-layer-contract] terminal-contract backstop check error session=${params.sessionId}:`,
        _contractErr2273 instanceof Error ? _contractErr2273.message : String(_contractErr2273),
      );
    }
  }

  // Task #2216 (Slice 4) — composite deep-content certification coverage.
  //
  // The four-layer terminal contract derives `isDeepRoute` (and therefore the
  // required-now status of L3 consequence-simulation / L4 adversarial-hard-mode)
  // from the PRIMARY route family only (see evaluateTerminalCertificationContract
  // above). In a COMPOSITE session whose primary is NOT a deep route but an
  // active SECONDARY capability IS deep, the composed body contains deep
  // reasoning that the contract never required deep-layer coverage for. Task
  // #2216 step 6 requires such composed deep content to be covered by the
  // four-layer contract OR to NOT certify. We take the safe branch: block
  // certification so the session resolves to an advisory/degraded (still-
  // delivered) terminal rather than a certified one.
  //
  // FAIL-CLOSED (matches the evidence-alignment-gate precedent above, lines
  // ~440-443): when the flag is ON and we CANNOT read/validate the merged
  // document (read throws or the session is missing), we cannot prove the
  // composed deep content is covered, so we must NOT certify. The only divergence
  // from flag-OFF this introduces for a non-composite session is on an actual
  // read-error path (an exceptional, already-degraded condition) — never on the
  // happy path. Flag-OFF sessions never enter this block, so flag-OFF is fully
  // byte-identical; a definitively non-composite session (resolver returns
  // null) is left untouched, preserving flag-ON non-composite parity.
  if (_wouldCertify && !effectiveInputs.certificationBlocked) {
    const { featureFlags: _ff2216 } = await import("./feature-flags");
    if (_ff2216.additiveCapabilityCompositionV1) {
      let _blockCompositeCert2216 = false;
      try {
        const { storage: _stor2216 } = await import("../../storage");
        const _sess2216 = await _stor2216.getSession(params.sessionId);
        if (!_sess2216) {
          // Cannot verify composite deep coverage → fail closed.
          _blockCompositeCert2216 = true;
        } else {
          const { readActiveCompositionView: _readComposition2216 } = await import(
            "./decision-route-authority"
          );
          const _composition2216 = _readComposition2216(
            (_sess2216.adaptiveIntelligence ?? {}) as Record<string, unknown>,
            _sess2216.routeExecutionGeneration ?? 0,
          );
          if (_composition2216.kind === "invalid") {
            _blockCompositeCert2216 = true;
          } else if (_composition2216.kind === "valid" && _composition2216.view.isComposite) {
            const { validateMergedCapabilityDocument: _validateMerged2216 } = await import(
              "./composition-integrity"
            );
            const _document2216 = _validateMerged2216(
              _sess2216.mergedCapabilityDocument,
              _composition2216.view,
            );
            if (
              !_document2216.valid ||
              compositeDeepContentBlocksCertification(_document2216.document)
            ) {
              _blockCompositeCert2216 = true;
            }
          }
        }
      } catch (_compErr2216) {
        // Fail-closed: inability to read/validate the merged document under the
        // flag must NOT let potentially-uncovered composite deep content certify.
        _blockCompositeCert2216 = true;
        console.error(
          `[four-layer-contract] composite deep-coverage check error session=${params.sessionId}:`,
          _compErr2216 instanceof Error ? _compErr2216.message : String(_compErr2216),
        );
      }
      if (_blockCompositeCert2216) {
        effectiveInputs = { ...effectiveInputs, certificationBlocked: true };
        console.warn(
          `[four-layer-contract] event=composite_deep_content_cert_block ` +
            `session=${params.sessionId}`,
        );
      }
    }
  }

  const status = normalizeTerminalSessionStatus(effectiveInputs);
  const idx = typeof params.phaseIndex === "number" ? params.phaseIndex : -1;
  const log = params.logger || ((line: string) => console.log(line));
  log(
    `[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] Session ${params.sessionId}: ` +
    `reason=${params.reason} normalized=${status} ` +
    `(infra=${effectiveInputs.infrastructureFailed}, hardWithheld=${effectiveInputs.hardWithheld}, ` +
    `certBlocked=${effectiveInputs.certificationBlocked}, hasDeliverable=${effectiveInputs.hasDeliverable})`
  );
  // Terminal writer selection is no longer feature-flagged. A falsy legacy
  // TERMINAL_OUTCOME_V2 setting cannot reactivate the retired direct-column
  // path or prevent this terminal result from receiving an atomic receipt.
  const v2Mapping: Record<CanonicalSessionStatus, { finalStatus: string; outputStatus: string }> = {
    completed:              { finalStatus: "certified",  outputStatus: "delivered" },
    completed_with_errors:  { finalStatus: "degraded",   outputStatus: "delivered" },
    hardlocked:             { finalStatus: "hardlocked", outputStatus: "withheld"  },
    failed:                 { finalStatus: "failed",     outputStatus: "failed"    },
  };
  const m = v2Mapping[status];
  log(`[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] Session ${params.sessionId}: canonical writer active — dispatching to terminal chokepoint (persistCanonicalTerminalState→atomic receipt) status=${status} finalStatus=${m.finalStatus} outputStatus=${m.outputStatus}`);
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
      // Task #1062 — forward optional explicit reason override.
      ...(params.publicationReasonCodeOverride
        ? { publicationReasonCodeOverride: params.publicationReasonCodeOverride }
        : {}),
    },
  );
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
