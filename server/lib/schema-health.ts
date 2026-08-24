import { db } from "../db";
import { sql } from "drizzle-orm";
import * as fs from "fs";
import * as path from "path";

interface ColumnCheck {
  table: string;
  column: string;
}

interface MigrationHealthResult {
  journalEntries: number;
  sqlFiles: number;
  missingFromJournal: string[];
  missingFromDisk: string[];
  healthy: boolean;
}

interface FKCascadeCheck {
  constraintName: string;
  table: string;
  referencedTable: string;
}

interface IndexCheck {
  indexName: string;
  table: string;
}

interface ConstraintCheck {
  constraintName: string;
  table: string;
}

interface SchemaHealthResult {
  valid: boolean;
  missingTables: string[];
  missingColumns: { table: string; column: string }[];
  missingFKCascades: FKCascadeCheck[];
  missingIndexes: IndexCheck[];
  missingOrUnvalidatedConstraints: ConstraintCheck[];
  migrationHealth: MigrationHealthResult;
  checkedAt: string;
}

// ─── Task #1823A Part 4 — Expanded required-table inventory ──────────────────
// Source of truth: every pgTable() declaration in shared/schema.ts.
// Organized by subsystem to make gaps visible on audit.
const REQUIRED_TABLES = [
  // Core protocol
  "protocols",
  "sessions",
  "phase_executions",
  "audit_logs",
  "feedback",
  // Identity & access
  "accounts",
  "user_sessions",
  "user_profiles",
  "ip_bans",
  "invite_codes",
  "personalized_invites",
  "admin_auth_attempts",
  "access_requests",
  // Settings & config
  "app_settings",
  "log_sessions",
  // Assets & output
  "symbol_extractions",
  "generated_assets",
  "output_bundles",
  // Emergent function detection
  "emergent_functions",
  "emergent_stress_runs",
  // Intelligence & profiling
  "ip_intelligence",
  "user_memory_profiles",
  "memory_entries",
  // Billing & organizations
  "billing_organizations",
  "billing_api_keys",
  "protocol_tiers",
  "credit_packs",
  "billing_events",
  "credits_ledger",
  "organizations",
  "api_keys",
  "entitlements",
  "subscription_plans",
  "pending_payment_orders",
  // PayPal
  "paypal_customers",
  "paypal_webhook_events",
  "paypal_capture_attempts",
  // Parse runs
  "parse_runs",
  "parse_phase_events",
  "api_access_requests",
  // Executive summaries & conversations
  "executive_summaries",
  "conversations",
  "messages",
  // Behavioral patterns
  "cross_run_patterns",
  "behavioral_events",
  "behavioral_resonance_scores",
  "behavioral_pattern_archive",
  "resonance_patterns",
  "pattern_evolution_log",
  // Evidence & credibility
  "evidence_items",
  "evidence_objects",
  "evidence_claims",
  "credibility_dimension_scores",
  "evidence_conflicts",
  // Claim object pipeline (Task #2348: trustworthiness summary)
  "claim_objects",
  "credibility_scores",
  "reasoning_weights",
  // Research
  "research_citations",
  // System evolution
  "auto_benchmark_cases",
  "anomaly_cluster_staging",
  "anomaly_clusters",
  "session_replay",
  // Benchmark infrastructure
  "benchmark_families",
  "regression_benchmark_runs",
  "benchmark_case_results",
  // Evaluation
  "evaluation_sets",
  "evaluation_responses",
  // Documents
  "document_chunks",
  // Shareable certified records (migration 0082)
  "shared_records",
  // Governance Portal
  "benchmark_publications",
  // Per-session locked receipt (Task #2226, migration 0087)
  "session_receipts",
  // Task #2359: Idempotent proxy table (migration 0092)
  "phase_prerequisite_proxies",
  // Task #2392: Durable publication record (migration 0093)
  "publication_records",
  // P0 plan-scoped phase settlement + immutable recovery input.
  "phase_dispositions",
  "semantic_repair_attempts",
  "session_inputs",
  "public_run_debits",
];

