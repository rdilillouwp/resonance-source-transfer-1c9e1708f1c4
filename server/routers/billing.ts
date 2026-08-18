import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { z } from "zod";
import { storage } from "../storage";
import { db } from "../db";
import { sql, eq } from "drizzle-orm";
import { auditLogs, creditsLedger, organizations, type InsertCreditPack, type BillingApiKey, type Organization, type Session } from "@shared/schema";
import { requireAdminToken, requireSessionToken, logApiError, getSessionToken } from "../lib/http/helpers";
import { isPaypalConfigured, createOrder, captureOrder, checkPaypalHealth, validateCapturedAmount, createSubscription, getSubscriptionStatus } from "../lib/paypal-service";
import { ALLOWED_TIER_SLUGS, isPositiveSafeCreditCost } from "../../shared/protocol-tiers";
import {
  PAID_BILLING_DISABLED_CODE,
  PAID_BILLING_SETTLEMENT_ENABLED,
} from "../lib/billing-release-policy";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "../lib/runtime/canonical-public-delivery";

const router = Router();

export type VerificationBundlePublicationAuthority =
  | {
      kind: "deliverable";
      verificationStatus: "certified" | "advisory";
      publicationState: "certified" | "advisory";
      publicationId: string;
      publicationBodySha256: string;
    }
  | {
      kind: "non_delivery";
      verificationStatus: "withheld" | "failed" | "pending";
      publicationState: "withheld" | "failed" | null;
      publicationId: null;
      publicationBodySha256: null;
    }
  | {
      kind: "integrity_error";
      verificationStatus: "unavailable";
      publicationState: null;
      publicationId: null;
      publicationBodySha256: null;
      reason: string;
    };

/**
 * Resolve the immutable publication binding behind a public verification
 * bundle. Session columns are descriptive only; they cannot independently
 * create a certified/advisory attestation.
 */
export async function resolveVerificationBundlePublicationAuthority(
  session: Session,
): Promise<VerificationBundlePublicationAuthority> {
  const activePublication = await storage.getActivePublicationRecord(session.id);
  const delivery: CanonicalPublicDeliveryResult = resolveCanonicalPublicDelivery(
    session,
    activePublication,
  );

  if (delivery.kind === "deliverable") {
    return {
      kind: "deliverable",
      verificationStatus: delivery.publicationState,
      publicationState: delivery.publicationState,
      publicationId: delivery.publicationId,
      publicationBodySha256: delivery.bodySha256,
    };
  }

  if (delivery.kind === "integrity_error") {
    return {
      kind: "integrity_error",
      verificationStatus: "unavailable",
      publicationState: null,
      publicationId: null,
      publicationBodySha256: null,
      reason: delivery.reason,
    };
  }

  const publicationState = delivery.publicationState === "withheld"
    ? "withheld" as const
    : delivery.publicationState === "failed"
      ? "failed" as const
      : null;
  const verificationStatus = publicationState === "withheld"
    ? "withheld" as const
    : publicationState === "failed"
      || ["failed", "hardlocked", "hardlocked_reviewable", "knowledge_gap"]
        .includes(session.status ?? "")
      ? "failed" as const
      : "pending" as const;

  return {
    kind: "non_delivery",
    verificationStatus,
    publicationState,
    publicationId: null,
    publicationBodySha256: null,
  };
}

function sendVerificationBundleIntegrityFailure(
  res: { status: (status: number) => { json: (body: unknown) => unknown } },
  sessionId: number,
  reason: string,
) {
  logRoute(
    "error",
    `[PUBLIC-VERIFICATION-BUNDLE] Session ${sessionId}: publication integrity failure (${reason})`,
  );
  return res.status(409).json({
    verificationStatus: "unavailable",
    publicationState: null,
    publicationId: null,
    publicationBodySha256: null,
    message: "Verification bundle unavailable because the publication record could not be validated.",
  });
}

type PendingOrder = {
  tier: string;
  credits: number;
  price: string;
  inviteCodeId: number;
  accountId?: number | null;
  createdAt: number;
  isSubscription?: boolean;
  orgId?: number;
  planSlug?: string;
  billingType?: "subscription" | "pass";
};
const pendingOrders = new Map<string, PendingOrder>();

router.get("/api/admin/paypal/customers", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const customers = await storage.listPaypalCustomers();
    res.json(customers);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- API BILLING: Organizations ---
router.get("/api/admin/billing/orgs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgs = await storage.listBillingOrgs();
    res.json(orgs);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/paypal/customers", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { inviteCodeId, paypalPayerId, paypalSubscriptionId } = req.body;
    if (!inviteCodeId || !paypalPayerId) {
      return res.status(400).json({ message: "inviteCodeId and paypalPayerId are required" });
    }

    const existing = await storage.getPaypalCustomerByInviteCode(inviteCodeId);
    if (existing) {
      return res.status(409).json({ message: "This invite code is already linked to a PayPal customer" });
    }

    const customer = await storage.createPaypalCustomer({
      inviteCodeId,
      paypalPayerId,
      paypalSubscriptionId: paypalSubscriptionId || null,
    });

    await storage.createAuditLog({
      sessionId: null,
      action: "paypal_customer_linked",
      details: { inviteCodeId, paypalPayerId, paypalSubscriptionId, timestamp: new Date().toISOString() },
    });

    res.json(customer);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/admin/paypal/customers/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    await storage.deletePaypalCustomer(id);

    await storage.createAuditLog({
      sessionId: null,
      action: "paypal_customer_unlinked",
      details: { paypalCustomerRecordId: id, timestamp: new Date().toISOString() },
    });

    res.json({ success: true });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/billing/orgs/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: "Invalid organization ID" });
    const org = await storage.getBillingOrg(id);
    if (!org) return res.status(404).json({ message: "Organization not found" });
    const rawKeys = await storage.listBillingApiKeys(org.id);
    const keys = rawKeys.map((k: BillingApiKey) => { const { keyHash, ...safe } = k; return safe; });
    const events = await storage.listBillingEvents(org.id, 50);
    const ledger = await storage.listCreditsLedger(org.id, 50);
    res.json({ org, keys, events, ledger });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/paypal/status", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const failedTerminalCount = await storage.countPaypalCaptureAttemptsByStatus("failed_terminal");
    res.json({
      configured: isPaypalConfigured(),
      webhookIdConfigured: !!process.env.PAYPAL_WEBHOOK_ID,
      failedTerminalCount,
      automaticOverageCaptureEnabled: false,
      overageCaptureStatus: "disabled_unverified_vault_provenance",
    });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/paypal-capture-attempts", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const limitRaw = req.query.limit ? parseInt(req.query.limit as string, 10) : 200;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 && limitRaw <= 1000 ? limitRaw : 200;
    const rows = await storage.getAdminPaypalCaptureAttempts(status, limit);
    res.json(rows);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/paypal-capture-attempts/:id/retry", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ message: "Invalid ID" });
    }
    const row = await storage.resetPaypalCaptureAttemptToRetryable(id);
    await storage.createAuditLog({
      sessionId: null,
      action: "paypal_capture_attempt_manual_retry",
      details: { captureAttemptId: id, chargeRef: row.chargeRef, orgId: row.orgId, timestamp: new Date().toISOString() },
    });
    res.json(row);
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("not found")) {
      return res.status(404).json({ message: err.message });
    }
    if (err instanceof Error && err.message.includes("already completed")) {
      return res.status(422).json({ message: err.message });
    }
    if (err instanceof Error && err.message.includes("[OVERAGE_CAPTURE_DISABLED]")) {
      return res.status(423).json({
        code: "OVERAGE_CAPTURE_DISABLED",
        message: "Automatic and manual overage capture are disabled pending provider reconciliation.",
      });
    }
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/billing/orgs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { name, slug, planName, contactEmail, notes } = req.body;
    if (!name?.trim() || !slug?.trim()) {
      return res.status(400).json({ message: "Name and slug are required" });
    }
    const org = await storage.createBillingOrg({
      name: name.trim(),
      slug: slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
      planName: planName || "free",
      contactEmail: contactEmail || null,
      notes: notes || null,
    });
    res.json(org);
  } catch (err: unknown) {
    if (err instanceof Error && (err.message.includes("unique") || err.message.includes("duplicate"))) {
      return res.status(409).json({ message: "An organization with this slug already exists" });
    }
    logApiError(req, err, "billing-orgs");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/admin/billing/orgs/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ message: "Invalid org ID" });
    }
    const existing = await storage.getBillingOrg(id);
    if (!existing) return res.status(404).json({ message: "Organization not found" });
    const allowedFields = ["name", "planName", "contactEmail", "notes", "status"] as const;
    const updates: Record<string, any> = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "No valid fields to update" });
    }
    const org = await storage.updateBillingOrg(id, updates);
    res.json(org);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- API BILLING: API Keys ---
