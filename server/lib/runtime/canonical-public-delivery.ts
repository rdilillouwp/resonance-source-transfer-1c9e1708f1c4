import { createHash } from "node:crypto";
import {
  NON_TERMINAL_SESSION_STATUSES,
  type SessionStatus,
} from "@shared/session-state-machine";

/**
 * Minimal persisted session shape required to authorize public answer bytes.
 * A full Session row is structurally assignable to this interface.
 */
export interface CanonicalPublicDeliverySession {
  id: number;
  status: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  publicationState: string | null;
  publicationReasonCode: string | null;
  terminalDecisionId: string | null;
  terminalDecisionBodySha256: string | null;
  terminalCommittedAt: Date | string | null;
  terminalCommitSource: string | null;
}

/**
 * Minimal active publication row required to authorize public answer bytes.
 * A full PublicationRecord row is structurally assignable to this interface.
 */
export interface CanonicalPublicDeliveryRecord {
  sessionId: number;
  publicationId: string;
  renderedBody: string;
  renderedBodyHash: string | null;
  internalBodyHash: string | null;
  publicationState: string | null;
  isActive: boolean;
}

export type CanonicalDeliverablePublicationState = "certified" | "advisory";

export type CanonicalPublicPendingStatus =
  | "in_progress"
  | "running"
  | "finalizing"
  | "awaiting_clarification"
  | "interrupted";

export type CanonicalPublicNonDeliveryReason =
  | "publication_withheld"
  | "publication_failed"
  | "terminal_status_non_delivery"
  | "not_positive_terminal";

export type CanonicalPublicIntegrityReason =
  | "positive_terminal_tuple_mismatch"
  | "active_publication_missing"
  | "non_delivery_has_active_publication"
  | "publication_not_active"
  | "publication_session_mismatch"
  | "terminal_decision_id_missing"
  | "terminal_decision_hash_missing"
  | "terminal_commit_receipt_incomplete"
  | "publication_id_mismatch"
  | "publication_state_mismatch"
  | "publication_body_empty"
  | "publication_rendered_hash_mismatch"
  | "publication_internal_hash_mismatch"
  | "terminal_body_hash_mismatch"
  | "terminal_non_delivery_reason_missing";

export type CanonicalPublicDeliveryResult =
  | {
      kind: "deliverable";
      body: string;
      bodySha256: string;
      publicationId: string;
      publicationState: CanonicalDeliverablePublicationState;
    }
  | {
      kind: "non_delivery";
      body: null;
      publicationId: null;
      publicationState: string | null;
      reason: CanonicalPublicNonDeliveryReason;
    }
  | {
      kind: "integrity_error";
      body: null;
      publicationId: null;
      publicationState: string | null;
      reason: CanonicalPublicIntegrityReason;
    };

/**
 * Resolve the narrow set of states that the public-response polling surface
 * may serialize as pending. A `not_positive_terminal` delivery result alone
 * is not sufficient: a corrupted completed row with no publication authority
 * must still fail closed rather than poll forever.
 */
export function resolveCanonicalPublicPendingStatus(
  session: CanonicalPublicDeliverySession,
  delivery: CanonicalPublicDeliveryResult,
): CanonicalPublicPendingStatus | null {
  if (
    delivery.kind !== "non_delivery"
    || delivery.reason !== "not_positive_terminal"
    || typeof session.status !== "string"
    || session.publicationState !== null
  ) {
    return null;
  }

  if (!NON_TERMINAL_SESSION_STATUSES.has(session.status as SessionStatus)) {
    return null;
  }

  return session.status as CanonicalPublicPendingStatus;
}

