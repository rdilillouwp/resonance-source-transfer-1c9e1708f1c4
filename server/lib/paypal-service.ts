import crypto from "crypto";

let paypalConfigured: boolean | null = null;

export function isPaypalConfigured(): boolean {
  if (paypalConfigured !== null) return paypalConfigured;
  paypalConfigured = !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
  return paypalConfigured;
}

function getBaseUrl(): string {
  return process.env.PAYPAL_MODE === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

async function getAccessToken(): Promise<string | null> {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const response = await fetch(`${getBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!response.ok) {
    console.error("[paypal] Failed to get access token:", response.status, await response.text());
    return null;
  }

  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}

export async function verifyWebhookSignature(
  headers: Record<string, string>,
  body: string
): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) {
    console.error("[paypal] PAYPAL_WEBHOOK_ID not configured — cannot verify webhook");
    return false;
  }

  const token = await getAccessToken();
  if (!token) return false;

  try {
    const response = await fetch(`${getBaseUrl()}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        auth_algo: headers["paypal-auth-algo"],
        cert_url: headers["paypal-cert-url"],
        transmission_id: headers["paypal-transmission-id"],
        transmission_sig: headers["paypal-transmission-sig"],
        transmission_time: headers["paypal-transmission-time"],
        webhook_id: webhookId,
        webhook_event: JSON.parse(body),
      }),
    });

    if (!response.ok) {
      console.error("[paypal] Webhook verification API error:", response.status);
      return false;
    }

    const result = (await response.json()) as { verification_status: string };
    return result.verification_status === "SUCCESS";
  } catch (err: any) {
    console.error("[paypal] Webhook signature verification failed:", err.message);
    return false;
  }
}

export async function getSubscription(subscriptionId: string): Promise<any | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const response = await fetch(`${getBaseUrl()}/v1/billing/subscriptions/${subscriptionId}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });

    if (!response.ok) return null;
    return await response.json();
  } catch (err: any) {
    console.error("[paypal] Failed to get subscription:", err.message);
    return null;
  }
}

export async function cancelSubscription(subscriptionId: string, reason: string = "Cancelled by admin"): Promise<boolean> {
  const token = await getAccessToken();
  if (!token) return false;

  try {
    const response = await fetch(`${getBaseUrl()}/v1/billing/subscriptions/${subscriptionId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });

    return response.status === 204 || response.ok;
  } catch (err: any) {
    console.error("[paypal] Failed to cancel subscription:", err.message);
    return false;
  }
}

export async function createOrder(amount: string, description: string): Promise<{ id: string } | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const response = await fetch(`${getBaseUrl()}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            amount: {
              currency_code: "USD",
              value: amount,
            },
            description,
          },
        ],
      }),
    });

    if (!response.ok) {
      console.error("[paypal] Failed to create order:", response.status, await response.text());
      return null;
    }

    const data = (await response.json()) as { id: string };
    return { id: data.id };
  } catch (err: any) {
    console.error("[paypal] Failed to create order:", err.message);
    return null;
  }
}

export async function captureOrder(orderId: string): Promise<{ id: string; status: string; payer?: { payer_id: string } } | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const response = await fetch(`${getBaseUrl()}/v2/checkout/orders/${orderId}/capture`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      console.error("[paypal] Failed to capture order:", response.status, await response.text());
      return null;
    }

    return (await response.json()) as { id: string; status: string; payer?: { payer_id: string } };
  } catch (err: any) {
    console.error("[paypal] Failed to capture order:", err.message);
    return null;
  }
}

export async function verifyPaypalConfiguration(): Promise<void> {
  if (!isPaypalConfigured()) {
    console.log("[paypal] PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET not configured — PayPal billing disabled. Using internal credits only.");
    return;
  }

  console.log("[paypal] Verifying PayPal configuration...");

  try {
    const token = await getAccessToken();
    if (token) {
      console.log("[paypal]   ✓ PayPal API credentials valid");
    } else {
      console.warn("[paypal]   ✗ Could not obtain access token — check credentials");
    }
  } catch (err: any) {
    console.error("[paypal] Configuration verification failed:", err.message);
  }

  if (process.env.PAYPAL_WEBHOOK_ID) {
    console.log("[paypal]   ✓ PAYPAL_WEBHOOK_ID configured");
  } else {
    console.warn("[paypal]   ✗ PAYPAL_WEBHOOK_ID not set — webhook verification disabled");
  }
}
