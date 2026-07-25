#!/usr/bin/env tsx
/**
 * scripts/repair/reconcile-null-pub-states.ts
 * Task #2469 — Null publication-state reconciliation
 *
 * Scans sessions with NULL publication_state and resolves each row individually
 * using the canonical publication resolver (decideCanonicalPublication) in
 * read-only/dry-run mode with persisted data.
 *
 * Resolution logic per row:
 *   - Load: status, synthesized_output, final_public_answer, standard_error,
 *     withheld_causes, adaptive_intelligence, clarification_question
 *   - Build TerminalDecisionEvidence from persisted data using
 *     buildTerminalDecisionEvidenceFromSession
 *   - Run decideCanonicalPublication in dry-run
 *   - If deterministic result → classify as resolvable
 *   - If requires live data (e.g., actively-finalizing sessions) → needs_manual_review
 *
 * Audit log entry written per repaired row:
 *   { action: "publication_state_reconciled",
 *     details: { from: null, to: state, resolver_version: "...", basis: "..." } }
 *
 * Usage:
 *   npx tsx scripts/repair/reconcile-null-pub-states.ts           # dry-run (default)
 *   npx tsx scripts/repair/reconcile-null-pub-states.ts --apply   # apply repairs
 *   npx tsx scripts/repair/reconcile-null-pub-states.ts --limit N # limit rows scanned
 */

