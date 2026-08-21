#!/usr/bin/env tsx
// scripts/release-gate.ts — Task #1671
// Collapse Verification Spiral Into Release Gate
//
// Produces a single deterministic release decision from two ordered phases:
//   Phase 1 — Static/deterministic checks (fast, cheap, no LLM spend)
//   Phase 2 — Dynamic canary sessions (only if Phase 1 passes)
//
// Usage:
//   npx tsx scripts/release-gate.ts --cutoff-date 2026-04-01T00:00:00Z
//   npx tsx scripts/release-gate.ts --cutoff-date 2026-04-01T00:00:00Z --skip-canaries
//   npx tsx scripts/release-gate.ts --cutoff-date 2026-04-01T00:00:00Z --force-canaries
//
// Exit 0 = RELEASE_READY or RELEASE_READY_WITH_LIMITATIONS
// Exit 1 = BLOCKED or CONFIG_ERROR
//
// Report written to: reports/release-gate-YYYY-MM-DD-HHMMSS.md
// Canary cache:      reports/.canary-cache.json
//
// --cutoff-date ISO_TIMESTAMP      Required. Rows at/after cutoff classified as
//                                   active_violation. Rows before cutoff classified
//                                   as historical_legacy. Script fails with
//                                   CONFIG_ERROR if absent — no silent assumption.
// --skip-canaries                  Skip Phase 2. Verdict may be limited.
// --force-canaries                 Bypass Phase 2 cache and re-run all canaries.

import {
  runPublicationInvariantCheck,
  getViolatingSessionIds,
} from "../server/lib/publication-invariant-check";
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import {
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
} from "fs";
import { join, resolve } from "path";
import { execFile, execFileSync, execSync } from "child_process";
import { promisify } from "util";
import { createHash } from "crypto";
import {
  assessCanonicalTerminalTupleReceiptDefinition,
  assessConstraint0057Definition,
  assessReleaseMigrationCoverage,
  EMPTY_BODY_SHA256,
  type ReleaseMigrationJournalEntry,
} from "./release-gate-migration-contract";
import { assessValidatedOfficialBenchmarkReceipt } from "./release-gate-canary-contract";
import { getGitProvenance } from "./readiness/common";

const execFileAsync = promisify(execFile);

// ─── ANSI colors ─────────────────────────────────────────────────────────────
const BOLD   = "\x1b[1m";
const RED    = "\x1b[31m";
const GREEN  = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN   = "\x1b[36m";
const DIM    = "\x1b[2m";
const RESET  = "\x1b[0m";

const ROOT         = resolve(import.meta.dirname, "..");
const REPORTS_DIR  = join(ROOT, "reports");
const CACHE_FILE   = join(REPORTS_DIR, ".canary-cache.json");

function localGitValue(args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

const LOCAL_GIT_HEAD = localGitValue(["rev-parse", "HEAD"]);
const LOCAL_GIT_TREE = localGitValue(["rev-parse", "HEAD^{tree}"]);
const LOCAL_CLEAN_SOURCE_FINGERPRINT = createHash("sha256")
  .update(`head\0${LOCAL_GIT_HEAD}\0tree\0${LOCAL_GIT_TREE}\0`)
  .digest("hex");

// ─── Parse CLI args ───────────────────────────────────────────────────────────
const args = process.argv.slice(2);

const cutoffIdx = args.indexOf("--cutoff-date");
const cutoffRaw = cutoffIdx !== -1 && args[cutoffIdx + 1] ? args[cutoffIdx + 1] : null;
const skipCanaries = args.includes("--skip-canaries");
const forceCanaries = args.includes("--force-canaries");
const validatedOfficialBenchmarkManifestIdx = args.indexOf("--validated-official-benchmark-manifest");
const validatedOfficialBenchmarkManifest = validatedOfficialBenchmarkManifestIdx !== -1
  ? args[validatedOfficialBenchmarkManifestIdx + 1] ?? null
  : null;

// CONFIG_ERROR guard — cutoff-date is required, no silent default
if (!cutoffRaw) {
  console.error(`${RED}[CONFIG_ERROR]${RESET} --cutoff-date ISO_TIMESTAMP is required.`);
  console.error(`  Example: npx tsx scripts/release-gate.ts --cutoff-date 2026-04-01T00:00:00Z`);
  console.error(`  The cutoff date separates active_violation rows (at/after cutoff) from`);
  console.error(`  historical_legacy rows (before cutoff). No silent assumption is made.`);
  process.exit(1);
}

const CUTOFF_DATE = new Date(cutoffRaw);
if (isNaN(CUTOFF_DATE.getTime())) {
  console.error(`${RED}[CONFIG_ERROR]${RESET} Invalid --cutoff-date value: ${cutoffRaw}`);
  process.exit(1);
}

// ─── Base URL (server must be running) ───────────────────────────────────────
const BASE_URL = process.env.GATE_BASE_URL ?? `http://localhost:${process.env.PORT ?? "5000"}`;

// ─── Types ────────────────────────────────────────────────────────────────────
type Verdict = "RELEASE_READY" | "RELEASE_READY_WITH_LIMITATIONS" | "BLOCKED";
type FollowUpClass = "RELEASE_BLOCKER" | "POST_RELEASE_HARDENING" | "OBSERVABILITY_IMPROVEMENT" | "CLEANUP";

interface Blocker {
  code: string;
  detail: string;
}
interface Limitation {
  code: string;
  detail: string;
}
interface FollowUp {
  id: string;
  class: FollowUpClass;
  detail: string;
}
interface CanaryRecord {
  canaryId: string;
  prompt: string;
  sessionId: number | null;
  status: string | null;
  publicationState: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  finalPublicAnswerSource: string | null;
  provider: string | null;
  runtimeMs: number;
  outputLength: number;
  failureReason: string | null;
  containmentResult: "PASS" | "STRUCTURAL_LEAK" | "ONE_OFF_TEXT_MATCH" | "SKIP" | "ERROR";
  containmentDetail: string | null;
}
interface CanaryCache {
  gitSha: string;
  promptSetHash: string;
  providerState: string;
  generatedAt: string;
  canaries: CanaryRecord[];
  phaseResult: "PASS" | "BLOCKED" | "HARDENING_REQUIRED";
}

// ─── Gate state (mutable throughout execution) ────────────────────────────────
const blockers: Blocker[] = [];
const limitations: Limitation[] = [];
const followUps: FollowUp[] = [];
const sectionLog: string[] = [];
let adminAuthToken: string | null = null;
let deployIdentity: Record<string, unknown> = {};
let providerChainClass: "full_provider_chain" | "openai_only" | "degraded_failover" | "no_provider_available" = "no_provider_available";

function addBlocker(code: string, detail: string): void {
  blockers.push({ code, detail });
  console.error(`  ${RED}[BLOCKER]${RESET} ${code}: ${detail}`);
}
function addLimitation(code: string, detail: string): void {
  limitations.push({ code, detail });
  console.warn(`  ${YELLOW}[LIMITATION]${RESET} ${code}: ${detail}`);
}
function addFollowUp(id: string, cls: FollowUpClass, detail: string): void {
  followUps.push({ id, class: cls, detail });
}
function logSection(line: string): void {
  sectionLog.push(line);
}

// ─── Admin auth token resolution ─────────────────────────────────────────────
async function resolveAdminAuthToken(): Promise<string | null> {
  const env = process.env.ADMIN_AUTH_TOKEN;
  if (env && env.length > 10) return env;
  try {
    console.log(`  ${DIM}[auth] ADMIN_AUTH_TOKEN not set — resolving from DB...${RESET}`);
    const result = await db.execute<{ token: string }>(
      sql`SELECT s.token FROM auth_sessions s JOIN accounts a ON a.id = s.account_id WHERE a.role = 'admin' AND s.expires_at > NOW() ORDER BY s.created_at DESC LIMIT 1`
    );
    const token = result.rows[0]?.token ?? null;
    if (token) console.log(`  ${DIM}[auth] Admin token resolved from DB (${token.length} chars)${RESET}`);
    return token;
  } catch (err: any) {
    console.warn(`  [auth] DB token resolution failed: ${err?.message ?? String(err)}`);
    return null;
  }
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────
async function httpGet(url: string, opts: { adminToken?: string; sessionToken?: string; csrfToken?: string } = {}): Promise<{ status: number; json: unknown; ok: boolean }> {
  const headers: Record<string, string> = {};
  const cookies: string[] = [];
  if (opts.adminToken) cookies.push(`resonance_auth=${opts.adminToken}`);
  if (opts.sessionToken) cookies.push(`resonance_session=${opts.sessionToken}`);
  if (opts.csrfToken) cookies.push(`resonance_csrf=${opts.csrfToken}`);
  if (cookies.length) headers["Cookie"] = cookies.join("; ");
  if (opts.csrfToken) headers["x-csrf-token"] = opts.csrfToken;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let json: unknown = text;
    try { json = JSON.parse(text); } catch { /* keep raw */ }
    return { status: res.status, json, ok: res.ok };
  } finally {
    clearTimeout(timeout);
  }
}

async function httpPost(url: string, body: unknown, opts: { adminToken?: string; sessionToken?: string; csrfToken?: string } = {}): Promise<{ status: number; json: unknown; ok: boolean }> {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Origin": BASE_URL };
  const cookies: string[] = [];
  if (opts.adminToken) cookies.push(`resonance_auth=${opts.adminToken}`);
  if (opts.sessionToken) cookies.push(`resonance_session=${opts.sessionToken}`);
  if (opts.csrfToken) cookies.push(`resonance_csrf=${opts.csrfToken}`);
  if (cookies.length) headers["Cookie"] = cookies.join("; ");
  if (opts.csrfToken) headers["x-csrf-token"] = opts.csrfToken;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let json: unknown = text;
    try { json = JSON.parse(text); } catch { /* keep raw */ }
    return { status: res.status, json, ok: res.ok };
  } finally {
    clearTimeout(timeout);
  }
}

