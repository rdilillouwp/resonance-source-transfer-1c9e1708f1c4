// ── Task #2386 — Publication Object ──────────────────────────────────────────
//
// Single canonical "what was delivered" record for a session.
//
// PUBLIC API
// ──────────
//   publishAnswer(sessionId, selectedAnswer, provenance) → Promise<SessionPublication>
//     Write-once.  Throws PublicationAlreadyExistsError on a second call for
//     the same sessionId.  Emits "answer_published" audit event (fire-and-
//     forget).
//
//   getPublication(sessionId) → Promise<SessionPublication | null>
//     Read-only accessor.  Returns null when publishAnswer has never been
//     called for this session.
//
//   publishFromSession(session, deliveredContent?) → Promise<SessionPublication | null>
//     Lazy helper: returns the existing sealed publication or constructs one
//     from the exact post-gate bytes supplied by the public-response boundary.
//     Safe to call multiple times. Returns null when the terminal tuple is not
//     releasable or no deliverable body is available.
//
// INVARIANTS
// ──────────
//   • publication.content === selectedAnswer.content   (no modification)
//   • publication.benchmarkPayload === publication.content
//   • Write-once per session (enforced by DB partial unique index on
//     publication_records(session_id) WHERE is_active = TRUE)
//
// DURABILITY
// ──────────
//   Task #2392: the backing store was migrated from an in-process Map to a
//   DB-backed publication_records table (migration 0093).  Records survive
//   process restarts and are queryable for audit and provenance purposes.

import { createHash, randomUUID } from "crypto";
import type {
  SelectedAnswer,
  AnswerProvenance,
  SessionPublication,
  ArtifactGraph,
} from "./types";
import type { PublicationRecord } from "@shared/schema";
import { logSessionEvent } from "./audit-logger";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";
import { storage } from "../../storage";
import { shouldEmitReadTimeDiagnostic } from "./read-time-diagnostic-dedupe";
import {
  isCanonicalCombination,
  isCanonicalPublicationStateTuple,
} from "../../../shared/session-state-machine";


export interface PublicationSessionSnapshot {
  id: number;
  adaptiveIntelligence?: Record<string, unknown> | null | unknown;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
  status?: string | null;
  finalStatus?: string | null;
  outputStatus?: string | null;
}

export interface PublicationSealAssessment {
  sealed: boolean;
  reason: string | null;
}

/**
 * A publication record may be created only from a fully persisted terminal
 * tuple that authorizes release of a substantive body.  A canonical answer in
 * the AI blob is not sufficient: synthesis can finish before finalization has
 * atomically sealed publication_state/status/final_status/output_status.
 */
export function assessPublicationSeal(
  session: PublicationSessionSnapshot,
): PublicationSealAssessment {
  const publicationState = session.publicationState ?? null;
  if (publicationState !== "certified" && publicationState !== "advisory") {
    return {
      sealed: false,
      reason: publicationState == null
        ? "publication_state_missing"
        : `publication_state_not_releasable:${publicationState}`,
    };
  }

  const tuple = isCanonicalCombination(
    session.status,
    session.finalStatus,
    session.outputStatus,
    publicationState,
  );
  if (!tuple.valid) {
    return { sealed: false, reason: `terminal_tuple_invalid:${tuple.reason ?? "unknown"}` };
  }

  const publicationTuple = isCanonicalPublicationStateTuple({
    publicationState,
    publicationReasonCode: session.publicationReasonCode,
    status: session.status,
    finalStatus: session.finalStatus,
    outputStatus: session.outputStatus,
  });
  if (!publicationTuple.valid) {
    return {
      sealed: false,
      reason: `publication_tuple_invalid:${publicationTuple.reason ?? "unknown"}`,
    };
  }

  return { sealed: true, reason: null };
}

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Returns true when the error is a PostgreSQL unique-constraint violation
 * (SQLSTATE 23505).  The postgres-js / node-postgres drivers surface this as
 * `error.code === '23505'`.
 */
function isUniqueConstraintViolation(err: unknown): boolean {
  if (err != null && typeof err === "object") {
    const pgErr = err as { code?: unknown };
    return pgErr.code === "23505";
  }
  return false;
}

/**
 * Reconstructs a `SessionPublication` from a `PublicationRecord` row.
 *
 * `originalContent` and `originalProvenance` are used when the caller already
 * has them in memory (avoids a JSON parse of the stored JSONB).  When absent,
 * the values are read from the stored columns.
 */