function stripKeyHash(key: any) {
  const { keyHash, ...safe } = key;
  return safe;
}

router.get("/api/admin/billing/keys", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgIdRaw = req.query.orgId as string | undefined;
    const orgId = orgIdRaw ? parseInt(orgIdRaw) : undefined;
    if (orgIdRaw && (!Number.isFinite(orgId!) || orgId! < 1)) {
      return res.status(400).json({ message: "Invalid orgId" });
    }
    const keys = await storage.listBillingApiKeys(orgId);
    res.json(keys.map(stripKeyHash));
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/billing/keys", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { orgId, label, scopes } = req.body;
    if (!orgId || typeof orgId !== "number" || !Number.isFinite(orgId)) {
      return res.status(400).json({ message: "orgId is required and must be a number" });
    }
    const org = await storage.getBillingOrg(orgId);
    if (!org) return res.status(404).json({ message: "Organization not found" });
    const result = await storage.createBillingApiKey(orgId, label, scopes);
    res.json({ key: stripKeyHash(result.key), plaintext: result.plaintext });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/billing/keys/:id/revoke", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ message: "Invalid key ID" });
    }
    const key = await storage.revokeBillingApiKey(id);
    if (!key) return res.status(404).json({ message: "Key not found" });
    res.json(stripKeyHash(key));
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- API BILLING: Credits ---
router.post("/api/admin/billing/orgs/:id/credits", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgId = parseInt(req.params.id);
    if (!Number.isFinite(orgId) || orgId < 1) {
      return res.status(400).json({ message: "Invalid org ID" });
    }
    const { amount, reason } = req.body;
    const parsedAmount = parseFloat(String(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ message: "Amount must be a positive number; live debit adjustments are disabled" });
    }
    if (!reason?.trim()) {
      return res.status(400).json({ message: "Reason is required" });
    }
    const org = await storage.getBillingOrg(orgId);
    if (!org) return res.status(404).json({ message: "Organization not found" });
    const entry = await storage.addCredits(orgId, parsedAmount.toFixed(4), reason.trim());
    res.json(entry);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- API BILLING: Billing Events ---
router.get("/api/admin/billing/events", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgId = req.query.orgId ? parseInt(req.query.orgId as string) : undefined;
    if (orgId !== undefined && !Number.isFinite(orgId)) return res.status(400).json({ message: "Invalid orgId" });
    const events = await storage.listBillingEvents(orgId, 200);
    res.json(events);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- API BILLING: Protocol Tiers / Pricing ---
router.get("/api/admin/billing/tiers", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const tiers = await storage.listProtocolTiers();
    res.json(tiers);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/billing/tiers", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { slug, name, tierName, phaseRange, creditCost } = req.body;
    const resolvedSlug = slug?.trim() || tierName?.trim();
    const resolvedName = name?.trim() || tierName?.trim();
    if (!resolvedSlug || !phaseRange?.trim()) {
      return res.status(400).json({ message: "slug and phaseRange are required" });
    }
    const parsedCreditCost = Number(creditCost);
    if (!isPositiveSafeCreditCost(parsedCreditCost)) {
      return res.status(400).json({ message: "creditCost must be a positive safe integer" });
    }
    const tier = await storage.upsertProtocolTier({
      slug: resolvedSlug,
      name: resolvedName || resolvedSlug,
      phaseRange: phaseRange.trim(),
      creditCost: parsedCreditCost,
    });
    res.json(tier);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/billing/credit-packs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const packs = await storage.listCreditPacks();
    res.json(packs);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/billing/credit-packs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { slug, name, credits, priceCents, isActive, displayOrder } = req.body;
    if (!slug?.trim() || !name?.trim() || !credits || !priceCents) {
      return res.status(400).json({ message: "slug, name, credits, and priceCents are required" });
    }
    const pack = await storage.upsertCreditPack({
      slug: slug.trim(),
      name: name.trim(),
      credits: parseInt(String(credits), 10),
      priceCents: parseInt(String(priceCents), 10),
      isActive: isActive ?? true,
      displayOrder: parseInt(String(displayOrder ?? "0"), 10),
    });
    res.json(pack);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/admin/billing/credit-packs/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid ID" });
    const { name, credits, priceCents, isActive, displayOrder } = req.body;
    const updates: Partial<InsertCreditPack> = {};
    if (name !== undefined) updates.name = String(name).trim();
    if (credits !== undefined) updates.credits = parseInt(String(credits), 10);
    if (priceCents !== undefined) updates.priceCents = parseInt(String(priceCents), 10);
    if (isActive !== undefined) updates.isActive = Boolean(isActive);
    if (displayOrder !== undefined) updates.displayOrder = parseInt(String(displayOrder), 10);
    const pack = await storage.updateCreditPack(id, updates);
    res.json(pack);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ error: "Internal server error." });
  }
});