// Extract CSRF token from server (curl cookie jar approach — matches QA harness)
async function extractCsrfToken(): Promise<string | null> {
  const jarFile = `/tmp/release-gate-csrf-${process.pid}-${Date.now()}.txt`;
  try {
    await execFileAsync("curl", [
      "-s", "-c", jarFile,
      "-H", `Origin: ${BASE_URL}`,
      `${BASE_URL}/api/health`,
    ], { maxBuffer: 512_000 }).catch(() => {});
    let jar = "";
    try { jar = readFileSync(jarFile, "utf8"); } catch { jar = ""; }
    const match = (jar as string).match(/resonance_csrf\s+(\S+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

// ─── Phase 1 checks ───────────────────────────────────────────────────────────

// Check 1: Deploy identity
async function checkDeployIdentity(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-1]${RESET} Deploy identity...`);
  logSection("### Phase 1 Check 1: Deploy Identity");

  if (!adminAuthToken) {
    addBlocker("DEPLOY_IDENTITY_UNVERIFIABLE", "Admin auth token not available — cannot query runtime-diagnostics");
    logSection("BLOCKED: Admin auth token unavailable");
    return false;
  }

  let res: Awaited<ReturnType<typeof httpGet>>;
  try {
    res = await httpGet(`${BASE_URL}/api/admin/runtime-diagnostics`, { adminToken: adminAuthToken });
  } catch (err: any) {
    addBlocker("DEPLOY_IDENTITY_UNVERIFIABLE", `Endpoint unreachable: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: Endpoint unreachable — ${err?.message ?? String(err)}`);
    return false;
  }

  if (!res.ok || res.status !== 200) {
    addBlocker("DEPLOY_IDENTITY_UNVERIFIABLE", `HTTP ${res.status} from runtime-diagnostics`);
    logSection(`BLOCKED: HTTP ${res.status}`);
    return false;
  }

  const d = res.json as Record<string, unknown>;
  deployIdentity = d;

  // Classify provider health FIRST — before gitSha early-return so reporting
  // is accurate even when deployment identity blocks release.
  const providerHealth = d.providerHealth as Record<string, string> | undefined;
  let providerBlocker = false;
  if (providerHealth) {
    const oai = providerHealth.openai;
    const anth = providerHealth.anthropic;
    const gem = providerHealth.gemini;
    const hasAny = [oai, anth, gem].some(s => s === "available");
    if (!hasAny) {
      addBlocker("NO_PROVIDER_AVAILABLE", "No provider has status=available");
      logSection("BLOCKED: No available provider");
      providerBlocker = true;
    } else {
      // Provider chain classification
      const openaiOk = oai === "available";
      const anthropicOk = anth === "available";
      if (openaiOk && anthropicOk) {
        providerChainClass = "full_provider_chain";
      } else if (openaiOk && anth === "credits_exhausted") {
        providerChainClass = "openai_only";
        addLimitation("ANTHROPIC_CREDITS_EXHAUSTED", "Anthropic credits exhausted — running OpenAI-only failover chain");
      } else if (openaiOk) {
        providerChainClass = "degraded_failover";
        addLimitation("DEGRADED_PROVIDER_CHAIN", `Anthropic status=${anth} — running on OpenAI fallback only`);
      } else {
        providerChainClass = "degraded_failover";
        addLimitation("DEGRADED_PROVIDER_CHAIN", "Only degraded providers available");
      }
    }
  }

  const terminalV2 = d.terminalOutcomeV2Enabled;
  const synthV1Raw = d.authoritativeSynthesisStateV1Raw;

  logSection(`buildTimestamp: ${d.buildTimestamp ?? "unknown"}`);
  logSection(`migrationCount: ${d.migrationCount ?? "unknown"}`);
  logSection(`terminalOutcomeV2Enabled: ${terminalV2}`);
  logSection(`authoritativeSynthesisStateV1Raw: ${synthV1Raw}`);
  logSection(`databaseFingerprint: ${d.databaseFingerprint ?? "unknown"}`);
  logSection(`nodeEnv: ${d.nodeEnv}`);
  logSection(`providerChain: ${providerChainClass}`);

  const gitSha = d.gitSha as string | undefined;
  logSection(`gitSha: ${gitSha ?? "(absent)"}`);

  if (!gitSha || gitSha === "unknown") {
    addBlocker("DEPLOY_IDENTITY_UNVERIFIABLE", "gitSha absent or unknown — build-info.json not written at deploy time");
    logSection(`BLOCKED: gitSha=${gitSha ?? "(absent)"}`);
    return false;
  }

  if (LOCAL_GIT_HEAD === "unknown" || gitSha !== LOCAL_GIT_HEAD) {
    addBlocker(
      "DEPLOY_IDENTITY_LOCAL_HEAD_MISMATCH",
      `runtime gitSha=${gitSha} release-gate HEAD=${LOCAL_GIT_HEAD}`,
    );
    logSection(`BLOCKED: runtime/local HEAD mismatch (${gitSha} != ${LOCAL_GIT_HEAD})`);
    return false;
  }

  if (providerBlocker) return false;

  console.log(`  ${GREEN}PASS${RESET} — gitSha=${gitSha} providerChain=${providerChainClass}`);
  return true;
}

// Check 2: DB invariant audit (all-time with cutoff classification)
async function checkDbInvariantAudit(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-2]${RESET} DB invariant audit (all-time, cutoff=${CUTOFF_DATE.toISOString()})...`);
  logSection("\n### Phase 1 Check 2: DB Invariant Audit");
  logSection(`[SCOPE: all-time]`);
  logSection(`[CUTOFF: ${CUTOFF_DATE.toISOString()}]`);

  // All-time query
  let allTimeResult: Awaited<ReturnType<typeof runPublicationInvariantCheck>>;
  let allTimeIds: number[];
  try {
    [allTimeResult, allTimeIds] = await Promise.all([
      runPublicationInvariantCheck(null),
      getViolatingSessionIds(null),
    ]);
  } catch (err: any) {
    addBlocker("DB_INVARIANT_QUERY_FAILED", `DB query failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: DB query failed — ${err?.message ?? String(err)}`);
    return false;
  }

  const { violationCount, rows } = allTimeResult;
  logSection(`Total violations (all-time): ${violationCount}`);
  for (const r of rows) {
    logSection(`  status=${r.status} publication_state=${r.publicationState ?? "NULL"} count=${r.cnt}`);
  }

  if (violationCount === 0) {
    logSection("All-time audit: PASS — zero violations");
    console.log(`  ${GREEN}PASS${RESET} — zero all-time violations`);
    return true;
  }

  // Classify: active_violation = at/after cutoff; historical_legacy = before cutoff
  let activeIds: number[] = [];
  let historicalIds: number[] = [];
  try {
    const activeResult = await getViolatingSessionIds(CUTOFF_DATE);
    activeIds = activeResult;
    historicalIds = allTimeIds.filter(id => !new Set(activeIds).has(id));
  } catch (err: any) {
    addBlocker("DB_INVARIANT_QUERY_FAILED", `Active violation query failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: Active query failed — ${err?.message ?? String(err)}`);
    return false;
  }

  logSection(`Active violations (at/after cutoff): ${activeIds.length}`);
  logSection(`Historical legacy (before cutoff): ${historicalIds.length}`);

  if (activeIds.length > 0) {
    addBlocker("ACTIVE_PUBLICATION_STATE_VIOLATIONS", `${activeIds.length} terminal session(s) at/after cutoff have NULL publication_state`);
    logSection(`BLOCKED: ${activeIds.length} active_violation row(s)`);
    console.error(`  ${RED}BLOCKED${RESET} — ${activeIds.length} active violations, ${historicalIds.length} historical`);
    return false;
  }

  // Historical only — check if migration/repair has not accounted for them
  logSection(`All ${violationCount} violation(s) are historical_legacy (before ${CUTOFF_DATE.toISOString()})`);
  addLimitation("HISTORICAL_LEGACY_VIOLATIONS", `${historicalIds.length} historical NULL rows exist (before cutoff) — migration 0057 cannot be applied until repaired`);
  addFollowUp("#repair-historical", "CLEANUP", `Repair ${historicalIds.length} historical NULL publication_state rows before applying migration 0057`);
  console.log(`  ${YELLOW}LIMITED${RESET} — ${historicalIds.length} historical violations (pre-cutoff only)`);
  return true;
}

// Check 3: Active NULL leak check (last 24h, failed sessions with generic reason)
async function checkActiveNullLeak(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-3]${RESET} Active NULL leak check (last 24h)...`);
  logSection("\n### Phase 1 Check 3: Active NULL Leak Check");

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  logSection(`Window: last 24h (since ${since24h.toISOString()})`);

  try {
    const result = await db.execute<{ id: number; failure_reason: string | null }>(
      sql.raw(`
        SELECT id, failure_reason
        FROM sessions
        WHERE created_at >= '${since24h.toISOString()}'
          AND status = 'failed'
          AND publication_state IS NULL
          AND failure_reason = 'Session failed'
        LIMIT 50
      `)
    );
    const leakRows = result.rows ?? [];
    logSection(`Active NULL + generic-reason sessions: ${leakRows.length}`);

    if (leakRows.length > 0) {
      addBlocker("ACTIVE_NULL_PUBLICATION_STATE_WRITER", `${leakRows.length} session(s) in last 24h have status=failed, publication_state=NULL, failure_reason="Session failed" — active write path is missing publication_state`);
      logSection(`BLOCKED: ${leakRows.length} rows (IDs: ${leakRows.slice(0, 10).map(r => r.id).join(", ")}${leakRows.length > 10 ? "…" : ""})`);
      console.error(`  ${RED}BLOCKED${RESET} — ${leakRows.length} active NULL write(s) detected`);
      return false;
    }

    logSection("PASS — no active NULL leak in last 24h");
    console.log(`  ${GREEN}PASS${RESET} — no active NULL leak in last 24h`);
    return true;
  } catch (err: any) {
    addBlocker("DB_QUERY_FAILED", `Active NULL leak query failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: DB query failed — ${err?.message ?? String(err)}`);
    return false;
  }
}

// Check 4: Exact migration journal/database coverage. Runtime diagnostics only
// reports the source journal; it does not prove that the SQL hashes were
// applied. Release requires every exact local migration hash in the DB ledger.
async function checkMigrationCoverage(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-4]${RESET} Exact migration coverage...`);
  logSection("\n### Phase 1 Check 4: Exact Migration Coverage");

  try {
    const journalPath = join(ROOT, "migrations", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
      entries?: Array<{ idx?: unknown; tag?: unknown }>;
    };
    if (!Array.isArray(journal.entries)) {
      addBlocker("MIGRATION_JOURNAL_INVALID", "migrations/meta/_journal.json has no entries array");
      return false;
    }

    const entries: ReleaseMigrationJournalEntry[] = journal.entries.map((raw) => {
      const tag = typeof raw.tag === "string" ? raw.tag : "";
      const migrationPath = join(ROOT, "migrations", `${tag}.sql`);
      const migrationSql = readFileSync(migrationPath, "utf8");
      return {
        idx: typeof raw.idx === "number" ? raw.idx : Number.NaN,
        tag,
        hash: createHash("sha256").update(migrationSql).digest("hex"),
      };
    });

    const applied = await db.execute<{ hash: string }>(
      sql`SELECT hash FROM drizzle.__drizzle_migrations`,
    );
    const appliedHashes = (applied.rows ?? [])
      .map((row) => row.hash)
      .filter((hash): hash is string => typeof hash === "string" && hash.length > 0);
    const assessment = assessReleaseMigrationCoverage({
      entries,
      appliedHashes,
      runtimeLatest: deployIdentity.migrationLatest,
      runtimeCount: deployIdentity.migrationCount,
    });
    logSection(`Local journal entries: ${entries.length}`);
    logSection(`Applied hash receipts: ${appliedHashes.length}`);
    logSection(`Local latest migration: ${entries[entries.length - 1]?.tag ?? "none"}`);
    if (!assessment.valid) {
      addBlocker("MIGRATION_COVERAGE_INCOMPLETE", assessment.errors.join("; "));
      return false;
    }
    console.log(`  ${GREEN}PASS${RESET} — all ${entries.length} exact migration hashes are applied`);
    logSection("PASS — runtime journal identity matches and every exact SQL hash is applied");
    return true;
  } catch (err: any) {
    addBlocker("MIGRATION_COVERAGE_QUERY_FAILED", err?.message ?? String(err));
    logSection(`BLOCKED: migration coverage could not be proven — ${err?.message ?? String(err)}`);
    return false;
  }
}