function recordToPublication(
  record: PublicationRecord,
  originalContent?: string,
  originalProvenance?: AnswerProvenance,
): SessionPublication {
  const content = originalContent ?? record.renderedBody;
  const provenance: AnswerProvenance =
    originalProvenance ??
    (record.publicationTransforms as AnswerProvenance | null) ?? {
      selectedArtifactId: record.selectedArtifactId ?? "legacy_api_publication",
      artifactLineage: [record.selectedArtifactId ?? "legacy_api_publication"],
      selectionReason: "only_viable_candidate",
      transformations: [],
    };
  return {
    publicationId: record.publicationId,
    sessionId: record.sessionId,
    answerId: record.selectedArtifactId ?? "legacy_api_publication",
    content,
    provenance,
    deliveredAt: record.publishedAt?.toISOString() ?? new Date().toISOString(),
    benchmarkPayload: content,
  };
}

/**
 * Merge the exact write-once publication bytes into the output-finalization
 * ledger. This is awaited and fail-closed: the public endpoint must not present
 * a publication as authoritative while its persisted body hash disagrees with,
 * or is absent from, the provenance ledger. If the write fails, the immutable
 * publication row remains and the next read safely retries this reconciliation.
 */
async function sealPublicationLedger(
  session: PublicationSessionSnapshot,
  publication: SessionPublication,
): Promise<void> {
  const bodySha256 = createHash("sha256")
    .update(publication.content, "utf8")
    .digest("hex");

  await storage.writeOutputFinalizationLedger(session.id, {
    final_public_body_sha256: bodySha256,
    final_public_body_len: publication.content.length,
    final_public_body_source: "publication_records.rendered_body",
    publication_id: publication.publicationId,
    publication_recorded_at: publication.deliveredAt,
    publication_state: session.publicationState ?? null,
    publication_reason_code: session.publicationReasonCode ?? null,
    publication_ledger_sealed_at: new Date().toISOString(),
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Creates and stores the canonical `SessionPublication` for a session.
 *
 * Invariants enforced:
 *   1. Write-once per session.  Throws `PublicationAlreadyExistsError` if
 *      called a second time for the same `sessionId`.  The partial unique index
 *      on `publication_records(session_id) WHERE is_active = TRUE` provides a
 *      DB-level safety net against concurrent writers.
 *   2. `publication.content === selectedAnswer.content` — content is stored
 *      verbatim; no downstream transformation is applied here.
 *   3. `publication.benchmarkPayload === publication.content`.
 *
 * Emits an `answer_published` audit event (fire-and-forget; never throws on
 * audit failure — a warn is logged instead).
 */
export async function publishAnswer(
  sessionId: number,
  selectedAnswer: SelectedAnswer,
  provenance: AnswerProvenance,
): Promise<SessionPublication> {
  // Explicit check before insert gives a clean domain error without relying
  // solely on catching a DB exception.
  const existing = await storage.getActivePublicationRecord(sessionId);
  if (existing) {
    throw new PublicationAlreadyExistsError(sessionId);
  }

  const publicationId = randomUUID();
  const now = new Date();

  let record: PublicationRecord;
  try {
    record = await storage.createPublicationRecord({
      sessionId,
      publicationId,
      selectedArtifactId: selectedAnswer.artifactId,
      renderedBody: selectedAnswer.content,
      publicationTransforms: provenance as unknown as Record<string, unknown>,
      publicationVersion: 1,
      isActive: true,
      publishedAt: now,
    });
  } catch (err: unknown) {
    // Race condition: another writer beat us between the read and the insert.
    // Map the DB unique-constraint violation to the domain error so callers
    // get a consistent exception type.
    if (isUniqueConstraintViolation(err)) {
      throw new PublicationAlreadyExistsError(sessionId);
    }
    throw err;
  }

  const publication = recordToPublication(record, selectedAnswer.content, provenance);

  // Fire-and-forget: emit audit event — must not throw or block the caller.
  logSessionEvent(sessionId, "answer_published", {
    publicationId,
    answerId: selectedAnswer.artifactId,
    contentLength: selectedAnswer.content.length,
    selectionReason: provenance.selectionReason,
    artifactLineage: provenance.artifactLineage,
  }).catch((auditErr: unknown) => {
    console.warn(
      `[PUBLICATION] answer_published audit emit failed (non-fatal) for session ${sessionId}:`,
      auditErr instanceof Error ? auditErr.message : String(auditErr),
    );
  });

  return publication;
}

/**
 * Returns the `SessionPublication` for `sessionId`, or `null` if
 * `publishAnswer()` has not been called for it yet.
 */
export async function getPublication(sessionId: number): Promise<SessionPublication | null> {
  const record = await storage.getActivePublicationRecord(sessionId);
  if (!record) return null;
  return recordToPublication(record);
}

/**
 * Lazy publication helper.
 *
 * Returns the existing publication when one has already been created.
 * Otherwise constructs and stores a new one.
 *
 * PRIMARY USAGE (routes.ts): build the truth-integrity-gated PublicResponse,
 * re-read the persisted terminal tuple, then pass `publicResponse.answer` as
 * `deliveredContent`. The immutable publication row freezes exactly those
 * post-gate bytes. The route then replaces the response answer with
 * `publication.content`, making the record the structural delivery authority.
 *
 * Omitting `deliveredContent` is retained only for existing-record reads and
 * legacy/test callers. A new production publication should always receive the
 * explicitly gated body; explicit null is authoritative and never falls back.
 *
 * Returns `null` when:
 *   - The persisted terminal tuple is not sealed for release.
 *   - `deliveredContent` is explicitly null/empty (withheld or unavailable).
 *   - A legacy caller omits the argument and no canonical final answer exists.
 *
 * Safe to call multiple times — subsequent calls return the persisted publication.
 */
export async function publishFromSession(
  session: PublicationSessionSnapshot,
  deliveredContent?: string | null,
): Promise<SessionPublication | null> {
  // Validate the current persisted terminal tuple before returning even an
  // existing record.  This prevents a stale/early publication row from becoming
  // delivery authority after the session has moved to an unsealed or withheld
  // state.  The record remains available to forensic/admin readers through
  // getPublication(), but public delivery stays fail-closed.
  const seal = assessPublicationSeal(session);
  if (!seal.sealed) {
    const fingerprint = JSON.stringify({
      reason: seal.reason,
      publicationState: session.publicationState ?? null,
      status: session.status ?? null,
      finalStatus: session.finalStatus ?? null,
      outputStatus: session.outputStatus ?? null,
    });
    // Ordinary polling of a live session must not create one audit row per read.
    // Emit only when the unsealed tuple changes; terminal-looking conflicts remain
    // observable while an unchanged in-progress tuple is logged once.
    if (shouldEmitReadTimeDiagnostic("publication_deferred_unsealed", session.id, fingerprint)) {
      logSessionEvent(session.id, "publication_deferred_unsealed", {
        reason: seal.reason,
        publicationState: session.publicationState ?? null,
        status: session.status ?? null,
        finalStatus: session.finalStatus ?? null,
        outputStatus: session.outputStatus ?? null,
      }).catch(() => {});
    }
    return null;
  }

  const existing = await getPublication(session.id);
  if (existing) {
    await sealPublicationLedger(session, existing);
    return existing;
  }

  const ai = (session.adaptiveIntelligence ?? null) as Record<string, unknown> | null;
  // Use the pre-gated delivered content when provided; otherwise fall back to
  // getCanonicalFinalAnswer (legacy code paths that don't have the gated answer).
  const finalAnswer =
    deliveredContent !== undefined
      ? deliveredContent
      : getCanonicalFinalAnswer(ai);
  if (!finalAnswer || finalAnswer.trim().length === 0) return null;

  // Attempt to locate the selected artifact in the artifact graph for
  // provenance.  Fall back to "legacy_api_publication" when the graph is
  // absent (pre-Task-#2384 sessions) or has no selected/published node.
  let artifactId = "legacy_api_publication";
  let artifactLineage: string[] = ["legacy_api_publication"];

  const graph = ai?.artifactGraph as ArtifactGraph | undefined | null;
  if (graph?.artifacts && Array.isArray(graph.artifacts)) {
    const selected = graph.artifacts.find(
      (a) => a.status === "selected" || a.status === "published",
    );
    if (selected) {
      artifactId = selected.artifactId;
      artifactLineage = [selected.artifactId];
    }
  }

  const syntheticSelected: SelectedAnswer = {
    artifactId,
    content: finalAnswer,
    selectionReason: "only_viable_candidate",
    policy: {
      eligibleStatuses: ["passed"],
      producerPriority: [
        "language_sharpening",
        "synthesis",
        "recovery",
        "phase_output",
        "pre_baked",
      ],
      minContentLength: 10,
    },
    rejectedCandidates: [],
  };

  const provenance: AnswerProvenance = {
    selectedArtifactId: artifactId,
    artifactLineage,
    selectionReason: "only_viable_candidate",
    transformations: [],
  };

  try {
    const publication = await publishAnswer(session.id, syntheticSelected, provenance);
    await sealPublicationLedger(session, publication);
    return publication;
  } catch (error) {
    // Two concurrent readers may both observe "no publication" and race to
    // freeze the same already-sealed body. The DB uniqueness constraint is the
    // write-once authority; the losing reader must return that winner rather
    // than turn a successful publication race into an HTTP 500.
    if (error instanceof PublicationAlreadyExistsError) {
      const winner = await getPublication(session.id);
      if (winner) await sealPublicationLedger(session, winner);
      return winner;
    }
    throw error;
  }
}

/**
 * Thrown by `publishAnswer()` when called more than once for the same session.
 */
export class PublicationAlreadyExistsError extends Error {
  readonly sessionId: number;
  constructor(sessionId: number) {
    super(
      `publishAnswer: session ${sessionId} already has a publication — write-once invariant violated`,
    );
    this.name = "PublicationAlreadyExistsError";
    this.sessionId = sessionId;
  }
}