router.delete("/api/admin/billing/credit-packs/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    await storage.deleteCreditPack(id);
    res.json({ ok: true });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/billing/tier-costs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const inputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
    const outputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");

    const rows = await db.execute(sql`
      SELECT
        CASE
          WHEN al.details->>'phaseId' IS NOT NULL AND al.details->>'phaseId' LIKE 'phase_%' THEN
            CASE
              WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 1 AND 5 THEN 'intake'
              WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 6 AND 10 THEN 'analysis'
              WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 11 AND 16 THEN 'synthesis'
              WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 17 AND 21 THEN 'output'
              ELSE 'other'
            END
          ELSE 'other'
        END AS tier,
        COUNT(DISTINCT al.session_id) AS session_count,
        COALESCE(SUM((al.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
        COALESCE(SUM((al.details->>'completionTokens')::int), 0) AS total_completion_tokens,
        COUNT(*) AS phase_count
      FROM audit_logs al
      WHERE al.action IN ('phase_passed', 'phase_failed')
        AND al.details->>'promptTokens' IS NOT NULL
      GROUP BY tier
      ORDER BY tier
    `);

    const tierCosts = (rows.rows as Record<string, unknown>[]).map(r => {
      const totalPrompt = Number(r.total_prompt_tokens);
      const totalCompletion = Number(r.total_completion_tokens);
      const sessionCount = Number(r.session_count);
      const phaseCount = Number(r.phase_count);
      const avgPromptPerParse = sessionCount > 0 ? totalPrompt / sessionCount : 0;
      const avgCompletionPerParse = sessionCount > 0 ? totalCompletion / sessionCount : 0;
      const avgCostPerParse = (avgPromptPerParse / 1_000_000) * inputRate + (avgCompletionPerParse / 1_000_000) * outputRate;
      return {
        tier: r.tier,
        sessionCount,
        phaseCount,
        totalPromptTokens: totalPrompt,
        totalCompletionTokens: totalCompletion,
        avgPromptPerParse: Math.round(avgPromptPerParse),
        avgCompletionPerParse: Math.round(avgCompletionPerParse),
        avgCostPerParse: Math.round(avgCostPerParse * 10000) / 10000,
      };
    });

    res.json({ tierCosts, inputRate, outputRate });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/public/auth-status", async (req, res) => {
  try {
    const token = getSessionToken(req);
    if (!token) {
      return res.json({ authenticated: false });
    }
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.json({ authenticated: false });
    }
    return res.json({ authenticated: true, sessionId: userSession.id });
  } catch (e) {
    logRoute("info", "[routes] Auth check failed:" + " " + (e instanceof Error ? e.message : String(e)));
    return res.json({ authenticated: false });
  }
});

router.get("/api/public/paypal-health", async (_req, res) => {
  try {
    const health = await checkPaypalHealth();
    res.json(health);
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error checking PayPal health:" + " " + (err instanceof Error ? err.message : String(err)));
    res.json({ configured: false, apiReachable: false, webhookConfigured: false });
  }
});