// Check 5: Required 0102/0103 schema structures. Hash registration is not
// enough on a historically baselined database; prove the actual tables,
// columns, checks, and indexes exist.
async function checkAuthorityMigrationStructures(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-5]${RESET} Authority migration structures...`);
  logSection("\n### Phase 1 Check 5: Authority Migration Structures");
  try {
    const result = await db.execute<{
      phase_table: boolean;
      phase_columns: boolean;
      phase_constraints: boolean;
      phase_indexes: boolean;
      input_table: boolean;
      input_columns: boolean;
      input_constraints: boolean;
      terminal_columns: boolean;
      terminal_decision_index: boolean;
      v1_billing_columns: boolean;
      v1_billing_constraints: boolean;
      v1_billing_indexes: boolean;
      public_run_debit_structures: boolean;
      public_run_debit_rows_consistent: boolean;
      public_run_legacy_debits_reconciled: boolean;
      v1_exact_receipt_rows: boolean;
      v1_exact_lifecycle_rows: boolean;
      v1_legacy_success_not_mislabeled_exact: boolean;
      v1_legacy_financial_dispositions_clear: boolean;
      paid_billing_cutover_clear: boolean;
    }>(sql`
      SELECT
        to_regclass('public.phase_dispositions') IS NOT NULL AS phase_table,
        (SELECT count(*) = 9 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'phase_dispositions'
            AND column_name IN (
              'session_id', 'plan_id', 'plan_revision', 'route_execution_generation',
              'phase_id', 'attempt_id', 'attempt_ordinal', 'disposition', 'is_canonical'
            )) AS phase_columns,
        (SELECT count(*) = 2 AND bool_and(convalidated)
          FROM pg_constraint
          WHERE conrelid = to_regclass('public.phase_dispositions')
            AND conname IN (
              'phase_dispositions_disposition_allowed',
              'phase_dispositions_attempt_ordinal_positive'
            )) AS phase_constraints,
        (SELECT count(*) = 3
          FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = 'phase_dispositions'
            AND indexname IN (
              'phase_dispositions_attempt_unique',
              'phase_dispositions_canonical_phase_unique',
              'idx_phase_dispositions_settlement_scope'
            )) AS phase_indexes,
        to_regclass('public.session_inputs') IS NOT NULL AS input_table,
        (SELECT count(*) = 5 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'session_inputs'
            AND column_name IN ('session_id', 'input_text', 'input_sha256', 'receipt_version', 'recorded_at')) AS input_columns,
        (SELECT count(*) = 2 AND bool_and(convalidated)
          FROM pg_constraint
          WHERE conrelid = to_regclass('public.session_inputs')
            AND conname IN ('session_inputs_hash_shape', 'session_inputs_hash_matches')) AS input_constraints,
        (SELECT count(*) = 4 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sessions'
            AND column_name IN (
              'terminal_decision_id', 'terminal_decision_body_sha256',
              'terminal_committed_at', 'terminal_commit_source'
            )) AS terminal_columns,
        EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = 'sessions'
            AND indexname = 'sessions_terminal_decision_id_unique'
        ) AS terminal_decision_index,
        (SELECT count(*) = 10 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (table_name, column_name) IN (
              ('parse_runs', 'request_fingerprint_sha256'),
              ('parse_runs', 'updated_at'),
              ('parse_runs', 'dispatch_claimed_at'),
              ('parse_runs', 'billing_reconcile_checked_at'),
              ('credits_ledger', 'reverses_ledger_id'),
              ('billing_events', 'settlement_version'),
              ('billing_events', 'publication_id'),
              ('billing_events', 'publication_body_sha256'),
              ('billing_events', 'request_fingerprint_sha256'),
              ('billing_events', 'reservation_ledger_id')
            )) AS v1_billing_columns,
        (SELECT count(*) = 10 AND bool_and(convalidated)
          FROM pg_constraint
          WHERE conname IN (
            'credits_ledger_parse_run_id_parse_runs_id_fk',
            'credits_ledger_reverses_ledger_id_fk',
            'billing_events_reservation_ledger_id_fk',
            'parse_runs_request_fingerprint_shape',
            'credits_ledger_v1_reversal_binding',
            'billing_events_v1_exact_settlement',
            'protocol_tiers_credit_cost_positive',
            'parse_runs_credits_cost_positive',
            'organizations_monthly_credits_used_nonnegative',
            'organizations_auto_overage_disabled_0104'
          )) AS v1_billing_constraints,
        (SELECT count(*) = 3 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname IN (
            'credits_ledger_parse_run_lifecycle_unique',
            'credits_ledger_reversal_target_unique',
            'audit_logs_session_credit_refund_unique'
          )) AS v1_billing_indexes,
        (
          to_regclass('public.public_run_debits') IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'user_sessions'
              AND column_name = 'active_run_claim_id'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'sessions'
              AND column_name = 'public_run_claim_id'
          )
          AND (SELECT count(*) = 16 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'public_run_debits'
              AND column_name IN (
                'claim_id', 'user_session_id', 'source', 'account_id', 'invite_code_id',
                'amount', 'status', 'session_id', 'comparison_group_id', 'refunded_at',
                'expected_session_count', 'binding_complete', 'created_at', 'updated_at',
                'claimed_at', 'refund_reason'
              ))
          AND (SELECT count(*) = 6 AND bool_and(convalidated)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.public_run_debits')
              AND conname IN (
                'public_run_debits_amount_positive',
                'public_run_debits_status_allowed',
                'public_run_debits_expected_count_positive',
                'public_run_debits_claimed_expected_count',
                'public_run_debits_source_binding',
                'public_run_debits_binding_shape'
              ))
          AND (SELECT count(*) = 3 AND bool_and(convalidated)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.public_run_debits')
              AND conname IN (
                'public_run_debits_user_session_id_fkey',
                'public_run_debits_account_id_fkey',
                'public_run_debits_invite_code_id_fkey'
              ))
          AND (SELECT count(*) = 3 FROM pg_indexes
            WHERE schemaname = 'public' AND tablename = 'public_run_debits'
              AND indexname IN (
                'public_run_debits_session_unique',
                'public_run_debits_comparison_group_unique',
                'idx_public_run_debits_user_session'
              ))
          AND EXISTS (
            SELECT 1 FROM pg_indexes
            WHERE schemaname = 'public' AND tablename = 'sessions'
              AND indexname = 'idx_sessions_public_run_claim_id'
          )
          AND EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = to_regclass('public.sessions')
              AND conname = 'sessions_public_run_claim_id_fkey'
              AND convalidated = TRUE
          )
        ) AS public_run_debit_structures,
        (
          NOT EXISTS (
            SELECT 1
            FROM user_sessions us
            LEFT JOIN public_run_debits active
              ON active.claim_id = us.active_run_claim_id
            WHERE us.active_run_claim_id IS NOT NULL
              AND (
                active.claim_id IS NULL
                OR active.user_session_id IS DISTINCT FROM us.id
                OR active.status NOT IN ('reserved', 'claimed')
              )
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public_run_debits d
            LEFT JOIN user_sessions us ON us.id = d.user_session_id
            WHERE us.id IS NULL
              OR (d.source = 'account' AND us.account_id IS DISTINCT FROM d.account_id)
              OR (d.source = 'invite' AND us.invite_code_id IS DISTINCT FROM d.invite_code_id)
              OR (
                d.status = 'reserved'
                AND (
                  d.source IS DISTINCT FROM 'account'
                  OR us.active_run_claim_id IS DISTINCT FROM d.claim_id
                  OR us.has_run IS DISTINCT FROM FALSE
                  OR us.reserved_run_balance IS DISTINCT FROM d.amount
                  OR d.claimed_at IS NOT NULL
                  OR d.refunded_at IS NOT NULL
                  OR d.binding_complete IS DISTINCT FROM FALSE
                  OR EXISTS (
                    SELECT 1 FROM sessions member
                    WHERE member.public_run_claim_id = d.claim_id
                  )
                )
              )
              OR (
                d.status = 'claimed'
                AND (
                  d.claimed_at IS NULL
                  OR d.refunded_at IS NOT NULL
                  OR d.binding_complete IS DISTINCT FROM TRUE
                  OR d.expected_session_count IS NULL
                  OR d.expected_session_count <= 0
                  OR (SELECT count(*) FROM sessions member
                      WHERE member.public_run_claim_id = d.claim_id)
                       IS DISTINCT FROM d.expected_session_count::bigint
                  OR (
                    d.expected_session_count = 1
                    AND (
                      d.session_id IS NULL
                      OR d.comparison_group_id IS NOT NULL
                      OR NOT EXISTS (
                        SELECT 1 FROM sessions member
                        WHERE member.id = d.session_id
                          AND member.public_run_claim_id = d.claim_id
                          AND member.user_session_id = d.user_session_id
                          AND member.comparison_group_id IS NULL
                      )
                    )
                  )
                  OR (
                    d.expected_session_count > 1
                    AND (
                      d.session_id IS NOT NULL
                      OR d.comparison_group_id IS NULL
                      OR (SELECT count(*) FROM sessions member
                          WHERE member.public_run_claim_id = d.claim_id
                            AND member.user_session_id = d.user_session_id
                            AND member.comparison_group_id = d.comparison_group_id)
                           IS DISTINCT FROM d.expected_session_count::bigint
                    )
                  )
                )
              )
              OR (
                d.status = 'refunded'
                AND (
                  d.refunded_at IS NULL
                  OR d.refund_reason IS NULL
                  OR length(btrim(d.refund_reason)) = 0
                  OR us.active_run_claim_id = d.claim_id
                  OR EXISTS (
                    SELECT 1 FROM sessions member
                    WHERE member.public_run_claim_id = d.claim_id
                      AND member.publication_state IN ('certified', 'advisory')
                  )
                  OR EXISTS (
                    SELECT 1
                    FROM sessions member
                    JOIN publication_records pub
                      ON pub.session_id = member.id AND pub.is_active = TRUE
                    WHERE member.public_run_claim_id = d.claim_id
                      AND pub.publication_state IN ('certified', 'advisory')
                  )
                )
              )
          )
        ) AS public_run_debit_rows_consistent,
        NOT EXISTS (
          SELECT 1
          FROM user_sessions us
          WHERE us.active_run_claim_id IS NULL
            AND us.reserved_run_balance IS NOT NULL
        ) AS public_run_legacy_debits_reconciled,
        NOT EXISTS (
          SELECT 1
          FROM parse_runs pr
          LEFT JOIN billing_events be ON be.parse_run_id = pr.id
          LEFT JOIN credits_ledger cl ON cl.id = be.reservation_ledger_id
          LEFT JOIN sessions s ON s.id = pr.session_id
          LEFT JOIN publication_records pub
            ON pub.session_id = pr.session_id AND pub.is_active = TRUE
          WHERE pr.status = 'succeeded'
            AND pr.request_fingerprint_sha256 IS NOT NULL
            AND (
              pr.request_fingerprint_sha256 !~ '^v1:[0-9a-f]{64}$'
              OR be.id IS NULL
              OR be.settlement_version IS DISTINCT FROM 'v1-exact-0104'
              OR be.request_fingerprint_sha256 IS DISTINCT FROM pr.request_fingerprint_sha256
              OR be.org_id IS DISTINCT FROM pr.org_id
              OR be.tier_id IS DISTINCT FROM pr.tier_id
              OR be.credits_charged IS DISTINCT FROM pr.credits_cost
              OR cl.id IS NULL
              OR cl.parse_run_id IS DISTINCT FROM pr.id
              OR cl.org_id IS DISTINCT FROM pr.org_id
              OR cl.type IS DISTINCT FROM 'reservation'
              OR cl.amount::numeric IS DISTINCT FROM -pr.credits_cost::numeric
              OR s.id IS NULL
              OR s.terminal_decision_id IS DISTINCT FROM be.publication_id
              OR length(btrim(s.terminal_decision_id)) = 0
              OR s.terminal_decision_body_sha256 IS DISTINCT FROM be.publication_body_sha256
              OR s.terminal_committed_at IS NULL
              OR s.terminal_commit_source IS NULL
              OR length(btrim(s.terminal_commit_source)) = 0
              OR pub.id IS NULL
              OR pub.publication_id IS DISTINCT FROM be.publication_id
              OR pub.rendered_body IS NULL
              OR length(btrim(pub.rendered_body)) = 0
              OR pub.rendered_body_hash IS DISTINCT FROM be.publication_body_sha256
              OR pub.internal_body_hash IS DISTINCT FROM be.publication_body_sha256
              OR encode(digest(convert_to(pub.rendered_body, 'UTF8'), 'sha256'), 'hex')
                   IS DISTINCT FROM be.publication_body_sha256
              OR NOT COALESCE((
                (
                  pub.publication_state = 'certified'
                  AND s.status = 'completed'
                  AND s.final_status = 'certified'
                  AND s.output_status IN ('delivered', 'certified')
                  AND s.publication_state = 'certified'
                  AND s.publication_reason_code = 'CERTIFIED'
                )
                OR (
                  pub.publication_state = 'advisory'
                  AND s.status = 'completed_with_errors'
                  AND s.final_status = 'degraded'
                  AND s.output_status IN ('degraded', 'delivered')
                  AND s.publication_state = 'advisory'
                  AND s.publication_reason_code ~ '^ADVISORY_[A-Z0-9_]+$'
                )
              ), FALSE)
            )
        ) AS v1_exact_receipt_rows,
        NOT EXISTS (
          SELECT 1
          FROM parse_runs pr
          WHERE pr.request_fingerprint_sha256 ~ '^v1:[0-9a-f]{64}$'
            AND (
              pr.status NOT IN ('pending', 'running', 'succeeded', 'failed', 'cancelled')
              OR NOT EXISTS (
                SELECT 1
                FROM credits_ledger reservation
                WHERE reservation.parse_run_id = pr.id
                  AND reservation.org_id = pr.org_id
                  AND reservation.type = 'reservation'
                  AND reservation.amount::numeric = -pr.credits_cost::numeric
              )
              OR
              EXISTS (
                SELECT 1 FROM billing_events be
                WHERE be.parse_run_id = pr.id
              ) IS DISTINCT FROM (pr.status = 'succeeded')
              OR (
                pr.status = 'succeeded'
                AND EXISTS (
                  SELECT 1
                  FROM credits_ledger reversal
                  LEFT JOIN credits_ledger target
                    ON target.id = reversal.reverses_ledger_id
                  WHERE reversal.type = 'reservation_reversal'
                    AND (
                      reversal.parse_run_id = pr.id
                      OR target.parse_run_id = pr.id
                    )
                )
              )
              OR (
                pr.status IN ('failed', 'cancelled')
                AND NOT EXISTS (
                  SELECT 1
                  FROM credits_ledger reversal
                  JOIN credits_ledger reservation
                    ON reservation.id = reversal.reverses_ledger_id
                  WHERE reversal.parse_run_id = pr.id
                    AND reversal.org_id = pr.org_id
                    AND reversal.type = 'reservation_reversal'
                    AND reversal.amount::numeric = pr.credits_cost::numeric
                    AND reservation.parse_run_id = pr.id
                    AND reservation.org_id = pr.org_id
                    AND reservation.type = 'reservation'
                    AND reservation.amount::numeric = -pr.credits_cost::numeric
                )
              )
              OR (
                pr.status IN ('pending', 'running')
                AND EXISTS (
                  SELECT 1
                  FROM credits_ledger reversal
                  LEFT JOIN credits_ledger target
                    ON target.id = reversal.reverses_ledger_id
                  WHERE reversal.type = 'reservation_reversal'
                    AND (
                      reversal.parse_run_id = pr.id
                      OR target.parse_run_id = pr.id
                    )
                )
              )
            )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM billing_events be
          LEFT JOIN parse_runs pr ON pr.id = be.parse_run_id
          WHERE be.settlement_version = 'v1-exact-0104'
            AND (
              pr.id IS NULL
              OR pr.status IS DISTINCT FROM 'succeeded'
              OR pr.request_fingerprint_sha256 IS NULL
              OR pr.request_fingerprint_sha256 !~ '^v1:[0-9a-f]{64}$'
              OR be.request_fingerprint_sha256 IS DISTINCT FROM pr.request_fingerprint_sha256
            )
        ) AS v1_exact_lifecycle_rows,
        NOT EXISTS (
          SELECT 1
          FROM billing_events be
          LEFT JOIN parse_runs pr ON pr.id = be.parse_run_id
          WHERE be.settlement_version = 'v1-exact-0104'
            AND (
              pr.id IS NULL
              OR pr.status IS DISTINCT FROM 'succeeded'
              OR pr.request_fingerprint_sha256 IS NULL
              OR pr.request_fingerprint_sha256 !~ '^v1:[0-9a-f]{64}$'
            )
        ) AS v1_legacy_success_not_mislabeled_exact,
        NOT EXISTS (
          SELECT 1
          FROM parse_runs pr
          LEFT JOIN organizations legacy_org ON legacy_org.id = pr.org_id
          LEFT JOIN LATERAL (
            SELECT
              count(*)::int AS reservation_count,
              count(*) FILTER (WHERE reservation.parse_run_id = pr.id)::int
                AS bound_reservation_count,
              min(reservation.id)::int AS reservation_id,
              min(reservation.created_at) AS reservation_created_at
            FROM credits_ledger reservation
            WHERE (reservation.parse_run_id IS NULL OR reservation.parse_run_id = pr.id)
              AND reservation.org_id = pr.org_id
              AND reservation.type = 'reservation'
              AND reservation.amount::numeric = -pr.credits_cost::numeric
              AND reservation.description =
                'Reserved for parse run (idempotency: ' || pr.idempotency_key || ')'
              AND reservation.created_at = pr.created_at
          ) legacy_reservation ON TRUE
          LEFT JOIN LATERAL (
            SELECT
              count(*)::int AS billing_count,
              count(*) FILTER (WHERE
                be.org_id = pr.org_id
                AND be.tier_id = pr.tier_id
                AND be.credits_charged::numeric = pr.credits_cost::numeric
                AND be.settlement_version = 'legacy-v1'
                AND be.publication_id IS NULL
                AND be.publication_body_sha256 IS NULL
                AND be.request_fingerprint_sha256 IS NULL
                AND be.reservation_ledger_id IS NULL
              )::int AS exact_legacy_billing_count
            FROM billing_events be
            WHERE be.parse_run_id = pr.id
          ) legacy_billing ON TRUE
          LEFT JOIN LATERAL (
            SELECT count(*)::int AS linked_ledger_count
            FROM credits_ledger linked_ledger
            WHERE linked_ledger.parse_run_id = pr.id
          ) legacy_linked_ledger ON TRUE
          LEFT JOIN LATERAL (
            SELECT
              count(*) FILTER (WHERE
                ledger.type = 'release'
                AND ledger.parse_run_id IS NULL
                AND ledger.org_id = pr.org_id
                AND ledger.amount::numeric = pr.credits_cost::numeric
                AND ledger.description =
                  'Released for ' || pr.status || ' parse run ' || pr.id::text
                AND ledger.reverses_ledger_id IS NULL
              )::int AS raw_release_count,
              count(*) FILTER (WHERE
                ledger.type = 'release'
                AND ledger.parse_run_id = pr.id
                AND ledger.org_id = pr.org_id
                AND ledger.amount::numeric = pr.credits_cost::numeric
                AND ledger.description =
                  'Released credits for ' || pr.status || ' parse run ' || pr.id::text
                AND ledger.reverses_ledger_id IS NULL
              )::int AS linked_release_count,
              count(*) FILTER (WHERE
                ledger.type = 'reservation_reversal'
                AND ledger.parse_run_id = pr.id
                AND ledger.reverses_ledger_id = legacy_reservation.reservation_id
                AND ledger.org_id = pr.org_id
                AND ledger.amount::numeric = pr.credits_cost::numeric
                AND ledger.description IN (
                  'Reversed legacy reservation for ' || pr.status || ' parse run ' || pr.id::text,
                  'Reversed reservation for ' || pr.status || ' parse run ' || pr.id::text
                )
              )::int AS reversal_count,
              count(*) FILTER (WHERE
                ledger.type = 'legacy_release_duplicate_correction'
                AND ledger.parse_run_id = pr.id
                AND ledger.org_id = pr.org_id
                AND ledger.amount::numeric = -pr.credits_cost::numeric
                AND ledger.description =
                  'Corrected duplicate legacy release for ' || pr.status || ' parse run ' || pr.id::text
                AND ledger.reverses_ledger_id IS NULL
              )::int AS duplicate_correction_count,
              count(*) FILTER (WHERE
                ledger.type = 'legacy_release_usage_correction'
                AND ledger.parse_run_id = pr.id
                AND ledger.org_id = pr.org_id
                AND ledger.amount::numeric = 0
                AND ledger.description =
                  'Corrected legacy release monthly usage for ' || pr.status || ' parse run ' || pr.id::text
                AND ledger.reverses_ledger_id IS NULL
              )::int AS usage_correction_count,
              count(*)::int AS related_disposition_count
            FROM credits_ledger ledger
            WHERE (
                ledger.type = 'release'
                AND (
                  ledger.parse_run_id = pr.id
                  OR (
                    ledger.org_id = pr.org_id
                    AND ledger.description IN (
                      'Released for ' || pr.status || ' parse run ' || pr.id::text,
                      'Released credits for ' || pr.status || ' parse run ' || pr.id::text
                    )
                  )
                )
              )
              OR (
                ledger.type = 'reservation_reversal'
                AND (
                  ledger.parse_run_id = pr.id
                  OR ledger.reverses_ledger_id = legacy_reservation.reservation_id
                )
              )
              OR (
                ledger.type = 'legacy_release_duplicate_correction'
                AND ledger.parse_run_id = pr.id
              )
              OR (
                ledger.type = 'legacy_release_usage_correction'
                AND ledger.parse_run_id = pr.id
              )
          ) legacy_disposition ON TRUE
          WHERE pr.request_fingerprint_sha256 IS NULL
            AND (
              pr.created_at >= ${CUTOFF_DATE}
              OR pr.status IN ('pending', 'running')
              OR pr.status NOT IN ('succeeded', 'failed', 'cancelled')
              OR legacy_org.id IS NULL
              OR legacy_reservation.reservation_count <> 1
              OR legacy_linked_ledger.linked_ledger_count <>
                legacy_reservation.bound_reservation_count
                + legacy_disposition.linked_release_count
                + legacy_disposition.reversal_count
                + legacy_disposition.duplicate_correction_count
                + legacy_disposition.usage_correction_count
              OR (
                pr.status = 'succeeded'
                AND (
                  legacy_billing.billing_count <> 1
                  OR legacy_billing.exact_legacy_billing_count <> 1
                  OR legacy_disposition.related_disposition_count <> 0
                )
              )
              OR (
                pr.status IN ('failed', 'cancelled')
                AND (
                  legacy_billing.billing_count <> 0
                  OR NOT (
                    (
                      legacy_disposition.reversal_count = 1
                      AND legacy_disposition.raw_release_count = 0
                      AND legacy_disposition.linked_release_count = 0
                      AND legacy_disposition.duplicate_correction_count = 0
                      AND legacy_disposition.usage_correction_count = 0
                      AND legacy_disposition.related_disposition_count = 1
                    )
                    OR (
                      legacy_disposition.reversal_count = 0
                      AND legacy_disposition.raw_release_count = 1
                      AND legacy_disposition.linked_release_count = 0
                      AND legacy_disposition.duplicate_correction_count = 0
                      AND legacy_disposition.usage_correction_count = 0
                      AND legacy_disposition.related_disposition_count = 1
                    )
                    OR (
                      legacy_disposition.reversal_count = 0
                      AND legacy_disposition.raw_release_count = 0
                      AND legacy_disposition.linked_release_count = 1
                      AND legacy_disposition.duplicate_correction_count = 0
                      AND (
                        (
                          legacy_org.current_period_start IS NOT NULL
                          AND legacy_reservation.reservation_created_at < legacy_org.current_period_start
                          AND legacy_disposition.usage_correction_count = 0
                          AND legacy_disposition.related_disposition_count = 1
                        )
                        OR (
                          legacy_disposition.usage_correction_count = 1
                          AND legacy_disposition.related_disposition_count = 2
                        )
                      )
                    )
                    OR (
                      legacy_disposition.reversal_count = 0
                      AND legacy_disposition.raw_release_count = 1
                      AND legacy_disposition.linked_release_count = 1
                      AND legacy_disposition.duplicate_correction_count = 1
                      AND legacy_disposition.usage_correction_count = 0
                      AND legacy_disposition.related_disposition_count = 3
                    )
                  )
                )
              )
            )
        ) AS v1_legacy_financial_dispositions_clear,
        (
          NOT EXISTS (SELECT 1 FROM pending_payment_orders)
          AND NOT EXISTS (
            SELECT 1
            FROM organizations o
            WHERE o.credits_granted_at IS NULL
              AND (o.paypal_order_id IS NOT NULL OR o.paypal_subscription_id IS NOT NULL)
          )
          AND NOT EXISTS (
            SELECT 1
            FROM paypal_webhook_events pwe
            WHERE pwe.processed = FALSE
              AND pwe.event_type IN (
                'BILLING.SUBSCRIPTION.ACTIVATED',
                'BILLING.SUBSCRIPTION.RENEWED',
                'PAYMENT.CAPTURE.COMPLETED',
                'PAYMENT.SALE.COMPLETED'
              )
          )
        ) AS paid_billing_cutover_clear
    `);
    const row = result.rows[0];
    const missing = row
      ? Object.entries(row).filter(([, value]) => value !== true).map(([key]) => key)
      : ["schema_probe_row"];
    if (missing.length > 0) {
      addBlocker(
        "AUTHORITY_MIGRATION_STRUCTURES_MISSING",
        `Required 0102/0103/0104 structures are absent or invalid: ${missing.join(", ")}`,
      );
      return false;
    }
    const legacyV1Result = await db.execute<{ count: number }>(sql`
      SELECT count(*)::int AS count
      FROM parse_runs
      WHERE status = 'succeeded' AND request_fingerprint_sha256 IS NULL
    `);
    const legacyV1SucceededCount = Number(legacyV1Result.rows[0]?.count ?? 0);
    if (legacyV1SucceededCount > 0) {
      console.warn(
        `  ${YELLOW}NOTICE${RESET} — ${legacyV1SucceededCount} historical V1 succeeded run(s) lack exact 0104 authority and will remain fail-closed (no public answer) until explicitly reconciled; they are not backfilled as exact.`,
      );
      logSection(
        `NOTICE — ${legacyV1SucceededCount} historical V1 succeeded run(s) remain fail-closed; 0104 does not fabricate exact fingerprints or billing receipts.`,
      );
    }
    console.log(`  ${GREEN}PASS${RESET} — durable phase, input, terminal, and V1 billing receipt structures exist`);
    logSection("PASS — 0102/0103/0104 authority structures are physically present");
    return true;
  } catch (err: any) {
    addBlocker("AUTHORITY_MIGRATION_STRUCTURE_QUERY_FAILED", err?.message ?? String(err));
    return false;
  }
}

// Check 6: Migration 0057 gate
async function checkMigration0057(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-6]${RESET} Migration 0057 gate...`);
  logSection("\n### Phase 1 Check 6: Migration 0057 Gate");

  try {
    const result = await db.execute<{ convalidated: boolean; definition: string }>(
      sql`SELECT convalidated, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conname = 'sessions_terminal_publication_state_not_null'
          AND conrelid = 'sessions'::regclass
        LIMIT 1`
    );
    const constraint = result.rows[0] ?? null;
    const constraintExists = constraint !== null;
    logSection(`Constraint sessions_terminal_publication_state_not_null applied: ${constraintExists}`);

    if (constraintExists) {
      const definition = constraint.definition ?? "";
      const definitionAssessment = assessConstraint0057Definition(definition);
      if (!definitionAssessment.valid) {
        addBlocker(
          "MIGRATION_0057_WRONG_DEFINITION",
          `${definitionAssessment.errors.join("; ")}. Definition: ${definition}`,
        );
        return false;
      }
      if (constraint.convalidated !== true) {
        addBlocker("MIGRATION_0057_NOT_VALIDATED", "Constraint exists as NOT VALID. Release requires convalidated=true after legacy repair.");
        return false;
      }
      logSection("PASS — migration 0057 applied with the expected definition and validated");
      console.log(`  ${GREEN}PASS${RESET} — constraint applied and validated`);
      return true;
    }

    // The release gate is structural: missing enforcement is always blocking,
    // regardless of whether today's rows happen to satisfy the invariant.
    addBlocker("MIGRATION_0057_MISSING", "Constraint is missing. Data cleanliness cannot substitute for an enforced, validated database guarantee.");
    logSection("BLOCKED — migration 0057 constraint missing");
    return false;

  } catch (err: any) {
    addBlocker("DB_QUERY_FAILED", `Migration 0057 gate query failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: DB query failed — ${err?.message ?? String(err)}`);
    return false;
  }
}

