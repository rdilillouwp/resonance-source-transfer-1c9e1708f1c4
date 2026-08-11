import { describe, expect, it } from "vitest";
import {
  buildOwnerOutputProvenanceResponse,
  isSessionOwnedByUserSession,
  projectPublicOutputFinalizationLedger,
} from "../../server/lib/runtime/output-provenance";

describe("owner output provenance projection", () => {
  it("authorizes either exact user-session ownership or invite ownership", () => {
    expect(isSessionOwnedByUserSession(
      { userSessionId: 12, inviteCodeId: 99 },
      { id: 12, inviteCodeId: 1 },
    )).toBe(true);
    expect(isSessionOwnedByUserSession(
      { userSessionId: 12, inviteCodeId: 99 },
      { id: 7, inviteCodeId: 99 },
    )).toBe(true);
    expect(isSessionOwnedByUserSession(
      { userSessionId: 12, inviteCodeId: 99 },
      { id: 7, inviteCodeId: 8 },
    )).toBe(false);
    expect(isSessionOwnedByUserSession(
      { userSessionId: 12, inviteCodeId: 99 },
      null,
    )).toBe(false);
  });

  it("allowlists immutable hash/length/publication fields and drops unrelated ledger data", () => {
    expect(projectPublicOutputFinalizationLedger({
      final_public_body_sha256: "abc123",
      final_public_body_len: 42,
      publication_id: "pub-1",
      publication_ledger_sealed_at: "2026-08-10T00:00:00.000Z",
      publication_state: "certified",
      publication_reason_code: "CERTIFIED",
      raw_answer: "must never leave the endpoint",
      internal_reasoning: { secret: true },
    })).toEqual({
      final_public_body_sha256: "abc123",
      final_public_body_len: 42,
      publication_id: "pub-1",
      publication_ledger_sealed_at: "2026-08-10T00:00:00.000Z",
      publication_state: "certified",
      publication_reason_code: "CERTIFIED",
    });
  });

  it("normalizes malformed values instead of reflecting them", () => {
    expect(projectPublicOutputFinalizationLedger({
      final_public_body_sha256: 123,
      final_public_body_len: -1,
      publication_id: "",
    })).toEqual({
      final_public_body_sha256: null,
      final_public_body_len: null,
      publication_id: null,
      publication_ledger_sealed_at: null,
      publication_state: null,
      publication_reason_code: null,
    });
    expect(projectPublicOutputFinalizationLedger("not-an-object")).toBeNull();
  });

  it("builds a body-free owner response", () => {
    const response = buildOwnerOutputProvenanceResponse({
      sessionId: 42,
      publicationId: "pub-42",
      outputFinalizationLedger: {
        final_public_body_sha256: "hash",
        final_public_body_len: 10,
        publication_id: "pub-42",
        answer: "private",
      },
    });
    expect(response).toEqual({
      sessionId: 42,
      publication_id: "pub-42",
      output_finalization_ledger: {
        final_public_body_sha256: "hash",
        final_public_body_len: 10,
        publication_id: "pub-42",
        publication_ledger_sealed_at: null,
        publication_state: null,
        publication_reason_code: null,
      },
    });
    expect(JSON.stringify(response)).not.toContain("private");
  });
});
