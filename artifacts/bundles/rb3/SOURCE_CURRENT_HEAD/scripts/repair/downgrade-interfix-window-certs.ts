#!/usr/bin/env tsx
// Task #2480 — Inter-fix window wrongful-certification backfill.
//
// Re-evaluates sessions that received `publication_state = 'certified'`
// DURING the inter-fix window:
//
//   2026-06-16 (Task #1997 ECPE fix merged) → 2026-07-05 (Task #2273 grounding fix merged)
//
// Sessions in this window ran WITH the ECPE fix applied but WITHOUT the grounding fix.
// Blockers 2 (accepted_unverified_claim) and 3 (ecpe_audit_failure) are expected to
// have fired correctly because Task #1997 was already in place. Only grounding-related
// blockers are evaluated here.
//
// DETERMINISTIC BLOCKERS EVALUATED (any one is sufficient to downgrade):
//   1. grounding_failed
//      ai.terminalCertificationContract.evaluations has a layer_1_grounding entry
//      with status !== "present" (grounding ran and explicitly failed)
//   4. contract_absent
//      ai.terminalCertificationContract is absent or null (grounding never evaluated —
//      cannot be certified under current rules requiring Task #2273's contract)
//
// BLOCKERS NOT EVALUATED (expected correct in this window — fixed by Task #1997):
//   2. accepted_unverified_claim — ECPE fix (#1997) was merged on 2026-06-16
//   3. ecpe_audit_failure — same fix; per-session ECPE logic was operating correctly
//
// Usage:
//   npx tsx scripts/repair/downgrade-interfix-window-certs.ts            # dry-run (default)
//   npx tsx scripts/repair/downgrade-interfix-window-certs.ts --apply    # apply downgrades
//   npx tsx scripts/repair/downgrade-interfix-window-certs.ts --verbose  # show per-session detail

import { db, pool } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { eq, gte, lt, and, inArray } from "drizzle-orm";

const SCRIPT_VERSION = "1.0";

// Inter-fix window:
//   WINDOW_START: 2026-06-16T00:00:00Z  — Task #1997 (ECPE fix) merge date (inclusive)
//   WINDOW_END:   2026-07-06T00:00:00Z  — Task #2273 (grounding fix) merge date + 1 day
//                                         (captures all sessions created on July 5)
const WINDOW_START = new Date("2026-06-16T00:00:00Z");
const WINDOW_END   = new Date("2026-07-06T00:00:00Z");

const BOLD   = "\x1b[1m";
const RED    = "\x1b[31m";
const GREEN  = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN   = "\x1b[36m";
const RESET  = "\x1b[0m";

// ─── CLI ────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun  = !args.includes("--apply");
const isVerbose = args.includes("--verbose");

console.log(`${BOLD}[INTERFIX-BACKFILL]${RESET} script_version=${SCRIPT_VERSION} mode=${isDryRun ? "DRY-RUN" : "APPLY"}`);
console.log(`[INTERFIX-BACKFILL] window_start=${WINDOW_START.toISOString()}`);
console.log(`[INTERFIX-BACKFILL] window_end=${WINDOW_END.toISOString()} (exclusive — captures all of 2026-07-05)`);
console.log(`[INTERFIX-BACKFILL] blockers_evaluated=grounding_failed,contract_absent`);
console.log(`[INTERFIX-BACKFILL] blockers_skipped=accepted_unverified_claim,ecpe_audit_failure (fixed by Task #1997)`);
if (isDryRun) {
  console.log(`${YELLOW}[INTERFIX-BACKFILL] DRY-RUN — no writes will be made. Re-run with --apply to apply.${RESET}`);
}

// ─── Blocker evaluation helpers ─────────────────────────────────────────────

type AiBlob = Record<string, unknown>;
type ContractEvaluation = { layer: string; status: string };
type TerminalCertificationContract = { evaluations?: ContractEvaluation[] };

/**
 * Blocker 1: Grounding evaluated and explicitly failed.
 * ai.terminalCertificationContract.evaluations has a layer_1_grounding entry
 * with status !== "present".
 */
function hasGroundingFailed(ai: AiBlob): boolean {
  const contract = ai.terminalCertificationContract as TerminalCertificationContract | null | undefined;
  if (!contract || !Array.isArray(contract.evaluations)) return false;
  const layer1 = contract.evaluations.find((e) => e.layer === "layer_1_grounding");
  if (!layer1) return false;
  return layer1.status !== "present";
}

/**
 * Blocker 4: Grounding never evaluated.
 * ai.terminalCertificationContract is absent or null.
 */
