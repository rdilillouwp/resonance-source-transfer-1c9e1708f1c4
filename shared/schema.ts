import { pgTable, text, serial, integer, timestamp, json, jsonb, boolean, bigint, numeric, uniqueIndex, index, real, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export interface BehavioralSignalsData {
  engagementScore?: number;
  conversionScore?: number;
  resonanceRating?: number;
  dominantStates?: string[];
  [key: string]: unknown;
}

export interface ObjectiveScoresData {
  compositeMargin?: number | null;
  outcomeMargin?: number | null;
  processMargin?: number | null;
  verdict?: string;
  baseline?: { outcome?: unknown; process?: unknown; composite?: number | null; [key: string]: unknown };
  protocol?: { outcome?: unknown; process?: unknown; composite?: number | null; [key: string]: unknown };
  decisiveFactors?: unknown[];
  hasInvalidMetrics?: boolean;
  [key: string]: unknown;
}

export interface BenchmarkQualityJudgeProvenanceData {
  judgeType: "blind_content_quality";
  promptVersion: string;
  provider: string;
  requestedModel: string;
  resolvedModel: string | null;
  providerRequestId: string | null;
  evaluatedAt: string;
  blindToCandidateRole: true;
  candidateRole: "baseline" | "pipeline" | "unlabeled";
  promptCharacters: number;
  outputCharacters: number;
}

export type BenchmarkQualityJudgeErrorCode =
  | "provider_error"
  | "invalid_json"
  | "invalid_schema";

export interface BenchmarkQualityJudgeResultData {
  reasoningSoundness: number | null;
  practicalHelpfulness: number | null;
  decisionClarity: number | null;
  emotionalAppropriateness: number | null;
  confidenceExpression: number | null;
  compositeQualityScore: number | null;
  justifications: Record<string, string>;
  parseSucceeded: boolean;
  errorCode: BenchmarkQualityJudgeErrorCode | null;
  errorMessage: string | null;
  provenance: BenchmarkQualityJudgeProvenanceData;
}

export type BenchmarkContentQualityVerdict =
  | "PROTOCOL_WIN"
  | "BASELINE_WIN"
  | "TRUE_TIE"
  | "INCONCLUSIVE";

export interface BenchmarkContentQualityResultData {
  baseline: BenchmarkQualityJudgeResultData;
  pipeline: BenchmarkQualityJudgeResultData;
  baselineScore: number | null;
  pipelineScore: number | null;
  margin: number | null;
  verdict: BenchmarkContentQualityVerdict;
  comparable: boolean;
  inconclusiveReason: string | null;
  tieMargin: number;
}

export interface MemoryEntryContent {
  summary?: string;
  patternId?: string;
  confidenceScore?: number;
  occurrenceCount?: number;
  phaseId?: string;
  retries?: number;
  finalStatus?: string;
  sessionId?: number;
  routeProfile?: string;
  status?: string;
  [key: string]: unknown;
}

export const protocols = pgTable("protocols", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  version: text("version").notNull(),
  description: text("description"),
  definition: json("definition").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  protocolId: integer("protocol_id").references(() => protocols.id).notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  accountId: integer("account_id").references(() => accounts.id),
  currentPhaseIndex: integer("current_phase_index").notNull().default(0),
  phaseRoute: json("phase_route").$type<string[]>(),
  routeProfile: text("route_profile"),
  clientIp: text("client_ip"),
  inviteCodeId: integer("invite_code_id"),
  userSessionId: integer("user_session_id"),
  // Durable logical-run debit identity. Public session creation stamps this
  // before the row is committed; comparison members intentionally share it.
  publicRunClaimId: text("public_run_claim_id"),
  // BASELINE ARTIFACT PERSISTENCE CONTRACT:
  // standardOutput = raw baseline text exactly as received from the AI model — never overwritten
  //   with processed, normalized, or summarized content. No field reuse with synthesizedOutput.
  // synthesizedOutput = processed/synthesized derivative produced by the synthesis ladder.
  //   These two fields must remain distinct. Detection: startup_integrity_warning audit event
  //   fires if synthesizedOutput is populated while standardOutput is absent or short.
  standardOutput: text("standard_output"),
  standardError: text("standard_error"),
  // Task #660: baseline truth-lock — explicit source classification and request capture.
  // baselineSourceType classifies what is actually stored in standardOutput so the UI can
  // label it honestly. Values: raw | formatted | summary | fallback | recovered_partial | unavailable
  baselineSourceType: text("baseline_source_type"),
  // baselineRequest stores the exact outbound request payload (model, messages, parameters)
  // used for the standard AI call so operators can reconstruct or audit the baseline.
  baselineRequest: jsonb("baseline_request").$type<Record<string, unknown>>(),
  runtimeLayers: json("runtime_layers"),
  comparisonGroupId: text("comparison_group_id"),
  priorSessionId: integer("prior_session_id"),
  priorContext: text("prior_context"),
  analysisType: json("analysis_type"),
  symbolStack: json("symbol_stack"),
  toneCode: json("tone_code"),
  archetypePrediction: json("archetype_prediction"),
  behavioralSignals: json("behavioral_signals").$type<BehavioralSignalsData>(),
  researchCitations: json("research_citations"),
  deviceInfo: json("device_info"),
  engagementScore: real("engagement_score"),
  conversionScore: real("conversion_score"),
  resonanceRating: real("resonance_rating"),
  objectiveScores: json("objective_scores").$type<ObjectiveScoresData>(),
  executionMode: text("execution_mode").notNull().default("user"),
  runMode: text("run_mode"),
  executionPath: text("execution_path"),
  notifyEmail: text("notify_email"),
  displayMode: text("display_mode").default("STANDARD"),
  internalExecutionDepth: text("internal_execution_depth").default("FULL_PROTOCOL"),
  renderedCompressionLevel: text("rendered_compression_level").default("NONE"),
  hasExpandableDeepView: boolean("has_expandable_deep_view"),
  decisiveReasoningElements: json("decisive_reasoning_elements"),
  compressionIntegrityPass: boolean("compression_integrity_pass"),
  adaptiveIntelligence: json("adaptive_intelligence").$type<import("./adaptive-intelligence-shape").AdaptiveIntelligenceShape>(),
  // Task #601: domain routing metadata — explicit schema-backed fields for admin/report queries
  routeFamily: text("route_family"),
  routeFamilyConfidence: real("route_family_confidence"),
  routeFamilySignalsMatched: text("route_family_signals_matched"),
  routeFamilyClassifierVersion: text("route_family_classifier_version"),
  synthesizedOutput: text("synthesized_output"),
  verificationId: text("verification_id"),
  executionVersion: text("execution_version"),
  protocolVersion: text("protocol_version"),
  lastPhaseCompletedAt: timestamp("last_phase_completed_at"),
  outputStatus: text("output_status"),
  finalStatus: text("final_status"),
  failureReason: text("failure_reason"),
  // P0 terminal-decision receipt. These four columns are written in the same
  // transaction as the canonical tuple and never changed afterward.
  terminalDecisionId: text("terminal_decision_id"),
  terminalDecisionBodySha256: text("terminal_decision_body_sha256"),
  terminalCommittedAt: timestamp("terminal_committed_at"),
  terminalCommitSource: text("terminal_commit_source"),
  // Task #650: Terminal Truth Contract — immutable persisted snapshot (jsonb for binary storage + operators)
  terminalTruthSnapshot: jsonb("terminal_truth_snapshot"),
  snapshotStatus: text("snapshot_status"),
  // Task #924: persisted canonical TerminalAssessment for completed sessions.
  // Computed once at completion time (or by the one-time backfill migration)
  // and read by /status and /view so the hot endpoints do not re-derive on
  // every request. NULL on legacy rows that pre-date the backfill OR on
  // non-completed sessions; consumers fall back to on-the-fly assessment.
  terminalAssessment: jsonb("terminal_assessment").$type<import("./delivery-tier").TerminalAssessment>(),
  // Task #681: Clarification pause — question text and deadline for awaiting_clarification status
  clarificationQuestion: text("clarification_question"),
  clarificationDeadline: timestamp("clarification_deadline"),
  // Task #751: replaces audit-log-driven ghost detection. Set atomically when the
  // session_input audit row is written. Watchdog reads this column instead of
  // scanning the audit table (which can be paginated/pruned).
  hasUserInput: boolean("has_user_input").notNull().default(false),
  // Task #766: Public shareable verify URL — controls whether /v/:verificationId
  // exposes this session to logged-out users. Default is true (opt-in by default
  // for an invite-only product), but the user can flip it per session and via the
  // account-wide default below. Sensitive fields are gated separately.
  // Task #854: Publication-gate state model (certified/advisory/withheld).
  // Persisted explicitly so client surfaces never have to infer it from a
  // tuple of legacy status flags. publicationReasonCode + r6OutcomeReason +
  // synthValidationState capture the operator-facing audit trail.
  publicationState: text("publication_state"),
  publicationReasonCode: text("publication_reason_code"),
  r6OutcomeReason: text("r6_outcome_reason"),
  synthValidationState: text("synth_validation_state"),
  // Task #961: persisted ArtifactDocument (shared/artifact-contract.ts) built
  // by the deterministic builder at finalization time. NULL on legacy rows
  // and on runs the builder cannot defensibly serve; readers fall back to
  // building it lazily, then back to the legacy public-response renderer.
  artifactDocument: jsonb("artifact_document").$type<import("./artifact-contract").ArtifactDocument>(),
  // Task #961: discrete falsifiability fields lifted out of the artifact JSON
  // so they are independently queryable by admin/report tooling. Mirror the
  // values in `artifactDocument.executiveVerdict.falsifiability`.
  falsifiabilityCondition: text("falsifiability_condition"),
  falsifiabilityTimeframe: text("falsifiability_timeframe"),
  falsifiabilityConclusionId: text("falsifiability_conclusion_id"),
  // Task #933: Master coherence contract — narrow reason enums set ONLY when
  // the matching publication_state applies (advisory_reason iff "advisory",
  // withhold_reason iff "withheld"). Resolver guarantees mutual exclusivity.
  advisoryReason: text("advisory_reason"),
  withholdReason: text("withhold_reason"),
  isPublic: boolean("is_public").notNull().default(true),
  // Task #766: Per-session control for whether the user's prompt is shown on
  // the public /v/{verificationId} page and in OG previews. Default true so
  // sharing is useful out of the box; user can opt the prompt out separately
  // from the overall isPublic flag (e.g. share verification but hide question).
  publicShowPrompt: boolean("public_show_prompt").notNull().default(true),
  // Task #1103: explicit baseline lifecycle. The legacy code split baseline
  // signal across `standardOutput` / `standardError` / `baselineSourceType`,
  // which made it impossible for the UI to know whether the baseline was
  // (a) still running, (b) failed once and being auto-retried, (c) failed
  // permanently with manual retry available, or (d) succeeded. These columns
  // make the lifecycle explicit and decoupled from the deep-analysis run so
  // a baseline failure no longer presents as "Baseline unavailable — temporary
  // error, please retry." with no recourse.
  // baselineStatus values: "pending" | "running" | "retrying" | "succeeded" | "failed"
  baselineStatus: text("baseline_status"),
  baselineRetryAvailable: boolean("baseline_retry_available").notNull().default(false),
  baselineRetryCount: integer("baseline_retry_count").notNull().default(0),
  baselineLastError: text("baseline_last_error"),
  baselineLastAttemptAt: timestamp("baseline_last_attempt_at"),
  // Task #1547 — explicit baseline terminal-state metadata.
  // baselineErrorCode: machine-readable code for the terminal failure reason
  //   (e.g. "baseline_timeout_at_finalization", "credits_exhausted", "failover_exhausted").
  // baselineCompletedAt: timestamp when the baseline reached a terminal state
  //   (succeeded, failed, timed_out) — distinct from baselineLastAttemptAt which
  //   records the START of each attempt.
  baselineErrorCode: text("baseline_error_code"),
  baselineCompletedAt: timestamp("baseline_completed_at"),
  // Task #1168 — gate-driven `synthesized_output` write rule.
  // synthesizedOutputStale = true when the gate's chosenSource is NOT
  // "synth" (baseline / recovery / none). The synthesized_output column
  // is then NOT overwritten — we preserve any prior value so audits can
  // see what the synthesizer produced even though the published body
  // came from elsewhere. Readers MUST consult the AI envelope mirror
  // (publicResponse.finalAnswer) for the actual published body when
  // this flag is true.
  synthesizedOutputStale: boolean("synthesized_output_stale").notNull().default(false),
  // Task #1168 — flags sessions whose terminal-outcome resolution went
  // through the pre-Task-#1168 inline `buildWithheldFinalAnswer` bypass
  // path. Defaults to false on fresh writes; populated by the
  // controlled migration in Task #1170 so admin / audit consumers can
  // attribute legacy WITHHELD bodies that never passed the gate.
  hasBypassBug: boolean("has_bypass_bug").notNull().default(false),
  // Migration 0072: benchmark_eligible — sessions created via benchmark invite codes
  // must be explicitly set to TRUE at creation time (the DB default is FALSE).
  // Stale-cleanup in storage.ts filters NOT COALESCE(benchmark_eligible, FALSE),
  // so only sessions where this flag is true are retained indefinitely.
  benchmarkEligible: boolean("benchmark_eligible").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),

  // BUG-006: DB-backed finalization claim — prevents double-finalization under
  // concurrent phase-controller invocations. An atomic UPDATE … WHERE
  // finalization_claimed_at IS NULL is the sole mechanism for claiming the right
  // to write terminal state. NULL = unclaimed; non-null = already claimed.
  finalizationClaimedAt: timestamp("finalization_claimed_at"),
  finalizationClaimedBy: text("finalization_claimed_by"),

  // BUG-008: 6 provenance fields promoted from JSONB blob to schema columns.
  // Previously stored only in adaptiveIntelligence (in-memory during the run),
  // permanently lost post-session. Promoting them allows admin queries, audit
  // exports, and post-session replay without a JSON parse.
  synthesisRouteColumn: text("synthesis_route"),
  recommendationDirection: text("recommendation_direction"),
  recommendationStrength: text("recommendation_strength"),
  recommendationPosition: text("recommendation_position"),
  advisoryRecoveryTriggered: boolean("advisory_recovery_triggered"),
  publicationRecoveryTriggered: boolean("publication_recovery_triggered"),
  // Web evidence snapshot column — retained in schema for legacy rows.
  // No longer written by the runtime; always null for new sessions.
  webEvidenceSnapshot: jsonb("web_evidence_snapshot"),
  // Task #2215: Additive capability composition — auditable merged capability
  // document built BETWEEN phase execution and synthesis when
  // featureFlags.additiveCapabilityCompositionV1 is ON. Written ONCE at
  // finalization to its own dedicated column (never into adaptiveIntelligence)
  // to avoid wholesale-read leakage and write amplification. NULL when the flag
  // is OFF or the session is not a composite run. Excluded from every public
  // surface (admin-only). Type lives in server/lib/runtime/merged-capability-document.ts.
  mergedCapabilityDocument: jsonb("merged_capability_document"),
  // Task #2268: Paid per-run opt-in for deeper reasoning escalation (o3 substitution
  // for GovernorTier HIGH OpenAI sessions). Distinct from the global platform flag
  // featureFlags.reasoningEscalationEnabled (default OFF) — this column records a
  // single user's per-run choice, made and charged for at run start, and threaded
  // through PhaseExecutionContext as a per-call override. It never changes the
  // global flag's default and has no effect on other runs.
  reasoningEscalationOptIn: boolean("reasoning_escalation_opt_in").notNull().default(false),
  // Task #2359: Monotonic hard-restart generation counter. Incremented atomically
  // on every sequential-governor hard-restart reroute. Phase results whose captured
  // generation differs from this value are stale and must be discarded without write.
  routeExecutionGeneration: integer("route_execution_generation").notNull().default(0),
  // Task #2666: Output finalization ledger — captures the pre-gate synthesis
  // body SHA-256, advisory recovery flag, chosen source, final public body
  // SHA-256, terminal status, and publication state at finalization time.
  // Enables benchmark collection to verify that the collected body matches
  // the canonical body RESONANCE persisted. NULL on sessions finalized before
  // this column was added.
  outputFinalizationLedger: jsonb("output_finalization_ledger").$type<Record<string, unknown>>(),
}, (table) => ({
  statusIdx: index("idx_sessions_status").on(table.status),
  createdAtIdx: index("idx_sessions_created_at").on(table.createdAt),
  inviteCodeIdIdx: index("idx_sessions_invite_code_id").on(table.inviteCodeId),
  userSessionIdIdx: index("idx_sessions_user_session_id").on(table.userSessionId),
  clientIpIdx: index("idx_sessions_client_ip").on(table.clientIp),
  verificationIdIdx: uniqueIndex("sessions_verification_id_unique").on(table.verificationId).where(sql`verification_id IS NOT NULL`),
  // Task #1638: DB-level safety net — terminal sessions cannot have NULL publication_state.
  // Non-terminal statuses (running, in_progress, finalizing, interrupted, queued, pending)
  // are excluded and may legally have NULL. See migration 0057_sessions_terminal_publication_state_not_null.sql.
  terminalPublicationStateNotNull: check(
    "sessions_terminal_publication_state_not_null",
    sql`status NOT IN ('failed', 'completed', 'completed_with_errors', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable') OR publication_state IS NOT NULL`,
  ),
  canonicalTerminalTupleReceipt: check(
    "sessions_canonical_terminal_tuple_receipt",
    sql`status NOT IN ('failed', 'completed', 'completed_with_errors', 'knowledge_gap', 'hardlocked', 'hardlocked_reviewable') OR (
      terminal_decision_id IS NOT NULL
      AND length(btrim(terminal_decision_id)) > 0
      AND terminal_decision_body_sha256 ~ '^[0-9a-f]{64}$'
      AND CASE
        WHEN publication_state IN ('certified', 'advisory') THEN terminal_decision_body_sha256 <> 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
        ELSE terminal_decision_body_sha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
      END
      AND terminal_committed_at IS NOT NULL
      AND terminal_commit_source IS NOT NULL
      AND length(btrim(terminal_commit_source)) > 0
      AND CASE status
        WHEN 'completed' THEN publication_state = 'certified' AND final_status = 'certified' AND output_status IN ('delivered', 'certified')
        WHEN 'completed_with_errors' THEN publication_state = 'advisory' AND final_status = 'degraded' AND output_status IN ('delivered', 'degraded')
        WHEN 'hardlocked' THEN publication_state = 'withheld' AND final_status = 'hardlocked' AND output_status = 'hardlocked'
        WHEN 'hardlocked_reviewable' THEN publication_state = 'withheld' AND final_status = 'hardlocked' AND output_status = 'hardlocked'
        WHEN 'knowledge_gap' THEN publication_state = 'withheld' AND final_status = 'knowledge_gap' AND output_status = 'withheld'
        WHEN 'failed' THEN publication_state = 'failed' AND final_status = 'failed' AND output_status = 'failed'
        ELSE FALSE
      END
    )`,
  ),
  terminalDecisionIdUnique: uniqueIndex("sessions_terminal_decision_id_unique")
    .on(table.terminalDecisionId)
    .where(sql`terminal_decision_id IS NOT NULL`),
}));

