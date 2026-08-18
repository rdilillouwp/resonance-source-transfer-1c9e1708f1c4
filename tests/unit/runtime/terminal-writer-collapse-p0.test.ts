import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { TERMINAL_STATUSES } from "../../../server/lib/runtime/status-taxonomy";
import {
  STORAGE_TS_TERMINAL_WRITE_LEDGER,
  isSanctionedAtomicTerminalCallsite,
} from "../../../scripts/check-terminal-writer-uniqueness";
import {
  applyCanonicalPublicationCeiling,
  type CanonicalPublicationDecision,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

const ROOT = resolve(import.meta.dirname, "../../..");
const source = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  expect(from, `missing start marker: ${start}`).toBeGreaterThanOrEqual(0);
  expect(to, `missing end marker: ${end}`).toBeGreaterThan(from);
  return text.slice(from, to);
}

function lineOf(text: string, needle: string): number {
  const index = text.indexOf(needle);
  expect(index, `missing line needle: ${needle}`).toBeGreaterThanOrEqual(0);
  return text.slice(0, index).split("\n").length;
}

describe("P0 terminal writer collapse", () => {
  it("pins the exact six-state terminal taxonomy", () => {
    expect([...TERMINAL_STATUSES]).toEqual([
      "failed",
      "completed",
      "completed_with_errors",
      "knowledge_gap",
      "hardlocked",
      "hardlocked_reviewable",
    ]);
  });

  it("allow-lists only the three sites inside the single physical writer", () => {
    expect(STORAGE_TS_TERMINAL_WRITE_LEDGER).toHaveLength(1);
    expect(STORAGE_TS_TERMINAL_WRITE_LEDGER[0]).toMatchObject({
      method: "persistTerminalTruthAtomic",
      classification: "canonical-writer-internal",
    });
    expect(STORAGE_TS_TERMINAL_WRITE_LEDGER[0].sites).toHaveLength(3);
  });

  it("sanctions exact atomic-writer owners and rejects an arbitrary runtime caller", () => {
    const cpdPath = "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts";
    const persistPath = "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts";
    const storagePath = "server/storage.ts";
    const cpd = source(cpdPath);
    const persist = source(persistPath);
    const storage = source(storagePath);
    const cpdNeedle = "storage.persistTerminalTruthAtomic({";
    const persistNeedle = "storage.persistTerminalTruthAtomic({";
    const storageNeedle = "this.persistTerminalTruthAtomic({";

    expect(isSanctionedAtomicTerminalCallsite(
      cpdPath,
      lineOf(cpd, cpdNeedle),
      cpdNeedle,
    )).toBe(true);
    expect(isSanctionedAtomicTerminalCallsite(
      persistPath,
      lineOf(persist, persistNeedle),
      persistNeedle,
    )).toBe(true);
    expect(isSanctionedAtomicTerminalCallsite(
      storagePath,
      lineOf(storage, storageNeedle),
      storageNeedle,
    )).toBe(true);
    expect(isSanctionedAtomicTerminalCallsite(
      "server/routes.ts",
      123,
      "await storage.persistTerminalTruthAtomic({",
    )).toBe(false);
  });

  it("retires positive behavior from atomicFinalizeSession", () => {
    const storage = source("server/storage.ts");
    const block = between(
      storage,
      "  async atomicFinalizeSession(",
      "  // BUG-006: Atomic finalization claim gate",
    );
    expect(block).toContain("positive finalization is not a storage decision");
    expect(block.indexOf("if (synth)")).toBeLessThan(
      block.indexOf("persistNonDeliveryTerminalDecision"),
    );
    expect(block).not.toContain('publicationState: "certified"');
    expect(block).not.toContain('publicationState: "advisory"');
  });

  it("rejects generic terminal mutators before any partial session update", () => {
    const storage = source("server/storage.ts");
    const status = between(storage, "  async updateSessionStatus(", "  async tryUpdateSessionStatus(");
    const publication = between(
      storage,
      "  async updateSessionPublicationState(",
      "  async updateSessionMergedCapabilityDocument(",
    );
    const finalization = between(
      storage,
      "  async updateSessionFinalizationStatus(",
      "  async updateSessionTerminalAssessment(",
    );

    expect(status.indexOf("TERMINAL_GUARD_STATUS_SET.has(status as never)")).toBeLessThan(
      status.indexOf(".update(sessions)"),
    );
    expect(status).toContain('status === "degraded"');
    expect(status).toContain("throw new Error(message)");
    expect(publication).toContain("is retired");
    expect(publication).not.toContain(".update(sessions)");
    expect(finalization).toContain("is retired");
    expect(finalization).not.toContain(".update(sessions)");
  });

  it("keeps failure diagnostics inside the winning terminal transaction", () => {
    const storage = source("server/storage.ts");
    const markFailed = between(
      storage,
      "  async markSessionFailedWithRetry(",
      "  async repairNullPublicationStates(",
    );
    expect(markFailed).not.toContain(".update(sessions)");
    expect(markFailed).toContain("currentPhaseIndex: phaseIndex");
    expect(markFailed).toContain("standardError: errorMessage");
    expect(markFailed).toContain("isSuccessfulTerminalTruthWriteReceipt(receipt)");
    expect(markFailed).toContain("durable.terminalDecisionId !== receipt.canonicalPublicationDecisionId");
    expect(markFailed).toContain("durable.terminalDecisionBodySha256 !== receipt.selectedBodySha256");

    const atomicWriter = between(
      storage,
      "  async persistTerminalTruthAtomic(",
      "  async updateSessionFinalizationStatus(",
    );
    expect(atomicWriter).toContain("payload.currentPhaseIndex");
    expect(atomicWriter).toContain("payload.standardError");
  });

  it("uses empty-body non-delivery tuples and preserves hardlock subtype truth", () => {
    const storage = source("server/storage.ts");
    const helper = between(
      storage,
      "  async persistNonDeliveryTerminalDecision(",
      "  async atomicFinalizeSession(",
    );
    expect(helper).toContain('publicationState: "withheld" | "failed"');
    expect(helper).toContain('const exactBody = ""');
    expect(helper).toContain("const publicBody = null");
    expect(helper).toContain('targetStatus: "hardlocked"');
    expect(helper).toContain('targetStatus: "hardlocked_reviewable"');
    expect(helper).toContain('terminalClass === "hardlocked"');
    expect(helper).toContain('args.publicationState !== "withheld"');
    expect(helper).not.toContain('publicationState: "certified"');
    expect(helper).not.toContain('publicationState: "advisory"');
  });

  it("gates stale cleanup refunds and success logs on a confirmed receipt", () => {
    const storage = source("server/storage.ts");
    const cleanup = between(
      storage,
      "  async cleanupStaleSessions(): Promise<number>",
      "  async cleanupStaleInviteCodes(",
    );
    const commit = cleanup.indexOf("const terminalCommitted =");
    const reject = cleanup.indexOf("if (!terminalCommitted)");
    const refund = cleanup.indexOf("restoreSessionCredits");
    const successAudit = cleanup.indexOf("WATCHDOG_CANONICAL_FAILURE_CLOSURE");
    expect(commit).toBeGreaterThanOrEqual(0);
    expect(reject).toBeGreaterThan(commit);
    expect(refund).toBeGreaterThan(reject);
    expect(successAudit).toBeGreaterThan(reject);
  });

  it("routes startup/watchdog success audit through confirmed canonical outcomes", () => {
    const index = source("server/index.ts");
    expect(index).not.toContain("legacyWriteSessionStatusColumns(");
    expect(index).not.toContain("atomicFinalizeSession(");
    expect(index).toContain("canonicalTerminalReceiptConfirmed: true");
    expect(index).toContain("if (committed)");
    expect(index).toContain("if (forced.persisted)");
    expect(index).toContain("if (!forced.persisted)");

    const routes = source("server/routes.ts");
    expect(routes).not.toContain("storage.persistTerminalTruthAtomic({");
    expect(routes).toContain("storage.persistNonDeliveryTerminalDecision({");
    const ancient = between(
      routes,
      "const _terminalReceiptConfirmed = await persistRouteFailureReceipt({",
      "[WATCHDOG-RECOVERY][C-ABANDON]",
    );
    expect(ancient.indexOf("if (!_terminalReceiptConfirmed)")).toBeLessThan(
      ancient.indexOf("watchdog_ancient_session_permanently_abandoned"),
    );
    expect(routes).toContain("if (fastFailClosure?.persisted !== true)");
    expect(routes).toContain("if (!_safetyOutcome.terminalReceiptConfirmed)");
    expect(routes).toContain("const hardlockReceiptConfirmed = hardlockResult?.applied === true");

    const sequentialCatch = between(
      routes,
      "    let failureReceiptConfirmed = false;",
      "    console.error(`[SEQ] Session ${sessionId} loop terminated",
    );
    const sequentialReject = sequentialCatch.indexOf("if (!failureReceiptConfirmed)");
    expect(sequentialReject).toBeGreaterThanOrEqual(0);
    expect(sequentialCatch.indexOf("restoreSessionCredits", sequentialReject)).toBeGreaterThan(sequentialReject);
    expect(sequentialCatch.indexOf("completion_email_sent", sequentialReject)).toBeGreaterThan(sequentialReject);

    const staleHelper = between(
      routes,
      "async function ensureStaleWatchdogTerminalClosure(",
      "async function runSequentialLoop(",
    );
    expect(staleHelper).toContain("terminalized: closure.persisted === true");
    expect(routes).toContain("if (!_staleRestartClaim.terminalized) continue;");
    expect(routes).toContain("if (!_escalationClaim.terminalized) continue;");

    const startupInterrupted = between(
      routes,
      "const interruptedFailureReceiptConfirmed = await persistRouteFailureReceipt({",
      "      const alreadyProcessedIds = new Set(",
    );
    expect(startupInterrupted.indexOf("if (!interruptedFailureReceiptConfirmed)")).toBeLessThan(
      startupInterrupted.indexOf("restoreSessionCredits"),
    );
  });

  it("makes null-publication repair diagnostic-only and orphan claim non-terminal", () => {
    const storage = source("server/storage.ts");
    const repair = between(
      storage,
      "  async repairNullPublicationStates(",
      "  async createPhaseExecution(",
    );
    expect(repair).not.toContain(".update(sessions)");
    expect(repair).toContain("terminal_receipt_invariant_violation_detected");

    const orphan = source("server/lib/runtime/terminal-outcome/orphan-recovery-sweep.ts");
    expect(orphan).toContain(".set({ standardError: reason, updatedAt: new Date() })");
    expect(orphan).not.toContain(".set({ failureReason: reason");
    expect(orphan).toContain("persistCanonicalOutcome");
    expect(orphan).not.toContain("persistV1Outcome");
    expect(orphan).not.toContain("isV2Enabled");
  });
});