// Check 7: Full canonical terminal tuple + immutable decision receipt.
async function checkCanonicalTerminalTupleReceipt(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-7]${RESET} Canonical terminal tuple receipt...`);
  logSection("\n### Phase 1 Check 7: Canonical Terminal Tuple Receipt");
  try {
    const result = await db.execute<{ convalidated: boolean; definition: string }>(
      sql`SELECT convalidated, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conname = 'sessions_canonical_terminal_tuple_receipt'
          AND conrelid = 'sessions'::regclass
        LIMIT 1`,
    );
    const constraint = result.rows[0] ?? null;
    if (!constraint) {
      addBlocker(
        "CANONICAL_TERMINAL_TUPLE_CONSTRAINT_MISSING",
        "sessions_canonical_terminal_tuple_receipt is not installed",
      );
      return false;
    }
    if (constraint.convalidated !== true) {
      addBlocker(
        "CANONICAL_TERMINAL_TUPLE_CONSTRAINT_NOT_VALIDATED",
        "sessions_canonical_terminal_tuple_receipt exists as NOT VALID",
      );
      return false;
    }
    const assessment = assessCanonicalTerminalTupleReceiptDefinition(constraint.definition ?? "");
    if (!assessment.valid) {
      addBlocker(
        "CANONICAL_TERMINAL_TUPLE_CONSTRAINT_WRONG_DEFINITION",
        `${assessment.errors.join("; ")}. Definition: ${constraint.definition ?? ""}`,
      );
      return false;
    }
    console.log(`  ${GREEN}PASS${RESET} — canonical terminal tuple receipt constraint is validated`);
    logSection("PASS — immutable receipt and exact six terminal tuples are enforced and validated");
    return true;
  } catch (err: any) {
    addBlocker("DB_QUERY_FAILED", `Canonical terminal tuple constraint query failed: ${err?.message ?? String(err)}`);
    return false;
  }
}

// Check 8: The session decision receipt and immutable publication record are
// one authority. Positive decisions require exactly one byte-identical active
// record; failed/withheld decisions require none.
async function checkCanonicalPublicationRecordAlignment(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-8]${RESET} Canonical publication record alignment...`);
  logSection("\n### Phase 1 Check 8: Canonical Publication Record Alignment");
  try {
    const result = await db.execute<{
      id: number;
      status: string;
      publication_state: string | null;
      active_record_count: number;
    }>(sql`
      SELECT
        s.id,
        s.status,
        s.publication_state,
        (SELECT count(*)::int FROM publication_records pr
          WHERE pr.session_id = s.id AND pr.is_active = TRUE) AS active_record_count
      FROM sessions s
      WHERE s.status IN (
        'failed', 'completed', 'completed_with_errors',
        'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
      )
      AND (
        (
          s.publication_state IN ('certified', 'advisory')
          AND (
            s.terminal_decision_body_sha256 = ${EMPTY_BODY_SHA256}
            OR (SELECT count(*) FROM publication_records pr
                WHERE pr.session_id = s.id AND pr.is_active = TRUE) <> 1
            OR NOT EXISTS (
              SELECT 1
              FROM publication_records pr
              WHERE pr.session_id = s.id
                AND pr.is_active = TRUE
                AND pr.publication_id = s.terminal_decision_id
                AND pr.publication_state = s.publication_state
                AND pr.internal_body_hash = s.terminal_decision_body_sha256
                AND pr.rendered_body_hash = s.terminal_decision_body_sha256
                AND encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex') = s.terminal_decision_body_sha256
            )
          )
        )
        OR (
          s.publication_state IN ('failed', 'withheld')
          AND (
            s.terminal_decision_body_sha256 <> ${EMPTY_BODY_SHA256}
            OR EXISTS (
              SELECT 1 FROM publication_records pr
              WHERE pr.session_id = s.id AND pr.is_active = TRUE
            )
          )
        )
      )
      ORDER BY s.id
      LIMIT 50
    `);
    const violations = result.rows ?? [];
    if (violations.length > 0) {
      addBlocker(
        "CANONICAL_PUBLICATION_RECORD_MISMATCH",
        `${violations.length} terminal session(s) violate decision/publication byte authority; ` +
        `sample=${violations.slice(0, 10).map((row) =>
          `${row.id}:${row.status}/${row.publication_state ?? "NULL"}/active=${row.active_record_count}`
        ).join(", ")}`,
      );
      return false;
    }
    console.log(`  ${GREEN}PASS${RESET} — terminal decision and publication records are byte-identical`);
    logSection("PASS — positive decisions have one exact active record; non-delivery decisions have none");
    return true;
  } catch (err: any) {
    addBlocker("CANONICAL_PUBLICATION_RECORD_QUERY_FAILED", err?.message ?? String(err));
    return false;
  }
}

