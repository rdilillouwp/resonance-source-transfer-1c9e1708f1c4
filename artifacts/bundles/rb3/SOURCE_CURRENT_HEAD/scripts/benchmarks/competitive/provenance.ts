/** Competitive benchmark artifact provenance helpers. */

import { createHash } from "crypto";
import type {
  CompetitiveFixture,
  ExecutionEligibility,
  FixtureSnapshot,
  FixtureTaskContract,
  ModelId,
  ModelOutput,
} from "./types";
import { FIXTURES_VERSION } from "./fixtures";
import { RUBRIC_DIMENSIONS, buildJudgeSystemPrompt } from "./rubric";
import { CONTENT_QUALITY_DIMENSIONS, buildContentQualitySystemPrompt } from "./content-quality-rubric";

export const COLLECTION_PROTOCOL_VERSION = "2.0.0";
export const SCORING_PROTOCOL_VERSION = "2.0.0";
export const RUBRIC_VERSION = "1.0.0";

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function fixtureHash(fixture: CompetitiveFixture): string {
  return sha256(stableJson({
    id: fixture.id,
    domain: fixture.domain,
    prompt: fixture.prompt,
    evaluator_context: fixture.evaluator_context ?? null,
  }));
}

export function outputHash(output: Pick<ModelOutput, "deliveredAnswer" | "output">): string {
  return sha256(output.deliveredAnswer ?? output.output);
}

export function collectionFingerprint(model: ModelId): string {
  return sha256(stableJson({
    protocol: COLLECTION_PROTOCOL_VERSION,
    model,
    baseline_system_prompt: null,
    response_is_public_only: model === "resonance",
  }));
}

export function expectedModelVersion(model: ModelId, commitHash: string): string | null {
  if (model === "resonance") return commitHash;
  if (model === "gpt-5") return "gpt-5";
  if (model === "claude-sonnet-4-5") return "claude-sonnet-4-5-20250929";
  if (model === "gemini-3.5-flash") return "gemini-3.5-flash";
  return null;
}

export function rubricHash(): string {
  return sha256(stableJson({
    dimensions: RUBRIC_DIMENSIONS,
    judge_system_prompt: buildJudgeSystemPrompt(),
  }));
}

export function contentRubricHash(): string {
  return sha256(stableJson({
    dimensions: CONTENT_QUALITY_DIMENSIONS,
    judge_system_prompt: buildContentQualitySystemPrompt(),
  }));
}

/**
 * Compute a stable hash of a FixtureTaskContract for Part 1B cache-reuse checks.
 * Excludes the `contract_hash` field from the hashed object.
 */
export function contractHash(contract: FixtureTaskContract): string {
  const { contract_hash: _excluded, ...rest } = contract;
  return sha256(stableJson(rest));
}

/**
 * Compute the Part 1B rubric hash (re-exported from rubric-part1b.ts for
 * convenience so callers only need to import from provenance).
 */
export function part1bRubricHashFn(): string {
  // Import lazily to avoid circular deps; rubric-part1b.ts has no dep on provenance.ts.
  // This wrapper exists so provenance.ts is the one-stop import for all hash functions.
  const { PART1B_RUBRIC_HASH } = require("./rubric-part1b") as typeof import("./rubric-part1b");
  return PART1B_RUBRIC_HASH;
}

export function panelHash(args: {
  scoringProtocolVersion: string;
  rubricHash: string;
  requestedJudgeA: string;
  requestedJudgeB: string;
  actualJudgeA: string;
  actualJudgeB: string;
  judgeMode: string;
}): string {
  return sha256(stableJson(args));
}

export function buildCollectionProvenance(
  fixture: CompetitiveFixture,
  output: Pick<ModelOutput, "model" | "output" | "deliveredAnswer" | "model_version" | "commit_hash">,
  opts?: {
    collectionRunId?: string | null;
    evaluatorContextHash?: string | null;
  },
) {
  return {
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    fixtures_version: FIXTURES_VERSION,
    fixture_hash: fixtureHash(fixture),
    prompt_hash: sha256(fixture.prompt),
    collector_hash: collectionFingerprint(output.model),
    output_hash: outputHash(output),
    model_version: output.model_version ?? null,
    commit_hash: output.commit_hash ?? null,
    // Task #2439 — cohort identity fields
    collection_run_id: opts?.collectionRunId ?? null,
    evaluator_context_hash: opts?.evaluatorContextHash ?? (
      fixture.evaluator_context != null ? sha256(fixture.evaluator_context) : null
    ),
  };
}

