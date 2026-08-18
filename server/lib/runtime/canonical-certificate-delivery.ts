import { createHash } from "node:crypto";
import type { PublicationRecord, Session } from "@shared/schema";
import { storage } from "../../storage";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalDeliverablePublicationState,
  type CanonicalPublicDeliveryResult,
} from "./canonical-public-delivery";

export interface CanonicalCertificateDelivery {
  sessionId: number;
  publicationId: string;
  body: string;
  bodySha256: string;
  publicationState: CanonicalDeliverablePublicationState;
}

export function canonicalCertificateDeliveriesMatch(
  left: CanonicalCertificateDelivery,
  right: CanonicalCertificateDelivery,
): boolean {
  return left.sessionId === right.sessionId
    && left.publicationId === right.publicationId
    && left.body === right.body
    && left.bodySha256 === right.bodySha256
    && left.publicationState === right.publicationState;
}

export type CanonicalCertificateDeliveryLoadResult =
  | {
      kind: "deliverable";
      session: Session;
      publicationRecord: PublicationRecord;
      delivery: CanonicalCertificateDelivery;
    }
  | {
      kind: "unavailable";
      session: Session | null;
      category: "session_not_found" | "non_delivery" | "integrity_error";
      reason: string;
    };

/**
 * Read and validate the sole answer authority certificates may attest to.
 *
 * This loader never inspects session mirrors, synthesis, phase artifacts, or
 * caller-provided bytes. A certificate caller receives exact publication-row
 * bytes only after the terminal receipt and publication record agree on the
 * canonical tuple, publication ID, state, and all body hashes.
 */
export async function loadCanonicalCertificateDelivery(
  sessionId: number,
): Promise<CanonicalCertificateDeliveryLoadResult> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return {
      kind: "unavailable",
      session: null,
      category: "session_not_found",
      reason: "session_not_found",
    };
  }

  const activePublication = await storage.getActivePublicationRecord(sessionId);
  const resolution: CanonicalPublicDeliveryResult = resolveCanonicalPublicDelivery(
    session,
    activePublication,
  );

  if (resolution.kind !== "deliverable") {
    return {
      kind: "unavailable",
      session,
      category: resolution.kind,
      reason: resolution.reason,
    };
  }
  // The resolver cannot produce `deliverable` without a record. Keep this
  // explicit guard at the storage boundary so future resolver changes remain
  // fail-closed and TypeScript preserves the record narrowing below.
  if (activePublication === null) {
    return {
      kind: "unavailable",
      session,
      category: "integrity_error",
      reason: "active_publication_missing",
    };
  }

  return {
    kind: "deliverable",
    session,
    publicationRecord: activePublication,
    delivery: {
      sessionId,
      publicationId: resolution.publicationId,
      body: resolution.body,
      bodySha256: resolution.bodySha256,
      publicationState: resolution.publicationState,
    },
  };
}

/** Stable digest used by non-persisted certificate formats. */
export function hashCanonicalPublicationBinding(
  delivery: CanonicalCertificateDelivery,
  proofRootHash: string | null = null,
): string {
  return createHash("sha256")
    .update(JSON.stringify({
      version: 1,
      sessionId: delivery.sessionId,
      publicationId: delivery.publicationId,
      publicationBodySha256: delivery.bodySha256,
      publicationState: delivery.publicationState,
      proofRootHash,
    }), "utf8")
    .digest("hex");
}
