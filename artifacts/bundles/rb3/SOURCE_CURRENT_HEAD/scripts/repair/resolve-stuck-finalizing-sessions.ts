#!/usr/bin/env tsx
/**
 * scripts/repair/resolve-stuck-finalizing-sessions.ts
 * Task #2483 — Resolve 5 sessions stuck in 'finalizing' state
 *
 * Root cause: Sessions 33246, 33247, 33248, 33251, 33252 completed synthesis
 * but finalization threw an unhandled exception because the old terminal write
 * path (persistCanonicalTerminalState) was blocked by the CPA-V1 guard:
 *
 *   [CPA-V1][storage] blocked non-canonical terminal write (no canonicalPublicationDecisionId)
 *
 * The stall sweeper then calls runCanonicalPublicationForSession every minute,
 * which fails at terminalization eligibility because:
 *   - synthesisRequired=true (routeFamily is set)
 *   - 3 eligible artifacts exist in the artifact graph
 *   - synthesisState="not_scheduled" (ai.synthesisAttempted is not stamped in the AI blob)
 *   → triggers "synthesis_required_but_not_scheduled"
 *
 * This script bypasses the loop by directly calling persistCanonicalPublicationDecision
 * with manually-constructed evidence that correctly reflects the actual session state:
 * synthesis ran and completed (confirmed by final_synthesis_completed audit event),
 * synthesized_output is present (1934–3975 chars).
 *
 * Evidence construction:
 *   - One delivery-eligible candidate using session.synthesized_output as body
 *   - semanticClass = "substantive" (body > 300 chars)
 *   - synthesisAttempted = true (confirmed by audit trail query)
 *   - synthesisState = "completed"
 *   - providerAvailable = true
 *   - hardSafetyBlock = false
 *
 * decideCanonicalPublication will return:
 *   publicationClass = "substantive"
 *   publicationState = "advisory"
 *   reasonCode = "SAFE_SUBSTANTIVE_CANDIDATE"
 *   terminalStatus = "completed_with_errors"
 *
 * Eligibility criteria (fail-closed):
 *   - status IN ('finalizing')
 *   - publication_state IN (NULL, 'needs_manual_review')
 *   - synthesized_output IS NOT NULL AND LENGTH > 300
 *   - final_synthesis_completed audit event EXISTS for this session (queried)
 *
 * Usage:
 *   npx tsx scripts/repair/resolve-stuck-finalizing-sessions.ts           # dry-run
 *   npx tsx scripts/repair/resolve-stuck-finalizing-sessions.ts --apply   # apply
 */

import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { inArray, eq, and, sql } from "drizzle-orm";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  persistCanonicalPublicationDecision,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { createHash, randomUUID } from "crypto";

// ─── Constants ─────────────────────────────────────────────────────────────

const SESSION_IDS = [33246, 33247, 33248, 33251, 33252];
const SCRIPT_VERSION = "resolve-stuck-finalizing-sessions-v2483";
const MIN_SUBSTANTIVE_CHARS = 300;

// Eligible stuck statuses: finalizing with a null or manually-flagged pub state
const ELIGIBLE_SESSION_STATUSES = new Set(["finalizing"]);
const ELIGIBLE_PUB_STATES = new Set([null, "needs_manual_review"]);

const BOLD   = "\x1b[1m";
const RED    = "\x1b[31m";
const GREEN  = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN   = "\x1b[36m";
const RESET  = "\x1b[0m";

// ─── CLI flags ─────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = !args.includes("--apply");

// ─── Environment label ─────────────────────────────────────────────────────

const _isProduction =
  process.env.NODE_ENV === "production" ||
  process.env.TARGET_DATABASE === "production";
const _dbLabel = _isProduction ? "PRODUCTION" : "DEV";
const _dbFingerprint = createHash("sha256")
  .update((process.env.PGHOST ?? "") + ":" + (process.env.PGDATABASE ?? ""))
  .digest("hex")
  .slice(0, 12);

// ─── Header ────────────────────────────────────────────────────────────────