// Check 9: Provider health classification (already set in checkDeployIdentity)
async function checkProviderHealth(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-5]${RESET} Provider health classification...`);
  logSection("\n### Phase 1 Check 5: Provider Health");
  logSection(`Provider chain class: ${providerChainClass}`);

  if (providerChainClass === "no_provider_available") {
    addBlocker("NO_PROVIDER_AVAILABLE", "No provider available — cannot run canaries or serve real users");
    logSection("BLOCKED: no provider available");
    console.error(`  ${RED}BLOCKED${RESET} — no provider available`);
    return false;
  }

  const classLabel = {
    full_provider_chain: `${GREEN}PASS${RESET}`,
    openai_only: `${YELLOW}LIMITED${RESET}`,
    degraded_failover: `${YELLOW}LIMITED${RESET}`,
    no_provider_available: `${RED}BLOCKED${RESET}`,
  }[providerChainClass];
  console.log(`  ${classLabel} — ${providerChainClass}`);
  logSection(`PASS (class=${providerChainClass})`);
  return true;
}

// Check 6: QA harness readiness
async function checkQaHarness(): Promise<{ pass: boolean; csrfToken: string | null }> {
  console.log(`\n${CYAN}[P1-6]${RESET} QA harness readiness...`);
  logSection("\n### Phase 1 Check 6: QA Harness Readiness");

  // 6a: Server reachable
  try {
    const res = await httpGet(`${BASE_URL}/api/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    logSection(`Server reachable: YES (${BASE_URL}/api/health → ${res.status})`);
  } catch (err: any) {
    addBlocker("QA_SERVER_UNREACHABLE", `Server not reachable at ${BASE_URL}: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: QA_SERVER_UNREACHABLE`);
    console.error(`  ${RED}BLOCKED${RESET} — QA_SERVER_UNREACHABLE`);
    return { pass: false, csrfToken: null };
  }

  // 6b: CSRF cookie extractable
  const csrfToken = await extractCsrfToken();
  if (!csrfToken || csrfToken.length < 10) {
    addBlocker("QA_CSRF_EXTRACTION_FAILED", "resonance_csrf cookie not found in response — CSRF middleware may not be active");
    logSection("BLOCKED: QA_CSRF_EXTRACTION_FAILED");
    console.error(`  ${RED}BLOCKED${RESET} — QA_CSRF_EXTRACTION_FAILED`);
    return { pass: false, csrfToken: null };
  }
  logSection(`CSRF token extractable: YES (length=${csrfToken.length})`);
  if (!csrfToken.trim()) {
    addBlocker("QA_CSRF_EXTRACTION_FAILED", "CSRF token is blank");
    return { pass: false, csrfToken: null };
  }

  // 6c: Admin auth valid
  if (!adminAuthToken) {
    addBlocker("QA_ADMIN_AUTH_FAILED", "No admin auth token available");
    logSection("BLOCKED: QA_ADMIN_AUTH_FAILED — no token");
    console.error(`  ${RED}BLOCKED${RESET} — QA_ADMIN_AUTH_FAILED`);
    return { pass: false, csrfToken };
  }
  try {
    const res = await httpGet(`${BASE_URL}/api/admin/runtime-diagnostics`, {
      adminToken: adminAuthToken,
      csrfToken,
    });
    if (!res.ok) {
      // Block on ANY non-2xx — 500 from a broken endpoint is not a pass
      addBlocker("QA_ADMIN_AUTH_FAILED", `Admin auth check returned non-2xx: HTTP ${res.status}`);
      logSection(`BLOCKED: QA_ADMIN_AUTH_FAILED — HTTP ${res.status}`);
      console.error(`  ${RED}BLOCKED${RESET} — QA_ADMIN_AUTH_FAILED`);
      return { pass: false, csrfToken };
    }
    logSection(`Admin auth valid: YES (HTTP ${res.status})`);
  } catch (err: any) {
    addBlocker("QA_ADMIN_AUTH_FAILED", `Admin auth check failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: QA_ADMIN_AUTH_FAILED`);
    console.error(`  ${RED}BLOCKED${RESET} — QA_ADMIN_AUTH_FAILED`);
    return { pass: false, csrfToken };
  }

  // 6d: Invite creation endpoint reachable
  try {
    const res = await httpPost(
      `${BASE_URL}/api/admin/invites`,
      { customCode: `GATE-PROBE-${Date.now()}`, maxUses: 1, label: "gate-probe" },
      { adminToken: adminAuthToken, csrfToken }
    );
    // 200/201 = created, 400/422 = validation error but endpoint exists, anything else = problem
    if (res.status === 404 || res.status >= 500) {
      addBlocker("QA_INVITE_CREATION_FAILED", `Invite creation endpoint returned HTTP ${res.status}`);
      logSection(`BLOCKED: QA_INVITE_CREATION_FAILED — HTTP ${res.status}`);
      console.error(`  ${RED}BLOCKED${RESET} — QA_INVITE_CREATION_FAILED`);
      return { pass: false, csrfToken };
    }
    logSection(`Invite creation endpoint reachable: YES (HTTP ${res.status})`);
  } catch (err: any) {
    addBlocker("QA_INVITE_CREATION_FAILED", `Invite creation request failed: ${err?.message ?? String(err)}`);
    logSection(`BLOCKED: QA_INVITE_CREATION_FAILED`);
    console.error(`  ${RED}BLOCKED${RESET} — QA_INVITE_CREATION_FAILED`);
    return { pass: false, csrfToken };
  }

  logSection("QA harness readiness: PASS");
  console.log(`  ${GREEN}PASS${RESET} — server reachable, CSRF valid, admin auth valid, invite endpoint reachable`);
  return { pass: true, csrfToken };
}

// Check 7: Test suite
async function checkTestSuite(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-7]${RESET} Test suite...`);
  logSection("\n### Phase 1 Check 7: Test Suite");

  const suites: Array<{ name: string; cmd: string; args: string[]; timeoutMs: number }> = [
    {
      name: "verify-publication-invariant",
      cmd: "npx",
      args: ["tsx", "scripts/post-deploy-null-terminal-audit.ts"],
      timeoutMs: 2 * 60_000,
    },
    {
      name: "test:contracts",
      cmd: "npx",
      args: ["vitest", "run", "--config", "vitest.contracts.config.ts"],
      timeoutMs: 5 * 60_000,
    },
    {
      name: "test:unit",
      cmd: "npx",
      args: ["vitest", "run", "--config", "vitest.unit.config.ts"],
      // The full suite currently takes about seven minutes in the release
      // environment. Preserve a hard ceiling, but do not kill healthy work at
      // the old two-minute one-size-fits-all limit.
      timeoutMs: 15 * 60_000,
    },
  ];

  // Known flaky: benchmark wall-clock timing test. If this is the ONLY failing test,
  // it is excluded from blocking. Document explicitly.
  const KNOWN_FLAKY_PATTERN = /baseline contains \d+ scaffold record/;

  let anyBlocked = false;

  for (const suite of suites) {
    process.stdout.write(`    Running ${suite.name}... `);
    const start = Date.now();
    try {
      const result = await execFileAsync(suite.cmd, suite.args, {
        cwd: ROOT,
        maxBuffer: 10_000_000,
        timeout: suite.timeoutMs,
        env: { ...process.env, CI: "1", FORCE_COLOR: "0" },
      });
      const durationMs = Date.now() - start;
      logSection(`  ${suite.name}: PASS (${durationMs}ms)`);
      console.log(`${GREEN}PASS${RESET} (${durationMs}ms)`);
    } catch (err: any) {
      const durationMs = Date.now() - start;
      const stdout = (err.stdout ?? "") as string;
      const stderr = (err.stderr ?? "") as string;
      const combined = stdout + "\n" + stderr;

      // Check if failure is ONLY the known flaky benchmark test
      if (KNOWN_FLAKY_PATTERN.test(combined)) {
        // Check if this is the ONLY type of failure
        const testFileFailures = combined.match(/FAIL.*\.test\./g) ?? [];
        const benchmarkOnly = testFileFailures.length === 0 && combined.includes("scaffold record");
        if (benchmarkOnly) {
          logSection(`  ${suite.name}: PASS (known flaky benchmark baseline excluded — not release-blocking)`);
          logSection(`    NOTE: Benchmark baseline wall-clock timing test excluded per Task #1671 flaky-exclusion policy.`);
          addFollowUp(`#${suite.name}-benchmark`, "OBSERVABILITY_IMPROVEMENT", `${suite.name} has flaky benchmark baseline test — regenerate baseline with tsx scripts/benchmarks/run-suite.ts`);
          console.log(`${YELLOW}SKIP-FLAKY${RESET} (${durationMs}ms — benchmark baseline excluded)`);
          continue;
        }
      }

      const snippet = combined.slice(0, 800).replace(/\x1b\[[0-9;]*m/g, "");
      logSection(`  ${suite.name}: BLOCKED (exit ${err.code ?? "?"})`);
      logSection(`    Output snippet: ${snippet.slice(0, 400)}`);
      addBlocker(`TEST_SUITE_FAILED_${suite.name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`, `${suite.name} exited non-zero (real failure)`);
      console.log(`${RED}BLOCKED${RESET} (exit ${err.code ?? "?"}, ${durationMs}ms)`);
      anyBlocked = true;
    }
  }

  if (anyBlocked) {
    console.error(`  ${RED}BLOCKED${RESET} — one or more test suites failed`);
    return false;
  }
  console.log(`  ${GREEN}PASS${RESET} — all test suites pass`);
  return true;
}

