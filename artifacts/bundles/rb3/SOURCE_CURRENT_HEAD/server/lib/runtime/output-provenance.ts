/**
 * Public, owner-authorized output-provenance projection.
 *
 * Benchmark/readiness collectors need enough evidence to prove that the bytes
 * they scored are the immutable publication bytes. They do not need the full
 * adaptive-intelligence ledger or any answer content. This module centralizes
 * the ownership predicate and allowlists the only ledger fields that may cross
 * the owner endpoint.
 */

export interface OutputProvenanceSessionIdentity {
  userSessionId?: number | null;
  inviteCodeId?: number | null;
}

export interface OutputProvenanceUserSessionIdentity {
  id?: number | null;
  inviteCodeId?: number | null;
}

export interface PublicOutputFinalizationLedger {
  final_public_body_sha256: string | null;
  final_public_body_len: number | null;
  publication_id: string | null;
  publication_ledger_sealed_at: string | null;
  publication_state: string | null;
  publication_reason_code: string | null;
}

export interface OwnerOutputProvenanceResponse {
  sessionId: number;
  publication_id: string | null;
  output_finalization_ledger: PublicOutputFinalizationLedger | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function nullableNonNegativeInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : null;
}

export function isSessionOwnedByUserSession(
  session: OutputProvenanceSessionIdentity,
  userSession: OutputProvenanceUserSessionIdentity | null | undefined,
): boolean {
  if (!userSession) return false;
  return (
    session.userSessionId != null && userSession.id === session.userSessionId
  ) || (
    session.inviteCodeId != null && userSession.inviteCodeId === session.inviteCodeId
  );
}

/** Return only immutable publication proof fields; all other ledger data stays private. */
export function projectPublicOutputFinalizationLedger(
  value: unknown,
): PublicOutputFinalizationLedger | null {
  const ledger = asRecord(value);
  if (!ledger) return null;
  return {
    final_public_body_sha256: nullableString(ledger.final_public_body_sha256),
    final_public_body_len: nullableNonNegativeInteger(ledger.final_public_body_len),
    publication_id: nullableString(ledger.publication_id),
    publication_ledger_sealed_at: nullableString(ledger.publication_ledger_sealed_at),
    publication_state: nullableString(ledger.publication_state),
    publication_reason_code: nullableString(ledger.publication_reason_code),
  };
}

export function buildOwnerOutputProvenanceResponse(input: {
  sessionId: number;
  publicationId: string | null | undefined;
  outputFinalizationLedger: unknown;
}): OwnerOutputProvenanceResponse {
  return {
    sessionId: input.sessionId,
    publication_id: nullableString(input.publicationId),
    output_finalization_ledger: projectPublicOutputFinalizationLedger(
      input.outputFinalizationLedger,
    ),
  };
}