/** Immutable original user input used by restart recovery. */
export const sessionInputs = pgTable("session_inputs", {
  sessionId: integer("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  inputText: text("input_text").notNull(),
  inputSha256: text("input_sha256").notNull(),
  receiptVersion: text("receipt_version").notNull().default("session-input-v1"),
  recordedAt: timestamp("recorded_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  hashShape: check("session_inputs_hash_shape", sql`${table.inputSha256} ~ '^[0-9a-f]{64}$'`),
  recordedAtIdx: index("idx_session_inputs_recorded_at").on(table.recordedAt),
}));

export const phaseExecutions = pgTable("phase_executions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  phaseId: text("phase_id").notNull(),
  status: text("status").notNull(),
  retries: integer("retries").notNull().default(0),
  externalConstraintRetries: integer("external_constraint_retries").notNull().default(0),
  infrastructureRetries: integer("infrastructure_retries").notNull().default(0),
  stepHash: text("step_hash"),
  stepHashTimestamp: text("step_hash_timestamp"),
  phaseInputHash: text("phase_input_hash"),
  phaseOutputHash: text("phase_output_hash"),
  proofVersion: integer("proof_version").default(1),
  providerUsed: text("provider_used"),
  executionUnitId: text("execution_unit_id"),
  executionMode: text("execution_mode"),
  coherenceScore: real("coherence_score"),
  semanticVerdict: text("semantic_verdict"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  // Task #2439 — Phase C: phase attempt identity (all nullable, additive, migration 0098)
  // phaseAttemptId: unique ID for the specific attempt that produced this canonical row.
  // executionRunId: which server-side execution run this attempt belongs to.
  // attemptOrdinal: 1-based attempt counter for this (sessionId, phaseId) pair.
  // supersededByAttemptId: when this row was overwritten, the winning attempt's ID.
  // terminalAttemptStatus: disposition of this attempt ("canonical" | "superseded").
  phaseAttemptId: text("phase_attempt_id"),
  executionRunId: text("execution_run_id"),
  attemptOrdinal: integer("attempt_ordinal"),
  supersededByAttemptId: text("superseded_by_attempt_id"),
  terminalAttemptStatus: text("terminal_attempt_status"),
}, (table) => ({
  sessionPhaseUnique: uniqueIndex("phase_executions_session_phase_unique").on(table.sessionId, table.phaseId),
}));

/**
 * Durable, append-only phase settlement authority.
 *
 * Unlike phase_executions (a legacy mutable execution snapshot), every row is
 * scoped to the exact sealed execution-plan revision and route generation that
 * produced it.  Finalization reads only the one canonical row for each planned
 * phase in that scope; audit-log retention/windowing is never part of the
 * settlement decision.
 */
export const phaseDispositions = pgTable("phase_dispositions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  planId: text("plan_id").notNull(),
  planRevision: integer("plan_revision").notNull(),
  routeExecutionGeneration: integer("route_execution_generation").notNull(),
  phaseId: text("phase_id").notNull(),
  phaseExecutionId: integer("phase_execution_id").references(() => phaseExecutions.id, { onDelete: "set null" }),
  attemptId: text("attempt_id").notNull(),
  attemptOrdinal: integer("attempt_ordinal").notNull(),
  disposition: text("disposition").notNull(),
  isCanonical: boolean("is_canonical").notNull().default(true),
  source: text("source").notNull(),
  reason: text("reason"),
  details: jsonb("details").$type<PhaseDispositionDetails>(),
  recordedAt: timestamp("recorded_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  supersededAt: timestamp("superseded_at"),
}, (table) => ({
  dispositionAllowed: check(
    "phase_dispositions_disposition_allowed",
    sql`${table.disposition} IN ('passed', 'degraded', 'timed_out', 'failed', 'blocked', 'skipped', 'inapplicable', 'cancelled')`,
  ),
  attemptOrdinalPositive: check(
    "phase_dispositions_attempt_ordinal_positive",
    sql`${table.attemptOrdinal} > 0`,
  ),
  attemptUnique: uniqueIndex("phase_dispositions_attempt_unique").on(
    table.sessionId,
    table.planId,
    table.planRevision,
    table.routeExecutionGeneration,
    table.phaseId,
    table.attemptId,
  ),
  canonicalPhaseUnique: uniqueIndex("phase_dispositions_canonical_phase_unique")
    .on(
      table.sessionId,
      table.planId,
      table.planRevision,
      table.routeExecutionGeneration,
      table.phaseId,
    )
    .where(sql`${table.isCanonical} = true`),
  settlementScopeIdx: index("idx_phase_dispositions_settlement_scope").on(
    table.sessionId,
    table.planId,
    table.planRevision,
    table.routeExecutionGeneration,
  ),
}));

/**
 * Immutable repair receipts.  The repaired bytes live here rather than in the
 * legacy phase_executions snapshot, which remains the checkpointed original.
 */
export const semanticRepairAttempts = pgTable("semantic_repair_attempts", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  planId: text("plan_id").notNull(),
  planRevision: integer("plan_revision").notNull(),
  routeExecutionGeneration: integer("route_execution_generation").notNull(),
  phaseId: text("phase_id").notNull(),
  phaseExecutionId: integer("phase_execution_id").references(() => phaseExecutions.id, { onDelete: "restrict" }).notNull(),
  repairAttemptId: text("repair_attempt_id").notNull(),
  originalPhaseOutputHash: text("original_phase_output_hash").notNull(),
  repairContent: text("repair_content").notNull(),
  repairOutputHash: text("repair_output_hash").notNull(),
  repairProof: jsonb("repair_proof").notNull(),
  validator: jsonb("validator").notNull(),
  provenance: jsonb("provenance").notNull(),
  safeMetadata: jsonb("safe_metadata").notNull(),
  recordedAt: timestamp("recorded_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  attemptUnique: uniqueIndex("semantic_repair_attempts_scope_attempt_unique").on(
    table.sessionId, table.planId, table.planRevision, table.routeExecutionGeneration,
    table.phaseId, table.repairAttemptId,
  ),
  scopeIdx: index("idx_semantic_repair_attempts_scope").on(
    table.sessionId, table.planId, table.planRevision, table.routeExecutionGeneration, table.phaseId,
  ),
  canonicalOriginalUnique: uniqueIndex("semantic_repair_attempts_canonical_original_unique").on(
    table.sessionId, table.planId, table.planRevision, table.routeExecutionGeneration,
    table.phaseId, table.originalPhaseOutputHash,
  ),
  originalHashShape: check("semantic_repair_attempts_original_hash_shape", sql`${table.originalPhaseOutputHash} ~ '^[0-9a-f]{64}$'`),
  repairHashShape: check("semantic_repair_attempts_repair_hash_shape", sql`${table.repairOutputHash} ~ '^[0-9a-f]{64}$'`),
}));

/**
 * Internal-only append-only details for a canonical phase settlement. The
 * index signature preserves legacy auxiliary keys while cognitiveAssessment
 * remains the sole cognitive-treatment payload. It is never a public DTO.
 */
export interface PhaseDispositionCognitiveDimension {
  dimension: "psychological" | "legal" | "safety" | "evidence" | "decision" | "confidence" | "contextual" | "deliverable";
  applicability: "applicable" | "inapplicable" | "uncertain";
  materiality: "none" | "low" | "medium" | "high";
  rationale: string;
  evidence: string[];
  requestedPhaseIds: string[];
}
export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  phaseExecutionId: integer("phase_execution_id").references(() => phaseExecutions.id),
  action: text("action").notNull(),
  prompt: text("prompt"),
  output: text("output"),
  details: json("details"),
  // Task #1325D: top-level category for structured audit routing.
  // Values:
  //   'ATTACHMENT_INGESTION' — file attachment processing events (Task #1325D)
  //   'PUBLICATION_LIFECYCLE' — publication state transitions, invariant violations,
  //     rescue promotions, sanitizer applications, and repair passes (Task #1334)
  // NULL on all pre-1325D rows (additive, backward-compatible).
  eventCategory: text("event_category"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionIdIdx: index("idx_audit_logs_session_id").on(table.sessionId),
  actionIdx: index("idx_audit_logs_action").on(table.action),
  sessionCreditRefundUnique: uniqueIndex("audit_logs_session_credit_refund_unique")
    .on(table.sessionId)
    .where(sql`${table.sessionId} IS NOT NULL AND ${table.action} = 'session_credit_refund_committed'`),
}));

export const feedback = pgTable("feedback", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  publicationStatus: text("publication_status").notNull().default("pending"),
  moderatedAt: timestamp("moderated_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const ipBans = pgTable("ip_bans", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  offenseCount: integer("offense_count").notNull().default(1),
  isPermanent: boolean("is_permanent").notNull().default(false),
  bannedAt: timestamp("banned_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  // Task #1202 Phase A — tiered ban expiry. NULL = legacy permanent (preserves
  // pre-#1202 behavior on backfilled rows). New offenses set this column to
  // 1h / 6h / 7d depending on `offense_count`. `getIpBan` filters rows whose
  // `expiresAt` is non-null AND in the past so the gate auto-recovers.
  expiresAt: timestamp("expires_at"),
});

export const inviteCodes = pgTable("invite_codes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  label: text("label"),
  maxUses: integer("max_uses").notNull().default(1),
  useCount: integer("use_count").notNull().default(0),
  adaptiveCalibrationEnabled: boolean("adaptive_calibration_enabled").notNull().default(true),
  referralSlug: text("referral_slug").unique(),
  runMode: text("run_mode"),
  creditGrant: integer("credit_grant").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at").$defaultFn(() => new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)),
  // Task #1527 — NDA enforcement fields
  // ndaRequired: when true, user must accept the NDA before any protocol access
  ndaRequired: boolean("nda_required").notNull().default(false),
  // ndaVersionId: which NDA version must be accepted for this invite
  ndaVersionId: integer("nda_version_id").references(() => ndaVersions.id, { onDelete: "set null" }),
  // ndaAccessTier: controls what the user may do after acceptance
  ndaAccessTier: text("nda_access_tier").default("nda_demo"),
  // ndaBlockBeforeAccess: if true, NDA must be accepted before even seeing the main UI
  ndaBlockBeforeAccess: boolean("nda_block_before_access").notNull().default(true),
});

export const personalizedInvites = pgTable("personalized_invites", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id).unique(),
  recipientName: text("recipient_name").notNull(),
  age: integer("age"),
  profession: text("profession"),
  industry: text("industry"),
  painPoints: text("pain_points").array(),
  situationDescription: text("situation_description"),
  generatedPitch: text("generated_pitch").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userSessions = pgTable("user_sessions", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id),
  accountId: integer("account_id").references(() => accounts.id),
  sessionToken: text("session_token").notNull().unique(),
  hasRun: boolean("has_run").notNull().default(false),
  isAdmin: boolean("is_admin").notNull().default(false),
  memoryEnabled: boolean("memory_enabled").notNull().default(false),
  termsAcceptedAt: timestamp("terms_accepted_at"),
  displayModePreference: text("display_mode_preference"),
  // Set by prepareNewRun when it deducts credits; consumed by
  // atomicClaimSessionToken at run-start.  Null means the run was started
  // without a prior prepare call (bypass path — run-start deducts directly).
  reservedRunBalance: integer("reserved_run_balance"),
  // Exact debit claim currently owned by this token. Unlike hasRun, this
  // identity cannot be confused with an older/newer logical run.
  activeRunClaimId: text("active_run_claim_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const publicRunDebits = pgTable("public_run_debits", {
  claimId: text("claim_id").primaryKey(),
  userSessionId: integer("user_session_id").references(() => userSessions.id).notNull(),
  source: text("source").notNull(),
  accountId: integer("account_id").references(() => accounts.id),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id),
  amount: integer("amount").notNull(),
  status: text("status").notNull().default("reserved"),
  // The durable FK direction is sessions.public_run_claim_id -> claim_id.
  // Keeping a reverse FK here would create an undeletable cycle; ownership is
  // validated transactionally by bindPublicRunDebit.
  sessionId: integer("session_id"),
  comparisonGroupId: text("comparison_group_id"),
  expectedSessionCount: integer("expected_session_count"),
  bindingComplete: boolean("binding_complete").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  claimedAt: timestamp("claimed_at"),
  refundedAt: timestamp("refunded_at"),
  refundReason: text("refund_reason"),
}, (table) => ({
  amountPositive: check("public_run_debits_amount_positive", sql`${table.amount} > 0`),
  statusAllowed: check("public_run_debits_status_allowed", sql`${table.status} IN ('reserved', 'claimed', 'refunded')`),
  expectedCountPositive: check("public_run_debits_expected_count_positive", sql`${table.expectedSessionCount} IS NULL OR ${table.expectedSessionCount} > 0`),
  claimedExpectedCount: check("public_run_debits_claimed_expected_count", sql`${table.status} <> 'claimed' OR ${table.expectedSessionCount} IS NOT NULL`),
  sourceBinding: check("public_run_debits_source_binding", sql`(
    (${table.source} = 'account' AND ${table.accountId} IS NOT NULL AND ${table.inviteCodeId} IS NULL)
    OR (${table.source} = 'invite' AND ${table.inviteCodeId} IS NOT NULL AND ${table.accountId} IS NULL)
  )`),
  bindingShape: check("public_run_debits_binding_shape", sql`(
    (${table.bindingComplete} = FALSE AND ${table.sessionId} IS NULL AND ${table.comparisonGroupId} IS NULL)
    OR (
      ${table.bindingComplete} = TRUE
      AND ${table.expectedSessionCount} IS NOT NULL
      AND (
        (${table.sessionId} IS NOT NULL AND ${table.comparisonGroupId} IS NULL AND ${table.expectedSessionCount} = 1)
        OR (${table.sessionId} IS NULL AND ${table.comparisonGroupId} IS NOT NULL AND ${table.expectedSessionCount} > 1)
      )
    )
  )`),
  sessionUnique: uniqueIndex("public_run_debits_session_unique")
    .on(table.sessionId)
    .where(sql`${table.sessionId} IS NOT NULL`),
  comparisonGroupUnique: uniqueIndex("public_run_debits_comparison_group_unique")
    .on(table.comparisonGroupId)
    .where(sql`${table.comparisonGroupId} IS NOT NULL`),
  userSessionIdx: index("idx_public_run_debits_user_session").on(table.userSessionId),
}));

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const logSessions = pgTable("log_sessions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  startDate: timestamp("start_date").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const adminAuthAttempts = pgTable("admin_auth_attempts", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  count: integer("count").notNull().default(1),
  resetAt: timestamp("reset_at").notNull(),
});

