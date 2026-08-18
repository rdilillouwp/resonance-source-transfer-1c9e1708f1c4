// Read-only public projection of the publication record committed atomically
// with canonical terminal truth. This module is not a publication writer.

import type { PublicationRecord } from "@shared/schema";
import type { AnswerProvenance, SessionPublication } from "./types";
import { storage } from "../../storage";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliverySession,
} from "./canonical-public-delivery";

/**
 * The persisted fields required to resolve public bytes. A full Session row is
 * structurally assignable to this shape.
 */
export interface PublicationSessionSnapshot extends CanonicalPublicDeliverySession {
  adaptiveIntelligence?: Record<string, unknown> | null | unknown;
}

function readProvenance(record: PublicationRecord): AnswerProvenance {
  const raw = record.publicationTransforms;
  const selectedArtifactId = record.selectedArtifactId ?? record.publicationId;
  const artifactLineage = Array.isArray(raw?.artifactLineage)
    ? raw.artifactLineage.filter(
        (artifactId): artifactId is string =>
          typeof artifactId === "string" && artifactId.trim().length > 0,
      )
    : [];
  const transformations = Array.isArray(raw?.transformations)
    ? raw.transformations.filter(
        (transformation): transformation is {
          type: "language_sharpening";
          description: string;
        } => {
          if (!transformation || typeof transformation !== "object") return false;
          const value = transformation as Record<string, unknown>;
          return value.type === "language_sharpening"
            && typeof value.description === "string";
        },
      )
    : [];

  return {
    selectedArtifactId,
    artifactLineage:
      artifactLineage.length > 0 ? artifactLineage : [selectedArtifactId],
    selectionReason:
      raw?.selectionReason === "only_viable_candidate"
        || raw?.selectionReason === "highest_ranked_by_policy"
        || raw?.selectionReason === "recovery_preferred_over_synthesis"
        || raw?.selectionReason === "language_sharpening_preferred"
        ? raw.selectionReason
        : "only_viable_candidate",
    transformations,
  };
}

function recordToPublication(
  record: PublicationRecord,
  exactBody: string,
): SessionPublication {
  const answerId = record.selectedArtifactId ?? record.publicationId;
  return {
    publicationId: record.publicationId,
    sessionId: record.sessionId,
    answerId,
    content: exactBody,
    provenance: readProvenance(record),
    deliveredAt: record.publishedAt.toISOString(),
    benchmarkPayload: exactBody,
  };
}

/**
 * Read the canonical public publication for a persisted session.
 *
 * The optional second argument is retained temporarily for route-call
 * compatibility. It is deliberately ignored: request-time or projector bytes
 * can never create, replace, repair, or select a publication. Only the active
 * publication row that exactly matches the terminal receipt is deliverable.
 */
export async function publishFromSession(
  session: PublicationSessionSnapshot,
  _deliveredContent?: string | null,
): Promise<SessionPublication | null> {
  const activePublication = await storage.getActivePublicationRecord(session.id);
  const delivery = resolveCanonicalPublicDelivery(session, activePublication);

  if (delivery.kind !== "deliverable" || activePublication === null) {
    if (delivery.kind === "integrity_error") {
      console.error(
        `[PUBLICATION-INTEGRITY] session=${session.id} reason=${delivery.reason}`,
      );
    }
    return null;
  }

  return recordToPublication(activePublication, delivery.body);
}