// ─── Critical columns whose absence would break core runtime paths ─────────
const REQUIRED_COLUMNS: ColumnCheck[] = [
  // Public-review privacy boundary (migration 0105)
  { table: "feedback", column: "publication_status" },
  { table: "feedback", column: "moderated_at" },
  // Phase-aware display (Task #882)
  { table: "sessions", column: "display_mode" },
  { table: "sessions", column: "internal_execution_depth" },
  { table: "sessions", column: "rendered_compression_level" },
  { table: "sessions", column: "has_expandable_deep_view" },
  { table: "sessions", column: "decisive_reasoning_elements" },
  { table: "sessions", column: "compression_integrity_pass" },
  // User session memory
  { table: "user_sessions", column: "memory_enabled" },
  { table: "user_sessions", column: "display_mode_preference" },
  { table: "user_sessions", column: "reserved_run_balance" },
  { table: "user_sessions", column: "active_run_claim_id" },
  { table: "sessions", column: "public_run_claim_id" },
  { table: "public_run_debits", column: "claim_id" },
  { table: "public_run_debits", column: "user_session_id" },
  { table: "public_run_debits", column: "source" },
  { table: "public_run_debits", column: "account_id" },
  { table: "public_run_debits", column: "invite_code_id" },
  { table: "public_run_debits", column: "amount" },
  { table: "public_run_debits", column: "status" },
  { table: "public_run_debits", column: "session_id" },
  { table: "public_run_debits", column: "comparison_group_id" },
  { table: "public_run_debits", column: "expected_session_count" },
  { table: "public_run_debits", column: "binding_complete" },
  { table: "public_run_debits", column: "created_at" },
  { table: "public_run_debits", column: "updated_at" },
  { table: "public_run_debits", column: "claimed_at" },
  { table: "public_run_debits", column: "refunded_at" },
  { table: "public_run_debits", column: "refund_reason" },
  // Publication state columns (Task #1017)
  { table: "sessions", column: "publication_state" },
  { table: "sessions", column: "output_status" },
  { table: "sessions", column: "final_status" },
  { table: "sessions", column: "terminal_decision_id" },
  { table: "sessions", column: "terminal_decision_body_sha256" },
  { table: "sessions", column: "terminal_committed_at" },
  { table: "sessions", column: "terminal_commit_source" },
  { table: "session_inputs", column: "input_text" },
  { table: "session_inputs", column: "input_sha256" },
  { table: "session_inputs", column: "receipt_version" },
  { table: "phase_dispositions", column: "plan_id" },
  { table: "phase_dispositions", column: "plan_revision" },
  { table: "phase_dispositions", column: "route_execution_generation" },
  { table: "phase_dispositions", column: "phase_id" },
  { table: "phase_dispositions", column: "attempt_id" },
  { table: "phase_dispositions", column: "attempt_ordinal" },
  { table: "phase_dispositions", column: "disposition" },
  { table: "phase_dispositions", column: "is_canonical" },
  { table: "phase_dispositions", column: "superseded_at" },
  { table: "semantic_repair_attempts", column: "repair_attempt_id" },
  { table: "semantic_repair_attempts", column: "original_phase_output_hash" },
  { table: "semantic_repair_attempts", column: "repair_content" },
  { table: "semantic_repair_attempts", column: "repair_output_hash" },
  { table: "semantic_repair_attempts", column: "repair_proof" },
  { table: "semantic_repair_attempts", column: "validator" },
  { table: "semantic_repair_attempts", column: "provenance" },
  { table: "semantic_repair_attempts", column: "safe_metadata" },
  { table: "publication_records", column: "publication_id" },
  { table: "publication_records", column: "internal_body_hash" },
  { table: "publication_records", column: "rendered_body" },
  { table: "publication_records", column: "rendered_body_hash" },
  { table: "publication_records", column: "publication_state" },
  { table: "publication_records", column: "is_active" },
  // Benchmark diagnostic payload (Task #1823A)
  { table: "auto_benchmark_cases", column: "diagnostic_payload" },
  // Document chunks full-text search
  { table: "document_chunks", column: "content" },
  // BUG-006: Finalization claim gate columns (migration 0076)
  { table: "sessions", column: "finalization_claimed_at" },
  { table: "sessions", column: "finalization_claimed_by" },
  // BUG-008: 6 provenance fields (migration 0077)
  { table: "sessions", column: "synthesis_route" },
  { table: "sessions", column: "recommendation_direction" },
  { table: "sessions", column: "recommendation_strength" },
  { table: "sessions", column: "recommendation_position" },
  { table: "sessions", column: "advisory_recovery_triggered" },
  { table: "sessions", column: "publication_recovery_triggered" },
  // Shareable certified records org gate (migration 0080)
  { table: "organizations", column: "allow_share_certified_records" },
  // migration 0083: web evidence snapshot column (retained in DB schema)
  { table: "sessions", column: "web_evidence_snapshot" },
  // Task #2029: Email OTP step-up gate for credential-escalation ops (migration 0084)
  { table: "accounts", column: "sensitive_op_challenge" },
  { table: "accounts", column: "sensitive_op_challenge_expires" },
  // Task #2215: Additive capability composition merged document (migration 0086)
  { table: "sessions", column: "merged_capability_document" },
  // Task #2226: Per-session locked receipt (migration 0087)
  { table: "session_receipts", column: "session_id" },
  { table: "session_receipts", column: "detail" },
  { table: "session_receipts", column: "recovered" },
  { table: "session_receipts", column: "proof_root_hash" },
  // Task #2268: Per-run paid reasoning escalation opt-in (migration 0088)
  { table: "sessions", column: "reasoning_escalation_opt_in" },
  // Task #2347: Per-citation injection tracking for retrieval grounding (migration 0089)
  { table: "research_citations", column: "was_injected" },
  { table: "research_citations", column: "citation_status" },
  // Task #2359: Route execution generation fence (migration 0091)
  { table: "sessions", column: "route_execution_generation" },
  // Task #2359: Idempotent proxy table columns (migration 0092)
  { table: "phase_prerequisite_proxies", column: "session_id" },
  { table: "phase_prerequisite_proxies", column: "route_execution_generation" },
  { table: "phase_prerequisite_proxies", column: "prerequisite_phase_id" },
  // Task #2409: Billing model columns (migration 0094)
  { table: "organizations", column: "billing_mode" },
  { table: "organizations", column: "paypal_order_id" },
  { table: "organizations", column: "pass_expires_at" },
  { table: "organizations", column: "current_period_end" },
  { table: "organizations", column: "auto_overage_enabled" },
  { table: "organizations", column: "approved_vault_token" },
  // Task #2409: pass_price column (migration 0095)
  { table: "subscription_plans", column: "pass_price" },
  // Task #2410: Credit double-grant guard (migration 0097)
  { table: "organizations", column: "credits_granted_at" },
  // Task #2439: Phase attempt identity (migration 0098)
  { table: "phase_executions", column: "phase_attempt_id" },
  { table: "phase_executions", column: "execution_run_id" },
  { table: "phase_executions", column: "attempt_ordinal" },
  { table: "phase_executions", column: "superseded_by_attempt_id" },
  { table: "phase_executions", column: "terminal_attempt_status" },
  // Task #2468: Replay-safe PayPal capture (migration 0099)
  { table: "paypal_capture_attempts", column: "idempotency_key" },
  { table: "paypal_capture_attempts", column: "amount_cents" },
  { table: "paypal_capture_attempts", column: "status" },
  // P0 V1 exact billing settlement (migration 0104)
  { table: "parse_runs", column: "request_fingerprint_sha256" },
  { table: "parse_runs", column: "updated_at" },
  { table: "parse_runs", column: "dispatch_claimed_at" },
  { table: "parse_runs", column: "billing_reconcile_checked_at" },
  { table: "credits_ledger", column: "reverses_ledger_id" },
  { table: "billing_events", column: "settlement_version" },
  { table: "billing_events", column: "publication_id" },
  { table: "billing_events", column: "publication_body_sha256" },
  { table: "billing_events", column: "request_fingerprint_sha256" },
  { table: "billing_events", column: "reservation_ledger_id" },
  // Task #2666: Output finalization ledger (migration 0101)
  { table: "sessions", column: "output_finalization_ledger" },
];