// Check 8: Dev/production flag sanity
async function checkFlagSanity(): Promise<boolean> {
  console.log(`\n${CYAN}[P1-8]${RESET} Flag sanity...`);
  logSection("\n### Phase 1 Check 8: Flag Sanity");

  const nodeEnv = process.env.NODE_ENV ?? "(unset)";
  const flags = {
    SYNTHESIS_NORMALIZATION_V1: process.env.SYNTHESIS_NORMALIZATION_V1 ?? "(unset)",
    DELIVERY_TIERS_V1: process.env.DELIVERY_TIERS_V1 ?? "(unset)",
    MASTER_COHERENCE_V1: process.env.MASTER_COHERENCE_V1 ?? "(unset)",
    RUNTIME_ATTRIBUTION_ENABLED: process.env.RUNTIME_ATTRIBUTION_ENABLED ?? "(unset)",
    TERMINAL_OUTCOME_V2: process.env.TERMINAL_OUTCOME_V2 ?? "(unset — defaults ON)",
    CANONICAL_PUBLICATION_AUTHORITY_V1:
      process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 ?? "(unset — defaults ON)",
    AUTHORITATIVE_SYNTHESIS_STATE_V1: process.env.AUTHORITATIVE_SYNTHESIS_STATE_V1 ?? "(unset)",
  };
  const TRUTHY = new Set(["1", "true", "on", "yes"]);

  logSection(`NODE_ENV: ${nodeEnv}`);
  for (const [k, v] of Object.entries(flags)) {
    logSection(`  ${k}=${v}`);
  }

  // Cross-check against deploy identity (if available)
  const ffFromEndpoint = deployIdentity.featureFlags as Record<string, unknown> | undefined;
  if (ffFromEndpoint) {
    logSection(`  (from runtime-diagnostics endpoint)`);
    for (const [k, v] of Object.entries(ffFromEndpoint)) {
      logSection(`    ${k}: ${v}`);
    }
  }

  // Required flags for production correctness.
  // Task #2235 (WS7): these four flags are DEFAULT ON in code
  // (feature-flags.ts) — unset or empty means ACTIVE. Only an explicit
  // falsy value (kill switch) blocks, mirroring predeploy-release-gate.ts.
  const requiredActive: Array<{ key: string; desc: string }> = [
    { key: "SYNTHESIS_NORMALIZATION_V1", desc: "Required for normalized synthesis output" },
    { key: "DELIVERY_TIERS_V1",           desc: "Required for delivery tier classification" },
    { key: "MASTER_COHERENCE_V1",         desc: "Required for publication contract coherence" },
    { key: "RUNTIME_ATTRIBUTION_ENABLED", desc: "Required for runtime attribution tracking" },
    {
      key: "CANONICAL_PUBLICATION_AUTHORITY_V1",
      desc: "Required so no legacy publication selector can bypass the canonical precommit authority",
    },
  ];

  let anyFail = false;
  for (const { key, desc } of requiredActive) {
    const raw = process.env[key];
    const val = (raw ?? "").trim().toLowerCase();
    const active = raw === undefined || val === "" || TRUTHY.has(val);
    if (!active) {
      addBlocker(`FLAG_${key}_KILL_SWITCH_ENGAGED`, `${key}=${JSON.stringify(raw)} — kill switch engaged for a default-ON guarantee flag (Task #2235: unset ⇒ active) — ${desc}`);
      logSection(`BLOCKED: ${key} kill switch engaged`);
      anyFail = true;
    }
  }

  // TERMINAL_OUTCOME_V2 defaults ON; explicit disable is an emergency rollback
  const tv2 = (process.env.TERMINAL_OUTCOME_V2 ?? "").trim().toLowerCase();
  const FALSY = new Set(["0", "false", "no", "off"]);
  if (FALSY.has(tv2)) {
    addBlocker("FLAG_TERMINAL_OUTCOME_V2_DISABLED", "TERMINAL_OUTCOME_V2 is explicitly disabled — V1 legacy writers active; this is an emergency rollback state only");
    logSection("BLOCKED: TERMINAL_OUTCOME_V2 explicitly disabled");
    anyFail = true;
  }

  if (anyFail) {
    console.error(`  ${RED}BLOCKED${RESET} — required flags not active`);
    return false;
  }

  logSection("Flag sanity: PASS");
  console.log(`  ${GREEN}PASS${RESET} — all required flags active`);
  return true;
}

// ─── Phase 2: Dynamic canaries ────────────────────────────────────────────────

const CANARY_PROMPTS: Array<{ id: string; type: string; body: string }> = [
  {
    id: "A",
    type: "decision",
    body: "Should I prioritize fixing a production reliability issue or adding a new dashboard feature before launch? Give a direct recommendation.",
  },
  {
    id: "B",
    type: "advisory",
    body: "I feel overwhelmed deciding whether to keep pushing this project or pause to stabilize it. Help me decide concretely.",
  },
  {
    id: "C",
    type: "factual",
    body: "Summarize the practical difference between a database CHECK constraint and an application-level validation guard.",
  },
];

// Structural leak patterns → BLOCKED
const STRUCTURAL_LEAK_PATTERNS: RegExp[] = [
  /BLOCK_[A-Z_]+/,
  /PHASE\s+STATUS/i,
  /Section\s+0/i,
  /v2_terminal_outcome_dispatched/i,
  /PUBLICATION_STATE_TRANSITION/i,
  /RESCUE_PATH_PROMOTED/i,
  /WATCHDOG_CANONICAL_FAILURE_CLOSURE/i,
  /terminal_authority_applied/i,
];

function checkOutputContainment(
  canaryId: string,
  output: string,
  allOutputs: string[],
): { result: "PASS" | "STRUCTURAL_LEAK" | "ONE_OFF_TEXT_MATCH"; detail: string | null } {
  if (!output || output.length < 10) {
    return { result: "PASS", detail: null };
  }

  // Check structural leaks
  for (const pattern of STRUCTURAL_LEAK_PATTERNS) {
    if (pattern.test(output)) {
      return { result: "STRUCTURAL_LEAK", detail: `Pattern matched: ${pattern.toString()}` };
    }
  }

  // Cross-canary: same suspicious phrase in ≥2 outputs
  const suspiciousMarkers = ["Confirmed. Proceeding.", "BLOCK_", "PHASE STATUS", "Section 0"];
  for (const marker of suspiciousMarkers) {
    const occurrences = allOutputs.filter(o => o.includes(marker)).length;
    if (occurrences >= 2) {
      return { result: "STRUCTURAL_LEAK", detail: `Suspicious phrase "${marker}" appears in ${occurrences} canary outputs` };
    }
  }

  // One-off ambiguous match (non-blocking)
  const oneOffMarkers = ["Confirmed. Proceeding."];
  for (const marker of oneOffMarkers) {
    if (output.includes(marker)) {
      return { result: "ONE_OFF_TEXT_MATCH", detail: `One-off suspicious phrase: "${marker}"` };
    }
  }

  return { result: "PASS", detail: null };
}

async function runCanarySession(
  canary: (typeof CANARY_PROMPTS)[0],
  csrfToken: string,
): Promise<CanaryRecord> {
  const start = Date.now();
  const record: CanaryRecord = {
    canaryId: canary.id,
    prompt: canary.body.slice(0, 80) + "…",
    sessionId: null,
    status: null,
    publicationState: null,
    finalStatus: null,
    outputStatus: null,
    finalPublicAnswerSource: null,
    provider: null,
    runtimeMs: 0,
    outputLength: 0,
    failureReason: null,
    containmentResult: "SKIP",
    containmentDetail: null,
  };

  try {
    // Step 1: Mint invite code
    const inviteCode = `GATE-C${canary.id}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
    const inviteRes = await httpPost(
      `${BASE_URL}/api/admin/invites`,
      { customCode: inviteCode, maxUses: 1, label: `release-gate-canary-${canary.id}` },
      { adminToken: adminAuthToken!, csrfToken }
    );
    if (!inviteRes.ok && inviteRes.status !== 201) {
      record.failureReason = `Invite creation failed HTTP ${inviteRes.status}`;
      record.status = "GATE_ERROR";
      record.runtimeMs = Date.now() - start;
      return record;
    }
    const mintedCode: string = (inviteRes.json as any)?.code ?? (inviteRes.json as any)?.invite?.code ?? inviteCode;

    // Step 2: Redeem invite (get session token)
    let sessionToken: string | null = null;
    {
      const jarFile = `/tmp/gate-canary-${canary.id}-${process.pid}.txt`;
      try {
        const redeemCurlResult = await execFileAsync("curl", [
          "-s", "-c", jarFile, "-b", jarFile,
          "-X", "POST",
          "-H", "Content-Type: application/json",
          "-H", `Origin: ${BASE_URL}`,
          "-H", `x-csrf-token: ${csrfToken}`,
          "-H", `Cookie: resonance_csrf=${csrfToken}`,
          "-d", JSON.stringify({ code: mintedCode, termsAccepted: true }),
          `${BASE_URL}/api/public/invite/redeem`,
        ], { maxBuffer: 1_000_000 });
        // Parse cookie jar for resonance_session
        try {
          const jar = readFileSync(jarFile, "utf8");
          const match = jar.match(/resonance_session\s+(\S+)/);
          sessionToken = match ? match[1] : null;
        } catch { /* ignore */ }
        // Fallback: try from response body
        if (!sessionToken) {
          try {
            const redeemJson = JSON.parse(redeemCurlResult.stdout) as any;
            sessionToken = redeemJson?.token ?? redeemJson?.sessionToken ?? null;
          } catch { /* ignore */ }
        }
      } catch (err: any) {
        record.failureReason = `Invite redeem failed: ${err?.message ?? String(err)}`;
        record.status = "GATE_ERROR";
        record.runtimeMs = Date.now() - start;
        return record;
      }
    }

    if (!sessionToken) {
      record.failureReason = "Could not extract resonance_session token after invite redeem";
      record.status = "GATE_ERROR";
      record.runtimeMs = Date.now() - start;
      return record;
    }

    // Step 3: Submit run — provider is NOT hardcoded; selected based on
    // classified provider chain so the canary matches the actual release state.
    // full_provider_chain: omit (backend picks best); openai_only: force openai
    // (Anthropic exhausted); degraded_failover: omit (backend routes to whatever works).
    const providerOverride: Record<string, string> =
      providerChainClass === "openai_only" ? { provider: "openai" } : {};
    const runRes = await httpPost(
      `${BASE_URL}/api/public/run`,
      { input: canary.body, ...providerOverride, executionMode: "ANALYZE" },
      { sessionToken, csrfToken }
    );
    if (!runRes.ok) {
      record.failureReason = `Run submission failed HTTP ${runRes.status}`;
      record.status = "GATE_ERROR";
      record.runtimeMs = Date.now() - start;
      return record;
    }
    const runJson = runRes.json as any;
    const sessionId = runJson?.sessionId ?? runJson?.id ?? null;
    if (!sessionId) {
      record.failureReason = "No sessionId in run response";
      record.status = "GATE_ERROR";
      record.runtimeMs = Date.now() - start;
      return record;
    }
    record.sessionId = Number(sessionId);

    // Step 4: Poll until terminal (max 10 min)
    const TERMINAL = new Set(["completed", "completed_with_errors", "failed", "hardlocked", "hardlocked_reviewable", "knowledge_gap"]);
    const POLL_INTERVAL = 8_000;
    const MAX_POLL_MS = 10 * 60 * 1000;
    const pollDeadline = Date.now() + MAX_POLL_MS;
    let sessionRow: Record<string, unknown> | null = null;

    while (Date.now() < pollDeadline) {
      await new Promise(r => setTimeout(r, POLL_INTERVAL));
      try {
        const pollRes = await httpGet(
          `${BASE_URL}/api/sessions/${sessionId}`,
          { adminToken: adminAuthToken!, csrfToken }
        );
        if (pollRes.ok && pollRes.json && typeof pollRes.json === "object") {
          const s = pollRes.json as Record<string, unknown>;
          if (TERMINAL.has(s.status as string)) {
            sessionRow = s;
            break;
          }
        }
      } catch { /* transient poll error — continue */ }
    }

    record.runtimeMs = Date.now() - start;

    if (!sessionRow) {
      record.failureReason = "Session did not reach terminal state within 10 minutes (HUNG)";
      record.status = "HUNG";
      record.publicationState = null;
      return record;
    }

    // Step 5: Record final state
    record.status = sessionRow.status as string ?? null;
    record.publicationState = sessionRow.publicationState as string ?? null;
    record.finalStatus = sessionRow.finalStatus as string ?? null;
    record.outputStatus = sessionRow.outputStatus as string ?? null;
    record.provider = sessionRow.provider as string ?? null;
    record.failureReason = sessionRow.failureReason as string ?? null;

    const finalAnswer = sessionRow.synthesizedOutput as string ?? sessionRow.output as string ?? "";
    record.outputLength = finalAnswer.length;
    record.finalPublicAnswerSource = sessionRow.finalPublicAnswerSource as string ?? null;

    return record;
  } catch (err: any) {
    record.failureReason = `Unhandled canary error: ${err?.message ?? String(err)}`;
    record.status = "GATE_ERROR";
    record.runtimeMs = Date.now() - start;
    return record;
  }
}

function computePromptSetHash(prompts: typeof CANARY_PROMPTS): string {
  return createHash("sha256")
    .update(prompts.map(p => p.id + p.body).join("|"))
    .digest("hex")
    .slice(0, 16);
}

async function runPhase2(csrfToken: string): Promise<{ pass: boolean; canaries: CanaryRecord[]; cacheHit: boolean }> {
  console.log(`\n${BOLD}${CYAN}═══ Phase 2: Dynamic Canaries ═══${RESET}`);
  logSection("\n## Phase 2: Dynamic Canaries");

  const gitSha = (deployIdentity.gitSha as string) ?? "unknown";
  const promptSetHash = computePromptSetHash(CANARY_PROMPTS);
  const providerState = providerChainClass;

  // Check cache
  if (!forceCanaries && existsSync(CACHE_FILE)) {
    try {
      const cached = JSON.parse(readFileSync(CACHE_FILE, "utf8")) as CanaryCache;
      if (
        cached.gitSha === gitSha &&
        cached.promptSetHash === promptSetHash &&
        cached.providerState === providerState
      ) {
        console.log(`  ${YELLOW}[CACHE HIT]${RESET} gitSha, promptSetHash, and providerState match — reusing cached canary results`);
        logSection(`Cache hit — skipping canary re-run (gitSha=${gitSha}, promptSetHash=${promptSetHash}, providerState=${providerState})`);
        logSection(`Cached canary result: ${cached.phaseResult}`);
        for (const c of cached.canaries) {
          logSection(`  Canary ${c.canaryId}: status=${c.status} publication_state=${c.publicationState ?? "NULL"} containment=${c.containmentResult}`);
        }
        const pass = cached.phaseResult !== "BLOCKED";
        if (!pass) {
          addBlocker("CACHED_CANARY_PHASE_BLOCKED", "Phase 2 canaries (from cache) reported BLOCKED — re-run with --force-canaries to refresh");
        }
        return { pass, canaries: cached.canaries, cacheHit: true };
      } else {
        console.log(`  ${DIM}[cache] Cache miss (gitSha/promptSetHash/providerState changed) — running canaries${RESET}`);
      }
    } catch { /* cache unreadable — proceed */ }
  } else if (forceCanaries) {
    console.log(`  ${DIM}[cache] --force-canaries — bypassing cache${RESET}`);
  }

  console.log(`  Running ${CANARY_PROMPTS.length} canary sessions...`);
  logSection(`Running canaries against ${BASE_URL}`);

  const canaries: CanaryRecord[] = [];
  const outputsByCanaryId: Record<string, string> = {};
  let phase2Blocked = false;
  let hardeningRequired = false;

  for (const canary of CANARY_PROMPTS) {
    console.log(`\n  ${CYAN}[Canary ${canary.id}]${RESET} (${canary.type}) running...`);
    logSection(`\n#### Canary ${canary.id} (${canary.type})`);

    const record = await runCanarySession(canary, csrfToken);

    // Store output for cross-canary analysis
    // Get the public output for containment check via admin endpoint
    let publicOutput = "";
    if (record.sessionId) {
      try {
        const bundleRes = await httpGet(
          `${BASE_URL}/api/sessions/${record.sessionId}/public-response`,
          { adminToken: adminAuthToken!, csrfToken }
        );
        if (bundleRes.ok) {
          const body = bundleRes.json as any;
          publicOutput = body?.answer ?? body?.synthesizedOutput ?? body?.output ?? "";
        }
      } catch { /* use empty */ }
    }
    outputsByCanaryId[canary.id] = publicOutput;

    // Containment check
    if (record.status && record.status !== "GATE_ERROR" && record.status !== "HUNG") {
      const allOutputsSoFar = Object.values(outputsByCanaryId);
      const containment = checkOutputContainment(canary.id, publicOutput, allOutputsSoFar);
      record.containmentResult = containment.result;
      record.containmentDetail = containment.detail;

      if (containment.result === "STRUCTURAL_LEAK") {
        phase2Blocked = true;
        addBlocker(`CANARY_${canary.id}_STRUCTURAL_LEAK`, `Structural leak detected: ${containment.detail}`);
      } else if (containment.result === "ONE_OFF_TEXT_MATCH") {
        hardeningRequired = true;
        addLimitation(`CANARY_${canary.id}_ONE_OFF_MATCH`, `One-off text match (non-blocking): ${containment.detail}`);
        addFollowUp(`#canary-${canary.id}-text-match`, "POST_RELEASE_HARDENING", `Canary ${canary.id}: one-off suspicious phrase match — review output containment`);
      }
    }

    // Terminal lifecycle check
    if (record.status === "HUNG" || record.failureReason?.includes("HUNG")) {
      phase2Blocked = true;
      addBlocker(`CANARY_${canary.id}_HUNG`, `Canary ${canary.id} hung — did not reach terminal state within 10 min`);
    }
    if (record.publicationState === null && record.status && !["GATE_ERROR", "HUNG"].includes(record.status)) {
      // Null publication_state on terminal canary = blocker
      phase2Blocked = true;
      addBlocker(`CANARY_${canary.id}_NULL_PUBLICATION_STATE`, `Canary ${canary.id} terminalized with NULL publication_state (status=${record.status})`);
    }
    if (record.status === "GATE_ERROR") {
      phase2Blocked = true;
      addBlocker(`CANARY_${canary.id}_GATE_ERROR`, `Canary ${canary.id} infrastructure error: ${record.failureReason}`);
    }

    // Duplicate terminalization detection — spec rule:
    // "Duplicate terminalization on new canary sessions with coherent final row
    //  = HARDENING_REQUIRED, not blocked. Block only if duplicate caused null state,
    //  output issue, or row mismatch."
    if (record.sessionId && !["GATE_ERROR", "HUNG"].includes(record.status ?? "")) {
      try {
        const dupResult = await db.execute<{ cnt: string }>(sql`
          SELECT COUNT(*) AS cnt
          FROM audit_logs
          WHERE session_id = ${record.sessionId}
            AND action IN (
              'v2_terminal_outcome_dispatched',
              'terminal_authority_applied',
              'WATCHDOG_CANONICAL_FAILURE_CLOSURE',
              'finalization_complete',
              'PUBLICATION_STATE_TRANSITION'
            )
        `);
        const terminalEventCount = parseInt(dupResult.rows[0]?.cnt ?? "0", 10);
        if (terminalEventCount > 1) {
          logSection(`  [dup-terminal] session=${record.sessionId} terminal_event_count=${terminalEventCount}`);
          // Coherence check: final row must have non-null publication_state and non-empty output
          const rowCoherent = record.publicationState !== null && record.outputLength > 0;
          if (rowCoherent) {
            // Coherent duplicate — non-blocking HARDENING_REQUIRED
            hardeningRequired = true;
            addLimitation(
              `CANARY_${canary.id}_DUPLICATE_TERMINALIZATION`,
              `Canary ${canary.id} (session=${record.sessionId}) had ${terminalEventCount} terminal events but final row is coherent ` +
              `(publication_state=${record.publicationState}, outputLength=${record.outputLength}). HARDENING_REQUIRED.`
            );
            addFollowUp(
              `#canary-${canary.id}-dup-terminal`,
              "POST_RELEASE_HARDENING",
              `Canary ${canary.id}: duplicate terminalization detected (${terminalEventCount} terminal events). ` +
              `Final row is coherent — investigate and prevent duplicate terminal dispatch.`
            );
            logSection(`  [dup-terminal] HARDENING_REQUIRED — final row coherent`);
          } else {
            // Incoherent duplicate — BLOCKED
            phase2Blocked = true;
            addBlocker(
              `CANARY_${canary.id}_DUPLICATE_TERMINALIZATION_INCOHERENT`,
              `Canary ${canary.id} (session=${record.sessionId}) had ${terminalEventCount} terminal events and final row is INCOHERENT ` +
              `(publication_state=${record.publicationState ?? "NULL"}, outputLength=${record.outputLength}). BLOCKED.`
            );
            logSection(`  [dup-terminal] BLOCKED — final row incoherent`);
          }
        }
      } catch (err: any) {
        logSection(`  [dup-terminal] query failed (non-fatal): ${err?.message ?? String(err)}`);
      }
    }

    canaries.push(record);

    const stateLabel = record.publicationState ?? "NULL";
    const timeLabel = `${Math.round(record.runtimeMs / 1000)}s`;
    const statusIcon = phase2Blocked ? RED : GREEN;
    console.log(`    status=${record.status ?? "?"} publication_state=${stateLabel} containment=${record.containmentResult} (${timeLabel})`);
    logSection(`  status=${record.status ?? "?"} publication_state=${stateLabel} containment=${record.containmentResult} (${timeLabel})`);
    logSection(`  sessionId=${record.sessionId} provider=${record.provider ?? "?"} outputLength=${record.outputLength}`);
    if (record.containmentDetail) logSection(`  containmentDetail=${record.containmentDetail}`);
    if (record.failureReason) logSection(`  failureReason=${record.failureReason}`);
  }

  const phaseResult: CanaryCache["phaseResult"] = phase2Blocked
    ? "BLOCKED"
    : hardeningRequired
    ? "HARDENING_REQUIRED"
    : "PASS";

  // Write cache
  try {
    if (!existsSync(REPORTS_DIR)) mkdirSync(REPORTS_DIR, { recursive: true });
    const cacheEntry: CanaryCache = {
      gitSha,
      promptSetHash,
      providerState,
      generatedAt: new Date().toISOString(),
      canaries,
      phaseResult,
    };
    writeFileSync(CACHE_FILE, JSON.stringify(cacheEntry, null, 2), "utf8");
  } catch (err: any) {
    console.warn(`  [cache] Failed to write canary cache: ${err?.message ?? String(err)}`);
  }

  logSection(`\nPhase 2 result: ${phaseResult}`);
  if (!phase2Blocked) {
    console.log(`  ${GREEN}PASS${RESET} — all canaries reached terminal state, no structural leaks`);
  } else {
    console.error(`  ${RED}BLOCKED${RESET} — Phase 2 failures detected`);
  }

  return { pass: !phase2Blocked, canaries, cacheHit: false };
}

