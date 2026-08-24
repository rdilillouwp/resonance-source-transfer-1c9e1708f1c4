import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const phaseController = readFileSync(
  join(process.cwd(), "server/lib/runtime/phase-controller.ts"),
  "utf8",
);
const routes = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
const cpa = readFileSync(
  join(process.cwd(), "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts"),
  "utf8",
);
const terminalizer = readFileSync(
  join(process.cwd(), "server/lib/runtime/no-viable-candidate-terminalizer.ts"),
  "utf8",
);
const finalizationGate = readFileSync(
  join(process.cwd(), "server/lib/runtime/finalization-gate.ts"),
  "utf8",
);
const cascade = readFileSync(
  join(process.cwd(), "server/lib/runtime/providers/runtime-model-cascade.ts"),
  "utf8",
);
const noViable = readFileSync(
  join(process.cwd(), "server/lib/runtime/no-viable-candidate.ts"),
  "utf8",
);
const retryManager = readFileSync(
  join(process.cwd(), "server/lib/runtime/retry-manager.ts"),
  "utf8",
);
const officialEvidence = readFileSync(
  join(process.cwd(), "scripts/benchmarks/competitive/official-live-evidence.ts"),
  "utf8",
);

describe("final no-viable-candidate terminalization wiring", () => {
  it("H10 terminalizes through the canonical helper and never swallows the write", () => {
    const h10 = phaseController.slice(
      phaseController.indexOf("H10 — Zero-candidate synthesis guard"),
      phaseController.indexOf("Starting synthesis recovery ladder"),
    );
    expect(h10).toContain("terminalizeNoViableCandidate");
    expect(h10).toContain('source: "phase_controller_h10_zero_inventory"');
    expect(h10).toContain('synthesisDisposition: "not_started_no_candidates"');
    expect(h10).not.toContain("watchdog will handle recovery");
    expect(h10).not.toContain("storage.updateSession(");
  });

  it("finalization gate converges directly through the same terminalizer", () => {
    const block = finalizationGate.slice(
      finalizationGate.indexOf("Reconcile a fully disposed collective ticket"),
      finalizationGate.indexOf("if (featureFlags.canonicalPublicationAuthorityV1)"),
    );
    expect(block).toContain("terminalizeNoViableCandidate");
    expect(block).toContain('source: "finalization_gate_no_viable_candidate"');
    expect(block).toContain("return {");
    expect(block).not.toContain("updateSessionAdaptiveIntelligence");
    expect(finalizationGate).toContain("finalization_gate_no_viable_already_terminalized");
    expect(finalizationGate).toContain("no-viable terminalizer returned");
    expect(finalizationGate).toContain("without a converged withheld lock");
  });

  it("watchdog branch F recovers durable no-viable evidence as withheld", () => {
    const branch = routes.slice(
      routes.indexOf("// (F) in_progress with standardOutput"),
      routes.indexOf("// ── END Task #1358", routes.indexOf("// (F) in_progress with standardOutput")),
    );
    expect(branch).toContain("watchdog_synthesis_missing_no_viable_candidate");
    expect(branch).toContain("terminalizeNoViableCandidate");
    expect(branch).toContain("watchdog_no_viable_candidate_withheld");
    expect(branch.indexOf("_auditDeclaresNoViableF")).toBeLessThan(
      branch.indexOf("watchdog_synthesis_missing_live_session_skipped"),
    );
  });

  it("keeps the no-viable terminal writer inside canonical publication authority", () => {
    expect(cpa).toContain("export async function forceCanonicalWithheldForSession");
    expect(cpa).toContain('publicationState: "withheld"');
    expect(cpa).toContain('const reasonCode = options?.reasonCode ?? "WITHHELD_EMPTY_OR_INVALID"');
    expect(cpa).toContain('reasonCode,');
    expect(terminalizer).toContain("forceCanonicalWithheldForSession");
    expect(terminalizer).toContain("evidenceMirror: stamp");
    expect(terminalizer).toContain("deriveCollectivePlanExecutionSnapshotFromRecords");
    expect(terminalizer).toContain("missingPhaseIds.length > 0");
    expect(cpa).toContain("evidenceMirror?: Record<string, unknown> | null");
    expect(cpa).toContain("withholdReasonOverride: NO_VIABLE_PHASE_CANDIDATES");
    expect(cpa).toContain('synthesizedOutputModeOverride: "preserve_and_mark_stale"');
    expect(terminalizer).not.toContain("runCanonicalPublicationForSession");
    expect(terminalizer).not.toContain("updateSessionStatus(");
    expect(terminalizer).not.toContain("updateSession(sessionId");
  });

  it("aligns model rate-limit quarantine with the retry backoff window", () => {
    expect(cascade).toContain('readNonNegativeInt("MODEL_HEALTH_RATE_LIMITED_MS", 90_000)');
    const providerDisposition = retryManager.slice(
      retryManager.indexOf("const noViableProviderCandidate"),
      retryManager.indexOf("if (providerFallbackAttempted)"),
    );
    expect(providerDisposition).toContain('failureKind === "credits_exhausted"');
    expect(providerDisposition).not.toContain('outcome === "skipped_unhealthy" ||');
    expect(providerDisposition).not.toContain('failureKind === "rate_limited"');
  });

  it("fences an unavailable-provider terminal outcome to its scheduler generation", () => {
    const providerTerminalization = phaseController.slice(
      phaseController.indexOf("const _noViableProviderResult"),
      phaseController.indexOf("const _groupDisposition"),
    );
    expect(providerTerminalization).toContain("capturedGeneration: _coordinatorGeneration");
    expect(providerTerminalization).toContain("SessionExecutionFenceLostError");
  });

  it("hydrates provider health once before first group dispatch", () => {
    expect(phaseController).toContain("awaitInitialProviderHealthCheck");
    expect(phaseController).toContain('action: "provider_health_barrier_completed"');
  });

  it("keeps read-time diagnostics out of terminal authority", () => {
    const inference = noViable.slice(
      noViable.indexOf("const auditNoViable"),
      noViable.indexOf("const synthesisTerminalFailure"),
    );
    expect(inference).toContain("synthesis_not_started_no_viable_candidates");
    expect(inference).not.toContain("synthesis_arbitration_trace");
  });

  it("makes readiness livelock detection escape the local liveness catch", () => {
    expect(officialEvidence).toContain("assessReleaseEvidenceWitness");
    expect(officialEvidence).toContain("stopOwnedBenchmarkSession");
    expect(routes).toContain("_phaseModelsAuditNoViable");
  });

});