// ─── Required indexes — absence degrades query performance or breaks uniqueness ─
// Each entry is verified via pg_indexes. A missing entry means the migration
// that creates the index was not applied.
const REQUIRED_INDEXES: IndexCheck[] = [
  // Task #2466: unique partial index on verification_id for /verify lookups (migration 0099)
  { indexName: "sessions_verification_id_unique", table: "sessions" },
  { indexName: "sessions_terminal_decision_id_unique", table: "sessions" },
  { indexName: "idx_session_inputs_recorded_at", table: "session_inputs" },
  { indexName: "phase_dispositions_attempt_unique", table: "phase_dispositions" },
  { indexName: "phase_dispositions_canonical_phase_unique", table: "phase_dispositions" },
  { indexName: "idx_phase_dispositions_settlement_scope", table: "phase_dispositions" },
  { indexName: "semantic_repair_attempts_scope_attempt_unique", table: "semantic_repair_attempts" },
  { indexName: "idx_semantic_repair_attempts_scope", table: "semantic_repair_attempts" },
  { indexName: "semantic_repair_attempts_canonical_original_unique", table: "semantic_repair_attempts" },
  { indexName: "pub_records_session_version_unique", table: "publication_records" },
  { indexName: "pub_records_one_active_per_session", table: "publication_records" },
  { indexName: "idx_publication_records_session_id", table: "publication_records" },
  { indexName: "credits_ledger_parse_run_lifecycle_unique", table: "credits_ledger" },
  { indexName: "credits_ledger_reversal_target_unique", table: "credits_ledger" },
  { indexName: "audit_logs_session_credit_refund_unique", table: "audit_logs" },
  { indexName: "public_run_debits_session_unique", table: "public_run_debits" },
  { indexName: "public_run_debits_comparison_group_unique", table: "public_run_debits" },
  { indexName: "idx_public_run_debits_user_session", table: "public_run_debits" },
  { indexName: "idx_sessions_public_run_claim_id", table: "sessions" },
];

