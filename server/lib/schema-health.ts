import { db } from "../db";
import { sql } from "drizzle-orm";

interface ColumnCheck {
  table: string;
  column: string;
}

interface SchemaHealthResult {
  valid: boolean;
  missingTables: string[];
  missingColumns: { table: string; column: string }[];
  checkedAt: string;
}

const REQUIRED_TABLES = [
  "sessions",
  "user_sessions",
  "user_memory_profiles",
  "memory_entries",
  "protocols",
  "phase_executions",
  "audit_logs",
  "feedback",
  "invite_codes",
  "app_settings",
  "pending_payment_orders",
];

const REQUIRED_COLUMNS: ColumnCheck[] = [
  { table: "sessions", column: "display_mode" },
  { table: "sessions", column: "internal_execution_depth" },
  { table: "sessions", column: "rendered_compression_level" },
  { table: "sessions", column: "has_expandable_deep_view" },
  { table: "sessions", column: "decisive_reasoning_elements" },
  { table: "sessions", column: "compression_integrity_pass" },
  { table: "user_sessions", column: "memory_enabled" },
  { table: "user_sessions", column: "display_mode_preference" },
];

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

  const result: SchemaHealthResult = {
    valid: missingTables.length === 0 && missingColumns.length === 0,
    missingTables,
    missingColumns,
    checkedAt: new Date().toISOString(),
  };

  lastResult = result;
  return result;
}

export function getLastHealthResult(): SchemaHealthResult | null {
  return lastResult;
}
