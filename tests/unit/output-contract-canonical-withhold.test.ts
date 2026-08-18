// ═══════════════════════════════════════════════════════════════════════════
// CE-001-B: canonical withheld sentinel bypass in OCG caller
//
// Tests that persist-terminal-outcome.ts correctly bypasses the output-contract
// gate when the session already carries the canonical canned-no-usable-answer
// sentinel body with publicationState="withheld".  Without the bypass the gate
// returns NO_DELIVERY_CANDIDATE (correct), the repair pass is a no-op (correct),
// and the force-withhold path overwrites publicationReasonCode with
// WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE — a spurious code that replaces the
// already-authoritative original reason.
//
// Cases:
//   B1 – publicationState: "withheld" + canonical sentinel
//        → bypass fires, console.info emitted, publicationReasonCode NOT overwritten
//   B2 – publicationState: "advisory" + canonical sentinel
//        → bypass does NOT fire (gate runs, NO_DELIVERY_CANDIDATE fires as before)
//   B3 – publicationState: "withheld" + short non-sentinel body
//        → bypass does NOT fire (isCannedNoUsableAnswerEnvelope=false); gate runs
//
// Mock pattern: storage module mocked at module level (for any internal imports);
// per-test fakeStorage objects capture calls.
// See persist-terminal-outcome-createauditlog-mock.md — createAuditLog is required.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  validateOutputContract,
  GATE_FAILURE_WITHHOLD_REASON,
} from "../../shared/output-contract-gate";
import { CANONICAL_WITHHOLD_FINAL_ANSWER } from "@shared/terminal-outcome";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import { hashPublicationBody } from "../../server/lib/runtime/terminal-outcome/publication-precommit-contract";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ─── Module-level mock — required so any fire-and-forget internal storage
// imports inside persist-terminal-outcome.ts resolve to safe no-ops. ─────
vi.mock("../../server/storage", () => ({
  storage: {
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) =>
      committedTerminalTruthReceipt(payload)),
    getSession: vi.fn(async () => null),
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => 0),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

// ─── The canonical sentinel body — produced by buildWithheldFinalAnswer ───
// isCannedNoUsableAnswerEnvelope returns true for this body.
const CANONICAL_SENTINEL = CANONICAL_WITHHOLD_FINAL_ANSWER;

// A short non-sentinel body — fails the gate (e.g. A4 minimum-substance)
// but is NOT the canned sentinel, so isCannedNoUsableAnswerEnvelope=false.
const SHORT_NON_SENTINEL = "Here are some things to consider:\n" +
  "- Consider your options\n".repeat(5);

beforeEach(() => {
  __setTerminalOutcomeV2FlagForTests(true);
  process.env.NODE_ENV = "test";
});

afterAll(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

// ─── Case B1: withheld + canonical sentinel → bypass fires ───────────────

describe("B1: persistTerminalOutcome — withheld + canonical sentinel bypasses OCG", () => {
  it(
    "bypass fires, console.info is emitted with expected message, " +
    "and persisted publicationReasonCode is NOT WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE",
    async () => {
      // Capture console.info calls to verify the bypass log fires.
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      // Per-test storage that captures what persistTerminalTruthAtomic receives.
      const persistedPayloads: Array<Record<string, unknown>> = [];
      const fakeStorage = {
        persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => {
          persistedPayloads.push(payload);
          return committedTerminalTruthReceipt(payload);
        }),
        getSession: vi.fn(async () => null),
        tryClaimFinalization: vi.fn(async () => true),
        reclaimStaleFinalization: vi.fn(async () => 0),
        clearFinalizationClaim: vi.fn(async () => {}),
        mergeRoutingDecisionTrace: vi.fn(async () => {}),
        createAuditLog: vi.fn(async () => {}),
        touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
        updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
      };

      // resolveTerminalOutcome with forcedTerminalWithhold produces:
      //   publicationState: "withheld"
      //   publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID"
      //   finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER  (canonical sentinel)
      //   withheldCauses: ["test_canonical_withhold_b1"]
      //   truthIntegrityMetadata: filled by policyGate
      const { resolveTerminalOutcome } = await import(
        "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome"
      );
      const { persistTerminalOutcome } = await import(
        "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome"
      );

      const outcome = resolveTerminalOutcome({
        sessionId: 5001,
        userInput: "Should I leave my current job?",
        standardOutput: null,
        synthesizedOutput: null,
        forcedTerminalWithhold: { reason: "test_canonical_withhold_b1" },
      });

      // Sanity-check: the outcome carries the canonical sentinel and withheld state.
      expect(outcome.publicationState).toBe("withheld");
      expect(outcome.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
      expect(outcome.finalAnswer).toBe(CANONICAL_SENTINEL);

      const persisted = await persistTerminalOutcome(
        fakeStorage as unknown as import("../../server/storage").IStorage,
        outcome,
      );

      // The bypass path emits a specific console.info line.
      const bypassInfoCall = infoSpy.mock.calls.find((args) =>
        String(args[0]).includes(
          "canonical withheld no-usable-answer envelope already has terminal authority",
        ),
      );
      expect(
        bypassInfoCall,
        "console.info with bypass message must have been emitted",
      ).toBeDefined();

      // The bypass log must also mention the preserved publicationReasonCode.
      expect(String(bypassInfoCall![0])).toContain(
        "skipping output-contract gate to preserve publicationReasonCode",
      );

      // The atomic write must have happened exactly once.
      expect(persistedPayloads).toHaveLength(1);

      // CRITICAL: publicationReasonCode must NOT have been overwritten with the
      // gate-failure code.  The original WITHHELD_EMPTY_OR_INVALID must be preserved.
      const finalPayload = persistedPayloads[0];
      expect(finalPayload.publicationReasonCode).not.toBe(GATE_FAILURE_WITHHOLD_REASON);
      expect(finalPayload.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");

      // The non-delivery decision is sealed over the exact empty public bytes.
      // Its stable ID, hash, and common-precommit evidence must all cross the
      // storage boundary together and be echoed by the typed receipt.
      const emptyBodySha256 = hashPublicationBody("");
      const mirror = finalPayload.mirror as Record<string, unknown>;
      const precommitEvidence = mirror.publicationPrecommitEvidence as Record<string, unknown>;
      expect(finalPayload.finalAnswer).toBeNull();
      expect(finalPayload.selectedBodySha256).toBe(emptyBodySha256);
      expect(finalPayload.canonicalPublicationDecisionId).toMatch(/^cpd-v2-5001-/);
      expect(mirror.finalPublicAnswer).toBeNull();
      expect(mirror.finalPublicAnswerSha256).toBe(emptyBodySha256);
      expect(precommitEvidence).toMatchObject({
        contractVersion: "publication-precommit-v2",
        canonicalPublicationDecisionId: finalPayload.canonicalPublicationDecisionId,
        selectedBodySha256: emptyBodySha256,
        publicationInvariantBodySha256: emptyBodySha256,
        exactBodyPreserved: true,
        bypassReason: "terminal_envelope_withheld",
      });
      expect(persisted).toMatchObject({
        disposition: "committed",
        canonicalPublicationDecisionId: finalPayload.canonicalPublicationDecisionId,
        selectedBodySha256: emptyBodySha256,
      });

      infoSpy.mockRestore();
    },
  );
});

// ─── Case B2: advisory + canonical sentinel → gate runs (bypass does NOT fire)

describe("B2: advisory + canonical sentinel — gate runs, NO_DELIVERY_CANDIDATE fires", () => {
  it(
    "validateOutputContract with advisory + canonical sentinel returns NO_DELIVERY_CANDIDATE; " +
    "the bypass condition (publicationState === 'withheld') is NOT met",
    () => {
      // The bypass predicate in persist-terminal-outcome.ts requires BOTH:
      //   sanitizedOutcome.publicationState === "withheld"
      //   isCannedNoUsableAnswerEnvelope(gateBody ?? "")
      //
      // For advisory, the first condition is false → bypass does not fire.
      // The gate runs and returns NO_DELIVERY_CANDIDATE (unchanged behavior).
      const result = validateOutputContract(
        CANONICAL_SENTINEL,
        { userInput: "Should I leave my current job?" },
        "personal_advisory_reflection",
        "advisory",
      );

      expect(result.pass).toBe(false);
      expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");

      // Must NOT have fired A3 — that would be misleading (sentinel is not
      // a structural quality failure, it's a synthetic placeholder).
      expect(result.failedAssertions).not.toContain(
        "A3_PERSONAL_ADVISORY_QUALITY_FLOOR",
      );
    },
  );
});

// ─── Case B3: withheld + short non-sentinel body → bypass does NOT fire ──

describe("B3: withheld + short non-sentinel body — bypass does not fire, gate runs", () => {
  it(
    "validateOutputContract with withheld + short non-sentinel body does NOT return " +
    "NO_DELIVERY_CANDIDATE; the bypass condition (isCannedNoUsableAnswerEnvelope) is NOT met",
    () => {
      // The bypass predicate requires isCannedNoUsableAnswerEnvelope(gateBody) === true.
      // SHORT_NON_SENTINEL does not start with the canonical lead and lacks both
      // required fragments → isCannedNoUsableAnswerEnvelope returns false.
      // The gate runs normally and may return A-class failures — but NOT
      // NO_DELIVERY_CANDIDATE (that would indicate the sentinel was detected).
      const result = validateOutputContract(
        SHORT_NON_SENTINEL,
        { userInput: "What should I do about my career?" },
        "personal_advisory_reflection",
        "withheld",
        {
          withheldCauses: "STRUCTURAL_INCOHERENCE",
          publicationReasonCode: "WITHHELD_STRUCTURAL_INCOHERENCE",
          failureCause: null,
        },
      );

      // Gate ran — NO_DELIVERY_CANDIDATE did NOT fire (body is not the sentinel).
      expect(result.failedAssertions).not.toContain("NO_DELIVERY_CANDIDATE");
    },
  );

  it(
    "isCannedNoUsableAnswerEnvelope returns false for the short non-sentinel body, " +
    "confirming the bypass condition cannot fire",
    async () => {
      const { isCannedNoUsableAnswerEnvelope } = await import(
        "../../shared/source-precedence"
      );
      // Must be false — the bypass only fires when this is true.
      expect(isCannedNoUsableAnswerEnvelope(SHORT_NON_SENTINEL)).toBe(false);
      // Must be true for the canonical sentinel itself.
      expect(isCannedNoUsableAnswerEnvelope(CANONICAL_SENTINEL)).toBe(true);
    },
  );
});