const REQUIRED_VALIDATED_CONSTRAINTS: ConstraintCheck[] = [
  { constraintName: "sessions_terminal_publication_state_not_null", table: "sessions" },
  { constraintName: "sessions_canonical_terminal_tuple_receipt", table: "sessions" },
  { constraintName: "session_inputs_hash_shape", table: "session_inputs" },
  { constraintName: "session_inputs_hash_matches", table: "session_inputs" },
  { constraintName: "phase_dispositions_disposition_allowed", table: "phase_dispositions" },
  { constraintName: "phase_dispositions_attempt_ordinal_positive", table: "phase_dispositions" },
  { constraintName: "semantic_repair_attempts_original_hash_shape", table: "semantic_repair_attempts" },
  { constraintName: "semantic_repair_attempts_repair_hash_shape", table: "semantic_repair_attempts" },
  { constraintName: "credits_ledger_parse_run_id_parse_runs_id_fk", table: "credits_ledger" },
  { constraintName: "credits_ledger_reverses_ledger_id_fk", table: "credits_ledger" },
  { constraintName: "billing_events_reservation_ledger_id_fk", table: "billing_events" },
  { constraintName: "parse_runs_request_fingerprint_shape", table: "parse_runs" },
  { constraintName: "credits_ledger_v1_reversal_binding", table: "credits_ledger" },
  { constraintName: "billing_events_v1_exact_settlement", table: "billing_events" },
  { constraintName: "protocol_tiers_credit_cost_positive", table: "protocol_tiers" },
  { constraintName: "parse_runs_credits_cost_positive", table: "parse_runs" },
  { constraintName: "organizations_monthly_credits_used_nonnegative", table: "organizations" },
  { constraintName: "organizations_auto_overage_disabled_0104", table: "organizations" },
  { constraintName: "public_run_debits_amount_positive", table: "public_run_debits" },
  { constraintName: "public_run_debits_status_allowed", table: "public_run_debits" },
  { constraintName: "public_run_debits_expected_count_positive", table: "public_run_debits" },
  { constraintName: "public_run_debits_claimed_expected_count", table: "public_run_debits" },
  { constraintName: "public_run_debits_source_binding", table: "public_run_debits" },
  { constraintName: "public_run_debits_binding_shape", table: "public_run_debits" },
  { constraintName: "public_run_debits_user_session_id_fkey", table: "public_run_debits" },
  { constraintName: "public_run_debits_account_id_fkey", table: "public_run_debits" },
  { constraintName: "public_run_debits_invite_code_id_fkey", table: "public_run_debits" },
  { constraintName: "sessions_public_run_claim_id_fkey", table: "sessions" },
];

