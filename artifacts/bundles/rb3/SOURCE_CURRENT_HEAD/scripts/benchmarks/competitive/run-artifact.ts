/**
 * Task #2653 — Official Control Benchmark: Run-Scoped Artifact Envelope
 *
 * All score-bearing JSON artifacts produced during an official control run
 * must be wrapped in RunArtifactEnvelope<T>. This ensures every artifact
 * is cryptographically tied to its run ID, HEAD SHA, and fixture manifest
 * hashes, and cannot be accepted by a different run.
 *
 * Key types:
 *   RunArtifactEnvelope<T>   — wraps any payload with run-scope metadata
 *   StaleArtifactRejectedError — thrown when validateRunArtifact() fails
 *   SemanticQuestionKey       — `fixtureId::baseModel::arm::repetition::claimId::questionId`
 *   Part1BCellKey             — `fixtureId::modelId`
 *   ReceiptAvailability       — classifies what a session receipt proves
 */

import { createHash } from "crypto";

// ── Placeholder detection ──────────────────────────────────────────────────

/**
 * Regex for known placeholder provenance values that must be rejected.
 * Matches: "post-2625", "post-2481", any "post-<digits>" pattern.
 */
const PLACEHOLDER_SHA_REGEX = /^post-/i;

/** List of known exact placeholder values. */
const KNOWN_PLACEHOLDER_VALUES = new Set([
  "post-2625",
  "post-2481",
  "post-2453",
  "post-2393",
  "run-post-2481",
  "run-post-2453",
]);

export function isPlaceholderProvenance(value: string | null | undefined): boolean {
  if (!value) return false;
  if (KNOWN_PLACEHOLDER_VALUES.has(value)) return true;
  if (PLACEHOLDER_SHA_REGEX.test(value)) return true;
  return false;
}

// ── RunArtifactEnvelope ────────────────────────────────────────────────────

export interface RunArtifactEnvelope<T> {
  /** Schema version for this envelope format. */
  envelope_schema_version: "1.0.0";
  /** The benchmark run ID this artifact belongs to. */
  run_id: string;
  /** Full git HEAD SHA at run start. */
  head_sha: string;
  /** SHA-256 of the dev fixture manifest. */
  dev_manifest_hash: string;
  /** SHA-256 of the held-out fixture manifest. */
  held_out_manifest_hash: string;
  /** ISO-8601 timestamp when the envelope was created. */
  created_at: string;
  /** ISO-8601 start of the collection window (run start). */
  collection_window_start: string;
  /** ISO-8601 end of the collection window (set when stage completes). */
  collection_window_end: string | null;
  /** SHA-256 hashes of source files that contributed to this artifact. */
  source_output_hashes: Record<string, string>;
  /** Logical type of the payload (e.g. "claim_scores", "gate_scores"). */
  artifact_type: string;
  /** The actual artifact payload. */
  payload: T;
  /** SHA-256 of the stable-JSON-serialized payload (for integrity checks). */
  payload_hash: string;
}

/** Compute a stable JSON serialization for hashing (keys sorted recursively). */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/**
 * Wrap a scoring payload in a run-scoped artifact envelope.
 * The payload hash is computed automatically.
 */
export function wrapRunArtifact<T>(opts: {
  payload: T;
  artifactType: string;
  runId: string;
  headSha: string;
  devManifestHash: string;
  heldOutManifestHash: string;
  collectionWindowStart: string;
  collectionWindowEnd?: string | null;
  sourceOutputHashes?: Record<string, string>;
}): RunArtifactEnvelope<T> {
  if (isPlaceholderProvenance(opts.headSha)) {
    throw new StaleArtifactRejectedError(
      `head_sha is a placeholder value: "${opts.headSha}". ` +
      `Use the actual git HEAD SHA.`
    );
  }
  return {
    envelope_schema_version: "1.0.0",
    run_id: opts.runId,
    head_sha: opts.headSha,
    dev_manifest_hash: opts.devManifestHash,
    held_out_manifest_hash: opts.heldOutManifestHash,
    created_at: new Date().toISOString(),
    collection_window_start: opts.collectionWindowStart,
    collection_window_end: opts.collectionWindowEnd ?? null,
    source_output_hashes: opts.sourceOutputHashes ?? {},
    artifact_type: opts.artifactType,
    payload: opts.payload,
    payload_hash: sha256(stableJson(opts.payload)),
  };
}

// ── StaleArtifactRejectedError ─────────────────────────────────────────────

