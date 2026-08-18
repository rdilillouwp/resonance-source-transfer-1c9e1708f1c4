import { Router } from "express";
import { createHash } from "node:crypto";
import { storage } from "../storage";
import { verifyWebhookSignature } from "../lib/paypal-service";
import { logRoute, logRouteError } from "../lib/logging/route-logger";
import {
  PAID_BILLING_SETTLEMENT_ENABLED,
  isPaidActivationWebhookEvent,
} from "../lib/billing-release-policy";

export const webhooksRouter: Router = Router();

// Subscription-period idempotency guard for renewal credit grants.
// Key format: "{paypalSubscriptionId}:{ISO-date-of-period-start}"
// Prevents double-grant when PayPal replays BILLING.SUBSCRIPTION.RENEWED for the
// same billing cycle (e.g. delayed delivery + retry).  In-memory only — server
// restart clears it, which is acceptable: a fresh server can cross-check the DB
// currentPeriodStart before granting credits (the DB update below prevents re-grant
// on restart because currentPeriodStart is updated atomically with the credit grant).
const grantedRenewalPeriods = new Set<string>();

webhooksRouter.post("/v1/webhooks/paypal", async (req, res) => {
  try {
    const rawBody = (req as Express.Request & { rawBody?: string | Buffer }).rawBody;
    if (!rawBody) {
      return res.status(400).json({ message: "Missing raw body" });
    }

    const headers: Record<string, string> = {};
    for (const key of [
      "paypal-auth-algo",
      "paypal-cert-url",
      "paypal-transmission-id",
      "paypal-transmission-sig",
      "paypal-transmission-time",
    ]) {
      const val = req.headers[key];
      if (typeof val === "string") headers[key] = val;
    }

    const bodyStr = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    const verified = await verifyWebhookSignature(headers, bodyStr);
    if (!verified) {
      await storage.createAuditLog({
        sessionId: null,
        action: "webhook_signature_mismatch",
        details: {
          transmissionId: headers["paypal-transmission-id"] || "unknown",
          context: "PayPal webhook signature verification failed",
          timestamp: new Date().toISOString(),
        },
      });
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    const event = JSON.parse(bodyStr);
    const eventId = event.id as string;
    const eventType = event.event_type as string;

    const { row: webhookRecord, isNew } = await storage.upsertPaypalWebhookEvent({
      eventId,
      eventType,
      processed: false,
    });

    if (!isNew && webhookRecord.processed) {
      logRoute("info", "Event already processed — skipping", { worker: "paypal-webhook", eventId });
      return res.json({ received: true, deduplicated: true });
    }
    if (!isNew) {
      logRoute("info", "Retrying unprocessed event", { worker: "paypal-webhook", eventId });
    }

    if (!PAID_BILLING_SETTLEMENT_ENABLED && isPaidActivationWebhookEvent(eventType)) {
      const resource = event.resource || {};
      await storage.createAuditLog({
        sessionId: null,
        action: "paid_billing_activation_quarantined",
        details: {
          eventId,
          eventType,
          resourceId: typeof resource.id === "string" ? resource.id : null,
          billingAgreementId: typeof resource.billing_agreement_id === "string"
            ? resource.billing_agreement_id
            : null,
          payloadSha256: createHash("sha256").update(bodyStr, "utf8").digest("hex"),
          reason: "exact_durable_payment_settlement_disabled",
          manualReconciliationRequired: true,
          timestamp: new Date().toISOString(),
        },
      });
      // Keep the verified webhook row unprocessed. Marking it processed would
      // falsely claim fulfillment and permanently discard retry authority for
      // a payment that may already have completed at PayPal. The durable event
      // id/type plus provider resource id and payload hash above give operators
      // a manual-reconciliation handle without granting any entitlement.
      return res.status(202).json({
        received: true,
        activation: "quarantined",
        manualReconciliationRequired: true,
      });
    }

    const resource = event.resource || {};

    switch (eventType) {
      case "BILLING.SUBSCRIPTION.ACTIVATED": {
        const activatedSubId = resource.id as string | undefined;
        const payerId = resource.subscriber?.payer_id;
        // Update paypalCustomers (legacy path)
        if (payerId) {
          const customer = await storage.getPaypalCustomerByPayerId(payerId);
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, {
              paypalSubscriptionId: activatedSubId,
              status: "active",
            });
          }
        }
        // Update organizations billing state (primary path)
        if (activatedSubId) {
          const orgs = await storage.listOrganizations();
          const activatedOrg = orgs.find(o => o.paypalSubscriptionId === activatedSubId);
          if (activatedOrg) {
            // Derive planSlug from PayPal plan_id in the webhook resource by reverse-mapping
            // the env vars PAYPAL_BILLING_PLAN_ID_{SLUG}.  This makes entitlement grant
            // fully webhook-driven — it does not depend on the in-memory pendingOrders map.
            const paypalPlanId = resource.plan_id as string | undefined;
            let resolvedPlanSlug: string | null = activatedOrg.subscriptionPlanSlug;
            if (!resolvedPlanSlug && paypalPlanId) {
              const allPlans = await storage.listSubscriptionPlans();
              for (const candidatePlan of allPlans) {
                const envKey = `PAYPAL_BILLING_PLAN_ID_${candidatePlan.slug.toUpperCase()}`;
                if (process.env[envKey] === paypalPlanId) {
                  resolvedPlanSlug = candidatePlan.slug;
                  break;
                }
              }
            }
            // Idempotency guard: creditsGrantedAt is set atomically by whichever path
            // (capture route or this webhook) grants credits first.  If it is already
            // set AND the subscription period is still active, the credit was already
            // granted — do not grant again.
            // If the prior subscription period has ended (expired/cancelled without the
            // clearing webhook being received), any existing creditsGrantedAt is stale
            // for this new activation and must not block the grant cycle.
            const subCurrentlyActive = activatedOrg.billingMode === "subscription"
              && (activatedOrg.currentPeriodEnd == null || activatedOrg.currentPeriodEnd > new Date());
            const creditsAlreadyGranted = !!activatedOrg.creditsGrantedAt && subCurrentlyActive;
            const priorPlanSlug = activatedOrg.subscriptionPlanSlug;
            const priorBillingMode = activatedOrg.billingMode;
            const captureAlreadyActivated = priorPlanSlug !== null && priorBillingMode === "subscription" && subCurrentlyActive;
            await storage.updateOrganizationSubscription(activatedOrg.id, {
              billingMode: "subscription",
              currentPeriodStart: new Date(),
              currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000),
              termsAcceptedAt: activatedOrg.termsAcceptedAt ?? new Date(),
              ...(resolvedPlanSlug ? { subscriptionPlanSlug: resolvedPlanSlug } : {}),
            });
            // Grant initial monthly credits only when this webhook is the first activator.
            if (resolvedPlanSlug && !creditsAlreadyGranted && !captureAlreadyActivated) {
              const plan = await storage.getSubscriptionPlanBySlug(resolvedPlanSlug);
              if (plan && plan.monthlyCredits > 0) {
                await storage.addCredits(activatedOrg.id, String(plan.monthlyCredits), `Subscription activated: ${plan.name}`);
                await storage.updateOrganizationSubscription(activatedOrg.id, { creditsGrantedAt: new Date() });
              }
            } else if (creditsAlreadyGranted || captureAlreadyActivated) {
              logRoute("info", "Subscription credits already granted — skipping duplicate grant", { worker: "paypal-webhook", activatedSubId, orgId: activatedOrg.id, creditsGrantedAt: activatedOrg.creditsGrantedAt ?? null });
            }
            await storage.createAuditLog({
              sessionId: null,
              action: "subscription_activated",
              details: {
                orgId: activatedOrg.id,
                subscriptionId: activatedSubId,
                planSlug: resolvedPlanSlug ?? "unknown",
                creditsGranted: resolvedPlanSlug ? "yes" : "no_plan_resolved",
                context: "BILLING.SUBSCRIPTION.ACTIVATED",
                timestamp: new Date().toISOString(),
              },
            });
            logRoute("info", "Subscription activated — org entitlement updated", { worker: "paypal-webhook", activatedSubId, orgId: activatedOrg.id, planSlug: resolvedPlanSlug ?? "unknown" });
          } else {
            logRoute("warn", "BILLING.SUBSCRIPTION.ACTIVATED: no matching org found", { worker: "paypal-webhook", activatedSubId });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.CANCELLED": {
        const subId = resource.id as string | undefined;
        // Update paypalCustomers (legacy path)
        const customers = await storage.listPaypalCustomers();
        const customer = customers.find((c) => c.paypalSubscriptionId === subId);
        if (customer) {
          await storage.updatePaypalCustomer(customer.id, { status: "cancelled" });
        }
        // Revoke org entitlement
        if (subId) {
          const orgs = await storage.listOrganizations();
          const cancelledOrg = orgs.find(o => o.paypalSubscriptionId === subId);
          if (cancelledOrg) {
            await storage.updateOrganizationSubscription(cancelledOrg.id, {
              subscriptionPlanSlug: null,
              paypalSubscriptionId: null,
              billingMode: null,
              creditsGrantedAt: null,
            });
            await storage.createAuditLog({
              sessionId: null,
              action: "subscription_cancelled",
              details: { orgId: cancelledOrg.id, subscriptionId: subId, context: "PayPal subscription cancelled", timestamp: new Date().toISOString() },
            });
            logRoute("warn", "Subscription cancelled — org entitlement revoked", { worker: "paypal-webhook", subId, orgId: cancelledOrg.id });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.SUSPENDED": {
        const subId = resource.id as string | undefined;
        // Update paypalCustomers (legacy path)
        const allCustomers = await storage.listPaypalCustomers();
        const suspendedCustomer = allCustomers.find((c) => c.paypalSubscriptionId === subId);
        if (suspendedCustomer) {
          await storage.updatePaypalCustomer(suspendedCustomer.id, { status: "suspended" });
        }
        // Revoke org entitlement on suspension
        if (subId) {
          const orgs = await storage.listOrganizations();
          const suspendedOrg = orgs.find(o => o.paypalSubscriptionId === subId);
          if (suspendedOrg) {
            await storage.updateOrganizationSubscription(suspendedOrg.id, {
              subscriptionPlanSlug: null,
              paypalSubscriptionId: null,
              billingMode: null,
              creditsGrantedAt: null,
            });
            await storage.createAuditLog({
              sessionId: null,
              action: "subscription_suspended",
              details: { orgId: suspendedOrg.id, subscriptionId: subId, context: "PayPal subscription suspended", timestamp: new Date().toISOString() },
            });
            logRoute("warn", "Subscription suspended — org entitlement revoked", { worker: "paypal-webhook", subId, orgId: suspendedOrg.id });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.RENEWED": {
        const renewedSubId = resource.id as string | undefined;
        if (renewedSubId) {
          // Build a period-scoped idempotency key so replayed renewal events for
          // the same billing cycle cannot double-grant credits.
          // PayPal's resource.billing_info?.last_payment?.time is the canonical period anchor;
          // fall back to today's UTC date so the key is always deterministic.
          const billingInfo = (resource as Record<string, unknown>).billing_info as Record<string, unknown> | undefined;
          const lastPaymentTime = (billingInfo?.last_payment as Record<string, unknown> | undefined)?.time as string | undefined;
          const periodAnchor = lastPaymentTime
            ? new Date(lastPaymentTime).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10);
          const renewalKey = `${renewedSubId}:${periodAnchor}`;
          if (grantedRenewalPeriods.has(renewalKey)) {
            logRoute("warn", "BILLING.SUBSCRIPTION.RENEWED: duplicate renewal event skipped (idempotency)", {
              worker: "paypal-webhook",
              renewedSubId,
              renewalKey,
            });
            break;
          }
          const orgs = await storage.listOrganizations();
          const renewedOrg = orgs.find(o => o.paypalSubscriptionId === renewedSubId);
          if (renewedOrg) {
            const nowDate = new Date();
            const nextPeriodEnd = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
            // DB-level guard: if currentPeriodStart already matches this period anchor,
            // the credit was already granted (e.g. after a server restart cleared the
            // in-memory Set).  Skip without re-granting.
            const existingPeriodStart = renewedOrg.currentPeriodStart;
            const existingPeriodAnchor = existingPeriodStart
              ? new Date(existingPeriodStart).toISOString().slice(0, 10)
              : null;
            if (existingPeriodAnchor === periodAnchor) {
              logRoute("warn", "BILLING.SUBSCRIPTION.RENEWED: period already recorded in DB, skipping credit grant", {
                worker: "paypal-webhook",
                renewedSubId,
                renewalKey,
                orgId: renewedOrg.id,
              });
              grantedRenewalPeriods.add(renewalKey);
              break;
            }
            // Mark as processing before the async DB writes to guard concurrent replays.
            grantedRenewalPeriods.add(renewalKey);
            // Write currentPeriodStart using the PayPal period anchor (not now()) so the DB
            // guard comparison — existingPeriodAnchor === periodAnchor — is stable on replay.
            const periodStartDate = lastPaymentTime ? new Date(lastPaymentTime) : new Date();
            await storage.updateOrganizationSubscription(renewedOrg.id, {
              currentPeriodStart: periodStartDate,
              currentPeriodEnd: nextPeriodEnd,
              monthlyCreditsUsed: 0,
            });
            const plan = renewedOrg.subscriptionPlanSlug
              ? await storage.getSubscriptionPlanBySlug(renewedOrg.subscriptionPlanSlug)
              : null;
            if (plan) {
              await storage.addCredits(renewedOrg.id, String(plan.monthlyCredits), `Subscription renewed: ${plan.name}`);
            }
            logRoute("info", "Subscription renewed — credits reset", {
              worker: "paypal-webhook",
              renewedSubId,
              orgId: renewedOrg.id,
              renewalKey,
            });
          } else {
            logRoute("warn", "BILLING.SUBSCRIPTION.RENEWED: no matching org", { worker: "paypal-webhook", renewedSubId });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.EXPIRED": {
        const expiredSubId = resource.id as string | undefined;
        if (expiredSubId) {
          const orgs = await storage.listOrganizations();
          const expiredOrg = orgs.find(o => o.paypalSubscriptionId === expiredSubId);
          if (expiredOrg) {
            await storage.updateOrganizationSubscription(expiredOrg.id, {
              subscriptionPlanSlug: null,
              paypalSubscriptionId: null,
              billingMode: null,
              creditsGrantedAt: null,
            });
            await storage.createAuditLog({
              sessionId: null,
              action: "subscription_expired",
              details: {
                orgId: expiredOrg.id,
                subscriptionId: expiredSubId,
                context: "PayPal subscription expired",
                timestamp: new Date().toISOString(),
              },
            });
            logRoute("warn", "Subscription expired — access revoked", { worker: "paypal-webhook", expiredSubId, orgId: expiredOrg.id });
          } else {
            logRoute("warn", "BILLING.SUBSCRIPTION.EXPIRED: no matching org", { worker: "paypal-webhook", expiredSubId });
          }
        }
        break;
      }
      case "PAYMENT.CAPTURE.COMPLETED": {
        const captureId = resource.id as string | undefined;
        const captureOrderId = resource.supplementary_data?.related_ids?.order_id as string | undefined;
        logRoute("info", "Payment capture completed", { worker: "paypal-webhook", captureId, captureOrderId });
        // Idempotent pass activation via webhook: if this capture belongs to a pass order,
        // ensure billing_mode=pass and pass_expires_at are set on the org.
        if (captureOrderId) {
          const orgs = await storage.listOrganizations();
          const passOrg = orgs.find(o => o.paypalOrderId === captureOrderId);
          if (passOrg) {
            // Idempotency guard: creditsGrantedAt is set atomically by whichever path
            // (capture route or this webhook) grants credits first. If it is already
            // set AND the pass is still active, the credit was already granted — do not
            // grant again.
            // Natural pass expiry has no PayPal webhook to clear creditsGrantedAt, so
            // the stamp from a prior expired pass must not block the grant for a new
            // purchase. Scope the guard to the current billing period only.
            const passCurrentlyActive = passOrg.billingMode === "pass"
              && passOrg.passExpiresAt != null
              && passOrg.passExpiresAt > new Date();
            const passCreditsAlreadyGranted = !!passOrg.creditsGrantedAt && passCurrentlyActive;
            const captureAlreadyActivatedPass = passCurrentlyActive;
            // At subscribe-time, subscriptionPlanSlug is written to the org alongside
            // paypalOrderId — so we have a durable, unambiguous plan reference here.
            // No amount-based inference is needed (or performed).
            const resolvedPassPlan = passOrg.subscriptionPlanSlug
              ? await storage.getSubscriptionPlanBySlug(passOrg.subscriptionPlanSlug)
              : null;
            if (!captureAlreadyActivatedPass) {
              await storage.updateOrganizationSubscription(passOrg.id, {
                billingMode: "pass",
                // Always write a fresh 30-day expiry here.  This block only runs when the
                // pass is not currently active (captureAlreadyActivatedPass=false), so there
                // is no valid prior passExpiresAt to preserve.  Using `passOrg.passExpiresAt
                // ?? …` would incorrectly preserve a stale expired timestamp, leaving the
                // pass "still expired" and causing the capture route (running after this
                // webhook) to see passCurrentlyActive=false and re-grant credits.
                passExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
                currentPeriodStart: new Date(),
                termsAcceptedAt: passOrg.termsAcceptedAt ?? new Date(),
                ...(resolvedPassPlan ? { subscriptionPlanSlug: resolvedPassPlan.slug } : {}),
              });
            }
            // Grant pass credits only when this webhook is the first activator.
            if (resolvedPassPlan && resolvedPassPlan.monthlyCredits > 0 && !passCreditsAlreadyGranted && !captureAlreadyActivatedPass) {
              await storage.addCredits(passOrg.id, String(resolvedPassPlan.monthlyCredits), `30-day pass activated via webhook: ${resolvedPassPlan.name}`);
              await storage.updateOrganizationSubscription(passOrg.id, { creditsGrantedAt: new Date() });
            } else if (passCreditsAlreadyGranted || captureAlreadyActivatedPass) {
              logRoute("info", "Pass credits already granted — skipping duplicate grant", { worker: "paypal-webhook", captureOrderId, orgId: passOrg.id, creditsGrantedAt: passOrg.creditsGrantedAt ?? null });
            }
            await storage.createAuditLog({
              sessionId: null,
              action: "pass_activated_via_webhook",
              details: {
                orgId: passOrg.id,
                orderId: captureOrderId,
                captureId,
                planSlug: resolvedPassPlan?.slug ?? "unknown",
                creditsGranted: resolvedPassPlan && !passCreditsAlreadyGranted && !captureAlreadyActivatedPass ? resolvedPassPlan.monthlyCredits : 0,
                context: "PAYMENT.CAPTURE.COMPLETED idempotent pass activation",
                timestamp: new Date().toISOString(),
              },
            });
            logRoute("info", "Pass billing mode confirmed via webhook", { worker: "paypal-webhook", captureOrderId, orgId: passOrg.id, planSlug: resolvedPassPlan?.slug ?? "unknown" });
          }
        }
        break;
      }
      case "PAYMENT.SALE.COMPLETED": {
        const billingAgreementIdSale = resource.billing_agreement_id;
        if (billingAgreementIdSale) {
          const customers = await storage.listPaypalCustomers();
          const customer = customers.find(
            (c) => c.paypalSubscriptionId === billingAgreementIdSale,
          );
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, { status: "active" });
            logRoute("info", "Payment completed", {
              worker: "paypal-webhook",
              billingAgreementId: billingAgreementIdSale,
              amount: resource.amount?.total ?? null,
              currency: resource.amount?.currency ?? null,
            });
          } else {
            logRoute("warn", "Payment completed but no matching customer", {
              worker: "paypal-webhook",
              billingAgreementId: billingAgreementIdSale,
            });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.PAYMENT.FAILED": {
        const subId = resource.id;
        if (subId) {
          const customers = await storage.listPaypalCustomers();
          const customer = customers.find((c) => c.paypalSubscriptionId === subId);
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, { status: "payment_failed" });
            logRoute("warn", "Subscription payment failed", { worker: "paypal-webhook", subId });
          }
        }
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_webhook_failure",
          details: {
            eventId,
            eventType,
            subscriptionId: subId || null,
            context: "PayPal subscription payment failed",
            timestamp: new Date().toISOString(),
          },
        });
        break;
      }
      case "PAYMENT.SALE.DENIED": {
        const billingAgreementId = resource.billing_agreement_id;
        if (billingAgreementId) {
          const customers = await storage.listPaypalCustomers();
          const customer = customers.find(
            (c) => c.paypalSubscriptionId === billingAgreementId,
          );
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, { status: "payment_failed" });
            logRoute("warn", "Payment denied", { worker: "paypal-webhook", billingAgreementId });
          }
        }
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_webhook_failure",
          details: {
            eventId,
            eventType,
            billingAgreementId: billingAgreementId || null,
            amount: resource.amount?.total || null,
            currency: resource.amount?.currency || null,
            context: "PayPal payment sale denied",
            timestamp: new Date().toISOString(),
          },
        });
        break;
      }
      default:
        logRoute("info", "Unhandled event type", { worker: "paypal-webhook", eventType });
    }

    await storage.markPaypalWebhookEventProcessed(eventId);
    return res.json({ received: true });
  } catch (err) {
    logRouteError(req, err, "paypal-webhook");
    return res.status(500).json({ message: "Webhook processing failed" });
  }
});