router.get("/api/public/subscription-plans", async (_req, res) => {
  try {
    const plans = await storage.listSubscriptionPlans(true);
    res.json(plans);
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error fetching subscription plans:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

async function activateSubscription(orgId: number, planSlug: string, paypalOrderId?: string): Promise<{ org: any; plan: any }> {
  void orgId;
  void planSlug;
  void paypalOrderId;
  throw new Error(
    `[${PAID_BILLING_DISABLED_CODE}] Paid activation requires an exact durable payment-to-ledger receipt.`,
  );
}

router.post("/api/public/accept-terms", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    await storage.createAuditLog({
      sessionId: null,
      action: "terms_accepted_public",
      details: { userSessionId: userSession.id, acceptedAt: new Date().toISOString() },
    });
    res.json({ success: true, acceptedAt: new Date().toISOString() });
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error accepting terms:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/public/terms-status", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const orgs = await storage.listOrganizations();
    const existingOrg = orgs.find(o => o.userSessionId === userSession.id && o.termsAcceptedAt);
    if (existingOrg) {
      return res.json({ accepted: true, acceptedAt: existingOrg.termsAcceptedAt?.toISOString() || null });
    }
    const auditLogs = await storage.getAuditLogs();
    const termsLog = auditLogs.find(
      (log) => log.action === "terms_accepted_public" && log.details?.userSessionId === userSession.id
    );
    res.json({
      accepted: !!termsLog,
      acceptedAt: termsLog ? termsLog.details?.acceptedAt || termsLog.createdAt?.toISOString() : null,
    });
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error checking terms status:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/public/subscribe", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    if (!PAID_BILLING_SETTLEMENT_ENABLED) {
      return res.status(423).json({
        code: PAID_BILLING_DISABLED_CODE,
        message: "Paid subscriptions and passes are unavailable until exact payment settlement is enabled.",
      });
    }
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const schema = z.object({
      planSlug: z.string().min(1),
      contactEmail: z.string().email().optional(),
      billingType: z.enum(["subscription", "pass"]).default("subscription"),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
    }
    const { planSlug, contactEmail, billingType } = parsed.data;

    const orgs = await storage.listOrganizations();
    const existingOrg = orgs.find(o => o.userSessionId === userSession.id);
    const priorTerms = existingOrg?.termsAcceptedAt;
    if (!priorTerms) {
      const auditLogs = await storage.getAuditLogs();
      const termsLog = auditLogs.find(
        (log) => log.action === "terms_accepted_public" && log.details?.userSessionId === userSession.id
      );
      if (!termsLog) {
        return res.status(400).json({ message: "You must accept the Terms of Agreement before subscribing. Please visit the Terms page first." });
      }
    }

    const plan = await storage.getSubscriptionPlanBySlug(planSlug);
    if (!plan || !plan.isActive) {
      return res.status(404).json({ message: "Plan not found or inactive." });
    }
    let org;
    if (existingOrg) {
      org = existingOrg;
    } else {
      const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
      const orgName = contactEmail || inviteCode?.code || `user-${userSession.id}`;
      org = await storage.createOrganization({
        name: orgName,
        contactEmail: contactEmail || `session-${userSession.id}@resonance.local`,
        userSessionId: userSession.id,
      });
    }
    if (isPaypalConfigured()) {
      const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || req.get("host") || "localhost:5000";
      const protocol = domain.includes("localhost") ? "http" : "https";
      const baseUrl = `${protocol}://${domain}`;

      if (billingType === "subscription") {
        // Recurring subscription via PayPal billing plan
        const planEnvKey = `PAYPAL_BILLING_PLAN_ID_${planSlug.toUpperCase()}`;
        const paypalPlanId = process.env[planEnvKey];
        if (!paypalPlanId) {
          logRoute("warn", `No PayPal billing plan ID for slug=${planSlug} (env: ${planEnvKey})`, { worker: "subscribe" });
          // Fail closed: cannot activate a paid subscription plan without a confirmed PayPal payment.
          // Operator must configure PAYPAL_BILLING_PLAN_ID_{SLUG} before subscriptions go live.
          return res.status(503).json({ message: "Subscription billing is not yet configured for this plan. Please contact support." });
        }
        const returnUrl = `${baseUrl}/pricing?paypal_return=true&plan=${planSlug}`;
        const cancelUrl = `${baseUrl}/pricing?paypal_cancel=true`;
        const subscription = await createSubscription(paypalPlanId, returnUrl, cancelUrl);
        if (!subscription) {
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_subscription_creation_failed",
            details: { orgId: org.id, planSlug, planName: plan.name, context: "subscribe: PayPal createSubscription returned null", timestamp: new Date().toISOString() },
          });
          logApiError(req, "PayPal createSubscription returned null", "paypal");
          return res.status(500).json({ message: "Failed to create PayPal subscription." });
        }
        // Persist ONLY the subscription ID for webhook lookup before redirecting.
        // subscriptionPlanSlug (entitlement) must NOT be written here — payment is
        // not yet confirmed.  Entitlement is written by BILLING.SUBSCRIPTION.ACTIVATED
        // webhook (or /subscribe/capture confirmation), never pre-activation.
        // Reset creditsGrantedAt here so that any stale stamp from a prior subscription
        // does not block the grant cycle when this new subscription is activated.
        // This is the single safe reset point: it runs before payment is confirmed and
        // before any concurrent webhook/capture activity begins, eliminating the race
        // that would occur if we reset inside the activation paths.
        await storage.updateOrganizationSubscription(org.id, {
          paypalSubscriptionId: subscription.id,
          creditsGrantedAt: null,
        });
        pendingOrders.set(subscription.id, {
          tier: planSlug,
          credits: plan.monthlyCredits,
          price: plan.monthlyPrice,
          inviteCodeId: userSession.inviteCodeId,
          createdAt: Date.now(),
          isSubscription: true,
          orgId: org.id,
          planSlug,
          billingType: "subscription",
        });
        return res.json({
          subscriptionId: subscription.id,
          approvalUrl: subscription.approvalUrl,
          orgId: org.id,
          planSlug,
          planName: plan.name,
          monthlyPrice: plan.monthlyPrice,
          requiresApproval: true,
        });
      } else {
        // 30-day pass via single PayPal order.
        // Use passPrice when configured; fall back to monthlyPrice so admin plans without a
        // dedicated pass price still work.  This value is stored in pendingOrders and later
        // validated against the captured PayPal amount — it must be consistent throughout.
        const passChargePrice = plan.passPrice ?? plan.monthlyPrice;
        const returnUrl = `${baseUrl}/pricing?paypal_return=true&plan=${planSlug}`;
        const cancelUrl = `${baseUrl}/pricing?paypal_cancel=true`;
        const order = await createOrder(passChargePrice, `Resonance Protocol - ${plan.name} 30-Day Pass`, returnUrl, cancelUrl);
        if (!order) {
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_order_creation_failed",
            details: { orgId: org.id, planSlug, planName: plan.name, context: "subscribe: PayPal order creation returned null (pass)", timestamp: new Date().toISOString() },
          });
          logApiError(req, "PayPal order creation returned null (pass)", "paypal");
          return res.status(500).json({ message: "Failed to create PayPal order." });
        }
        // Persist paypal_order_id AND subscriptionPlanSlug to org at subscribe-time so
        // the PAYMENT.CAPTURE.COMPLETED webhook can activate the correct plan by direct
        // lookup, eliminating any need for ambiguous amount-based plan inference.
        // billingMode is deliberately NOT written here — it is written only after confirmed
        // payment so entitlement gates (which check both planSlug AND billingMode) correctly
        // treat this as "pending, not yet active."
        // Reset creditsGrantedAt here so that any stale stamp from a prior pass (natural
        // expiry has no PayPal webhook to clear it) does not block the grant cycle for
        // this new purchase.  This is the single safe reset point: it runs before payment
        // is confirmed and before concurrent webhook/capture activity begins.
        await storage.updateOrganizationSubscription(org.id, {
          paypalOrderId: order.id,
          subscriptionPlanSlug: planSlug,
          creditsGrantedAt: null,
        });
        pendingOrders.set(order.id, {
          tier: planSlug,
          credits: plan.monthlyCredits,
          price: passChargePrice,
          inviteCodeId: userSession.inviteCodeId,
          createdAt: Date.now(),
          isSubscription: true,
          orgId: org.id,
          planSlug,
          billingType: "pass",
        });
        return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, orgId: org.id, planSlug, planName: plan.name, passPrice: passChargePrice, monthlyPrice: plan.monthlyPrice, requiresApproval: true });
      }
    }
    const result = await activateSubscription(org.id, planSlug);
    res.json({ success: true, orgId: org.id, ...result });
  } catch (err: unknown) {
    logRoute("error", "POST /api/public/subscribe error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: (err instanceof Error && err.message.includes("account upgrade")) ? err.message : "Internal server error." });
  }
});