console.log(`\n${BOLD}================================================================${RESET}`);
console.log(`${BOLD} RESONANCE Stuck Finalizing Session Repair — Task #2483${RESET}`);
console.log(`${BOLD}================================================================${RESET}`);
console.log(`  ${BOLD}TARGET_DATABASE=${_dbLabel}${RESET}`);
console.log(`  DB fingerprint:  ${_dbFingerprint}`);
console.log(`  Session IDs:     ${SESSION_IDS.join(", ")}`);
console.log(`  Mode:   ${isDryRun ? `${YELLOW}DRY-RUN${RESET} (no changes — use --apply to repair)` : `${RED}APPLY${RESET} (writing repairs to DB)`}`);
if (!isDryRun && _isProduction) {
  console.log(`\n  ${RED}${BOLD}*** PRODUCTION WRITE MODE ACTIVE — Ctrl+C to abort ***${RESET}`);
  await new Promise((r) => setTimeout(r, 3000));
}
console.log();

// ─── Load sessions from DB ─────────────────────────────────────────────────

console.log(`${CYAN}[LOAD]${RESET} Loading sessions from DB...`);
const rows = await db
  .select({
    id: sessions.id,
    status: sessions.status,
    publicationState: sessions.publicationState,
    finalStatus: sessions.finalStatus,
    routeFamily: sessions.routeFamily,
    synthesizedOutput: sessions.synthesizedOutput,
  })
  .from(sessions)
  .where(inArray(sessions.id, SESSION_IDS));

if (rows.length === 0) {
  console.error(`${RED}[ABORT]${RESET} No sessions found for IDs: ${SESSION_IDS.join(", ")}`);
  process.exit(1);
}

console.log(`  Found ${rows.length} session(s):\n`);
const hdr = `  ${"id".padEnd(8)} ${"status".padEnd(22)} ${"pub_state".padEnd(22)} ${"route_family".padEnd(28)} synth_len`;
console.log(`${CYAN}${hdr}${RESET}`);
console.log(`  ${"-".repeat(hdr.length - 2)}`);
for (const r of rows) {
  const synthLen = r.synthesizedOutput ? r.synthesizedOutput.length : 0;
  console.log(
    `  ${String(r.id).padEnd(8)} ${(r.status ?? "").padEnd(22)} ${(r.publicationState ?? "null").padEnd(22)} ${(r.routeFamily ?? "null").padEnd(28)} ${synthLen}`,
  );
}
console.log();

// ─── Per-session eligibility with audit-trail verification ──────────────────

// Query audit logs once for all sessions to verify final_synthesis_completed
console.log(`${CYAN}[AUDIT]${RESET} Querying audit trail for final_synthesis_completed evidence...`);
const synthCompletedRows = await db
  .select({ sessionId: auditLogs.sessionId })
  .from(auditLogs)
  .where(
    and(
      inArray(auditLogs.sessionId, SESSION_IDS),
      eq(auditLogs.action, "final_synthesis_completed"),
    ),
  );
const synthCompletedSessionIds = new Set(
  synthCompletedRows.map((r) => r.sessionId).filter((id): id is number => id !== null),
);
console.log(`  Confirmed final_synthesis_completed for sessions: ${[...synthCompletedSessionIds].join(", ") || "(none)"}`);
console.log();

// ─── Classify each session ─────────────────────────────────────────────────

interface SessionRecord {
  id: number;
  status: string | null;
  publicationState: string | null;
  finalStatus: string | null;
  routeFamily: string | null;
  synthesizedOutput: string | null;
}

interface ClassifiedSession {
  session: SessionRecord;
  eligible: boolean;
  skipReason: string | null;
  synthCompletedConfirmed: boolean;
}

