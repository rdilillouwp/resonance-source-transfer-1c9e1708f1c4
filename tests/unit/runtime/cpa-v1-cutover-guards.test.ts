import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { normalizeMoneyAmounts } from "../../../server/lib/runtime/terminal-outcome/money-normalization";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const readSource = (relativePath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

describe("CPA-V1 cutover guards", () => {
  it.each([
    ["$180K", 180_000],
    ["$180k", 180_000],
    ["180K", 180_000],
    ["$1.2M", 1_200_000],
    ["1.2 million", 1_200_000],
    ["$250,000", 250_000],
  ])("normalizes %s as %d", (input, expected) => {
    expect(normalizeMoneyAmounts(input)).toContain(expected);
  });

  it("production CPA bounded synthesis treats $180K as $180,000, not $180", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 88001,
      userInput:
        "I have $180K available and need a bounded go/no-go recommendation with assumptions, scenario, and threshold.",
      candidateInventory: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,
      missingCriticalInputs: [],
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.boundedBody).toContain("$180,000");
    expect(decision.boundedBody).not.toContain("Known amount: $180.");
    expect(decision.boundedBody).toMatch(/Labeled assumptions/i);
    expect(decision.boundedBody).toMatch(/Decision rule|threshold/i);
    expect(decision.boundedBody).toMatch(/Recommendation/i);
  });

  it("atomicFinalizeSession is guarded before direct terminal writes", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async atomicFinalizeSession(");
    const guardIndex = source.indexOf('await this.assertCpaDirectTerminalWriteAllowed(id, "atomicFinalizeSession")', fnIndex);
    const firstWriteIndex = source.indexOf("db.update(sessions)", fnIndex);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(guardIndex).toBeGreaterThan(fnIndex);
    expect(firstWriteIndex).toBeGreaterThan(guardIndex);
  });

  it("repairNullPublicationStates skips CPA-V1 new sessions before repair writes", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async repairNullPublicationStates(");
    const guardIndex = source.indexOf("skipped under CPA-V1", fnIndex);
    const writeIndex = source.indexOf(".set({ publicationState: targetPublicationState", fnIndex);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(guardIndex).toBeGreaterThan(fnIndex);
    expect(writeIndex).toBeGreaterThan(guardIndex);
  });

  it("routes finalization delegates to CPA before atomicFinalizeSession", () => {
    const source = readSource("server/routes.ts");
    const fnIndex = source.indexOf("async function gatedAtomicFinalize(");
    const cpaIndex = source.indexOf("runCanonicalPublicationForSession", fnIndex);
    const atomicIndex = source.indexOf("storage.atomicFinalizeSession", fnIndex);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(cpaIndex).toBeGreaterThan(fnIndex);
    expect(atomicIndex).toBeGreaterThan(cpaIndex);
  });

  it("finalization rescue is CPA-only: no flag guard, no V2 conditional, no atomicFinalizeSession", () => {
    // After the V2 collapse, finalization-rescue.ts is unconditionally CPA-only.
    // The flag guard, V2 conditional, and atomicFinalizeSession fallback were all
    // physically deleted. This test verifies the CPA-only invariant.
    const source = readSource("server/lib/runtime/finalization-rescue.ts");
    const cpaRunIndex = source.indexOf("runCanonicalPublicationForSession");
    const rescueIndex = source.indexOf("if (featureFlags.canonicalPublicationAuthorityV1)");
    const v2Index = source.indexOf("if (isTerminalOutcomeV2Enabled())");
    const atomicIndex = source.indexOf("storage.atomicFinalizeSession");

    // CPA call must be present
    expect(cpaRunIndex).toBeGreaterThanOrEqual(0);
    // Flag guard, V2 conditional, and legacy fallback must be absent
    expect(rescueIndex).toBe(-1);
    expect(v2Index).toBe(-1);
    expect(atomicIndex).toBe(-1);
  });

  it("startup stuck-session recovery delegates finalizing sessions to CPA before V2 recovery", () => {
    const source = readSource("server/index.ts");
    const loopIndex = source.indexOf("for (const s of stuckSessions)");
    const finalizingIndex = source.indexOf('if (s.status === "finalizing")', loopIndex);
    const cpaFlagIndex = source.indexOf("featureFlags.canonicalPublicationAuthorityV1", finalizingIndex);
    const cpaRunIndex = source.indexOf("runCanonicalPublicationForSession", cpaFlagIndex);
    const v2Index = source.indexOf("if (v2Enabled)", finalizingIndex);
    const atomicIndex = source.indexOf("storage.atomicFinalizeSession", finalizingIndex);

    expect(loopIndex).toBeGreaterThanOrEqual(0);
    expect(finalizingIndex).toBeGreaterThan(loopIndex);
    expect(cpaFlagIndex).toBeGreaterThan(finalizingIndex);
    expect(cpaRunIndex).toBeGreaterThan(cpaFlagIndex);
    expect(v2Index).toBeGreaterThan(cpaRunIndex);
    expect(atomicIndex).toBeGreaterThan(cpaRunIndex);
  });

  it("periodic finalization watchdog delegates both rescue actions to CPA before V2 persistence", () => {
    const source = readSource("server/index.ts");
    const watchdogIndex = source.indexOf("const finalizationStallSweep = async () =>");
    const atomicActionIndex = source.indexOf('if (decision.action === "atomic_finalize")', watchdogIndex);
    const reclaimIndex = source.indexOf("await _reclaimStale", atomicActionIndex);
    const atomicCpaIndex = source.indexOf("featureFlags.canonicalPublicationAuthorityV1", reclaimIndex);
    const atomicCpaRunIndex = source.indexOf("runCanonicalPublicationForSession", atomicCpaIndex);
    const atomicV2PersistIndex = source.indexOf("_v2Persist(storage, outcome)", atomicActionIndex);

    const forceActionIndex = source.indexOf('} else if (decision.action === "force_failed")', watchdogIndex);
    const forceCpaIndex = source.indexOf("featureFlags.canonicalPublicationAuthorityV1", forceActionIndex);
    const forceCpaRunIndex = source.indexOf("runCanonicalPublicationForSession", forceCpaIndex);
    const forceV2PersistIndex = source.indexOf("_v2Persist(storage, failureOutcome)", forceActionIndex);

    expect(watchdogIndex).toBeGreaterThanOrEqual(0);
    expect(atomicActionIndex).toBeGreaterThan(watchdogIndex);
    expect(reclaimIndex).toBeGreaterThan(atomicActionIndex);
    expect(atomicCpaIndex).toBeGreaterThan(reclaimIndex);
    expect(atomicCpaRunIndex).toBeGreaterThan(atomicCpaIndex);
    expect(atomicV2PersistIndex).toBeGreaterThan(atomicCpaRunIndex);

    expect(forceActionIndex).toBeGreaterThan(watchdogIndex);
    expect(forceCpaIndex).toBeGreaterThan(forceActionIndex);
    expect(forceCpaRunIndex).toBeGreaterThan(forceCpaIndex);
    expect(forceV2PersistIndex).toBeGreaterThan(forceCpaRunIndex);
  });

  it("OCG CPA branch preserves candidate evidence before legacy discard/nulling", () => {
    const source = readSource("server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts");
    const ocgSection = source.indexOf("Task #2399 CPA-V1");
    const branchIndex = source.indexOf("if (featureFlags.canonicalPublicationAuthorityV1)", ocgSection);
    const candidateIndex = source.indexOf("ocgRejectedCandidate", branchIndex);
    const discardIndex = source.indexOf("authorizeAnswerDiscard", branchIndex);
    const mirrorIndex = source.indexOf("const withholdMirror", branchIndex);

    expect(ocgSection).toBeGreaterThanOrEqual(0);
    expect(branchIndex).toBeGreaterThanOrEqual(0);
    expect(candidateIndex).toBeGreaterThan(branchIndex);
    expect(discardIndex).toBeGreaterThan(candidateIndex);
    expect(mirrorIndex).toBeGreaterThan(candidateIndex);
  });

  it("CPA public response path serves locked canonical body without honest_failure collapse", () => {
    const forSession = readSource("server/lib/runtime/output/public-response-for-session.ts");
    const assembler = readSource("server/lib/runtime/output/public-response-assembler.ts");
    const readBranch = forSession.indexOf("canonicalDecisionLocked");
    const assemblerBranch = assembler.indexOf("if (canonicalDecisionLocked)");
    const assemblerReturn = assembler.indexOf("return draft;", assemblerBranch);
    const assemblerLockedBlock = assembler.slice(assemblerBranch, assemblerReturn);

    expect(readBranch).toBeGreaterThanOrEqual(0);
    expect(assemblerBranch).toBeGreaterThanOrEqual(0);
    expect(assemblerLockedBlock).not.toMatch(/honest_failure|applyEvidenceBasis|downgraded/i);
    expect(assemblerLockedBlock).toMatch(/canonicalDecisionLocked\.finalAnswer/);
  });
});
