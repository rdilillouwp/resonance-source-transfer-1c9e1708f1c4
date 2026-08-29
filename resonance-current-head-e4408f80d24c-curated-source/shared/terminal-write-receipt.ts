/**
 * Durable receipt returned by the single terminal-truth database writer.
 *
 * A resolved Promise is not proof that a terminal decision committed.  Every
 * caller must branch on this discriminant and may report success only for a
 * committed or byte-identical idempotent decision.
 */
export type TerminalTruthWriteDisposition =
  | "committed"
  | "already_committed_same_decision"
  | "conflict";

export interface TerminalTruthWriteReceiptBase {
  disposition: TerminalTruthWriteDisposition;
  sessionId: number;
  canonicalPublicationDecisionId: string;
  /** SHA-256 of the exact public body bytes; no-body decisions hash "". */
  selectedBodySha256: string;
}

export interface TerminalTruthCommittedReceipt
  extends TerminalTruthWriteReceiptBase {
  disposition: "committed";
  committed: true;
  terminalCommittedAt: string;
  routeExecutionGeneration: number;
}

export interface TerminalTruthAlreadyCommittedReceipt
  extends TerminalTruthWriteReceiptBase {
  disposition: "already_committed_same_decision";
  committed: false;
  terminalCommittedAt: string;
  routeExecutionGeneration: number;
}

export interface TerminalTruthConflictReceipt
  extends TerminalTruthWriteReceiptBase {
  disposition: "conflict";
  committed: false;
  conflictReason:
    | "existing_decision_differs"
    | "existing_body_hash_differs"
    | "existing_terminal_tuple_without_receipt"
    | "publication_record_differs";
  existingCanonicalPublicationDecisionId: string | null;
  existingSelectedBodySha256: string | null;
}

export type TerminalTruthWriteReceipt =
  | TerminalTruthCommittedReceipt
  | TerminalTruthAlreadyCommittedReceipt
  | TerminalTruthConflictReceipt;

export function isSuccessfulTerminalTruthWriteReceipt(
  receipt: TerminalTruthWriteReceipt,
): receipt is TerminalTruthCommittedReceipt | TerminalTruthAlreadyCommittedReceipt {
  return receipt.disposition === "committed" ||
    receipt.disposition === "already_committed_same_decision";
}

/**
 * Parse the runtime value returned by a storage adapter. Static typing is not
 * durable proof: test doubles, older deployments, and partial adapters can
 * still resolve `undefined` or an incomplete object. Terminal callers must
 * reject that before reporting persistence success.
 */
export function parseTerminalTruthWriteReceipt(
  value: unknown,
): TerminalTruthWriteReceipt | null {
  if (!value || typeof value !== "object") return null;
  const receipt = value as Record<string, unknown>;
  const disposition = receipt.disposition;
  if (
    disposition !== "committed" &&
    disposition !== "already_committed_same_decision" &&
    disposition !== "conflict"
  ) {
    return null;
  }
  if (
    typeof receipt.sessionId !== "number" ||
    typeof receipt.canonicalPublicationDecisionId !== "string" ||
    receipt.canonicalPublicationDecisionId.trim().length === 0 ||
    typeof receipt.selectedBodySha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(receipt.selectedBodySha256)
  ) {
    return null;
  }
  if (disposition === "committed" || disposition === "already_committed_same_decision") {
    if (
      typeof receipt.committed !== "boolean" ||
      typeof receipt.terminalCommittedAt !== "string" ||
      receipt.terminalCommittedAt.trim().length === 0 ||
      typeof receipt.routeExecutionGeneration !== "number"
    ) {
      return null;
    }
  } else if (
    typeof receipt.conflictReason !== "string" ||
    receipt.conflictReason.trim().length === 0
  ) {
    return null;
  }
  return receipt as unknown as TerminalTruthWriteReceipt;
}