router.post("/api/public/subscribe/capture", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    if (!PAID_BILLING_SETTLEMENT_ENABLED) {
      return res.status(423).json({
        code: PAID_BILLING_DISABLED_CODE,
        message: "Paid capture is disabled; no payment or credit grant was attempted.",
      });
    }
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const schema = z.object({
      orderId: z.string().min(1).optional(),
      subscriptionId: z.string().min(1).optional(),
    }).refine(d => {
      // Exactly one of orderId/subscriptionId must be present.  Accepting both would
      // allow a client to submit a pass orderId + an unrelated subscriptionId to force
      // the subscription branch and bypass captureOrder() — a payment authorization bypass.
      const hasOrder = !!d.orderId;
      const hasSub = !!d.subscriptionId;
      return (hasOrder || hasSub) && !(hasOrder && hasSub);
    }, { message: "Exactly one of orderId or subscriptionId is required." });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request." });
    }
    const lookupKey = parsed.data.orderId ?? parsed.data.subscriptionId!;
    const pending = pendingOrders.get(lookupKey);
    if (!pending || !pending.isSubscription || !pending.planSlug || !pending.orgId) {
      return res.status(400).json({ message: "Unknown or expired subscription order." });
    }
    if (pending.inviteCodeId !== userSession.inviteCodeId) {
      return res.status(403).json({ message: "Order does not belong to this session." });
    }

    // Branch strictly on the server-side pending billing type, never on the client-supplied
    // field.  A client cannot force the subscription path by submitting a subscriptionId
    // alongside a pass orderId — the mutually-exclusive refine above already blocks that,
    // and this guard closes any remaining surface: only a pending entry explicitly created
    // as billingType="subscription" reaches the subscription branch.
    if (pending.billingType === "subscription") {
      // The lookup key IS the subscriptionId for subscription-type pending entries —
      // it was stored as the key at subscribe-time.  Never use the client-supplied
      // subscriptionId field as a fallback here.
      const subscriptionId = lookupKey;
      // Verify subscription is ACTIVE with PayPal before granting any credits
      if (isPaypalConfigured()) {
        const subStatus = await getSubscriptionStatus(subscriptionId);
        if (!subStatus || subStatus.status !== "ACTIVE") {
          await storage.createAuditLog({
            sessionId: null,
            action: "subscription_activation_failed",
            details: { orgId: pending.orgId, planSlug: pending.planSlug, subscriptionId, paypalStatus: subStatus?.status ?? "null_response", context: "PayPal subscription status was not ACTIVE at capture", timestamp: new Date().toISOString() },
          });
          return res.status(400).json({ message: "Subscription is not yet active with PayPal. Please wait a moment and try again." });
        }
      }
      // Read current org state BEFORE writing to detect webhook-first path.
      // BILLING.SUBSCRIPTION.ACTIVATED fires before the user returns to the app, so the
      // webhook typically runs first and grants credits.  If planSlug+billingMode are
      // already set AND the subscription period is still active, the webhook already
      // granted credits — do not grant again.
      // If the prior subscription period has ended (expired/cancelled without a webhook
      // clearing state), any existing creditsGrantedAt is stale for this new purchase and
      // must be reset so the grant cycle runs correctly.
      const preWriteOrg = await storage.getOrganization(pending.orgId);
      const subCurrentlyActive = preWriteOrg?.billingMode === "subscription"
        && (preWriteOrg?.currentPeriodEnd == null || preWriteOrg.currentPeriodEnd > new Date());
      const webhookAlreadyActivatedSub = subCurrentlyActive
        && preWriteOrg?.subscriptionPlanSlug === pending.planSlug;
      pendingOrders.delete(lookupKey);
      await storage.updateOrganizationSubscription(pending.orgId, {
        subscriptionPlanSlug: pending.planSlug,
        paypalSubscriptionId: subscriptionId,
        billingMode: "subscription",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000),
        termsAcceptedAt: new Date(),
        monthlyCreditsUsed: 0,
      });
      const plan = await storage.getSubscriptionPlanBySlug(pending.planSlug);
      // Re-read org after the write to get the freshest creditsGrantedAt stamp.
      // The webhook may have set it between our pre-write read and the updateOrganizationSubscription call.
      const postWriteOrg = await storage.getOrganization(pending.orgId);
      const creditsAlreadyGranted = !!postWriteOrg?.creditsGrantedAt || webhookAlreadyActivatedSub;
      if (plan && !creditsAlreadyGranted) {
        await storage.addCredits(pending.orgId, String(plan.monthlyCredits), `Subscription activated: ${plan.name}`);
        await storage.updateOrganizationSubscription(pending.orgId, { creditsGrantedAt: new Date() });
      } else if (creditsAlreadyGranted) {
        logRoute("info", "Subscription credits already granted — skipping duplicate grant", { orgId: pending.orgId, planSlug: pending.planSlug, creditsGrantedAt: postWriteOrg?.creditsGrantedAt ?? null });
      }
      await storage.createAuditLog({
        sessionId: null,
        action: "subscription_activated",
        details: { orgId: pending.orgId, planSlug: pending.planSlug, subscriptionId, billingType: "subscription", timestamp: new Date().toISOString() },
      });
      const result = { plan, creditsAdded: plan?.monthlyCredits ?? 0 };
      return res.json({ success: true, orgId: pending.orgId, ...result });
    }

    // 30-day pass capture via PayPal order
    const captured = await captureOrder(parsed.data.orderId!);
    if (!captured || captured.status !== "COMPLETED") {
      await storage.createAuditLog({
        sessionId: null,
        action: "payment_capture_failed",
        details: {
          orderId: parsed.data.orderId,
          orgId: pending.orgId,
          planSlug: pending.planSlug,
          captureStatus: captured?.status || "null_response",
          context: "subscribe/capture: PayPal capture did not return COMPLETED",
          timestamp: new Date().toISOString(),
        },
      });
      return res.status(400).json({ message: "Payment could not be captured." });
    }
    const amountCheck = validateCapturedAmount(captured, pending.price);
    if (!amountCheck.valid) {
      await storage.createAuditLog({
        sessionId: null,
        action: "payment_amount_mismatch",
        details: {
          orderId: parsed.data.orderId,
          orgId: pending.orgId,
          planSlug: pending.planSlug,
          expectedPrice: pending.price,
          reason: amountCheck.reason,
          context: "subscribe/capture: Captured amount does not match expected subscription price",
          timestamp: new Date().toISOString(),
        },
      });
      pendingOrders.delete(parsed.data.orderId!);
      return res.status(400).json({ message: "Payment amount verification failed. Please contact support." });
    }
    pendingOrders.delete(parsed.data.orderId!);
    if (pending.billingType === "pass") {
      // 30-day pass: set billing_mode=pass and pass_expires_at.
      // Capture route is authoritative for passes (it triggers PAYMENT.CAPTURE.COMPLETED).
      // Belt-and-suspenders pre-write check for the rare case where the webhook ran first.
      // A pass is "currently active" only if billingMode=pass AND passExpiresAt is in the
      // future.  Natural pass expiry has no PayPal webhook to clear creditsGrantedAt, so
      // the stamp from a prior expired pass must not block the grant for a new purchase.
      const preWritePassOrg = await storage.getOrganization(pending.orgId);
      const passCurrentlyActive = preWritePassOrg?.billingMode === "pass"
        && preWritePassOrg?.passExpiresAt != null
        && preWritePassOrg.passExpiresAt > new Date();
      const webhookAlreadyActivatedPass = passCurrentlyActive
        && preWritePassOrg?.subscriptionPlanSlug === pending.planSlug;
      await storage.updateOrganizationSubscription(pending.orgId, {
        subscriptionPlanSlug: pending.planSlug,
        paypalOrderId: parsed.data.orderId,
        billingMode: "pass",
        passExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        currentPeriodStart: new Date(),
        termsAcceptedAt: new Date(),
        monthlyCreditsUsed: 0,
      });
      const passPlan = await storage.getSubscriptionPlanBySlug(pending.planSlug);
      // Re-read org after the write to get the freshest creditsGrantedAt stamp.
      // The webhook may have set it between our pre-write read and the updateOrganizationSubscription call.
      const postWritePassOrg = await storage.getOrganization(pending.orgId);
      const passCreditsAlreadyGranted = !!postWritePassOrg?.creditsGrantedAt || webhookAlreadyActivatedPass;
      if (passPlan && !passCreditsAlreadyGranted) {
        await storage.addCredits(pending.orgId, String(passPlan.monthlyCredits), `30-day pass activated: ${passPlan.name}`);
        await storage.updateOrganizationSubscription(pending.orgId, { creditsGrantedAt: new Date() });
      } else if (passCreditsAlreadyGranted) {
        logRoute("info", "Pass credits already granted by PAYMENT.CAPTURE.COMPLETED webhook — skipping duplicate grant", { orgId: pending.orgId, planSlug: pending.planSlug, creditsGrantedAt: postWritePassOrg?.creditsGrantedAt ?? null });
      }
      await storage.createAuditLog({
        sessionId: null,
        action: "pass_activated",
        details: { orgId: pending.orgId, planSlug: pending.planSlug, orderId: parsed.data.orderId, billingType: "pass", timestamp: new Date().toISOString() },
      });
      return res.json({ success: true, orgId: pending.orgId, plan: passPlan, creditsAdded: passPlan?.monthlyCredits ?? 0 });
    }
    const result = await activateSubscription(pending.orgId, pending.planSlug, parsed.data.orderId);
    res.json({ success: true, orgId: pending.orgId, ...result });
  } catch (err: unknown) {
    logRoute("error", "POST /api/public/subscribe/capture error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: (err instanceof Error && err.message.includes("account upgrade")) ? err.message : "Internal server error." });
  }
});