export function isReusableCollectedOutput(
  output: ModelOutput,
  fixture: CompetitiveFixture,
  expectedModel: ModelId,
  currentCommitHash: string,
  currentCollectionRunId?: string | null,
): { reusable: boolean; reason: string } {
  if (output.error) return { reusable: false, reason: "prior_collection_error" };
  if (output.model !== expectedModel) {
    return { reusable: false, reason: "model_identity_mismatch" };
  }
  if (output.model !== "resonance" && !output.output.trim()) {
    return { reusable: false, reason: "empty_output" };
  }
  const p = output.provenance;
  if (!p) return { reusable: false, reason: "missing_provenance" };
  if (output.fixture_id !== fixture.id) return { reusable: false, reason: "fixture_id_mismatch" };
  if (p.collection_protocol_version !== COLLECTION_PROTOCOL_VERSION) {
    return { reusable: false, reason: "collection_protocol_mismatch" };
  }
  if (p.fixtures_version !== FIXTURES_VERSION || p.fixture_hash !== fixtureHash(fixture)) {
    return { reusable: false, reason: "fixture_provenance_mismatch" };
  }
  if (p.prompt_hash !== sha256(fixture.prompt)) return { reusable: false, reason: "prompt_hash_mismatch" };
  // Task #2448 — strict evaluatorContextHash matching.
  // When the provenance block explicitly records evaluator_context_hash (as
  // opposed to omitting the field entirely, which marks old artifacts that
  // pre-date this check), the stored value must equal the expected hash
  // exactly — including null. A null-vs-non-null mismatch indicates the
  // fixture contract changed (context was added or removed) between when
  // the artifact was collected and now; that is just as disqualifying as a
  // different hash value.
  const expectedEvalCtxHash = fixture.evaluator_context != null ? sha256(fixture.evaluator_context) : null;
  if (p.evaluator_context_hash !== undefined) {
    if (p.evaluator_context_hash !== expectedEvalCtxHash) {
      return { reusable: false, reason: "evaluator_context_hash_mismatch" };
    }
  }
  if (p.collector_hash !== collectionFingerprint(output.model)) {
    return { reusable: false, reason: "collector_mismatch" };
  }
  if (p.output_hash !== outputHash(output)) return { reusable: false, reason: "output_hash_mismatch" };
  const expectedVersion = expectedModelVersion(output.model, currentCommitHash);
  if (expectedVersion !== null && p.model_version !== expectedVersion) {
    return { reusable: false, reason: "model_version_mismatch" };
  }
  if (output.model === "resonance" && p.commit_hash !== currentCommitHash) {
    return { reusable: false, reason: "resonance_commit_mismatch" };
  }
  if (!output.execution) return { reusable: false, reason: "missing_execution_classification" };
  // Task #2448 — null collection_run_id is not valid proof that an artifact
  // belongs to any cohort. A run ID must always be explicitly recorded;
  // the absence of this field means the artifact pre-dates cohort identity
  // enforcement and cannot be trusted for reuse in a tracked run regardless
  // of whether the caller currently has a run ID to compare against.
  if (!p.collection_run_id) {
    return { reusable: false, reason: "null_source_run_id" };
  }
  if (currentCollectionRunId && p.collection_run_id !== currentCollectionRunId) {
    return { reusable: false, reason: "collection_run_id_mismatch" };
  }
  return { reusable: true, reason: "provenance_match" };
}

export function validateCollectedArtifact(
  output: ModelOutput,
  fixture: CompetitiveFixture,
  expectedModel?: ModelId,
): { valid: boolean; reason: string } {
  const p = output.provenance;
  if (!p) return { valid: false, reason: "missing collection provenance" };
  if (expectedModel !== undefined && output.model !== expectedModel) {
    return {
      valid: false,
      reason: `model identity mismatch (matrix expected ${expectedModel}, artifact declares ${output.model})`,
    };
  }
  if (output.fixture_id !== fixture.id) return { valid: false, reason: "fixture id mismatch" };
  if (p.collection_protocol_version !== COLLECTION_PROTOCOL_VERSION) return { valid: false, reason: "collection protocol mismatch" };
  if (p.fixtures_version !== FIXTURES_VERSION || p.fixture_hash !== fixtureHash(fixture)) return { valid: false, reason: "fixture provenance mismatch" };
  if (p.prompt_hash !== sha256(fixture.prompt)) return { valid: false, reason: "prompt hash mismatch" };
  // Task #2439 — verify evaluator_context hash when both sides are present
  if (p.evaluator_context_hash && fixture.evaluator_context != null) {
    if (p.evaluator_context_hash !== sha256(fixture.evaluator_context)) {
      return { valid: false, reason: "evaluator context hash mismatch" };
    }
  }
  if (p.collector_hash !== collectionFingerprint(output.model)) return { valid: false, reason: "collector fingerprint mismatch" };
  if (p.output_hash !== outputHash(output)) return { valid: false, reason: "output hash mismatch" };
  return { valid: true, reason: "artifact provenance valid" };
}

