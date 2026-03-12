import Stripe from "stripe";

const METER_NAMES: Record<string, string> = {
  lite: "resonance_parse_lite",
  standard: "resonance_parse_standard",
  full: "resonance_parse_full",
  verify: "resonance_parse_verify",
};

let stripeClient: Stripe | null = null;

export function getStripe(): Stripe | null {
  if (stripeClient) return stripeClient;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  stripeClient = new Stripe(key, { apiVersion: "2025-04-30.basil" as any });
  return stripeClient;
}

export function isStripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function getMeterName(tier: string): string {
  return METER_NAMES[tier] || `resonance_parse_${tier}`;
}

export function getAllMeterNames(): Record<string, string> {
  return { ...METER_NAMES };
}

export async function createOrRetrieveCustomer(
  email: string,
  name?: string,
  metadata?: Record<string, string>
): Promise<Stripe.Customer | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const existing = await stripe.customers.list({ email, limit: 1 });
  if (existing.data.length > 0) return existing.data[0];

  return await stripe.customers.create({
    email,
    name,
    metadata,
  });
}

export async function emitMeterEvent(
  stripeCustomerId: string,
  tier: string,
  runId: string,
  value: number = 1
): Promise<boolean> {
  const stripe = getStripe();
  if (!stripe) {
    console.log("[stripe] Stripe not configured — skipping meter event");
    return false;
  }

  const meterName = getMeterName(tier);

  try {
    await (stripe as any).v2.billing.meterEvents.create({
      event_name: meterName,
      payload: {
        stripe_customer_id: stripeCustomerId,
        value: String(value),
      },
      identifier: runId,
    });
    console.log(`[stripe] Meter event emitted: ${meterName} for customer ${stripeCustomerId} (run: ${runId})`);
    return true;
  } catch (err: any) {
    if (err.code === "resource_already_exists") {
      console.log(`[stripe] Meter event already exists for run ${runId} — dedup OK`);
      return true;
    }
    console.error(`[stripe] Failed to emit meter event:`, err.message);
    return false;
  }
}

export async function verifyWebhookSignature(
  payload: Buffer | string,
  signature: string
): Promise<Stripe.Event | null> {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) return null;

  try {
    return stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch (err: any) {
    console.error("[stripe] Webhook signature verification failed:", err.message);
    return null;
  }
}

export async function verifyMetersExist(): Promise<void> {
  const stripe = getStripe();
  if (!stripe) {
    console.log("[stripe] STRIPE_SECRET_KEY not configured — Stripe billing disabled. Using internal credits only.");
    return;
  }

  console.log("[stripe] Verifying Stripe meters exist...");
  const meterNames = getAllMeterNames();

  try {
    const meters = await (stripe as any).billing.meters.list({ limit: 100 });
    const existingNames = new Set(meters.data.map((m: any) => m.event_name));

    for (const [tier, meterName] of Object.entries(meterNames)) {
      if (existingNames.has(meterName)) {
        console.log(`[stripe]   ✓ Meter "${meterName}" (${tier}) exists`);
      } else {
        console.warn(`[stripe]   ✗ Meter "${meterName}" (${tier}) NOT FOUND — create it in the Stripe Dashboard`);
      }
    }
  } catch (err: any) {
    console.error("[stripe] Failed to verify meters:", err.message);
  }
}

export async function createSubscriptionWithMeteredPrices(
  customerId: string,
  priceIds: string[]
): Promise<Stripe.Subscription | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const items = priceIds.map(price => ({ price }));

  return await stripe.subscriptions.create({
    customer: customerId,
    items,
  });
}

export async function getCustomerSubscriptions(
  customerId: string
): Promise<Stripe.Subscription[] | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const subs = await stripe.subscriptions.list({ customer: customerId, limit: 10 });
  return subs.data;
}