export const symbolExtractions = pgTable("symbol_extractions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  lens: text("lens").notNull(),
  symbols: text("symbols").array().notNull(),
  rawSection: text("raw_section"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const generatedAssets = pgTable("generated_assets", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  imageBase64: text("image_base64").notNull(),
  prompt: text("prompt").notNull(),
  size: text("size").notNull().default("1024x1024"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const outputBundles = pgTable("output_bundles", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  bundle: json("bundle").notNull(),
  protocolVersion: text("protocol_version"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const emergentFunctions = pgTable("emergent_functions", {
  id: serial("id").primaryKey(),
  efId: text("ef_id").notNull().unique(),
  detectionClass: text("detection_class").notNull(),
  registryBucket: text("registry_bucket").notNull(),
  approvalStatus: text("approval_status").notNull().default("Observed"),
  recurrenceCount: integer("recurrence_count").notNull().default(1),
  observedPhases: text("observed_phases").array().notNull(),
  modulesInvolved: text("modules_involved").array().notNull(),
  triggerConditions: text("trigger_conditions").array().notNull(),
  behaviorSummary: text("behavior_summary").notNull(),
  inputPattern: text("input_pattern"),
  outputImpact: text("output_impact"),
  systemImpact: text("system_impact"),
  userDependencyScore: integer("user_dependency_score").notNull().default(0),
  generalizationScore: integer("generalization_score").notNull().default(0),
  riskClassification: text("risk_classification").notNull().default("Low"),
  candidateModuleName: text("candidate_module_name"),
  signatureHash: text("signature_hash").notNull(),
  emergenceConfidenceScore: integer("emergence_confidence_score").notNull().default(0),
  confidenceBreakdown: json("confidence_breakdown"),
  graphNodeId: text("graph_node_id").notNull(),
  parentNodes: text("parent_nodes").array().notNull().default(sql`'{}'::text[]`),
  childNodes: text("child_nodes").array().notNull().default(sql`'{}'::text[]`),
  isSeed: boolean("is_seed").notNull().default(false),
  seedMatch: text("seed_match"),
  notes: text("notes"),
  firstSeenSessionId: integer("first_seen_session_id"),
  lastSeenSessionId: integer("last_seen_session_id"),
  seenInSessionIds: integer("seen_in_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const emergentStressRuns = pgTable("emergent_stress_runs", {
  id: serial("id").primaryKey(),
  runId: text("run_id").notNull().unique(),
  inputText: text("input_text").notNull(),
  config: json("config").notNull(),
  status: text("status").notNull().default("pending"),
  currentBranchIndex: integer("current_branch_index").default(0),
  branchResults: json("branch_results"),
  efCount: integer("ef_count").notNull().default(0),
  branchSessionIds: integer("branch_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  efIdsFound: text("ef_ids_found").array().notNull().default(sql`'{}'::text[]`),
  terminationReason: text("termination_reason"),
  diagnosticReport: json("diagnostic_report"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const ipIntelligence = pgTable("ip_intelligence", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  city: text("city"),
  region: text("region"),
  country: text("country"),
  countryCode: text("country_code"),
  isp: text("isp"),
  org: text("org"),
  asNumber: text("as_number"),
  timezone: text("timezone"),
  isVpn: boolean("is_vpn").notNull().default(false),
  isProxy: boolean("is_proxy").notNull().default(false),
  isHosting: boolean("is_hosting").notNull().default(false),
  lat: text("lat"),
  lon: text("lon"),
  lookupStatus: text("lookup_status").notNull().default("pending"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const userProfiles = pgTable("user_profiles", {
  id: serial("id").primaryKey(),
  identifierType: text("identifier_type").notNull(),
  identifierValue: text("identifier_value").notNull(),
  riskScore: integer("risk_score"),
  riskBreakdown: json("risk_breakdown"),
  psychProfile: json("psych_profile"),
  behavioralSummary: json("behavioral_summary"),
  lastAnalyzedAt: timestamp("last_analyzed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("user_profiles_identity_idx").on(table.identifierType, table.identifierValue),
]);

export const billingOrganizations = pgTable("billing_organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  planName: text("plan_name").notNull().default("free"),
  creditBalance: numeric("credit_balance", { precision: 12, scale: 4 }).notNull().default("0"),
  contactEmail: text("contact_email"),
  notes: text("notes"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const billingApiKeys = pgTable("billing_api_keys", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => billingOrganizations.id).notNull(),
  keyHash: text("key_hash").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  label: text("label"),
  scopes: text("scopes").array().notNull().default(sql`'{parse}'::text[]`),
  status: text("status").notNull().default("active"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const protocolTiers = pgTable("protocol_tiers", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  phaseRange: text("phase_range").notNull(),
  creditCost: integer("credit_cost").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const creditPacks = pgTable("credit_packs", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  credits: integer("credits").notNull(),
  priceCents: integer("price_cents").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const billingEvents = pgTable("billing_events", {
  id: serial("id").primaryKey(),
  parseRunId: integer("parse_run_id").references(() => parseRuns.id).notNull().unique(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  creditsCharged: integer("credits_charged").notNull(),
  tierId: integer("tier_id").references(() => protocolTiers.id).notNull(),
  settlementVersion: text("settlement_version").notNull().default("v1-exact-0104"),
  publicationId: text("publication_id"),
  publicationBodySha256: text("publication_body_sha256"),
  requestFingerprintSha256: text("request_fingerprint_sha256"),
  reservationLedgerId: integer("reservation_ledger_id").references((): AnyPgColumn => creditsLedger.id),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const creditsLedger = pgTable("credits_ledger", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  type: text("type").notNull(),
  description: text("description"),
  parseRunId: integer("parse_run_id").references(() => parseRuns.id),
  reversesLedgerId: integer("reverses_ledger_id").references((): AnyPgColumn => creditsLedger.id),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBillingOrgSchema = createInsertSchema(billingOrganizations).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBillingApiKeySchema = createInsertSchema(billingApiKeys).omit({ id: true, createdAt: true });
export const insertProtocolTierSchema = createInsertSchema(protocolTiers).omit({ id: true, createdAt: true });
export const insertBillingEventSchema = createInsertSchema(billingEvents).omit({ id: true, createdAt: true });
export const insertCreditsLedgerSchema = createInsertSchema(creditsLedger).omit({ id: true, createdAt: true });
export const insertCreditPackSchema = createInsertSchema(creditPacks).omit({ id: true, createdAt: true, updatedAt: true });
export type CreditPack = typeof creditPacks.$inferSelect;
export type InsertCreditPack = z.infer<typeof insertCreditPackSchema>;

export const insertIpIntelligenceSchema = createInsertSchema(ipIntelligence).omit({ id: true, createdAt: true, updatedAt: true });
export const insertUserProfileSchema = createInsertSchema(userProfiles).omit({ id: true, createdAt: true, updatedAt: true });

// ── Billing & API Access Tables ──────────────────────────────────────────────

export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  contactEmail: text("contact_email").notNull(),
  subscriptionPlanSlug: text("subscription_plan_slug"),
  termsAcceptedAt: timestamp("terms_accepted_at"),
  paypalSubscriptionId: text("paypal_subscription_id"),
  monthlyCreditsUsed: integer("monthly_credits_used").notNull().default(0),
  currentPeriodStart: timestamp("current_period_start"),
  overageChargesAccrued: numeric("overage_charges_accrued", { precision: 10, scale: 4 }).notNull().default("0"),
  userSessionId: integer("user_session_id"),
  // Shareable certified records gate — admins can disable per-org. Default enabled.
  allowShareCertifiedRecords: boolean("allow_share_certified_records").notNull().default(true),
  // Task #2409: Billing model fields for billing_mode, 30-day pass, and overage consent.
  billingMode: text("billing_mode"),
  paypalOrderId: text("paypal_order_id"),
  passExpiresAt: timestamp("pass_expires_at"),
  currentPeriodEnd: timestamp("current_period_end"),
  autoOverageEnabled: boolean("auto_overage_enabled").notNull().default(false),
  approvedVaultToken: text("approved_vault_token"),
  creditsGrantedAt: timestamp("credits_granted_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  label: text("label"),
  isActive: boolean("is_active").notNull().default(true),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiProtocolTiers = protocolTiers;

export const entitlements = pgTable("entitlements", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  tierId: integer("tier_id").references(() => apiProtocolTiers.id).notNull(),
  monthlyCredits: integer("monthly_credits").notNull(),
  maxConcurrency: integer("max_concurrency").notNull().default(2),
  rateLimitPerMinute: integer("rate_limit_per_minute").notNull().default(10),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiCreditsLedger = creditsLedger;

export const parseRuns = pgTable("parse_runs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  apiKeyId: integer("api_key_id").references(() => apiKeys.id).notNull(),
  sessionId: integer("session_id").references(() => sessions.id),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull().default("pending"),
  tierId: integer("tier_id").references(() => apiProtocolTiers.id).notNull(),
  input: text("input").notNull(),
  creditsCost: integer("credits_cost").notNull(),
  requestFingerprintSha256: text("request_fingerprint_sha256"),
  result: json("result"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  dispatchClaimedAt: timestamp("dispatch_claimed_at"),
  billingReconcileCheckedAt: timestamp("billing_reconcile_checked_at"),
  completedAt: timestamp("completed_at"),
}, (table) => ({
  orgIdempotencyIdx: uniqueIndex("parse_runs_org_idempotency_idx").on(table.orgId, table.idempotencyKey),
}));

export const parsePhaseEvents = pgTable("parse_phase_events", {
  id: serial("id").primaryKey(),
  parseRunId: integer("parse_run_id").references(() => parseRuns.id),
  phaseId: text("phase_id").notNull(),
  status: text("status").notNull(),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiBillingEvents = billingEvents;

export const apiAccessRequests = pgTable("api_access_requests", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  company: text("company"),
  useCase: text("use_case").notNull(),
  expectedVolume: text("expected_volume"),
  usageType: text("usage_type").notNull(),
  referralSource: text("referral_source"),
  inviteCodeId: integer("invite_code_id"),
  ip: text("ip"),
  status: text("status").notNull().default("pending"),
  adminNote: text("admin_note"),
  orgId: integer("org_id").references(() => organizations.id),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEmergentFunctionSchema = createInsertSchema(emergentFunctions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertEmergentStressRunSchema = createInsertSchema(emergentStressRuns).omit({ id: true, createdAt: true });

export const insertProtocolSchema = createInsertSchema(protocols).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true, updatedAt: true, status: true, currentPhaseIndex: true, executionMode: true, displayMode: true, internalExecutionDepth: true, renderedCompressionLevel: true, hasExpandableDeepView: true, decisiveReasoningElements: true, compressionIntegrityPass: true, hasUserInput: true, verificationId: true });
export const insertSessionInputSchema = createInsertSchema(sessionInputs).omit({ recordedAt: true });
export const insertOutputBundleSchema = createInsertSchema(outputBundles).omit({ id: true, createdAt: true });
export const insertFeedbackSchema = createInsertSchema(feedback).omit({ id: true, createdAt: true });
export const insertIpBanSchema = createInsertSchema(ipBans).omit({ id: true, bannedAt: true, updatedAt: true });
export const insertInviteCodeSchema = createInsertSchema(inviteCodes).omit({ id: true, createdAt: true, useCount: true });
export const insertPersonalizedInviteSchema = createInsertSchema(personalizedInvites).omit({ id: true, createdAt: true });
export const insertLogSessionSchema = createInsertSchema(logSessions).omit({ id: true, createdAt: true });
export const insertSymbolExtractionSchema = createInsertSchema(symbolExtractions).omit({ id: true, createdAt: true });
export const insertGeneratedAssetSchema = createInsertSchema(generatedAssets).omit({ id: true, createdAt: true });
export const insertOrganizationSchema = createInsertSchema(organizations).omit({ id: true, createdAt: true });
export const insertApiKeySchema = createInsertSchema(apiKeys).omit({ id: true, createdAt: true, lastUsedAt: true });
export const insertApiProtocolTierSchema = insertProtocolTierSchema;
export const insertEntitlementSchema = createInsertSchema(entitlements).omit({ id: true, createdAt: true });
export const insertApiCreditsLedgerSchema = insertCreditsLedgerSchema;
export const insertParseRunSchema = createInsertSchema(parseRuns).omit({ id: true, createdAt: true, completedAt: true });
export const insertParsePhaseEventSchema = createInsertSchema(parsePhaseEvents).omit({ id: true, createdAt: true });
export const insertApiBillingEventSchema = insertBillingEventSchema;
export const insertApiAccessRequestSchema = createInsertSchema(apiAccessRequests).omit({ id: true, createdAt: true, reviewedAt: true, status: true, adminNote: true, orgId: true });

export type Protocol = typeof protocols.$inferSelect;
export type InsertProtocol = z.infer<typeof insertProtocolSchema>;

export interface ProtocolDefinition {
  phases?: Array<{ id: string; name?: string; prompt?: string; [key: string]: unknown }>;
  metadata?: Record<string, { definition?: string; rules?: string[]; [key: string]: unknown }>;
  [key: string]: unknown;
}
export type Session = typeof sessions.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type SessionInput = typeof sessionInputs.$inferSelect;
export type InsertSessionInput = z.infer<typeof insertSessionInputSchema>;
export type PhaseExecution = typeof phaseExecutions.$inferSelect;
export type PhaseDisposition = typeof phaseDispositions.$inferSelect;
export type SemanticRepairAttempt = typeof semanticRepairAttempts.$inferSelect;
export interface AuditLogDetails {
  phaseId?: string;
  phaseName?: string;
  phaseIndex?: number;
  phase_index?: number;
  outputNote?: string | null;
  error?: string | null;
  auto_corrected?: boolean;
  status?: string;
  breachType?: string;
  reason?: string | null;
  hardlockReason?: string | null;
  failureReason?: string | null;
  blockReason?: string | null;
  userSessionId?: number;
  acceptedAt?: string;
  promptTokens?: number;
  completionTokens?: number;
  retries?: number;
  corrections?: string[];
  attemptNumber?: number;
  validatorResults?: { phaseId?: string; passed?: boolean; hardlocked?: boolean; rules?: unknown[]; summary?: string; corrections?: string[]; [key: string]: unknown };
  violationType?: string;
  model?: string;
  provider?: string;
  promptHash?: string;
  efId?: string;
  detectionClass?: string;
  recurrenceCount?: number;
  ecs?: number;
  seedMatch?: string | null;
  severity?: string;
  pipeline?: string;
  finished?: number | boolean;
  started?: number | boolean;
  [key: string]: unknown;
}

export type AuditLog = Omit<typeof auditLogs.$inferSelect, 'details'> & { details: AuditLogDetails | null };
export type Feedback = typeof feedback.$inferSelect;
export type InsertFeedback = z.infer<typeof insertFeedbackSchema>;
export type IpBan = typeof ipBans.$inferSelect;
export type InsertIpBan = z.infer<typeof insertIpBanSchema>;
export type InviteCode = typeof inviteCodes.$inferSelect;
export type InsertInviteCode = z.infer<typeof insertInviteCodeSchema>;
export type PersonalizedInvite = typeof personalizedInvites.$inferSelect;
export type InsertPersonalizedInvite = z.infer<typeof insertPersonalizedInviteSchema>;
export type UserSession = typeof userSessions.$inferSelect;
export type LogSession = typeof logSessions.$inferSelect;
export type InsertLogSession = z.infer<typeof insertLogSessionSchema>;
export type SymbolExtraction = typeof symbolExtractions.$inferSelect;
export type InsertSymbolExtraction = z.infer<typeof insertSymbolExtractionSchema>;
export type GeneratedAsset = typeof generatedAssets.$inferSelect;
export type InsertGeneratedAsset = z.infer<typeof insertGeneratedAssetSchema>;
export type OutputBundleRecord = typeof outputBundles.$inferSelect;
export type InsertOutputBundle = z.infer<typeof insertOutputBundleSchema>;
export type AdminAuthAttempt = typeof adminAuthAttempts.$inferSelect;
export type EmergentFunction = typeof emergentFunctions.$inferSelect;
export type InsertEmergentFunction = z.infer<typeof insertEmergentFunctionSchema>;
export type EmergentStressRun = typeof emergentStressRuns.$inferSelect;
export type InsertEmergentStressRun = z.infer<typeof insertEmergentStressRunSchema>;
export type Organization = typeof organizations.$inferSelect;
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertApiKey = z.infer<typeof insertApiKeySchema>;
export type ApiProtocolTier = ProtocolTier;
export type InsertApiProtocolTier = InsertProtocolTier;
export type Entitlement = typeof entitlements.$inferSelect;
export type InsertEntitlement = z.infer<typeof insertEntitlementSchema>;
export type ApiCreditsLedgerEntry = typeof apiCreditsLedger.$inferSelect;
export type InsertApiCreditsLedger = z.infer<typeof insertApiCreditsLedgerSchema>;
export type ParseRun = typeof parseRuns.$inferSelect;
export type InsertParseRun = z.infer<typeof insertParseRunSchema>;
export type ParsePhaseEvent = typeof parsePhaseEvents.$inferSelect;
export type InsertParsePhaseEvent = z.infer<typeof insertParsePhaseEventSchema>;
export type ApiBillingEvent = typeof apiBillingEvents.$inferSelect;
export type InsertApiBillingEvent = z.infer<typeof insertApiBillingEventSchema>;
export type ApiAccessRequest = typeof apiAccessRequests.$inferSelect;
export type InsertApiAccessRequest = z.infer<typeof insertApiAccessRequestSchema>;

export const accessRequests = pgTable("access_requests", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  company: text("company"),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"),
  adminNote: text("admin_note"),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id),
  ip: text("ip"),
  referredBy: text("referred_by"),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertAccessRequestSchema = createInsertSchema(accessRequests).omit({ id: true, createdAt: true, reviewedAt: true, status: true, adminNote: true, inviteCodeId: true });
export type AccessRequest = typeof accessRequests.$inferSelect;
export type InsertAccessRequest = z.infer<typeof insertAccessRequestSchema>;

export type IpIntelligenceRecord = typeof ipIntelligence.$inferSelect;
export type InsertIpIntelligence = z.infer<typeof insertIpIntelligenceSchema>;
export type UserProfile = typeof userProfiles.$inferSelect;
export type InsertUserProfile = z.infer<typeof insertUserProfileSchema>;

export const paypalCustomers = pgTable("paypal_customers", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id).notNull().unique(),
  paypalPayerId: text("paypal_payer_id").notNull().unique(),
  paypalSubscriptionId: text("paypal_subscription_id"),
  status: text("status"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const paypalWebhookEvents = pgTable("paypal_webhook_events", {
  id: serial("id").primaryKey(),
  eventId: text("event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  processed: boolean("processed").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertPaypalCustomerSchema = createInsertSchema(paypalCustomers).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPaypalWebhookEventSchema = createInsertSchema(paypalWebhookEvents).omit({ id: true, createdAt: true });

export type PaypalCustomer = typeof paypalCustomers.$inferSelect;
export type InsertPaypalCustomer = z.infer<typeof insertPaypalCustomerSchema>;
export type PaypalWebhookEvent = typeof paypalWebhookEvents.$inferSelect;
export type InsertPaypalWebhookEvent = z.infer<typeof insertPaypalWebhookEventSchema>;

// Task #2468: Replay-safe PayPal capture.
// One row per logical charge attempt. The idempotency_key (sha256 of orgId:chargeRef:amountCents)
// guarantees a given logical charge is never persisted or sent to PayPal more than once.
// The retry worker polls for failed_retryable rows and retries with exponential backoff,
// capping at 5 attempts and promoting to failed_terminal on exhaustion.
export const paypalCaptureAttempts = pgTable("paypal_capture_attempts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  chargeRef: text("charge_ref").notNull(),
  paypalOrderId: text("paypal_order_id"),
  paypalCaptureId: text("paypal_capture_id"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("USD"),
  status: text("status").notNull().default("pending"),
  attemptCount: integer("attempt_count").notNull().default(0),
  nextRetryAt: timestamp("next_retry_at"),
  lastErrorClass: text("last_error_class"),
  providerResponseId: text("provider_response_id"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  orgIdIdx: index("idx_paypal_capture_attempts_org_id").on(table.orgId),
  statusRetryIdx: index("idx_paypal_capture_attempts_status_retry").on(table.status, table.nextRetryAt),
}));

export const insertPaypalCaptureAttemptSchema = createInsertSchema(paypalCaptureAttempts).omit({ id: true, createdAt: true, updatedAt: true });
export type PaypalCaptureAttempt = typeof paypalCaptureAttempts.$inferSelect;
export type InsertPaypalCaptureAttempt = z.infer<typeof insertPaypalCaptureAttemptSchema>;

export const subscriptionPlans = pgTable("subscription_plans", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  monthlyCredits: integer("monthly_credits").notNull(),
  allowedTiers: text("allowed_tiers").array().notNull().default(sql`'{}'::text[]`),
  rateLimitPerMinute: integer("rate_limit_per_minute").notNull().default(5),
  maxConcurrency: integer("max_concurrency").notNull().default(1),
  overageRate: numeric("overage_rate", { precision: 10, scale: 4 }).notNull().default("1.0000"),
  monthlyPrice: numeric("monthly_price", { precision: 10, scale: 2 }).notNull().default("0.00"),
  passPrice: numeric("pass_price", { precision: 10, scale: 2 }),
  description: text("description"),
  features: text("features").array().notNull().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertSubscriptionPlanSchema = createInsertSchema(subscriptionPlans).omit({ id: true, createdAt: true, updatedAt: true });
export type SubscriptionPlan = typeof subscriptionPlans.$inferSelect;
export type InsertSubscriptionPlan = z.infer<typeof insertSubscriptionPlanSchema>;

export type BillingOrganization = typeof billingOrganizations.$inferSelect;
export type InsertBillingOrg = z.infer<typeof insertBillingOrgSchema>;
export type BillingApiKey = typeof billingApiKeys.$inferSelect;
export type InsertBillingApiKey = z.infer<typeof insertBillingApiKeySchema>;
export type ProtocolTier = typeof protocolTiers.$inferSelect;
export type InsertProtocolTier = z.infer<typeof insertProtocolTierSchema>;
export type BillingEvent = typeof billingEvents.$inferSelect;
export type InsertBillingEvent = z.infer<typeof insertBillingEventSchema>;
export type CreditsLedgerEntry = typeof creditsLedger.$inferSelect;
export type InsertCreditsLedger = z.infer<typeof insertCreditsLedgerSchema>;

export const executiveSummaries = pgTable("executive_summaries", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  riskLevel: text("risk_level").notNull(),
  keyFindings: json("key_findings").notNull(),
  emergentFlags: json("emergent_flags"),
  recommendations: json("recommendations"),
  executionTimeMs: integer("execution_time_ms"),
  modelUsed: text("model_used"),
  summaryText: text("summary_text").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertExecutiveSummarySchema = createInsertSchema(executiveSummaries).omit({ id: true, createdAt: true });
export type ExecutiveSummary = typeof executiveSummaries.$inferSelect;
export type InsertExecutiveSummary = z.infer<typeof insertExecutiveSummarySchema>;

export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").references(() => conversations.id).notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const crossRunPatterns = pgTable("cross_run_patterns", {
  id: serial("id").primaryKey(),
  patternId: text("pattern_id").notNull(),
  patternType: text("pattern_type").notNull(),
  canonizationStatus: text("canonization_status").notNull().default("candidate_pattern"),
  firstSeenRunId: integer("first_seen_run_id").references(() => sessions.id),
  latestSeenRunId: integer("latest_seen_run_id").references(() => sessions.id),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  confidenceScore: integer("confidence_score").notNull().default(0),
  linkedPhases: text("linked_phases").array().notNull().default(sql`'{}'::text[]`),
  linkedSymbols: text("linked_symbols").array().notNull().default(sql`'{}'::text[]`),
  linkedIdentityTiers: integer("linked_identity_tiers").array().notNull().default(sql`'{}'::integer[]`),
  linkedEmotionalGeometry: json("linked_emotional_geometry"),
  linkedToneCodes: text("linked_tone_codes").array().notNull().default(sql`'{}'::text[]`),
  linkedCompositionalHash: text("linked_compositional_hash"),
  linkedAudienceResonance: json("linked_audience_resonance"),
  linkedMythRecursion: json("linked_myth_recursion"),
  linkedClssRange: json("linked_clss_range"),
  linkedUseCase: text("linked_use_case"),
  linkedPlatformRisks: text("linked_platform_risks").array().notNull().default(sql`'{}'::text[]`),
  driftWarnings: json("drift_warnings"),
  suggestedCanonName: text("suggested_canon_name"),
  layerType: text("layer_type").notNull().default("emergent_note"),
  matchedRunIds: integer("matched_run_ids").array().notNull().default(sql`'{}'::integer[]`),
  patternSignature: text("pattern_signature").notNull().unique(),
  notes: text("notes"),
  memoryStatus: text("memory_status").notNull().default("eligible"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertCrossRunPatternSchema = createInsertSchema(crossRunPatterns).omit({ id: true, createdAt: true, updatedAt: true });
export const selectCrossRunPatternSchema = createInsertSchema(crossRunPatterns);
export type CrossRunPattern = typeof crossRunPatterns.$inferSelect;
export type SelectCrossRunPattern = typeof crossRunPatterns.$inferSelect;
export type InsertCrossRunPattern = z.infer<typeof insertCrossRunPatternSchema>;

// ── Behavioral Feedback Integration Layer ────────────────────────────────────

export const behavioralEvents = pgTable("behavioral_events", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id),
  signalType: text("signal_type").notNull(),
  signalValue: numeric("signal_value", { precision: 10, scale: 4 }),
  elementId: text("element_id"),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const researchCitations = pgTable("research_citations", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  paperTitle: text("paper_title").notNull(),
  authors: text("authors").array().notNull().default(sql`'{}'::text[]`),
  year: integer("year"),
  doi: text("doi"),
  sourceApi: text("source_api").notNull(),
  abstractExcerpt: text("abstract_excerpt"),
  relevanceScore: integer("relevance_score").notNull().default(0),
  queryTerms: text("query_terms").array().notNull().default(sql`'{}'::text[]`),
  wasInjected: boolean("was_injected").notNull().default(false),
  citationStatus: text("citation_status").notNull().default("accepted"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const behavioralResonanceScores = pgTable("behavioral_resonance_scores", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  symbolicStrength: integer("symbolic_strength").notNull().default(0),
  emotionalAlignment: integer("emotional_alignment").notNull().default(0),
  identityResonance: integer("identity_resonance").notNull().default(0),
  behavioralConfirmation: integer("behavioral_confirmation").notNull().default(0),
  combinedScore: integer("combined_score").notNull().default(0),
  researchBackedDimensions: json("research_backed_dimensions"),
  citationIds: integer("citation_ids").array().notNull().default(sql`'{}'::integer[]`),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const behavioralPatternArchive = pgTable("behavioral_pattern_archive", {
  id: serial("id").primaryKey(),
  patternId: text("pattern_id").notNull().unique(),
  symbolStack: text("symbol_stack").array().notNull().default(sql`'{}'::text[]`),
  toneCode: text("tone_code"),
  archetypePrediction: text("archetype_prediction"),
  behavioralSignals: json("behavioral_signals").$type<BehavioralSignalsData>(),
  researchCitationIds: integer("research_citation_ids").array().notNull().default(sql`'{}'::integer[]`),
  engagementScore: integer("engagement_score").notNull().default(0),
  conversionScore: integer("conversion_score").notNull().default(0),
  resonanceRating: integer("resonance_rating").notNull().default(0),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  confidence: integer("confidence").notNull().default(0),
  isEmergent: boolean("is_emergent").notNull().default(false),
  matchedSessionIds: integer("matched_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  notes: text("notes"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const resonancePatterns = pgTable("resonance_patterns", {
  id: serial("id").primaryKey(),
  symbolCluster: text("symbol_cluster").array().notNull().default(sql`'{}'::text[]`),
  toneCluster: text("tone_cluster").array().notNull().default(sql`'{}'::text[]`),
  archetypeCluster: text("archetype_cluster").array().notNull().default(sql`'{}'::text[]`),
  behaviorSignature: json("behavior_signature"),
  averageResonanceScore: numeric("average_resonance_score", { precision: 8, scale: 4 }).notNull().default("0"),
  confidence: numeric("confidence", { precision: 5, scale: 4 }).notNull().default("0"),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  status: text("status").notNull().default("active"),
  memoryStatus: text("memory_status").notNull().default("eligible"),
  sessionIds: integer("session_ids").array().notNull().default(sql`'{}'::integer[]`),
  firstSeen: timestamp("first_seen").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastSeen: timestamp("last_seen").default(sql`CURRENT_TIMESTAMP`).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBehavioralEventSchema = createInsertSchema(behavioralEvents).omit({ id: true, createdAt: true });
export const insertResearchCitationSchema = createInsertSchema(researchCitations).omit({ id: true, createdAt: true });
export const insertBehavioralResonanceScoreSchema = createInsertSchema(behavioralResonanceScores).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBehavioralPatternArchiveSchema = createInsertSchema(behavioralPatternArchive).omit({ id: true, createdAt: true, updatedAt: true });

export type BehavioralEvent = typeof behavioralEvents.$inferSelect;
export type InsertBehavioralEvent = z.infer<typeof insertBehavioralEventSchema>;
export type ResearchCitation = typeof researchCitations.$inferSelect;
export type InsertResearchCitation = z.infer<typeof insertResearchCitationSchema>;
export type BehavioralResonanceScore = typeof behavioralResonanceScores.$inferSelect;
export type InsertBehavioralResonanceScore = z.infer<typeof insertBehavioralResonanceScoreSchema>;
export type BehavioralPatternArchiveEntry = typeof behavioralPatternArchive.$inferSelect;
export type InsertBehavioralPatternArchive = z.infer<typeof insertBehavioralPatternArchiveSchema>;

export const patternEvolutionLog = pgTable("pattern_evolution_log", {
  id: serial("id").primaryKey(),
  patternId: integer("pattern_id").references(() => resonancePatterns.id).notNull(),
  sessionId: integer("session_id").references(() => sessions.id),
  eventType: text("event_type").notNull(),
  previousValues: json("previous_values"),
  newValues: json("new_values"),
  details: json("details"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertResonancePatternSchema = createInsertSchema(resonancePatterns).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPatternEvolutionLogSchema = createInsertSchema(patternEvolutionLog).omit({ id: true, createdAt: true });

export type ResonancePattern = typeof resonancePatterns.$inferSelect;
export type InsertResonancePattern = z.infer<typeof insertResonancePatternSchema>;
export type PatternEvolutionLog = typeof patternEvolutionLog.$inferSelect;
export type InsertPatternEvolutionLog = z.infer<typeof insertPatternEvolutionLogSchema>;

// ── Phase IX-B: Evidence Credibility & Memory Safety ──────────────────────────

export const evidenceItems = pgTable("evidence_items", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  evidenceItemId: text("evidence_item_id").notNull(),
  rawText: text("raw_text").notNull(),
  sourceName: text("source_name"),
  sourceType: text("source_type").notNull(),
  sourceClass: text("source_class"),
  evidenceType: text("evidence_type").notNull(),
  collectionContext: text("collection_context"),
  timestampOrDateRange: text("timestamp_or_date_range"),
  targetModel: text("target_model"),
  sourceDefaultPrior: numeric("source_default_prior", { precision: 4, scale: 2 }).notNull().default("0.50"),
  baseCredibilityScore: numeric("base_credibility_score", { precision: 5, scale: 4 }),
  evidentiaryStrength: numeric("evidentiary_strength", { precision: 5, scale: 4 }),
  reasoningWeight: numeric("reasoning_weight", { precision: 5, scale: 4 }),
  decisionClass: integer("decision_class"),
  eliminationPrivilege: boolean("elimination_privilege").notNull().default(false),
  memoryStatus: text("memory_status").notNull().default("ineligible"),
  explanatoryNotes: text("explanatory_notes"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const evidenceClaims = pgTable("evidence_claims", {
  id: serial("id").primaryKey(),
  evidenceItemId: integer("evidence_item_id").references(() => evidenceItems.id, { onDelete: "cascade" }).notNull(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  claimId: text("claim_id").notNull(),
  claimText: text("claim_text").notNull(),
  claimCategory: text("claim_category").notNull(),
  claimTarget: text("claim_target"),
  claimScope: text("claim_scope"),
  temporalScope: text("temporal_scope"),
  populationScope: text("population_scope"),
  measurementType: text("measurement_type"),
  normalizedText: text("normalized_text"),
  originalSourceReference: text("original_source_reference"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const credibilityDimensionScores = pgTable("credibility_dimension_scores", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id").references(() => evidenceClaims.id, { onDelete: "cascade" }).notNull(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  traceability: numeric("traceability", { precision: 5, scale: 4 }).notNull().default("0"),
  verification: numeric("verification", { precision: 5, scale: 4 }).notNull().default("0"),
  methodologicalQuality: numeric("methodological_quality", { precision: 5, scale: 4 }).notNull().default("0"),
  sampleAdequacy: numeric("sample_adequacy", { precision: 5, scale: 4 }).notNull().default("0"),
  domainRelevance: numeric("domain_relevance", { precision: 5, scale: 4 }).notNull().default("0"),
  temporalRelevance: numeric("temporal_relevance", { precision: 5, scale: 4 }).notNull().default("0"),
  independence: numeric("independence", { precision: 5, scale: 4 }).notNull().default("0"),
  internalConsistency: numeric("internal_consistency", { precision: 5, scale: 4 }).notNull().default("0"),
  crossEvidenceConsistency: numeric("cross_evidence_consistency", { precision: 5, scale: 4 }).notNull().default("0"),
  falsifiability: numeric("falsifiability", { precision: 5, scale: 4 }).notNull().default("0"),
  constructPrecision: numeric("construct_precision", { precision: 5, scale: 4 }).notNull().default("0"),
  manipulationRisk: numeric("manipulation_risk", { precision: 5, scale: 4 }).notNull().default("0"),
  baseCredibilityScore: numeric("base_credibility_score", { precision: 5, scale: 4 }).notNull().default("0"),
  evidentiaryStrength: numeric("evidentiary_strength", { precision: 5, scale: 4 }).notNull().default("0"),
  reasoningWeight: numeric("reasoning_weight", { precision: 5, scale: 4 }).notNull().default("0"),
  researchSpecific: json("research_specific"),
  telemetrySpecific: json("telemetry_specific"),
  surveySpecific: json("survey_specific"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const evidenceConflicts = pgTable("evidence_conflicts", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  claimIdA: integer("claim_id_a").references(() => evidenceClaims.id, { onDelete: "cascade" }).notNull(),
  claimIdB: integer("claim_id_b").references(() => evidenceClaims.id, { onDelete: "cascade" }).notNull(),
  scopeMismatch: boolean("scope_mismatch").notNull().default(false),
  measurementMismatch: boolean("measurement_mismatch").notNull().default(false),
  reliabilityAsymmetry: boolean("reliability_asymmetry").notNull().default(false),
  independenceCheck: boolean("independence_check").notNull().default(false),
  temporalSequenceCheck: boolean("temporal_sequence_check").notNull().default(false),
  conflictStatus: text("conflict_status").notNull().default("no_real_conflict"),
  conflictType: text("conflict_type").notNull().default("no_conflict"),
  constructAlignment: numeric("construct_alignment", { precision: 5, scale: 4 }).notNull().default("0"),
  populationAlignment: numeric("population_alignment", { precision: 5, scale: 4 }).notNull().default("0"),
  temporalAlignment: numeric("temporal_alignment", { precision: 5, scale: 4 }).notNull().default("0"),
  artifactAlignment: numeric("artifact_alignment", { precision: 5, scale: 4 }).notNull().default("0"),
  measurementAlignment: numeric("measurement_alignment", { precision: 5, scale: 4 }).notNull().default("0"),
  conflictSeverity: numeric("conflict_severity", { precision: 5, scale: 4 }).notNull().default("0"),
  credibilityAsymmetry: numeric("credibility_asymmetry", { precision: 5, scale: 4 }).notNull().default("0"),
  sourceIndependence: numeric("source_independence", { precision: 5, scale: 4 }).notNull().default("0"),
  resolutionRule: text("resolution_rule"),
  winningClaimId: integer("winning_claim_id"),
  losingClaimId: integer("losing_claim_id"),
  mergedInterpretation: text("merged_interpretation"),
  memoryEffect: text("memory_effect").notNull().default("none"),
  notes: text("notes"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const claimWeightAdjustments = pgTable("claim_weight_adjustments", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  claimId: integer("claim_id").references(() => evidenceClaims.id, { onDelete: "cascade" }).notNull(),
  preConflictWeight: numeric("pre_conflict_weight", { precision: 5, scale: 4 }).notNull(),
  postConflictWeight: numeric("post_conflict_weight", { precision: 5, scale: 4 }).notNull(),
  adjustmentReason: text("adjustment_reason").notNull(),
  sourceConflictId: integer("source_conflict_id").references(() => evidenceConflicts.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const evidenceQuarantine = pgTable("evidence_quarantine", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  claimId: integer("claim_id").references(() => evidenceClaims.id, { onDelete: "cascade" }).notNull(),
  evidenceItemId: integer("evidence_item_id").references(() => evidenceItems.id, { onDelete: "cascade" }).notNull(),
  quarantineReason: text("quarantine_reason").notNull(),
  quarantineStatus: text("quarantine_status").notNull().default("active"),
  reviewNotes: text("review_notes"),
  canInfluenceElimination: boolean("can_influence_elimination").notNull().default(false),
  canEnterMemory: boolean("can_enter_memory").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const broadTermDefinitions = pgTable("broad_term_definitions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  termName: text("term_name").notNull(),
  localOperationalDefinition: text("local_operational_definition").notNull(),
  measurableIndicators: text("measurable_indicators").array().notNull().default(sql`'{}'::text[]`),
  ambiguityNotes: text("ambiguity_notes"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const evidenceDecisionOutcomes = pgTable("evidence_decision_outcomes", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  evidenceItemId: integer("evidence_item_id").references(() => evidenceItems.id, { onDelete: "cascade" }).notNull(),
  decisionClass: integer("decision_class").notNull(),
  decisionLabel: text("decision_label").notNull(),
  canInfluencePredictions: boolean("can_influence_predictions").notNull().default(false),
  canEliminateModels: boolean("can_eliminate_models").notNull().default(false),
  canEnterMemory: boolean("can_enter_memory").notNull().default(false),
  reasoning: text("reasoning"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEvidenceItemSchema = createInsertSchema(evidenceItems).omit({ id: true, createdAt: true });
export const insertEvidenceClaimSchema = createInsertSchema(evidenceClaims).omit({ id: true, createdAt: true });
export const insertCredibilityDimensionScoreSchema = createInsertSchema(credibilityDimensionScores).omit({ id: true, createdAt: true });
export const insertEvidenceConflictSchema = createInsertSchema(evidenceConflicts).omit({ id: true, createdAt: true });
export const insertBroadTermDefinitionSchema = createInsertSchema(broadTermDefinitions).omit({ id: true, createdAt: true });
export const insertEvidenceDecisionOutcomeSchema = createInsertSchema(evidenceDecisionOutcomes).omit({ id: true, createdAt: true });
export const insertClaimWeightAdjustmentSchema = createInsertSchema(claimWeightAdjustments).omit({ id: true, createdAt: true });
export const insertEvidenceQuarantineSchema = createInsertSchema(evidenceQuarantine).omit({ id: true, createdAt: true, updatedAt: true });

export type EvidenceItem = typeof evidenceItems.$inferSelect;
export type InsertEvidenceItem = z.infer<typeof insertEvidenceItemSchema>;
export type EvidenceClaim = typeof evidenceClaims.$inferSelect;
export type InsertEvidenceClaim = z.infer<typeof insertEvidenceClaimSchema>;
export type CredibilityDimensionScore = typeof credibilityDimensionScores.$inferSelect;
export type InsertCredibilityDimensionScore = z.infer<typeof insertCredibilityDimensionScoreSchema>;
export type EvidenceConflict = typeof evidenceConflicts.$inferSelect;
export type InsertEvidenceConflict = z.infer<typeof insertEvidenceConflictSchema>;
export type BroadTermDefinition = typeof broadTermDefinitions.$inferSelect;
export type InsertBroadTermDefinition = z.infer<typeof insertBroadTermDefinitionSchema>;
export type EvidenceDecisionOutcome = typeof evidenceDecisionOutcomes.$inferSelect;
export type InsertEvidenceDecisionOutcome = z.infer<typeof insertEvidenceDecisionOutcomeSchema>;
export type ClaimWeightAdjustment = typeof claimWeightAdjustments.$inferSelect;
export type InsertClaimWeightAdjustment = z.infer<typeof insertClaimWeightAdjustmentSchema>;
export type EvidenceQuarantineEntry = typeof evidenceQuarantine.$inferSelect;
export type InsertEvidenceQuarantine = z.infer<typeof insertEvidenceQuarantineSchema>;

export type ConflictType =
  | "no_conflict"
  | "duplicate_evidence"
  | "scope_mismatch"
  | "temporal_mismatch"
  | "construct_mismatch"
  | "partial_conflict"
  | "strong_conflict"
  | "unresolved_conflict";

export type QuarantineStatus = "active" | "released" | "permanent";

export type MemoryEffect = "none" | "quarantine" | "downgrade" | "block";

// ── Evidence Credibility & Provenance Engine (ECPE) ──────────────────────────

export const evidenceObjects = pgTable("evidence_objects", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull(),
  sourceType: text("source_type").notNull(),
  evidenceType: text("evidence_type").notNull(),
  rawContent: text("raw_content").notNull(),
  normalizedContent: text("normalized_content"),
  sourceMetadata: json("source_metadata"),
  transformationHistory: json("transformation_history"),
  isQuarantined: boolean("is_quarantined").notNull().default(false),
  quarantineReason: text("quarantine_reason"),
  isFlaggedAdversarial: boolean("is_flagged_adversarial").notNull().default(false),
  adminOverride: json("admin_override"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const claimObjects = pgTable("claim_objects", {
  id: serial("id").primaryKey(),
  evidenceId: integer("evidence_id").references(() => evidenceObjects.id, { onDelete: "cascade" }).notNull(),
  claimText: text("claim_text").notNull(),
  claimType: text("claim_type").notNull(),
  sourceAttribution: text("source_attribution"),
  provenanceChain: json("provenance_chain"),
  isMemoryEligible: boolean("is_memory_eligible").notNull().default(false),
  memoryIneligibleReason: text("memory_ineligible_reason"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const credibilityScores = pgTable("credibility_scores", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id").references(() => claimObjects.id).notNull().unique(),
  traceability: real("traceability").notNull().default(0),
  verification: real("verification").notNull().default(0),
  methodologicalQuality: real("methodological_quality").notNull().default(0),
  sampleAdequacy: real("sample_adequacy").notNull().default(0),
  domainRelevance: real("domain_relevance").notNull().default(0),
  temporalRelevance: real("temporal_relevance").notNull().default(0),
  independence: real("independence").notNull().default(0),
  internalConsistency: real("internal_consistency").notNull().default(0),
  crossEvidenceConsistency: real("cross_evidence_consistency").notNull().default(0),
  falsifiability: real("falsifiability").notNull().default(0),
  constructPrecision: real("construct_precision").notNull().default(0),
  manipulationRisk: real("manipulation_risk").notNull().default(0),
  baseCredibilityScore: real("base_credibility_score").notNull().default(0),
  scoringHistory: json("scoring_history"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const reasoningWeights = pgTable("reasoning_weights", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id").references(() => claimObjects.id).notNull(),
  directness: real("directness").notNull().default(0),
  effectMagnitude: real("effect_magnitude").notNull().default(0),
  specificity: real("specificity").notNull().default(0),
  claimTypeWeight: real("claim_type_weight").notNull().default(0),
  replicationSupport: real("replication_support").notNull().default(0),
  strengthScore: real("strength_score").notNull().default(0),
  reasoningWeight: real("reasoning_weight").notNull().default(0),
  eliminationEligible: boolean("elimination_eligible").notNull().default(false),
  eliminationCondition: text("elimination_condition"),
  memoryEligible: boolean("memory_eligible").notNull().default(false),
  memoryIneligibleReason: text("memory_ineligible_reason"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const ecpePatternMemory = pgTable("ecpe_pattern_memory", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id").references(() => claimObjects.id).notNull(),
  patternSignature: text("pattern_signature").notNull(),
  credibilityScore: real("credibility_score").notNull(),
  strengthScore: real("strength_score").notNull(),
  reasoningWeight: real("reasoning_weight").notNull(),
  independentSourceCount: integer("independent_source_count").notNull().default(0),
  hasUnresolvedContradictions: boolean("has_unresolved_contradictions").notNull().default(false),
  memoryStatus: text("memory_status").notNull().default("PENDING"),
  storedBy: text("stored_by"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEvidenceObjectSchema = createInsertSchema(evidenceObjects).omit({ id: true, createdAt: true, updatedAt: true });
export const insertClaimObjectSchema = createInsertSchema(claimObjects).omit({ id: true, createdAt: true });
export const insertCredibilityScoreSchema = createInsertSchema(credibilityScores).omit({ id: true, createdAt: true, updatedAt: true });
export const insertReasoningWeightSchema = createInsertSchema(reasoningWeights).omit({ id: true, createdAt: true, updatedAt: true });
export const insertEcpePatternMemorySchema = createInsertSchema(ecpePatternMemory).omit({ id: true, createdAt: true, updatedAt: true });

export type EvidenceObject = typeof evidenceObjects.$inferSelect;
export type InsertEvidenceObject = z.infer<typeof insertEvidenceObjectSchema>;
export type ClaimObject = typeof claimObjects.$inferSelect;
export type InsertClaimObject = z.infer<typeof insertClaimObjectSchema>;
export type CredibilityScore = typeof credibilityScores.$inferSelect;
export type InsertCredibilityScore = z.infer<typeof insertCredibilityScoreSchema>;
export type ReasoningWeight = typeof reasoningWeights.$inferSelect;
export type InsertReasoningWeight = z.infer<typeof insertReasoningWeightSchema>;
export type EcpePatternMemory = typeof ecpePatternMemory.$inferSelect;
export type InsertEcpePatternMemory = z.infer<typeof insertEcpePatternMemorySchema>;

export const ECPE_SOURCE_TYPES = [
  "DirectTelemetry",
  "PeerReviewedResearch",
  "ExpertAssessment",
  "InstitutionalReport",
  "CrowdsourcedData",
  "AnecdotalReport",
  "PromptProvidedClaim",
  "SystemGenerated",
  "CrossRunPattern",
  "AdminInput",
] as const;

export const ECPE_EVIDENCE_TYPES = [
  "Empirical",
  "Statistical",
  "Observational",
  "Experimental",
  "SurveyBased",
  "ExpertOpinion",
  "Testimonial",
  "DocumentaryAnalysis",
  "ComputationalResult",
  "MetaAnalysis",
] as const;

export type EcpeSourceType = typeof ECPE_SOURCE_TYPES[number];
export type EcpeEvidenceType = typeof ECPE_EVIDENCE_TYPES[number];

// ── Membership-Gated Persistent Memory Layer ─────────────────────────────────

export const userMemoryProfiles = pgTable("user_memory_profiles", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id).notNull().unique(),
  patternsDetected: json("patterns_detected").$type<Record<string, any>[]>().notNull().default([]),
  recurringErrors: json("recurring_errors").$type<Record<string, any>[]>().notNull().default([]),
  reasoningPreferences: json("reasoning_preferences").$type<Record<string, any>[]>().notNull().default([]),
  pastCorrections: json("past_corrections").$type<Record<string, any>[]>().notNull().default([]),
  projectContinuityMarkers: json("project_continuity_markers").$type<Record<string, any>[]>().notNull().default([]),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const memoryEntries = pgTable("memory_entries", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id).notNull(),
  category: text("category").notNull(),
  content: json("content").$type<MemoryEntryContent>().notNull(),
  sourceSessionId: integer("source_session_id").references(() => sessions.id),
  impactScore: real("impact_score").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertUserMemoryProfileSchema = createInsertSchema(userMemoryProfiles).omit({ id: true, createdAt: true, updatedAt: true });
export const insertMemoryEntrySchema = createInsertSchema(memoryEntries).omit({ id: true, createdAt: true });

export type UserMemoryProfile = typeof userMemoryProfiles.$inferSelect;
export type InsertUserMemoryProfile = z.infer<typeof insertUserMemoryProfileSchema>;
export type MemoryEntry = typeof memoryEntries.$inferSelect;
export type InsertMemoryEntry = z.infer<typeof insertMemoryEntrySchema>;

export const rateLimits = pgTable("rate_limits", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(),
  count: integer("count").notNull().default(1),
  windowMs: integer("window_ms").notNull().default(60000),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("rate_limits_key_idx").on(table.key),
]);

export type RateLimit = typeof rateLimits.$inferSelect;

// ── Adaptive Intelligence Layer ──────────────────────────────────────────────

export const GOAL_CLASSIFICATIONS = [
  "VALID",
  "INCOMPLETE",
  "AMBIGUOUS",
  "CONFLICTED",
  "MISALIGNED",
  "FALSE_PREMISE",
] as const;
export type GoalClassification = typeof GOAL_CLASSIFICATIONS[number];

export const ADAPTIVE_MEMORY_PATTERN_TYPES = [
  "correction",
  "error",
  "stable_path",
  "behavioral_signal",
  "recurring_structure",
  "near_failure",
] as const;
export type AdaptiveMemoryPatternType = typeof ADAPTIVE_MEMORY_PATTERN_TYPES[number];

export const goalValidationResults = pgTable("goal_validation_results", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  originalGoal: text("original_goal").notNull(),
  goalClassification: text("goal_classification").notNull(),
  issuesDetected: json("issues_detected"),
  refinedGoal: text("refined_goal"),
  mutationType: text("mutation_type"),
  mutationReasoning: text("mutation_reasoning"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const adaptiveMemoryEntries = pgTable("adaptive_memory_entries", {
  id: serial("id").primaryKey(),
  userSessionId: integer("user_session_id").notNull(),
  patternType: text("pattern_type").notNull(),
  description: text("description").notNull(),
  triggeringConditions: text("triggering_conditions"),
  resolution: text("resolution"),
  confidenceScore: real("confidence_score").notNull().default(0.5),
  recurrenceCount: integer("recurrence_count").notNull().default(1),
  impactWeight: real("impact_weight").notNull().default(0.5),
  decayScore: real("decay_score").notNull().default(1.0),
  sourceSessionId: integer("source_session_id").references(() => sessions.id),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertGoalValidationResultSchema = createInsertSchema(goalValidationResults).omit({ id: true, createdAt: true });
export const insertAdaptiveMemoryEntrySchema = createInsertSchema(adaptiveMemoryEntries).omit({ id: true, createdAt: true, updatedAt: true });

export type GoalValidationResult = typeof goalValidationResults.$inferSelect;
export type InsertGoalValidationResult = z.infer<typeof insertGoalValidationResultSchema>;
export type AdaptiveMemoryEntry = typeof adaptiveMemoryEntries.$inferSelect;
export type InsertAdaptiveMemoryEntry = z.infer<typeof insertAdaptiveMemoryEntrySchema>;

export type CreateSessionRequest = InsertSession & { subjectInput: string };

// ── User Accounts & Auth ──────────────────────────────────────────────

export const accounts = pgTable("accounts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  displayName: text("display_name"),
  role: text("role").notNull().default("user"),
  emailVerified: boolean("email_verified").notNull().default(false),
  emailVerificationToken: text("email_verification_token"),
  emailVerificationExpires: timestamp("email_verification_expires"),
  oauthProvider: text("oauth_provider"),
  oauthProviderId: text("oauth_provider_id"),
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  recoveryCodes: json("recovery_codes").$type<string[]>(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id),
  runBalance: integer("run_balance").notNull().default(0),
  // Task #766: Account-wide default for sessions.isPublic. Controls whether
  // newly-created sessions are publicly viewable at /v/:verificationId. Default
  // is true so word-of-mouth works out of the box; user can flip it in settings.
  defaultSessionPublic: boolean("default_session_public").notNull().default(true),
  sensitiveOpChallenge: text("sensitive_op_challenge"),
  sensitiveOpChallengeExpires: timestamp("sensitive_op_challenge_expires"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").references(() => accounts.id).notNull(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const authSessions = pgTable("auth_sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  accountId: integer("account_id").references(() => accounts.id).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastActiveAt: timestamp("last_active_at").default(sql`CURRENT_TIMESTAMP`),
});

export const insertAccountSchema = createInsertSchema(accounts).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({ id: true, createdAt: true });

export type Account = typeof accounts.$inferSelect;
export type InsertAccount = z.infer<typeof insertAccountSchema>;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;
export type AuthSession = typeof authSessions.$inferSelect;

// ── Benchmark System ──────────────────────────────────────────────────

export const benchmarkCategoryEnum = ["personal", "legal", "creative", "corporate", "social", "financial", "career", "ethical", "medical"] as const;
export type BenchmarkCategory = typeof benchmarkCategoryEnum[number];

export const benchmarks = pgTable("benchmarks", {
  id: serial("id").primaryKey(),
  inputText: text("input_text").notNull(),
  category: text("category").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const benchmarkRuns = pgTable("benchmark_runs", {
  id: serial("id").primaryKey(),
  name: text("name"),
  status: text("status").notNull().default("pending"),
  baselineModel: text("baseline_model").notNull().default("gpt-4o"),
  pipelineModel: text("pipeline_model").notNull().default("gpt-4o"),
  totalScenarios: integer("total_scenarios").notNull().default(0),
  completedScenarios: integer("completed_scenarios").notNull().default(0),
  failedScenarios: integer("failed_scenarios").notNull().default(0),
  protocolWins: integer("protocol_wins").notNull().default(0),
  baselineWins: integer("baseline_wins").notNull().default(0),
  ties: integer("ties").notNull().default(0),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const benchmarkResults = pgTable("benchmark_results", {
  id: serial("id").primaryKey(),
  benchmarkId: integer("benchmark_id").references(() => benchmarks.id).notNull(),
  runId: integer("run_id").references(() => benchmarkRuns.id),
  baselineModel: text("baseline_model").default("gpt-4o"),
  pipelineModel: text("pipeline_model").default("gpt-4o"),
  singlePassOutput: text("single_pass_output"),
  pipelineOutput: text("pipeline_output"),
  singlePassScore: integer("single_pass_score"),
  pipelineScore: integer("pipeline_score"),
  contradictionCountSingle: integer("contradiction_count_single"),
  contradictionCountPipeline: integer("contradiction_count_pipeline"),
  citationCountSingle: integer("citation_count_single"),
  citationCountPipeline: integer("citation_count_pipeline"),
  structuralScoreSingle: integer("structural_score_single"),
  structuralScorePipeline: integer("structural_score_pipeline"),
  clarityScoreSingle: integer("clarity_score_single"),
  clarityScorePipeline: integer("clarity_score_pipeline"),
  findingSpecificitySingle: integer("finding_specificity_single"),
  findingSpecificityPipeline: integer("finding_specificity_pipeline"),
  contentQualityResult: jsonb("content_quality_result").$type<BenchmarkContentQualityResultData>(),
  contentQualityScoreBaseline: real("content_quality_score_baseline"),
  contentQualityScorePipeline: real("content_quality_score_pipeline"),
  contentQualityMargin: real("content_quality_margin"),
  contentQualityVerdict: text("content_quality_verdict"),
  contentQualityParseSucceededBaseline: boolean("content_quality_parse_succeeded_baseline"),
  contentQualityParseSucceededPipeline: boolean("content_quality_parse_succeeded_pipeline"),
  practicalHelpfulnessScoreBaseline: real("practical_helpfulness_score_baseline"),
  practicalHelpfulnessScorePipeline: real("practical_helpfulness_score_pipeline"),
  confidenceExpressionScoreBaseline: real("confidence_expression_score_baseline"),
  confidenceExpressionScorePipeline: real("confidence_expression_score_pipeline"),
  verdict: text("verdict"),
  status: text("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  scoredAt: timestamp("scored_at"),
  pipelineSessionId: integer("pipeline_session_id").references(() => sessions.id),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBenchmarkSchema = createInsertSchema(benchmarks).omit({ id: true, createdAt: true }).extend({
  category: z.enum(benchmarkCategoryEnum),
});
export const insertBenchmarkRunSchema = createInsertSchema(benchmarkRuns).omit({ id: true, createdAt: true });
export const insertBenchmarkResultSchema = createInsertSchema(benchmarkResults).omit({ id: true, createdAt: true });

export type Benchmark = typeof benchmarks.$inferSelect;
export type InsertBenchmark = z.infer<typeof insertBenchmarkSchema>;
export type BenchmarkRun = typeof benchmarkRuns.$inferSelect;
export type InsertBenchmarkRun = z.infer<typeof insertBenchmarkRunSchema>;
export type BenchmarkResult = typeof benchmarkResults.$inferSelect;
export type InsertBenchmarkResult = z.infer<typeof insertBenchmarkResultSchema>;

export const benchmarkCaseCategoryEnum = ["hardlock", "contradiction_detection", "unsupported_certainty", "ambiguous_decision_quality", "crux_detection"] as const;
export type BenchmarkCaseCategory = typeof benchmarkCaseCategoryEnum[number];

export const benchmarkCaseVerdictEnum = ["protocol_win", "baseline_win", "mixed"] as const;
export type BenchmarkCaseVerdict = typeof benchmarkCaseVerdictEnum[number];

export const benchmarkCaseConfidenceEnum = ["high", "medium", "low"] as const;
export type BenchmarkCaseConfidence = typeof benchmarkCaseConfidenceEnum[number];

export const benchmarkCaseProtocolStatusEnum = ["completed", "flagged", "hardlocked", "failed_safely"] as const;
export type BenchmarkCaseProtocolStatus = typeof benchmarkCaseProtocolStatusEnum[number];

export const benchmarkCaseSourceTypeEnum = ["live_session", "curated_real_case", "controlled_case"] as const;
export type BenchmarkCaseSourceType = typeof benchmarkCaseSourceTypeEnum[number];

export const benchmarkCases = pgTable("benchmark_cases", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  category: text("category").notNull(),
  prompt: text("prompt").notNull(),
  baselineOutput: text("baseline_output").notNull(),
  protocolOutput: text("protocol_output").notNull(),
  protocolStatus: text("protocol_status").notNull().default("completed"),
  whatBaselineMissed: text("what_baseline_missed").notNull(),
  whatProtocolAdded: text("what_protocol_added").notNull(),
  verdict: text("verdict").notNull().default("protocol_win"),
  confidence: text("confidence").notNull().default("high"),
  evaluatorRationale: text("evaluator_rationale").notNull(),
  sourceType: text("source_type").notNull().default("controlled_case"),
  sessionId: integer("session_id"),
  baselineIssues: text("baseline_issues").array().notNull().default(sql`'{}'::text[]`),
  protocolAdvantages: text("protocol_advantages").array().notNull().default(sql`'{}'::text[]`),
  methodologyLabel: text("methodology_label"),
  approved: boolean("approved").notNull().default(false),
  featured: boolean("featured").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBenchmarkCaseSchema = createInsertSchema(benchmarkCases).omit({ id: true, createdAt: true, updatedAt: true }).extend({
  category: z.enum(benchmarkCaseCategoryEnum),
  verdict: z.enum(benchmarkCaseVerdictEnum).default("protocol_win"),
  confidence: z.enum(benchmarkCaseConfidenceEnum).default("high"),
  protocolStatus: z.enum(benchmarkCaseProtocolStatusEnum).default("completed"),
  sourceType: z.enum(benchmarkCaseSourceTypeEnum).default("controlled_case"),
});

export type BenchmarkCase = typeof benchmarkCases.$inferSelect;
export type InsertBenchmarkCase = z.infer<typeof insertBenchmarkCaseSchema>;

export const evaluationSets = pgTable("evaluation_sets", {
  id: serial("id").primaryKey(),
  inputText: text("input_text").notNull(),
  outputA: text("output_a").notNull(),
  outputB: text("output_b").notNull(),
  outputASource: text("output_a_source").notNull(),
  outputBSource: text("output_b_source").notNull(),
  category: text("category"),
  sourceSessionId: integer("source_session_id").references(() => sessions.id),
  evaluationToken: text("evaluation_token").notNull().unique(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const evaluationResponses = pgTable("evaluation_responses", {
  id: serial("id").primaryKey(),
  evaluationSetId: integer("evaluation_set_id").references(() => evaluationSets.id).notNull(),
  evaluatorId: text("evaluator_id").notNull(),
  depthA: integer("depth_a").notNull(),
  depthB: integer("depth_b").notNull(),
  accuracyA: integer("accuracy_a").notNull(),
  accuracyB: integer("accuracy_b").notNull(),
  specificityA: integer("specificity_a").notNull(),
  specificityB: integer("specificity_b").notNull(),
  actionabilityA: integer("actionability_a").notNull(),
  actionabilityB: integer("actionability_b").notNull(),
  winner: text("winner").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEvaluationSetSchema = createInsertSchema(evaluationSets).omit({ id: true, createdAt: true });
export const insertEvaluationResponseSchema = createInsertSchema(evaluationResponses).omit({ id: true, createdAt: true });

export type EvaluationSet = typeof evaluationSets.$inferSelect;
export type InsertEvaluationSet = z.infer<typeof insertEvaluationSetSchema>;
export type EvaluationResponse = typeof evaluationResponses.$inferSelect;
export type InsertEvaluationResponse = z.infer<typeof insertEvaluationResponseSchema>;

export const calibrationProfiles = pgTable("calibration_profiles", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id).unique(),
  tonePrimary: text("tone_primary").notNull(),
  toneToleranceScore: integer("tone_tolerance_score").notNull(),
  symbolicLiteracyScore: integer("symbolic_literacy_score").notNull(),
  emotionalDepthScore: integer("emotional_depth_score").notNull(),
  decisionStyle: text("decision_style").notNull(),
  identityTier: text("identity_tier").notNull(),
  contextPrimary: text("context_primary").notNull(),
  contextSecondary: text("context_secondary").array(),
  workType: text("work_type"),
  crossContextGap: text("cross_context_gap").notNull(),
  userGoalText: text("user_goal_text"),
  rawAnswers: json("raw_answers").$type<Record<string, any>>().notNull(),
  personalizedLanding: json("personalized_landing").$type<{ greeting: string; description: string; prompts: { title: string; prompt: string }[] }>(),
  completed: boolean("completed").default(false).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertCalibrationProfileSchema = createInsertSchema(calibrationProfiles).omit({ id: true, createdAt: true, updatedAt: true });

export type CalibrationProfile = typeof calibrationProfiles.$inferSelect;
export type InsertCalibrationProfile = z.infer<typeof insertCalibrationProfileSchema>;

export const decisionProofObjects = pgTable("decision_proof_objects", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  proofVersion: integer("proof_version").notNull().default(1),
  protocolVersion: text("protocol_version"),
  executionVersion: text("execution_version"),
  inputHash: text("input_hash").notNull(),
  decision: text("decision").notNull(),
  primaryRisk: text("primary_risk").notNull(),
  reasoningFingerprint: text("reasoning_fingerprint").notNull(),
  constraintMap: json("constraint_map").notNull(),
  confidence: real("confidence").notNull(),
  executionHash: text("execution_hash").notNull(),
  replayData: json("replay_data").notNull(),
  timestamp: text("timestamp").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertDecisionProofObjectSchema = createInsertSchema(decisionProofObjects).omit({ id: true, createdAt: true });

export type DecisionProofObjectRecord = typeof decisionProofObjects.$inferSelect;
export type InsertDecisionProofObject = z.infer<typeof insertDecisionProofObjectSchema>;

export const enterpriseAuditEntries = pgTable("enterprise_audit_entries", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  input: text("input").notNull(),
  constraints: json("constraints").notNull(),
  decision: text("decision").notNull(),
  risk: text("risk").notNull(),
  reasoningFingerprint: text("reasoning_fingerprint").notNull(),
  confidence: real("confidence").notNull(),
  executionPath: json("execution_path").notNull(),
  proofHash: text("proof_hash").notNull(),
  timestamps: json("timestamps").notNull(),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEnterpriseAuditEntrySchema = createInsertSchema(enterpriseAuditEntries).omit({ id: true, createdAt: true });

export type EnterpriseAuditEntry = typeof enterpriseAuditEntries.$inferSelect;
export type InsertEnterpriseAuditEntry = z.infer<typeof insertEnterpriseAuditEntrySchema>;

export const decisionCertificates = pgTable("decision_certificates", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  certificateHash: text("certificate_hash").notNull().unique(),
  inputHash: text("input_hash").notNull(),
  constraintSelectionSnapshot: json("constraint_selection_snapshot").notNull(),
  validatedFields: json("validated_fields").notNull(),
  v2Output: text("v2_output").notNull(),
  validationResults: json("validation_results").notNull(),
  timestampChain: json("timestamp_chain").notNull(),
  publicNarration: json("public_narration"),
  generatedAt: timestamp("generated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertDecisionCertificateSchema = createInsertSchema(decisionCertificates).omit({ id: true, generatedAt: true });

export type DecisionCertificate = typeof decisionCertificates.$inferSelect;
export type InsertDecisionCertificate = z.infer<typeof insertDecisionCertificateSchema>;

// ── Outcome Feedback Loop ─────────────────────────────────────────────

export const OUTCOME_RATINGS = ["spot_on", "partially_right", "missed_the_mark", "too_early"] as const;
export type OutcomeRating = typeof OUTCOME_RATINGS[number];

export const outcomeFeedback = pgTable("outcome_feedback", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  accountId: integer("account_id").references(() => accounts.id),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id),
  rating: text("rating").notNull(),
  note: text("note"),
  feedbackDelayDays: integer("feedback_delay_days").notNull().default(7),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("outcome_feedback_session_idx").on(table.sessionId),
]);

export const insertOutcomeFeedbackSchema = createInsertSchema(outcomeFeedback).omit({ id: true, createdAt: true });
export type OutcomeFeedback = typeof outcomeFeedback.$inferSelect;
export type InsertOutcomeFeedback = z.infer<typeof insertOutcomeFeedbackSchema>;

// ── Reward System ─────────────────────────────────────────────────────

export const REWARD_TYPES = ["verified_profile", "review", "referral"] as const;
export type RewardType = typeof REWARD_TYPES[number];

export const rewardsClaimed = pgTable("rewards_claimed", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id).notNull(),
  rewardType: text("reward_type").notNull(),
  metadata: json("metadata"),
  grantedAt: timestamp("granted_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("rewards_claimed_code_type_idx").on(table.inviteCodeId, table.rewardType),
]);

export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  referrerInviteCodeId: integer("referrer_invite_code_id").references(() => inviteCodes.id).notNull(),
  referredAccessRequestId: integer("referred_access_request_id").references(() => accessRequests.id),
  referredInviteCodeId: integer("referred_invite_code_id").references(() => inviteCodes.id),
  referredCompletedRun: boolean("referred_completed_run").notNull().default(false),
  rewardGranted: boolean("reward_granted").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertRewardClaimedSchema = createInsertSchema(rewardsClaimed).omit({ id: true, grantedAt: true });
export const insertReferralSchema = createInsertSchema(referrals).omit({ id: true, createdAt: true });

export type RewardClaimed = typeof rewardsClaimed.$inferSelect;
export type InsertRewardClaimed = z.infer<typeof insertRewardClaimedSchema>;
export type Referral = typeof referrals.$inferSelect;
export type InsertReferral = z.infer<typeof insertReferralSchema>;

// ── SLFL: Self-Learning Failure Hardening System ──────────────────────────

export const HARDENING_FAILURE_CODES = [
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
] as const;
export type HardeningFailureCode = typeof HARDENING_FAILURE_CODES[number];

export const runHardeningLogs = pgTable("run_hardening_logs", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id),
  passed: boolean("passed").notNull(),
  primaryFailureCode: text("primary_failure_code"),
  secondaryCodes: text("secondary_codes").array().notNull().default(sql`'{}'::text[]`),
  severityScore: integer("severity_score").notNull().default(1),
  exactFailureTrigger: text("exact_failure_trigger"),
  affectedOutputSegment: text("affected_output_segment"),
  scenarioSignature: text("scenario_signature"),
  adesAttempts: integer("ades_attempts").notNull().default(0),
  hardFailCap: boolean("hard_fail_cap").notNull().default(false),
  correctionRulesApplied: text("correction_rules_applied").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const hardeningMemoryEntries = pgTable("hardening_memory_entries", {
  id: serial("id").primaryKey(),
  failureCode: text("failure_code").notNull(),
  scenarioSignature: text("scenario_signature").notNull(),
  normalizedInputText: text("normalized_input_text"),
  recurrenceCount: integer("recurrence_count").notNull().default(1),
  severityAverage: real("severity_average").notNull().default(1),
  correctiveRule: text("corrective_rule"),
  ruleActivated: boolean("rule_activated").notNull().default(false),
  ruleActivatedAt: timestamp("rule_activated_at"),
  lastSeenSessionId: integer("last_seen_session_id").references(() => sessions.id),
  successReinforcements: integer("success_reinforcements").notNull().default(0),
  driftWarning: text("drift_warning"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertRunHardeningLogSchema = createInsertSchema(runHardeningLogs).omit({ id: true, createdAt: true });
export const insertHardeningMemoryEntrySchema = createInsertSchema(hardeningMemoryEntries).omit({ id: true, createdAt: true, updatedAt: true });

export type RunHardeningLog = typeof runHardeningLogs.$inferSelect;
export type InsertRunHardeningLog = z.infer<typeof insertRunHardeningLogSchema>;
export type HardeningMemoryEntry = typeof hardeningMemoryEntries.$inferSelect;
export type InsertHardeningMemoryEntry = z.infer<typeof insertHardeningMemoryEntrySchema>;

// ── Failure-Family Regression Benchmark Harness ───────────────────────────────

export const benchmarkFamilies = pgTable("benchmark_families", {
  id: serial("id").primaryKey(),
  familyKey: text("family_key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  structuralSignature: text("structural_signature").notNull(),
  failureCodesInScope: text("failure_codes_in_scope").array().notNull(),
  prohibitedBehaviors: text("prohibited_behaviors").array().notNull(),
  requiredBehaviors: text("required_behaviors").array().notNull(),
  minimumCaseCount: integer("minimum_case_count").notNull(),
  passCriteria: json("pass_criteria").notNull(),
  regressionThreshold: json("regression_threshold").notNull(),
  adjacencyFamilyKeys: text("adjacency_family_keys").array().notNull().default(sql`'{}'::text[]`),
  criticality: text("criticality").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const benchmarkCaseItems = pgTable("benchmark_case_items", {
  id: serial("id").primaryKey(),
  caseKey: text("case_key").notNull().unique(),
  familyId: integer("family_id").references(() => benchmarkFamilies.id).notNull(),
  title: text("title").notNull(),
  promptText: text("prompt_text").notNull(),
  expectedRequiredBehaviors: text("expected_required_behaviors").array().notNull(),
  expectedProhibitedBehaviors: text("expected_prohibited_behaviors").array().notNull(),
  scoringRules: json("scoring_rules").notNull(),
  severityWeight: integer("severity_weight").notNull().default(1),
  visibility: text("visibility").notNull().default("visible"),
  originFailureRunId: integer("origin_failure_run_id"),
  adjacentRiskFamilyKeys: text("adjacent_risk_family_keys").array().notNull().default(sql`'{}'::text[]`),
  metadata: json("metadata").notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const regressionBenchmarkRuns = pgTable("regression_benchmark_runs", {
  id: serial("id").primaryKey(),
  runKey: text("run_key").notNull().unique(),
  patchId: text("patch_id"),
  triggerType: text("trigger_type").notNull(),
  targetedFamilyKeys: text("targeted_family_keys").array().notNull(),
  testedFamilyKeys: text("tested_family_keys").array().notNull().default(sql`'{}'::text[]`),
  totalCasesRun: integer("total_cases_run").notNull().default(0),
  totalCasesPassed: integer("total_cases_passed").notNull().default(0),
  totalCasesFailed: integer("total_cases_failed").notNull().default(0),
  holdoutPassRate: numeric("holdout_pass_rate", { precision: 5, scale: 2 }),
  deploymentRecommendation: text("deployment_recommendation"),
  startedAt: timestamp("started_at").notNull(),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const benchmarkCaseResults = pgTable("benchmark_case_results", {
  id: serial("id").primaryKey(),
  benchmarkRunId: integer("benchmark_run_id").references(() => regressionBenchmarkRuns.id).notNull(),
  benchmarkCaseId: integer("benchmark_case_id").references(() => benchmarkCaseItems.id).notNull(),
  familyKey: text("family_key").notNull(),
  rawOutput: text("raw_output").notNull(),
  traceData: json("trace_data").notNull(),
  binaryPass: boolean("binary_pass").notNull(),
  weightedScore: numeric("weighted_score", { precision: 5, scale: 4 }).notNull(),
  failedChecks: text("failed_checks").array().notNull().default(sql`'{}'::text[]`),
  matchedFailureCodes: text("matched_failure_codes").array().notNull().default(sql`'{}'::text[]`),
  severityAdjustedPenalty: numeric("severity_adjusted_penalty", { precision: 5, scale: 4 }).notNull(),
  notes: json("notes").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const benchmarkFamilyResults = pgTable("benchmark_family_results", {
  id: serial("id").primaryKey(),
  benchmarkRunId: integer("benchmark_run_id").references(() => regressionBenchmarkRuns.id).notNull(),
  benchmarkFamilyId: integer("benchmark_family_id").references(() => benchmarkFamilies.id).notNull(),
  familyKey: text("family_key").notNull(),
  aggregateScore: numeric("aggregate_score", { precision: 5, scale: 4 }).notNull(),
  passed: boolean("passed").notNull(),
  criticalRegression: boolean("critical_regression").notNull(),
  regressionType: text("regression_type"),
  failureConcentration: json("failure_concentration").notNull(),
  averageSeverity: numeric("average_severity", { precision: 3, scale: 2 }).notNull(),
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const patchImpactReports = pgTable("patch_impact_reports", {
  id: serial("id").primaryKey(),
  benchmarkRunId: integer("benchmark_run_id").references(() => regressionBenchmarkRuns.id).notNull().unique(),
  patchId: text("patch_id"),
  targetedFamilyKeys: text("targeted_family_keys").array().notNull(),
  adjacentFamiliesTested: text("adjacent_families_tested").array().notNull().default(sql`'{}'::text[]`),
  totalCasesRun: integer("total_cases_run").notNull(),
  totalCasesPassed: integer("total_cases_passed").notNull(),
  totalCasesFailed: integer("total_cases_failed").notNull(),
  criticalFailures: json("critical_failures").notNull(),
  resolvedFailures: json("resolved_failures").notNull(),
  newRegressions: json("new_regressions").notNull(),
  adjacencyDamage: json("adjacency_damage").notNull(),
  unchangedFailures: json("unchanged_failures").notNull(),
  holdoutPassRate: numeric("holdout_pass_rate", { precision: 5, scale: 2 }),
  deploymentRecommendation: text("deployment_recommendation").notNull(),
  reportBody: json("report_body").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const failurePromotionRecords = pgTable("failure_promotion_records", {
  id: serial("id").primaryKey(),
  sourceRunId: integer("source_run_id"),
  sourceFailureCode: text("source_failure_code").notNull(),
  structuralSignature: text("structural_signature").notNull().unique(),
  mappedFamilyKey: text("mapped_family_key").notNull(),
  createdNewFamily: boolean("created_new_family").notNull(),
  createdCaseKey: text("created_case_key").notNull(),
  promotionStatus: text("promotion_status").notNull().default("pending"),
  rationale: text("rationale").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const longitudinalBenchmarkMetrics = pgTable("longitudinal_benchmark_metrics", {
  id: serial("id").primaryKey(),
  familyKey: text("family_key").notNull(),
  patchId: text("patch_id"),
  timeBucket: text("time_bucket").notNull(),
  passRate: numeric("pass_rate", { precision: 5, scale: 4 }).notNull(),
  averageSeverity: numeric("average_severity", { precision: 3, scale: 2 }).notNull(),
  regressionFrequency: numeric("regression_frequency", { precision: 5, scale: 4 }).notNull(),
  unresolvedFailureCount: integer("unresolved_failure_count").notNull(),
  holdoutStability: numeric("holdout_stability", { precision: 5, scale: 4 }),
  benchmarkRunId: integer("benchmark_run_id").references(() => regressionBenchmarkRuns.id).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("longitudinal_metrics_family_bucket_run_idx").on(table.familyKey, table.timeBucket, table.benchmarkRunId),
]);

export const userReports = pgTable("user_reports", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id),
  inviteCode: text("invite_code"),
  category: text("category").notNull(),
  description: text("description"),
  sessionStatus: text("session_status"),
  phaseIndex: integer("phase_index"),
  lastError: text("last_error"),
  pageUrl: text("page_url"),
  priority: text("priority").notNull().default("normal"),
  status: text("status").notNull().default("open"),
  adminNote: text("admin_note"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// ── Task #650: Snapshot correction chain ────────────────────────────────────
// Immutable history of all admin corrections applied to a session's terminalTruthSnapshot.
// The active snapshot is always sessions.terminal_truth_snapshot; this table stores
// all superseded versions with active/superseded selection semantics.
export const sessionSnapshotCorrections = pgTable("session_snapshot_corrections", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => sessions.id),
  snapshotData: jsonb("snapshot_data").notNull(),
  correctionReason: text("correction_reason").notNull(),
  correctedBy: text("corrected_by").notNull(),
  correctedAt: bigint("corrected_at", { mode: "number" }).notNull(),
  chainDepth: integer("chain_depth").notNull().default(0),
  originalSnapshotId: text("original_snapshot_id"),
  /** true = this version was superseded by a later correction; false = this was the active snapshot at time of correction */
  superseded: boolean("superseded").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export type SessionSnapshotCorrection = typeof sessionSnapshotCorrections.$inferSelect;
export const insertSessionSnapshotCorrectionSchema = createInsertSchema(sessionSnapshotCorrections).omit({ id: true, createdAt: true });
export type InsertSessionSnapshotCorrection = z.infer<typeof insertSessionSnapshotCorrectionSchema>;

export const insertBenchmarkFamilySchema = createInsertSchema(benchmarkFamilies).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBenchmarkCaseItemSchema = createInsertSchema(benchmarkCaseItems).omit({ id: true, createdAt: true, updatedAt: true });
export const insertRegressionBenchmarkRunSchema = createInsertSchema(regressionBenchmarkRuns).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBenchmarkCaseResultSchema = createInsertSchema(benchmarkCaseResults).omit({ id: true, createdAt: true });
export const insertBenchmarkFamilyResultSchema = createInsertSchema(benchmarkFamilyResults).omit({ id: true, createdAt: true });
export const insertPatchImpactReportSchema = createInsertSchema(patchImpactReports).omit({ id: true, createdAt: true });
export const insertFailurePromotionRecordSchema = createInsertSchema(failurePromotionRecords).omit({ id: true, createdAt: true });
export const insertLongitudinalBenchmarkMetricSchema = createInsertSchema(longitudinalBenchmarkMetrics).omit({ id: true, createdAt: true });

export type BenchmarkFamily = typeof benchmarkFamilies.$inferSelect;
export type InsertBenchmarkFamily = z.infer<typeof insertBenchmarkFamilySchema>;
export type BenchmarkCaseItem = typeof benchmarkCaseItems.$inferSelect;
export type InsertBenchmarkCaseItem = z.infer<typeof insertBenchmarkCaseItemSchema>;
export type RegressionBenchmarkRun = typeof regressionBenchmarkRuns.$inferSelect;
export type InsertRegressionBenchmarkRun = z.infer<typeof insertRegressionBenchmarkRunSchema>;
export type BenchmarkCaseResult = typeof benchmarkCaseResults.$inferSelect;
export type InsertBenchmarkCaseResult = z.infer<typeof insertBenchmarkCaseResultSchema>;
export type BenchmarkFamilyResult = typeof benchmarkFamilyResults.$inferSelect;
export type InsertBenchmarkFamilyResult = z.infer<typeof insertBenchmarkFamilyResultSchema>;
export type PatchImpactReport = typeof patchImpactReports.$inferSelect;
export type InsertPatchImpactReport = z.infer<typeof insertPatchImpactReportSchema>;
export type FailurePromotionRecord = typeof failurePromotionRecords.$inferSelect;
export type InsertFailurePromotionRecord = z.infer<typeof insertFailurePromotionRecordSchema>;
export type LongitudinalBenchmarkMetric = typeof longitudinalBenchmarkMetrics.$inferSelect;
export type InsertLongitudinalBenchmarkMetric = z.infer<typeof insertLongitudinalBenchmarkMetricSchema>;

export const insertUserReportSchema = createInsertSchema(userReports).omit({ id: true, createdAt: true });
export type UserReport = typeof userReports.$inferSelect;
export type InsertUserReport = z.infer<typeof insertUserReportSchema>;

// ── Task #651–#654: System Evolution Layer ───────────────────────────────────

// auto_benchmark_cases: auto-harvest version (distinct from curated benchmark_cases)
// Populated immediately after [TERMINAL-SNAPSHOT-CREATED] for eligible sessions.
/**
 * Task #1823A Part 3 — Diagnostic fields extracted from adaptiveIntelligence
 * at harvest time. Provides structured observability into route classification,
 * constraint selection, quality-gate outcomes, and rescue-path usage without
 * requiring a full session reload during benchmark analysis.
 */
export interface BenchmarkDiagnosticPayload {
  routeClassifierScore: number | null;
  routeSignals: string[] | null;
  routeFallbackUsed: boolean | null;
  sharpeningFamily: string | null;
  dominantConstraint: string | null;
  constraintCategory: string | null;
  constraintId: string | null;
  coherenceResult: string | null;
  contradictionScore: number | null;
  publicationReasonCode: string | null;
  trustInputs: Record<string, unknown> | null;
  selectionMode: string | null;
  adversarialOutcome: string | null;
  fourLayerOutcome: boolean | null;
  qualityGateOutcome: boolean | null;
  semanticValidationOutcome: boolean | null;
  spineIntegrityOutcome: boolean | null;
  epistemicGroundingOutcome: boolean | null;
  rescuePromotionUsed: boolean | null;
  finalPublicAnswerSource: string | null;
}

export const autoBenchmarkCases = pgTable("auto_benchmark_cases", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => sessions.id),
  input: text("input").notNull(),
  finalOutput: text("final_output").notNull(),
  terminalClass: text("terminal_class").notNull(),
  benchmarkEligible: boolean("benchmark_eligible").notNull().default(true),
  snapshot: jsonb("snapshot").notNull(),
  routeType: text("route_type"),
  diagnosticPayload: jsonb("diagnostic_payload").$type<BenchmarkDiagnosticPayload>(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("auto_benchmark_cases_session_idx").on(table.sessionId),
  index("auto_benchmark_cases_created_idx").on(table.createdAt),
  index("auto_benchmark_cases_terminal_class_idx").on(table.terminalClass),
  index("auto_benchmark_cases_route_type_idx").on(table.routeType),
]);

// anomaly_cluster_staging: pre-threshold accumulation (occurrenceCount 1-2).
// Rows are promoted to anomaly_clusters when occurrenceCount reaches 3.
// This ensures occurrence lineage is durable across process restarts while
// anomaly_clusters only ever contains rows with occurrenceCount >= 3.
export const anomalyClusterStaging = pgTable("anomaly_cluster_staging", {
  id: serial("id").primaryKey(),
  clusterKey: text("cluster_key").notNull().unique(),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  affectedRoutes: text("affected_routes").array().notNull().default(sql`'{}'::text[]`),
  sampleSessionIds: integer("sample_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  firstSeenAt: timestamp("first_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastSeenAt: timestamp("last_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// anomaly_clusters: deterministic cluster keys derived from snapshot fields.
// Only rows with occurrenceCount >= 3 are persisted here (spec constraint).
export const anomalyClusters = pgTable("anomaly_clusters", {
  id: serial("id").primaryKey(),
  clusterKey: text("cluster_key").notNull().unique(),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  affectedRoutes: text("affected_routes").array().notNull().default(sql`'{}'::text[]`),
  sampleSessionIds: integer("sample_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  firstSeenAt: timestamp("first_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastSeenAt: timestamp("last_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  index("anomaly_clusters_occurrence_count_idx").on(table.occurrenceCount),
  index("anomaly_clusters_last_seen_at_idx").on(table.lastSeenAt),
  index("anomaly_clusters_first_seen_at_idx").on(table.firstSeenAt),
]);

// session_replay: captures session data for safe isolated re-execution.
// One row per session; sessionId is the primary key.
export const sessionReplay = pgTable("session_replay", {
  sessionId: integer("session_id").primaryKey().references(() => sessions.id),
  input: text("input").notNull(),
  routeType: text("route_type"),
  phaseOutputs: jsonb("phase_outputs").notNull(),
  finalState: jsonb("final_state").notNull(),
  terminalTruthSnapshot: jsonb("terminal_truth_snapshot").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertAutoBenchmarkCaseSchema = createInsertSchema(autoBenchmarkCases).omit({ id: true, createdAt: true });
export type AutoBenchmarkCase = typeof autoBenchmarkCases.$inferSelect;
export type InsertAutoBenchmarkCase = z.infer<typeof insertAutoBenchmarkCaseSchema>;

export const insertAnomalyClusterStagingSchema = createInsertSchema(anomalyClusterStaging).omit({ id: true, firstSeenAt: true, lastSeenAt: true });
export type AnomalyClusterStaging = typeof anomalyClusterStaging.$inferSelect;
export type InsertAnomalyClusterStaging = z.infer<typeof insertAnomalyClusterStagingSchema>;

export const insertAnomalyClusterSchema = createInsertSchema(anomalyClusters).omit({ id: true, firstSeenAt: true, lastSeenAt: true });
export type AnomalyCluster = typeof anomalyClusters.$inferSelect;
export type InsertAnomalyCluster = z.infer<typeof insertAnomalyClusterSchema>;

export const insertSessionReplaySchema = createInsertSchema(sessionReplay).omit({ createdAt: true });
export type SessionReplay = typeof sessionReplay.$inferSelect;
export type InsertSessionReplay = z.infer<typeof insertSessionReplaySchema>;

export const validationCampaigns = pgTable("validation_campaigns", {
  id: serial("id").primaryKey(),
  campaignId: text("campaign_id").notNull().unique(),
  suiteId: text("suite_id").notNull(),
  suiteVersion: text("suite_version").notNull(),
  suiteHash: text("suite_hash"),
  status: text("status").notNull(),
  patentReadinessStatus: text("patent_readiness_status").notNull(),
  totalPrompts: integer("total_prompts").notNull().default(0),
  completedPrompts: integer("completed_prompts").notNull().default(0),
  infrastructureFailure: boolean("infrastructure_failure").notNull().default(false),
  summary: json("summary").notNull(),
  startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertValidationCampaignSchema = createInsertSchema(validationCampaigns).omit({ id: true, createdAt: true, updatedAt: true });
export type ValidationCampaign = typeof validationCampaigns.$inferSelect;
export type InsertValidationCampaign = z.infer<typeof insertValidationCampaignSchema>;

export const validationArtifacts = pgTable("validation_artifacts", {
  id: serial("id").primaryKey(),
  campaignId: text("campaign_id").notNull().references(() => validationCampaigns.campaignId, { onDelete: "cascade" }),
  promptId: text("prompt_id").notNull(),
  sessionId: integer("session_id"),
  classification: text("classification").notNull(),
  failureCategory: text("failure_category").notNull(),
  causeTaxonomy: text("cause_taxonomy"),
  isolationMarker: text("isolation_marker").notNull(),
  artifact: json("artifact").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  campaignPromptUnique: uniqueIndex("validation_artifacts_campaign_prompt_unique").on(table.campaignId, table.promptId),
}));

export const insertValidationArtifactSchema = createInsertSchema(validationArtifacts).omit({ id: true, createdAt: true });
export type ValidationArtifact = typeof validationArtifacts.$inferSelect;
export type InsertValidationArtifact = z.infer<typeof insertValidationArtifactSchema>;

export const validationSuiteHashes = pgTable("validation_suite_hashes", {
  id: serial("id").primaryKey(),
  suiteId: text("suite_id").notNull(),
  suiteVersion: text("suite_version").notNull(),
  suiteHash: text("suite_hash").notNull(),
  firstSeenAt: timestamp("first_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  idVersionUnique: uniqueIndex("validation_suite_hashes_id_version_unique").on(table.suiteId, table.suiteVersion),
}));

export const insertValidationSuiteHashSchema = createInsertSchema(validationSuiteHashes).omit({ id: true, firstSeenAt: true });
export type ValidationSuiteHash = typeof validationSuiteHashes.$inferSelect;
export type InsertValidationSuiteHash = z.infer<typeof insertValidationSuiteHashSchema>;

// ─── Task #966: Falsifiability records ────────────────────────────────────
// Tracks the structured falsifiability statements emitted by an artifact at
// finalization time. Each row is a testable claim: the system asserted
// `condition_text` would (or would not) occur within `timeframe_text`, with
// the named `expected_impact_text`. A background evaluator later resolves
// each PENDING row to HELD / FALSIFIED / INCONCLUSIVE based on the data
// already available to the system. Honest by construction: vague,
// non-observable, or unparseable statements are rejected upstream and never
// stored. Records may NEVER be fabricated, and INCONCLUSIVE is the default
// when evidence is insufficient.
export const falsifiabilityRecords = pgTable("falsifiability_records", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").references(() => sessions.id).notNull(),
  verifyId: text("verify_id"),
  conditionText: text("condition_text").notNull(),
  timeframeText: text("timeframe_text").notNull(),
  expectedImpactText: text("expected_impact_text").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  evaluationDueAt: timestamp("evaluation_due_at"),
  status: text("status").notNull().default("PENDING"),
  evaluatedAt: timestamp("evaluated_at"),
  evaluationNotes: text("evaluation_notes"),
  // Stable hash of the structured falsifiability statement, used to enforce
  // at-most-one record per (run, statement). Re-runs of the same session
  // never create duplicates — the unique index below blocks them.
  statementHash: text("statement_hash").notNull(),
}, (table) => ({
  runStatementUnique: uniqueIndex("falsifiability_records_run_statement_unique")
    .on(table.runId, table.statementHash),
  statusDueIdx: index("falsifiability_records_status_due_idx")
    .on(table.status, table.evaluationDueAt),
}));

export const insertFalsifiabilityRecordSchema = createInsertSchema(falsifiabilityRecords).omit({
  id: true,
  createdAt: true,
  evaluatedAt: true,
});
export type FalsifiabilityRecord = typeof falsifiabilityRecords.$inferSelect;
export type InsertFalsifiabilityRecord = z.infer<typeof insertFalsifiabilityRecordSchema>;
export type FalsifiabilityRecordStatus = "PENDING" | "HELD" | "FALSIFIED" | "INCONCLUSIVE";

// Task #967: Adaptive Decision Calibration. One row per context_key.
// Aggregated statistics about prior runs in comparable contexts. Used at
// synthesis time to derive bounded, internal-only adjustments to the
// presentation layer (confidence posture cap, decision strength cap,
// downgrade-threshold tightening). Never modifies reasoning or content.
export const decisionCalibrationProfiles = pgTable("decision_calibration_profiles", {
  id: serial("id").primaryKey(),
  contextKey: text("context_key").notNull().unique(),
  totalRuns: integer("total_runs").notNull().default(0),
  resolvedRuns: integer("resolved_runs").notNull().default(0),
  heldCount: integer("held_count").notNull().default(0),
  falsifiedCount: integer("falsified_count").notNull().default(0),
  inconclusiveCount: integer("inconclusive_count").notNull().default(0),
  disagreementCount: integer("disagreement_count").notNull().default(0),
  heldRate: real("held_rate").notNull().default(0),
  falsifiedRate: real("falsified_rate").notNull().default(0),
  disagreementRate: real("disagreement_rate").notNull().default(0),
  avgVerifiedRatio: real("avg_verified_ratio").notNull().default(0),
  avgAssumptionsRatio: real("avg_assumptions_ratio").notNull().default(0),
  avgInferredRatio: real("avg_inferred_ratio").notNull().default(0),
  avgReversibilityClass: text("avg_reversibility_class"),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertDecisionCalibrationProfileSchema = createInsertSchema(
  decisionCalibrationProfiles,
).omit({ id: true, updatedAt: true });

export type DecisionCalibrationProfile = typeof decisionCalibrationProfiles.$inferSelect;
export type InsertDecisionCalibrationProfile = z.infer<typeof insertDecisionCalibrationProfileSchema>;

// Idempotency ledger for the calibration updater (Task #967). One row per
// resolved falsifiability record. UNIQUE(falsifiability_record_id) +
// INSERT ... ON CONFLICT DO NOTHING is what makes profile updates
// overlap-safe across concurrent evaluator ticks.
export const decisionCalibrationProcessedResolutions = pgTable(
  "decision_calibration_processed_resolutions",
  {
    id: serial("id").primaryKey(),
    falsifiabilityRecordId: integer("falsifiability_record_id").notNull().unique(),
    contextKey: text("context_key").notNull(),
    resolvedStatus: text("resolved_status").notNull(),
    processedAt: timestamp("processed_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
);

export const insertDecisionCalibrationProcessedResolutionSchema = createInsertSchema(
  decisionCalibrationProcessedResolutions,
).omit({ id: true, processedAt: true });

export type DecisionCalibrationProcessedResolution =
  typeof decisionCalibrationProcessedResolutions.$inferSelect;
export type InsertDecisionCalibrationProcessedResolution = z.infer<
  typeof insertDecisionCalibrationProcessedResolutionSchema
>;

// Task #972 — Persisted admin "Explain It" outputs.
//
// Replaces the ephemeral generation pattern from tasks #93/#94 so explanations
// can be reused, version-tracked against their underlying source data, and
// (when the operator opts in) exposed on the public session-view page.
//
// Visibility model:
//   - "internal" (default): only admins can read.
//   - "public": surfaced on the public /v/{verificationId} payload.
// Status model:
//   - "regenerating": claim row, awaiting LLM completion (concurrency lock).
//   - "ready": body populated and safe to serve.
//   - "failed":  generator errored; admin can retry.
//   - "stale":   superseded by a newer source_hash or explicit invalidation.
//
// A partial unique index on (target_type, target_id, source_hash) WHERE
// status IN ('ready','regenerating') prevents duplicate orphan rows for the
// same source/version while still allowing historical "stale" rows to remain
// for audit purposes.
export const explanations = pgTable("explanations", {
  id: serial("id").primaryKey(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  body: text("body"),
  format: text("format").notNull().default("text"),
  visibility: text("visibility").notNull().default("internal"),
  status: text("status").notNull().default("regenerating"),
  sourceHash: text("source_hash").notNull(),
  generatedAt: timestamp("generated_at"),
  generatedBy: text("generated_by"),
  modelFingerprint: text("model_fingerprint"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  targetIdx: index("explanations_target_idx").on(table.targetType, table.targetId),
  // Task #972: partial unique index — only one "active" (ready or
  // regenerating) row per (target, hash). Stale/failed rows are unconstrained
  // so historical attempts can accumulate for audit.
  activeUnique: uniqueIndex("explanations_active_unique")
    .on(table.targetType, table.targetId, table.sourceHash)
    .where(sql`status IN ('ready', 'regenerating')`),
}));

export const insertExplanationSchema = createInsertSchema(explanations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type Explanation = typeof explanations.$inferSelect;
export type InsertExplanation = z.infer<typeof insertExplanationSchema>;
export type ExplanationVisibility = "internal" | "public";
export type ExplanationStatus = "regenerating" | "ready" | "failed" | "stale";
export type ExplanationTargetType = "session" | "system";

// ─────────────────────────────────────────────────────────────────────────
// Task #1026 — Runtime Attribution Audit (diagnostic-only).
//
// One row per finalized session captures end-to-end attribution data so
// the next optimization can target the real bottleneck. Writes are gated
// by `RUNTIME_ATTRIBUTION_ENABLED`; the table may simply be empty when
// the flag is off. The recorder enforces "observation only": nothing in
// this row may influence Governor routing, retries, validation, cache
// behavior, publication gating, or output assembly.
// ─────────────────────────────────────────────────────────────────────────
export const runtimeAttributionRecords = pgTable("runtime_attribution_records", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  governorTier: text("governor_tier").notNull(),
  // Pre-runtime evidence used for the tier decision (input length,
  // detected scope flags, ambiguity score, expected route phase count,
  // per-signal heuristic breakdown, answerability band). Computed at
  // tier-selection time and never retro-justified.
  tierEvidence: jsonb("tier_evidence").notNull(),
  // Boolean derived from `tierEvidence` only when `governorTier === "HIGH"`.
  // null for LOW/MEDIUM rows.
  justifiedHigh: boolean("justified_high"),
  justifiedHighRationale: text("justified_high_rationale"),
  // Per-phase sub-records: array of
  //   { phaseId, durationMs, retries, retryReasons[],
  //     continuations, continuationReasons[], validatorFailures,
  //     failingValidators[], lockWaitMs }
  perPhase: jsonb("per_phase").notNull(),
  // Cache hit/miss aggregates:
  //   { phaseReuse: { hits, misses, invalidationReasons{} },
  //     synthesisCorrection: { hits, misses, hitRate } }
  cacheStats: jsonb("cache_stats").notNull(),
  // Total run wall-clock from first phase start through finalization.
  totalDurationMs: integer("total_duration_ms").notNull(),
  totalLockWaitMs: integer("total_lock_wait_ms").notNull().default(0),
  totalRetries: integer("total_retries").notNull().default(0),
  totalContinuations: integer("total_continuations").notNull().default(0),
  totalValidatorFailures: integer("total_validator_failures").notNull().default(0),
  // Schema/version tag so downstream tooling can detect a record-shape
  // change without bumping the table.
  schemaVersion: integer("schema_version").notNull().default(1),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionIdx: index("runtime_attribution_session_idx").on(table.sessionId),
  createdAtIdx: index("runtime_attribution_created_at_idx").on(table.createdAt),
}));

export const insertRuntimeAttributionRecordSchema = createInsertSchema(runtimeAttributionRecords).omit({
  id: true,
  createdAt: true,
});

export type RuntimeAttributionRecord = typeof runtimeAttributionRecords.$inferSelect;
export type InsertRuntimeAttributionRecord = z.infer<typeof insertRuntimeAttributionRecordSchema>;

// ─────────────────────────────────────────────────────────────────────────
// Task #1103 — Synthesis attempts lease + heartbeat ledger.
//
// Production run #93 hung on Step 7/7 synthesis after logging
// `[SYNTHESIS] Step 1/5: Primary synthesis...` with no SUCCESS/FAILED
// follow-up. The legacy heartbeat (`updated_at` + 60s synthesis_heartbeat
// audit logs) kept the ghost watchdog away even when the underlying
// provider call was wedged, because the heartbeat fired purely on a
// wall-clock interval rather than evidence of forward progress on the
// active rung.
//
// This table makes each ladder rung a first-class lease:
//   * one row per rung attempt (primary | primary_retry | reduced |
//     fallback | failsafe)
//   * `lastHeartbeatAt` is bumped from inside the rung's executing
//     promise — silence here means the rung itself is wedged
//   * the watchdog reaps any row whose `status='running'` AND
//     `now - lastHeartbeatAt > expectedTimeoutMs + graceMs`,
//     emitting `synthesis_stalled_no_heartbeat` and aborting the rung
// ─────────────────────────────────────────────────────────────────────────
export const synthesisAttempts = pgTable("synthesis_attempts", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  // Random uuid that the synthesizer also passes to AbortController so
  // the watchdog can correlate a stalled DB row with the runtime task.
  attemptId: text("attempt_id").notNull(),
  // Which rung of the recovery ladder this attempt represents.
  // Values: "primary" | "primary_retry" | "reduced" | "fallback" | "failsafe"
  ladderStep: text("ladder_step").notNull(),
  // Wall-clock budget the rung was launched with. The watchdog uses
  // (expectedTimeoutMs + graceMs) before declaring a stall — never less.
  expectedTimeoutMs: integer("expected_timeout_ms").notNull(),
  // Status values: "running" | "succeeded" | "failed" | "stalled" | "aborted"
  status: text("status").notNull().default("running"),
  // Provider receipt id captured on success so the audit trail can
  // re-link this row to the upstream OpenAI/Anthropic request log.
  providerCallId: text("provider_call_id"),
  // Set on failure/abort/stall — short reason code + optional message.
  abortReason: text("abort_reason"),
  startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  // Bumped from inside the rung; this is THE signal the watchdog reads.
  lastHeartbeatAt: timestamp("last_heartbeat_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  // Set exactly once when status leaves "running".
  completedAt: timestamp("completed_at"),
}, (table) => ({
  sessionStatusIdx: index("synthesis_attempts_session_status_idx").on(table.sessionId, table.status),
  heartbeatIdx: index("synthesis_attempts_heartbeat_idx").on(table.lastHeartbeatAt),
  attemptIdIdx: index("synthesis_attempts_attempt_id_idx").on(table.attemptId),
}));

export const insertSynthesisAttemptSchema = createInsertSchema(synthesisAttempts).omit({
  id: true,
  startedAt: true,
  lastHeartbeatAt: true,
  completedAt: true,
});

export type SynthesisAttempt = typeof synthesisAttempts.$inferSelect;
export type InsertSynthesisAttempt = z.infer<typeof insertSynthesisAttemptSchema>;

export const sourceDocuments = pgTable("source_documents", {
  id: serial("id").primaryKey(),
  userSessionId: integer("user_session_id").references(() => userSessions.id),
  sessionId: integer("session_id").references(() => sessions.id),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull().default("application/pdf"),
  extractedText: text("extracted_text").notNull(),
  charCount: integer("char_count").notNull(),
  // Task #1311 (rev2): server-side context budgeting — was this document truncated before storage?
  wasTruncated: boolean("was_truncated").notNull().default(false),
  uploadedAt: timestamp("uploaded_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  // Task #1325C — Attachment Storage & Provenance Layer
  // provenanceHash: SHA-256 of the original extracted text (before truncation), 64 hex chars
  provenanceHash: text("provenance_hash"),
  // extractionMethod: which library performed text extraction
  // values: 'pdf-parse' | 'mammoth' | 'plaintext'
  extractionMethod: text("extraction_method"),
  // originalCharCount: character count of extracted text BEFORE any server-side truncation
  originalCharCount: integer("original_char_count"),
  // storedCharCount: character count as actually stored (post-truncation)
  storedCharCount: integer("stored_char_count"),
  // byteRangeStart / byteRangeEnd: reserved for future chunk reference (task #1325D)
  byteRangeStart: integer("byte_range_start"),
  byteRangeEnd: integer("byte_range_end"),
  // chunkCount: number of chunks produced; populated atomically by task #1325D; 0 until then
  chunkCount: integer("chunk_count").notNull().default(0),
  // ingestionStatus: lifecycle state — 'pending' on upload, 'chunked' after #1325D, 'failed' on error
  ingestionStatus: text("ingestion_status").notNull().default("pending"),
});

export const EXTRACTION_METHODS = ["pdf-parse", "mammoth", "plaintext"] as const;
export type ExtractionMethod = typeof EXTRACTION_METHODS[number];

export const INGESTION_STATUSES = ["pending", "chunked", "failed"] as const;
export type IngestionStatus = typeof INGESTION_STATUSES[number];

export const insertSourceDocumentSchema = createInsertSchema(sourceDocuments).omit({
  id: true,
  uploadedAt: true,
  chunkCount: true,
}).extend({
  extractionMethod: z.enum(EXTRACTION_METHODS).optional(),
  ingestionStatus: z.enum(INGESTION_STATUSES).optional().default("pending"),
});
export type InsertSourceDocument = z.infer<typeof insertSourceDocumentSchema>;
export type SourceDocument = typeof sourceDocuments.$inferSelect;

// Task #1325D — Deterministic Chunking & Ingestion Audit Logs
// Each row is one deterministic chunk of a source_documents record.
// Chunks are created immediately after text extraction and stored with full provenance.
export const documentChunks = pgTable("document_chunks", {
  id: serial("id").primaryKey(),
  sourceDocumentId: integer("source_document_id").references(() => sourceDocuments.id).notNull(),
  chunkIndex: integer("chunk_index").notNull(),
  content: text("content").notNull(),
  charCount: integer("char_count").notNull(),
  byteRangeStart: integer("byte_range_start").notNull(),
  byteRangeEnd: integer("byte_range_end").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  // Unique constraint prevents duplicate chunk rows on retries.
  sourceChunkUnique: uniqueIndex("document_chunks_source_chunk_unique").on(table.sourceDocumentId, table.chunkIndex),
}));

export const insertDocumentChunkSchema = createInsertSchema(documentChunks).omit({
  id: true,
  createdAt: true,
});
export type InsertDocumentChunk = z.infer<typeof insertDocumentChunkSchema>;
export type DocumentChunk = typeof documentChunks.$inferSelect;

// Patent Change Log — tracks code/system changes that may affect patent claims
export const patentChangeLogs = pgTable("patent_change_logs", {
  id: serial("id").primaryKey(),
  loggedAt: timestamp("logged_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  changeDescription: text("change_description").notNull(),
  systemComponents: text("system_components").array().notNull().default(sql`'{}'::text[]`),
  impactLevel: text("impact_level").notNull().default("low"),
  affectedClaims: text("affected_claims"),
  notes: text("notes"),
  loggedBy: text("logged_by").notNull().default("admin"),
  reviewed: boolean("reviewed").notNull().default(false),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"),
  commitRef: text("commit_ref"),
});

export const PATENT_IMPACT_LEVELS = ["none", "low", "moderate", "high", "critical"] as const;
export type PatentImpactLevel = typeof PATENT_IMPACT_LEVELS[number];

export const PATENT_SYSTEM_COMPONENTS = [
  "runtime-engine",
  "phase-routing",
  "synthesis",
  "validation",
  "proof-chain",
  "certification",
  "constraint-engine",
  "decision-state",
  "evidence-layer",
  "cognitive-modeling",
  "api",
  "other",
] as const;
export type PatentSystemComponent = typeof PATENT_SYSTEM_COMPONENTS[number];

export const insertPatentChangeLogSchema = createInsertSchema(patentChangeLogs).omit({
  id: true,
  loggedAt: true,
  reviewed: true,
  reviewedAt: true,
  reviewedBy: true,
}).extend({
  impactLevel: z.enum(PATENT_IMPACT_LEVELS).default("low"),
  systemComponents: z.array(z.string()).default([]),
});
export type InsertPatentChangeLog = z.infer<typeof insertPatentChangeLogSchema>;
export type PatentChangeLog = typeof patentChangeLogs.$inferSelect;

// Task #1519 — Resolver counter persistence.
// A single-row accumulator table that holds the all-time resolver counters
// accumulated from all previous process lifetimes.  On startup the row is
// loaded as the historical baseline; on periodic flush and graceful shutdown
// the running totals (baseline + in-process delta) are written back.
export const resolverAccumulatedCounters = pgTable("resolver_accumulated_counters", {
  id: integer("id").primaryKey().default(1),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  counters: jsonb("counters").notNull(),
});
export type ResolverAccumulatedCounters = typeof resolverAccumulatedCounters.$inferSelect;

// ─────────────────────────────────────────────────────────────────────────────
// Task #1527 — NDA Enforcement & Acceptance Audit System
// ─────────────────────────────────────────────────────────────────────────────

// Top-level agreement metadata. An agreement is the logical NDA entity;
// all actual text lives in versioned nda_versions rows.
export const ndaAgreements = pgTable("nda_agreements", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export type NdaAgreement = typeof ndaAgreements.$inferSelect;
export const insertNdaAgreementSchema = createInsertSchema(ndaAgreements).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertNdaAgreement = z.infer<typeof insertNdaAgreementSchema>;

// Immutable versioned snapshots of agreement text.
// Once acceptance records exist against a version, its text is locked.
// Admins may revoke a version (preventing future use) but never edit its text.
export const ndaVersions = pgTable("nda_versions", {
  id: serial("id").primaryKey(),
  agreementId: integer("agreement_id").notNull().references(() => ndaAgreements.id),
  versionNumber: integer("version_number").notNull().default(1),
  contentText: text("content_text").notNull(),
  // SHA-256 of the UTF-8 content_text — computed at insert time, verified on read.
  contentHash: text("content_hash").notNull(),
  // Effective date the version became active.
  effectiveDate: timestamp("effective_date").default(sql`CURRENT_TIMESTAMP`).notNull(),
  // When true this version cannot be attached to new invites and
  // will not be served for new acceptances. Prior acceptances remain valid.
  isRevoked: boolean("is_revoked").notNull().default(false),
  revokedAt: timestamp("revoked_at"),
  revokedReason: text("revoked_reason"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export type NdaVersion = typeof ndaVersions.$inferSelect;
export const insertNdaVersionSchema = createInsertSchema(ndaVersions).omit({ id: true, createdAt: true, isRevoked: true, revokedAt: true, revokedReason: true });
export type InsertNdaVersion = z.infer<typeof insertNdaVersionSchema>;

// Immutable acceptance event log. No row in this table may ever be updated
// or deleted — they are the evidentiary record. Soft-delete is not permitted.
export const ndaAcceptanceEvents = pgTable("nda_acceptance_events", {
  id: serial("id").primaryKey(),
  // Stable UUID for this acceptance event — referenced in legal artifacts.
  acceptanceEventId: text("acceptance_event_id").notNull().unique(),
  ndaVersionId: integer("nda_version_id").notNull().references(() => ndaVersions.id),
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id),
  // The user_sessions row associated with this acceptance.
  userSessionId: integer("user_session_id").references(() => userSessions.id),
  // Session created after acceptance (may be null if session not yet started).
  sessionId: integer("session_id").references(() => sessions.id),
  // Cryptographic fields — all computed server-side at acceptance time.
  // agreementHash: SHA-256 of the NDA version's content_text (mirrors ndaVersions.contentHash).
  agreementHash: text("agreement_hash").notNull(),
  // snapshotHash: SHA-256 of the full rendered text as served (may include header/footer markup).
  snapshotHash: text("snapshot_hash").notNull(),
  // acceptanceHash: SHA-256 of (acceptanceEventId + agreementHash + acceptedAt ISO string).
  acceptanceHash: text("acceptance_hash").notNull(),
  // integrityHash: HMAC-SHA-256(acceptanceHash, agreementHash) — tamper-evidence seal.
  integrityHash: text("integrity_hash").notNull(),
  // Metadata captured at acceptance time.
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  acceptedAt: timestamp("accepted_at").notNull(),
  // Confirmation string entered by user — e.g. "I AGREE".
  confirmationText: text("confirmation_text"),
  // Access tier granted at acceptance (mirrors ndaAccessTier on the invite code).
  accessTierGranted: text("access_tier_granted"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export type NdaAcceptanceEvent = typeof ndaAcceptanceEvents.$inferSelect;
export const insertNdaAcceptanceEventSchema = createInsertSchema(ndaAcceptanceEvents).omit({ id: true, createdAt: true });
export type InsertNdaAcceptanceEvent = z.infer<typeof insertNdaAcceptanceEventSchema>;

// Task #1738 — Decision Guidance side-table.
// Nullable guidance fields generated by the guidance engine after a session
// reaches a terminal state (certified / advisory / withheld-soft). NULL on
// withheld-serious results and on sessions that predate this feature.
export const sessionGuidance = pgTable("session_guidance", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull().unique(),
  guidanceWhatMattersMost: text("guidance_what_matters_most"),
  guidancePrimaryTradeoff: text("guidance_primary_tradeoff"),
  guidanceFactsVsAssumptions: jsonb("guidance_facts_vs_assumptions").$type<{ facts: string[]; assumptions: string[] }>(),
  guidanceWhatWouldChangeThis: jsonb("guidance_what_would_change_this").$type<string[]>(),
  guidanceIfYouDoNothing: text("guidance_if_you_do_nothing"),
  guidanceSupports: text("guidance_supports"),
  generatedAt: timestamp("generated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  generationError: text("generation_error"),
});
export const insertSessionGuidanceSchema = createInsertSchema(sessionGuidance).omit({ id: true, generatedAt: true });
export type SessionGuidance = typeof sessionGuidance.$inferSelect;
export type InsertSessionGuidance = z.infer<typeof insertSessionGuidanceSchema>;

export interface PendingOrderPayload {
  tier: string;
  credits: number;
  price: string;
  inviteCodeId: number;
  accountId?: number | null;
  createdAt: number;
  isSubscription?: boolean;
  orgId?: number;
  planSlug?: string;
}

export const pendingPaymentOrders = pgTable("pending_payment_orders", {
  id: text("id").primaryKey(),
  payload: jsonb("payload").$type<PendingOrderPayload>().notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export type PendingPaymentOrder = typeof pendingPaymentOrders.$inferSelect;

// ── Psych Hypothesis Model ────────────────────────────────────────────────
//
// Replaces the flat recurring_structure psych assertions in adaptive_memory_entries.
// Each row represents a durable psychological hypothesis for a registered account
// (NULL accountId = guest; guests never get durable cross-session hypotheses).
// Unique per (accountId, familyKey). Version increments on every upsert write
// for optimistic-lock detection. Status is text + CHECK — never a PG enum.

export interface PsychConfidenceFactors {
  supportingSessions: number;
  contradictingSessions: number;
  recencyWeight: number;
  // Concrete formula: (phases agreeing on this familyKey) / (total psych phases run in session).
  // null when only one psych phase produced an inference for this familyKey.
  crossPhaseAgreement: number | null;
  lastAdjustmentReason: string;
}

// Stable domain taxonomy — never free-form. New domains require a migration.
export type PsychDomainFamily =
  | "relationship"
  | "identity"
  | "grief"
  | "career"
  | "ethics"
  | "self_worth"
  | "conflict";

// Status lifecycle: candidate → corroborated | contradicted | retired
// Transitions driven by corroboration evaluation in psych-hypothesis-engine.ts.
export type PsychHypothesisStatus = "candidate" | "corroborated" | "contradicted" | "retired";

export const psychHypotheses = pgTable("psych_hypotheses", {
  id: serial("id").primaryKey(),
  // Only registered users (non-null accountId) get durable cross-session hypotheses.
  // GUEST_HYPOTHESIS_POLICY: guest sessions (null accountId) must never write to this table.
  accountId: integer("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  familyKey: text("family_key").notNull(),
  hypothesisText: text("hypothesis_text").notNull(),
  confidence: real("confidence").notNull().default(0.5),
  confidenceFactors: jsonb("confidence_factors").$type<PsychConfidenceFactors>().notNull(),
  status: text("status").notNull().default("candidate"),
  supportingEvidence: text("supporting_evidence").array().notNull().default(sql`'{}'::text[]`),
  contradictingEvidence: text("contradicting_evidence").array().notNull().default(sql`'{}'::text[]`),
  domainFamily: text("domain_family").notNull(),
  sourcePhase: text("source_phase").notNull(),
  // Decay rate per 30-day cycle — applied lazily on read, not written on every finalization.
  decayRate: real("decay_rate").notNull().default(0.04),
  // Optimistic-locking version number: incremented on every write.
  // Callers that detect a version mismatch must retry their read-modify-write cycle.
  version: integer("version").notNull().default(1),
  // Updated only when the relevant domain is actually exercised by a new session.
  lastExercisedAt: timestamp("last_exercised_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  accountFamilyUnique: uniqueIndex("psych_hypotheses_account_family_unique").on(table.accountId, table.familyKey),
  statusCheck: check("psych_hypotheses_status_check", sql`status IN ('candidate', 'corroborated', 'contradicted', 'retired')`),
}));

export const insertPsychHypothesisSchema = createInsertSchema(psychHypotheses).omit({ id: true, createdAt: true, updatedAt: true });
export type PsychHypothesis = typeof psychHypotheses.$inferSelect;
export type InsertPsychHypothesis = z.infer<typeof insertPsychHypothesisSchema>;

// Access tier vocabulary — controls what the user may do after acceptance.
// Values are checked server-side; the schema stores the tier as a text column.
export const NDA_ACCESS_TIERS = [
  "public",           // Marketing only — no protocol access
  "nda_demo",         // Limited runs, no uploads
  "pilot",            // Real uploads, standard run limits
  "strategic",        // Expanded access (more runs, admin-visible sessions)
  "acquisition_dd",   // Full controlled review — all features enabled
] as const;
export type NdaAccessTier = typeof NDA_ACCESS_TIERS[number];

// ── System Alerts (Model Staleness Monitor) ───────────────────────────────
//
// One active alert per provider at a time. A new detection dismisses (via
// dismissedAt update) any prior active alert for that provider before
// inserting the fresh one. Dismissed alerts are retained for audit history.

// ── Benchmark Governance Portal ───────────────────────────────────────────────
//
// Each row is an admin-published snapshot of a governance metric.
// Multiple rows per metricName = historical trend data for sparklines.
// Published manually by admin — never auto-published.

export const benchmarkPublications = pgTable("benchmark_publications", {
  id: serial("id").primaryKey(),
  metricName: text("metric_name").notNull(),
  score: real("score").notNull(),
  runDate: timestamp("run_date").notNull(),
  benchmarkVersion: text("benchmark_version").notNull().default("1.0"),
  methodologySummary: text("methodology_summary").notNull(),
  sourceRunId: integer("source_run_id"),
  publisherNote: text("publisher_note"),
  publishedAt: timestamp("published_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBenchmarkPublicationSchema = createInsertSchema(benchmarkPublications).omit({ id: true, publishedAt: true });
export type BenchmarkPublication = typeof benchmarkPublications.$inferSelect;
export type InsertBenchmarkPublication = z.infer<typeof insertBenchmarkPublicationSchema>;

// ── System Alerts (Model Staleness Monitor) ───────────────────────────────
//
// One active alert per provider at a time. A new detection dismisses (via
// dismissedAt update) any prior active alert for that provider before
// inserting the fresh one. Dismissed alerts are retained for audit history.

export const systemAlerts = pgTable("system_alerts", {
  id: serial("id").primaryKey(),
  alertType: text("alert_type").notNull().default("model_staleness"),
  provider: text("provider").notNull(),
  currentModel: text("current_model").notNull(),
  detectedModel: text("detected_model").notNull(),
  detectedAt: timestamp("detected_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  dismissedAt: timestamp("dismissed_at"),
  lastCheckedAt: timestamp("last_checked_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  checkStatus: text("check_status").notNull().default("update_available"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertSystemAlertSchema = createInsertSchema(systemAlerts).omit({ id: true, createdAt: true });
export type SystemAlert = typeof systemAlerts.$inferSelect;
export type InsertSystemAlert = z.infer<typeof insertSystemAlertSchema>;

// ── Post-Deploy Benchmark Runs ────────────────────────────────────────────────
//
// Stores results of the 15-fixture smoke test that fires automatically after
// every successful production deployment. Tagged by commit SHA so results are
// attributable to specific deploys and idempotent re-deploys skip an already-
// passing run for the same SHA.

export interface PostDeployFixtureResult {
  fixtureId: number;
  prompt: string;
  sessionId: number | null;
  status: "pass" | "fail" | "error";
  publicationState: string | null;
  releaseStatus: string | null;
  durationMs: number;
  errorMessage?: string;
}

export const postDeployBenchmarkRuns = pgTable("post_deploy_benchmark_runs", {
  id: serial("id").primaryKey(),
  commitSha: text("commit_sha").notNull(),
  triggeredAt: timestamp("triggered_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  completedAt: timestamp("completed_at"),
  status: text("status").notNull().default("running"),
  targetUrl: text("target_url").notNull(),
  totalFixtures: integer("total_fixtures").notNull().default(0),
  passedFixtures: integer("passed_fixtures").notNull().default(0),
  failedFixtures: integer("failed_fixtures").notNull().default(0),
  certificationRate: numeric("certification_rate", { precision: 5, scale: 2 }),
  fixtureResults: jsonb("fixture_results").$type<PostDeployFixtureResult[]>(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertPostDeployBenchmarkRunSchema = createInsertSchema(postDeployBenchmarkRuns).omit({ id: true, createdAt: true });
export type PostDeployBenchmarkRun = typeof postDeployBenchmarkRuns.$inferSelect;
export type InsertPostDeployBenchmarkRun = z.infer<typeof insertPostDeployBenchmarkRunSchema>;

// ── Shareable Certified Records ───────────────────────────────────────────────
//
// A persisted, HMAC-signed snapshot of a completed session's certification
// state. Recipients can verify the record's integrity without a RESONANCE
// account by re-computing the HMAC from the canonical payload fields and
// comparing to the stored signature.
//
// canonicalPayload holds: sessionId, recordId, publicationState,
//   certificationTimestamp, outputSnippet, proofRootHash, verificationId.
// These fields are the inputs to the HMAC; any tampering is detectable.

export const sharedRecords = pgTable("shared_records", {
  id: serial("id").primaryKey(),
  recordId: text("record_id").notNull().unique(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  publicationState: text("publication_state").notNull(),
  certificationTimestamp: timestamp("certification_timestamp").notNull(),
  hmac: text("hmac").notNull(),
  canonicalPayload: jsonb("canonical_payload").notNull(),
  proofRootHash: text("proof_root_hash"),
  verificationUrl: text("verification_url").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionIdIdx: index("idx_shared_records_session_id").on(table.sessionId),
}));

export const insertSharedRecordSchema = createInsertSchema(sharedRecords).omit({ id: true, createdAt: true });
export type SharedRecord = typeof sharedRecords.$inferSelect;
export type InsertSharedRecord = z.infer<typeof insertSharedRecordSchema>;

// ── Task #2226: per-session locked receipt ──────────────────────────────────
// Exactly one immutable row per session, written once at finalization. Captures
// the observable guarantees (label/confidence/model-provider/reuse/document/
// truncation/recovery) that were actually produced by runtime work, so a
// downstream reader can prove them WITHOUT recomputing or synthesizing anything.
// Locked by (a) UNIQUE(session_id) + ON CONFLICT DO NOTHING on write and
// (b) the deliberate absence of any update path. Fields are null (never
// fabricated) when the underlying signal was not produced by this session.
// No raw prompt text, no full model output, no PII, no secrets are stored here.
export interface SessionReceiptDetail {
  /** Every quality/safety gate whose outcome is persisted, with the action taken. */
  qualityChecks: Array<{
    name: string;
    status: "pass" | "fail" | "degraded" | "provisional" | "unknown";
    action: string | null;
  }>;
  /** Reuse-vs-fresh and provenance per executed phase. */
  perPhase: Array<{
    phaseId: string;
    status: string;
    executionMode: string | null;
    reused: boolean | null;
    providerUsed: string | null;
    model: string | null;
    provider: string | null;
    proofVersion: number | null;
    hasStepHash: boolean;
    hasInputHash: boolean;
    hasOutputHash: boolean;
  }>;
  /** Terminal/advisory warnings recorded for the session. */
  warnings: string[];
  /** Document ingestion reachability per attachment, if any were processed. */
  documentIngestion: Array<{
    chunkCount: number | null;
    totalChunksIfUnlimited: number | null;
    wasTruncated: boolean | null;
    failed: boolean;
  }>;
  /** Resolved actual model/provider for the answer, with provenance of the source. */
  modelProvider: {
    model: string | null;
    provider: string | null;
    source:
      | "audit_success"
      | "phase_execution_fallback"
      | "session_provider_fallback"
      | "unknown";
  };
  /** Free-form provenance notes (e.g. why a field is null). Never contains user content. */
  notes: string[];
}

export const sessionReceipts = pgTable("session_receipts", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id")
    .references(() => sessions.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  // Label / publication outcome the user received
  publicationState: text("publication_state"),
  terminalClass: text("terminal_class"),
  deliveryState: text("delivery_state"),
  // Resolved confidence and whether it changed the outcome
  confidenceTier: text("confidence_tier"),
  coherenceScore: real("coherence_score"),
  confidencePosture: text("confidence_posture"),
  confidenceChangedOutcome: boolean("confidence_changed_outcome"),
  withholdReasonCode: text("withhold_reason_code"),
  // Actual model/provider that produced the answer (after failover/escalation)
  actualModel: text("actual_model"),
  actualProvider: text("actual_provider"),
  modelProviderSource: text("model_provider_source"),
  // Answer characteristics
  wasTruncated: boolean("was_truncated"),
  // Uploaded-document reachability
  documentReachableRatio: real("document_reachable_ratio"),
  chunkingFailed: boolean("chunking_failed"),
  // Recovery provenance — distinguishes watchdog/sweeper salvage from original worker
  recovered: boolean("recovered").notNull().default(false),
  recoveredBy: text("recovered_by"),
  // Proof anchors captured from stored phase data (never synthesized)
  proofRootHash: text("proof_root_hash"),
  proofVersion: integer("proof_version"),
  // Structured detail (per-check, per-phase, ingestion, provenance)
  detail: jsonb("detail").$type<SessionReceiptDetail>().notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionIdIdx: index("idx_session_receipts_session_id").on(table.sessionId),
}));

export const insertSessionReceiptSchema = createInsertSchema(sessionReceipts).omit({ id: true, createdAt: true });
export type SessionReceipt = typeof sessionReceipts.$inferSelect;
export type InsertSessionReceipt = z.infer<typeof insertSessionReceiptSchema>;

// Task #2359: Idempotent prerequisite proxy table.
// Records a phase_skipped_pre_governor proxy emitted during each hard-restart
// reroute. The DB-level UNIQUE constraint on
// (session_id, action, route_execution_generation, prerequisite_phase_id)
// makes ensurePhasePrerequisiteProxy idempotent — ON CONFLICT DO NOTHING
// means duplicate emissions are silently swallowed.
// executionCredit / coverageCredit / certificationCredit are always FALSE:
// the original phase never completed verified work, so no trust signals propagate.
export const phasePrerequisiteProxies = pgTable("phase_prerequisite_proxies", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  action: text("action").notNull().default("phase_skipped_pre_governor"),
  routeExecutionGeneration: integer("route_execution_generation").notNull(),
  prerequisitePhaseId: text("prerequisite_phase_id").notNull(),
  substitutePhase: text("substitute_phase"),
  executionCredit: boolean("execution_credit").notNull().default(false),
  coverageCredit: boolean("coverage_credit").notNull().default(false),
  certificationCredit: boolean("certification_credit").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionIdx: index("idx_phase_prerequisite_proxies_session").on(table.sessionId),
}));

export const insertPhasePrerequisiteProxySchema = createInsertSchema(phasePrerequisiteProxies).omit({ id: true, createdAt: true });
export type PhasePrerequisiteProxy = typeof phasePrerequisiteProxies.$inferSelect;
export type InsertPhasePrerequisiteProxy = z.infer<typeof insertPhasePrerequisiteProxySchema>;

// Task #2392: Durable publication record.
// Replaces the in-memory Map in server/lib/runtime/publication.ts with a
// DB-backed table so publication records survive process restarts and can be
// queried for audit and provenance purposes.
//
// UNIQUENESS GUARANTEES (enforced by migration 0093):
//   1. pub_records_session_version_unique — UNIQUE (session_id, publication_version).
//      Prevents duplicate version numbers per session.
//   2. pub_records_one_active_per_session — partial unique index on session_id
//      WHERE is_active = TRUE.  Only one active publication per session at a time.
//
// Mapping to SessionPublication fields:
//   publication_id         → SessionPublication.publicationId
//   selected_artifact_id   → SessionPublication.answerId
//   rendered_body          → SessionPublication.content / benchmarkPayload
//   publication_transforms → SessionPublication.provenance (stored as JSONB)
//   published_at           → SessionPublication.deliveredAt
export const publicationRecords = pgTable("publication_records", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id, { onDelete: "cascade" }).notNull(),
  publicationId: text("publication_id").notNull(),
  selectedArtifactId: text("selected_artifact_id"),
  internalBodyHash: text("internal_body_hash"),
  renderedBody: text("rendered_body").notNull(),
  renderedBodyHash: text("rendered_body_hash"),
  publicationTransforms: jsonb("publication_transforms").$type<Record<string, unknown>>(),
  publicationState: text("publication_state"),
  publishedAt: timestamp("published_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  publicationVersion: integer("publication_version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  sessionVersionUnique: uniqueIndex("pub_records_session_version_unique").on(table.sessionId, table.publicationVersion),
  sessionIdIdx: index("idx_publication_records_session_id").on(table.sessionId),
}));

export const insertPublicationRecordSchema = createInsertSchema(publicationRecords).omit({ id: true, createdAt: true });
export type PublicationRecord = typeof publicationRecords.$inferSelect;
export type InsertPublicationRecord = z.infer<typeof insertPublicationRecordSchema>;

export interface PhaseDispositionDetails extends Record<string, unknown> {
  cognitiveAssessment?: PhaseDispositionCognitiveAssessment;
}

export type PhaseDispositionCognitiveAssessment =
  | { status: "available"; dimensions: PhaseDispositionCognitiveDimension[] }
  | { status: "unavailable"; reasonCode: string; dimensions: never[] };
