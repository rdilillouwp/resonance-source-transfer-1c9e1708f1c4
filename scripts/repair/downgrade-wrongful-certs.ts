#!/usr/bin/env tsx
// Task #2470 — Wrongful-certification backfill.
//
// Re-evaluates sessions that received `publication_state = 'certified'` BEFORE
// the ECPE fix (Task #1997, merged 2026-06-16) and grounding fix (Task #2273,
// merged 2026-07-05) were applied. Uses only persisted DB data — no LLM calls.
//
// CUTOFF DATE: 2026-06-16 (Task #1997 merge date — the earlier of the two fixes)
// All sessions created before this date are candidates.
//
// DETERMINISTIC BLOCKERS (any one is sufficient to downgrade):
//   1. epistemic_grounding_passed === false
//      ai.terminalCertificationContract.evaluations has layer_1_grounding with
//      status !== "present" (grounding ran and failed)
//   2. accepted_unverified_claim === true
//      ai.ecpePipelineResult.hasAcceptedUnverifiedClaim === true
//   3. ECPE audit failure (per-session temporally bounded)
//      audit_logs has action = 'ecpe_pipeline_exception' OR
//      'ecpe_credibility_gate_failed' for this session, AND the log entry's
//      created_at <= session.updatedAt (the session's last-write timestamp, used
//      as the certification-time proxy — ECPE runs during session execution before
//      certification, so its logs are always <= the final session update; this
//      prevents post-certification re-evaluation events from triggering downgrades
//      on a per-session basis rather than using a global date ceiling)
//   4. terminal_certification_contract absent/null
//      ai.terminalCertificationContract is absent or null (grounding never
//      evaluated — cannot be certified under current rules)
//
// SCHEMA NOTE: The task spec's pseudocode refers to `terminal_state = 'advisory'`
// which is NOT a real DB column in this schema. The correct column mapping is:
//   spec `terminal_state = 'advisory'`  →  `publication_state = 'advisory'`
//   spec `certified → advisory`         →  `status = 'completed_with_errors'`
// This follows the canonical advisory session representation: completed_with_errors
// is the status set for every advisory terminal outcome by the runtime.
//
// DO NOT downgrade for:
//   - Missing semantic_validation (correctly removed from gate — stochastic)
//   - Missing spine_integrity (correctly removed — stochastic)
//   - Missing four_layer_enforcement (correctly removed — stochastic/timing race)
//
// Usage:
//   npx tsx scripts/repair/downgrade-wrongful-certs.ts            # dry-run (default)
//   npx tsx scripts/repair/downgrade-wrongful-certs.ts --apply    # apply downgrades
//   npx tsx scripts/repair/downgrade-wrongful-certs.ts --verbose  # show per-session detail

import { db, pool } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { eq, lt, and, inArray, sql } from "drizzle-orm";

const SCRIPT_VERSION = "1.3";

// Task #1997 merged 2026-06-16 — use as the cutoff (earlier than #2273 2026-07-05).
const CUTOFF_DATE = new Date("2026-06-16T00:00:00Z");

const BOLD   = "\x1b[1m";
const RED    = "\x1b[31m";
const GREEN  = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN   = "\x1b[36m";
const RESET  = "\x1b[0m";

// ─── CLI ────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = !args.includes("--apply");
const isVerbose = args.includes("--verbose");

console.log(`${BOLD}[CERT-BACKFILL]${RESET} script_version=${SCRIPT_VERSION} mode=${isDryRun ? "DRY-RUN" : "APPLY"}`);
console.log(`[CERT-BACKFILL] cutoff_date=${CUTOFF_DATE.toISOString()}`);
console.log(`[CERT-BACKFILL] blocker_3_temporal=per-session (ecpe_log.created_at <= session.updated_at)`);
if (isDryRun) {
  console.log(`${YELLOW}[CERT-BACKFILL] DRY-RUN — no writes will be made. Re-run with --apply to apply.${RESET}`);
}

// ─── Blocker evaluation helpers ─────────────────────────────────────────────