// ─── FK cascade constraints that must have ON DELETE CASCADE ──────────────
// These are the 7 FK constraints added by migration 0066_session_fk_cascade.sql.
// Constraint names follow the Drizzle naming convention:
//   "{table}_{column}_{referencedTable}_{referencedColumn}_fk"
// We verify that each exists in information_schema.referential_constraints
// with DELETE_RULE = 'CASCADE'. A missing entry means the migration was not
// applied or was rolled back — data corruption risk on parent-row delete.
const REQUIRED_FK_CASCADES: FKCascadeCheck[] = [
  { constraintName: "phase_executions_session_id_sessions_id_fk", table: "phase_executions", referencedTable: "sessions" },
  { constraintName: "feedback_session_id_sessions_id_fk", table: "feedback", referencedTable: "sessions" },
  { constraintName: "symbol_extractions_session_id_sessions_id_fk", table: "symbol_extractions", referencedTable: "sessions" },
  { constraintName: "generated_assets_session_id_sessions_id_fk", table: "generated_assets", referencedTable: "sessions" },
  { constraintName: "evidence_items_session_id_sessions_id_fk", table: "evidence_items", referencedTable: "sessions" },
  { constraintName: "evidence_objects_session_id_sessions_id_fk", table: "evidence_objects", referencedTable: "sessions" },
];

// ─── Migration health check ────────────────────────────────────────────────
function checkMigrationHealth(): MigrationHealthResult {
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const journalPath = path.join(migrationsDir, "meta", "_journal.json");

  let journalEntries = 0;
  let journalTags: Set<string> = new Set();

  try {
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf-8")) as {
      entries: Array<{ tag: string }>;
    };
    journalEntries = journal.entries.length;
    journalTags = new Set(journal.entries.map(e => e.tag));
  } catch {
    return {
      journalEntries: 0,
      sqlFiles: 0,
      missingFromJournal: [],
      missingFromDisk: [],
      healthy: false,
    };
  }

  let sqlFiles = 0;
  const diskTags: Set<string> = new Set();
  const missingFromJournal: string[] = [];
  const missingFromDisk: string[] = [];

  try {
    const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith(".sql"));
    sqlFiles = files.length;
    for (const f of files) {
      const tag = f.replace(/\.sql$/, "");
      diskTags.add(tag);
      if (!journalTags.has(tag)) {
        missingFromJournal.push(tag);
      }
    }
    for (const tag of journalTags) {
      if (!diskTags.has(tag)) {
        missingFromDisk.push(tag);
      }
    }
  } catch {
    // migrations directory unreadable
  }

  return {
    journalEntries,
    sqlFiles,
    missingFromJournal,
    missingFromDisk,
    healthy: missingFromJournal.length === 0 && missingFromDisk.length === 0,
  };
}

let lastResult: SchemaHealthResult | null = null;