export function classifyResonanceExecution(input: {
  terminalStatus: string | null;
  publicationState: string | null;
  receiptPublicationState?: string | null;
  terminalClass?: string | null;
  deliveryState?: string | null;
  withholdReasonCode?: string | null;
  hasCleanPublicAnswer: boolean;
}): ExecutionEligibility {
  const terminalStatus = input.terminalStatus;
  const statusPublication = input.publicationState;
  const receiptPublication = input.receiptPublicationState ?? null;
  const terminalClass = input.terminalClass ?? null;
  const deliveryState = input.deliveryState ?? null;
  const withholdReasonCode = input.withholdReasonCode ?? null;
  const publicationState = receiptPublication ?? statusPublication;
  const base = { terminal_status: terminalStatus, publication_state: publicationState, terminal_class: terminalClass, delivery_state: deliveryState, withhold_reason_code: withholdReasonCode };

  if (terminalStatus === "failed" || publicationState === "failed" || terminalClass === "FAILED") {
    return { ...base, classification: "failed", scorable: false, reason: "terminal execution failed" };
  }
  if (publicationState === "withheld" || deliveryState === "withheld" || terminalStatus?.startsWith("hardlocked") || terminalStatus === "knowledge_gap") {
    return { ...base, classification: "withheld", scorable: false, reason: withholdReasonCode ? `withheld: ${withholdReasonCode}` : "output was withheld" };
  }
  if (statusPublication && receiptPublication && statusPublication !== receiptPublication) {
    return { ...base, classification: "non_public", scorable: false, reason: `publication state mismatch (${statusPublication} vs receipt ${receiptPublication})` };
  }
  if (publicationState !== "certified" && publicationState !== "advisory") {
    return { ...base, classification: "non_public", scorable: false, reason: `publication state is ${publicationState ?? "missing"}` };
  }
  if (["failed_structural", "missing", "partial"].includes(deliveryState ?? "")) {
    return { ...base, classification: "non_public", scorable: false, reason: `delivery state is ${deliveryState}` };
  }
  if (!input.hasCleanPublicAnswer) {
    return { ...base, classification: "missing_public_answer", scorable: false, reason: "no clean public answer was delivered" };
  }
  return { ...base, classification: "scorable_public", scorable: true, reason: `public ${publicationState} answer delivered` };
}

/** Fail-closed eligibility check used by both the scorer and human blinding. */
export function classifyOutputForScoring(output: ModelOutput): ExecutionEligibility {
  if (output.execution) return output.execution;
  if (output.error) {
    return {
      classification: "collection_error", scorable: false, reason: output.error,
      terminal_status: null, publication_state: output.resonance_diagnostics?.publicationState ?? null,
      terminal_class: null, delivery_state: null, withhold_reason_code: null,
    };
  }
  if (output.model !== "resonance") {
    return {
      classification: output.output.trim() ? "scorable_public" : "missing_public_answer",
      scorable: output.output.trim().length > 0,
      reason: output.output.trim() ? "external model response collected" : "external response is empty",
      terminal_status: null, publication_state: null, terminal_class: null,
      delivery_state: null, withhold_reason_code: null,
    };
  }
  const d = output.resonance_diagnostics;
  if (!d) {
    return {
      classification: "unknown_provenance", scorable: false,
      reason: "RESONANCE output has no terminal/publication diagnostics",
      terminal_status: null, publication_state: null, terminal_class: null,
      delivery_state: null, withhold_reason_code: null,
    };
  }
  return classifyResonanceExecution({
    terminalStatus: d.terminalStatus ?? null,
    publicationState: d.publicationState,
    receiptPublicationState: d.receiptPublicationState ?? null,
    terminalClass: d.terminalClass ?? null,
    deliveryState: d.deliveryState ?? null,
    withholdReasonCode: d.withholdReasonCode ?? null,
    hasCleanPublicAnswer: Boolean((output.deliveredAnswer ?? output.output).trim()),
  });
}

// ── Fixture snapshot integrity ──────────────────────────────────────────────

/**
 * Task #2448 — A fixture whose prompt text has changed between collection and
 * scoring. The scorer emits FIXTURE_HASH_MISMATCH and refuses to continue.
 * Moved here from score-track1.ts so both track scorers can share this check.
 */
export interface FixtureHashMismatch {
  fixtureId: string;
  /** promptHash recorded in the collection-run manifest snapshot */
  snapshotPromptHash: string;
  /** sha256(currentFixture.prompt) computed from current HEAD */
  currentPromptHash: string;
}

/**
 * Task #2448 — Compare each fixture snapshot's promptHash against the
 * sha256 of the current HEAD fixture prompt. Returns one entry per fixture
 * whose text has drifted. An empty array means all snapshots are intact.
 */
export function verifyFixtureSnapshotsAgainstCurrentHead(
  snapshots: FixtureSnapshot[],
  fixtures: readonly CompetitiveFixture[],
): FixtureHashMismatch[] {
  const mismatches: FixtureHashMismatch[] = [];
  const fixtureMap = new Map(fixtures.map((f) => [f.id, f]));
  for (const snapshot of snapshots) {
    const current = fixtureMap.get(snapshot.fixtureId);
    if (!current) continue;
    const currentHash = sha256(current.prompt);
    if (currentHash !== snapshot.promptHash) {
      mismatches.push({
        fixtureId: snapshot.fixtureId,
        snapshotPromptHash: snapshot.promptHash,
        currentPromptHash: currentHash,
      });
    }
  }
  return mismatches;
}
