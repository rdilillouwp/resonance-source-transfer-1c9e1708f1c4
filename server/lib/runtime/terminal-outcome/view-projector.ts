// ═══════════════════════════════════════════════════════════════════════════
// VIEW PROJECTOR — Task #1048 (master spec Part 7, §10)
//
// Pure read-only projection. Reads only persisted state and maps
// deterministically to the spec's /view response shape. Performs NO
// independent certification / validation derivation.
//
// HARD RULES (master spec Part 7):
//   • publicationState is the source of truth.
//   • validationResult is derived 1:1 from publicationState.
//   • publicOutcome.kind / .title come from the locked mapping table.
//   • Every public string is sanitized at the projection boundary.
//   • If a session was written under flag=OFF (no V2 envelope), project
//     the legacy fields read-only into the V2 shape — never write.
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from "node:crypto";
import {
  sanitizePublicOutput,
  validateAndRepairPublicAnswer,
} from "@shared/sanitize-public-output";
import {
  isTerminalOutcomePublicationState,
  mapColumnToCanonicalPublicationState,
  publicationStateToDeliveryState,
  publicationStateToValidationResult,
  TERMINAL_OUTCOME_BANNERS,
  TERMINAL_OUTCOME_REASON_CODES,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
  type ValidationResult,
} from "@shared/terminal-outcome";

// ─── Input: the raw row + adaptiveIntelligence envelope ──────────────────

export interface TerminalOutcomeProjectionInput {
  sessionId: number;
  status: string;
  publicationState: string | null;
  publicationReasonCode: string | null;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  protocolOutput?: string | null;
  adaptiveIntelligence: Record<string, unknown> | null | undefined;
  /** Optional pre-decoded V2 envelope from adaptiveIntelligence.terminalOutcome. */
  terminalOutcome?: TerminalOutcome | null;
  integrityScore?: number | null;
  routePhaseCount?: number | null;
  routeProfile?: string | null;
  routeDepthLabel?: string | null;
  proofHash?: string | null;
}

// ─── Output: the canonical /view payload (master spec Part 7) ────────────

export interface PublicViewPayload {
  sessionId: number;
  status: string;
  publicationState: TerminalOutcomePublicationState | "unknown";
  publicationReasonCode: string;
  validationResult: ValidationResult | "UNKNOWN";
  publicOutcome: {
    kind: string;
    title: string;
  };
  publicResponse: {
    title: string;
    summary: string;
    finalAnswer: string;
  };
  standardOutput: string;
  protocolOutput: string | null;
  integrityScore: number | null;
  proof: {
    validationResult: ValidationResult | "UNKNOWN";
    hash: string | null;
    evidenceHash: string | null;
  };
  routeProfile: string | null;
  routeDepthLabel: string | null;
  /** Discriminator so client code can adapt to V2 vs projected-legacy. */
  schemaVersion: "v2" | "legacy_projection";
  /** Causes surfaced in admin views. Empty for certified. */
  advisoryCauses: string[];
  withheldCauses: string[];
  failureCause: string | null;
  debugTraceId: string | null;
  webEvidence: Array<{ url: string; title: string; snippet: string; retrievedAt: string }> | null;
  groundedAt: string | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────

/**
 * Sanitize `publicationReasonCode` at the read/projection boundary so internal
 * breach type strings (written by triggerHardlock via buildFailureEnvelopeOutcome)
 * never reach public-facing API surfaces.
 *
 * Rules (defense-in-depth — applied to both the legacy and V2 projection paths):
 *   1. Values already in the canonical TerminalOutcomeReasonCode union → pass through.
 *   2. Known internal breach types and Hardlock:* patterns → map to public-safe equivalents.
 *   3. Anything else (unrecognized freeform string) → strip to "" rather than surface it.
 */
function sanitizePublicationReasonCode(raw: string): string {
  if (!raw) return "";

  // Already a canonical V2 reason code — safe to surface.
  if ((TERMINAL_OUTCOME_REASON_CODES as readonly string[]).includes(raw)) {
    return raw;
  }

  // Map known internal breach type strings (raw or with Hardlock: prefix) to
  // public-safe generic equivalents.
  const normalized = raw.startsWith("Hardlock:") ? raw.slice("Hardlock:".length) : raw;
  switch (normalized) {
    case "SYMBOLIC_CONTAMINATION":
    case "HARDLOCK_CONDITION_MET":
      return "content_policy";
    case "SECTION_0_VIOLATION":
    case "LEGAL_SAFETY_FAILURE":
      return "safety_policy";
    default:
      // Any other unrecognized value (including freeform error classes) — strip.
      return "";
  }
}

function decodeTerminalOutcomeFromEnvelope(
  ai: Record<string, unknown> | null | undefined,
): TerminalOutcome | null {
  if (!ai || typeof ai !== "object") return null;
  const raw = (ai as Record<string, unknown>).terminalOutcome;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion !== "v2") return null;
  if (typeof r.publicationState !== "string") return null;
  if (!isTerminalOutcomePublicationState(r.publicationState)) return null;
  return raw as TerminalOutcome;
}

/** Project a legacy session row into the V2 payload shape WITHOUT writing
 *  anything. Used when reading a flag-OFF row under flag-ON or when the
 *  V2 envelope is missing. */