import { db } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { sql, isNull, eq, and, inArray } from "drizzle-orm";
import { createHash } from "crypto";
import {
  buildTerminalDecisionEvidenceFromSession,
  decideCanonicalPublication,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { writeFileSync, mkdirSync } from "fs";
import { join } from "path";

// ─── Constants ─────────────────────────────────────────────────────────────

const RESOLVER_VERSION = "canonical-publication-decision-v2469";

// Sessions in 'finalizing' are potentially still being actively processed.
// They require live data (active finalization state) → always needs_manual_review.
const LIVE_DATA_STATUSES = new Set(["finalizing"]);

// These statuses are non-terminal anomalies — the resolver can classify them
// from persisted column data alone.
const RESOLVABLE_STATUSES = new Set([
  "degraded",               // pre-v2 anomaly for completed_with_errors
  "awaiting_clarification", // never completed; no delivery output
  "cancelled",              // abandoned execution
  "interrupted",            // interrupted execution
]);

// The complete set of statuses this script is authorized to process.
// Any row with a status NOT in this set is a safety abort — active lifecycle
// sessions (e.g., 'in_progress', 'pending') must never be touched here.
const AUTHORIZED_STATUSES = new Set([
  ...RESOLVABLE_STATUSES,
  ...LIVE_DATA_STATUSES,
]);

// SQL IN-list for the authorized statuses (used in WHERE clause to restrict
// the query to the known anomalous cohort only, never active sessions).
const AUTHORIZED_STATUS_ARRAY = [...AUTHORIZED_STATUSES];

const BOLD  = "\x1b[1m";
const RED   = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW= "\x1b[33m";
const CYAN  = "\x1b[36m";
const RESET = "\x1b[0m";

// ─── CLI flags ─────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = !args.includes("--apply");
const limitIdx = args.indexOf("--limit");
const limitArg = limitIdx !== -1 && args[limitIdx + 1] ? parseInt(args[limitIdx + 1], 10) : null;

if (limitArg !== null && (isNaN(limitArg) || limitArg <= 0)) {
  console.error(`${RED}[ERROR]${RESET} Invalid --limit value: must be a positive integer`);
  process.exit(1);
}

// ─── Environment label ─────────────────────────────────────────────────────

const _isProduction =
  process.env.NODE_ENV === "production" ||
  process.env.TARGET_DATABASE === "production";
const _dbLabel = _isProduction ? "PRODUCTION" : "DEV";
const _dbFingerprint = createHash("sha256")
  .update((process.env.PGHOST ?? "") + ":" + (process.env.PGDATABASE ?? ""))
  .digest("hex")
  .slice(0, 12);

// ─── Row type ──────────────────────────────────────────────────────────────

interface NullPubStateRow {
  id: number;
  status: string;
  finalStatus: string | null;
  outputStatus: string | null;
  synthValidationState: string | null;
  synthesizedOutput: string | null;
  standardError: string | null;
  failureReason: string | null;
  adaptiveIntelligence: unknown;
  clarificationQuestion: string | null;
  withholdReason: string | null;
  advisoryReason: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

interface ResolutionResult {
  sessionId: number;
  status: string;
  classification: "resolvable" | "ambiguous";
  proposedState: string; // canonical pub state or "needs_manual_review"
  resolverClass: string | null;
  resolverReasonCode: string | null;
  conflictingSignals: string[];
  basis: string;
}

// ─── Header ────────────────────────────────────────────────────────────────

console.log(`\n${BOLD}================================================================${RESET}`);
console.log(`${BOLD} RESONANCE Null Publication-State Reconciliation — Task #2469${RESET}`);
console.log(`${BOLD}================================================================${RESET}`);
console.log(`  ${BOLD}TARGET_DATABASE=${_dbLabel}${RESET}`);
console.log(`  DB fingerprint:  ${_dbFingerprint}`);
console.log(`  Mode:   ${isDryRun ? `${YELLOW}DRY-RUN${RESET} (no changes written — use --apply to repair)` : `${RED}APPLY${RESET} (writing repairs to DB)`}`);
if (limitArg) console.log(`  Limit:  ${limitArg} rows`);
if (!isDryRun && _isProduction) {
  console.log(`\n  ${RED}${BOLD}*** PRODUCTION WRITE MODE ACTIVE — Ctrl+C to abort ***${RESET}`);
  await new Promise((r) => setTimeout(r, 3000));
}
console.log();

// ─── Classify a single session ─────────────────────────────────────────────

function classifyRow(row: NullPubStateRow): ResolutionResult {
  const sessionId = row.id;
  const status = row.status;

  // Actively-finalizing sessions may still be processing — require live data
  if (LIVE_DATA_STATUSES.has(status)) {
    return {
      sessionId,
      status,
      classification: "ambiguous",
      proposedState: "needs_manual_review",
      resolverClass: null,
      resolverReasonCode: null,
      conflictingSignals: [`status='${status}' indicates session may be actively processing`],
      basis: "live_data_required",
    };
  }

  // Build evidence from persisted data, augmenting with status-derived signals
  const sessionLike: Record<string, unknown> = {
    id: sessionId,
    status: row.status,
    finalStatus: row.finalStatus,
    outputStatus: row.outputStatus,
    synthesizedOutput: row.synthesizedOutput,
    standardError: row.standardError,
    failureReason: row.failureReason,
    adaptiveIntelligence: row.adaptiveIntelligence,
    synthesizedOutputStale: false,
    routeFamily: null,
  };

  // Augment adaptiveIntelligence with status-derived signals so the resolver
  // can make use of persisted state that lives outside the AI blob.
  const aiBlob: Record<string, unknown> =
    row.adaptiveIntelligence &&
    typeof row.adaptiveIntelligence === "object" &&
    !Array.isArray(row.adaptiveIntelligence)
      ? { ...(row.adaptiveIntelligence as Record<string, unknown>) }
      : {};

  // Awaiting-clarification: status tells us clarification was requested.
  // If the clarificationQuestion column is non-null, that IS persisted evidence.
  if (status === "awaiting_clarification" && row.clarificationQuestion) {
    aiBlob.clarificationPossible = true;
  }

  // Cancelled / interrupted with a failure_reason → flag as provider unavailable
  // only if there is no synthesized output (provider never delivered anything usable)
  if (
    (status === "cancelled" || status === "interrupted") &&
    !row.synthesizedOutput
  ) {
    aiBlob.providerAvailable = false;
  }

  sessionLike.adaptiveIntelligence = aiBlob;

  let decision: ReturnType<typeof decideCanonicalPublication>;
  try {
    const evidence = buildTerminalDecisionEvidenceFromSession(sessionLike);
    decision = decideCanonicalPublication(evidence);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      sessionId,
      status,
      classification: "ambiguous",
      proposedState: "needs_manual_review",
      resolverClass: null,
      resolverReasonCode: null,
      conflictingSignals: [`resolver_threw: ${msg}`],
      basis: "resolver_error",
    };
  }

  return {
    sessionId,
    status,
    classification: "resolvable",
    proposedState: decision.publicationState,
    resolverClass: decision.publicationClass,
    resolverReasonCode: decision.reasonCode,
    conflictingSignals: [],
    basis: "persisted_terminal_evidence",
  };
}

// ─── Main ──────────────────────────────────────────────────────────────────

async function main() {
  // Step 1: Query rows with NULL publication_state, restricted to the
  // AUTHORIZED_STATUSES cohort. Active lifecycle statuses (in_progress,
  // pending, etc.) are deliberately excluded from the WHERE clause —
  // NULL is legal for them and must not be overwritten by a repair script.
  const baseQuery = db
    .select({
      id: sessions.id,
      status: sessions.status,
      finalStatus: sessions.finalStatus,
      outputStatus: sessions.outputStatus,
      synthValidationState: sessions.synthValidationState,
      synthesizedOutput: sessions.synthesizedOutput,
      standardError: sessions.standardError,
      failureReason: sessions.failureReason,
      adaptiveIntelligence: sessions.adaptiveIntelligence,
      clarificationQuestion: sessions.clarificationQuestion,
      withholdReason: sessions.withholdReason,
      advisoryReason: sessions.advisoryReason,
      createdAt: sessions.createdAt,
      updatedAt: sessions.updatedAt,
    })
    .from(sessions)
    .where(
      and(
        isNull(sessions.publicationState),
        inArray(sessions.status, AUTHORIZED_STATUS_ARRAY),
      ),
    )
    .orderBy(sessions.id);

  const allRows: NullPubStateRow[] = limitArg
    ? await (baseQuery as unknown as { limit(n: number): Promise<NullPubStateRow[]> }).limit(limitArg)
    : await baseQuery;

  console.log(`${CYAN}[SCAN]${RESET} Found ${allRows.length} session(s) with NULL publication_state in authorized cohort.\n`);
  console.log(`  Authorized statuses: ${AUTHORIZED_STATUS_ARRAY.join(", ")}`);
  console.log();

  if (allRows.length === 0) {
    console.log(`${GREEN}[PASS]${RESET} No NULL publication_state rows to reconcile in authorized cohort.`);
    process.exit(0);
  }

  // Fail-fast: reject any row whose status is not in AUTHORIZED_STATUSES.
  // This protects against future schema additions that add new NULL-legal statuses
  // that this script has not been reviewed against.
  const unauthorizedRows = allRows.filter((r) => !AUTHORIZED_STATUSES.has(r.status));
  if (unauthorizedRows.length > 0) {
    const sample = unauthorizedRows.slice(0, 5).map((r) => `${r.id}/${r.status}`).join(", ");
    console.error(
      `${RED}[ABORT]${RESET} ${unauthorizedRows.length} rows have unexpected statuses not in AUTHORIZED_STATUSES:\n  ${sample}`,
    );
    console.error(`  Update AUTHORIZED_STATUSES or use --force-status to override.`);
    process.exit(1);
  }

  // Distribution by status
  const byStatus = new Map<string, number>();
  for (const r of allRows) {
    byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
  }
  console.log("Distribution by status:");
  for (const [s, c] of byStatus) {
    console.log(`  ${s.padEnd(25)} ${c} row(s)`);
  }
  console.log();

  // Step 2: Classify each row
  const resolutions: ResolutionResult[] = allRows.map(classifyRow);

  const resolvable = resolutions.filter((r) => r.classification === "resolvable");
  const ambiguous  = resolutions.filter((r) => r.classification === "ambiguous");

  // Distribution of proposed states for resolvable rows
  const byProposedState = new Map<string, number>();
  for (const r of resolutions) {
    byProposedState.set(r.proposedState, (byProposedState.get(r.proposedState) ?? 0) + 1);
  }

  console.log(`${CYAN}[CLASSIFY]${RESET} ${resolvable.length} resolvable, ${ambiguous.length} ambiguous (needs_manual_review)`);
  console.log();
  console.log("Proposed publication_state distribution:");
  for (const [state, count] of byProposedState) {
    console.log(`  ${state.padEnd(25)} ${count} row(s)`);
  }
  console.log();

  // Print per-row detail
  console.log(`${CYAN}[DETAIL]${RESET} Per-row resolution:`);
  const hdr = `  ${"id".padEnd(8)} ${"status".padEnd(22)} ${"class".padEnd(12)} ${"proposed_state".padEnd(22)} ${"resolver_class".padEnd(20)} reason_code`;
  console.log(`${CYAN}${hdr}${RESET}`);
  console.log(`  ${"-".repeat(hdr.length - 2)}`);
  for (const r of resolutions) {
    const cls = r.classification === "resolvable" ? `${GREEN}resolvable${RESET}` : `${YELLOW}ambiguous${RESET}`;
    const state = r.proposedState.padEnd(22);
    const rClass = (r.resolverClass ?? "-").padEnd(20);
    const rCode  = r.resolverReasonCode ?? (r.conflictingSignals[0] ?? "-");
    console.log(
      `  ${String(r.sessionId).padEnd(8)} ${r.status.padEnd(22)} ${cls.padEnd(12 + 9)} ${state} ${rClass} ${rCode}`,
    );
  }
  console.log();

  if (isDryRun) {
    console.log(`${YELLOW}[DRY-RUN]${RESET} No changes written. Run with --apply to commit repairs.`);
    console.log(`  ${CYAN}npx tsx scripts/repair/reconcile-null-pub-states.ts --apply${RESET}`);
    console.log();
    await writeReport(resolutions, allRows.length, isDryRun);
    process.exit(0);
  }

  // ─── Apply mode ────────────────────────────────────────────────────────

  console.log(`${RED}[APPLY]${RESET} Writing repairs to DB...\n`);

  let totalResolved = 0;
  let totalAmbiguous = 0;
  let totalErrors = 0;

  // Process in batches of 100 for logging
  const BATCH_SIZE = 100;
  for (let i = 0; i < resolutions.length; i += BATCH_SIZE) {
    const batch = resolutions.slice(i, i + BATCH_SIZE);

    for (const resolution of batch) {
      try {
        await db.transaction(async (tx) => {
          // UPDATE sessions — only when publication_state IS NULL (idempotent guard)
          const updateResult = await tx.execute(sql`
            UPDATE sessions
            SET publication_state = ${resolution.proposedState},
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ${resolution.sessionId}
              AND publication_state IS NULL
          `);

          const rowsAffected = (updateResult as { rowCount?: number }).rowCount ?? 0;
          if (rowsAffected === 0) {
            // Already set by a concurrent writer — skip audit log
            return;
          }

          // Write audit log entry
          const details: Record<string, unknown> = {
            from: null,
            to: resolution.proposedState,
            resolver_version: RESOLVER_VERSION,
            basis: resolution.basis,
            session_status_at_repair: resolution.status,
          };
          if (resolution.resolverClass) {
            details.resolver_publication_class = resolution.resolverClass;
          }
          if (resolution.resolverReasonCode) {
            details.resolver_reason_code = resolution.resolverReasonCode;
          }
          if (resolution.conflictingSignals.length > 0) {
            details.conflicting_signals = resolution.conflictingSignals;
          }

          await tx.insert(auditLogs).values({
            sessionId: resolution.sessionId,
            action: "publication_state_reconciled",
            details: details as Record<string, unknown>,
            eventCategory: "PUBLICATION_LIFECYCLE",
          });
        });

        if (resolution.classification === "resolvable") {
          totalResolved++;
          console.log(
            `  ${GREEN}✓${RESET} session ${resolution.sessionId}: NULL → ${resolution.proposedState} ` +
            `(${resolution.resolverClass ?? "manual_review"} / ${resolution.resolverReasonCode ?? resolution.basis})`,
          );
        } else {
          totalAmbiguous++;
          console.log(
            `  ${YELLOW}⚑${RESET} session ${resolution.sessionId}: NULL → needs_manual_review ` +
            `(${resolution.conflictingSignals[0] ?? "ambiguous"})`,
          );
        }
      } catch (err: unknown) {
        totalErrors++;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`  ${RED}✗${RESET} session ${resolution.sessionId}: FAILED — ${msg}`);
      }
    }

    if (i + BATCH_SIZE < resolutions.length) {
      console.log(`  ${CYAN}[BATCH]${RESET} Processed ${Math.min(i + BATCH_SIZE, resolutions.length)}/${resolutions.length}`);
    }
  }

  console.log();
  console.log(`${GREEN}[DONE]${RESET} Resolved: ${totalResolved}, Ambiguous: ${totalAmbiguous}, Errors: ${totalErrors}`);
  console.log();

  // Verify: re-count remaining NULLs
  const remaining = await db
    .select({ id: sessions.id, status: sessions.status })
    .from(sessions)
    .where(isNull(sessions.publicationState));

  if (remaining.length === 0) {
    console.log(`${GREEN}[VERIFY]${RESET} Zero remaining NULL publication_state sessions.`);
  } else {
    console.log(`${YELLOW}[VERIFY]${RESET} ${remaining.length} session(s) still have NULL publication_state.`);
    const byStatusRemaining = new Map<string, number>();
    for (const r of remaining) {
      byStatusRemaining.set(r.status, (byStatusRemaining.get(r.status) ?? 0) + 1);
    }
    for (const [s, c] of byStatusRemaining) {
      console.log(`  ${s.padEnd(25)} ${c} row(s)`);
    }
  }

  await writeReport(resolutions, allRows.length, isDryRun);

  if (totalErrors > 0) {
    process.exit(1);
  }
  process.exit(0);
}

