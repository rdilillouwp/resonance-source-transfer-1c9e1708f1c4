import { createHash } from "node:crypto";
export type DurableDeliveryCandidateSource =
  | "synthesis"
  | "advisory_recovery"
  | "answerability_fallback"
  | "phase_artifact_rescue"
  | "audit_log_rescue"
  | "pre_sharpening_fallback";
export interface DurableDeliveryCandidate {
  body: string;
  bodySha256: string;
  source: DurableDeliveryCandidateSource;
  routeFamily: string | null;
  generationId: number | null;
  createdAt: string;
  outputIntegrityPassed: boolean;
  outputContractPassed: boolean | null;
  safetyCompatible: boolean;
  publicationState: "advisory" | "certified";
}
const CANNED_WITHHOLD_PREFIX =
  "i can't release a reliable answer for this";
export function isCannedWithholdEnvelope(
  body: unknown,
): body is string {
  return (
    typeof body === "string" &&
    body.trim().toLowerCase().startsWith(CANNED_WITHHOLD_PREFIX)
  );
}
export function isSubstantiveDeliveryBody(
  body: unknown,
  minimumChars = 300,
): body is string {
  if (typeof body !== "string") return false;
  const trimmed = body.trim();
  return (
    trimmed.length >= minimumChars &&
    !isCannedWithholdEnvelope(trimmed)
  );
}
export function hashDeliveryBody(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}
export function buildDurableDeliveryCandidate(input: {
  body: string;
  source: DurableDeliveryCandidateSource;
  routeFamily?: string | null;
  generationId?: number | null;
  outputIntegrityPassed: boolean;
  outputContractPassed?: boolean | null;
  safetyCompatible: boolean;
  publicationState: "advisory" | "certified";
}): DurableDeliveryCandidate {
  const body = input.body.trim();
  if (!isSubstantiveDeliveryBody(body)) {
    throw new Error(
      "Cannot persist non-substantive or canned delivery candidate",
    );
  }
  return {
    body,
    bodySha256: hashDeliveryBody(body),
    source: input.source,
    routeFamily: input.routeFamily ?? null,
    generationId: input.generationId ?? null,
    createdAt: new Date().toISOString(),
    outputIntegrityPassed: input.outputIntegrityPassed,
    outputContractPassed: input.outputContractPassed ?? null,
    safetyCompatible: input.safetyCompatible,
    publicationState: input.publicationState,
  };
}
/**
 * Extract the terminal execution generation from the adaptive-intelligence blob.
 *
 * The runtime mirrors routeExecutionGeneration into the AI blob alongside the
 * session row. This function is the single SSOT for reading that generation
 * value for DDC write/verification purposes both in finalization-gate and CPA.
 *
 * Returns 0 when the field is absent (pre-generation sessions or missing mirror).
 */
export function readTerminalGeneration(ai: Record<string, unknown>): number {
  return typeof ai.routeExecutionGeneration === "number"
    ? ai.routeExecutionGeneration
    : 0;
}

export function readDurableDeliveryCandidate(
  ai: unknown,
  currentGenerationId?: number | null,
  onStaleRejected?: (details: {
    candidateGenerationId: number | null;
    currentGenerationId: number;
  }) => void,
): DurableDeliveryCandidate | null {
  if (!ai || typeof ai !== "object") return null;
  const raw = (
    ai as Record<string, unknown>
  ).durableDeliveryCandidate;
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<DurableDeliveryCandidate>;
  if (
    !isSubstantiveDeliveryBody(candidate.body) ||
    typeof candidate.bodySha256 !== "string" ||
    typeof candidate.source !== "string" ||
    candidate.outputIntegrityPassed !== true ||
    candidate.safetyCompatible !== true ||
    (
      candidate.publicationState !== "advisory" &&
      candidate.publicationState !== "certified"
    )
  ) {
    return null;
  }
  if (hashDeliveryBody(candidate.body) !== candidate.bodySha256) {
    return null;
  }
  // Generation guard: reject stale candidates from an abandoned execution
  // generation to prevent them being published after a route restart.
  //
  // When currentGenerationId is a valid number, reject any candidate whose
  // generationId does not match — including candidates with generationId=null
  // (written before generation tracking was wired). A null candidate generationId
  // means the write site did not thread the generation through, which is
  // indistinguishable from a stale candidate from a prior run; treat it as stale.
  if (typeof currentGenerationId === "number") {
    if (candidate.generationId !== currentGenerationId) {
      onStaleRejected?.({
        candidateGenerationId: candidate.generationId ?? null,
        currentGenerationId,
      });
      return null;
    }
  }
  return candidate as DurableDeliveryCandidate;
}