function projectFromLegacy(
  input: TerminalOutcomeProjectionInput,
): PublicViewPayload {
  // Map legacy publication state values to the V2 vocabulary using the
  // single shared helper so /view and /status (Task #1080) cannot drift.
  // Mapping (master spec §1): canonical V2 values pass through; legacy
  // "provisional"/"review_required" project to "advisory"; everything
  // else (null, empty, unrecognized) becomes "unknown".
  const columnPub: TerminalOutcomePublicationState | "unknown" =
    mapColumnToCanonicalPublicationState(input.publicationState);

  // Task #1215 (F-002 — Baseline Authority Lock): the legacy projector
  // no longer falls back to `input.standardOutput` for the public final
  // answer. Baseline is comparison-only — never the protocol/proof
  // answer. When the synthesized body is missing, the projector emits
  // an empty final-answer slot (the assembler/UI surface the canonical
  // withhold envelope), rather than promoting baseline as the answer.
  const finalAnswer = validateAndRepairPublicAnswer(
    sanitizePublicOutput(input.synthesizedOutput ?? ""),
  ).text;

  const pub: TerminalOutcomePublicationState | "unknown" = columnPub;

  const banner =
    pub === "unknown"
      ? { title: "Unknown state", summary: "This session has no terminal outcome on file." }
      : TERMINAL_OUTCOME_BANNERS[pub];

  const validationResult: ValidationResult | "UNKNOWN" =
    pub === "unknown" ? "UNKNOWN" : publicationStateToValidationResult(pub);
  const deliveryKind = pub === "unknown" ? "unknown" : publicationStateToDeliveryState(pub);

  return {
    sessionId: input.sessionId,
    status: input.status,
    publicationState: pub,
    publicationReasonCode: sanitizePublicationReasonCode(input.publicationReasonCode ?? ""),
    validationResult,
    publicOutcome: { kind: deliveryKind, title: banner.title },
    publicResponse: {
      title: banner.title,
      summary: banner.summary,
      finalAnswer,
    },
    standardOutput: sanitizePublicOutput(input.standardOutput),
    protocolOutput: input.protocolOutput ? sanitizePublicOutput(input.protocolOutput) : null,
    integrityScore: input.integrityScore ?? null,
    proof: { validationResult, hash: input.proofHash ?? null, evidenceHash: null },
    routeProfile: input.routeProfile ?? null,
    routeDepthLabel: input.routeDepthLabel ?? null,
    schemaVersion: "legacy_projection",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    debugTraceId: null,
    webEvidence: null,
    groundedAt: null,
  };
}

/** SHA-256 hex digest of the serialised web evidence array.
 *  Returns null when evidence is absent or empty. */
function hashWebEvidence(
  evidence: Array<{ url: string; title: string; snippet: string; retrievedAt: string }> | null | undefined,
): string | null {
  if (!evidence || evidence.length === 0) return null;
  return createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
}

// ─── Main projector ─────────────────────────────────────────────────────

export function projectTerminalOutcomeForView(
  input: TerminalOutcomeProjectionInput,
): PublicViewPayload {
  // Prefer the explicit V2 envelope if the caller pre-decoded it.
  const envelope =
    input.terminalOutcome ?? decodeTerminalOutcomeFromEnvelope(input.adaptiveIntelligence);

  if (!envelope) {
    return projectFromLegacy(input);
  }

  // Cross-check: column publicationState should match envelope. If they
  // disagree (which the storage guard should prevent), prefer the column
  // — it is the master spec's source of truth.
  const columnPub = input.publicationState;
  const resolvedPub: TerminalOutcomePublicationState =
    columnPub && isTerminalOutcomePublicationState(columnPub) && columnPub !== envelope.publicationState
      ? columnPub
      : envelope.publicationState;

  const pub: TerminalOutcomePublicationState = resolvedPub;

  // A V2 envelope is authoritative.  Its explicit null finalAnswer means
  // non-delivery and must never fall through to a stale synthesized candidate.
  // Failed/withheld envelopes suppress every answer-bearing legacy field even
  // if corruption left bytes in the envelope itself.
  const isPositiveDelivery = pub === "certified" || pub === "advisory";
  const finalAnswer = validateAndRepairPublicAnswer(
    sanitizePublicOutput(isPositiveDelivery ? (envelope.finalAnswer ?? "") : ""),
  ).text;

  const banner = TERMINAL_OUTCOME_BANNERS[pub];
  const validationResult = publicationStateToValidationResult(pub);
  const deliveryKind = publicationStateToDeliveryState(pub);
  const standardOutput = isPositiveDelivery
    ? sanitizePublicOutput(envelope.standardOutput ?? input.standardOutput ?? "")
    : "";
  const protocolOutput = !isPositiveDelivery
    ? null
    : envelope.protocolOutput
      ? sanitizePublicOutput(envelope.protocolOutput)
      : input.protocolOutput
        ? sanitizePublicOutput(input.protocolOutput)
        : null;

  const evidence = null;
  const evidenceHash = hashWebEvidence(evidence);

  return {
    sessionId: input.sessionId,
    status: input.status,
    publicationState: pub,
    publicationReasonCode: sanitizePublicationReasonCode(
      envelope.publicationReasonCode ?? input.publicationReasonCode ?? "",
    ),
    validationResult,
    publicOutcome: { kind: deliveryKind, title: banner.title },
    publicResponse: {
      title: banner.title,
      summary: banner.summary,
      finalAnswer,
    },
    standardOutput,
    protocolOutput,
    integrityScore: envelope.integrityScore ?? input.integrityScore ?? null,
    proof: {
      validationResult,
      hash: envelope.proofHash ?? input.proofHash ?? null,
      evidenceHash,
    },
    routeProfile: input.routeProfile ?? null,
    routeDepthLabel: input.routeDepthLabel ?? null,
    schemaVersion: "v2",
    advisoryCauses: envelope.advisoryCauses ?? [],
    withheldCauses: envelope.withheldCauses ?? [],
    failureCause: envelope.failureCause ?? null,
    debugTraceId: envelope.debugTraceId,
    webEvidence: null,
    groundedAt: null,
  };
}
