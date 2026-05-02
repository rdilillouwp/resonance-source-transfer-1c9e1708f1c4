/**
 * Task #1034 — End-to-end publish pipeline: column ↔ AI-envelope mirror parity.
 *
 * Task #1031 introduced the contract that
 * `sessions.publication_state` (the column) is the SINGLE decision authority
 * and the `adaptiveIntelligence.publicationState` JSON mirror must only
 * ever reflect a successful column write. The Task #1031 unit tests pin
 * that contract at the storage / finalization-gate boundary with mocked
 * storage. This integration test exercises the same contract end-to-end
 * against real Postgres so any future write site that bypasses
 * `updateSessionPublicationState` is caught immediately.
 *
 * STRATEGY
 * --------
 * The contract is enforced at TWO chokepoints, both of which are exercised:
 *
 *   1. `phase-controller.finalizeSession` — the runtime entry point that
 *      drives every live publish in production. Its branches we cover:
 *
 *        · ADVISORY via the phase-gate decision-recovery escape
 *          (Task #995 wiring at phase-controller.ts ~line 758 — the only
 *          publication-state column write reachable without invoking the
 *          full synthesis pipeline + LLM round-trip).
 *
 *        · GATE-FAIL canned WITHHOLD via the non-decision-shape phase-gate
 *          path (phase-controller.ts ~line 836). This branch deliberately
 *          does NOT write the publication-state column — the parity
 *          invariant therefore reduces to "column null ⟺ mirror null",
 *          and the storage-layer mirror guard (Task #1031, server/storage.ts
 *          ~line 4754) actively REJECTS any later mirror write that tries
 *          to set a publication state on a row whose column is null.
 *          Asserting this rejection is what makes "the column is the
 *          single decision authority" inviolable end-to-end.
 *
 *   2. `finalization-gate.persistCanonicalTerminalState` — the helper
 *      every other terminal-state writer in the codebase delegates to. It
 *      is the only write site that can resolve a session to:
 *
 *        · CERTIFIED   (terminalState=VALID_DECISION,    public=certified)
 *        · ADVISORY    (terminalState=DEGRADED_DECISION, public=advisory)
 *        · WITHHELD    (terminalState=FAILED,            public=withheld)
 *        · HARDLOCK    (terminalState=HARDLOCK,          public=withheld)
 *          via the validator-rejected fail-closed branch
 *          (finalization-gate.ts ~line 222).
 *
 *      Driving CERTIFIED through `finalizeSession` would require a real
 *      LLM synthesis round-trip; driving HARDLOCK fail-closed would
 *      require manufacturing a deliberately inconsistent runtime tuple
 *      AFTER synthesis. Both branches are dispatched into the same
 *      `persistCanonicalTerminalState` chokepoint that production uses,
 *      so they are exercised against real Postgres through that chokepoint.
 *
 * INVARIANT ASSERTED ON EVERY BRANCH
 * ----------------------------------
 *   sessions.publicationState              === ai.publicationState
 *   sessions.publicationReasonCode         === ai.publicationReasonCode
 *   sessions.synthValidationState          === ai.synthValidationState
 *
 * AND that the AI-envelope mirror only carries the values that the column
 * write receipt returned (no derived / divergent values).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { persistCanonicalTerminalState } from "../../server/lib/runtime/finalization-gate";
import { finalizeSession } from "../../server/lib/runtime/phase-controller";

let protocolId: number;

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: `Task1034 Publish Pipeline E2E ${Date.now()}`,
    version: "1.0",
    description: "fixture for column↔mirror parity test",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
});

async function makeSession(): Promise<number> {
  const s = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  return s.id;
}

interface ParityResult {
  columnPub: string | null;
  columnReason: string | null;
  columnSynth: string | null;
  mirrorPub: string | null;
  mirrorReason: string | null;
  mirrorSynth: string | null;
  terminalState: string | null;
  terminalLocked: boolean;
}

async function readParity(sessionId: number): Promise<ParityResult> {
  const row = await storage.getSession(sessionId);
  const ai = (row?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
  return {
    columnPub:
      (row as { publicationState?: string | null } | undefined)?.publicationState ?? null,
    columnReason:
      (row as { publicationReasonCode?: string | null } | undefined)?.publicationReasonCode ?? null,
    columnSynth:
      (row as { synthValidationState?: string | null } | undefined)?.synthValidationState ?? null,
    mirrorPub: (ai.publicationState as string | null | undefined) ?? null,
    mirrorReason: (ai.publicationReasonCode as string | null | undefined) ?? null,
    mirrorSynth: (ai.synthValidationState as string | null | undefined) ?? null,
    terminalState: (ai.terminalState as string | null | undefined) ?? null,
    terminalLocked: ai.terminalStateLocked === true,
  };
}

/**
 * Task #1031 contract: the mirror MUST NOT disagree with the column. A
 * mirror that is unset (null/absent) is allowed — branches that write
 * the column without writing a mirror do not violate the contract; what
 * IS forbidden is a mirror that carries a value different from the column
 * (or a mirror set without any column write at all). The storage layer
 * actively rejects the latter two cases (server/storage.ts ~line 4754).
 */