const NON_DELIVERY_STATUSES = new Set([
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

function sha256Utf8(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

function hasValidCommitTimestamp(value: Date | string | null): boolean {
  if (value === null) return false;
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(timestamp);
}

function hasCompleteTerminalReceipt(session: CanonicalPublicDeliverySession): boolean {
  return (session.terminalDecisionId?.trim() ?? "").length > 0
    && /^[0-9a-f]{64}$/.test(session.terminalDecisionBodySha256?.trim() ?? "")
    && hasValidCommitTimestamp(session.terminalCommittedAt)
    && (session.terminalCommitSource?.trim() ?? "").length > 0;
}

function isExactPositiveTuple(
  session: CanonicalPublicDeliverySession,
): session is CanonicalPublicDeliverySession & {
  publicationState: CanonicalDeliverablePublicationState;
} {
  if (session.publicationState === "certified") {
    return session.status === "completed"
      && session.finalStatus === "certified"
      && (session.outputStatus === "delivered" || session.outputStatus === "certified")
      && session.publicationReasonCode === "CERTIFIED";
  }

  if (session.publicationState === "advisory") {
    return session.status === "completed_with_errors"
      && session.finalStatus === "degraded"
      && (session.outputStatus === "degraded" || session.outputStatus === "delivered")
      && typeof session.publicationReasonCode === "string"
      && /^ADVISORY_[A-Z0-9_]+$/.test(session.publicationReasonCode);
  }

  return false;
}

function integrityError(
  session: CanonicalPublicDeliverySession,
  reason: CanonicalPublicIntegrityReason,
): CanonicalPublicDeliveryResult {
  return {
    kind: "integrity_error",
    body: null,
    publicationId: null,
    publicationState: session.publicationState,
    reason,
  };
}

/**
 * Resolve the only answer bytes that a public surface may expose.
 *
 * This function is intentionally read-only and does not inspect synthesis,
 * phase output, legacy mirrors, or any other candidate source. Positive bytes
 * are authorized only when the exact positive terminal tuple, immutable
 * terminal receipt, and active publication record all describe the same body.
 */
export function resolveCanonicalPublicDelivery(
  session: CanonicalPublicDeliverySession,
  activePublication: CanonicalPublicDeliveryRecord | null,
): CanonicalPublicDeliveryResult {
  if (session.publicationState === "withheld" || session.publicationState === "failed") {
    if (activePublication !== null) {
      return integrityError(session, "non_delivery_has_active_publication");
    }
    // A public non-delivery is final only after the canonical terminal writer
    // has durably sealed its receipt. Returning a final withheld/failed response
    // from bare status columns would make the root cause and execution outcome
    // unverifiable.
    if (!hasCompleteTerminalReceipt(session)) {
      return integrityError(session, "terminal_commit_receipt_incomplete");
    }
    if (session.terminalDecisionBodySha256 !== sha256Utf8("")) {
      return integrityError(session, "terminal_body_hash_mismatch");
    }
    if ((session.publicationReasonCode?.trim() ?? "").length === 0) {
      return integrityError(session, "terminal_non_delivery_reason_missing");
    }
    return {
      kind: "non_delivery",
      body: null,
      publicationId: null,
      publicationState: session.publicationState,
      reason: session.publicationState === "withheld"
        ? "publication_withheld"
        : "publication_failed",
    };
  }

  if (session.publicationState !== "certified" && session.publicationState !== "advisory") {
    if (activePublication !== null) {
      return integrityError(session, "non_delivery_has_active_publication");
    }
    // Status-only terminal rows are also final non-deliveries. They must not
    // bypass receipt and reason-code validation merely because a legacy or
    // interrupted path left publicationState unset.
    if (NON_DELIVERY_STATUSES.has(session.status ?? "")) {
      if (!hasCompleteTerminalReceipt(session)) {
        return integrityError(session, "terminal_commit_receipt_incomplete");
      }
      if (session.terminalDecisionBodySha256 !== sha256Utf8("")) {
        return integrityError(session, "terminal_body_hash_mismatch");
      }
      if ((session.publicationReasonCode?.trim() ?? "").length === 0) {
        return integrityError(session, "terminal_non_delivery_reason_missing");
      }
    }
    return {
      kind: "non_delivery",
      body: null,
      publicationId: null,
      publicationState: session.publicationState,
      reason: NON_DELIVERY_STATUSES.has(session.status ?? "")
        ? "terminal_status_non_delivery"
        : "not_positive_terminal",
    };
  }

  if (!isExactPositiveTuple(session)) {
    return integrityError(session, "positive_terminal_tuple_mismatch");
  }

  if (activePublication === null) {
    return integrityError(session, "active_publication_missing");
  }
  if (activePublication.isActive !== true) {
    return integrityError(session, "publication_not_active");
  }
  if (activePublication.sessionId !== session.id) {
    return integrityError(session, "publication_session_mismatch");
  }

  const terminalDecisionId = session.terminalDecisionId?.trim() ?? "";
  if (terminalDecisionId.length === 0) {
    return integrityError(session, "terminal_decision_id_missing");
  }
  const terminalBodyHash = session.terminalDecisionBodySha256?.trim() ?? "";
  if (!/^[0-9a-f]{64}$/.test(terminalBodyHash)) {
    return integrityError(session, "terminal_decision_hash_missing");
  }
  if (
    !hasValidCommitTimestamp(session.terminalCommittedAt)
    || (session.terminalCommitSource?.trim() ?? "").length === 0
  ) {
    return integrityError(session, "terminal_commit_receipt_incomplete");
  }
  if (activePublication.publicationId !== terminalDecisionId) {
    return integrityError(session, "publication_id_mismatch");
  }
  if (activePublication.publicationState !== session.publicationState) {
    return integrityError(session, "publication_state_mismatch");
  }

  const exactBody = activePublication.renderedBody;
  if (typeof exactBody !== "string" || exactBody.trim().length === 0) {
    return integrityError(session, "publication_body_empty");
  }
  const computedBodyHash = sha256Utf8(exactBody);
  if (activePublication.renderedBodyHash !== computedBodyHash) {
    return integrityError(session, "publication_rendered_hash_mismatch");
  }
  if (activePublication.internalBodyHash !== computedBodyHash) {
    return integrityError(session, "publication_internal_hash_mismatch");
  }
  if (terminalBodyHash !== computedBodyHash) {
    return integrityError(session, "terminal_body_hash_mismatch");
  }

  return {
    kind: "deliverable",
    body: exactBody,
    bodySha256: computedBodyHash,
    publicationId: terminalDecisionId,
    publicationState: session.publicationState,
  };
}
