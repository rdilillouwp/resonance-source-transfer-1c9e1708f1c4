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
import { resolvePublicOutcome } from "@shared/public-outcome";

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
  /** Persisted web evidence snapshot for grounded_certified sessions. */
  webEvidenceSnapshot?: Array<{ url: string; title: string; snippet: string; retrievedAt: string }> | null;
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
    /** SHA-256 hex digest of the serialised web evidence snapshot.
     *  Populated only for grounded_certified sessions; null otherwise. */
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
  /** Live web evidence items for grounded_certified sessions. */
  webEvidence: Array<{ url: string; title: string; snippet: string; retrievedAt: string }> | null;
  /**
   * Task #1926: ISO-8601 timestamp of when the first evidence item was
   * retrieved. Derived from `evidence[0].retrievedAt`. Null when not a
   * grounded_certified session or when no evidence was persisted.
   */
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

/**
 * Task #2227 (Step 3) — canonical publication DECISION for the read layer.
 *
 * The decision of which state a row resolves to (certified / grounded_certified
 * / advisory / withheld) must come from the ONE canonical resolver,
 * `resolvePublicOutcome`, so this /view projector can never disagree with the
 * other read surfaces that consult the same helper (the deferred Server
 * Surfaces task wires /status to it). The resolver models only the states
 * where an answer was produced (certified / grounded_certified / advisory)
 * plus `withheld_refused`; it has no `failed` concept, so `failed` passes
 * through unchanged here (the deferred surface/client tasks migrate the full
 * wire contract). The resolver's decision is mapped BACK into this projector's
 * publication-state vocabulary so every derived wire field (banner,
 * validationResult, deliveryKind, reported publicationState) stays
 * single-sourced and mutually consistent.
 *
 * In the common case — a positive state WITH a usable answer body — the
 * decision is identity, so the wire output is byte-for-byte unchanged. The
 * only behavioural change is the fail-safe: a positive state whose body is
 * absent resolves to `withheld`, matching the resolver's "an unearned
 * positive label is never surfaced" invariant. `resolvePublicOutcome` never
 * throws on a read (its `withheld_refused` returns bypass the non-negotiable
 * assertion or only fire when no body is present), so this is safe on the
 * read path.
 */
function canonicalPublicationDecision(
  pub: TerminalOutcomePublicationState,
  finalAnswerBody: string,
): TerminalOutcomePublicationState {
  if (pub === "failed") return pub;
  const outcome = resolvePublicOutcome({
    publicationState: pub,
    finalAnswerBody,
  });
  switch (outcome.kind) {
    case "delivered_certified":
      return "certified";
    case "delivered_grounded_certified":
      return "grounded_certified";
    case "delivered_advisory":
      return "advisory";
    case "withheld_refused":
      return "withheld";
    default: {
      const _exhaustive: never = outcome.kind;
      return _exhaustive;
    }
  }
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

  // Task #2227 (Step 3): route the decision through the ONE canonical
  // resolver so this projector cannot drift from the other read surfaces.
  // "unknown" has no resolver model and stays pessimistic here.
  const pub: TerminalOutcomePublicationState | "unknown" =
    columnPub === "unknown"
      ? "unknown"
      : canonicalPublicationDecision(columnPub, finalAnswer);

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

  // Sanitize at the boundary, even though persistTerminalOutcome already
  // sanitized at write time. Defense-in-depth per master spec §10. After
  // sanitization, run the corruption guard so a botched-decode tail or
  // leaked framing token never reaches the user (Task #1080).
  const finalAnswer = validateAndRepairPublicAnswer(
    sanitizePublicOutput(envelope.finalAnswer ?? input.synthesizedOutput ?? ""),
  ).text;

  // Task #2227 (Step 3): route the resolved state through the ONE canonical
  // resolver so /view cannot drift from the other read surfaces. Common
  // case (a positive state WITH a body) is identity; a positive state whose
  // body is absent fail-safes to withheld.
  const pub: TerminalOutcomePublicationState =
    canonicalPublicationDecision(resolvedPub, finalAnswer);

  const banner = TERMINAL_OUTCOME_BANNERS[pub];
  const validationResult = publicationStateToValidationResult(pub);
  const deliveryKind = publicationStateToDeliveryState(pub);
  const standardOutput = sanitizePublicOutput(
    envelope.standardOutput ?? input.standardOutput ?? "",
  );
  const protocolOutput = envelope.protocolOutput
    ? sanitizePublicOutput(envelope.protocolOutput)
    : input.protocolOutput
      ? sanitizePublicOutput(input.protocolOutput)
      : null;

  const evidence = input.webEvidenceSnapshot ?? null;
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
    webEvidence: evidence,
    groundedAt: evidence && evidence.length > 0 ? evidence[0].retrievedAt : null,
  };
}
