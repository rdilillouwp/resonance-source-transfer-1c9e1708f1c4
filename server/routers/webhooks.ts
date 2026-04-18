import { Router } from "express";
import { storage } from "../storage";
import { verifyWebhookSignature } from "../lib/paypal-service";
import { logRoute, logRouteError } from "../lib/logging/route-logger";

export const webhooksRouter: Router = Router();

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

    const resource = event.resource || {};

    switch (eventType) {
      case "BILLING.SUBSCRIPTION.ACTIVATED": {
        const payerId = resource.subscriber?.payer_id;
        if (payerId) {
          const customer = await storage.getPaypalCustomerByPayerId(payerId);
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, {
              paypalSubscriptionId: resource.id,
              status: "active",
            });
            logRoute("info", "Subscription activated", { worker: "paypal-webhook", payerId });
          }
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.CANCELLED": {
        const subId = resource.id;
        const customers = await storage.listPaypalCustomers();
        const customer = customers.find((c) => c.paypalSubscriptionId === subId);
        if (customer) {
          await storage.updatePaypalCustomer(customer.id, { status: "cancelled" });
          logRoute("info", "Subscription cancelled", { worker: "paypal-webhook", subId });
        }
        break;
      }
      case "BILLING.SUBSCRIPTION.SUSPENDED": {
        const subId = resource.id;
        const customers = await storage.listPaypalCustomers();
        const customer = customers.find((c) => c.paypalSubscriptionId === subId);
        if (customer) {
          await storage.updatePaypalCustomer(customer.id, { status: "suspended" });
          logRoute("info", "Subscription suspended", { worker: "paypal-webhook", subId });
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