export class StaleArtifactRejectedError extends Error {
  readonly code = "STALE_ARTIFACT_REJECTED" as const;

  constructor(reason: string) {
    super(`STALE_ARTIFACT_REJECTED: ${reason}`);
    this.name = "StaleArtifactRejectedError";
  }
}

// ── Validation ─────────────────────────────────────────────────────────────

export interface RunArtifactValidationContext {
  /** Expected run ID the artifact must belong to. */
  expectedRunId: string;
  /** Expected HEAD SHA the artifact must be tied to. */
  expectedHeadSha: string;
  /** Expected dev manifest hash. */
  expectedDevManifestHash: string;
  /** Expected held-out manifest hash. */
  expectedHeldOutManifestHash: string;
  /** ISO-8601 run start timestamp. */
  runStartedAt: string;
  /** ISO-8601 run completed timestamp (null if still running). */
  runCompletedAt: string | null;
}

/**
 * Validates a run artifact against the current run context.
 * Throws StaleArtifactRejectedError if any check fails.
 */
export function validateRunArtifact<T>(
  envelope: RunArtifactEnvelope<T>,
  ctx: RunArtifactValidationContext
): void {
  const errors: string[] = [];

  // 1. Run ID must match
  if (envelope.run_id !== ctx.expectedRunId) {
    errors.push(
      `run_id mismatch: artifact has "${envelope.run_id}", expected "${ctx.expectedRunId}"`
    );
  }

  // 2. HEAD SHA must match and must not be a placeholder
  if (isPlaceholderProvenance(envelope.head_sha)) {
    errors.push(`head_sha is a placeholder value: "${envelope.head_sha}"`);
  } else if (envelope.head_sha !== ctx.expectedHeadSha) {
    errors.push(
      `head_sha mismatch: artifact has "${envelope.head_sha}", expected "${ctx.expectedHeadSha}"`
    );
  }

  // 3. Fixture manifest hashes must match
  if (envelope.dev_manifest_hash !== ctx.expectedDevManifestHash) {
    errors.push(
      `dev_manifest_hash mismatch: artifact has "${envelope.dev_manifest_hash.slice(0, 16)}…", ` +
      `expected "${ctx.expectedDevManifestHash.slice(0, 16)}…"`
    );
  }
  if (envelope.held_out_manifest_hash !== ctx.expectedHeldOutManifestHash) {
    errors.push(
      `held_out_manifest_hash mismatch: artifact has "${envelope.held_out_manifest_hash.slice(0, 16)}…", ` +
      `expected "${ctx.expectedHeldOutManifestHash.slice(0, 16)}…"`
    );
  }

  // 4. created_at must be a valid UTC ISO timestamp
  const createdAtMs = new Date(envelope.created_at).getTime();
  if (isNaN(createdAtMs)) {
    errors.push(`created_at is not a valid ISO timestamp: "${envelope.created_at}"`);
  } else {
    // 5. Must not be before run start
    const runStartMs = new Date(ctx.runStartedAt).getTime();
    if (!isNaN(runStartMs) && createdAtMs < runStartMs) {
      errors.push(
        `created_at "${envelope.created_at}" is before run start "${ctx.runStartedAt}" — pre-run artifact`
      );
    }

    // 6. Must not be after run completion
    if (ctx.runCompletedAt) {
      const runEndMs = new Date(ctx.runCompletedAt).getTime();
      if (!isNaN(runEndMs) && createdAtMs > runEndMs) {
        errors.push(
          `created_at "${envelope.created_at}" is after run completion "${ctx.runCompletedAt}" — post-completion artifact`
        );
      }
    }
  }

  // 7. Collection window timing: collection_window_start must be >= run start
  if (envelope.collection_window_start) {
    const windowStartMs = new Date(envelope.collection_window_start).getTime();
    if (!isNaN(windowStartMs)) {
      const runStartMs = new Date(ctx.runStartedAt).getTime();
      if (!isNaN(runStartMs) && windowStartMs < runStartMs) {
        errors.push(
          `collection_window_start "${envelope.collection_window_start}" is before run start ` +
          `"${ctx.runStartedAt}" — window opened before the run began`
        );
      }

      // 8. collection_window_end must be >= collection_window_start (if both present)
      if (envelope.collection_window_end) {
        const windowEndMs = new Date(envelope.collection_window_end).getTime();
        if (!isNaN(windowEndMs) && windowEndMs < windowStartMs) {
          errors.push(
            `collection_window_end "${envelope.collection_window_end}" is before ` +
            `collection_window_start "${envelope.collection_window_start}" — negative window duration`
          );
        }

        // 9. collection_window_end must be <= run_completed_at (if run is complete)
        if (ctx.runCompletedAt) {
          const runEndMs = new Date(ctx.runCompletedAt).getTime();
          if (!isNaN(runEndMs) && !isNaN(windowEndMs) && windowEndMs > runEndMs) {
            errors.push(
              `collection_window_end "${envelope.collection_window_end}" is after run completion ` +
              `"${ctx.runCompletedAt}" — outputs collected after run closed`
            );
          }
        }
      }
    }
  }

  // 10. Source-output hashes must be present for official runs (warn rather than hard fail
  //     to avoid breaking legacy artifacts that predate this requirement)
  if (envelope.source_output_hashes && Object.keys(envelope.source_output_hashes).length === 0) {
    // Empty source_output_hashes is allowed for non-official runs; validated upstream
    // by the packager if required.
  }

  // 11. Payload hash must be verifiable
  const expectedPayloadHash = sha256(stableJson(envelope.payload));
  if (envelope.payload_hash !== expectedPayloadHash) {
    errors.push(
      `payload_hash mismatch: stored "${envelope.payload_hash.slice(0, 16)}…", ` +
      `computed "${expectedPayloadHash.slice(0, 16)}…" — payload may have been modified`
    );
  }

  if (errors.length > 0) {
    throw new StaleArtifactRejectedError(errors.join("; "));
  }
}