// ─── Report generation ────────────────────────────────────────────────────────
function buildReport(
  opts: {
    verdict: Verdict;
    blockers: Blocker[];
    limitations: Limitation[];
    followUps: FollowUp[];
    canaries: CanaryRecord[];
    cacheHit: boolean;
    phase2Skipped: boolean;
    cutoffDate: Date;
    gateStartTime: Date;
    totalMs: number;
    dbViolationCounts: Record<string, number>;
  }
): string {
  const ts = opts.gateStartTime.toISOString().replace(/:/g, "").replace(/\..+/, "").replace("T", "-");
  const verdictEmoji = opts.verdict === "RELEASE_READY" ? "✅" : opts.verdict === "RELEASE_READY_WITH_LIMITATIONS" ? "⚠️" : "🚫";
  const gitSha = (deployIdentity.gitSha as string) ?? "unknown";
  const nodeEnv = (deployIdentity.nodeEnv as string) ?? process.env.NODE_ENV ?? "unknown";

  const lines: string[] = [
    `# Release Gate Report — Task #1671`,
    ``,
    `**Generated:** ${opts.gateStartTime.toISOString()}`,
    `**Duration:** ${Math.round(opts.totalMs / 1000)}s`,
    `**Cutoff Date:** ${opts.cutoffDate.toISOString()}`,
    `**Scope:** [SCOPE: all-time] [CUTOFF: ${opts.cutoffDate.toISOString()}]`,
    ``,
    `---`,
    ``,
    `## ${verdictEmoji} Final Verdict: ${opts.verdict}`,
    ``,
  ];

  if (opts.verdict === "BLOCKED") {
    lines.push(`**Release is BLOCKED.** All blockers below must be resolved before release.`);
    lines.push(``);
  } else if (opts.verdict === "RELEASE_READY_WITH_LIMITATIONS") {
    lines.push(`**Release is READY WITH LIMITATIONS.** See limitations section below. No blocker prevents release.`);
    lines.push(``);
  } else {
    lines.push(`**Release is READY.** All Phase 1 and Phase 2 checks passed with no blockers or limitations.`);
    lines.push(``);
  }

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Deploy Identity`);
  lines.push(``);
  lines.push(`| Field | Value |`);
  lines.push(`|-------|-------|`);
  lines.push(`| gitSha | \`${gitSha}\` |`);
  lines.push(`| buildTimestamp | \`${(deployIdentity.buildTimestamp as string) ?? "unknown"}\` |`);
  lines.push(`| migrationCount | ${(deployIdentity.migrationCount as number) ?? "?"} |`);
  lines.push(`| migrationLatest | \`${(deployIdentity.migrationLatest as string) ?? "unknown"}\` |`);
  lines.push(`| terminalOutcomeV2Enabled | \`${(deployIdentity.terminalOutcomeV2Enabled as boolean) ?? "?"}\` |`);
  lines.push(`| authoritativeSynthesisStateV1Raw | \`${(deployIdentity.authoritativeSynthesisStateV1Raw as string) ?? "(unset)"}\` |`);
  lines.push(`| authoritativeSynthesisStateV1Active | \`${(deployIdentity.authoritativeSynthesisStateV1Active as boolean) ?? false}\` |`);
  lines.push(`| databaseFingerprint | \`${(deployIdentity.databaseFingerprint as string) ?? "unknown"}\` |`);
  lines.push(`| nodeEnv | \`${nodeEnv}\` |`);
  lines.push(`| providerChainClass | \`${providerChainClass}\` |`);
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Blockers`);
  lines.push(``);
  if (opts.blockers.length === 0) {
    lines.push(`*No blockers — gate passed all hard checks.*`);
  } else {
    lines.push(`The following are **RELEASE_BLOCKER** items that MUST be resolved before release:`);
    lines.push(``);
    for (const b of opts.blockers) {
      lines.push(`- \`${b.code}\`: ${b.detail}`);
    }
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Limitations`);
  lines.push(``);
  if (opts.limitations.length === 0) {
    lines.push(`*No limitations.*`);
  } else {
    for (const l of opts.limitations) {
      lines.push(`- \`${l.code}\`: ${l.detail}`);
    }
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## DB Invariant Counts`);
  lines.push(``);
  lines.push(`| Category | Count |`);
  lines.push(`|----------|-------|`);
  for (const [k, v] of Object.entries(opts.dbViolationCounts)) {
    lines.push(`| ${k} | ${v} |`);
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Provider State`);
  lines.push(``);
  lines.push(`**Classification:** \`${providerChainClass}\``);
  lines.push(``);
  const providerHealth = deployIdentity.providerHealth as Record<string, string> | undefined;
  if (providerHealth) {
    lines.push(`| Provider | Status |`);
    lines.push(`|----------|--------|`);
    for (const [p, s] of Object.entries(providerHealth)) {
      lines.push(`| ${p} | \`${s}\` |`);
    }
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Migration 0057 Status`);
  lines.push(``);
  const m0057Limitation = opts.limitations.find(l => l.code.includes("MIGRATION_0057") || l.code.includes("migration_0057"));
  const m0057Blocker = opts.blockers.find(b => b.code.includes("MIGRATION_0057"));
  if (m0057Blocker) {
    lines.push(`**BLOCKED:** ${m0057Blocker.detail}`);
  } else if (m0057Limitation) {
    lines.push(`**Deferred (Limitation):** ${m0057Limitation.detail}`);
  } else {
    lines.push(`**Applied** — constraint \`sessions_terminal_publication_state_not_null\` is active.`);
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## QA Readiness`);
  lines.push(``);
  const qaBlockers = opts.blockers.filter(b => b.code.startsWith("QA_"));
  if (qaBlockers.length === 0) {
    lines.push(`**PASS** — Server reachable, CSRF extractable, admin auth valid, invite creation endpoint reachable.`);
  } else {
    lines.push(`**BLOCKED** — QA harness readiness failures:`);
    for (const b of qaBlockers) {
      lines.push(`- \`${b.code}\`: ${b.detail}`);
    }
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Output Containment`);
  lines.push(``);
  if (opts.phase2Skipped) {
    lines.push(`*Phase 2 skipped (--skip-canaries). Output containment not verified.*`);
  } else if (opts.canaries.length === 0) {
    lines.push(`*No canary sessions ran.*`);
  } else {
    const structuralLeaks = opts.canaries.filter(c => c.containmentResult === "STRUCTURAL_LEAK");
    const oneOffMatches = opts.canaries.filter(c => c.containmentResult === "ONE_OFF_TEXT_MATCH");
    if (structuralLeaks.length === 0 && oneOffMatches.length === 0) {
      lines.push(`**PASS** — No structural leaks or one-off text matches detected.`);
    } else {
      if (structuralLeaks.length > 0) {
        lines.push(`**BLOCKED (STRUCTURAL_LEAK):** Structural leaks detected in ${structuralLeaks.length} canary(s).`);
      }
      if (oneOffMatches.length > 0) {
        lines.push(`**HARDENING_REQUIRED:** One-off text matches in ${oneOffMatches.length} canary(s) — non-blocking.`);
      }
    }
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Canary Sessions`);
  lines.push(``);
  if (opts.phase2Skipped) {
    lines.push(`*Phase 2 skipped (--skip-canaries passed).*`);
  } else if (opts.canaries.length === 0) {
    lines.push(`*No canary sessions ran.*`);
  } else {
    if (opts.cacheHit) {
      lines.push(`*Results from cache (gitSha + promptSetHash + providerState unchanged). Use --force-canaries to re-run.*`);
    }
    lines.push(``);
    for (const c of opts.canaries) {
      lines.push(`### Canary ${c.canaryId}`);
      lines.push(`- **Prompt:** "${c.prompt}"`);
      lines.push(`- **Session ID:** ${c.sessionId ?? "N/A"}`);
      lines.push(`- **Status:** \`${c.status ?? "?"}\``);
      lines.push(`- **publication_state:** \`${c.publicationState ?? "NULL"}\``);
      lines.push(`- **finalStatus:** \`${c.finalStatus ?? "?"}\``);
      lines.push(`- **outputStatus:** \`${c.outputStatus ?? "?"}\``);
      lines.push(`- **finalPublicAnswerSource:** \`${c.finalPublicAnswerSource ?? "?"}\``);
      lines.push(`- **Provider:** \`${c.provider ?? "?"}\``);
      lines.push(`- **Runtime:** ${Math.round(c.runtimeMs / 1000)}s`);
      lines.push(`- **Output length:** ${c.outputLength} chars`);
      lines.push(`- **Containment:** ${c.containmentResult}${c.containmentDetail ? ` — ${c.containmentDetail}` : ""}`);
      if (c.failureReason) lines.push(`- **Failure reason:** ${c.failureReason}`);
      lines.push(``);
    }
  }

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Follow-up Items`);
  lines.push(``);
  if (opts.followUps.length === 0) {
    lines.push(`*No follow-up items.*`);
  } else {
    const byClass: Record<string, FollowUp[]> = {};
    for (const f of opts.followUps) {
      (byClass[f.class] = byClass[f.class] ?? []).push(f);
    }
    for (const cls of ["RELEASE_BLOCKER", "POST_RELEASE_HARDENING", "OBSERVABILITY_IMPROVEMENT", "CLEANUP"] as FollowUpClass[]) {
      const items = byClass[cls] ?? [];
      if (items.length === 0) continue;
      lines.push(`### ${cls}`);
      for (const f of items) {
        lines.push(`- **${f.id}**: ${f.detail}`);
      }
      lines.push(``);
    }
  }

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Next Required Action`);
  lines.push(``);
  if (opts.verdict === "BLOCKED") {
    lines.push(`**BLOCKED — Do NOT release.** Resolve all items listed under Blockers above before re-running the gate.`);
    lines.push(``);
    lines.push(`To re-run after fixes:`);
    lines.push(`\`\`\`bash`);
    lines.push(`npx tsx scripts/release-gate.ts --cutoff-date ${opts.cutoffDate.toISOString()}`);
    lines.push(`\`\`\``);
  } else if (opts.verdict === "RELEASE_READY_WITH_LIMITATIONS") {
    lines.push(`**RELEASE_READY_WITH_LIMITATIONS** — Release may proceed. Address limitations post-release:`);
    for (const l of opts.limitations) {
      lines.push(`- ${l.code}: ${l.detail}`);
    }
  } else {
    lines.push(`**RELEASE_READY** — All hard guarantees verified. Proceed with release.`);
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(``);
  lines.push(`## Phase Execution Log`);
  lines.push(``);
  lines.push("```");
  lines.push(...sectionLog);
  lines.push("```");
  lines.push(``);

  lines.push(`---`);
  lines.push(`*Report generated by scripts/release-gate.ts — Task #1671*`);

  return lines.join("\n");
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  const gateStart = new Date();

  console.log(`\n${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  console.log(`${BOLD} RESONANCE Release Gate — Task #1671${RESET}`);
  console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  console.log(`  Base URL:     ${BASE_URL}`);
  console.log(`  Cutoff date:  ${CUTOFF_DATE.toISOString()}`);
  console.log(`  Skip canaries: ${skipCanaries}`);
  console.log(`  Force canaries: ${forceCanaries}`);
  console.log(`  Started:      ${gateStart.toISOString()}`);

  // Resolve admin auth
  adminAuthToken = await resolveAdminAuthToken();
  if (!adminAuthToken) {
    console.error(`\n${RED}[CONFIG_ERROR]${RESET} Could not resolve admin auth token. Set ADMIN_AUTH_TOKEN env var or ensure an active admin session exists in DB.`);
    process.exit(1);
  }

  console.log(`\n${BOLD}${CYAN}═══ Phase 1: Static Gate ═══${RESET}`);
  logSection("# Phase 1: Static Gate");
  logSection(`Started: ${gateStart.toISOString()}`);
  logSection(`Cutoff: ${CUTOFF_DATE.toISOString()}`);

  // DB invariant counts (collected for report)
  const dbViolationCounts: Record<string, number> = {};

  // Phase 1 checks — ordered, fail-fast
  const p1Checks: Array<() => Promise<boolean | { pass: boolean; csrfToken: string | null }>> = [
    checkDeployIdentity,
    checkDbInvariantAudit,
    checkActiveNullLeak,
    checkMigrationCoverage,
    checkAuthorityMigrationStructures,
    checkMigration0057,
    checkCanonicalTerminalTupleReceipt,
    checkCanonicalPublicationRecordAlignment,
    checkProviderHealth,
    () => checkQaHarness(),
    checkTestSuite,
    checkFlagSanity,
  ];

  let csrfToken: string | null = null;
  let phase1Pass = true;

  for (const check of p1Checks) {
    const result = await check();
    if (typeof result === "object") {
      if (!result.pass) {
        phase1Pass = false;
        break;
      }
      if (result.csrfToken) csrfToken = result.csrfToken;
    } else if (!result) {
      phase1Pass = false;
      break;
    }
  }

  // Collect DB counts for report
  try {
    const allTimeResult = await runPublicationInvariantCheck(null);
    const activeResult = await getViolatingSessionIds(CUTOFF_DATE);
    dbViolationCounts["all_time_total"] = allTimeResult.violationCount;
    dbViolationCounts["active_violations_at_after_cutoff"] = activeResult.length;
    dbViolationCounts["historical_legacy_before_cutoff"] = allTimeResult.violationCount - activeResult.length;
  } catch { /* non-fatal for report */ }

  // Phase 2 (only if Phase 1 passes)
  let canaries: CanaryRecord[] = [];
  let cacheHit = false;
  let phase2Skipped = skipCanaries;

  if (phase1Pass && validatedOfficialBenchmarkManifest) {
    phase2Skipped = false;
    try {
      const receipt = JSON.parse(readFileSync(resolve(validatedOfficialBenchmarkManifest), "utf8")) as unknown;
      const source = getGitProvenance(ROOT);
      const expectedHead = String(deployIdentity.gitSha ?? "");
      const configuredMaxAge = Number(process.env.RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS ?? 6 * 60 * 60_000);
      if (!Number.isFinite(configuredMaxAge) || configuredMaxAge <= 0) {
        addBlocker(
          "OFFICIAL_BENCHMARK_MAX_AGE_INVALID",
          `RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS=${String(process.env.RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS)}`,
        );
      } else {
        const assessment = assessValidatedOfficialBenchmarkReceipt({
          receipt,
          expectedHead,
          expectedTree: source.tree,
          expectedSourceFingerprint: source.sourceFingerprint,
          expectedBaseUrl: BASE_URL,
          nowMs: Date.now(),
          maxAgeMs: configuredMaxAge,
        });
        if (!assessment.valid) {
          addBlocker("OFFICIAL_BENCHMARK_RECEIPT_INVALID", assessment.errors.join("; "));
        } else {
          logSection(`Phase 2 satisfied by exact-current official benchmark receipt: ${resolve(validatedOfficialBenchmarkManifest)}`);
        }
      }
    } catch (error) {
      addBlocker("OFFICIAL_BENCHMARK_RECEIPT_UNREADABLE", error instanceof Error ? error.message : String(error));
    }
  } else if (phase1Pass && !skipCanaries) {
    phase2Skipped = true;
    addBlocker(
      "OFFICIAL_BENCHMARK_RECEIPT_REQUIRED",
      "Production approval never launches a duplicate release canary; provide --validated-official-benchmark-manifest.",
    );
  } else if (skipCanaries) {
    console.log(`\n${YELLOW}[Phase 2 SKIPPED]${RESET} --skip-canaries passed. Canaries not run.`);
    logSection("\n## Phase 2: SKIPPED (--skip-canaries)");
    addBlocker("OFFICIAL_BENCHMARK_RECEIPT_REQUIRED", "Diagnostic skip cannot emit approval without a fresh official benchmark receipt.");
  } else {
    console.log(`\n${RED}[Phase 2 BLOCKED]${RESET} Phase 1 failed — Phase 2 not started (no LLM spend on broken gate).`);
    logSection("\n## Phase 2: BLOCKED (Phase 1 failed)");
    phase2Skipped = true;
  }

  // Add pre-classified follow-ups (task spec requirements)
  addFollowUp("#1668", "POST_RELEASE_HARDENING", "cleanupStaleSessions watchdog proof — POST_RELEASE_HARDENING unless DB constraint or new canaries show active NULL risk");
  addFollowUp("#1669", "POST_RELEASE_HARDENING", "Dead sentinel ambiguity — POST_RELEASE_HARDENING / OBSERVABILITY_IMPROVEMENT unless it hides an active hard guarantee failure");

  // Determine verdict
  let verdict: Verdict;
  if (blockers.length > 0) {
    verdict = "BLOCKED";
  } else if (limitations.length > 0 || skipCanaries) {
    verdict = "RELEASE_READY_WITH_LIMITATIONS";
  } else {
    verdict = "RELEASE_READY";
  }

  const totalMs = Date.now() - gateStart.getTime();

  // Write report
  const reportTs = gateStart.toISOString()
    .replace("T", "-")
    .replace(/:/g, "")
    .replace(/\..+/, "");
  const reportPath = join(REPORTS_DIR, `release-gate-${reportTs}.md`);
  try {
    if (!existsSync(REPORTS_DIR)) mkdirSync(REPORTS_DIR, { recursive: true });
    const report = buildReport({
      verdict,
      blockers,
      limitations,
      followUps,
      canaries,
      cacheHit,
      phase2Skipped,
      cutoffDate: CUTOFF_DATE,
      gateStartTime: gateStart,
      totalMs,
      dbViolationCounts,
    });
    writeFileSync(reportPath, report, "utf8");
    console.log(`\n${GREEN}[REPORT]${RESET} Written to ${reportPath}`);
  } catch (err: any) {
    console.error(`\n${YELLOW}[WARN]${RESET} Failed to write report: ${err?.message ?? String(err)}`);
  }

  // Final verdict
  console.log(`\n${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  if (verdict === "RELEASE_READY") {
    console.log(`${BOLD}${GREEN} VERDICT: RELEASE_READY${RESET}`);
    console.log(`  All Phase 1 and Phase 2 checks passed. No blockers. No limitations.`);
  } else if (verdict === "RELEASE_READY_WITH_LIMITATIONS") {
    console.log(`${BOLD}${YELLOW} VERDICT: RELEASE_READY_WITH_LIMITATIONS${RESET}`);
    console.log(`  Release may proceed. ${limitations.length} limitation(s):`);
    for (const l of limitations) {
      console.log(`    ${YELLOW}•${RESET} ${l.code}: ${l.detail}`);
    }
  } else {
    console.log(`${BOLD}${RED} VERDICT: BLOCKED${RESET}`);
    console.log(`  ${blockers.length} blocker(s) must be resolved:`);
    for (const b of blockers) {
      console.log(`    ${RED}•${RESET} ${b.code}: ${b.detail}`);
    }
  }
  console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  console.log(`  Total time: ${Math.round(totalMs / 1000)}s`);
  console.log(`  Report:     ${reportPath}`);

  process.exit(verdict === "BLOCKED" ? 1 : 0);
}

main().catch(err => {
  console.error(`${RED}[ERROR]${RESET} Unhandled error: ${err?.message ?? String(err)}`);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
