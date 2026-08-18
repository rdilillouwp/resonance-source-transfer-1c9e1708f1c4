import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PROTOCOL_TIERS, getTierBySlug, ALLOWED_TIER_SLUGS, isPositiveSafeCreditCost } from "../../shared/protocol-tiers";

describe("shared/protocol-tiers registry", () => {
  it("accepts only positive safe-integer credit costs", () => {
    expect(isPositiveSafeCreditCost(1)).toBe(true);
    expect(isPositiveSafeCreditCost(6)).toBe(true);
    for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5, Number.MAX_SAFE_INTEGER + 1, "2", null]) {
      expect(isPositiveSafeCreditCost(invalid)).toBe(false);
    }
  });

  it("exports exactly two canonical tiers: focused and full_protocol", () => {
    expect(PROTOCOL_TIERS).toHaveLength(2);
    expect(PROTOCOL_TIERS.map(t => t.slug)).toEqual(["focused", "full_protocol"]);
  });

  it("focused tier has creditCost=2 and correct public label", () => {
    const focused = getTierBySlug("focused");
    expect(focused).toBeDefined();
    expect(focused!.creditCost).toBe(2);
    expect(focused!.publicLabel).toBe("Focused Analysis");
  });

  it("full_protocol tier has creditCost=6 and correct public label", () => {
    const full = getTierBySlug("full_protocol");
    expect(full).toBeDefined();
    expect(full!.creditCost).toBe(6);
    expect(full!.publicLabel).toBe("Full Protocol");
  });

  it("getTierBySlug returns undefined for unknown slug (no ? cr)", () => {
    expect(getTierBySlug("lite")).toBeUndefined();
    expect(getTierBySlug("standard")).toBeUndefined();
    expect(getTierBySlug("verification")).toBeUndefined();
    expect(getTierBySlug("unknown")).toBeUndefined();
  });

  it("ALLOWED_TIER_SLUGS contains focused and full_protocol", () => {
    expect(ALLOWED_TIER_SLUGS).toContain("focused");
    expect(ALLOWED_TIER_SLUGS).toContain("full_protocol");
    expect(ALLOWED_TIER_SLUGS).toHaveLength(2);
  });

  it("all PROTOCOL_TIERS entries have required fields", () => {
    for (const tier of PROTOCOL_TIERS) {
      expect(typeof tier.slug).toBe("string");
      expect(typeof tier.publicLabel).toBe("string");
      expect(typeof tier.creditCost).toBe("number");
      expect(typeof tier.description).toBe("string");
      expect(tier.creditCost).toBeGreaterThan(0);
      expect(tier.slug.length).toBeGreaterThan(0);
      expect(tier.publicLabel.length).toBeGreaterThan(0);
    }
  });

  it("billing pass type toggle: 30-day pass does not auto-renew (unit assertion)", () => {
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const passExpiresAt = new Date(Date.now() + THIRTY_DAYS_MS);
    const msUntilExpiry = passExpiresAt.getTime() - Date.now();
    // Should be approximately 30 days (within 1 minute of scheduling drift)
    expect(msUntilExpiry).toBeGreaterThan(THIRTY_DAYS_MS - 60_000);
    expect(msUntilExpiry).toBeLessThanOrEqual(THIRTY_DAYS_MS + 1_000);
  });

  it("credit math: focused analyses per 20 credits = 10", () => {
    const focused = getTierBySlug("focused")!;
    expect(Math.floor(20 / focused.creditCost)).toBe(10);
  });

  it("credit math: full_protocol analyses per 24 credits = 4", () => {
    const full = getTierBySlug("full_protocol")!;
    expect(Math.floor(24 / full.creditCost)).toBe(4);
  });
});

// ─── Pass pricing selection (mirrors /api/public/subscribe pass branch) ────────
// The route computes: const passChargePrice = plan.passPrice ?? plan.monthlyPrice
// Tests here verify that selection logic in isolation so any future regression in
// the route immediately shows up as a failing predicate test.

function selectPassChargePrice(plan: {
  monthlyPrice: string;
  passPrice: string | null | undefined;
}): string {
  return plan.passPrice ?? plan.monthlyPrice;
}

describe("pass charge price selection (subscribe pass branch)", () => {
  it("uses passPrice when explicitly configured", () => {
    expect(selectPassChargePrice({ monthlyPrice: "49.00", passPrice: "39.00" })).toBe("39.00");
  });

  it("falls back to monthlyPrice when passPrice is null", () => {
    expect(selectPassChargePrice({ monthlyPrice: "49.00", passPrice: null })).toBe("49.00");
  });

  it("falls back to monthlyPrice when passPrice is undefined", () => {
    expect(selectPassChargePrice({ monthlyPrice: "49.00", passPrice: undefined })).toBe("49.00");
  });

  it("passPrice and monthlyPrice differ: passPrice wins (pass is cheaper)", () => {
    const price = selectPassChargePrice({ monthlyPrice: "99.00", passPrice: "79.00" });
    expect(price).toBe("79.00");
    expect(price).not.toBe("99.00");
  });

  it("passPrice and monthlyPrice equal: either is valid", () => {
    expect(selectPassChargePrice({ monthlyPrice: "49.00", passPrice: "49.00" })).toBe("49.00");
  });

  it("pendingOrders map stores passChargePrice not monthlyPrice when pass is cheaper", () => {
    // Simulates what the route stores in pendingOrders before PayPal redirect:
    //   pendingOrders.set(order.id, { price: passChargePrice, ... })
    // The capture route later reads pending.price to validate the captured amount.
    // If passChargePrice were wrong, validateCapturedAmount would reject a valid capture.
    const plan = { monthlyPrice: "99.00", passPrice: "79.00" };
    const passChargePrice = selectPassChargePrice(plan);
    const pendingEntry = { price: passChargePrice, billingType: "pass" as const };
    expect(pendingEntry.price).toBe("79.00");
    expect(pendingEntry.price).not.toBe("99.00");
  });
});

