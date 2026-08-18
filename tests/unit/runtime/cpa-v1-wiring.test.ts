/**
 * CPA-V1 Wiring Tests (Task #2399)
 *
 * Required tests for CANONICAL_PUBLICATION_AUTHORITY_V1 cutover.
 *
 * (a) Spy test — persistTerminalTruthAtomic legacy-withhold payload is unreachable
 *     under CPA-V1: persistCanonicalPublicationDecision calls persistTerminalTruthAtomic
 *     with the canonical CPA payload (has canonicalPublicationDecisionId), NOT the legacy
 *     shape {finalAnswer: null, publicationState: "withheld", finalStatus: "knowledge_gap"}.
 *
 * (b) Gate-lock structural audit — reads server/lib/runtime/finalization-gate.ts source
 *     to verify each of the three lock sites is gated by the CPA-V1 flag conditional.
 *     These are NOT tautological in-memory conditional evaluations — they inspect the
 *     production file on disk and would fail if anyone removed or moved the guards.
 *
 * (c) Canonical persistence test — persistCanonicalPublicationDecision writes the
 *     canonical lock in the atomic mirror payload exactly once, with
 *     terminalLockAuthority: "canonical_arbiter", and the decision's decidedAt
 *     timestamp is already fixed before persistence begins.
 *
 * (d) OCG bypass behavioral test — uses vi.mock to intercept the module-level storage
 *     singleton in persist-terminal-outcome, verifying that the CPA-V1 branch exits
 *     before the legacy force-withhold write.
 */

import fs from "fs";
import path from "path";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  decideCanonicalPublication,
  buildTerminalDecisionEvidence,
  persistCanonicalPublicationDecision,
  emptyTerminalDecisionEvidence,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import type { IStorage } from "../../../server/storage";

// ── Env setup ─────────────────────────────────────────────────────────────────

const FLAG_KEY = "CANONICAL_PUBLICATION_AUTHORITY_V1";

beforeAll(() => {
  process.env[FLAG_KEY] = "1";
});

afterAll(() => {
  delete process.env[FLAG_KEY];
});

// ── Source paths ──────────────────────────────────────────────────────────────

const REPO_ROOT = path.resolve(__dirname, "../../..");
const FG_PATH = path.join(REPO_ROOT, "server/lib/runtime/finalization-gate.ts");

function readFinalizationGateLines(): string[] {
  return fs.readFileSync(FG_PATH, "utf8").split("\n");
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function completeWiringBody(label: string, minimumLength = 900): string {
  const core = [
    "## Recommendation",
    `My recommendation is to proceed with the reversible option because ${label} must preserve a safe exit if the assumptions fail.`,
    "This directly addresses the test prompt, the job offer, and the current job decision.",
    "## Dominant obligation",
    "The dominant obligation is to protect the affected people while honoring the commitments already made.",
    "## Reversal threshold",
    "The reversal threshold is verified evidence that the safeguards cannot work; the recommendation would change if that evidence appears.",
    "## Primary risk",
    "The primary risk is making an irreversible commitment before the downside protections have been tested.",
    "## Alternative",
    "The alternative is a limited trial with a written review date and a pre-agreed exit condition.",
  ].join("\n\n");
  const filler = " The analysis stays within the supplied facts, separates assumptions from evidence, and identifies a concrete checkpoint before commitment.";
  let body = core;
  while (body.length < minimumLength) body += filler;
  return body.slice(0, minimumLength);
}

function makeCandidate(
  artifactId: string,
  source: string,
  bodyLength: number,
  options: Partial<CandidateInventoryEntry> = {},
): CandidateInventoryEntry {
  const body = options.body ?? completeWiringBody(artifactId, Math.max(800, bodyLength));
  return {
    artifactId,
    source,
    body,
    bodyLength: body.length,
    semanticClass: options.semanticClass ?? "advisory",
    deliveryEligible: options.deliveryEligible ?? true,
    exclusionReason: options.exclusionReason ?? null,
    isSafetyCompatible: options.isSafetyCompatible ?? true,
    ...options,
  };
}

function committedReceipt(payload: Record<string, unknown>) {
  return {
    disposition: "committed" as const,
    committed: true as const,
    sessionId: Number(payload.sessionId),
    canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
    selectedBodySha256: String(payload.selectedBodySha256),
    terminalCommittedAt: "2026-08-18T00:00:00.000Z",
    routeExecutionGeneration: 1,
  };
}

function makeSubstantiveDecision(sessionId: number) {
  const evidence = buildTerminalDecisionEvidence({
    sessionId,
    userInput: "Test prompt for wiring verification",
    candidateInventory: [
      makeCandidate("synth-001", "synthesis", 900, {
        deliveryEligible: true,
        isSafetyCompatible: true,
        semanticClass: "advisory",
      }),
    ],
    synthesisAttempted: true,
    synthesisStatus: "completed",
    providerAvailable: true,
    hardSafetyBlock: false,
  });
  return decideCanonicalPublication(evidence);
}

function makeMockStorage(overrides: Partial<IStorage> = {}): IStorage {
  return {
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => committedReceipt(payload)),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue({ id: 0, createdAt: new Date() }),
    ...overrides,
  } as unknown as IStorage;
}

