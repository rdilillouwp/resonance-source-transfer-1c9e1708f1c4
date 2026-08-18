/**
 * Paid subscription/pass/credit-pack settlement is fail-closed for this
 * release. Existing flows do not yet have one durable, provider-idempotent
 * payment-to-ledger receipt, so they may not create/capture payments or grant
 * paid credits until that authority is implemented.
 */
export const PAID_BILLING_SETTLEMENT_ENABLED = false as const;
export const PAID_BILLING_DISABLED_CODE = "PAID_BILLING_SETTLEMENT_DISABLED" as const;

const PAID_ACTIVATION_WEBHOOK_EVENTS = new Set([
  "BILLING.SUBSCRIPTION.ACTIVATED",
  "BILLING.SUBSCRIPTION.RENEWED",
  "PAYMENT.CAPTURE.COMPLETED",
  "PAYMENT.SALE.COMPLETED",
]);

export function isPaidActivationWebhookEvent(eventType: string): boolean {
  return PAID_ACTIVATION_WEBHOOK_EVENTS.has(eventType);
}
