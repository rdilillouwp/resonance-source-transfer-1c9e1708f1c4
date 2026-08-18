import type { TerminalTruthCommittedReceipt } from "@shared/terminal-write-receipt";

type TerminalTruthPayloadLike = {
  sessionId?: unknown;
  canonicalPublicationDecisionId?: unknown;
  selectedBodySha256?: unknown;
  routeExecutionGeneration?: unknown;
};

/**
 * Test storage adapters must return the same durable proof as the real atomic
 * writer. Keeping the decision ID and body hash byte-identical to the request
 * also makes receipt-identity regressions fail loudly in callers.
 */
export function committedTerminalTruthReceipt(
  payload: TerminalTruthPayloadLike,
): TerminalTruthCommittedReceipt {
  if (
    typeof payload.sessionId !== "number" ||
    typeof payload.canonicalPublicationDecisionId !== "string" ||
    payload.canonicalPublicationDecisionId.length === 0 ||
    typeof payload.selectedBodySha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(payload.selectedBodySha256)
  ) {
    throw new Error("invalid terminal truth payload supplied to committed receipt fixture");
  }

  return {
    disposition: "committed",
    committed: true,
    sessionId: payload.sessionId,
    canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
    selectedBodySha256: payload.selectedBodySha256,
    terminalCommittedAt: "2026-08-18T00:00:00.000Z",
    routeExecutionGeneration:
      typeof payload.routeExecutionGeneration === "number"
        ? payload.routeExecutionGeneration
        : 1,
  };
}