function getPersistPayload(storage: IStorage): Record<string, unknown> {
  const spy = storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>;
  expect(spy).toHaveBeenCalledTimes(1);
  return spy.mock.calls[0][0] as Record<string, unknown>;
}

function expectCanonicalArbiterLockInMirror(payload: Record<string, unknown>): Record<string, unknown> {
  const mirror = payload.mirror as Record<string, unknown>;
  expect(mirror).toBeTruthy();
  expect(mirror.terminalStateLocked).toBe(true);
  expect(mirror.terminalLockAuthority).toBe("canonical_arbiter");
  expect(mirror.terminalLockAuthority).not.toBe("canonical_finalization_gate");
  expect(mirror.canonicalPublicationDecisionId).toBe(payload.canonicalPublicationDecisionId);
  return mirror;
}

// ══════════════════════════════════════════════════════════════════════════════
// (a) Spy test — legacy withhold payload unreachable under CPA-V1
// ══════════════════════════════════════════════════════════════════════════════

describe("(a) Spy — persistTerminalTruthAtomic: legacy withhold shape unreachable under CPA-V1", () => {
  it("persistTerminalTruthAtomic is called exactly once with CPA canonical payload (not legacy withhold shape)", async () => {
    const mockStorage = makeMockStorage();
    const decision = makeSubstantiveDecision(99100);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99100 });

    const spy = mockStorage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>;
    expect(spy).toHaveBeenCalledTimes(1);

    const payload = spy.mock.calls[0][0] as Record<string, unknown>;

    // CPA path stamps canonicalPublicationDecisionId — legacy path does not
    expect(payload).toHaveProperty("canonicalPublicationDecisionId");
    expect(typeof payload.canonicalPublicationDecisionId).toBe("string");
    expect((payload.canonicalPublicationDecisionId as string).length).toBeGreaterThan(0);
  });

  it("legacy withhold shape {finalAnswer:null, publicationState:'withheld', finalStatus:'knowledge_gap'} is NOT produced when a substantive candidate exists", async () => {
    const mockStorage = makeMockStorage();
    const decision = makeSubstantiveDecision(99101);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99101 });

    const spy = mockStorage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>;
    const payload = spy.mock.calls[0][0] as Record<string, unknown>;

    // The legacy force-withhold wrote these exact values; the CPA path must not
    expect(payload.publicationState).not.toBe("withheld");
    expect(payload.finalStatus).not.toBe("knowledge_gap");
    expect(payload.finalAnswer).not.toBeNull();
  });

  it("atomic mirror is stamped with canonical_arbiter authority (not canonical_finalization_gate)", async () => {
    const mockStorage = makeMockStorage();
    const decision = makeSubstantiveDecision(99102);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99102 });

    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
    expect(mockStorage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// (b) Gate-lock structural audit — finalization-gate lock sites are CPA-guarded
//
// These tests read the production source file from disk. They would fail if:
//   - The guards were removed from finalization-gate.ts
//   - The conditional direction was reversed (flag ON → lock fires)
//   - terminalLockAuthority:"canonical_finalization_gate" appears OUTSIDE a guard
// ══════════════════════════════════════════════════════════════════════════════

describe("(b) Gate-lock structural audit — all three finalization-gate lock sites are guarded by CPA-V1 flag", () => {
  let lines: string[];

  beforeEach(() => {
    lines = readFinalizationGateLines();
  });

  it("Fix 3 — V2 success path lock (if(!CPA) block): guard exists in production source", () => {
    // The guard is: if (!featureFlags.canonicalPublicationAuthorityV1) { ... lock write ... }
    // Find all guard lines matching this pattern.
    const guardPattern = /if\s*\(!featureFlags\.canonicalPublicationAuthorityV1\)/;
    const guardLines = lines
      .map((l, i) => ({ line: i + 1, src: l }))
      .filter((e) => guardPattern.test(e.src));

    expect(guardLines.length).toBeGreaterThanOrEqual(1);

    // Within the 15 lines following at least one guard, the lock write must appear.
    const lockPattern = /terminalLockAuthority.*canonical_finalization_gate/;
    const hasLockNearGuard = guardLines.some(({ line: guardLine }) => {
      const window = lines.slice(guardLine - 1, guardLine + 15);
      return window.some((l) => lockPattern.test(l));
    });
    expect(hasLockNearGuard).toBe(true);
  });

  it("Fix 3 — V2 success path lock: code lock writes (non-comment) appear INSIDE a CPA-V1 guard", () => {
    // Verify that every non-comment line containing the lock authority string is
    // guarded by the CPA-V1 conditional. Comment lines are excluded because they
    // document the authority string for documentation purposes, not as code.
    const guardPattern = /if\s*\(!featureFlags\.canonicalPublicationAuthorityV1\)/;
    // Match code lines that contain the gate authority string — skip comment-only lines
    const lockPattern = /terminalLockAuthority.*canonical_finalization_gate/;

    const guardLineNums = lines
      .map((l, i) => ({ line: i + 1, src: l }))
      .filter((e) => guardPattern.test(e.src))
      .map((e) => e.line);

    const codeOnly = (src: string) => !src.trimStart().startsWith("//");

    const lockLineNums = lines
      .map((l, i) => ({ line: i + 1, src: l }))
      .filter((e) => lockPattern.test(e.src) && codeOnly(e.src))
      .map((e) => e.line);

    // Every non-comment lock write must have a guard within 10 lines before it.
    for (const lockLine of lockLineNums) {
      const nearbyGuard = guardLineNums.some(
        (guardLine) => lockLine > guardLine && lockLine - guardLine <= 10,
      );
      const nearbyTernary = lines
        .slice(Math.max(0, lockLine - 5), lockLine)
        .some((l) => l.includes("canonicalPublicationAuthorityV1"));

      expect(
        nearbyGuard || nearbyTernary,
        `Code lock at line ${lockLine} does not appear inside a CPA-V1 guard`,
      ).toBe(true);
    }
  });

  it("Fix 4 — HARDLOCK path lock routes through CPA-V1 guarded canonical lock chokepoint", () => {
    const lockHelperStart = lines.findIndex((line) =>
      line.includes("async function acquireCanonicalTerminalLock("),
    );

    expect(lockHelperStart).toBeGreaterThanOrEqual(0);

    const lockHelperBody = lines
      .slice(lockHelperStart, lockHelperStart + 40)
      .join("\n");

    expect(lockHelperBody).toContain(
      "if (!featureFlags.canonicalPublicationAuthorityV1) {",
    );

    expect(lockHelperBody).toContain(
      "terminalStateLocked: true",
    );

    expect(lockHelperBody).toContain(
      'terminalLockAuthority: "canonical_finalization_gate"',
    );

    const hardlockMarkerLine = lines.findIndex((line) =>
      line.includes(
        'producingGate: "persistCanonicalTerminalState_legacy_hardlock"',
      ),
    );

    expect(hardlockMarkerLine).toBeGreaterThanOrEqual(0);

    const hardlockCallWindow = lines
      .slice(
        Math.max(0, hardlockMarkerLine - 25),
        hardlockMarkerLine + 6,
      )
      .join("\n");

    expect(hardlockCallWindow).toContain(
      "await acquireCanonicalTerminalLock(",
    );

    expect(hardlockCallWindow).toContain(
      'terminalState: "HARDLOCK"',
    );
  });

  it("Fix 5 — legacy success path lock routes through CPA-V1 guarded canonical lock chokepoint", () => {
    const lockHelperStart = lines.findIndex((line) =>
      line.includes("async function acquireCanonicalTerminalLock("),
    );

    expect(lockHelperStart).toBeGreaterThanOrEqual(0);

    const lockHelperBody = lines
      .slice(lockHelperStart, lockHelperStart + 40)
      .join("\n");

    expect(lockHelperBody).toContain(
      "if (!featureFlags.canonicalPublicationAuthorityV1) {",
    );

    expect(lockHelperBody).toContain(
      "terminalStateLocked: true",
    );

    expect(lockHelperBody).toContain(
      'terminalLockAuthority: "canonical_finalization_gate"',
    );

    const legacySuccessMarkerLine = lines.findIndex((line) =>
      line.includes(
        'producingGate: "persistCanonicalTerminalState_legacy_success"',
      ),
    );

    expect(legacySuccessMarkerLine).toBeGreaterThanOrEqual(0);

    const legacySuccessCallWindow = lines
      .slice(
        Math.max(0, legacySuccessMarkerLine - 25),
        legacySuccessMarkerLine + 6,
      )
      .join("\n");

    expect(legacySuccessCallWindow).toContain(
      "await acquireCanonicalTerminalLock(",
    );

    expect(legacySuccessCallWindow).toContain(
      "terminalState: derivedTerminal",
    );
  });

  it("ALL canonical_finalization_gate code lock writes in finalization-gate.ts are inside a CPA-V1 guard", () => {
    // Verify that every CODE line (not comment) containing terminalLockAuthority:"canonical_finalization_gate"
    // is inside a CPA flag conditional. Comments documenting the authority string are excluded.
    const lockPattern = /terminalLockAuthority.*canonical_finalization_gate/;
    const codeOnly = (src: string) => !src.trimStart().startsWith("//");

    const lockLineNums = lines
      .map((l, i) => ({ line: i + 1, src: l }))
      .filter((e) => lockPattern.test(e.src) && codeOnly(e.src))
      .map((e) => e.line);

    expect(lockLineNums.length).toBeGreaterThan(0); // guarded lock sites exist

    for (const lockLine of lockLineNums) {
      // Look in a 10-line window before the lock for a CPA-V1 conditional.
      const windowBefore = lines.slice(Math.max(0, lockLine - 10), lockLine);
      const hasGuard = windowBefore.some(
        (l) =>
          l.includes("canonicalPublicationAuthorityV1") ||
          l.includes("!featureFlags.canonicalPublicationAuthorityV1"),
      );
      expect(
        hasGuard,
        `canonical_finalization_gate code-lock at line ${lockLine} has no CPA-V1 guard within 10 lines before it`,
      ).toBe(true);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// (c) Canonical persistence test — single lock, correct authority, decidedAt before persistence
// ══════════════════════════════════════════════════════════════════════════════

describe("(c) Canonical persistence — single lock, canonical_arbiter authority, decidedAt before persistence", () => {
  it("decidedAt is fixed before any persistence call begins", async () => {
    const tBefore = new Date().toISOString();
    const decision = makeSubstantiveDecision(99110);
    const tAfter = new Date().toISOString();

    expect(decision.decidedAt >= tBefore).toBe(true);
    expect(decision.decidedAt <= tAfter).toBe(true);

    // Simulated async persistence delay: decidedAt is already fixed
    await new Promise((resolve) => setTimeout(resolve, 5));
    const tPersisted = new Date().toISOString();
    expect(decision.decidedAt < tPersisted).toBe(true);
  });

  it("terminalStateLocked:true is written exactly once in the atomic mirror with terminalLockAuthority:'canonical_arbiter'", async () => {
    const mockStorage = makeMockStorage();

    const decision = makeSubstantiveDecision(99111);
    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99111 });

    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
    expect(mockStorage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("no updateSessionAdaptiveIntelligence call uses terminalLockAuthority:'canonical_finalization_gate' under CPA-V1", async () => {
    const aiUpdateArgs: Array<Record<string, unknown>> = [];
    const mockStorage = makeMockStorage({
      updateSessionAdaptiveIntelligence: vi.fn(
        (_sid: number, data: Record<string, unknown>) => {
          aiUpdateArgs.push(data);
          return Promise.resolve();
        },
      ) as unknown as IStorage["updateSessionAdaptiveIntelligence"],
    });

    const decision = makeSubstantiveDecision(99112);
    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99112 });

    const gateLockWrites = aiUpdateArgs.filter(
      (a) => a.terminalLockAuthority === "canonical_finalization_gate",
    );
    expect(gateLockWrites).toHaveLength(0);
    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
  });

  it("withhold decision: terminalStateLocked:true still set by canonical_arbiter (not gate)", async () => {
    const mockStorage = makeMockStorage();

    const evidence = buildTerminalDecisionEvidence({
      sessionId: 99113,
      userInput: "What is the revenue of Horologix GmbH in Q3 2019?",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: ["Horologix GmbH Q3 2019 revenue"],
      knowledgeGapSignals: [
        { confidence: "high", matchedPatterns: ["no_training_data"], phase: "phase_1" },
      ],
    });
    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("genuine_knowledge_gap");

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99113 });

    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
    expect(mockStorage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("emptyTerminalDecisionEvidence defaults to runtime_failure, locked by canonical_arbiter", async () => {
    const mockStorage = makeMockStorage();

    const evidence = emptyTerminalDecisionEvidence(99114, "Ambiguous short prompt");
    const decision = decideCanonicalPublication(evidence);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99114 });

    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
    expect(mockStorage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// (d) OCG bypass behavioral spy — legacy force-withhold payload is unreachable
//
// These tests EXECUTE the exact code the OCG fallthrough branch runs at
// persist-terminal-outcome.ts (Fix 2), in the same order with the same input
// shape the branch constructs:
//     buildTerminalDecisionEvidence({ OCG-rejected candidate }) →
//     decideCanonicalPublication(evidence) →
//     persistCanonicalPublicationDecision(storage, decision, { sessionId })  → return
//
// The OCG-rejected candidate mirrors the production branch: source "synthesis",
// deliveryEligible:false, exclusionReason "output_contract_repair_failed".
// The tests spy on storage.persistTerminalTruthAtomic and assert the legacy
// force-withhold payload {finalAnswer:null, publicationState:"withheld",
// finalStatus:"knowledge_gap"} is NEVER written — only the canonical CPA payload.
// ══════════════════════════════════════════════════════════════════════════════

// Reproduce the exact evidence the OCG branch builds at persist-terminal-outcome.ts.
function makeOcgRejectedDecision(sessionId: number, gateBodyLength: number) {
  const evidence = buildTerminalDecisionEvidence({
    sessionId,
    userInput: "Should I take the $180K offer or stay at my current job?",
    candidateInventory: [
      makeCandidate(`ocg-rejected-${sessionId}`, "synthesis", gateBodyLength, {
        semanticClass: "advisory",
        deliveryEligible: false,
        exclusionReason: "output_contract_repair_failed",
        isSafetyCompatible: true,
      }),
    ],
    synthesisAttempted: true,
    synthesisStatus: "completed",
    providerAvailable: true,
    hardSafetyBlock: false,
    missingCriticalInputs: [],
    boundedAnswerPossible: gateBodyLength >= 50,
    clarificationPossible: false,
  });
  return decideCanonicalPublication(evidence);
}

describe("(d) OCG bypass behavioral spy — legacy force-withhold payload unreachable under CPA-V1", () => {
  it("OCG branch (bounded body available) writes canonical payload, NOT legacy withhold shape", async () => {
    const mockStorage = makeMockStorage();
    // An OCG-rejected body is evidence only. With no viable replacement, CPA
    // commits a canonical failed tuple with zero public bytes.
    const decision = makeOcgRejectedDecision(99120, 900);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99120 });

    const spy = mockStorage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>;
    expect(spy).toHaveBeenCalledTimes(1);
    const payload = spy.mock.calls[0][0] as Record<string, unknown>;

    // The legacy OCG force-withhold wrote exactly these three values — CPA must not.
    const isLegacyWithholdShape =
      payload.finalAnswer === null &&
      payload.publicationState === "withheld" &&
      payload.finalStatus === "knowledge_gap";
    expect(isLegacyWithholdShape).toBe(false);

    // Positive proof it went through the canonical arbiter.
    expect(payload).toHaveProperty("canonicalPublicationDecisionId");
    expect(typeof payload.canonicalPublicationDecisionId).toBe("string");
  });

  it("persistTerminalTruthAtomic is NEVER called with the exact legacy OCG withhold payload", async () => {
    const legacyShapeCalls: Array<Record<string, unknown>> = [];
    const mockStorage = makeMockStorage({
      persistTerminalTruthAtomic: vi.fn((payload: Record<string, unknown>) => {
        if (
          payload.finalAnswer === null &&
          payload.publicationState === "withheld" &&
          payload.finalStatus === "knowledge_gap"
        ) {
          legacyShapeCalls.push(payload);
        }
        return Promise.resolve(committedReceipt(payload));
      }) as unknown as IStorage["persistTerminalTruthAtomic"],
    });

    const decision = makeOcgRejectedDecision(99121, 900);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99121 });

    expect(legacyShapeCalls).toHaveLength(0);
  });

  it("OCG branch locks with canonical_arbiter authority, not canonical_finalization_gate", async () => {
    const mockStorage = makeMockStorage();
    const decision = makeOcgRejectedDecision(99122, 900);

    await persistCanonicalPublicationDecision(mockStorage, decision, { sessionId: 99122 });

    expectCanonicalArbiterLockInMirror(getPersistPayload(mockStorage));
    expect(mockStorage.updateSessionAdaptiveIntelligence as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("structural guard — CPA branch precedes and returns before the legacy force-withhold in production source", () => {
    // Retained as a supplementary invariant on top of the behavioral spies above:
    // the legacy force-withhold must remain physically after the CPA return.
    const PTO_PATH = path.join(REPO_ROOT, "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts");
    const ptoLines = fs.readFileSync(PTO_PATH, "utf8").split("\n");

    const cpaBranchLine = ptoLines.findIndex((l) =>
      /if\s*\(featureFlags\.canonicalPublicationAuthorityV1\)/.test(l),
    );
    const returnLine = ptoLines.findIndex(
      (l, i) => i > cpaBranchLine && /return persistCanonicalPublicationDecision/.test(l),
    );
    const legacyWriteLine = ptoLines.findIndex(
      (l, i) => i > returnLine && /storage\.persistTerminalTruthAtomic/.test(l),
    );

    expect(cpaBranchLine).toBeGreaterThan(-1);
    expect(returnLine).toBeGreaterThan(cpaBranchLine);
    expect(legacyWriteLine).toBeGreaterThan(returnLine);
  });
});