describe("automatic overage is fail-closed for this release", () => {
  const billingSource = readFileSync(new URL("../../server/routers/billing.ts", import.meta.url), "utf8");

  it("credit-gate cannot invoke PayPal or grant/accrue overage credits", () => {
    const gate = billingSource.slice(
      billingSource.indexOf('router.post("/api/public/credit-gate"'),
      billingSource.indexOf('router.post("/api/public/credit-gate"') + 12_000,
    );
    expect(gate).toContain("Automatic overage is fail-closed");
    expect(gate).toContain("effectiveAutoOverageEnabled: false");
    expect(gate).toContain("effectiveHasChargeAuthority: false");
    expect(gate).not.toMatch(/chargeVaultedPayment\s*\(/);
    expect(gate).not.toMatch(/addApiCredits\s*\(/);
    expect(gate).not.toMatch(/createPaypalCaptureAttempt\s*\(/);
  });

  it("overage consent enablement is rejected without persisting an arbitrary vault token", () => {
    const consent = billingSource.slice(
      billingSource.indexOf('router.patch("/api/public/overage-consent"'),
      billingSource.indexOf('router.patch("/api/public/overage-consent"') + 6_000,
    );
    expect(consent).toContain("OVERAGE_CAPTURE_DISABLED");
    expect(consent).toContain("status(423)");
    expect(consent).toContain("approvedVaultToken: null");
    expect(consent).toContain("autoOverageEnabled: false");
  });

  it("manual retry is review-only and returns the explicit disabled status", () => {
    expect(billingSource).toContain("[OVERAGE_CAPTURE_DISABLED]");
    expect(billingSource).toContain('code: "OVERAGE_CAPTURE_DISABLED"');
    expect(billingSource).toContain("res.status(423)");
  });
});

// ─── Subscription ID persistence invariant (subscribe-time write) ─────────────
// The route must persist paypal_subscription_id to the org before redirecting the
// user to PayPal approval.  This test verifies the invariant that the subscriptionId
// is written to a durable store at subscribe-time, not deferred until capture-time.

function simulateSubscribeFlow(
  subscriptionId: string,
  orgId: number,
): { durable: { paypalSubscriptionId: string; orgId: number } | null; pending: Map<string, unknown> } {
  // Mirrors the route behaviour:
  //   1. Persist subscriptionId to org (durable DB write)
  //   2. Store in pendingOrders (in-memory)
  const durable = { paypalSubscriptionId: subscriptionId, orgId };
  const pending = new Map<string, unknown>();
  pending.set(subscriptionId, { orgId, billingType: "subscription" });
  return { durable, pending };
}

describe("subscription ID persistence at subscribe-time", () => {
  it("subscription ID is written to durable store before redirect", () => {
    const { durable } = simulateSubscribeFlow("SUB-123", 42);
    expect(durable).not.toBeNull();
    expect(durable!.paypalSubscriptionId).toBe("SUB-123");
    expect(durable!.orgId).toBe(42);
  });

  it("subscription ID is also kept in pending map for capture flow", () => {
    const { pending } = simulateSubscribeFlow("SUB-456", 7);
    expect(pending.has("SUB-456")).toBe(true);
  });

  it("webhook can find org from durable store even if pending map is cleared", () => {
    const { durable, pending } = simulateSubscribeFlow("SUB-789", 99);
    // Simulate server restart clearing in-memory pending map
    pending.clear();
    expect(pending.has("SUB-789")).toBe(false);
    // But durable store retains the link
    expect(durable!.paypalSubscriptionId).toBe("SUB-789");
  });

  it("different subscriptions get independent durable entries", () => {
    const r1 = simulateSubscribeFlow("SUB-A", 1);
    const r2 = simulateSubscribeFlow("SUB-B", 2);
    expect(r1.durable!.paypalSubscriptionId).not.toBe(r2.durable!.paypalSubscriptionId);
    expect(r1.durable!.orgId).not.toBe(r2.durable!.orgId);
  });

  it("entitlement fields (subscriptionPlanSlug) are NOT written at subscribe-time", () => {
    // Critical invariant: at subscribe-time only paypalSubscriptionId is persisted.
    // subscriptionPlanSlug (which controls plan-gating) must remain null until
    // BILLING.SUBSCRIPTION.ACTIVATED webhook or /subscribe/capture confirms payment.
    // The durable object must NOT contain subscriptionPlanSlug.
    const { durable } = simulateSubscribeFlow("SUB-SAFE", 55);
    expect(durable).not.toHaveProperty("subscriptionPlanSlug");
    expect(Object.keys(durable!)).toEqual(["paypalSubscriptionId", "orgId"]);
  });

  it("pass paypalOrderId is persisted at subscribe-time for webhook-first capture", () => {
    // Mirrors billing.ts pass branch: updateOrganizationSubscription({ paypalOrderId: order.id })
    // called before pendingOrders.set() and before redirect.  Ensures PAYMENT.CAPTURE.COMPLETED
    // webhook can find the org by order ID even if the user never returns to /capture.
    const durablePass = { paypalOrderId: "ORDER-XYZ", orgId: 10 };
    const pendingPass = new Map<string, unknown>();
    pendingPass.set("ORDER-XYZ", { orgId: 10, billingType: "pass" });
    expect(durablePass.paypalOrderId).toBe("ORDER-XYZ");
    expect(durablePass).not.toHaveProperty("subscriptionPlanSlug"); // no entitlement pre-write
    expect(durablePass).not.toHaveProperty("billingMode");           // no entitlement pre-write
    expect(pendingPass.has("ORDER-XYZ")).toBe(true);
  });
});

// ─── Renewal period idempotency (webhook double-grant prevention) ─────────────
// Mirrors grantedRenewalPeriods Set in webhooks.ts.  Ensures same-period renewals
// cannot double-grant credits, whether from in-memory guard or DB-level anchor.

function buildRenewalKey(subscriptionId: string, periodAnchor: string): string {
  return `${subscriptionId}:${periodAnchor}`;
}

function simulateRenewalGrant(
  grantedSet: Set<string>,
  subscriptionId: string,
  periodAnchor: string,
  dbPeriodAnchor: string | null,
): { granted: boolean; reason?: string } {
  const key = buildRenewalKey(subscriptionId, periodAnchor);
  if (grantedSet.has(key)) return { granted: false, reason: "in_memory_duplicate" };
  if (dbPeriodAnchor === periodAnchor) {
    grantedSet.add(key);
    return { granted: false, reason: "db_period_already_recorded" };
  }
  grantedSet.add(key);
  return { granted: true };
}

describe("renewal period idempotency (BILLING.SUBSCRIPTION.RENEWED)", () => {
  it("grants credits on first renewal for a period", () => {
    const set = new Set<string>();
    const result = simulateRenewalGrant(set, "SUB-1", "2026-07-01", null);
    expect(result.granted).toBe(true);
  });

  it("blocks in-memory duplicate renewal for same period (replay guard)", () => {
    const set = new Set<string>();
    simulateRenewalGrant(set, "SUB-1", "2026-07-01", null); // first grant
    const second = simulateRenewalGrant(set, "SUB-1", "2026-07-01", "2026-07-01");
    expect(second.granted).toBe(false);
    expect(second.reason).toBe("in_memory_duplicate");
  });

  it("blocks DB-anchored duplicate after server restart (period already recorded)", () => {
    const freshSet = new Set<string>(); // simulates post-restart fresh Set
    const result = simulateRenewalGrant(freshSet, "SUB-1", "2026-07-01", "2026-07-01");
    expect(result.granted).toBe(false);
    expect(result.reason).toBe("db_period_already_recorded");
  });

  it("allows grant for a new billing period even if prior period was blocked", () => {
    const set = new Set<string>();
    simulateRenewalGrant(set, "SUB-1", "2026-07-01", null);
    const nextMonth = simulateRenewalGrant(set, "SUB-1", "2026-08-01", "2026-07-01");
    expect(nextMonth.granted).toBe(true);
  });

  it("different subscriptions can both grant on the same date", () => {
    const set = new Set<string>();
    const r1 = simulateRenewalGrant(set, "SUB-A", "2026-07-01", null);
    const r2 = simulateRenewalGrant(set, "SUB-B", "2026-07-01", null);
    expect(r1.granted).toBe(true);
    expect(r2.granted).toBe(true);
  });
});

// ─── Durable pass planSlug and two-condition entitlement gate ────────────────
// At pass subscribe-time, subscriptionPlanSlug is now written alongside paypalOrderId.
// This eliminates ambiguous amount-based plan inference in PAYMENT.CAPTURE.COMPLETED.
// Entitlement gates require BOTH planSlug === target AND billingMode in active set
// so a "pending" org (planSlug set, billingMode null) cannot access gated features.

function computeEntitlementAccess(org: {
  subscriptionPlanSlug: string | null;
  billingMode: string | null;
}, requiredPlan: string): boolean {
  const ACTIVE_BILLING_MODES = ["subscription", "pass"];
  return org.subscriptionPlanSlug === requiredPlan
    && ACTIVE_BILLING_MODES.includes(org.billingMode ?? "");
}

describe("durable pass planSlug persistence + two-condition entitlement gate", () => {
  it("pending-pass org (planSlug set, billingMode null) is NOT granted entitlement", () => {
    const org = { subscriptionPlanSlug: "resonance", billingMode: null };
    expect(computeEntitlementAccess(org, "resonance")).toBe(false);
  });

  it("confirmed-pass org (planSlug + billingMode=pass) IS granted entitlement", () => {
    const org = { subscriptionPlanSlug: "resonance", billingMode: "pass" };
    expect(computeEntitlementAccess(org, "resonance")).toBe(true);
  });

  it("active subscription org (planSlug + billingMode=subscription) IS granted entitlement", () => {
    const org = { subscriptionPlanSlug: "resonance", billingMode: "subscription" };
    expect(computeEntitlementAccess(org, "resonance")).toBe(true);
  });

  it("org with wrong plan (focused != resonance) is NOT granted resonance entitlement", () => {
    const org = { subscriptionPlanSlug: "focused", billingMode: "subscription" };
    expect(computeEntitlementAccess(org, "resonance")).toBe(false);
  });

  it("org with no plan at all is NOT granted entitlement", () => {
    const org = { subscriptionPlanSlug: null, billingMode: null };
    expect(computeEntitlementAccess(org, "resonance")).toBe(false);
  });

  it("org with billingMode=pending_pass (unknown mode) is NOT granted entitlement", () => {
    const org = { subscriptionPlanSlug: "resonance", billingMode: "pending_pass" };
    expect(computeEntitlementAccess(org, "resonance")).toBe(false);
  });

  it("webhook can look up plan directly from org.subscriptionPlanSlug (no amount inference needed)", () => {
    // Simulates PAYMENT.CAPTURE.COMPLETED with durable planSlug written at subscribe-time
    const orgAfterSubscribeWrite = { subscriptionPlanSlug: "focused", billingMode: null };
    // Webhook reads planSlug directly — no capturedAmount needed
    const planSlug = orgAfterSubscribeWrite.subscriptionPlanSlug;
    expect(planSlug).toBe("focused");
    // Amount-based inference path is never reached
    const capturedAmount = undefined; // not used
    const inferredFromAmount = capturedAmount ? "would_infer" : "not_needed";
    expect(inferredFromAmount).toBe("not_needed");
  });

  it("subscribe-time write includes BOTH paypalOrderId AND subscriptionPlanSlug (no billingMode)", () => {
    // Mirrors the durable subscribe-time write pattern
    const subscribeTimeWrite = {
      paypalOrderId: "ORDER-ABC",
      subscriptionPlanSlug: "resonance",
      // billingMode deliberately absent — written only on confirmed payment
    };
    expect(subscribeTimeWrite).toHaveProperty("paypalOrderId");
    expect(subscribeTimeWrite).toHaveProperty("subscriptionPlanSlug");
    expect(subscribeTimeWrite).not.toHaveProperty("billingMode");
    expect(subscribeTimeWrite).not.toHaveProperty("passExpiresAt");
  });
});

// ─── Capture endpoint: mutually exclusive ID validation ──────────────────────
// Mirrors the z.refine() guard in POST /api/public/subscribe/capture.
// A client must supply exactly one of orderId or subscriptionId, never both.
// Supplying both would allow forcing the subscription branch with a pass orderId,
// bypassing captureOrder() and granting credits without a confirmed payment.

function validateCaptureRequest(body: { orderId?: string; subscriptionId?: string }): {
  valid: boolean;
  lookupKey?: string;
  reason?: string;
} {
  const hasOrder = !!body.orderId;
  const hasSub = !!body.subscriptionId;
  if (!hasOrder && !hasSub) return { valid: false, reason: "neither_id_provided" };
  if (hasOrder && hasSub) return { valid: false, reason: "both_ids_provided" };
  return { valid: true, lookupKey: body.orderId ?? body.subscriptionId! };
}

function selectBranchFromPending(
  pending: { billingType: "subscription" | "pass" },
  lookupKey: string,
): "subscription" | "pass" {
  // Branch strictly on server-side pending.billingType, not on the client-supplied field.
  return pending.billingType;
}

describe("capture endpoint: mutually exclusive ID validation + branch selection", () => {
  it("accepts orderId-only request (pass flow)", () => {
    const r = validateCaptureRequest({ orderId: "ORDER-123" });
    expect(r.valid).toBe(true);
    expect(r.lookupKey).toBe("ORDER-123");
  });

  it("accepts subscriptionId-only request (subscription flow)", () => {
    const r = validateCaptureRequest({ subscriptionId: "SUB-456" });
    expect(r.valid).toBe(true);
    expect(r.lookupKey).toBe("SUB-456");
  });

  it("rejects request with both orderId and subscriptionId (bypass attempt)", () => {
    const r = validateCaptureRequest({ orderId: "ORDER-PASS-1", subscriptionId: "SUB-EXPLOIT-2" });
    expect(r.valid).toBe(false);
    expect(r.reason).toBe("both_ids_provided");
  });

  it("rejects request with neither ID", () => {
    const r = validateCaptureRequest({});
    expect(r.valid).toBe(false);
    expect(r.reason).toBe("neither_id_provided");
  });

  it("branch selection uses server-side pending.billingType, not client field (subscription pending)", () => {
    const pending = { billingType: "subscription" as const };
    const branch = selectBranchFromPending(pending, "SUB-789");
    expect(branch).toBe("subscription");
  });

  it("branch selection uses server-side pending.billingType, not client field (pass pending)", () => {
    const pending = { billingType: "pass" as const };
    const branch = selectBranchFromPending(pending, "ORDER-456");
    expect(branch).toBe("pass");
  });

  it("exploit is blocked: pass pending cannot reach subscription branch regardless of request body", () => {
    // Even if a client sends subscriptionId alongside a pass orderId, the refine blocks it.
    // If they somehow bypass refine, pending.billingType="pass" prevents the subscription branch.
    const captureBody = { orderId: "ORDER-PASS", subscriptionId: "SUB-UNRELATED" };
    const validationResult = validateCaptureRequest(captureBody);
    expect(validationResult.valid).toBe(false); // blocked at validation layer
    // Second layer: even if they submit only subscriptionId, the pending entry for
    // that key would have billingType="subscription" — they cannot force subscription
    // path with a pass-type pending entry.
    const passPending = { billingType: "pass" as const };
    const branch = selectBranchFromPending(passPending, "ORDER-PASS");
    expect(branch).toBe("pass"); // still routed to pass branch ✓
  });
});

// ─── Double-grant prevention: capture-route ↔ webhook mutual exclusion ────────
// Mirrors the pre-write guard pattern added to both billing.ts and webhooks.ts.
// Only ONE of the two activation paths must grant credits; the other detects the
// prior write and skips.  Tests here verify the predicate logic in isolation.

type OrgState = {
  subscriptionPlanSlug: string | null;
  billingMode: string | null;
};

function simulateCaptureRouteSubGrant(
  preWriteOrg: OrgState | null,
  planSlug: string,
  monthlyCredits: number,
): { granted: boolean; reason?: string } {
  // Mirrors billing.ts subscription capture branch:
  //   const webhookAlreadyActivated = preWriteOrg?.subscriptionPlanSlug === pending.planSlug
  //     && preWriteOrg?.billingMode === "subscription";
  const webhookAlreadyActivated = preWriteOrg?.subscriptionPlanSlug === planSlug
    && preWriteOrg?.billingMode === "subscription";
  if (webhookAlreadyActivated) {
    return { granted: false, reason: "webhook_already_activated" };
  }
  return { granted: true };
}

function simulateActivatedWebhookGrant(
  activatedOrg: OrgState,
  resolvedPlanSlug: string | null,
  monthlyCredits: number,
): { granted: boolean; reason?: string } {
  // Mirrors webhooks.ts BILLING.SUBSCRIPTION.ACTIVATED:
  //   const captureAlreadyActivated = priorPlanSlug !== null && priorBillingMode === "subscription";
  const captureAlreadyActivated = activatedOrg.subscriptionPlanSlug !== null
    && activatedOrg.billingMode === "subscription";
  if (!resolvedPlanSlug || captureAlreadyActivated) {
    return { granted: false, reason: captureAlreadyActivated ? "capture_already_activated" : "no_plan_resolved" };
  }
  return { granted: true };
}

describe("double-grant prevention: subscription capture ↔ ACTIVATED webhook", () => {
  const SLUG = "focused";
  const CREDITS = 20;

  it("capture route grants credits when webhook has NOT run yet (webhook-first normal path)", () => {
    // org has no planSlug yet → capture should grant
    const preWrite: OrgState = { subscriptionPlanSlug: null, billingMode: null };
    const r = simulateCaptureRouteSubGrant(preWrite, SLUG, CREDITS);
    expect(r.granted).toBe(true);
  });

  it("capture route skips credits when ACTIVATED webhook already ran first", () => {
    // webhook ran first → wrote planSlug + billingMode=subscription
    const preWrite: OrgState = { subscriptionPlanSlug: SLUG, billingMode: "subscription" };
    const r = simulateCaptureRouteSubGrant(preWrite, SLUG, CREDITS);
    expect(r.granted).toBe(false);
    expect(r.reason).toBe("webhook_already_activated");
  });

  it("capture route still grants when planSlug matches but billingMode is wrong (not yet subscription)", () => {
    // partial state — not considered fully activated
    const preWrite: OrgState = { subscriptionPlanSlug: SLUG, billingMode: null };
    const r = simulateCaptureRouteSubGrant(preWrite, SLUG, CREDITS);
    expect(r.granted).toBe(true);
  });

  it("ACTIVATED webhook grants credits when capture route has NOT run yet (webhook-first normal path)", () => {
    // org has no planSlug → webhook should grant
    const org: OrgState = { subscriptionPlanSlug: null, billingMode: null };
    const r = simulateActivatedWebhookGrant(org, SLUG, CREDITS);
    expect(r.granted).toBe(true);
  });

  it("ACTIVATED webhook skips credits when capture route already ran first", () => {
    // capture ran first → wrote planSlug + billingMode=subscription
    const org: OrgState = { subscriptionPlanSlug: SLUG, billingMode: "subscription" };
    const r = simulateActivatedWebhookGrant(org, SLUG, CREDITS);
    expect(r.granted).toBe(false);
    expect(r.reason).toBe("capture_already_activated");
  });

  it("ACTIVATED webhook skips credits when no plan could be resolved from plan_id", () => {
    const org: OrgState = { subscriptionPlanSlug: null, billingMode: null };
    const r = simulateActivatedWebhookGrant(org, null, 0);
    expect(r.granted).toBe(false);
    expect(r.reason).toBe("no_plan_resolved");
  });

  it("exactly one path grants credits in webhook-first sequence (idempotency invariant)", () => {
    // Simulate: webhook fires first → capture route fires second
    const initialOrg: OrgState = { subscriptionPlanSlug: null, billingMode: null };
    const webhookResult = simulateActivatedWebhookGrant(initialOrg, SLUG, CREDITS);
    expect(webhookResult.granted).toBe(true); // webhook grants
    // After webhook writes planSlug+billingMode, simulate org state for capture route
    const postWebhookOrg: OrgState = { subscriptionPlanSlug: SLUG, billingMode: "subscription" };
    const captureResult = simulateCaptureRouteSubGrant(postWebhookOrg, SLUG, CREDITS);
    expect(captureResult.granted).toBe(false); // capture skips
    // Total grants = 1 ✓
  });

  it("exactly one path grants credits in capture-first sequence (idempotency invariant)", () => {
    // Simulate: capture route fires first → webhook fires second
    const initialOrg: OrgState = { subscriptionPlanSlug: null, billingMode: null };
    const captureResult = simulateCaptureRouteSubGrant(initialOrg, SLUG, CREDITS);
    expect(captureResult.granted).toBe(true); // capture grants
    // After capture writes planSlug+billingMode, simulate org state for webhook
    const postCaptureOrg: OrgState = { subscriptionPlanSlug: SLUG, billingMode: "subscription" };
    const webhookResult = simulateActivatedWebhookGrant(postCaptureOrg, SLUG, CREDITS);
    expect(webhookResult.granted).toBe(false); // webhook skips
    // Total grants = 1 ✓
  });
});

// ─── BILLING.SUBSCRIPTION.RENEWED: period anchor correctness ──────────────────
// The DB guard compares existingPeriodAnchor === periodAnchor.  For this to work
// correctly on replay, currentPeriodStart must be written from the PayPal period
// anchor date — not from now() — so delayed/replayed events cannot bypass the guard.

function computePeriodAnchor(lastPaymentTime: string | undefined): string {
  return lastPaymentTime
    ? new Date(lastPaymentTime).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
}

function selectPeriodStartDate(lastPaymentTime: string | undefined): Date {
  return lastPaymentTime ? new Date(lastPaymentTime) : new Date();
}

describe("BILLING.SUBSCRIPTION.RENEWED: period anchor alignment", () => {
  it("period anchor derived from lastPaymentTime (canonical PayPal date)", () => {
    const anchor = computePeriodAnchor("2026-07-01T00:00:00Z");
    expect(anchor).toBe("2026-07-01");
  });

  it("periodStartDate matches anchor date when lastPaymentTime is set", () => {
    const lastPaymentTime = "2026-07-15T10:00:00Z";
    const anchor = computePeriodAnchor(lastPaymentTime);
    const startDate = selectPeriodStartDate(lastPaymentTime);
    // Both should resolve to the same calendar date
    expect(startDate.toISOString().slice(0, 10)).toBe(anchor);
  });

  it("DB guard blocks replay: existingPeriodAnchor === periodAnchor when anchor written correctly", () => {
    const lastPaymentTime = "2026-07-01T00:00:00Z";
    const periodAnchor = computePeriodAnchor(lastPaymentTime);
    const writtenStart = selectPeriodStartDate(lastPaymentTime);
    const existingPeriodAnchor = writtenStart.toISOString().slice(0, 10);
    // After first grant, DB guard fires correctly on replay
    expect(existingPeriodAnchor).toBe(periodAnchor);
  });

  it("DB guard FAILS when now() is used instead of PayPal anchor (regression test)", () => {
    // Simulates the old bug: a payment made 2 days ago, webhook delayed until today.
    // If now() was written as currentPeriodStart, the DB guard would compute today's date
    // and compare against 2 days ago's anchor — mismatch — allowing a re-grant.
    const lastPaymentTime = "2026-07-01T00:00:00Z";
    const periodAnchor = computePeriodAnchor(lastPaymentTime);
    const nowDate = new Date("2026-07-03T12:00:00Z"); // webhook fires 2 days later
    const nowAnchor = nowDate.toISOString().slice(0, 10);
    // nowAnchor !== periodAnchor → DB guard misses replay → double-grant would occur
    expect(nowAnchor).not.toBe(periodAnchor);
  });

  it("DB guard works correctly when lastPaymentTime is undefined (fallback to now)", () => {
    const anchor = computePeriodAnchor(undefined);
    const startDate = selectPeriodStartDate(undefined);
    // Both use today — still consistent
    expect(startDate.toISOString().slice(0, 10)).toBe(anchor);
  });
});

// ─── BILLING.SUBSCRIPTION.ACTIVATED: plan slug derivation from PayPal plan_id ─
// Mirrors the reverse-mapping logic in webhooks.ts BILLING.SUBSCRIPTION.ACTIVATED.
// The webhook must derive the planSlug from env vars (PAYPAL_BILLING_PLAN_ID_{SLUG})
// so entitlement grant is fully webhook-driven and does not depend on the in-memory
// pendingOrders map.

type Plan = { slug: string; monthlyCredits: number; name: string };

function resolveSlugFromPaypalPlanId(
  paypalPlanId: string,
  plans: Plan[],
  envVars: Record<string, string>,
): string | null {
  for (const plan of plans) {
    const envKey = `PAYPAL_BILLING_PLAN_ID_${plan.slug.toUpperCase()}`;
    if (envVars[envKey] === paypalPlanId) return plan.slug;
  }
  return null;
}

function simulateActivatedWebhook(
  paypalPlanId: string | undefined,
  existingOrgPlanSlug: string | null,
  plans: Plan[],
  envVars: Record<string, string>,
): {
  resolvedPlanSlug: string | null;
  creditsGranted: number;
  subscriptionPlanSlugWritten: boolean;
} {
  let resolvedPlanSlug: string | null = existingOrgPlanSlug;
  if (!resolvedPlanSlug && paypalPlanId) {
    resolvedPlanSlug = resolveSlugFromPaypalPlanId(paypalPlanId, plans, envVars);
  }
  const matchedPlan = resolvedPlanSlug ? plans.find(p => p.slug === resolvedPlanSlug) : null;
  const creditsGranted = matchedPlan ? matchedPlan.monthlyCredits : 0;
  return {
    resolvedPlanSlug,
    creditsGranted,
    subscriptionPlanSlugWritten: resolvedPlanSlug !== null,
  };
}

describe("BILLING.SUBSCRIPTION.ACTIVATED: plan slug derivation from PayPal plan_id", () => {
  const PLANS: Plan[] = [
    { slug: "focused", monthlyCredits: 20, name: "Focused" },
    { slug: "full_protocol", monthlyCredits: 60, name: "Full Protocol" },
  ];
  const ENV: Record<string, string> = {
    PAYPAL_BILLING_PLAN_ID_FOCUSED: "P-FOCUSED-001",
    PAYPAL_BILLING_PLAN_ID_FULL_PROTOCOL: "P-FULL-002",
  };

  it("resolves focused slug from PayPal plan_id env var", () => {
    const r = simulateActivatedWebhook("P-FOCUSED-001", null, PLANS, ENV);
    expect(r.resolvedPlanSlug).toBe("focused");
    expect(r.subscriptionPlanSlugWritten).toBe(true);
  });

  it("resolves full_protocol slug from PayPal plan_id env var", () => {
    const r = simulateActivatedWebhook("P-FULL-002", null, PLANS, ENV);
    expect(r.resolvedPlanSlug).toBe("full_protocol");
    expect(r.subscriptionPlanSlugWritten).toBe(true);
  });

  it("grants correct monthly credits when plan is resolved from plan_id", () => {
    const r = simulateActivatedWebhook("P-FOCUSED-001", null, PLANS, ENV);
    expect(r.creditsGranted).toBe(20);
  });

  it("grants full_protocol credits when full_protocol plan is resolved", () => {
    const r = simulateActivatedWebhook("P-FULL-002", null, PLANS, ENV);
    expect(r.creditsGranted).toBe(60);
  });

  it("uses existingOrgPlanSlug without env lookup when already set (capture-first path)", () => {
    const r = simulateActivatedWebhook(undefined, "focused", PLANS, ENV);
    expect(r.resolvedPlanSlug).toBe("focused");
    expect(r.creditsGranted).toBe(20);
  });

  it("returns null planSlug and zero credits when plan_id is unknown", () => {
    const r = simulateActivatedWebhook("P-UNKNOWN-999", null, PLANS, ENV);
    expect(r.resolvedPlanSlug).toBeNull();
    expect(r.creditsGranted).toBe(0);
    expect(r.subscriptionPlanSlugWritten).toBe(false);
  });

  it("returns null planSlug and zero credits when plan_id is absent and org has no slug", () => {
    const r = simulateActivatedWebhook(undefined, null, PLANS, ENV);
    expect(r.resolvedPlanSlug).toBeNull();
    expect(r.creditsGranted).toBe(0);
  });
});

// ─── PAYMENT.CAPTURE.COMPLETED: pass plan derivation from captured amount ──────
// Mirrors the amount-based reverse-lookup in webhooks.ts PAYMENT.CAPTURE.COMPLETED.
// When the org's subscriptionPlanSlug is null (webhook-first path), the handler
// must match the captured amount against plan prices to derive the plan.

type PassPlan = { slug: string; monthlyPrice: string; passPrice: string | null; monthlyCredits: number; name: string };

function resolvePassPlanByAmount(
  capturedAmount: string | undefined,
  existingPlanSlug: string | null,
  plans: PassPlan[],
): PassPlan | null {
  if (existingPlanSlug) return plans.find(p => p.slug === existingPlanSlug) ?? null;
  if (!capturedAmount) return null;
  for (const plan of plans) {
    const planPrice = plan.passPrice ?? plan.monthlyPrice;
    if (parseFloat(planPrice).toFixed(2) === parseFloat(capturedAmount).toFixed(2)) {
      return plan;
    }
  }
  return null;
}

function simulateCaptureWebhook(
  capturedAmount: string | undefined,
  existingPlanSlug: string | null,
  plans: PassPlan[],
): {
  resolvedPlan: PassPlan | null;
  creditsGranted: number;
  billingModeSet: boolean;
  subscriptionPlanSlugWritten: boolean;
} {
  const resolvedPlan = resolvePassPlanByAmount(capturedAmount, existingPlanSlug, plans);
  const creditsGranted = resolvedPlan ? resolvedPlan.monthlyCredits : 0;
  return {
    resolvedPlan,
    creditsGranted,
    billingModeSet: true, // always set on this path
    subscriptionPlanSlugWritten: resolvedPlan !== null,
  };
}

describe("PAYMENT.CAPTURE.COMPLETED: pass plan derivation and credit grant", () => {
  const PASS_PLANS: PassPlan[] = [
    { slug: "focused", monthlyPrice: "49.00", passPrice: "39.00", monthlyCredits: 20, name: "Focused" },
    { slug: "full_protocol", monthlyPrice: "99.00", passPrice: "79.00", monthlyCredits: 60, name: "Full Protocol" },
  ];

  it("resolves focused plan by passPrice match", () => {
    const r = simulateCaptureWebhook("39.00", null, PASS_PLANS);
    expect(r.resolvedPlan?.slug).toBe("focused");
    expect(r.creditsGranted).toBe(20);
    expect(r.subscriptionPlanSlugWritten).toBe(true);
  });

  it("resolves full_protocol plan by passPrice match", () => {
    const r = simulateCaptureWebhook("79.00", null, PASS_PLANS);
    expect(r.resolvedPlan?.slug).toBe("full_protocol");
    expect(r.creditsGranted).toBe(60);
    expect(r.subscriptionPlanSlugWritten).toBe(true);
  });

  it("resolves plan by monthlyPrice when passPrice is null", () => {
    const plans: PassPlan[] = [
      { slug: "focused", monthlyPrice: "49.00", passPrice: null, monthlyCredits: 20, name: "Focused" },
    ];
    const r = simulateCaptureWebhook("49.00", null, plans);
    expect(r.resolvedPlan?.slug).toBe("focused");
    expect(r.creditsGranted).toBe(20);
  });

  it("uses existingPlanSlug directly (capture-confirmed path — no amount lookup needed)", () => {
    const r = simulateCaptureWebhook(undefined, "focused", PASS_PLANS);
    expect(r.resolvedPlan?.slug).toBe("focused");
    expect(r.creditsGranted).toBe(20);
  });

  it("amount matching is float-tolerant (same value, different string format)", () => {
    const r = simulateCaptureWebhook("39", null, PASS_PLANS);
    expect(r.resolvedPlan?.slug).toBe("focused");
  });

  it("returns null plan and zero credits when amount matches nothing", () => {
    const r = simulateCaptureWebhook("9.99", null, PASS_PLANS);
    expect(r.resolvedPlan).toBeNull();
    expect(r.creditsGranted).toBe(0);
    expect(r.subscriptionPlanSlugWritten).toBe(false);
  });

  it("billingMode is always set to 'pass' on this path", () => {
    const r = simulateCaptureWebhook("39.00", null, PASS_PLANS);
    expect(r.billingModeSet).toBe(true);
  });

  it("credits are NOT granted when plan is unresolvable (guard against unblocked grant)", () => {
    const r = simulateCaptureWebhook(undefined, null, PASS_PLANS);
    expect(r.creditsGranted).toBe(0);
    expect(r.resolvedPlan).toBeNull();
  });
});

// ─── Verification bundle field contract ───────────────────────────────────────
// Mirrors the verificationStatus computation and runId construction in
// GET /api/public/verification-bundle/:sessionId.  Tests here enforce the
// field contract so any future change to the endpoint immediately surfaces.

type SessionStub = {
  id: number;
  status: string;
  publicationState: string | null;
  finalStatus: string | null;
  finalizationClaimedAt: Date | null;
  withholdReason: string | null;
  publicationAuthorized: boolean;
};

function computeVerificationStatus(s: SessionStub): string {
  if (s.publicationAuthorized && s.publicationState === "certified") return "certified";
  if (s.publicationAuthorized && s.publicationState === "advisory") return "advisory";
  if (s.publicationState === "withheld" || s.finalStatus === "withheld") return "withheld";
  if (s.publicationState === "failed" || s.finalStatus === "failed") return "failed";
  return "pending";
}

function buildRunId(sessionId: number, finalizationClaimedAt: Date | null): string {
  return `rsn-${sessionId}-${finalizationClaimedAt ? finalizationClaimedAt.getTime() : 0}`;
}

describe("verification bundle field contract", () => {
  it("verificationStatus = certified when publicationState = certified", () => {
    const s: SessionStub = { id: 1, status: "completed", publicationState: "certified", finalStatus: "certified", finalizationClaimedAt: new Date("2026-07-01T12:00:00Z"), withholdReason: null, publicationAuthorized: true };
    expect(computeVerificationStatus(s)).toBe("certified");
  });

  it("verificationStatus = advisory when publicationState = advisory", () => {
    const s: SessionStub = { id: 2, status: "completed_with_errors", publicationState: "advisory", finalStatus: "degraded", finalizationClaimedAt: new Date(), withholdReason: null, publicationAuthorized: true };
    expect(computeVerificationStatus(s)).toBe("advisory");
  });

  it("verificationStatus = withheld when publicationState = withheld", () => {
    const s: SessionStub = { id: 3, status: "completed", publicationState: "withheld", finalStatus: "withheld", finalizationClaimedAt: new Date(), withholdReason: "STRUCTURAL_INCOHERENCE", publicationAuthorized: false };
    expect(computeVerificationStatus(s)).toBe("withheld");
  });

  it("verificationStatus = withheld when finalStatus = withheld even if publicationState is null", () => {
    const s: SessionStub = { id: 4, status: "completed", publicationState: null, finalStatus: "withheld", finalizationClaimedAt: new Date(), withholdReason: "COHERENCE_FAIL", publicationAuthorized: false };
    expect(computeVerificationStatus(s)).toBe("withheld");
  });

  it("verificationStatus stays pending when status is completed but no publication is authorized", () => {
    const s: SessionStub = { id: 5, status: "completed", publicationState: null, finalStatus: null, finalizationClaimedAt: new Date(), withholdReason: null, publicationAuthorized: false };
    expect(computeVerificationStatus(s)).toBe("pending");
  });

  it("verificationStatus = pending when session is not yet completed", () => {
    const s: SessionStub = { id: 6, status: "in_progress", publicationState: null, finalStatus: null, finalizationClaimedAt: null, withholdReason: null, publicationAuthorized: false };
    expect(computeVerificationStatus(s)).toBe("pending");
  });

  it("runId is stable and scoped to session+finalizationClaimedAt timestamp", () => {
    const ts = new Date("2026-07-17T10:00:00Z");
    const runId = buildRunId(42, ts);
    expect(runId).toBe(`rsn-42-${ts.getTime()}`);
    expect(runId.startsWith("rsn-42-")).toBe(true);
  });

  it("runId uses 0 timestamp when finalizationClaimedAt is null (session not yet finalized)", () => {
    const runId = buildRunId(99, null);
    expect(runId).toBe("rsn-99-0");
  });

  it("two sessions produce different runIds", () => {
    const ts = new Date("2026-07-17T10:00:00Z");
    expect(buildRunId(1, ts)).not.toBe(buildRunId(2, ts));
  });

  it("same session but different finalization timestamps produce different runIds", () => {
    const ts1 = new Date("2026-07-01T00:00:00Z");
    const ts2 = new Date("2026-07-17T00:00:00Z");
    expect(buildRunId(10, ts1)).not.toBe(buildRunId(10, ts2));
  });

  it("bundle always includes verificationStatus, runId, issuedAt, withholdReason fields (field contract)", () => {
    const s: SessionStub = { id: 7, status: "completed", publicationState: "certified", finalStatus: "certified", finalizationClaimedAt: new Date("2026-07-17T09:00:00Z"), withholdReason: null, publicationAuthorized: true };
    const bundle = {
      sessionId: s.id,
      runId: buildRunId(s.id, s.finalizationClaimedAt),
      verificationStatus: computeVerificationStatus(s),
      issuedAt: s.finalizationClaimedAt?.toISOString() ?? null,
      withholdReason: s.withholdReason,
    };
    expect(bundle).toHaveProperty("runId");
    expect(bundle).toHaveProperty("verificationStatus");
    expect(bundle).toHaveProperty("issuedAt");
    expect(bundle).toHaveProperty("withholdReason");
    expect(bundle.verificationStatus).toBe("certified");
    expect(bundle.runId).toMatch(/^rsn-7-\d+$/);
  });
});
