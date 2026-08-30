import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";

import { storage } from "../../../server/storage";
import {
  appendFailureAuthoritySecondaryCause,
  createFailureAuthorityEnvelope,
} from "../../../shared/failure-authority";

const EMPTY_BODY_SHA256 = createHash("sha256").update("", "utf8").digest("hex");

describe("real storage terminal identity excludes secondary failure diagnostics", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("produces the same decision ID for different bounded secondary causes", async () => {
    const committed = vi.spyOn(storage, "persistTerminalTruthAtomic").mockImplementation(
      async (payload) => ({
        disposition: "committed",
        committed: true,
        sessionId: payload.sessionId,
        canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
        selectedBodySha256: EMPTY_BODY_SHA256,
        terminalCommittedAt: "2026-08-30T00:00:00.000Z",
        routeExecutionGeneration: 1,
      }),
    );
    const base = createFailureAuthorityEnvelope({
      terminal: {
        publicationState: "withheld",
        terminalClass: "hardlocked",
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      },
      primary: {
        class: "route",
        marker: "explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION",
        errorClassName: "RequiredPhaseContractValidationError",
        errorMessage: "required contract exhausted",
        contractIssues: [{ code: "UNKNOWN_PHASE_ID", path: "$.requestedPhaseIds[0]" }],
      },
    });
    const heartbeat = appendFailureAuthoritySecondaryCause(base, {
      stage: "heartbeat",
      errorClassName: "HeartbeatWriteError",
      errorMessage: "heartbeat A",
    });
    const lease = appendFailureAuthoritySecondaryCause(base, {
      stage: "lease",
      errorClassName: "FinalizationLeaseLostError",
      errorMessage: "lease B",
    });

    const first = await storage.persistNonDeliveryTerminalDecision({
      sessionId: 91003,
      publicationState: "withheld",
      terminalClass: "hardlocked",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      failureReason: "required contract exhausted",
      source: "test.first",
      failureAuthority: heartbeat,
    });
    const second = await storage.persistNonDeliveryTerminalDecision({
      sessionId: 91003,
      publicationState: "withheld",
      terminalClass: "hardlocked",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      failureReason: "required contract exhausted",
      source: "test.second",
      failureAuthority: lease,
    });

    expect(first.canonicalPublicationDecisionId).toBe(second.canonicalPublicationDecisionId);
    expect(committed.mock.calls[0][0].mirror.failureAuthority).toEqual(heartbeat);
    expect(committed.mock.calls[1][0].mirror.failureAuthority).toEqual(lease);
  });
});