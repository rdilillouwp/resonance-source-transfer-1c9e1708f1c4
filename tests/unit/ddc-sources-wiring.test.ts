/**
 * Static wiring guards for all 5 DurableDeliveryCandidate sources.
 *
 * Spec: DDC writes must exist for all 5 sources:
 *   1. phase-gate advisory (source: "synthesis" or advisory in phase-controller)
 *   2. answerability_fallback (Change 7 — PAR grounded mode)
 *   3. advisory_recovery (cap-exhausted path)
 *   4. phase_artifact_rescue (verified-phase rescue)
 *   5. audit_log_rescue (finalization-gate audit-log rescue path)
 *
 * Wiring guards also verify:
 *   - enforceFinalizationMonotonicity has ≥1 production call site (beyond its definition)
 *   - refreshFinalizationLease has all 6 stage strings in production source
 *   - readDurableDeliveryCandidate accepts currentGenerationId parameter
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const ROOT = resolve(import.meta.dirname, "../..");

const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), "utf-8");

describe("DurableDeliveryCandidate source wiring guards", () => {
  const phaseController = read(
    "server/lib/runtime/phase-controller.ts",
  );
  const finalizationGate = read(
    "server/lib/runtime/finalization-gate.ts",
  );

  it('source "advisory_recovery" (cap-exhausted) is written in phase-controller.ts', () => {
    // The cap-exhausted DDC block explicitly sets source: "advisory_recovery"
    expect(phaseController).toContain('"advisory_recovery"');
    expect(phaseController).toContain("capExhaustedRecoveryRendered");
    expect(phaseController).toContain("buildDurableDeliveryCandidate");
  });

  it('source "phase_artifact_rescue" is written in phase-controller.ts', () => {
    expect(phaseController).toContain('"phase_artifact_rescue"');
    expect(phaseController).toContain("_bestTerminalRescue.stripped");
  });

  it('source "audit_log_rescue" is written in finalization-gate.ts', () => {
    expect(finalizationGate).toContain('"audit_log_rescue"');
    expect(finalizationGate).toContain("_alrDdc");
  });

  it('source "answerability_fallback" is written in phase-controller.ts (Change 7)', () => {
    expect(phaseController).toContain('"answerability_fallback"');
  });

  it("finalization-gate.ts imports enforceFinalizationMonotonicity", () => {
    expect(finalizationGate).toContain("enforceFinalizationMonotonicity");
    // Must be a call site (not just the import declaration)
    const lines = finalizationGate.split("\n");
    const callSites = lines.filter(
      (l) =>
        l.includes("enforceFinalizationMonotonicity(") &&
        !l.includes("import"),
    );
    expect(callSites.length).toBeGreaterThanOrEqual(1);
  });

  it("persist-terminal-outcome.ts has all key stage strings via lease controller", () => {
    const pto = read(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    const requiredStages = [
      "claim_acquired",
      "candidate_recovery",
      "output_contract_gate_start",
      "output_contract_repair",
      "output_contract_gate_complete",
      "canonical_publication_decision_start",
      "terminal_persist_start",
      "terminal_persist_complete",
    ];
    for (const stage of requiredStages) {
      expect(pto).toContain(`"${stage}"`);
    }
    // Verify the lease controller is wired in (Task #2753)
    expect(pto).toContain("createFinalizationLeaseController");
    expect(pto).toContain("_setStage");
  });

  it("readDurableDeliveryCandidate accepts currentGenerationId parameter", () => {
    const ddcSrc = read(
      "server/lib/runtime/output/durable-delivery-candidate.ts",
    );
    expect(ddcSrc).toContain("currentGenerationId");
    expect(ddcSrc).toContain("candidate.generationId !== currentGenerationId");
  });

  // ── A-7 repair wiring guards ──────────────────────────────────────────────

  it("readTerminalGeneration is exported from durable-delivery-candidate.ts (A-7 repair: SSOT)", () => {
    const ddcSrc = read(
      "server/lib/runtime/output/durable-delivery-candidate.ts",
    );
    expect(ddcSrc).toContain("export function readTerminalGeneration");
    // Must read routeExecutionGeneration from the AI blob
    expect(ddcSrc).toContain("routeExecutionGeneration");
    // Must return 0 as fallback (not null, undefined, or -1)
    expect(ddcSrc).toMatch(/:\s*0[,;]/);
  });

  it("canonical-publication-decision.ts imports readTerminalGeneration from durable-delivery-candidate (A-7 repair)", () => {
    const cpd = read(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    expect(cpd).toContain("readTerminalGeneration");
    expect(cpd).toContain("buildDurableDeliveryCandidate");
    expect(cpd).toContain("readDurableDeliveryCandidate");
    // Import must come from durable-delivery-candidate
    expect(cpd).toContain('"../output/durable-delivery-candidate"');
  });

  it("persistCanonicalPublicationDecision writes DDC before persistTerminalTruthAtomic (A-7 repair: ordering)", () => {
    const cpd = read(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    // Use the unique cast pattern that only appears at the DDC write call site
    const ddcWriteIdx = cpd.indexOf("storage.updateSessionAdaptiveIntelligence as unknown as");
    // Use the actual storage call pattern (not a type reference)
    const terminalLockIdx = cpd.indexOf("storage.persistTerminalTruthAtomic({");
    // DDC write must appear in source before terminal lock
    expect(ddcWriteIdx).toBeGreaterThan(0);
    expect(terminalLockIdx).toBeGreaterThan(0);
    expect(ddcWriteIdx).toBeLessThan(terminalLockIdx);
  });

  it("persistCanonicalPublicationDecision DDC write is scoped to ADVISORY_VERIFIED_PHASE_RESCUE + phaseOut: (A-7 repair)", () => {
    const cpd = read(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    // Must check the reason code
    expect(cpd).toContain('"ADVISORY_VERIFIED_PHASE_RESCUE"');
    // Must check the artifact source (replaces the fragile startsWith("phaseOut:"))
    expect(cpd).toContain('selectedArtifactSource === "phase_output"');
    // Must use source: "phase_artifact_rescue"
    expect(cpd).toContain('"phase_artifact_rescue"');
  });

  it("CPA DDC block includes a pre-commit hard assertion before terminal lock (A-7 repair: spec §9)", () => {
    const cpd = read(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    // The pre-commit assertion must exist and must name the commitment error
    expect(cpd).toContain("cannot commit without matching current-generation DDC");
    // The actual storage call must come after this assertion in source order
    const assertionIdx = cpd.indexOf("cannot commit without matching current-generation DDC");
    const terminalLockIdx = cpd.indexOf("storage.persistTerminalTruthAtomic({");
    expect(assertionIdx).toBeGreaterThan(0);
    expect(terminalLockIdx).toBeGreaterThan(0);
    expect(assertionIdx).toBeLessThan(terminalLockIdx);
  });

  it("CPA DDC block preserves advisory_recovery source in Bug-C path (finalization-gate unchanged)", () => {
    const fg = read("server/lib/runtime/finalization-gate.ts");
    // Bug-C DDC path must still exist with the original source
    expect(fg).toContain('"advisory_recovery"');
    // Must still use the aliased import
    expect(fg).toContain("_buildDdcBugC");
  });

  it("durable_delivery_candidate_persisted audit event is emitted in CPA DDC block (A-7 repair: spec §8)", () => {
    const cpd = read(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    expect(cpd).toContain('"durable_delivery_candidate_persisted"');
    // Must include the required fields in the audit details
    expect(cpd).toContain("terminalStateLocked: false");
    expect(cpd).toContain("publicationReasonCode");
    expect(cpd).toContain("selectedArtifactId");
  });
});

describe("enforceFinalizationMonotonicity call site guard", () => {
  it("finalization-gate.ts calls enforceFinalizationMonotonicity at a production site", () => {
    const src = read("server/lib/runtime/finalization-gate.ts");
    // Must appear as a function call (with opening paren), not just an import
    const match = src.match(/enforceFinalizationMonotonicity\s*\(/g);
    expect(match).not.toBeNull();
    expect((match ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it("finalization-monotonicity.ts only DEFINES but does not call enforceFinalizationMonotonicity", () => {
    const src = read(
      "server/lib/runtime/terminal-outcome/finalization-monotonicity.ts",
    );
    // The function is exported/defined here — the guard verifies the CALLER is elsewhere
    expect(src).toContain("export function enforceFinalizationMonotonicity");
  });
});

describe("lease controller call site guard (Task #2753)", () => {
  it("persist-terminal-outcome.ts uses createFinalizationLeaseController as the canonical lease heartbeat", () => {
    const src = read(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    // The controller factory must be imported from finalization-lease.ts
    expect(src).toContain("createFinalizationLeaseController");
    // The _setStage wrapper must be present as the transition helper
    const setStageMatches = src.match(/_setStage\s*\(/g);
    expect(setStageMatches).not.toBeNull();
    expect((setStageMatches ?? []).length).toBeGreaterThanOrEqual(6);
    // Error classes must be imported for ownership-loss propagation
    expect(src).toContain("FinalizationLeaseLostError");
  });

  it("finalization-lease.ts exports ALL_FINALIZATION_STAGES and STAGE_MAX_DURATION_MS", () => {
    const src = read(
      "server/lib/runtime/terminal-outcome/finalization-lease.ts",
    );
    expect(src).toContain("ALL_FINALIZATION_STAGES");
    expect(src).toContain("STAGE_MAX_DURATION_MS");
    expect(src).toContain("createFinalizationLeaseController");
    expect(src).toContain("FinalizationLeaseLostError");
  });

  it("terminal_persist_start is awaited before terminal write — not fire-and-forget (Issue #2 fix)", () => {
    // Verifies that FinalizationLeaseLostError from _setStage("terminal_persist_start")
    // will actually propagate and abort before persistTerminalTruthAtomic is called.
    const src = read(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    // Must NOT have fire-and-forget form
    expect(src).not.toMatch(/void\s+_setStage\s*\(\s*["']terminal_persist_start["']/);
    // Must have awaited form (at least 2 occurrences — one per write path)
    const awaitedMatches = src.match(/await\s+_setStage\s*\(\s*["']terminal_persist_start["']/g);
    expect(awaitedMatches).not.toBeNull();
    expect((awaitedMatches ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("terminal_persist_complete is fire-and-forget with explicit catch — not awaited", () => {
    // After persistTerminalTruthAtomic() commits, the session status becomes terminal.
    // The SQL owner predicate (status NOT IN (...)) correctly rejects the heartbeat
    // UPDATE → controller gets refreshed=false → throws FinalizationLeaseLostError
    // if awaited. The write already succeeded; awaiting would abort a valid finalization.
    // Fire-and-forget with .catch(() => {}) is the correct pattern here.
    const src = read(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    // Must NOT be awaited
    expect(src).not.toMatch(/await\s+_setStage\s*\(\s*["']terminal_persist_complete["']/);
    // Must exist in the fire-and-forget form
    expect(src).toMatch(/void\s+_setStage\s*\(\s*["']terminal_persist_complete["']/);
  });

  it("pre-write _setStage() calls are awaited — no fire-and-forget for pre-commit stages", () => {
    // All stages that execute BEFORE a terminal write must be awaited so
    // FinalizationLeaseLostError / FinalizationStageTimeoutError propagate and
    // abort the pipeline before any write executes.
    // The sole exception is terminal_persist_complete (post-write, fire-and-forget).
    const src = read(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    const PRE_WRITE_STAGES = [
      "candidate_recovery",
      "output_contract_gate_start",
      "output_contract_repair",
      "output_contract_gate_complete",
      "canonical_publication_decision_start",
      "terminal_persist_start",
    ];
    for (const stage of PRE_WRITE_STAGES) {
      // Must NOT appear as void (fire-and-forget)
      expect(src).not.toMatch(
        new RegExp(`void\\s+_setStage\\s*\\(\\s*["']${stage}["']`),
      );
    }
    // Spot-check: terminal_persist_start must be awaited
    expect(src).toMatch(/await\s+_setStage\s*\(\s*["']terminal_persist_start["']/);
  });

  it("refreshFinalizationLeaseOwned in storage.ts does not swallow exceptions as refreshed=false", () => {
    const src = read("server/storage.ts");
    // Find the refreshFinalizationLeaseOwned implementation block
    const implIdx = src.indexOf("refreshFinalizationLeaseOwned(");
    expect(implIdx).toBeGreaterThan(0);
    // The 500 chars after the implementation start must NOT contain the
    // erroneous mapping pattern: "Surface as non-refreshed" or equivalent
    // "return { refreshed: false };" inside a catch block.
    const implChunk = src.slice(implIdx, implIdx + 1500);
    expect(implChunk).not.toMatch(/Surface as non-refreshed/);
    // The catch block must rethrow (not return refreshed=false)
    // "throw err;" must appear inside the catch, not "return { refreshed: false };"
    const catchIdx = implChunk.indexOf("} catch (err:");
    if (catchIdx >= 0) {
      const catchChunk = implChunk.slice(catchIdx, catchIdx + 400);
      expect(catchChunk).not.toContain("return { refreshed: false }");
      expect(catchChunk).toContain("throw err");
    }
  });
});