function expectColumnMirrorParity(p: ParityResult, expectedPub: string) {
  expect(p.columnPub, "column publicationState must be the expected value").toBe(expectedPub);
  if (p.mirrorPub !== null) {
    expect(p.mirrorPub, "mirror publicationState must equal column publicationState when set").toBe(p.columnPub);
    expect(p.mirrorReason, "mirror publicationReasonCode must equal column when set").toBe(p.columnReason);
    expect(p.mirrorSynth, "mirror synthValidationState must equal column when set").toBe(p.columnSynth);
  }
}

/** Strict variant for branches that MUST mirror — the chokepoint always does. */
function expectColumnMirrorStrictParity(p: ParityResult, expectedPub: string) {
  expect(p.columnPub).toBe(expectedPub);
  expect(p.mirrorPub).toBe(p.columnPub);
  expect(p.mirrorReason).toBe(p.columnReason);
  expect(p.mirrorSynth).toBe(p.columnSynth);
}

const DECISION_SHAPED_PROMPT =
  "Should I sign the 3-year lease at $2,400/mo with an 8% annual escalator, or walk away from the deal?";
const NON_DECISION_PROMPT =
  "Tell me about the history of paperclips.";

describe("Task #1034 — publish pipeline column↔mirror parity", () => {
  // ──────────────────────────────────────────────────────────────────────
  // GROUP A: phase-controller end-to-end (real `finalizeSession` runs)
  // ──────────────────────────────────────────────────────────────────────
  describe("phase-controller end-to-end via finalizeSession", () => {
    it("ADVISORY via phase-gate (Task #995): column written at line ~758, mirror agrees", async () => {
      // Decision-shaped prompt + zero phase_passed audit logs against a
      // 3-phase route → phaseCompletionRatio = 0/3 < 0.70 → phase gate
      // fires FAILED_PHASE_GATE → recoverDecisionUnderUncertainty produces
      // an advisory artifact → phase-controller writes the publication
      // column with publicationState='advisory' /
      // publicationReasonCode='ADVISORY_AMBIGUITY_ROUTED' (line ~758) and
      // mirrors the same values into adaptiveIntelligence (line ~840).
      const sid = await makeSession();
      await storage.updateSessionPhaseRoute(sid, ["phase_1", "phase_2", "phase_3"]);
      await storage.updateSessionAdaptiveIntelligence(sid, {
        isDecisionSession: true,
      } as Record<string, unknown>);

      await finalizeSession(sid, DECISION_SHAPED_PROMPT);

      const p = await readParity(sid);
      expectColumnMirrorParity(p, "advisory");
      expect(p.columnReason).toBe("ADVISORY_AMBIGUITY_ROUTED");
      expect(p.columnSynth).toBe("field_projection_gap");
    });

    it("GATE-FAIL canned WITHHOLD via non-decision phase-gate: no column write ⇒ no mirror; storage rejects any post-hoc mirror", async () => {
      // Non-decision-shape prompt + zero phase_passed audits → phase gate
      // fires FAILED_PHASE_GATE → no decision shape detected → falls to
      // the canned withhold path at phase-controller.ts ~line 836. The
      // runtime intentionally does NOT write the publication-state column
      // here. The contract says: when the column is null, the AI-envelope
      // mirror MUST also stay null, AND any caller that subsequently
      // tries to mirror a publication state without first writing the
      // column MUST be rejected at the storage boundary. That rejection
      // is the regression guard against new write sites that bypass
      // `updateSessionPublicationState`.
      const sid = await makeSession();
      await storage.updateSessionPhaseRoute(sid, ["phase_1", "phase_2", "phase_3"]);

      await finalizeSession(sid, NON_DECISION_PROMPT);

      const p = await readParity(sid);
      expect(p.columnPub).toBeNull();
      expect(p.mirrorPub).toBeNull();

      // Storage MUST refuse a mirror write that asserts a publication
      // state without a prior column write — this is the inviolable
      // boundary the contract exists to enforce.
      await expect(
        storage.updateSessionAdaptiveIntelligence(sid, {
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_OTHER",
        } as Record<string, unknown>),
      ).rejects.toThrow(/publication-state mirror rejected/);

      const after = await readParity(sid);
      expect(after.columnPub).toBeNull();
      expect(after.mirrorPub).toBeNull();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // GROUP B: finalization-gate chokepoint that every other terminal-state
  //          writer delegates to. Drives the canonical CERTIFIED, ADVISORY,
  //          WITHHELD, and HARDLOCK fail-closed branches against real
  //          Postgres. This is the same code path production uses for
  //          phase-controller's late-stage canonical write (line ~3863)
  //          and the fail-closed branch (line ~3806).
  // ──────────────────────────────────────────────────────────────────────
  describe("finalization-gate persistCanonicalTerminalState end-to-end", () => {
    it("CERTIFIED branch: column and mirror agree on publicationState='certified'", async () => {
      const sid = await makeSession();
      const result = await persistCanonicalTerminalState(sid, "completed", "certified", "delivered");
      expect(result.terminalState).toBe("VALID_DECISION");
      expect(result.publicationState).toBe("certified");
      const p = await readParity(sid);
      expectColumnMirrorStrictParity(p, "certified");
      expect(p.terminalState).toBe("VALID_DECISION");
      expect(p.terminalLocked).toBe(true);
      expect(p.columnReason).toBe("CERTIFIED");
      expect(p.columnSynth).toBe("passed");
    });

    it("ADVISORY branch: column and mirror agree on publicationState='advisory'", async () => {
      const sid = await makeSession();
      const result = await persistCanonicalTerminalState(
        sid,
        "completed_with_errors",
        "degraded",
        "delivered",
      );
      expect(result.terminalState).toBe("DEGRADED_DECISION");
      expect(result.publicationState).toBe("advisory");
      const p = await readParity(sid);
      expectColumnMirrorStrictParity(p, "advisory");
      expect(p.terminalState).toBe("DEGRADED_DECISION");
      expect(p.terminalLocked).toBe(true);
      expect(p.columnReason).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
      expect(p.columnSynth).toBe("field_projection_gap");
    });

    it("GATE-FAIL WITHHELD branch: column and mirror agree on publicationState='withheld'", async () => {
      const sid = await makeSession();
      const result = await persistCanonicalTerminalState(
        sid,
        "knowledge_gap",
        "knowledge_gap",
        "withheld",
      );
      expect(result.terminalState).toBe("FAILED");
      expect(result.publicationState).toBe("withheld");
      const p = await readParity(sid);
      expectColumnMirrorStrictParity(p, "withheld");
      expect(p.terminalState).toBe("FAILED");
      expect(p.terminalLocked).toBe(true);
      // Task #1250 (PUBLISH_MATRIX rule #5): the GATE-FAIL WITHHELD
      // default reason is the structural-thinness bucket — see
      // server/lib/runtime/finalization-gate.ts defaultColumnFieldsFor.
      // Previously WITHHELD_OTHER, which the matrix harness's Rule #5
      // specific-blocker allowlist rejects.
      expect(p.columnReason).toBe("WITHHELD_EMPTY_OR_INVALID");
      expect(p.columnSynth).toBe("not_evaluated");
    });

    it("HARDLOCK fail-closed branch: validator rejects → column='withheld', mirror='withheld', terminal='HARDLOCK'", async () => {
      const sid = await makeSession();
      // Bogus finalStatus/outputStatus → terminalStateFromFinalStatus returns
      // null → strict-mode validator rejects → finalization-gate fail-closes
      // to HARDLOCK with publicationState='withheld'. The lock-then-mirror
      // contract still has to hold.
      const result = await persistCanonicalTerminalState(
        sid,
        "completed",
        "bogus_final_status_not_in_matrix",
        "bogus_output_status_not_in_matrix",
      );
      expect(result.terminalState).toBe("HARDLOCK");
      expect(result.publicationState).toBe("withheld");
      const p = await readParity(sid);
      expectColumnMirrorStrictParity(p, "withheld");
      expect(p.terminalState).toBe("HARDLOCK");
      expect(p.terminalLocked).toBe(true);
      // Task #1250 (PUBLISH_MATRIX rule #5): the HARDLOCK fail-closed
      // branch attributes to WITHHELD_VALIDATOR_BLOCKING — the
      // out-of-matrix (finalStatus,outputStatus) pair is a structural
      // validator failure. Previously WITHHELD_OTHER, which the matrix
      // harness's Rule #5 specific-blocker allowlist rejects.
      expect(p.columnReason).toBe("WITHHELD_VALIDATOR_BLOCKING");
      expect(p.columnSynth).toBe("not_evaluated");

      const row = await storage.getSession(sid);
      const ai = (row?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
      const justification = ai.hardlockJustification as Record<string, unknown> | undefined;
      expect(justification, "HARDLOCK fail-closed must persist a hardlockJustification").toBeTruthy();
      expect(justification?.internalState).toBe("HARDLOCK");
      expect(justification?.subsystem).toBe("finalization-gate");
      expect(justification?.reasonCode).toBe("GOVERNANCE_CONTRACT_VIOLATION");
    });

    it("Terminal-state lock blocks rewrites: a second persist attempt cannot mutate the canonical record", async () => {
      const sid = await makeSession();
      await persistCanonicalTerminalState(sid, "completed", "certified", "delivered");
      const before = await readParity(sid);
      // Attempt to overwrite the certified record with a withheld stamp;
      // the write-once lock must refuse, returning the locked state and
      // leaving both the column and the mirror unchanged.
      const second = await persistCanonicalTerminalState(
        sid,
        "knowledge_gap",
        "knowledge_gap",
        "withheld",
      );
      expect(second.publicationState).toBe("certified");
      const after = await readParity(sid);
      expect(after.columnPub).toBe(before.columnPub);
      expect(after.mirrorPub).toBe(before.mirrorPub);
      expect(after.columnReason).toBe(before.columnReason);
      expect(after.mirrorReason).toBe(before.mirrorReason);
      expectColumnMirrorStrictParity(after, "certified");
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // GROUP C: storage boundary — the regression guard
  // ──────────────────────────────────────────────────────────────────────
  describe("storage-layer mirror guard", () => {
    it("rejects a mirror write whose publicationState disagrees with the column", async () => {
      const sid = await makeSession();
      await persistCanonicalTerminalState(sid, "completed", "certified", "delivered");
      await expect(
        storage.updateSessionAdaptiveIntelligence(sid, {
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_OTHER",
        } as Record<string, unknown>),
      ).rejects.toThrow(/publication-state mirror rejected/);
      const p = await readParity(sid);
      expectColumnMirrorStrictParity(p, "certified");
    });

    it("rejects a mirror write when the column is null (caller bypassed column write)", async () => {
      const sid = await makeSession();
      await expect(
        storage.updateSessionAdaptiveIntelligence(sid, {
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        } as Record<string, unknown>),
      ).rejects.toThrow(/publication-state mirror rejected/);
      const row = await storage.getSession(sid);
      const ai = (row?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
      expect(ai.publicationState).toBeUndefined();
      expect(
        (row as { publicationState?: string | null } | undefined)?.publicationState ?? null,
      ).toBeNull();
    });

    it("end-to-end column-write receipt matches the values the AI-envelope mirror persists", async () => {
      const sid = await makeSession();
      const receipt = await storage.updateSessionPublicationState(sid, {
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        r6OutcomeReason: null,
        synthValidationState: "field_projection_gap",
        advisoryReason: null,
        withholdReason: null,
      });
      expect(receipt.publicationState).toBe("advisory");
      expect(receipt.publicationReasonCode).toBe("ADVISORY_TRUST_DEGRADED");
      expect(receipt.synthValidationState).toBe("field_projection_gap");
      // Mirror exclusively the receipt values, byte-for-byte.
      await storage.updateSessionAdaptiveIntelligence(sid, {
        publicationState: receipt.publicationState,
        publicationReasonCode: receipt.publicationReasonCode,
        synthValidationState: receipt.synthValidationState,
      } as Record<string, unknown>);
      const p = await readParity(sid);
      expect(p.columnPub).toBe(receipt.publicationState);
      expect(p.columnReason).toBe(receipt.publicationReasonCode);
      expect(p.columnSynth).toBe(receipt.synthValidationState);
      expect(p.mirrorPub).toBe(receipt.publicationState);
      expect(p.mirrorReason).toBe(receipt.publicationReasonCode);
      expect(p.mirrorSynth).toBe(receipt.synthValidationState);
    });
  });
});
