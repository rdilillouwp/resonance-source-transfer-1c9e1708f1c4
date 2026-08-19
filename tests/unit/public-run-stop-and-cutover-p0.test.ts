import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("public-run stop, receipt, and cutover contracts", () => {
  it("stops through canonical closure and authorizes zero-work refund only after the terminal fence", () => {
    const routes = source("server/routes.ts");
    const start = routes.indexOf('app.post("/api/public/sessions/:id/stop"');
    const stop = routes.slice(start, routes.indexOf("// --- AUTO-RUN", start));
    expect(stop).toContain('reason: "user_requested_stop"');
    expect(stop).toContain("if (!closure.persisted)");
    expect(stop).toContain("settledPhaseExecs");
    expect(stop).toContain("session.publicRunClaimId");
    expect(stop).toContain("requireZeroPassedWork: true");
    expect(stop).toContain("STOP_COMMITTED_REFUND_PENDING");
    expect(stop).not.toContain('updateSessionStatus(sessionId, "cancelled"');

    const adminStart = routes.indexOf('app.post("/api/admin/test-run/:id/stop"');
    const adminStop = routes.slice(adminStart, routes.indexOf("// --- SEQUENTIAL RUN", adminStart));
    expect(adminStop).toContain('reason: "user_requested_stop"');
    expect(adminStop).toContain("if (!closure.persisted)");
    expect(adminStop).not.toContain('updateSessionStatus(sessionId, "cancelled"');
  });

  it("fences late phase passes and checks canonical passed work inside the refund transaction", () => {
    const storage = source("server/storage.ts");
    const closure = source("server/lib/runtime/terminal-closure.ts");
    expect(closure.match(/userCancelled: input\.reason === "user_requested_stop"/g)).toHaveLength(2);
    expect(storage).toContain('status AS "actualStatus"');
    expect(storage).toContain("PROTECTED_TERMINAL_STATUS_SET.has(live.actualStatus as TerminalStatus)");
    expect(storage).toContain("options.requireZeroPassedWork");
    expect(storage).toContain("FROM phase_dispositions pd");
    expect(storage).toContain("pd.is_canonical = TRUE");
    expect(storage).toContain("pd.disposition = 'passed'");
  });

  it("creates every comparison member and seals its debit before launching any provider", () => {
    const routes = source("server/routes.ts");
    const start = routes.indexOf("const comparisonGroupId = randomUUID()");
    const end = routes.indexOf("// --- PUBLIC COMPARISON GROUP STATUS", start);
    const comparison = routes.slice(start, end);
    const bind = comparison.indexOf("await storage.bindPublicRunDebit");
    const launch = comparison.indexOf("for (const launch of comparisonLaunchers) launch()");
    expect(bind).toBeGreaterThanOrEqual(0);
    expect(launch).toBeGreaterThan(bind);
    expect(comparison).toContain("comparisonLaunchers.push(() => {");
    expect(comparison).toContain("Debit membership is a two-phase protocol");
  });

  it("never reuses revoked principals and deletes invite authority transactionally or not at all", () => {
    const storage = source("server/storage.ts");
    const redeemStart = storage.indexOf("async redeemInviteCode");
    const redeem = storage.slice(redeemStart, storage.indexOf("async incrementInviteCodeUseCount", redeemStart));
    expect(redeem.match(/NOT LIKE 'revoked:%'/g)).toHaveLength(2);
    const deleteStart = storage.indexOf("async deleteInviteCode");
    const deleteInvite = storage.slice(deleteStart, storage.indexOf("async createPersonalizedInvite", deleteStart));
    expect(deleteInvite).toContain("db.transaction");
    expect(deleteInvite).toContain("INVITE_FINANCIAL_DELETE_FORBIDDEN");
    expect(deleteInvite.indexOf("INVITE_FINANCIAL_DELETE_FORBIDDEN")).toBeLessThan(
      deleteInvite.indexOf("tx.delete(personalizedInvites)"),
    );
    const updateStart = storage.indexOf("async updateAccount(");
    const updateAccount = storage.slice(updateStart, storage.indexOf("async consumeRecoveryCode", updateStart));
    expect(updateAccount).toContain("FOR UPDATE OF d");
    expect(updateAccount).toContain("sensitive_account_credential_revocation");
    expect(updateAccount.indexOf("SELECT id FROM user_sessions")).toBeLessThan(
      updateAccount.indexOf("tx.update(accounts)"),
    );
  });

  it("uses principal then debit then work/source lock order across competing lifecycle paths", () => {
    const storage = source("server/storage.ts");
    for (const [startMarker, endMarker] of [
      ["async bindPublicRunDebit(", "async cancelPublicRunDebit("],
      ["async cancelPublicRunDebit(", "async validateSessionToken("],
    ] as const) {
      const start = storage.indexOf(startMarker);
      const block = storage.slice(start, storage.indexOf(endMarker, start + startMarker.length));
      const owner = block.indexOf("SELECT id FROM user_sessions");
      const debit = block.indexOf("FROM public_run_debits\n        WHERE claim_id");
      expect(owner).toBeGreaterThanOrEqual(0);
      expect(debit).toBeGreaterThan(owner);
    }
    const restoreStart = storage.indexOf("async restoreSessionCredits(");
    const restore = storage.slice(restoreStart, storage.indexOf("async reconcilePublicRunDebitReceipts", restoreStart));
    expect(restore.indexOf("SELECT id FROM user_sessions")).toBeLessThan(
      restore.indexOf("FOR UPDATE OF d"),
    );
    const createStart = storage.indexOf("async createSession(");
    const create = storage.slice(createStart, storage.indexOf("async createSessionWithAuditLogs", createStart));
    expect(create.indexOf("SELECT id FROM user_sessions")).toBeLessThan(
      create.indexOf("FROM public_run_debits d"),
    );
  });

  it("limits legacy debit blockers to an exact orphaned reservation", () => {
    const serverIndex = source("server/index.ts");
    const startupStart = serverIndex.indexOf("const legacy = await db.execute");
    const startupEnd = serverIndex.indexOf("const incomplete = await db.execute", startupStart);
    const startupLegacy = serverIndex.slice(startupStart, startupEnd);

    const release = source("scripts/release-gate.ts");
    const releaseEnd = release.indexOf(") AS public_run_legacy_debits_reconciled");
    const releaseStart = release.lastIndexOf("NOT EXISTS (", releaseEnd);
    const releaseLegacy = release.slice(releaseStart, releaseEnd);

    const exactLegacyScope = /WHERE us\.active_run_claim_id IS NULL\s+AND us\.reserved_run_balance IS NOT NULL/;
    expect(startupStart).toBeGreaterThanOrEqual(0);
    expect(startupEnd).toBeGreaterThan(startupStart);
    expect(releaseStart).toBeGreaterThanOrEqual(0);
    expect(releaseEnd).toBeGreaterThan(releaseStart);
    expect(startupLegacy).toMatch(exactLegacyScope);
    expect(releaseLegacy).toMatch(exactLegacyScope);
    expect(startupLegacy).not.toContain("us.has_run = TRUE");
    expect(releaseLegacy).not.toContain("us.has_run = TRUE");
  });

  it("pins the full receipt schema, row consistency, and legacy financial cutover gates", () => {
    const release = source("scripts/release-gate.ts");
    const health = source("server/lib/schema-health.ts");
    const migration = source("migrations/0104_v1_parse_run_billing_settlement.sql");
    expect(release).toContain("public_run_debit_rows_consistent");
    expect(release).toContain("v1_legacy_financial_dispositions_clear");
    expect(release).toContain("count(*) = 16");
    expect(release).toContain("active.user_session_id IS DISTINCT FROM us.id");
    expect(release).toContain("pub.publication_state IN ('certified', 'advisory')");
    for (const column of ["created_at", "updated_at", "claimed_at", "refunded_at", "refund_reason"]) {
      expect(release).toContain(`'${column}'`);
      expect(health).toContain(`column: "${column}"`);
    }
    expect(migration).toContain("updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP");
  });
});
