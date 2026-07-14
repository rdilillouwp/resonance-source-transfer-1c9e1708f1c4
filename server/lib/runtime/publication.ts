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
//   publishFromSession(session) → Promise<SessionPublication | null>
//     Lazy helper: returns the existing publication or constructs one from
//     the session's canonical final answer.  Safe to call multiple times.
//     Returns null when no canonical final answer is available.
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

import { randomUUID } from "crypto";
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
 * PRIMARY USAGE (routes.ts): call WITHOUT `deliveredContent` BEFORE building
 * the `publicResponse` object.  Publication is derived from
 * `getCanonicalFinalAnswer(ai)`.  After `publicResponse` is built, the route
 * overrides its answer field:
 *   `if (publication) publicResponse.answer = publication.content;`
 * This makes `publication.content` the structural delivery authority — the
 * client receives `publication.content` as the answer body.
 *
 * When `deliveredContent` is provided it is used directly (explicit override;
 * useful for testing and callers that have already resolved the answer).
 *
 * Returns `null` when:
 *   - `deliveredContent` is null/empty (withheld session).
 *   - The session has no canonical final answer.
 *
 * Safe to call multiple times — subsequent calls return the persisted publication.
 */
export async function publishFromSession(
  session: {
    id: number;
    adaptiveIntelligence?: Record<string, unknown> | null | unknown;
  },
  deliveredContent?: string | null,
): Promise<SessionPublication | null> {
  const existing = await getPublication(session.id);
  if (existing) return existing;

  const ai = (session.adaptiveIntelligence ?? null) as Record<string, unknown> | null;
  // Use the pre-gated delivered content when provided; otherwise fall back to
  // getCanonicalFinalAnswer (legacy code paths that don't have the gated answer).
  const finalAnswer =
    deliveredContent !== undefined && deliveredContent !== null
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

  return publishAnswer(session.id, syntheticSelected, provenance);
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
