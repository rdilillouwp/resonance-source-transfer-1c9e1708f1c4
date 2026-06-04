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

interface SchemaHealthResult {
  valid: boolean;
  missingTables: string[];
  missingColumns: { table: string; column: string }[];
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
  "evidence_claims",
  "credibility_dimension_scores",
  "evidence_conflicts",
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
];

// ─── Critical columns whose absence would break core runtime paths ─────────
const REQUIRED_COLUMNS: ColumnCheck[] = [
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
  // Publication state columns (Task #1017)
  { table: "sessions", column: "publication_state" },
  { table: "sessions", column: "output_status" },
  { table: "sessions", column: "final_status" },
  // Benchmark diagnostic payload (Task #1823A)
  { table: "auto_benchmark_cases", column: "diagnostic_payload" },
  // Document chunks full-text search
  { table: "document_chunks", column: "content" },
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

  const migrationHealth = checkMigrationHealth();

  const result: SchemaHealthResult = {
    valid: missingTables.length === 0 && missingColumns.length === 0 && migrationHealth.healthy,
    missingTables,
    missingColumns,
    migrationHealth,
    checkedAt: new Date().toISOString(),
  };

  lastResult = result;
  return result;
}

export function getLastHealthResult(): SchemaHealthResult | null {
  return lastResult;
}