export async function checkSchemaHealth(): Promise<SchemaHealthResult> {
  const missingTables: string[] = [];
  const missingColumns: { table: string; column: string }[] = [];
  const missingFKCascades: FKCascadeCheck[] = [];
  const missingIndexes: IndexCheck[] = [];
  const missingOrUnvalidatedConstraints: ConstraintCheck[] = [];

  const tableResult = await db.execute(sql`
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  `);
  const existingTables = new Set(
    (tableResult.rows as { table_name: string }[]).map(r => r.table_name)
  );

  for (const table of REQUIRED_TABLES) {
    if (!existingTables.has(table)) {
      missingTables.push(table);
    }
  }

  const columnResult = await db.execute(sql`
    SELECT table_name, column_name FROM information_schema.columns 
    WHERE table_schema = 'public'
  `);
  const existingColumns = new Set(
    (columnResult.rows as { table_name: string; column_name: string }[]).map(
      r => `${r.table_name}.${r.column_name}`
    )
  );

  for (const check of REQUIRED_COLUMNS) {
    if (existingTables.has(check.table) && !existingColumns.has(`${check.table}.${check.column}`)) {
      missingColumns.push(check);
    }
  }

  // ── BUG-016: FK cascade verification ──────────────────────────────────────
  // Query information_schema.referential_constraints to confirm each required
  // FK constraint exists AND has DELETE_RULE = 'CASCADE'. A missing or non-cascade
  // constraint is reported in missingFKCascades for operator action.
  let fkCheckFailed = false;
  try {
    const fkResult = await db.execute(sql`
      SELECT rc.constraint_name, tc.table_name, rc.delete_rule
      FROM information_schema.referential_constraints rc
      JOIN information_schema.table_constraints tc
        ON rc.constraint_name = tc.constraint_name
        AND tc.constraint_schema = 'public'
      WHERE rc.constraint_schema = 'public'
        AND rc.delete_rule = 'CASCADE'
    `);
    const cascadeConstraints = new Set(
      (fkResult.rows as { constraint_name: string }[]).map(r => r.constraint_name)
    );
    for (const fk of REQUIRED_FK_CASCADES) {
      if (!cascadeConstraints.has(fk.constraintName)) {
        missingFKCascades.push(fk);
      }
    }
  } catch (error) {
    // BUG M15/M14: Do not swallow exceptions.
    // If the check itself fails to execute, we must report that.
    console.error("[SCHEMA-HEALTH] FK cascade check failed to execute:", error);
    fkCheckFailed = true;
  }

  // ── Required index verification ────────────────────────────────────────────
  // Query pg_indexes to confirm each required index exists. A missing entry
  // means the migration that creates the index was not applied.
  try {
    const indexResult = await db.execute(sql`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `);
    const existingIndexes = new Set(
      (indexResult.rows as { indexname: string }[]).map(r => r.indexname)
    );
    for (const idx of REQUIRED_INDEXES) {
      if (!existingIndexes.has(idx.indexName)) {
        missingIndexes.push(idx);
      }
    }
  } catch (error) {
    console.error("[SCHEMA-HEALTH] Index check failed to execute:", error);
    missingIndexes.push(...REQUIRED_INDEXES);
  }

  try {
    const constraintResult = await db.execute(sql`
      SELECT c.conname, c.convalidated
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
      WHERE n.nspname = 'public'
    `);
    const validatedConstraints = new Set(
      (constraintResult.rows as { conname: string; convalidated: boolean }[])
        .filter((row) => row.convalidated === true)
        .map((row) => row.conname),
    );
    for (const required of REQUIRED_VALIDATED_CONSTRAINTS) {
      if (!validatedConstraints.has(required.constraintName)) {
        missingOrUnvalidatedConstraints.push(required);
      }
    }
  } catch (error) {
    console.error("[SCHEMA-HEALTH] Constraint validation check failed to execute:", error);
    missingOrUnvalidatedConstraints.push(...REQUIRED_VALIDATED_CONSTRAINTS);
  }

  const migrationHealth = checkMigrationHealth();

  const result: SchemaHealthResult = {
    valid: missingTables.length === 0 && missingColumns.length === 0 &&
           missingFKCascades.length === 0 && missingIndexes.length === 0 &&
           missingOrUnvalidatedConstraints.length === 0 &&
           migrationHealth.healthy && !fkCheckFailed,
    missingTables,
    missingColumns,
    missingFKCascades,
    missingIndexes,
    missingOrUnvalidatedConstraints,
    migrationHealth,
    checkedAt: new Date().toISOString(),
  };

  lastResult = result;
  return result;
}

export function getLastHealthResult(): SchemaHealthResult | null {
  return lastResult;
}
