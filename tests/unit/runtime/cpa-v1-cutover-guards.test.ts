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
import { TERMINALIZATION_ELIGIBILITY_VERSION } from "../../../server/lib/runtime/terminalization-eligibility";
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

  it("current settled evidence treats $180K as $180,000 in bounded synthesis", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 88001,
      userInput:
        "I have $180K available and need bounded scenario math, assumptions, and a threshold.",
      candidateInventory: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      synthesisState: "completed",
      synthesisRequired: true,
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,
      missingCriticalInputs: [],
      executionSettled: true,
      unsettledPhaseIds: [],
      terminalizationEligibilityVersion: TERMINALIZATION_ELIGIBILITY_VERSION,
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.boundedBody).toContain("$180,000");
    expect(decision.boundedBody).not.toContain("Known amount: $180.");
    expect(decision.boundedBody).toMatch(/Labeled assumptions/i);
    expect(decision.boundedBody).toMatch(/Decision rule|threshold/i);
    expect(decision.boundedBody).toMatch(/Recommendation/i);
  });

  it("atomicFinalizeSession rejects positive selection and only delegates empty-body failure closure", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async atomicFinalizeSession(");
    const fnEnd = source.indexOf("// BUG-006: Atomic finalization claim gate", fnIndex);
    const fn = source.slice(fnIndex, fnEnd);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(fnEnd).toBeGreaterThan(fnIndex);
    expect(fn).toMatch(/if \(synth\)[\s\S]*positive finalization is not a storage decision/);
    expect(fn).toMatch(/persistNonDeliveryTerminalDecision\([\s\S]*publicationState: "failed"/);
    expect(fn).not.toMatch(/db\.update\(sessions\)|persistTerminalTruthAtomic|publicationState: "(?:certified|advisory)"/);
  });

  it("repairNullPublicationStates is diagnostic-only and cannot manufacture terminal authority", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async repairNullPublicationStates(");
    const fnEnd = source.indexOf("async createPhaseExecution(", fnIndex);
    const fn = source.slice(fnIndex, fnEnd);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(fnEnd).toBeGreaterThan(fnIndex);
    expect(fn).toMatch(/diagnostic-only|mutationApplied: false/);
    expect(fn).toMatch(/return 0/);
    expect(fn).not.toMatch(/db\.update|this\.persistTerminalTruthAtomic\(|\.set\(\{\s*publicationState/);
  });

  it("routes finalization is unconditionally CPA-only", () => {
    const source = readSource("server/routes.ts");
    const fnIndex = source.indexOf("async function gatedAtomicFinalize(");
    const fnEnd = source.indexOf("async function readCanonicalSessionLiveness(", fnIndex);
    const fn = source.slice(fnIndex, fnEnd);

    expect(fnIndex).toBeGreaterThanOrEqual(0);
    expect(fnEnd).toBeGreaterThan(fnIndex);
    expect(fn).toMatch(/runCanonicalPublicationForSession/);
    expect(fn).not.toMatch(/canonicalPublicationAuthorityV1|storage\.atomicFinalizeSession|_v2Persist|persistNonDeliveryTerminalDecision/);
  });

  it("finalization rescue is CPA-only: no flag guard, no V2 conditional, no atomicFinalizeSession", () => {
    // After the V2 collapse, finalization-rescue.ts is unconditionally CPA-only.
    // The flag guard, V2 conditional, and atomicFinalizeSession fallback were all
    // physically deleted. This test verifies the CPA-only invariant.
    const source = readSource("server/lib/runtime/finalization-rescue.ts");
    const cpaRunIndex = source.indexOf("runCanonicalPublicationForSession");
    const rescueIndex = source.indexOf("if (featureFlags.canonicalPublicationAuthorityV1");
    const v2Index = source.indexOf("if (isTerminalOutcomeV2Enabled())");
    const atomicIndex = source.indexOf("storage.atomicFinalizeSession");

    // CPA call must be present
    expect(cpaRunIndex).toBeGreaterThanOrEqual(0);
    // Flag guard, V2 conditional, and legacy fallback must be absent
    expect(rescueIndex).toBe(-1);
    expect(v2Index).toBe(-1);
    expect(atomicIndex).toBe(-1);
  });

  it("startup stuck-session recovery finalizes through CPA with no legacy fallback", () => {
    const source = readSource("server/index.ts");
    const loopIndex = source.indexOf("for (const s of stuckSessions)");
    const finalizingIndex = source.indexOf('if (s.status === "finalizing")', loopIndex);
    const branchEnd = source.indexOf("// Task #2257", finalizingIndex);
    const branch = source.slice(finalizingIndex, branchEnd);

    expect(loopIndex).toBeGreaterThanOrEqual(0);
    expect(finalizingIndex).toBeGreaterThan(loopIndex);
    expect(branchEnd).toBeGreaterThan(finalizingIndex);
    expect(branch).toMatch(/runCanonicalPublicationForSession/);
    expect(branch).toMatch(/canonicalPublicationDecisionId: persisted\.canonicalPublicationDecisionId/);
    expect(branch).not.toMatch(/canonicalPublicationAuthorityV1\)|if \(v2Enabled\)|_v2Persist|storage\.atomicFinalizeSession|updateSessionStatus/);
  });

  it("periodic finalization watchdog uses CPA for both rescue actions with no raw fallback", () => {
    const source = readSource("server/index.ts");
    const watchdogIndex = source.indexOf("const finalizationStallSweep = async () =>");
    const watchdogEnd = source.indexOf("const startupIntegrityScanSweep = async () =>", watchdogIndex);
    const watchdog = source.slice(watchdogIndex, watchdogEnd);
    const atomicActionIndex = watchdog.indexOf('if (decision.action === "atomic_finalize")');
    const forceActionIndex = watchdog.indexOf('} else if (decision.action === "force_failed")');
    const atomicBranch = watchdog.slice(atomicActionIndex, forceActionIndex);
    const forceBranch = watchdog.slice(forceActionIndex);

    expect(watchdogIndex).toBeGreaterThanOrEqual(0);
    expect(watchdogEnd).toBeGreaterThan(watchdogIndex);
    expect(atomicActionIndex).toBeGreaterThanOrEqual(0);
    expect(forceActionIndex).toBeGreaterThan(atomicActionIndex);
    expect(atomicBranch).toMatch(/reclaimStale[\s\S]*runCanonicalPublicationForSession/);
    expect(atomicBranch).toMatch(/canonicalTerminalReceiptConfirmed: true/);
    expect(forceBranch).toMatch(/runCanonicalPublicationForSession/);
    expect(forceBranch).toMatch(/forceCanonicalRuntimeFailureForSession/);
    expect(forceBranch).toMatch(/canonicalTerminalReceiptConfirmed: true/);
    expect(watchdog).not.toMatch(/canonicalPublicationAuthorityV1|_v2Persist|storage\.atomicFinalizeSession|updateSessionStatus/);
  });

  it("OCG CPA branch preserves candidate evidence before legacy discard/nulling", () => {
    const source = readSource("server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts");
    const ocgSection = source.indexOf("Task #2399 CPA-V1");
    const branchIndex = source.indexOf("if (featureFlags.canonicalPublicationAuthorityV1", ocgSection);
    const candidateIndex = source.indexOf("ocgRejectedCandidate", branchIndex);
    const discardIndex = source.indexOf("authorizeAnswerDiscard", branchIndex);
    const mirrorIndex = source.indexOf("const withholdMirror", branchIndex);

    expect(ocgSection).toBeGreaterThanOrEqual(0);
    expect(branchIndex).toBeGreaterThanOrEqual(0);
    expect(candidateIndex).toBeGreaterThan(branchIndex);
    expect(discardIndex).toBeGreaterThan(candidateIndex);
    expect(mirrorIndex).toBeGreaterThan(candidateIndex);
  });

  it("public response reads exact canonical publication without assembler collapse", () => {
    const forSession = readSource("server/lib/runtime/output/public-response-for-session.ts");
    const start = forSession.indexOf("export async function buildPublicResponseForSession(");
    const end = forSession.indexOf("export const EXPO_UNCERTS_MARKER", start);
    const publicReadPath = forSession.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(publicReadPath).toMatch(/getActivePublicationRecord|resolveCanonicalPublicDelivery/);
    expect(publicReadPath).toMatch(/answer: delivery\.body/);
    expect(publicReadPath).not.toMatch(/assemblePublicResponse|honest_failure|canonicalDecisionLocked|featureFlags/);
  });
});