// ─── Report writer ─────────────────────────────────────────────────────────

async function writeReport(
  resolutions: ResolutionResult[],
  totalScanned: number,
  dryRun: boolean,
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const reportPath = join(".local", "downloads", `publication-reconciliation-${today}.md`);

  const resolvable = resolutions.filter((r) => r.classification === "resolvable");
  const ambiguous  = resolutions.filter((r) => r.classification === "ambiguous");

  const byProposedState = new Map<string, number>();
  for (const r of resolutions) {
    byProposedState.set(r.proposedState, (byProposedState.get(r.proposedState) ?? 0) + 1);
  }

  const stateRows = [...byProposedState.entries()]
    .map(([state, count]) => `| ${state} | ${count} |`)
    .join("\n");

  const ambiguousDetail = ambiguous
    .map((r) => `| ${r.sessionId} | ${r.status} | ${r.conflictingSignals.join("; ")} |`)
    .join("\n");

  const content = [
    `# Publication-State Reconciliation Report`,
    ``,
    `**Date:** ${today}  `,
    `**Script:** scripts/repair/reconcile-null-pub-states.ts  `,
    `**Mode:** ${dryRun ? "DRY-RUN (no changes written)" : "APPLIED"}  `,
    `**Resolver version:** ${RESOLVER_VERSION}  `,
    ``,
    `## Summary`,
    ``,
    `| Metric | Count |`,
    `|--------|-------|`,
    `| Total scanned | ${totalScanned} |`,
    `| Resolvable | ${resolvable.length} |`,
    `| Ambiguous (needs_manual_review) | ${ambiguous.length} |`,
    ``,
    `## Distribution of Resolved States`,
    ``,
    `| Publication State | Count |`,
    `|-------------------|-------|`,
    stateRows,
    ``,
    `## Resolution Basis`,
    ``,
    `- **Resolvable rows**: resolved using \`decideCanonicalPublication\` with persisted evidence`,
    `  from \`sessions.synthesized_output\`, \`sessions.adaptive_intelligence\`,`,
    `  and status-derived signals (clarificationPossible, providerAvailable).`,
    `- **Ambiguous rows**: sessions in \`finalizing\` status may still be actively processing.`,
    `  They require live data (active finalization state) and are set to \`needs_manual_review\`.`,
    ``,
    `## Status Distribution at Scan Time`,
    ``,
    `| Status | Count | Resolution |`,
    `|--------|-------|------------|`,
    ...[...new Map(resolutions.map((r) => [r.status, r])).entries()].map(
      ([status]) => {
        const rows = resolutions.filter((r) => r.status === status);
        const states = [...new Set(rows.map((r) => r.proposedState))].join(", ");
        return `| ${status} | ${rows.length} | ${states} |`;
      },
    ),
    ``,
    `## Ambiguous Sessions Requiring Manual Review`,
    ``,
    ambiguous.length === 0
      ? `None — all sessions were resolvable from persisted data.`
      : [
          `| Session ID | Status | Conflicting Signals |`,
          `|------------|--------|---------------------|`,
          ambiguousDetail,
        ].join("\n"),
    ``,
    `## Audit Log`,
    ``,
    `Each repaired row has an audit log entry with:`,
    `\`\`\`json`,
    `{`,
    `  "action": "publication_state_reconciled",`,
    `  "details": {`,
    `    "from": null,`,
    `    "to": "<publication_state>",`,
    `    "resolver_version": "${RESOLVER_VERSION}",`,
    `    "basis": "persisted_terminal_evidence"`,
    `  }`,
    `}`,
    `\`\`\``,
    ``,
    `## Notes`,
    ``,
    `- Old ledger rows are NOT mutated — only \`publication_state\` is updated and audit log is appended`,
    `- All updates use \`WHERE publication_state IS NULL\` to prevent overwriting any concurrent writes`,
    `- Canonical terminal sessions (failed/completed/etc.) are out of scope — use repair-null-publication-state.ts`,
    `- \`needs_manual_review\` is not a canonical publication state; rows with this value require`,
    `  operator review to determine the correct terminal outcome`,
    ``,
  ].join("\n");

  try {
    mkdirSync(join(".local", "downloads"), { recursive: true });
    writeFileSync(reportPath, content, "utf-8");
    console.log(`${GREEN}[REPORT]${RESET} Written to: ${reportPath}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`${YELLOW}[REPORT WARN]${RESET} Could not write report: ${msg}`);
  }
}

// ─── Entry ─────────────────────────────────────────────────────────────────

main().catch((err) => {
  console.error(`${RED}[FATAL]${RESET}`, err instanceof Error ? err.message : String(err));
  process.exit(1);
});