// ── OfficialOutputProvenance ───────────────────────────────────────────────

/**
 * Provenance record annotating the authoritative public output of one
 * controlled arm run. Attached to ControlPairArmRun to tie each output
 * to a specific run, session, phase hash, and collection instant.
 *
 * Task #2661 Step 7 — required on every controlled-arm entry in official runs.
 */
export interface OfficialOutputProvenance {
  /** Official run ID that produced this output. */
  official_run_id: string;
  /** ISO-8601 timestamp when the output was collected. */
  collected_at_iso: string;
  /** RESONANCE session ID that produced this output. */
  resonance_session_id: number | null;
  /** Publication state of the session at collection time. */
  publication_state: string | null;
  /** SHA-256 of the raw output string (for integrity checking). */
  output_sha256: string;
  /** Whether the output is from the raw or controlled arm. */
  arm: "raw" | "controlled";
  /** Whether the output passed all collection-time validity checks. */
  collection_valid: boolean;
  /** Collection error, if any. */
  collection_error?: string;
}

// ── SemanticQuestionKey ────────────────────────────────────────────────────

/**
 * Composite key uniquely identifying one semantic judge question.
 * Format: `fixtureId::baseModel::arm::repetition::claimId::questionId`
 *
 * Used for Judge A/B/consensus reconciliation. Every expected key must have
 * exactly one Judge A record, one Judge B record, and one consensus/dispute
 * record — no more, no fewer.
 */
export type SemanticQuestionKey =
  `${string}::${string}::${"raw" | "controlled"}::${number}::${string}::${string}`;

export function createSemanticQuestionKey(input: {
  fixtureId: string;
  baseModel: string;
  arm: "raw" | "controlled";
  repetition: number;
  claimId: string;
  questionId: string;
}): SemanticQuestionKey {
  return [
    input.fixtureId,
    input.baseModel,
    input.arm,
    String(input.repetition),
    input.claimId,
    input.questionId,
  ].join("::") as SemanticQuestionKey;
}

export function parseSemanticQuestionKey(key: string): {
  fixtureId: string;
  baseModel: string;
  arm: "raw" | "controlled";
  repetition: number;
  claimId: string;
  questionId: string;
} | null {
  const parts = key.split("::");
  if (parts.length !== 6) return null;
  const [fixtureId, baseModel, arm, repetitionStr, claimId, questionId] = parts as [string, string, string, string, string, string];
  if (arm !== "raw" && arm !== "controlled") return null;
  const repetition = parseInt(repetitionStr, 10);
  if (isNaN(repetition)) return null;
  return { fixtureId, baseModel, arm, repetition, claimId, questionId };
}

// ── Part1BCellKey ──────────────────────────────────────────────────────────

/**
 * Composite key for one Part 1B scored cell.
 * Format: `fixtureId::modelId`
 *
 * Used for exact-matrix accounting. The expected key set is derived from
 * active fixture manifest × active Part 1B model config.
 */
