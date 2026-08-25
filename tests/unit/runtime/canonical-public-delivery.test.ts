import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  resolveCanonicalPublicDelivery,
  resolveCanonicalPublicPendingStatus,
  type CanonicalPublicDeliveryRecord,
  type CanonicalPublicDeliverySession,
} from "../../../server/lib/runtime/canonical-public-delivery";

const SESSION_ID = 47_001;
const DECISION_ID = "cpd-v2-47001-authoritative";
const EXACT_BODY = "  Exact committed bytes.\nDo not trim or repair me.  ";

function sha256(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

function certifiedSession(
  overrides: Partial<CanonicalPublicDeliverySession> = {},
): CanonicalPublicDeliverySession {
  return {
    id: SESSION_ID,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: DECISION_ID,
    terminalDecisionBodySha256: sha256(EXACT_BODY),
    terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
    terminalCommitSource: "canonical-publication-decision",
    ...overrides,
  };
}

function activeRecord(
  overrides: Partial<CanonicalPublicDeliveryRecord> = {},
): CanonicalPublicDeliveryRecord {
  const body = overrides.renderedBody ?? EXACT_BODY;
  const bodyHash = sha256(body);
  return {
    sessionId: SESSION_ID,
    publicationId: DECISION_ID,
    renderedBody: body,
    renderedBodyHash: bodyHash,
    internalBodyHash: bodyHash,
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

describe("resolveCanonicalPublicDelivery", () => {
  it.each([
    "in_progress",
    "running",
    "finalizing",
    "awaiting_clarification",
    "interrupted",
  ] as const)("classifies %s as a safe pending public poll", (status) => {
    const session = certifiedSession({
      status,
      finalStatus: null,
      outputStatus: null,
      publicationState: null,
      publicationReasonCode: null,
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    });
    const delivery = resolveCanonicalPublicDelivery(session, null);

    expect(delivery).toMatchObject({
      kind: "non_delivery",
      reason: "not_positive_terminal",
    });
    expect(resolveCanonicalPublicPendingStatus(session, delivery)).toBe(status);
  });

  it("never treats a terminal row without publication authority as pending", () => {
    const session = certifiedSession({
      status: "completed",
      publicationState: null,
    });
    const delivery = resolveCanonicalPublicDelivery(session, null);

    expect(delivery).toMatchObject({
      kind: "non_delivery",
      reason: "not_positive_terminal",
    });
    expect(resolveCanonicalPublicPendingStatus(session, delivery)).toBeNull();
  });

  it("treats an active publication on a nonterminal row as an integrity error, not pending", () => {
    const session = certifiedSession({
      status: "in_progress",
      finalStatus: null,
      outputStatus: null,
      publicationState: null,
      publicationReasonCode: null,
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    });
    const delivery = resolveCanonicalPublicDelivery(session, activeRecord());

    expect(delivery).toMatchObject({
      kind: "integrity_error",
      reason: "non_delivery_has_active_publication",
    });
    expect(resolveCanonicalPublicPendingStatus(session, delivery)).toBeNull();
  });

  it("never masks an invalid non-null publication state as pending", () => {
    const session = certifiedSession({
      status: "in_progress",
      finalStatus: null,
      outputStatus: null,
      publicationState: "invalid_state",
      publicationReasonCode: null,
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    });
    const delivery = resolveCanonicalPublicDelivery(session, null);

    expect(delivery).toMatchObject({
      kind: "non_delivery",
      reason: "not_positive_terminal",
    });
    expect(resolveCanonicalPublicPendingStatus(session, delivery)).toBeNull();
  });

  it("returns certified publication-record bytes without transforming them", () => {
    const result = resolveCanonicalPublicDelivery(
      certifiedSession(),
      activeRecord(),
    );

    expect(result).toEqual({
      kind: "deliverable",
      body: EXACT_BODY,
      bodySha256: sha256(EXACT_BODY),
      publicationId: DECISION_ID,
      publicationState: "certified",
    });
    expect(result.body).toBe(EXACT_BODY);
  });

  it("accepts the exact advisory tuple and matching advisory record", () => {
    const session = certifiedSession({
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "degraded",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
    });
    const result = resolveCanonicalPublicDelivery(
      session,
      activeRecord({ publicationState: "advisory" }),
    );

    expect(result).toMatchObject({
      kind: "deliverable",
      body: EXACT_BODY,
      publicationState: "advisory",
    });
  });

  it("accepts only the two explicitly migrated legacy positive output-status aliases", () => {
    expect(resolveCanonicalPublicDelivery(
      certifiedSession({ outputStatus: "certified" }),
      activeRecord(),
    ).kind).toBe("deliverable");
    expect(resolveCanonicalPublicDelivery(
      certifiedSession({
        status: "completed_with_errors",
        finalStatus: "degraded",
        outputStatus: "delivered",
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_PARTIAL_GROUNDING",
      }),
      activeRecord({ publicationState: "advisory" }),
    ).kind).toBe("deliverable");
  });

  it("fails closed when a positive terminal row has no active publication", () => {
    expect(resolveCanonicalPublicDelivery(certifiedSession(), null)).toEqual({
      kind: "integrity_error",
      body: null,
      publicationId: null,
      publicationState: "certified",
      reason: "active_publication_missing",
    });
  });

  it.each([
    [
      "missing decision id",
      certifiedSession({ terminalDecisionId: null }),
      "terminal_decision_id_missing",
    ],
    [
      "invalid decision hash",
      certifiedSession({ terminalDecisionBodySha256: "not-a-sha256" }),
      "terminal_decision_hash_missing",
    ],
    [
      "missing commit timestamp",
      certifiedSession({ terminalCommittedAt: null }),
      "terminal_commit_receipt_incomplete",
    ],
    [
      "invalid commit timestamp",
      certifiedSession({ terminalCommittedAt: "not-a-date" }),
      "terminal_commit_receipt_incomplete",
    ],
    [
      "missing commit source",
      certifiedSession({ terminalCommitSource: "  " }),
      "terminal_commit_receipt_incomplete",
    ],
  ] as const)("rejects a positive row with %s", (_label, session, reason) => {
    expect(resolveCanonicalPublicDelivery(session, activeRecord())).toMatchObject({
      kind: "integrity_error",
      body: null,
      publicationId: null,
      reason,
    });
  });

  it.each([
    ["status", { status: "hardlocked" }],
    ["final status", { finalStatus: "degraded" }],
    ["output status", { outputStatus: "degraded" }],
    ["reason code", { publicationReasonCode: "ADVISORY_TRUST_DEGRADED" }],
  ] as const)("rejects a positive %s tuple mismatch", (_label, overrides) => {
    const result = resolveCanonicalPublicDelivery(
      certifiedSession(overrides),
      activeRecord(),
    );
    expect(result).toMatchObject({
      kind: "integrity_error",
      body: null,
      reason: "positive_terminal_tuple_mismatch",
    });
  });

  it.each([
    [
      "publication id",
      certifiedSession({ terminalDecisionId: "cpd-v2-other" }),
      activeRecord(),
      "publication_id_mismatch",
    ],
    [
      "publication state",
      certifiedSession(),
      activeRecord({ publicationState: "advisory" }),
      "publication_state_mismatch",
    ],
    [
      "record session",
      certifiedSession(),
      activeRecord({ sessionId: SESSION_ID + 1 }),
      "publication_session_mismatch",
    ],
    [
      "inactive record",
      certifiedSession(),
      activeRecord({ isActive: false }),
      "publication_not_active",
    ],
    [
      "rendered hash",
      certifiedSession(),
      activeRecord({ renderedBodyHash: sha256("different") }),
      "publication_rendered_hash_mismatch",
    ],
    [
      "internal hash",
      certifiedSession(),
      activeRecord({ internalBodyHash: sha256("different") }),
      "publication_internal_hash_mismatch",
    ],
    [
      "terminal hash",
      certifiedSession({ terminalDecisionBodySha256: sha256("different") }),
      activeRecord(),
      "terminal_body_hash_mismatch",
    ],
  ] as const)("rejects a %s mismatch", (_label, session, record, reason) => {
    const result = resolveCanonicalPublicDelivery(session, record);
    expect(result).toMatchObject({
      kind: "integrity_error",
      body: null,
      publicationId: null,
      reason,
    });
  });

  it("rejects an empty publication body even when empty-body hashes agree", () => {
    const emptyHash = sha256("");
    const result = resolveCanonicalPublicDelivery(
      certifiedSession({ terminalDecisionBodySha256: emptyHash }),
      activeRecord({
        renderedBody: "",
        renderedBodyHash: emptyHash,
        internalBodyHash: emptyHash,
      }),
    );
    expect(result).toMatchObject({
      kind: "integrity_error",
      body: null,
      reason: "publication_body_empty",
    });
  });

  it.each([
    ["withheld", "knowledge_gap", "knowledge_gap", "withheld", "publication_withheld"],
    ["failed", "failed", "failed", "failed", "publication_failed"],
    ["withheld hardlock", "hardlocked", "hardlocked", "withheld", "publication_withheld"],
    ["failed hardlock", "hardlocked", "hardlocked", "failed", "publication_failed"],
  ] as const)("returns no bytes for %s even when stale synthesis exists", (
    _label,
    status,
    finalStatus,
    publicationState,
    reason,
  ) => {
    const sessionWithStaleSynthesis = {
      ...certifiedSession({
        status,
        finalStatus,
        outputStatus: status === "knowledge_gap" ? "withheld" : status === "failed" ? "failed" : "hardlocked",
        publicationState,
        publicationReasonCode: publicationState === "failed" ? "RUNTIME_FAILURE" : "WITHHELD_OTHER",
        terminalDecisionBodySha256: sha256(""),
      }),
      synthesizedOutput: "REJECTED STALE ANSWER THAT MUST NEVER LEAK",
    };

    const result = resolveCanonicalPublicDelivery(sessionWithStaleSynthesis, null);
    expect(result).toEqual({
      kind: "non_delivery",
      body: null,
      publicationId: null,
      publicationState,
      reason,
    });
    expect(JSON.stringify(result)).not.toContain("REJECTED STALE ANSWER");
  });

  it.each([
    ["missing decision id", { terminalDecisionId: null }],
    ["missing body hash", { terminalDecisionBodySha256: null }],
    ["missing commit timestamp", { terminalCommittedAt: null }],
    ["missing commit source", { terminalCommitSource: null }],
    ["non-empty body hash", { terminalDecisionBodySha256: sha256("must not be published") }],
    ["missing machine-readable reason", { publicationReasonCode: null }],
  ] as const)("rejects a %s non-delivery before it becomes publicly final", (_label, overrides) => {
    const session = certifiedSession({
      status: "knowledge_gap",
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      terminalDecisionBodySha256: sha256(""),
      ...overrides,
    });

    expect(resolveCanonicalPublicDelivery(session, null)).toMatchObject({
      kind: "integrity_error",
      body: null,
      publicationId: null,
    });
  });

  it.each([
    ["missing decision id", { terminalDecisionId: null }, "terminal_commit_receipt_incomplete"],
    ["missing body hash", { terminalDecisionBodySha256: null }, "terminal_commit_receipt_incomplete"],
    ["missing commit timestamp", { terminalCommittedAt: null }, "terminal_commit_receipt_incomplete"],
    ["missing reason code", { publicationReasonCode: null }, "terminal_non_delivery_reason_missing"],
  ] as const)("rejects a status-only terminal non-delivery with %s", (_label, overrides, reason) => {
    const session = certifiedSession({
      status: "knowledge_gap",
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
      publicationState: null,
      publicationReasonCode: "WITHHELD_OTHER",
      terminalDecisionBodySha256: sha256(""),
      ...overrides,
    });

    expect(resolveCanonicalPublicDelivery(session, null)).toMatchObject({
      kind: "integrity_error",
      body: null,
      publicationId: null,
      reason,
    });
  });

  it("treats an active publication on a non-delivery row as integrity failure without exposing it", () => {
    const session = certifiedSession({
      status: "hardlocked",
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      terminalDecisionBodySha256: sha256(""),
    });
    const result = resolveCanonicalPublicDelivery(
      session,
      activeRecord({ renderedBody: "STALE PUBLICATION BYTES" }),
    );

    expect(result).toMatchObject({
      kind: "integrity_error",
      body: null,
      publicationId: null,
      reason: "non_delivery_has_active_publication",
    });
    expect(JSON.stringify(result)).not.toContain("STALE PUBLICATION BYTES");
  });
});
