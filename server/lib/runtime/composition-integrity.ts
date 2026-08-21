import {
  readActiveCompositionView,
  type ActiveCompositionInvalidCode,
  type ActiveCompositionView,
} from "./decision-route-authority";
import {
  buildMergedCapabilityDocument,
  hashSeamEquivalentOutputs,
  type MergedCapabilityDocument,
  type SeamPhaseOutput,
} from "./merged-capability-document";
import { hashStructuredData } from "./proof/step-hash";

export type CompositionIntegrityCode =
  | "ACTIVE_CAPABILITY_SET_INVALID"
  | "ACTIVE_CAPABILITY_PLAN_INCONSISTENT"
  | "ACTIVE_CAPABILITY_BINDING_INVALID"
  | "MERGED_CAPABILITY_DOCUMENT_MISSING"
  | "MERGED_CAPABILITY_DOCUMENT_INVALID"
  | "MERGED_CAPABILITY_DOCUMENT_HASH_MISMATCH";

export class CompositionIntegrityFailure extends Error {
  readonly name = "CompositionIntegrityFailure";
  readonly routeFailureClass = "COMPOSITION_INTEGRITY_FAILURE" as const;

  constructor(
    readonly code: CompositionIntegrityCode,
    readonly stage: string,
    readonly primaryRouteFamily?: string,
    options?: { cause?: unknown },
  ) {
    super(`Composition integrity failure at ${stage}: ${code}`, options);
  }
}

export function validateActiveCompositionState(
  ai: Record<string, unknown> | null | undefined,
  routeExecutionGeneration: number,
): { kind: "absent" } | { kind: "valid"; view: ActiveCompositionView } | {
  kind: "invalid"; code: ActiveCompositionInvalidCode; detail: string;
} {
  return readActiveCompositionView(ai, routeExecutionGeneration);
}

function canonicalDocumentHash(document: MergedCapabilityDocument): string {
  const { contentHash: _contentHash, ...withoutHash } = document;
  return hashStructuredData(withoutHash as Record<string, unknown>);
}

export function validateMergedCapabilityDocument(
  document: unknown,
  expectedActiveSet: ActiveCompositionView,
  seamEquivalentOutputs?: ReadonlyArray<SeamPhaseOutput>,
): { valid: true; document: MergedCapabilityDocument } | {
  valid: false; code: CompositionIntegrityCode; detail: string;
} {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    return { valid: false, code: "MERGED_CAPABILITY_DOCUMENT_MISSING", detail: "document is absent" };
  }
  const candidate = document as MergedCapabilityDocument;
  if (
    !candidate.activeSet ||
    !Array.isArray(candidate.capabilities) ||
    !candidate.shared ||
    !Array.isArray(candidate.shared.phaseOutputs) ||
    !Array.isArray(candidate.tensions) ||
    typeof candidate.contentHash !== "string" ||
    !candidate.compositionBinding ||
    typeof candidate.seamHash !== "string" ||
    typeof candidate.seamOutputCount !== "number"
  ) {
    return { valid: false, code: "MERGED_CAPABILITY_DOCUMENT_INVALID", detail: "document shape is incomplete" };
  }
  if (
    candidate.compositionBinding.planId !== expectedActiveSet.compositionBinding.planId ||
    candidate.compositionBinding.phaseIdsSha256 !== expectedActiveSet.compositionBinding.phaseIdsSha256 ||
    candidate.compositionBinding.routeExecutionGeneration !== expectedActiveSet.compositionBinding.routeExecutionGeneration ||
    (seamEquivalentOutputs !== undefined && (
      candidate.seamHash !== hashSeamEquivalentOutputs(seamEquivalentOutputs) ||
      candidate.seamOutputCount !== seamEquivalentOutputs.length
    ))
  ) {
    return { valid: false, code: "MERGED_CAPABILITY_DOCUMENT_HASH_MISMATCH", detail: "document binding or synthesis seam is stale" };
  }
  if (
    candidate.activeSet.primary !== expectedActiveSet.primary ||
    candidate.activeSet.isComposite !== expectedActiveSet.isComposite ||
    JSON.stringify(candidate.activeSet.activeRouteFamilies) !== JSON.stringify(expectedActiveSet.activeRouteFamilies) ||
    JSON.stringify(candidate.activeSet.activePhaseFamilies) !== JSON.stringify([...expectedActiveSet.activePhaseFamilies])
  ) {
    return { valid: false, code: "MERGED_CAPABILITY_DOCUMENT_INVALID", detail: "document active projection differs from the validated projection" };
  }
  if (canonicalDocumentHash(candidate) !== candidate.contentHash) {
    return { valid: false, code: "MERGED_CAPABILITY_DOCUMENT_HASH_MISMATCH", detail: "document content hash does not match" };
  }
  return { valid: true, document: candidate };
}

export function resolveAndValidateMergedCapabilityDocument(
  session: { mergedCapabilityDocument?: unknown } | null | undefined,
  expectedActiveSet: ActiveCompositionView,
  seamEquivalentOutputs: ReadonlyArray<SeamPhaseOutput>,
): MergedCapabilityDocument {
  const result = validateMergedCapabilityDocument(
    session?.mergedCapabilityDocument,
    expectedActiveSet,
    seamEquivalentOutputs,
  );
  if (!result.valid) {
    throw new CompositionIntegrityFailure(result.code, "merged_document_read", expectedActiveSet.primary);
  }
  return result.document;
}

/** Only the phase-controller synthesis seam may call this builder. */
export function buildValidatedMergedCapabilityDocument(
  outputs: ReadonlyArray<SeamPhaseOutput>,
  active: ActiveCompositionView,
): MergedCapabilityDocument {
  return buildMergedCapabilityDocument(outputs, {
    primary: active.primary,
    activeRouteFamilies: [...active.activeRouteFamilies],
    activePhaseFamilies: [...active.activePhaseFamilies],
    isComposite: active.isComposite,
    compositionBinding: {
      planId: active.compositionBinding.planId,
      phaseIdsSha256: active.compositionBinding.phaseIdsSha256,
      routeExecutionGeneration: active.compositionBinding.routeExecutionGeneration,
    },
  });
}