function isGroundingContractAbsent(ai: AiBlob): boolean {
  return ai.terminalCertificationContract == null;
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface CandidateRow {
  id: number;
  status: string;
  publicationState: string | null;
  adaptiveIntelligence: unknown;
  createdAt: Date;
}

interface BlockerSummary {
  groundingFailed: boolean;
  contractAbsent: boolean;
  shouldDowngrade: boolean;
  activeBlockers: string[];
}

interface SessionResult {
  id: number;
  createdAt: Date;
  decision: "downgrade" | "leave_as_certified";
  blockers: BlockerSummary;
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  // Step 1: Query candidates — certified sessions in the inter-fix window
  console.log(`\n${BOLD}Step 1: Querying candidate sessions in inter-fix window${RESET}`);
  const candidates = await db
    .select({
      id: sessions.id,
      status: sessions.status,
      publicationState: sessions.publicationState,
      adaptiveIntelligence: sessions.adaptiveIntelligence,
      createdAt: sessions.createdAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.publicationState, "certified"),
        gte(sessions.createdAt, WINDOW_START),
        lt(sessions.createdAt, WINDOW_END),
      ),
    )
    .orderBy(sessions.createdAt) as CandidateRow[];

  console.log(`[INTERFIX-BACKFILL] Found ${CYAN}${candidates.length}${RESET} certified sessions in inter-fix window.`);

  if (candidates.length === 0) {
    console.log(`${GREEN}[INTERFIX-BACKFILL] No candidates found. Nothing to do.${RESET}`);
    await generateReport([], 0);
    process.exit(0);
  }

  // Step 2: Evaluate each candidate against Blockers 1 and 4 only.
  //
  // Blockers 2 (accepted_unverified_claim) and 3 (ecpe_audit_failure) are NOT
  // evaluated here. Task #1997 (merged 2026-06-16) fixed the ECPE false-authority
  // logic that drove those blockers in the pre-fix cohort. Sessions in this window
  // are expected to have had ECPE firing correctly at execution time.
  console.log(`\n${BOLD}Step 2: Evaluating grounding blockers for each candidate${RESET}`);
  const results: SessionResult[] = [];

  for (const candidate of candidates) {
    const ai = (candidate.adaptiveIntelligence ?? {}) as AiBlob;

    const groundingFailed = hasGroundingFailed(ai);
    const contractAbsent  = isGroundingContractAbsent(ai);

    const activeBlockers: string[] = [];
    if (groundingFailed) activeBlockers.push("grounding_failed");
    if (contractAbsent)  activeBlockers.push("contract_absent");

    const shouldDowngrade = activeBlockers.length > 0;
    const decision: SessionResult["decision"] = shouldDowngrade ? "downgrade" : "leave_as_certified";

    results.push({
      id: candidate.id,
      createdAt: candidate.createdAt,
      decision,
      blockers: { groundingFailed, contractAbsent, shouldDowngrade, activeBlockers },
    });

    if (isVerbose) {
      const label = shouldDowngrade
        ? `${RED}DOWNGRADE${RESET} [${activeBlockers.join(", ")}]`
        : `${GREEN}LEAVE_AS_CERTIFIED${RESET}`;
      console.log(`  session ${candidate.id} (created=${candidate.createdAt.toISOString().slice(0, 10)}): ${label}`);
    }
  }

  const toDowngrade     = results.filter((r) => r.decision === "downgrade");
  const leftAsCertified = results.filter((r) => r.decision === "leave_as_certified");

  console.log(`\n[INTERFIX-BACKFILL] ${BOLD}Evaluation complete:${RESET}`);
  console.log(`  ${RED}To downgrade:${RESET}      ${toDowngrade.length}`);
  console.log(`  ${GREEN}Leave as certified:${RESET} ${leftAsCertified.length}`);

  // Blocker distribution
  const blockerCounts = { grounding_failed: 0, contract_absent: 0 };
  for (const r of toDowngrade) {
    if (r.blockers.groundingFailed) blockerCounts.grounding_failed++;
    if (r.blockers.contractAbsent)  blockerCounts.contract_absent++;
  }
  console.log(`  Blocker distribution: ${JSON.stringify(blockerCounts)}`);

  // Step 3: Apply downgrades (if --apply)
  //
  // Each batch is wrapped in a single db.transaction() so the UPDATE
  // (publication_state → advisory) and the corresponding audit_log INSERT
  // are atomic. A partial failure rolls back the entire batch — no session
  // can be left downgraded without a corresponding audit entry.
  let appliedCount = 0;
  if (!isDryRun && toDowngrade.length > 0) {
    console.log(`\n${BOLD}Step 3: Applying downgrades (batched transactions)${RESET}`);

    // Postgres parameter limit: inArray generates one parameter per ID.
    // 500 IDs per batch keeps us well below Postgres's 65535-parameter ceiling.
    const BATCH_SIZE = 500;
    const downgradeIds = toDowngrade.map((r) => r.id);

    const blockersById = new Map<number, string[]>(
      toDowngrade.map((r) => [r.id, r.blockers.activeBlockers]),
    );

    for (let i = 0; i < downgradeIds.length; i += BATCH_SIZE) {
      const batch = downgradeIds.slice(i, i + BATCH_SIZE);
      const batchEnd = Math.min(i + BATCH_SIZE, downgradeIds.length);
      console.log(`  Batch ${Math.floor(i / BATCH_SIZE) + 1}: sessions ${i + 1}–${batchEnd} (${batch.length} rows)`);

      await db.transaction(async (tx) => {
        // UPDATE: downgrade publication_state and status.
        // WHERE clause guards against concurrent state changes — only rows
        // still 'certified' at write time are updated and audited.
        //
        // Schema reconciliation:
        //   spec `terminal_state = 'advisory'` → DB `publication_state = 'advisory'`
        //   spec `certified → advisory`         → DB `status = 'completed_with_errors'`
        // `completed_with_errors` is the canonical status value the runtime sets
        // for every session that terminates in an advisory publication state.
        const updatedRows = await tx
          .update(sessions)
          .set({ publicationState: "advisory", status: "completed_with_errors" })
          .where(
            and(
              inArray(sessions.id, batch),
              eq(sessions.publicationState, "certified"),
            ),
          )
          .returning({ id: sessions.id });

        // Only insert audit logs for sessions that were actually updated.
        if (updatedRows.length > 0) {
          const timestamp = new Date().toISOString();
          const auditValues = updatedRows.map(({ id }) => ({
            sessionId: id,
            action: "certification_downgraded" as const,
            details: {
              from: "certified",
              to: "advisory",
              blockers: blockersById.get(id) ?? [],
              script_version: SCRIPT_VERSION,
              window: "interfix-2026-06-16-to-2026-07-05",
              timestamp,
            } as unknown as typeof auditLogs.$inferInsert["details"],
          }));
          await tx.insert(auditLogs).values(auditValues);
        }

        appliedCount += updatedRows.length;
      });

      console.log(`  ${GREEN}✓${RESET} Batch complete (${appliedCount}/${downgradeIds.length} total so far)`);
    }

    console.log(`\n${GREEN}[INTERFIX-BACKFILL] Applied ${appliedCount}/${toDowngrade.length} downgrades.${RESET}`);
  } else if (isDryRun && toDowngrade.length > 0) {
    console.log(`\n${YELLOW}[DRY-RUN] Would downgrade ${toDowngrade.length} session(s). Re-run with --apply to apply.${RESET}`);
  }

  // Step 4: Produce report
  await generateReport(results, appliedCount);
}

