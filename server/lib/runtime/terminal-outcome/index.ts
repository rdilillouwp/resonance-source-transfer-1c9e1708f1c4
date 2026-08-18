// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL OUTCOME — barrel export for the V2 terminal contract.
// Task #1048. Importers should bring everything from this module so that
// any future internal restructuring stays opaque to call sites.
// ═══════════════════════════════════════════════════════════════════════════

export {
  isTerminalOutcomeV2Enabled,
  canonicalTerminalWriterOwnsTruth,
  legacyTerminalWriteShouldBypass,
  assertTerminalOutcomeV2Enabled,
  __resetTerminalOutcomeV2FlagForTests,
  __setTerminalOutcomeV2FlagForTests,
} from "./feature-flag";

export {
  resolveTerminalOutcome,
  buildFailureEnvelopeOutcome,
  type ResolveTerminalOutcomeInput,
  type ValidatorResult,
  type SafetySignal,
  type RuntimeErrorSignal,
  type PhaseInfo,
  type TrustSignals,
  type GroundingSignals,
} from "./resolve-terminal-outcome";

export {
  persistTerminalOutcome,
  type PersistTerminalOutcomeResult,
} from "./persist-terminal-outcome";

export {
  projectTerminalOutcomeForView,
  type TerminalOutcomeProjectionInput,
  type PublicViewPayload,
} from "./view-projector";

// Re-export the shared contract for convenience.
export type {
  TerminalOutcome,
  TerminalOutcomePublicationState,
  TerminalOutcomeStatus,
  SourceAnswerType,
  ValidationResult,
  ConfidencePosture,
  TerminalOutcomeReasonCode,
  TerminalOutcomeBanner,
} from "@shared/terminal-outcome";
export {
  TERMINAL_OUTCOME_PUBLICATION_STATES,
  TERMINAL_OUTCOME_STATUSES,
  SOURCE_ANSWER_TYPES,
  VALIDATION_RESULTS,
  CONFIDENCE_POSTURES,
  TERMINAL_OUTCOME_BANNERS,
  TERMINAL_OUTCOME_DELIVERY_STATES,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  buildWithheldFinalAnswer,
  publicationStateToStatus,
  publicationStateToValidationResult,
  publicationStateToDeliveryState,
  isTerminalOutcomePublicationState,
  isTerminalOutcome,
  mapColumnToCanonicalPublicationState,
} from "@shared/terminal-outcome";
export {
  sanitizePublicOutput,
  containsBlockMarkers,
  sanitizeRecordStrings,
} from "@shared/sanitize-public-output";
export {
  classifySourceAnswer,
  isInputMateriallyAmbiguous,
  type ClassifySourceAnswerInput,
  type ClassifySourceAnswerResult,
} from "@shared/classify-source-answer";