describe("canonical advisory ceiling", () => {
  it("preserves the exact ranked winner but re-derives state-dependent seals", () => {
    const decision = {
      publicationClass: "substantive",
      publicationState: "certified",
      selectedArtifactId: "synth:1",
      selectedArtifactSource: "synthesis",
      selectedBody: "A sufficiently substantive selected answer body.",
      selectedBodySha256: "a".repeat(64),
      canonicalPublicationDecisionId: "certified-id",
      selectedCandidateFitness: { eligible: true, score: 10 },
      precommitEvidence: { contractVersion: "test" },
      reasonCode: "SAFE_SUBSTANTIVE_CANDIDATE",
      terminalStatus: "completed",
      evidence: {},
      boundedBody: null,
      decidedAt: "2026-08-18T00:00:00.000Z",
    } as unknown as CanonicalPublicationDecision;

    const capped = applyCanonicalPublicationCeiling(
      decision,
      "advisory",
      "caller requested advisory",
    );
    expect(capped).not.toBe(decision);
    expect(capped).toMatchObject({
      publicationState: "advisory",
      terminalStatus: "completed_with_errors",
      reasonCode: "caller requested advisory",
      selectedBody: decision.selectedBody,
      selectedBodySha256: decision.selectedBodySha256,
      selectedCandidateFitness: decision.selectedCandidateFitness,
      canonicalPublicationDecisionId: null,
      precommitEvidence: null,
    });
    expect(applyCanonicalPublicationCeiling(decision)).toBe(decision);
  });
});
