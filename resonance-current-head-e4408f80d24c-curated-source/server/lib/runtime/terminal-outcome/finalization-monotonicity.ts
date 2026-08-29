import {
  isSubstantiveDeliveryBody,
} from "../output/durable-delivery-candidate";
export interface MonotonicityInput {
  priorBody: string | null;
  priorPublicationState:
    | "advisory"
    | "certified"
    | "withheld"
    | null;
  proposedBody: string | null;
  proposedPublicationState:
    | "advisory"
    | "certified"
    | "withheld";
  newBlockingCause:
    | "safety_violation"
    | "candidate_corruption"
    | "evidence_revoked"
    | "canonical_authority_conflict"
    | null;
}
export function enforceFinalizationMonotonicity(
  input: MonotonicityInput,
): {
  body: string | null;
  publicationState:
    | "advisory"
    | "certified"
    | "withheld";
  preventedDowngrade: boolean;
} {
  const priorDeliverable =
    isSubstantiveDeliveryBody(input.priorBody) &&
    (
      input.priorPublicationState === "advisory" ||
      input.priorPublicationState === "certified"
    );
  const proposedDowngrade =
    priorDeliverable &&
    input.proposedPublicationState === "withheld";
  if (
    proposedDowngrade &&
    input.newBlockingCause === null
  ) {
    return {
      body: input.priorBody,
      publicationState:
        input.priorPublicationState!,
      preventedDowngrade: true,
    };
  }
  return {
    body: input.proposedBody,
    publicationState:
      input.proposedPublicationState,
    preventedDowngrade: false,
  };
}
