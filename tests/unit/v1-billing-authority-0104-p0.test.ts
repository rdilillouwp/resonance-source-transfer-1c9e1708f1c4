import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../server/storage", () => ({ storage: {} }));
vi.mock("../../server/db", () => ({ pool: {}, db: {} }));

import { computeV1RequestFingerprint } from "../../server/lib/v1-parse-run-billing";
import { scanV1BillingWriterUniqueness } from "../../scripts/check-v1-billing-writer-uniqueness";
import { API_SPEC } from "../../server/api-spec";
import { DEFAULT_V1_TIER_SLUG } from "../../shared/protocol-tiers";

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("0104 exact V1 billing authority", () => {
  it("fingerprints every request-affecting field with stable constraint ordering", () => {
    const base = {
      apiKeyId: 17,
      tierId: 5,
      normalizedInput: "Choose the safer option.",
      domain: "decision",
      constraints: { z: [3, { b: true, a: false }], a: "first" },
    };
    const same = computeV1RequestFingerprint({
      ...base,
      constraints: { a: "first", z: [3, { a: false, b: true }] },
    });
    const fingerprint = computeV1RequestFingerprint(base);
    expect(fingerprint).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(same).toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, domain: "other" })).not.toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, constraints: { a: "changed" } })).not.toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, explicitModelOutput: "" })).not.toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, explicitModelOutput: "model" })).not.toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, apiKeyId: 18 })).not.toBe(fingerprint);
    expect(computeV1RequestFingerprint({ ...base, tierId: 6 })).not.toBe(fingerprint);
  });

  it("has exactly one production billing-events writer and retired generic mutators", () => {
    expect(scanV1BillingWriterUniqueness()).toEqual([]);
  });

  it("creates the parse run before its bound reservation and never enters an overage path", () => {
    const routes = source("server/v1-routes.ts");
    const start = routes.indexOf('app.post("/v1/parses"');
    const end = routes.indexOf('app.get("/v1/parses/:id"', start);
    const post = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(post.indexOf("INSERT INTO parse_runs")).toBeGreaterThanOrEqual(0);
    expect(post.indexOf("INSERT INTO credits_ledger")).toBeGreaterThan(post.indexOf("INSERT INTO parse_runs"));
    expect(post).toContain("parse_run_id");
    expect(post).toContain("Automatic overage and paid top-ups are disabled");
    expect(post).not.toContain("overage_grant");
    expect(post).not.toMatch(/chargeVaultedPayment\s*\(/);
    expect(post).not.toMatch(/createPaypalCaptureAttempt\s*\(/);
  });

  it("uses the live focused tier as the runtime, admin-approval, and OpenAPI default", () => {
    const routes = source("server/v1-routes.ts");
    const postStart = routes.indexOf('app.post("/v1/parses"');
    const post = routes.slice(postStart, routes.indexOf('app.get("/v1/parses/:id"', postStart));
    const approvalStart = routes.indexOf('app.post("/api/admin/api-access-requests/:id/approve"');
    const approval = routes.slice(
      approvalStart,
      routes.indexOf('app.post("/api/admin/api-access-requests/:id/reject"', approvalStart),
    );
    const tierSchema = API_SPEC.components.schemas.SubmitDecisionRequest.properties.tier as {
      enum: string[];
      default: string;
      description: string;
    };
    expect(DEFAULT_V1_TIER_SLUG).toBe("focused");
    expect(tierSchema.enum).toEqual(["focused", "full_protocol"]);
    expect(tierSchema.default).toBe("focused");
    expect(tierSchema.description).toContain("focused costs 2 credits");
    expect(tierSchema.description).toContain("full_protocol costs 6 credits");
    expect(post).toContain("tierSlug || DEFAULT_V1_TIER_SLUG");
    expect(approval).toContain("tierSlug || DEFAULT_V1_TIER_SLUG");
    expect(post).not.toContain('tierSlug || "standard"');
    expect(approval).not.toContain('tierSlug || "standard"');
  });

  it("validates idempotency keys and binds replays to the exact request fingerprint", () => {
    const routes = source("server/v1-routes.ts");
    expect(routes).toContain("/^[\\x21-\\x7e]{1,255}$/");
    expect(routes).toContain('Buffer.byteLength(value, "utf8") <= 255');
    expect(routes).toContain("existing.requestFingerprintSha256 !== requestFingerprint");
    expect(routes).toContain("request_fingerprint_sha256 !== requestFingerprint");
    expect(routes).toContain("Idempotency-Key is already bound to a different request.");
  });

  it("claims dispatch and session linkage with CAS before recording input", () => {
    const routes = source("server/v1-routes.ts");
    const start = routes.indexOf("export async function dispatchParseRun");
    const dispatch = routes.slice(start, routes.indexOf("export async function finalizeParseRun", start));
    expect(dispatch).toContain("WHERE id = $1 AND status = 'pending'");
    expect(dispatch).toContain("WHERE id = $1 AND status = 'running' AND session_id IS NULL");
    expect(dispatch.indexOf("SET session_id = $2")).toBeLessThan(dispatch.indexOf("recordSessionInput"));
    expect(dispatch).toContain("v1_dispatch_prelink_failure_cleanup");
    expect(dispatch).toContain("isSuccessfulTerminalTruthWriteReceipt(receipt)");
  });

  it("filters stale reconciliation to actionable rows and never infers linked liveness", () => {
    const helper = source("server/lib/v1-parse-run-billing.ts");
    const reconcile = helper.slice(helper.indexOf("export async function reconcileStaleV1ParseRuns"));
    expect(reconcile).toContain("request_fingerprint_sha256 !~ '^v1:[0-9a-f]{64}$'");
    expect(reconcile).toContain("OR session_id IS NULL");
    expect(reconcile).toContain("publication_records pr");
    expect(reconcile).toContain("hardlocked_reviewable");
    expect(reconcile).toContain("ORDER BY billing_reconcile_checked_at ASC NULLS FIRST, id");
    expect(helper).toContain("SET billing_reconcile_checked_at = CURRENT_TIMESTAMP");
    expect(reconcile).toContain("Linked non-terminal and recoverable sessions remain reserved");
    expect(reconcile).not.toContain("has_live_owner");
  });

  it("gates traffic until the unlinked crash-window repair settles, then runs full settlement periodically", () => {
    const index = source("server/index.ts");
    const startupGate = index.indexOf("const STARTUP_HEALTH_PATHS");
    const cookieParser = index.indexOf("app.use(cookieParser())");
    const bodyParser = index.indexOf("express.json(");
    const csrf = index.indexOf("app.use(csrfProtection())");
    const downloadRoute = index.indexOf('app.get("/dl/bundle/:part"');
    const publicDebit = index.indexOf('"reconcilePublicRunDebitBindings"');
    const startup = index.indexOf("reconcileStaleV1ParseRuns({ startupSafeOnly: true, staleMinutes: 0 })");
    const legacyFinancial = index.indexOf("reconcileLegacyV1FinancialDispositions()", startup);
    const listen = index.indexOf("httpServer.listen");
    const trafficReady = index.indexOf("bootReady = true", startup);
    const backgroundRelease = index.indexOf("signalBound()", startup);
    const postDeployTrigger = index.indexOf('import("./lib/boot/post-deploy-trigger")', startup);
    expect(startupGate).toBeGreaterThanOrEqual(0);
    expect(startupGate).toBeLessThan(cookieParser);
    expect(startupGate).toBeLessThan(bodyParser);
    expect(startupGate).toBeLessThan(csrf);
    expect(startupGate).toBeLessThan(downloadRoute);
    expect(startup).toBeGreaterThanOrEqual(0);
    expect(listen).toBeLessThan(publicDebit);
    expect(publicDebit).toBeLessThan(startup);
    expect(legacyFinancial).toBeGreaterThan(startup);
    expect(legacyFinancial).toBeLessThan(trafficReady);
    expect(startup).toBeLessThan(trafficReady);
    expect(trafficReady).toBeLessThan(backgroundRelease);
    expect(backgroundRelease).toBeLessThan(postDeployTrigger);
    expect(index.match(/bootReady = true/g)).toHaveLength(1);
    for (const path of ["/healthz/live", "/healthz/ready", "/healthz", "/api/health"]) {
      expect(index).toContain(`"${path}"`);
    }
    expect(index).toContain('req.method === "GET" || req.method === "HEAD"');
    expect(index).toContain('req.path === "/"');
    expect(index).toContain('reason: bootError ?? "critical_startup_checks_pending"');
    expect(index.indexOf('return res.status(503).json({')).toBeLessThan(startup);
    expect(index).toContain("setInterval(() =>");
    expect(index).toContain("reconcileStaleV1ParseRuns().catch");
    expect(index.match(/reconcileLegacyV1FinancialDispositions\(\)/g)).toHaveLength(1);
    expect(index).toContain("result.blocked > 0 || result.errors > 0");
    expect(index).toContain("[V1-LEGACY-FINANCIAL] Startup reconciliation failed — refusing to start");
    expect(index).toContain("v1ReconcileResult.errors > 0");
  });

  it("migration preflights corruption and makes every exact receipt field non-null", () => {
    const migration = source("migrations/0104_v1_parse_run_billing_settlement.sql");
    expect(migration).toContain("0104 blocked: credits_ledger has orphan parse_run_id rows");
    expect(migration).toContain("0104 blocked: invalid billing values");
    expect(migration).toContain("credits_ledger_parse_run_id_parse_runs_id_fk");
    expect(migration).toContain("credits_ledger_reverses_ledger_id_fk");
    expect(migration).toContain("billing_events_reservation_ledger_id_fk");
    expect(migration).toContain("protocol_tiers_credit_cost_positive");
    expect(migration).toContain("parse_runs_credits_cost_positive");
    expect(migration).toContain("organizations_monthly_credits_used_nonnegative");
    expect(migration).toContain("billing_reconcile_checked_at");
    expect(migration).toContain("organizations_auto_overage_disabled_0104");
    expect(migration).toContain("SET auto_overage_enabled = FALSE");
    for (const exactField of [
      "publication_id IS NOT NULL",
      "publication_body_sha256 IS NOT NULL",
      "request_fingerprint_sha256 IS NOT NULL",
      "reservation_ledger_id IS NOT NULL",
    ]) {
      expect(migration).toContain(exactField);
    }
    expect(migration).toContain("VALIDATE CONSTRAINT billing_events_v1_exact_settlement");
  });

  it("schema health and release gate require the same validated 0104 authority", () => {
    const health = source("server/lib/schema-health.ts");
    const release = source("scripts/release-gate.ts");
    for (const name of [
      "billing_events_v1_exact_settlement",
      "credits_ledger_parse_run_lifecycle_unique",
      "billing_events_reservation_ledger_id_fk",
      "organizations_monthly_credits_used_nonnegative",
      "organizations_auto_overage_disabled_0104",
    ]) {
      expect(health).toContain(name);
      expect(release).toContain(name);
    }
    expect(release).toContain("be.request_fingerprint_sha256 IS DISTINCT FROM pr.request_fingerprint_sha256");
    expect(release).toContain("cl.amount::numeric IS DISTINCT FROM -pr.credits_cost::numeric");
    expect(release).toContain("v1_legacy_success_not_mislabeled_exact");
    expect(release).toContain("v1_exact_lifecycle_rows");
    expect(release).toContain("IS DISTINCT FROM (pr.status = 'succeeded')");
    expect(release).toMatch(/pr\.status = 'succeeded'[\s\S]*?reversal\.type = 'reservation_reversal'/);
    expect(release).toMatch(/pr\.status IN \('failed', 'cancelled'\)[\s\S]*?reservation\.amount::numeric = -pr\.credits_cost::numeric/);
    expect(release).toMatch(/pr\.status IN \('pending', 'running'\)[\s\S]*?reversal\.type = 'reservation_reversal'/);
    expect(release).toContain("pub.rendered_body_hash IS DISTINCT FROM be.publication_body_sha256");
    expect(release).toContain("s.final_status = 'degraded'");
    expect(release).toContain("s.output_status IN ('delivered', 'certified')");
    expect(release).toMatch(/count\(\*\) = 9 FROM information_schema\.columns[\s\S]*?phase_dispositions/);
    expect(release).toMatch(/count\(\*\) = 10 FROM information_schema\.columns[\s\S]*?v1_billing_columns/);
  });

  it("gates NULL-fingerprint rows by generation and accepts only exact net-zero legacy profiles", () => {
    const release = source("scripts/release-gate.ts");
    const legacyGate = release.slice(
      release.indexOf("LEFT JOIN organizations legacy_org"),
      release.indexOf(") AS v1_legacy_financial_dispositions_clear"),
    );
    expect(legacyGate).toContain("pr.created_at >= ${CUTOFF_DATE}");
    expect(legacyGate).toContain("be.settlement_version = 'legacy-v1'");
    expect(legacyGate).toContain("reservation.parse_run_id IS NULL OR reservation.parse_run_id = pr.id");
    expect(legacyGate).toContain("reservation.created_at = pr.created_at");
    expect(legacyGate).toContain("legacy_release_duplicate_correction");
    expect(legacyGate).toContain("legacy_release_usage_correction");
    expect(legacyGate).toContain("legacy_linked_ledger.linked_ledger_count <>");
    expect(legacyGate).toContain("legacy_disposition.related_disposition_count = 3");
    expect(legacyGate).toContain("legacy_org.current_period_start IS NOT NULL");
    expect(legacyGate).toContain("legacy_reservation.reservation_created_at < legacy_org.current_period_start");

    const exactGate = release.slice(
      release.indexOf(") AS v1_exact_receipt_rows"),
      release.indexOf(") AS v1_legacy_success_not_mislabeled_exact"),
    );
    expect(exactGate).toContain("request_fingerprint_sha256 ~ '^v1:[0-9a-f]{64}$'");
    expect(exactGate).toContain("settlement_version = 'v1-exact-0104'");
  });

  it("never exposes vault tokens or a usable overage state in the public subscription UI", () => {
    const billing = source("server/routers/billing.ts");
    const start = billing.indexOf('router.get("/api/public/my-subscription"');
    const route = billing.slice(start, billing.indexOf('router.get("/api/public/verification-bundle', start));
    expect(route).not.toContain("...status");
    expect(route).not.toContain("approvedVaultToken");
    expect(route).toContain("autoOverageEnabled: false");
    expect(route).toContain("effectiveHasChargeAuthority: false");
    const pricing = source("client/src/pages/public/pricing.tsx");
    expect(pricing).not.toContain("approvedVaultToken");
    expect(pricing).toContain("Automatic overage charging is temporarily disabled");
    expect(pricing).toContain("Unavailable");
    expect(pricing).not.toContain("Upgrade to a subscription for overage billing");
    expect(pricing).not.toContain("Overage Eligible");
    expect(pricing).not.toContain("Overages require explicit consent");
    const terms = source("client/src/pages/public/terms.tsx");
    expect(terms).toContain("Focused tier: 2 credits per run");
    expect(terms).toContain("Full Protocol tier: 6 credits per run");
    expect(terms).toContain("Automatic overage charging is unavailable in this release");
    expect(terms).toContain("contact support");
    expect(terms).toContain("Paid top-ups are also unavailable in this release");
    expect(terms).not.toContain("Lite tier: 1 credit per run");
    expect(terms).not.toContain("Unused credits do not roll over");
    expect(terms).not.toContain("authorize automatic overage charges");
  });

  it("fails closed every public paid activation and fulfillment surface", () => {
    const policy = source("server/lib/billing-release-policy.ts");
    const routes = source("server/routes.ts");
    const billing = source("server/routers/billing.ts");
    const webhooks = source("server/routers/webhooks.ts");
    const pricing = source("client/src/pages/public/pricing.tsx");
    const profile = source("client/src/pages/public/profile.tsx");

    expect(policy).toContain("PAID_BILLING_SETTLEMENT_ENABLED = false");
    for (const path of [
      "/api/public/purchase-credits/create-order",
      "/api/public/purchase-credits/capture-order",
    ]) {
      const start = routes.indexOf(`app.post("${path}"`);
      const route = routes.slice(start, routes.indexOf("\n  });", start) + 6);
      expect(route).toContain("status(423)");
      expect(route).toContain("CREDIT_PACK_PURCHASE_DISABLED");
      expect(route).not.toMatch(/(?:createOrder|captureOrder|addAccountRunBalance|updateInviteCodeMaxUses)\s*\(/);
    }
    expect(routes).toContain("paypalConfigured: false");
    expect(routes).toMatch(/app\.get\("\/api\/public\/credit-packs"[\s\S]*?return res\.json\(\[\]\)/);

    const activation = billing.slice(
      billing.indexOf("async function activateSubscription"),
      billing.indexOf('router.post("/api/public/accept-terms"'),
    );
    expect(activation).toContain("PAID_BILLING_DISABLED_CODE");
    expect(activation).not.toContain("creditsLedger");
    for (const path of [
      "/api/public/subscribe",
      "/api/public/subscribe/capture",
      "/api/billing/subscribe",
      "/api/billing/subscribe/capture",
    ]) {
      const start = billing.indexOf(`router.post("${path}"`);
      const guard = billing.indexOf("!PAID_BILLING_SETTLEMENT_ENABLED", start);
      const firstProviderOrGrant = [
        billing.indexOf("createSubscription(", start),
        billing.indexOf("createOrder(", start),
        billing.indexOf("captureOrder(", start),
        billing.indexOf("activateSubscription(", start),
        billing.indexOf("storage.addCredits(", start),
      ].filter((index) => index >= 0).sort((a, b) => a - b)[0];
      expect(start).toBeGreaterThanOrEqual(0);
      expect(guard).toBeGreaterThan(start);
      expect(guard).toBeLessThan(firstProviderOrGrant);
    }
    expect(webhooks.indexOf("isPaidActivationWebhookEvent(eventType)")).toBeLessThan(
      webhooks.indexOf("switch (eventType)"),
    );
    expect(webhooks).toContain('action: "paid_billing_activation_quarantined"');
    expect(pricing).toContain("PAID_BILLING_AVAILABLE = false");
    expect(pricing).toContain("Paid checkout unavailable in this release");
    expect(profile).toContain("PAID_BILLING_AVAILABLE = false");
    expect(profile).toContain("PAID_BILLING_AVAILABLE && profile.paypalConfigured");
  });

  it("refuses every financial session purge under the same locked transaction", () => {
    const storage = source("server/storage.ts");
    const routes = source("server/routes.ts");
    const start = storage.indexOf("  async purgeSession(sessionId: number)");
    const purge = storage.slice(start, storage.indexOf("\n  async ", start + 10));
    const guard = purge.indexOf("SESSION_FINANCIAL_PURGE_FORBIDDEN");
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(purge).toContain("SELECT id FROM sessions WHERE id = ${sid} FOR UPDATE");
    expect(purge).toContain("SELECT 1 FROM credits_ledger cl");
    expect(purge).toContain("SELECT 1 FROM billing_events be");
    expect(purge).toContain("FROM public_run_debits prd");
    expect(guard).toBeLessThan(purge.indexOf("DELETE FROM billing_events"));
    expect(routes).toContain('err?.code === "SESSION_FINANCIAL_PURGE_FORBIDDEN"');
    expect(routes).toContain("immutable financial authority");
  });

  it("uses only the locked API entitlement as V1 tier and concurrency authority", () => {
    const routes = source("server/v1-routes.ts");
    const start = routes.indexOf('app.post("/v1/parses"');
    const post = routes.slice(start, routes.indexOf('app.get("/v1/parses/:id"', start));
    const reservation = post.indexOf("INSERT INTO credits_ledger");
    for (const authority of [
      "SELECT id FROM organizations WHERE id = $1 FOR UPDATE",
      "FROM protocol_tiers WHERE id = $1 FOR SHARE",
      "FOR SHARE OF e, entitled_tier",
      "Number(lockedEntitlement.max_concurrency)",
      "Only this locked API entitlement controls V1 tier access",
    ]) {
      expect(post).toContain(authority);
      expect(post.indexOf(authority)).toBeLessThan(reservation);
    }
    expect(post).not.toContain("SELECT id, subscription_plan_slug");
    expect(post).not.toContain("org.subscriptionPlanSlug");
    expect(post).not.toContain("lockedAllowedTiers");
    expect(post).not.toContain("lockedTermsAcceptedAt");
    expect(post).toContain("balance < lockedCreditCost");
    expect(post).toContain("-lockedCreditCost");
  });

  it("disables concurrent negative live credit adjustments that could overdraw a reservation", () => {
    const storage = source("server/storage.ts");
    const billing = source("server/routers/billing.ts");
    expect(storage).toContain("[V1_NEGATIVE_LIVE_CREDIT_ADJUSTMENT_DISABLED]");
    expect(storage).toContain("[V1_API_CREDIT_WRITER_RETIRED]");
    expect(storage).toContain('process.env.NODE_ENV !== "test"');
    expect(storage).toMatch(/async addCredits[\s\S]*?parsedAmount <= 0[\s\S]*?V1_NEGATIVE_LIVE_CREDIT_ADJUSTMENT_DISABLED/);
    expect(storage).toMatch(/async addApiCredits[\s\S]*?Number\(data\.amount\) <= 0[\s\S]*?V1_NEGATIVE_LIVE_CREDIT_ADJUSTMENT_DISABLED/);
    expect(billing).toContain("live debit adjustments are disabled");
  });

  it("rejects invalid admin approval grants before opening a transaction", () => {
    const routes = source("server/v1-routes.ts");
    const start = routes.indexOf('app.post("/api/admin/api-access-requests/:id/approve"');
    const end = routes.indexOf('app.post("/api/admin/api-access-requests/:id/reject"', start);
    const approve = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(approve).toContain("monthlyCredits === null || monthlyCredits === undefined");
    expect(approve).toContain("isPositiveSafeCreditCost(resolvedCredits)");
    expect(approve).toContain("monthlyCredits must be a positive safe integer");
    expect(approve.indexOf("isPositiveSafeCreditCost(resolvedCredits)")).toBeLessThan(
      approve.indexOf("await pool.connect()"),
    );
    expect(approve).not.toContain("monthlyCredits || 100");
  });

  it("all test cleanup paths delete exact billing children before parse runs", () => {
    for (const path of ["scripts/cleanup-test-artifacts.sql", "tests/setup-integration.ts"]) {
      const cleanup = source(path);
      const billing = cleanup.indexOf("DELETE FROM billing_events");
      const ledger = cleanup.indexOf("DELETE FROM credits_ledger");
      const patterns = cleanup.indexOf("DELETE FROM cross_run_patterns");
      const runs = cleanup.indexOf("DELETE FROM parse_runs");
      expect(billing).toBeGreaterThanOrEqual(0);
      expect(ledger).toBeGreaterThan(billing);
      expect(patterns).toBeGreaterThan(ledger);
      expect(runs).toBeGreaterThan(patterns);
    }
  });
});
