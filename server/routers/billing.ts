import { Router } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { z } from "zod";
import { storage } from "../storage";
import { db } from "../db";
import { sql, eq } from "drizzle-orm";
import { auditLogs, creditsLedger, organizations, type InsertCreditPack, type BillingApiKey, type Organization } from "@shared/schema";
import { requireAdminToken, requireSessionToken, logApiError, getSessionToken } from "../lib/http/helpers";
import { isPaypalConfigured, createOrder, captureOrder, checkPaypalHealth, validateCapturedAmount } from "../lib/paypal-service";

const router = Router();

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
  res.json({
    configured: isPaypalConfigured(),
    webhookIdConfigured: !!process.env.PAYPAL_WEBHOOK_ID,
  });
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
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      return res.status(400).json({ message: "Amount must be a non-zero number" });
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
    const tier = await storage.upsertProtocolTier({
      slug: resolvedSlug,
      name: resolvedName || resolvedSlug,
      phaseRange: phaseRange.trim(),
      creditCost: parseInt(String(creditCost ?? "1"), 10) || 1,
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
  const plan = await storage.getSubscriptionPlanBySlug(planSlug);
  if (!plan) throw new Error("Plan not found.");

  try {
    const updated = await db.transaction(async (tx) => {
      const [orgRow] = await tx.update(organizations).set({
        subscriptionPlanSlug: planSlug,
        termsAcceptedAt: new Date(),
        currentPeriodStart: new Date(),
        monthlyCreditsUsed: 0,
        overageChargesAccrued: "0",
        ...(paypalOrderId ? { paypalSubscriptionId: paypalOrderId } : {}),
      }).where(eq(organizations.id, orgId)).returning();

      await tx.insert(creditsLedger).values({
        orgId,
        amount: String(plan.monthlyCredits),
        type: "subscription_grant",
        description: `Monthly credit grant for ${plan.name} plan${paypalOrderId ? ` (PayPal: ${paypalOrderId})` : ""}`,
      });

      await tx.insert(auditLogs).values({
        sessionId: null,
        action: "subscription_activated",
        details: { orgId, planSlug, planName: plan.name, monthlyCredits: plan.monthlyCredits, monthlyPrice: plan.monthlyPrice, paypalOrderId: paypalOrderId || null },
      });

      return orgRow;
    });

    return { org: updated, plan };
  } catch (dbErr: any) {
    logRoute("error", `[payment] DB transaction failed for subscription activation (orgId=${orgId}, plan=${planSlug}, paypal=${paypalOrderId}):` + " " + (dbErr.message instanceof Error ? dbErr.message.message : String(dbErr.message)));
    await storage.createAuditLog({
      sessionId: null,
      action: "payment_activation_failed",
      details: {
        orgId,
        planSlug,
        paypalOrderId: paypalOrderId || null,
        error: dbErr.message,
        context: "Database transaction failed after PayPal capture succeeded. Manual resolution required.",
        timestamp: new Date().toISOString(),
      },
    });
    throw new Error("Subscription activation failed. Your payment was received but the account upgrade could not be completed. Please contact support for assistance.");
  }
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
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
    }
    const schema = z.object({
      planSlug: z.string().min(1),
      contactEmail: z.string().email().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
    }
    const { planSlug, contactEmail } = parsed.data;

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
      const returnUrl = `${baseUrl}/pricing?paypal_return=true&plan=${planSlug}`;
      const cancelUrl = `${baseUrl}/pricing?paypal_cancel=true`;

      const order = await createOrder(plan.monthlyPrice, `Resonance Protocol - ${plan.name} Plan`, returnUrl, cancelUrl);
      if (!order) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_order_creation_failed",
          details: { orgId: org.id, planSlug, planName: plan.name, context: "subscribe: PayPal order creation returned null", timestamp: new Date().toISOString() },
        });
        logApiError(req, "PayPal order creation returned null", "paypal");
        return res.status(500).json({ message: "Failed to create PayPal order." });
      }
      pendingOrders.set(order.id, {
        tier: planSlug,
        credits: plan.monthlyCredits,
        price: plan.monthlyPrice,
        inviteCodeId: userSession.inviteCodeId,
        createdAt: Date.now(),
        isSubscription: true,
        orgId: org.id,
        planSlug,
      });
      return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, orgId: org.id, planSlug, planName: plan.name, monthlyPrice: plan.monthlyPrice, requiresApproval: true });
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
    const token = getSessionToken(req) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      return res.status(401).json({ message: "Invalid session." });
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
    if (pending.inviteCodeId !== userSession.inviteCodeId) {
      return res.status(403).json({ message: "Order does not belong to this session." });
    }
    const captured = await captureOrder(parsed.data.orderId);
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
      pendingOrders.delete(parsed.data.orderId);
      return res.status(400).json({ message: "Payment amount verification failed. Please contact support." });
    }
    pendingOrders.delete(parsed.data.orderId);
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
    return res.json({ subscribed: true, ...status });
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error fetching subscription:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/billing/subscribe", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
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
  slug: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  monthlyCredits: z.number().int().min(0).default(5),
  allowedTiers: z.array(z.enum(["lite", "standard", "full", "verification"])).default(["lite", "standard"]),
  rateLimitPerMinute: z.number().int().min(1).max(1000).default(5),
  maxConcurrency: z.number().int().min(1).max(100).default(1),
  overageRate: z.string().regex(/^\d+(\.\d+)?$/).default("1.0000"),
  monthlyPrice: z.string().regex(/^\d+(\.\d+)?$/).default("0.00"),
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