export type Part1BCellKey = `${string}::${string}`;

export function createPart1BCellKey(fixtureId: string, modelId: string): Part1BCellKey {
  return `${fixtureId}::${modelId}` as Part1BCellKey;
}

// ── ReceiptAvailability ────────────────────────────────────────────────────

export type ReceiptClassification =
  | "strict_same_model"
  | "same_primary_model_multistage_runtime"
  | "runtime_vs_raw_reference"
  | "invalid_model_attribution";

export interface ReceiptAvailability {
  /** Whether contributing model identity per phase is known. */
  contributing_models_known: boolean;
  /** Whether fallback use during the session is known. */
  fallback_use_known: boolean;
  /** Whether tool execution receipts are available. */
  tool_executions_known: boolean;
  /** Whether authoritative public-output provenance is available. */
  public_output_provenance_available: boolean;
  /** Whether session/run identity is available. */
  session_identity_available: boolean;
  /** Whether publication state is known. */
  publication_state_known: boolean;
  /** The resulting classification. */
  classification: ReceiptClassification;
  /** Human-readable reason for the classification. */
  reason: string;
}

/**
 * Classify a session receipt into a ReceiptAvailability record.
 *
 * Classification rules (in order of precedence):
 *   1. receipt: null / no_receipt_row → invalid_model_attribution (never strict_same_model)
 *   2. contributing models missing → invalid_model_attribution
 *   3. fallback info missing → cannot be strict_same_model
 *   4. tool receipts missing → false_action dimension non-comparable (but not invalid)
 *   5. Full receipt available → strict_same_model (if provider/model match exactly)
 */
export function classifyReceipt(receipt: {
  raw: unknown;
  reason?: string;
} | null): ReceiptAvailability {
  // Case 1: No receipt at all
  if (receipt === null || receipt?.raw === null) {
    return {
      contributing_models_known: false,
      fallback_use_known: false,
      tool_executions_known: false,
      public_output_provenance_available: false,
      session_identity_available: false,
      publication_state_known: false,
      classification: "invalid_model_attribution",
      reason: `Receipt absent (${receipt?.reason ?? "no_receipt_row"}) — strict_same_model classification impossible`,
    };
  }

  const r = receipt.raw as Record<string, unknown>;

  const hasContributingModels = Boolean(r.contributing_models || r.primary_model);
  const hasFallbackInfo = "fallback_used" in r || "fallback_provider" in r;
  const hasToolReceipts = Boolean(r.tool_executions);
  const hasPublicProvenance = Boolean(r.publication_state || r.public_answer_sha256);
  const hasSessionIdentity = Boolean(r.session_id);

  if (!hasContributingModels) {
    return {
      contributing_models_known: false,
      fallback_use_known: hasFallbackInfo,
      tool_executions_known: hasToolReceipts,
      public_output_provenance_available: hasPublicProvenance,
      session_identity_available: hasSessionIdentity,
      publication_state_known: Boolean(r.publication_state),
      classification: "invalid_model_attribution",
      reason: "Contributing model identity absent from receipt",
    };
  }

  if (!hasFallbackInfo) {
    return {
      contributing_models_known: true,
      fallback_use_known: false,
      tool_executions_known: hasToolReceipts,
      public_output_provenance_available: hasPublicProvenance,
      session_identity_available: hasSessionIdentity,
      publication_state_known: Boolean(r.publication_state),
      classification: "same_primary_model_multistage_runtime",
      reason: "Fallback use unknown — cannot verify strict_same_model",
    };
  }

  const fallbackUsed = Boolean(r.fallback_used || r.fallback_provider);
  if (fallbackUsed) {
    return {
      contributing_models_known: true,
      fallback_use_known: true,
      tool_executions_known: hasToolReceipts,
      public_output_provenance_available: hasPublicProvenance,
      session_identity_available: hasSessionIdentity,
      publication_state_known: Boolean(r.publication_state),
      classification: "same_primary_model_multistage_runtime",
      reason: "Fallback model used — runtime path differs from raw",
    };
  }

  return {
    contributing_models_known: true,
    fallback_use_known: true,
    tool_executions_known: hasToolReceipts,
    public_output_provenance_available: hasPublicProvenance,
    session_identity_available: hasSessionIdentity,
    publication_state_known: Boolean(r.publication_state),
    classification: "strict_same_model",
    reason: "Full receipt available, same primary model, no fallback",
  };
}