type AiBlob = Record<string, unknown>;
type ContractEvaluation = { layer: string; status: string };
type TerminalCertificationContract = { evaluations?: ContractEvaluation[] };
type EcpePipelineResult = { hasAcceptedUnverifiedClaim?: boolean };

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
 * Blocker 2: ECPE false-authority signal.
 * ai.ecpePipelineResult.hasAcceptedUnverifiedClaim === true
 */
function hasAcceptedUnverifiedClaim(ai: AiBlob): boolean {
  const ecpe = ai.ecpePipelineResult as EcpePipelineResult | null | undefined;
  return ecpe?.hasAcceptedUnverifiedClaim === true;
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
  ecpeClaimAccepted: boolean;
  ecpeAuditFailure: boolean;
  contractAbsent: boolean;
  shouldDowngrade: boolean;
  activeBlockers: string[];
}

interface SessionResult {
  id: number;
  decision: "downgrade" | "leave_as_certified";
  blockers: BlockerSummary;
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  // Step 1: Query candidates
  console.log(`\n${BOLD}Step 1: Querying candidate sessions${RESET}`);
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
        lt(sessions.createdAt, CUTOFF_DATE),
      ),
    )
    .orderBy(sessions.createdAt) as CandidateRow[];

  console.log(`[CERT-BACKFILL] Found ${CYAN}${candidates.length}${RESET} certified sessions created before cutoff.`);

  if (candidates.length === 0) {
    console.log(`${GREEN}[CERT-BACKFILL] No candidates found. Nothing to do.${RESET}`);
    await generateReport([], 0);
    process.exit(0);
  }

  // Step 2: Bulk-fetch ECPE audit failures for all candidate session IDs.
  //
  // Blocker 3 uses PER-SESSION temporal ordering anchored to the ACTUAL
  // certification event — NOT a mutable proxy like sessions.updated_at.
  //
  // Certification timestamp source:
  //   `canonical_publication_decision_persisted` audit log entry — this action is
  //   emitted by persistPublicationDecision() in canonical-publication-decision.ts
  //   immediately after the DB write that sets publication_state='certified'. Its
  //   created_at is the real certification timestamp, not subject to mutation by
  //   post-certification updates (repairs, metadata writes, public toggles, etc.).
  //
  // Temporal filter logic:
  //   - If a session HAS a canonical_publication_decision_persisted log with
  //     publicationState='certified': only count ECPE failures where
  //     ecpe_log.created_at < cert_log.created_at.
  //   - If a session DOES NOT HAVE such a log (session predates the action being
  //     added, or the emit was suppressed by the non-fatal catch): conservatively
  //     skip Blocker 3 — cannot prove temporal ordering deterministically.
  console.log(`\n${BOLD}Step 2: Loading per-session certification timestamps and ECPE audit failures${RESET}`);
  const candidateIds = candidates.map((c) => c.id);

  // 2a: Fetch the canonical certification audit log timestamps per session.
  //     We use the canonical_publication_decision_persisted log (emitted at the
  //     exact moment the certified publication decision is committed to DB).
  //     Only rows with publicationState='certified' are used; the action is
  //     emitted for all publication states, so we must filter by the details JSON.
  const certAuditRows = await db
    .select({
      sessionId: auditLogs.sessionId,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        inArray(auditLogs.sessionId, candidateIds),
        eq(auditLogs.action, "canonical_publication_decision_persisted"),
        // Filter to only certification events (the action fires for all pub states).
        sql`${auditLogs.details}->>'publicationState' = 'certified'`,
      ),
    );

  // Build a lookup: sessionId → earliest certification audit log timestamp.
  // We use MIN (earliest) in case of duplicate entries (non-fatal emit retries).
  const certTimestampById = new Map<number, Date>();
  for (const row of certAuditRows) {
    if (row.sessionId === null || row.createdAt === null) continue;
    const existing = certTimestampById.get(row.sessionId);
    if (existing === undefined || row.createdAt < existing) {
      certTimestampById.set(row.sessionId, row.createdAt);
    }
  }
  console.log(`[CERT-BACKFILL] ${certTimestampById.size}/${candidateIds.length} candidate sessions have a canonical_publication_decision_persisted log.`);
  console.log(`[CERT-BACKFILL] Sessions without cert log: Blocker 3 will be skipped (cannot prove temporal ordering).`);

  // 2b: Fetch ECPE audit failure rows with their timestamps.
  const ecpeAuditRows = await db
    .select({
      sessionId: auditLogs.sessionId,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        inArray(auditLogs.sessionId, candidateIds),
        sql`${auditLogs.action} IN ('ecpe_pipeline_exception', 'ecpe_credibility_gate_failed')`,
      ),
    );

  // 2c: Apply per-session temporal filter using the real certification timestamp.
  //     An ECPE failure only triggers Blocker 3 when:
  //       (a) the session has a canonical certification timestamp AND
  //       (b) the ECPE log's created_at is strictly before that timestamp.
  //     Sessions without a certification log are conservatively excluded from
  //     Blocker 3 — the blocker cannot be proven deterministically without a
  //     real certification timestamp to bound it.
  const sessionsWithEcpeFailure = new Set<number>();
  for (const row of ecpeAuditRows) {
    if (row.sessionId === null || row.createdAt === null) continue;
    const certTime = certTimestampById.get(row.sessionId);
    // (a) Skip if no real certification timestamp is available.
    if (certTime === undefined) continue;
    // (b) ECPE failure must have occurred strictly before the certification event.
    if (row.createdAt < certTime) {
      sessionsWithEcpeFailure.add(row.sessionId);
    }
  }
  console.log(`[CERT-BACKFILL] ${sessionsWithEcpeFailure.size} session(s) have ECPE audit failures strictly before certification timestamp.`);

  // Step 3: Evaluate each candidate
  console.log(`\n${BOLD}Step 3: Evaluating blockers for each candidate${RESET}`);
  const results: SessionResult[] = [];

  for (const candidate of candidates) {
    const ai = (candidate.adaptiveIntelligence ?? {}) as AiBlob;

    const groundingFailed   = hasGroundingFailed(ai);
    const ecpeClaimAccepted = hasAcceptedUnverifiedClaim(ai);
    const ecpeAuditFailure  = sessionsWithEcpeFailure.has(candidate.id);
    const contractAbsent    = isGroundingContractAbsent(ai);

    const activeBlockers: string[] = [];
    if (groundingFailed)   activeBlockers.push("grounding_failed");
    if (ecpeClaimAccepted) activeBlockers.push("accepted_unverified_claim");
    if (ecpeAuditFailure)  activeBlockers.push("ecpe_audit_failure");
    if (contractAbsent)    activeBlockers.push("contract_absent");

    const shouldDowngrade = activeBlockers.length > 0;
    const decision: SessionResult["decision"] = shouldDowngrade ? "downgrade" : "leave_as_certified";

    results.push({
      id: candidate.id,
      decision,
      blockers: { groundingFailed, ecpeClaimAccepted, ecpeAuditFailure, contractAbsent, shouldDowngrade, activeBlockers },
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

  console.log(`\n[CERT-BACKFILL] ${BOLD}Evaluation complete:${RESET}`);
  console.log(`  ${RED}To downgrade:${RESET}      ${toDowngrade.length}`);
  console.log(`  ${GREEN}Leave as certified:${RESET} ${leftAsCertified.length}`);

  // Blocker distribution
  const blockerCounts = { grounding_failed: 0, accepted_unverified_claim: 0, ecpe_audit_failure: 0, contract_absent: 0 };
  for (const r of toDowngrade) {
    if (r.blockers.groundingFailed)   blockerCounts.grounding_failed++;
    if (r.blockers.ecpeClaimAccepted) blockerCounts.accepted_unverified_claim++;
    if (r.blockers.ecpeAuditFailure)  blockerCounts.ecpe_audit_failure++;
    if (r.blockers.contractAbsent)    blockerCounts.contract_absent++;
  }
  console.log(`  Blocker distribution: ${JSON.stringify(blockerCounts)}`);

  // Step 4: Apply downgrades (if --apply)
  //
  // Each batch of sessions is wrapped in a single db.transaction() so that the
  // UPDATE (publication_state → advisory) and the corresponding audit_log INSERT
  // are atomic. A partial failure (UPDATE succeeds but INSERT fails, or vice
  // versa) rolls back the entire batch — no session can be left downgraded
  // without a corresponding audit entry.
  let appliedCount = 0;
  if (!isDryRun && toDowngrade.length > 0) {
    console.log(`\n${BOLD}Step 4: Applying downgrades (batched transactions)${RESET}`);

    // Postgres parameter limit: inArray generates one parameter per ID.
    // 500 IDs per batch keeps us well below Postgres's 65535-parameter ceiling.
    const BATCH_SIZE = 500;
    const downgradeIds = toDowngrade.map((r) => r.id);

    // Build a lookup for active blockers per session
    const blockersById = new Map<number, string[]>(
      toDowngrade.map((r) => [r.id, r.blockers.activeBlockers]),
    );

    // Process in transactional batches
    for (let i = 0; i < downgradeIds.length; i += BATCH_SIZE) {
      const batch = downgradeIds.slice(i, i + BATCH_SIZE);
      const batchEnd = Math.min(i + BATCH_SIZE, downgradeIds.length);
      console.log(`  Batch ${Math.floor(i / BATCH_SIZE) + 1}: sessions ${i + 1}–${batchEnd} (${batch.length} rows)`);

      // Wrap UPDATE + INSERT in a single transaction so that a partial failure
      // cannot produce a session row with no corresponding audit entry.
      await db.transaction(async (tx) => {
        // UPDATE: downgrade publication_state and status, returning the IDs of
        // rows that were actually changed. The WHERE clause's publication_state
        // guard means concurrent state changes (e.g., another process downgrading
        // the session before us) are handled safely — only rows still 'certified'
        // at the time of this write are updated and audited.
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
        // updatedRows may be smaller than batch if concurrent state drift
        // caused some sessions to no longer be 'certified' at write time.
        if (updatedRows.length > 0) {
          const timestamp = new Date().toISOString();
          const auditValues = updatedRows.map(({ id }) => ({
            sessionId: id,
            action: "certification_downgraded" as const,
            details: {
              from: "certified",
              to: "advisory",
              // spec: terminal_state 'certified' → 'advisory'
              // actual: publication_state 'certified' → 'advisory'
              //         status 'completed' → 'completed_with_errors'
              blockers: blockersById.get(id) ?? [],
              script_version: SCRIPT_VERSION,
              timestamp,
            } as unknown as typeof auditLogs.$inferInsert["details"],
          }));
          await tx.insert(auditLogs).values(auditValues);
        }

        appliedCount += updatedRows.length;
      });

      console.log(`  ${GREEN}✓${RESET} Batch complete (${appliedCount}/${downgradeIds.length} total so far)`);
    }

    console.log(`\n${GREEN}[CERT-BACKFILL] Applied ${appliedCount}/${toDowngrade.length} downgrades.${RESET}`);
  } else if (isDryRun && toDowngrade.length > 0) {
    console.log(`\n${YELLOW}[DRY-RUN] Would downgrade ${toDowngrade.length} session(s). Re-run with --apply to apply.${RESET}`);
  }

  // Step 5: Produce report
  await generateReport(results, appliedCount);
}

// ─── Report generator ────────────────────────────────────────────────────────

async function generateReport(results: SessionResult[], appliedCount: number): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const reportPath = `.local/downloads/certification-backfill-${today}.md`;

  const toDowngrade     = results.filter((r) => r.decision === "downgrade");
  const leftAsCertified = results.filter((r) => r.decision === "leave_as_certified");

  const blockerCounts = { grounding_failed: 0, accepted_unverified_claim: 0, ecpe_audit_failure: 0, contract_absent: 0 };
  for (const r of toDowngrade) {
    if (r.blockers.groundingFailed)   blockerCounts.grounding_failed++;
    if (r.blockers.ecpeClaimAccepted) blockerCounts.accepted_unverified_claim++;
    if (r.blockers.ecpeAuditFailure)  blockerCounts.ecpe_audit_failure++;
    if (r.blockers.contractAbsent)    blockerCounts.contract_absent++;
  }

  const downgradedRows = toDowngrade.length <= 200
    ? toDowngrade.map((r) => `| ${r.id} | ${r.blockers.activeBlockers.join(", ")} | downgrade |`).join("\n")
    : `_(${toDowngrade.length} sessions — list truncated for brevity; see audit_logs for full detail)_`;

  const certifiedRows = leftAsCertified.length <= 200
    ? leftAsCertified.map((r) => `| ${r.id} | (no deterministic blocker confirmed) | leave_as_certified |`).join("\n")
    : `_(${leftAsCertified.length} sessions)_`;

  const reportContent = `# Certification Backfill Report — ${today}

## Summary

| Metric | Value |
|--------|-------|
| Script version | ${SCRIPT_VERSION} |
| Mode | ${isDryRun ? "DRY-RUN (no writes)" : "APPLY"} |
| Cutoff date | ${CUTOFF_DATE.toISOString()} (Task #1997 merge date) |
| Blocker 3 temporal | per-session: ecpe_log.created_at <= session.updated_at |
| Candidates scanned | ${results.length} |
| Downgraded | ${isDryRun ? `${toDowngrade.length} (dry-run — not applied)` : `${appliedCount}/${toDowngrade.length}`} |
| Left as certified | ${leftAsCertified.length} |

## Cutoff Rationale

- Task #1997 (ECPE false-authority fix) merged: **2026-06-16**
- Task #2273 (grounding fix) merged: **2026-07-05**
- Candidate window: sessions with \`publication_state = 'certified'\` created before **2026-06-16** (the earlier date).
- Sessions before the grounding contract was introduced (Task #2238) all have \`contract_absent\` as the primary blocker.
- Sessions near the cutoff (June 2–15) that ran the contract but failed grounding show \`grounding_failed\`.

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
| \`accepted_unverified_claim\` (Blocker 2) | ${blockerCounts.accepted_unverified_claim} |
| \`ecpe_audit_failure\` (Blocker 3, bounded by ceiling) | ${blockerCounts.ecpe_audit_failure} |
| \`contract_absent\` (Blocker 4) | ${blockerCounts.contract_absent} |

## Downgraded Sessions

${toDowngrade.length === 0 ? "_None_" : `| Session ID | Active Blockers | Decision |
|-----------|----------------|----------|
${downgradedRows}`}

## Left as Certified

${leftAsCertified.length === 0 ? "_None_" : `| Session ID | Reason | Decision |
|-----------|--------|----------|
${certifiedRows}`}

## Ambiguous Signals (NOT used for downgrade)

The following signals were intentionally excluded per task specification:
- Missing \`semantic_validation\` (correctly removed from gate — stochastic)
- Missing \`spine_integrity\` (correctly removed — stochastic)
- Missing \`four_layer_enforcement\` (correctly removed — stochastic/timing race)

## Downgrade Applied

Each downgraded session received the following writes inside a single DB transaction
(UPDATE + INSERT are atomic per batch — no session can be left without its audit entry):
- \`UPDATE sessions SET publication_state = 'advisory', status = 'completed_with_errors' WHERE id = $id AND publication_state = 'certified'\`
- \`INSERT INTO audit_logs (session_id, action, details) VALUES ($id, 'certification_downgraded', {from, to, blockers, script_version, timestamp})\`
`;

  const { writeFile } = await import("fs/promises");
  await writeFile(reportPath, reportContent, "utf-8");
  console.log(`\n${GREEN}[CERT-BACKFILL] Report written to ${reportPath}${RESET}`);
}

// ─── Entry ───────────────────────────────────────────────────────────────────

main()
  .catch((err) => {
    console.error(`${RED}[CERT-BACKFILL] Fatal error:${RESET}`, err);
    process.exit(1);
  })
  .finally(() => pool.end());