// ─── Report generator ────────────────────────────────────────────────────────

async function generateReport(results: SessionResult[], appliedCount: number): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const reportPath = `.local/downloads/interfix-certification-backfill-${today}.md`;

  const toDowngrade     = results.filter((r) => r.decision === "downgrade");
  const leftAsCertified = results.filter((r) => r.decision === "leave_as_certified");

  const blockerCounts = { grounding_failed: 0, contract_absent: 0 };
  for (const r of toDowngrade) {
    if (r.blockers.groundingFailed) blockerCounts.grounding_failed++;
    if (r.blockers.contractAbsent)  blockerCounts.contract_absent++;
  }

  const downgradedRows = toDowngrade.length <= 200
    ? toDowngrade
        .map((r) => `| ${r.id} | ${r.createdAt.toISOString().slice(0, 10)} | ${r.blockers.activeBlockers.join(", ")} | downgrade |`)
        .join("\n")
    : `_(${toDowngrade.length} sessions — list truncated for brevity; see audit_logs for full detail)_`;

  const certifiedRows = leftAsCertified.length <= 200
    ? leftAsCertified
        .map((r) => `| ${r.id} | ${r.createdAt.toISOString().slice(0, 10)} | (grounding passed or N/A) | leave_as_certified |`)
        .join("\n")
    : `_(${leftAsCertified.length} sessions)_`;

  const reportContent = `# Inter-Fix Window Certification Backfill Report — ${today}

## Summary

| Metric | Value |
|--------|-------|
| Script version | ${SCRIPT_VERSION} |
| Mode | ${isDryRun ? "DRY-RUN (no writes)" : "APPLY"} |
| Window start (inclusive) | ${WINDOW_START.toISOString()} (Task #1997 ECPE fix merge date) |
| Window end (exclusive) | ${WINDOW_END.toISOString()} (captures all sessions through 2026-07-05) |
| Blockers evaluated | grounding_failed (B1), contract_absent (B4) |
| Blockers skipped | accepted_unverified_claim (B2), ecpe_audit_failure (B3) — fixed by Task #1997 |
| Candidates scanned | ${results.length} |
| Downgraded | ${isDryRun ? `${toDowngrade.length} (dry-run — not applied)` : `${appliedCount}/${toDowngrade.length}`} |
| Left as certified | ${leftAsCertified.length} |

## Window Rationale

This script covers the **inter-fix window**: sessions created after Task #1997 merged
(2026-06-16) but before Task #2273 merged (2026-07-05).

- **Task #1997** (ECPE false-authority fix, merged 2026-06-16): corrected ECPE pipeline
  logic that produced spurious \`hasAcceptedUnverifiedClaim = true\` signals. Sessions
  from this date onwards are expected to have Blockers 2 and 3 firing correctly.

- **Task #2273** (grounding fix, merged 2026-07-05): introduced the
  \`terminalCertificationContract\` grounding requirement for certification. Sessions
  created before this date could have been certified without grounding being evaluated
  (\`contract_absent\`) or with grounding having explicitly failed (\`grounding_failed\`).

The prior backfill (Task #2470) covered sessions created **before** 2026-06-16.
This script fills the gap for the 19-day inter-fix window.

## Blockers Evaluated

Only grounding-related blockers are assessed in this window:

| Blocker | Field | Condition |
|---------|-------|-----------|
| B1: grounding_failed | \`ai.terminalCertificationContract.evaluations\` | layer_1_grounding present with status ≠ "present" |
| B4: contract_absent | \`ai.terminalCertificationContract\` | null or absent |

Blockers B2 (accepted_unverified_claim) and B3 (ecpe_audit_failure) are **not
evaluated** — Task #1997 was already applied during this window, so those checks
are expected to have fired correctly at execution time.

## Schema Reconciliation

The task spec pseudocode refers to \`terminal_state = 'advisory'\`, which is not a
real column in this schema. The actual column mapping applied:

| Spec field | DB column | Before | After |
|-----------|-----------|--------|-------|
| \`terminal_state\` | \`publication_state\` | \`certified\` | \`advisory\` |
| (implied advisory status) | \`status\` | \`completed\` | \`completed_with_errors\` |

\`completed_with_errors\` is the canonical status value the runtime sets for every
advisory terminal outcome. No \`terminal_state\` column exists.

## Blocker Distribution

Sessions downgraded may have multiple blockers active simultaneously.

| Blocker | Count |
|---------|-------|
| \`grounding_failed\` (Blocker 1) | ${blockerCounts.grounding_failed} |
| \`contract_absent\` (Blocker 4) | ${blockerCounts.contract_absent} |

## Downgraded Sessions

${toDowngrade.length === 0 ? "_None_" : `| Session ID | Created | Active Blockers | Decision |
|-----------|---------|----------------|----------|
${downgradedRows}`}

## Left as Certified

${leftAsCertified.length === 0 ? "_None_" : `| Session ID | Created | Reason | Decision |
|-----------|---------|--------|----------|
${certifiedRows}`}

## Signals NOT Used for Downgrade

The following signals were intentionally excluded per task specification:
- \`accepted_unverified_claim\` (Blocker 2) — ECPE false-authority logic was corrected by Task #1997 before this window
- \`ecpe_audit_failure\` (Blocker 3) — same fix; temporal ordering checks not needed for this window
- Missing \`semantic_validation\` (correctly removed from gate — stochastic)
- Missing \`spine_integrity\` (correctly removed — stochastic)
- Missing \`four_layer_enforcement\` (correctly removed — stochastic/timing race)

## Downgrade Applied

Each downgraded session received the following writes inside a single DB transaction
(UPDATE + INSERT are atomic per batch — no session can be left without its audit entry):

\`\`\`sql
UPDATE sessions
   SET publication_state = 'advisory', status = 'completed_with_errors'
 WHERE id = $id AND publication_state = 'certified';

INSERT INTO audit_logs (session_id, action, details)
VALUES ($id, 'certification_downgraded',
        '{"from":"certified","to":"advisory","blockers":[...],"script_version":"${SCRIPT_VERSION}","window":"interfix-2026-06-16-to-2026-07-05","timestamp":"..."}');
\`\`\`
`;

  const { writeFile, mkdir } = await import("fs/promises");
  await mkdir(".local/downloads", { recursive: true });
  await writeFile(reportPath, reportContent, "utf-8");
  console.log(`\n${GREEN}[INTERFIX-BACKFILL] Report written to ${reportPath}${RESET}`);
}

// ─── Entry ───────────────────────────────────────────────────────────────────

main()
  .catch((err) => {
    console.error(`${RED}[INTERFIX-BACKFILL] Fatal error:${RESET}`, err);
    process.exit(1);
  })
  .finally(() => pool.end());