router.get("/api/public/my-subscription", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const orgs = await storage.listOrganizations();
    const myOrg = orgs.find(o => o.userSessionId === userSession.id && o.subscriptionPlanSlug);
    if (!myOrg) {
      return res.json({ subscribed: false });
    }
    const status = await storage.getOrganizationSubscriptionStatus(myOrg.id);
    if (!status) {
      return res.json({ subscribed: false });
    }
    const publicOrg = {
      id: status.org.id,
      name: status.org.name,
      subscriptionPlanSlug: status.org.subscriptionPlanSlug,
      billingMode: status.org.billingMode,
      termsAcceptedAt: status.org.termsAcceptedAt,
      monthlyCreditsUsed: status.org.monthlyCreditsUsed,
      overageChargesAccrued: status.org.overageChargesAccrued,
      currentPeriodStart: status.org.currentPeriodStart,
      // Automatic capture is not effective authority in this release. Never
      // expose the stored vault token or echo a stale legacy opt-in as usable.
      autoOverageEnabled: false,
      effectiveHasChargeAuthority: false,
      overageCaptureStatus: "disabled_unverified_vault_provenance",
    };
    return res.json({
      subscribed: true,
      org: publicOrg,
      plan: status.plan,
      creditsBalance: status.creditsBalance,
      monthlyCreditsUsed: status.monthlyCreditsUsed,
      overageChargesAccrued: status.overageChargesAccrued,
    });
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error fetching subscription:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/public/verification-bundle/:sessionId", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const orgs = await storage.listOrganizations();
    const myOrg = orgs.find(o => o.userSessionId === userSession.id);
    // Require BOTH planSlug=resonance AND confirmed billingMode (subscription or pass).
    // A pending-pass org has planSlug set but billingMode=null — payment not yet confirmed.
    const ACTIVE_BILLING_MODES = ["subscription", "pass"];
    if (!myOrg || myOrg.subscriptionPlanSlug !== "resonance"
        || !ACTIVE_BILLING_MODES.includes(myOrg.billingMode ?? "")) {
      return res.status(403).json({ message: "Extended Verification Bundle is only available on the Resonance plan." });
    }
    const sessionId = parseInt(String(req.params.sessionId), 10);
    if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID." });
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found." });
    // Ownership gate: session must belong to the requesting user's account
    if (session.userSessionId !== userSession.id) {
      return res.status(403).json({ message: "Session does not belong to your account." });
    }
    const publicationAuthority = await resolveVerificationBundlePublicationAuthority(session);
    if (publicationAuthority.kind === "integrity_error") {
      return sendVerificationBundleIntegrityFailure(
        res,
        sessionId,
        publicationAuthority.reason,
      );
    }
    const auditRecords = await storage.getAuditLogs();
    // Allowlist of safe detail keys — only these fields may be included in the
    // public-safe audit summary; any key not explicitly listed is excluded.
    const SAFE_AUDIT_DETAIL_KEYS = new Set([
      "action", "stage", "context", "reason", "status", "result",
      "phase", "phaseName", "phaseId", "duration", "attempt",
      "confidence", "credibility", "coverageScore", "qualityScore",
      "withholdReason", "terminationReason",
      "error", "timestamp", "orgId",
    ]);
    const sessionAuditLogs = auditRecords
      .filter(log => log.sessionId === sessionId)
      .map(log => ({
        action: log.action,
        timestamp: log.createdAt?.toISOString() ?? null,
        details: typeof log.details === "object" && log.details !== null && !Array.isArray(log.details)
          ? Object.fromEntries(
              Object.entries(log.details as Record<string, unknown>).filter(([k]) =>
                SAFE_AUDIT_DETAIL_KEYS.has(k)
              )
            )
          : null,
      }));
    // Build a stable run identifier from session ID and finalizationClaimedAt
    // so callers can cross-check which execution produced this bundle.
    const runId = `rsn-${sessionId}-${session.finalizationClaimedAt ? new Date(session.finalizationClaimedAt).getTime() : 0}`;
    return res.json({
      sessionId,
      runId,
      status: session.status,
      publicationState: publicationAuthority.publicationState,
      publicationId: publicationAuthority.publicationId,
      publicationBodySha256: publicationAuthority.publicationBodySha256,
      outputStatus: publicationAuthority.kind === "deliverable" ? session.outputStatus : null,
      finalStatus: publicationAuthority.kind === "deliverable" ? session.finalStatus : null,
      // Positive verification states exist only when the immutable publication
      // and terminal receipt resolved to the same exact body.
      verificationStatus: publicationAuthority.verificationStatus,
      withholdReason: session.withholdReason ?? null,
      terminationReason: (session as Record<string, unknown>).terminationReason as string | null ?? null,
      // Routing context (safe to expose — no user content)
      routeFamily: (session as Record<string, unknown>).routeFamily as string | null ?? null,
      synthesisRoute: (session as Record<string, unknown>).synthesisRouteColumn as string | null ?? null,
      // Timestamps for chain-of-custody
      createdAt: session.createdAt?.toISOString() ?? null,
      issuedAt: session.finalizationClaimedAt?.toISOString() ?? null,
      finalizationClaimedAt: session.finalizationClaimedAt?.toISOString() ?? null,
      auditSummary: sessionAuditLogs.slice(-50),
      bundleVersion: "1",
    });
  } catch (err: unknown) {
    logRoute("error", "GET /api/public/verification-bundle error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/public/verification-bundle/:sessionId/download", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const orgs = await storage.listOrganizations();
    const myOrg = orgs.find(o => o.userSessionId === userSession.id);
    // Require BOTH planSlug=resonance AND confirmed billingMode (subscription or pass).
    // A pending-pass org has planSlug set but billingMode=null — payment not yet confirmed.
    const ACTIVE_BILLING_MODES = ["subscription", "pass"];
    if (!myOrg || myOrg.subscriptionPlanSlug !== "resonance"
        || !ACTIVE_BILLING_MODES.includes(myOrg.billingMode ?? "")) {
      return res.status(403).json({ message: "Extended Verification Bundle is only available on the Resonance plan." });
    }
    const sessionId = parseInt(String(req.params.sessionId), 10);
    if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID." });
    const session = await storage.getSession(sessionId);
    if (!session) return res.status(404).json({ message: "Session not found." });
    // Ownership gate: session must belong to the requesting user's account
    if (session.userSessionId !== userSession.id) {
      return res.status(403).json({ message: "Session does not belong to your account." });
    }
    const publicationAuthority = await resolveVerificationBundlePublicationAuthority(session);
    if (publicationAuthority.kind === "integrity_error") {
      return sendVerificationBundleIntegrityFailure(
        res,
        sessionId,
        publicationAuthority.reason,
      );
    }
    const auditRecords = await storage.getAuditLogs();
    const SAFE_DOWNLOAD_DETAIL_KEYS = new Set([
      "action", "stage", "context", "reason", "status", "result",
      "phase", "phaseName", "phaseId", "duration", "attempt",
      "confidence", "credibility", "coverageScore", "qualityScore",
      "withholdReason", "terminationReason",
      "error", "timestamp", "orgId",
    ]);
    const sessionAuditLogs = auditRecords
      .filter(log => log.sessionId === sessionId)
      .map(log => ({
        action: log.action,
        timestamp: log.createdAt?.toISOString() ?? null,
        details: typeof log.details === "object" && log.details !== null && !Array.isArray(log.details)
          ? Object.fromEntries(
              Object.entries(log.details as Record<string, unknown>).filter(([k]) =>
                SAFE_DOWNLOAD_DETAIL_KEYS.has(k)
              )
            )
          : null,
      }));
    const bundle = {
      sessionId,
      exportedAt: new Date().toISOString(),
      status: session.status,
      publicationState: publicationAuthority.publicationState,
      publicationId: publicationAuthority.publicationId,
      publicationBodySha256: publicationAuthority.publicationBodySha256,
      verificationStatus: publicationAuthority.verificationStatus,
      outputStatus: publicationAuthority.kind === "deliverable" ? session.outputStatus : null,
      finalStatus: publicationAuthority.kind === "deliverable" ? session.finalStatus : null,
      createdAt: session.createdAt?.toISOString() ?? null,
      finalizationClaimedAt: session.finalizationClaimedAt?.toISOString() ?? null,
      auditSummary: sessionAuditLogs.slice(-50),
      bundleVersion: "1",
    };
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="resonance-verification-bundle-${sessionId}.json"`);
    res.json(bundle);
  } catch (err: unknown) {
    logRoute("error", "GET /api/public/verification-bundle/download error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/public/overage-consent", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const schema = z.object({
      autoOverageEnabled: z.boolean(),
      // Required when enabling auto-overage — must be a non-empty PayPal vault token
      approvedVaultToken: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
    }
    const orgs = await storage.listOrganizations();
    const myOrg = orgs.find(o => o.userSessionId === userSession.id);
    if (!myOrg) {
      return res.status(404).json({ message: "No organization found for this session." });
    }
    if (parsed.data.autoOverageEnabled) {
      return res.status(423).json({
        code: "OVERAGE_CAPTURE_DISABLED",
        message: "Automatic overage cannot be enabled until vaulted-payment consent is re-established.",
        effectiveAutoOverageEnabled: false,
        effectiveHasChargeAuthority: false,
      });
    }
    await storage.updateOrganizationSubscription(myOrg.id, {
      autoOverageEnabled: false,
      approvedVaultToken: null,
    });
    await storage.createAuditLog({
      sessionId: null,
      action: "overage_consent_updated",
      details: {
        orgId: myOrg.id,
        autoOverageEnabled: false,
        hasVaultToken: false,
        timestamp: new Date().toISOString(),
      },
    });
    return res.json({
      success: true,
      autoOverageEnabled: false,
      effectiveHasChargeAuthority: false,
    });
  } catch (err: unknown) {
    logRoute("error", "PATCH /api/public/overage-consent error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// Credit-gate hard-stop: called before initiating a run to check overage eligibility.
// Returns a structured hard-stop when credits are insufficient and auto-overage is
// not enabled or no vault token is present.
router.post("/api/public/credit-gate", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const schema = z.object({
      creditCost: z.number().int().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
    }
    const { creditCost } = parsed.data;
    const orgs = await storage.listOrganizations();
    const myOrg = orgs.find(o => o.userSessionId === userSession.id);
    if (!myOrg) {
      return res.status(404).json({ message: "No organization found for this session." });
    }
    // Fetch live credit balance from the credits ledger via getOrganizationSubscriptionStatus
    const orgStatus = await storage.getOrganizationSubscriptionStatus(myOrg.id);
    const balance = orgStatus?.creditsBalance ?? 0;
    if (balance >= creditCost) {
      return res.json({ ok: true, creditBalance: balance, creditCost });
    }
    // Automatic overage is fail-closed for this release. The stored vault token
    // has no durable provider setup/consent provenance, so this endpoint cannot
    // safely create a replayable unattended charge or grant credits.
    const creditsNeeded = creditCost - balance;
    const configuredLegacyState = {
      autoOverageEnabled: myOrg.autoOverageEnabled ?? false,
      hasVaultToken: Boolean(myOrg.approvedVaultToken),
    };
    return res.status(402).json({
      ok: false,
      hardStop: true,
      creditBalance: balance,
      creditCost,
      creditsNeeded,
      reason: "Automatic overage and paid top-ups are disabled. Contact support to arrange verified credits before starting this analysis.",
      topUpUrl: null,
      overageDisabled: true,
      effectiveAutoOverageEnabled: false,
      effectiveHasChargeAuthority: false,
      configuredLegacyState,
    });
  } catch (err: unknown) {
    logRoute("error", "POST /api/public/credit-gate error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/billing/subscribe", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    if (!PAID_BILLING_SETTLEMENT_ENABLED) {
      return res.status(423).json({
        code: PAID_BILLING_DISABLED_CODE,
        message: "Paid subscription settlement is disabled for this release.",
      });
    }
    const schema = z.object({
      orgId: z.number().int().positive(),
      planSlug: z.string().min(1),
      acceptTerms: z.literal(true, { errorMap: () => ({ message: "You must accept the Terms of Agreement." }) }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
    }
    const { orgId, planSlug } = parsed.data;
    const plan = await storage.getSubscriptionPlanBySlug(planSlug);
    if (!plan || !plan.isActive) {
      return res.status(404).json({ message: "Plan not found or inactive." });
    }
    const org = await storage.getOrganization(orgId);
    if (!org) {
      return res.status(404).json({ message: "Organization not found." });
    }
    if (isPaypalConfigured()) {
      const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || req.get("host") || "localhost:5000";
      const protocol = domain.includes("localhost") ? "http" : "https";
      const baseUrl = `${protocol}://${domain}`;
      const returnUrl = `${baseUrl}/billing?paypal_return=true&plan=${planSlug}`;
      const cancelUrl = `${baseUrl}/billing?paypal_cancel=true`;

      const order = await createOrder(plan.monthlyPrice, `Resonance Protocol - ${plan.name} Plan`, returnUrl, cancelUrl);
      if (!order) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_order_creation_failed",
          details: { orgId, planSlug, planName: plan.name, context: "admin-subscribe: PayPal order creation returned null", timestamp: new Date().toISOString() },
        });
        logApiError(req, "PayPal order creation returned null", "paypal");
        return res.status(500).json({ message: "Failed to create PayPal order." });
      }
      if (!order.approvalUrl) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_order_creation_failed",
          details: { orgId, planSlug, planName: plan.name, orderId: order.id, context: "admin-subscribe: PayPal order created but no approval URL returned", timestamp: new Date().toISOString() },
        });
        logApiError(req, `PayPal order ${order.id} created but approval URL missing`, "paypal");
        return res.status(500).json({ message: "PayPal order created but approval URL missing. Please try again." });
      }
      pendingOrders.set(order.id, {
        tier: planSlug,
        credits: plan.monthlyCredits,
        price: plan.monthlyPrice,
        inviteCodeId: 0,
        createdAt: Date.now(),
        isSubscription: true,
        orgId,
        planSlug,
      });
      return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, planSlug, planName: plan.name, monthlyPrice: plan.monthlyPrice, requiresApproval: true });
    }
    const result = await activateSubscription(orgId, planSlug);
    res.json({ success: true, ...result });
  } catch (err: unknown) {
    logRoute("error", "POST /api/billing/subscribe error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/billing/subscribe/capture", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    if (!PAID_BILLING_SETTLEMENT_ENABLED) {
      return res.status(423).json({
        code: PAID_BILLING_DISABLED_CODE,
        message: "Paid capture is disabled; no activation or grant was attempted.",
      });
    }
    const schema = z.object({ orderId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request." });
    }
    const pending = pendingOrders.get(parsed.data.orderId);
    if (!pending || !pending.isSubscription || !pending.planSlug || !pending.orgId) {
      return res.status(400).json({ message: "Unknown or expired subscription order." });
    }
    const captured = await captureOrder(parsed.data.orderId);
    if (!captured || captured.status !== "COMPLETED") {
      await storage.createAuditLog({
        sessionId: null,
        action: "payment_capture_failed",
        details: { orderId: parsed.data.orderId, orgId: pending.orgId, planSlug: pending.planSlug, captureStatus: captured?.status || "null", context: "admin-subscribe-capture", timestamp: new Date().toISOString() },
      });
      return res.status(400).json({ message: "Payment could not be captured." });
    }
    const amountCheck = validateCapturedAmount(captured, pending.price, "USD");
    if (!amountCheck.valid) {
      await storage.createAuditLog({
        sessionId: null,
        action: "payment_amount_mismatch",
        details: { orderId: parsed.data.orderId, orgId: pending.orgId, planSlug: pending.planSlug, expectedAmount: pending.price, capturedPurchaseUnits: captured.purchase_units, reason: amountCheck.reason, context: "admin-subscribe-capture", timestamp: new Date().toISOString() },
      });
      pendingOrders.delete(parsed.data.orderId);
      return res.status(400).json({ message: "Payment amount does not match the expected plan price." });
    }
    pendingOrders.delete(parsed.data.orderId);
    const result = await activateSubscription(pending.orgId, pending.planSlug, parsed.data.orderId);
    res.json({ success: true, ...result });
  } catch (err: unknown) {
    logRoute("error", "POST /api/billing/subscribe/capture error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: (err instanceof Error && err.message.includes("account upgrade")) ? err.message : "Internal server error." });
  }
});

router.post("/api/billing/accept-terms", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const schema = z.object({ orgId: z.number().int().positive() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request." });
    }
    const org = await storage.getOrganization(parsed.data.orgId);
    if (!org) {
      return res.status(404).json({ message: "Organization not found." });
    }
    const updated = await storage.updateOrganizationSubscription(parsed.data.orgId, {
      termsAcceptedAt: new Date(),
    });
    await storage.createAuditLog({
      sessionId: null,
      action: "terms_accepted",
      details: { orgId: parsed.data.orgId, acceptedAt: new Date().toISOString() },
    });
    res.json({ success: true, org: updated });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/billing/subscription-status/:orgId", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgId = parseInt(String(req.params.orgId), 10);
    if (isNaN(orgId)) return res.status(400).json({ message: "Invalid org ID." });
    const status = await storage.getOrganizationSubscriptionStatus(orgId);
    if (!status) return res.status(404).json({ message: "Organization not found." });
    res.json(status);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/billing/org-subscriptions", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const orgs = await storage.listOrganizations();
    const withPlans = await Promise.all(
      orgs
        .filter((o: Organization) => o.subscriptionPlanSlug)
        .map(async (o: Organization) => {
          const plan = await storage.getSubscriptionPlanBySlug(o.subscriptionPlanSlug!);
          const balance = await storage.getApiCreditsBalance(o.id);
          return {
            orgId: o.id,
            orgName: o.name,
            planSlug: o.subscriptionPlanSlug,
            planName: plan?.name || o.subscriptionPlanSlug,
            creditsBalance: balance,
            monthlyCreditsUsed: o.monthlyCreditsUsed,
            monthlyCreditsAllowed: plan?.monthlyCredits || 0,
            overageChargesAccrued: o.overageChargesAccrued,
            termsAccepted: !!o.termsAcceptedAt,
            currentPeriodStart: o.currentPeriodStart,
          };
        })
    );
    res.json(withPlans);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/billing/subscription-plans", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const plans = await storage.listSubscriptionPlans();
    res.json(plans);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

const createPlanSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(50).regex(/^[a-z0-9_-]+$/),
  monthlyCredits: z.number().int().min(0).default(5),
  allowedTiers: z.array(z.enum(ALLOWED_TIER_SLUGS)).default(["focused"]),
  rateLimitPerMinute: z.number().int().min(1).max(1000).default(5),
  maxConcurrency: z.number().int().min(1).max(100).default(1),
  overageRate: z.string().regex(/^\d+(\.\d+)?$/).default("1.0000"),
  monthlyPrice: z.string().regex(/^\d+(\.\d+)?$/).default("0.00"),
  passPrice: z.string().regex(/^\d+(\.\d+)?$/).nullable().optional(),
  description: z.string().max(500).nullable().default(null),
  features: z.array(z.string()).default([]),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).default(0),
});

const updatePlanSchema = createPlanSchema.omit({ slug: true }).partial();

router.post("/api/admin/billing/subscription-plans", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const parsed = createPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed.", details: parsed.error.flatten().fieldErrors });
    }
    const plan = await storage.createSubscriptionPlan(parsed.data);
    res.status(201).json(plan);
  } catch (err: unknown) {
    logApiError(req, err, "billing-plans");
    if ((err as any).code === "23505") return res.status(409).json({ message: "A plan with that slug already exists." });
    res.status(500).json({ message: "Internal server error." });
  }
});

router.patch("/api/admin/billing/subscription-plans/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid plan ID." });
    const existing = await storage.getSubscriptionPlan(id);
    if (!existing) return res.status(404).json({ message: "Plan not found." });
    const parsed = updatePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed.", details: parsed.error.flatten().fieldErrors });
    }
    const updated = await storage.updateSubscriptionPlan(id, parsed.data);
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});


export default router;