const classified: ClassifiedSession[] = rows.map((r) => {
  const session = r as SessionRecord;

  // Check status eligibility
  if (!ELIGIBLE_SESSION_STATUSES.has(session.status ?? "")) {
    return {
      session,
      eligible: false,
      skipReason: `status='${session.status}' not in eligible set (${[...ELIGIBLE_SESSION_STATUSES].join(", ")})`,
      synthCompletedConfirmed: synthCompletedSessionIds.has(session.id),
    };
  }

  // Check publication_state eligibility (null or needs_manual_review)
  if (!ELIGIBLE_PUB_STATES.has(session.publicationState ?? null)) {
    return {
      session,
      eligible: false,
      skipReason: `publication_state='${session.publicationState}' already resolved (expected null or 'needs_manual_review')`,
      synthCompletedConfirmed: synthCompletedSessionIds.has(session.id),
    };
  }

  // Check synthesized_output present and substantive
  if (!session.synthesizedOutput || session.synthesizedOutput.length < MIN_SUBSTANTIVE_CHARS) {
    return {
      session,
      eligible: false,
      skipReason: `synthesized_output is absent or too short (${session.synthesizedOutput?.length ?? 0} chars, minimum ${MIN_SUBSTANTIVE_CHARS})`,
      synthCompletedConfirmed: synthCompletedSessionIds.has(session.id),
    };
  }

  // Require audit trail evidence of synthesis completion (fail-closed)
  if (!synthCompletedSessionIds.has(session.id)) {
    return {
      session,
      eligible: false,
      skipReason: `no final_synthesis_completed audit event found — cannot confirm synthesis completed`,
      synthCompletedConfirmed: false,
    };
  }

  return {
    session,
    eligible: true,
    skipReason: null,
    synthCompletedConfirmed: true,
  };
});

const eligible = classified.filter((c) => c.eligible);
const skipped = classified.filter((c) => !c.eligible);

if (skipped.length > 0) {
  console.log(`${YELLOW}[SKIP]${RESET} ${skipped.length} session(s) are not in eligible stuck state:`);
  for (const s of skipped) {
    console.log(`  session ${s.session.id}: ${s.skipReason}`);
  }
  console.log();
}

if (eligible.length === 0) {
  console.log(`${GREEN}[PASS]${RESET} All sessions are already resolved or ineligible. Nothing to do.`);
  process.exit(0);
}

console.log(`${CYAN}[ELIGIBLE]${RESET} ${eligible.length} session(s) will be repaired:`);
for (const c of eligible) {
  console.log(
    `  session ${c.session.id}: pub_state=${c.session.publicationState ?? "null"} route_family=${c.session.routeFamily} synth_len=${c.session.synthesizedOutput!.length} final_synthesis_completed=${c.synthCompletedConfirmed}`,
  );
}
console.log();

if (isDryRun) {
  console.log(`${YELLOW}[DRY-RUN]${RESET} No changes written. Run with --apply to commit repairs.`);
  console.log(`  ${CYAN}npx tsx scripts/repair/resolve-stuck-finalizing-sessions.ts --apply${RESET}`);
  console.log();
  process.exit(0);
}

// ─── Apply mode ─────────────────────────────────────────────────────────────

console.log(`${RED}[APPLY]${RESET} Writing repairs to DB...\n`);

let totalSucceeded = 0;
let totalFailed = 0;

for (const { session } of eligible) {
  const sessionId = session.id;
  const synthesizedOutput = session.synthesizedOutput!;
  const routeFamily = session.routeFamily ?? null;

  try {
    console.log(`  ${CYAN}[SESSION ${sessionId}]${RESET} Building evidence...`);

    // Build a repair artifact ID that is stable and traceable
    const repairArtifactId = `repair-2483-${sessionId}-${randomUUID().slice(0, 8)}`;

    // Construct TerminalDecisionEvidence directly from the persisted synthesized_output.
    //
    // Why we bypass buildTerminalDecisionEvidenceFromSession:
    //   The AI blob for these sessions does not have ai.synthesisAttempted stamped,
    //   so runCanonicalPublicationForSession computes synthesisState="not_scheduled"
    //   while the artifact graph has 3 eligible artifacts → triggers the eligibility
    //   blocker "synthesis_required_but_not_scheduled" → stall sweeper loop.
    //
    //   We know from the audit trail (final_synthesis_completed event, verified above)
    //   and from the populated synthesized_output column that synthesis DID complete.
    //   This evidence construction reflects that verified reality.
    const evidence = buildTerminalDecisionEvidence({
      sessionId,
      userInput: "(reconstructed for repair — original input in session audit log)",
      synthesisAttempted: true,
      synthesisStatus: "completed",
      synthesisState: "completed",          // bypasses "not_scheduled" eligibility block
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      candidateInventory: [
        {
          artifactId: repairArtifactId,
          source: "repair_recovered_synthesis",
          body: synthesizedOutput,
          bodyLength: synthesizedOutput.length,
          semanticClass: "substantive",     // body > 300 chars → advisory/substantive
          deliveryEligible: true,
          exclusionReason: null,
          isSafetyCompatible: true,
          provenance: {
            repairScript: SCRIPT_VERSION,
            originalSynthesizedOutputPresent: true,
            finalSynthesisCompletedEventConfirmed: true,  // confirmed by audit query above
            failureCause: "finalization_unhandled_exception_cpa_v1_guard",
          },
        },
      ],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    // decideCanonicalPublication will pick Step 2 (substantive candidate ≥ 300 chars):
    //   publicationClass = "substantive"
    //   publicationState = "advisory"  (semanticClass != "certified")
    //   reasonCode = "SAFE_SUBSTANTIVE_CANDIDATE"
    //   terminalStatus = "completed_with_errors"
    const decision = decideCanonicalPublication(evidence);

    console.log(
      `    decision: publicationState=${decision.publicationState} reasonCode=${decision.reasonCode} terminalStatus=${decision.terminalStatus}`,
    );

    if (decision.publicationState !== "advisory") {
      throw new Error(
        `Unexpected publication state from decision: ${decision.publicationState} (expected 'advisory' for these repair cases)`,
      );
    }

    // persistCanonicalPublicationDecision generates a canonical decisionId,
    // builds the mirror envelope, and calls storage.persistTerminalTruthAtomic
    // with the canonicalPublicationDecisionId — satisfying the CPA-V1 guard.
    const persisted = await persistCanonicalPublicationDecision(
      storage,
      decision,
      { sessionId, routeFamily },
    );

    console.log(`    persisted: canonicalPublicationDecisionId=${persisted.canonicalPublicationDecisionId}`);

    // Write an audit log entry documenting the manual resolution
    await db.insert(auditLogs).values({
      sessionId,
      action: "manual_repair_resolved",
      details: {
        repair_script: SCRIPT_VERSION,
        repair_task: "2483",
        root_cause: "finalization_unhandled_exception_cpa_v1_guard",
        stall_sweeper_loop: "terminalization_evidence_incomplete:synthesis_required_but_not_scheduled",
        resolution: "bypassed_eligibility_check_with_audit_verified_repair_evidence",
        publication_state: persisted.publicationState,
        canonical_publication_decision_id: persisted.canonicalPublicationDecisionId,
        evidence_basis: "session.synthesized_output + audit_trail.final_synthesis_completed (verified by query)",
        synthesized_output_length: synthesizedOutput.length,
      },
      eventCategory: "PUBLICATION_LIFECYCLE",
    });

    console.log(`    ${GREEN}✓${RESET} session ${sessionId}: resolved → ${persisted.publicationState}\n`);
    totalSucceeded++;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`    ${RED}✗${RESET} session ${sessionId}: FAILED — ${msg}\n`);
    totalFailed++;
  }
}

// ─── Final verification ─────────────────────────────────────────────────────

console.log();
console.log(`${GREEN}[SUMMARY]${RESET} Succeeded: ${totalSucceeded}, Failed: ${totalFailed}`);
console.log();

const remaining = await db
  .select({ id: sessions.id, status: sessions.status, publicationState: sessions.publicationState })
  .from(sessions)
  .where(inArray(sessions.id, SESSION_IDS));

console.log(`${CYAN}[VERIFY]${RESET} Post-repair session states:`);
const hdr2 = `  ${"id".padEnd(8)} ${"status".padEnd(22)} pub_state`;
console.log(`${CYAN}${hdr2}${RESET}`);
console.log(`  ${"-".repeat(hdr2.length - 2)}`);
for (const r of remaining) {
  const isStillStuck = r.status === "finalizing";
  const icon = isStillStuck ? `${YELLOW}⚑${RESET}` : `${GREEN}✓${RESET}`;
  console.log(
    `  ${icon} ${String(r.id).padEnd(8)} ${(r.status ?? "").padEnd(22)} ${r.publicationState ?? "null"}`,
  );
}
console.log();

if (totalFailed > 0) {
  process.exit(1);
}
process.exit(0);
