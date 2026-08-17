import crypto from "crypto";
import { fetchWithTimeout } from "./runtime/fetch-with-timeout";

// Task #2468: Deterministic idempotency key for a logical PayPal overage charge.
// Same (orgId, chargeRef, amountCents) triple always produces the same sha256 hex string.
// Pass this key as PayPal-Request-Id so PayPal deduplicates on their end as well.
export function computeCaptureIdempotencyKey(orgId: number, chargeRef: string, amountCents: number): string {
  return crypto.createHash("sha256").update(`${orgId}:${chargeRef}:${amountCents}`).digest("hex");
}

// Task #2468: Classify a PayPal failure into a retryable or terminal bucket.
// Network errors and server-side 5xx responses may be transient (failed_retryable).
// Insufficient funds, invalid accounts, and explicit hard-decline codes are terminal.
export function classifyCaptureError(reason: string | null | undefined): "failed_retryable" | "failed_terminal" {
  if (!reason) return "failed_retryable";
  const r = reason.toLowerCase();
  if (
    r.includes("insufficient_funds") ||
    r.includes("instrument_declined") ||
    r.includes("invalid_account") ||
    r.includes("compliance_violation") ||
    r.includes("payer_cannot_pay") ||
    r.includes("order_not_approved") ||
    r.includes("unprocessable_entity")
  ) {
    return "failed_terminal";
  }
  return "failed_retryable";
}

let paypalConfigured: boolean | null = null;

// Task #1104 — every PayPal API call now has a hard 15s wall-clock
// ceiling. Previously these raw fetch() calls had no abort path, so a
// hung PayPal endpoint could pin an inbound webhook handler or a
// checkout request indefinitely. Webhook signature verification, in
// particular, is on the critical request path — a stalled fetch there
// would block the entire payment lifecycle.
const PAYPAL_FETCH_TIMEOUT_MS = 15_000;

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
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${getBaseUrl()}/v1/oauth2/token`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:oauth-token" },
    );
  } catch (err) {
    console.error("[paypal] Failed to get access token:", err instanceof Error ? err.message : String(err));
    return null;
  }

  if (!response.ok) {
    console.error("[paypal] Failed to get access token:", response.status, await response.text().catch(() => ""));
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
    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v1/notifications/verify-webhook-signature`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          auth_algo: headers["paypal-auth-algo"],
          cert_url: (() => {
            const rawCertUrl = headers["paypal-cert-url"];
            if (!rawCertUrl) return rawCertUrl;
            try {
              const parsed = new URL(rawCertUrl);
              const host = parsed.hostname.toLowerCase();
              if (!host.endsWith("paypal.com") && !host.endsWith("paypalobjects.com")) {
                console.error("[paypal] cert_url hostname rejected:", host);
                return "";
              }
              return rawCertUrl;
            } catch {
              console.error("[paypal] cert_url is not a valid URL");
              return "";
            }
          })(),
          transmission_id: headers["paypal-transmission-id"],
          transmission_sig: headers["paypal-transmission-sig"],
          transmission_time: headers["paypal-transmission-time"],
          webhook_id: webhookId,
          webhook_event: JSON.parse(body),
        }),
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:verify-webhook" },
    );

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
    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v1/billing/subscriptions/${subscriptionId}`,
      {
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:get-subscription" },
    );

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
    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v1/billing/subscriptions/${subscriptionId}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:cancel-subscription" },
    );

    return response.status === 204 || response.ok;
  } catch (err: any) {
    console.error("[paypal] Failed to cancel subscription:", err.message);
    return false;
  }
}

export async function createOrder(amount: string, description: string, returnUrl?: string, cancelUrl?: string): Promise<{ id: string; approvalUrl: string | null } | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const orderBody: {
      intent: string;
      purchase_units: Array<{ amount: { currency_code: string; value: string }; description: string }>;
      application_context?: { return_url: string; cancel_url: string; user_action: string };
    } = {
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
    };

    if (returnUrl && cancelUrl) {
      orderBody.application_context = {
        return_url: returnUrl,
        cancel_url: cancelUrl,
        user_action: "PAY_NOW",
      };
    }

    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v2/checkout/orders`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(orderBody),
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:create-order" },
    );

    if (!response.ok) {
      console.error("[paypal] Failed to create order:", response.status, await response.text().catch(() => ""));
      return null;
    }

    const data = (await response.json()) as { id: string; links?: Array<{ rel: string; href: string }> };
    const approvalLink = data.links?.find(l => l.rel === "approve")?.href || null;
    return { id: data.id, approvalUrl: approvalLink };
  } catch (err: any) {
    console.error("[paypal] Failed to create order:", err.message);
    return null;
  }
}

export interface CaptureResult {
  id: string;
  status: string;
  payer?: { payer_id: string };
  purchase_units?: Array<{
    payments?: {
      captures?: Array<{
        amount?: { currency_code?: string; value?: string };
        status?: string;
      }>;
    };
  }>;
}

export function validateCapturedAmount(captured: CaptureResult, expectedAmount: string, expectedCurrency: string = "USD"): { valid: boolean; reason?: string } {
  const captures = captured.purchase_units?.[0]?.payments?.captures;
  if (!captures || captures.length === 0) {
    return { valid: false, reason: "No capture records found in PayPal response" };
  }
  const firstCapture = captures[0];
  const capturedAmount = firstCapture.amount?.value;
  const capturedCurrency = firstCapture.amount?.currency_code;

  if (!capturedAmount || !capturedCurrency) {
    return { valid: false, reason: "Missing amount or currency in capture response" };
  }

  if (capturedCurrency !== expectedCurrency) {
    return { valid: false, reason: `Currency mismatch: expected ${expectedCurrency}, got ${capturedCurrency}` };
  }

  if (Math.round(parseFloat(capturedAmount) * 100) !== Math.round(parseFloat(expectedAmount) * 100)) {
    return { valid: false, reason: `Amount mismatch: expected ${expectedAmount}, got ${capturedAmount}` };
  }

  return { valid: true };
}

export async function captureOrder(orderId: string): Promise<CaptureResult | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v2/checkout/orders/${orderId}/capture`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:capture-order" },
    );

    if (!response.ok) {
      console.error("[paypal] Failed to capture order:", response.status, await response.text().catch(() => ""));
      return null;
    }

    return (await response.json()) as CaptureResult;
  } catch (err: any) {
    console.error("[paypal] Failed to capture order:", err.message);
    return null;
  }
}

export async function checkPaypalHealth(): Promise<{ configured: boolean; apiReachable: boolean; webhookConfigured: boolean }> {
  if (!isPaypalConfigured()) {
    return { configured: false, apiReachable: false, webhookConfigured: false };
  }

  let apiReachable = false;
  try {
    const token = await getAccessToken();
    apiReachable = !!token;
  } catch (err) {
    console.warn("[paypal] Health check failed:", (err instanceof Error ? err.message : String(err)));
    apiReachable = false;
  }

  return {
    configured: true,
    apiReachable,
    webhookConfigured: !!process.env.PAYPAL_WEBHOOK_ID,
  };
}

export async function createSubscription(
  planId: string,
  returnUrl: string,
  cancelUrl: string,
): Promise<{ id: string; approvalUrl: string | null } | null> {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const body = {
      plan_id: planId,
      application_context: {
        return_url: returnUrl,
        cancel_url: cancelUrl,
        user_action: "SUBSCRIBE_NOW",
      },
    };

    const response = await fetchWithTimeout(
      `${getBaseUrl()}/v1/billing/subscriptions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "PayPal-Request-Id": `sub-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        },
        body: JSON.stringify(body),
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:create-subscription" },
    );

    if (!response.ok) {
      console.error("[paypal] Failed to create subscription:", response.status, await response.text().catch(() => ""));
      return null;
    }

    const data = (await response.json()) as { id: string; links?: Array<{ rel: string; href: string }> };
    const approvalLink = data.links?.find(l => l.rel === "approve")?.href || null;
    return { id: data.id, approvalUrl: approvalLink };
  } catch (err: any) {
    console.error("[paypal] Failed to create subscription:", err.message);
    return null;
  }
}

export async function getSubscriptionStatus(subscriptionId: string): Promise<{ id: string; status: string; planId: string | null; nextBillingTime: string | null } | null> {
  const data = await getSubscription(subscriptionId);
  if (!data) return null;
  return {
    id: data.id,
    status: data.status,
    planId: data.plan_id || null,
    nextBillingTime: data.billing_info?.next_billing_time || null,
  };
}

// Charge a vaulted PayPal payment method for overage credits.
// Uses the PayPal Orders API with a vault_id (previously saved payment source).
// Returns the capture status or null on failure (caller must treat null as a hard stop).
export async function chargeVaultedPayment(
  vaultId: string,
  amount: string,
  description: string,
): Promise<{ success: boolean; captureId?: string; reason?: string } | null> {
  if (!isPaypalConfigured()) return null;
  const token = await getAccessToken();
  if (!token) return null;

  try {
    // Create an order using the vaulted payment source
    const createBody = {
      intent: "CAPTURE",
      payment_source: {
        paypal: {
          vault_id: vaultId,
          experience_context: { shipping_preference: "NO_SHIPPING" },
        },
      },
      purchase_units: [
        {
          amount: { currency_code: "USD", value: amount },
          description,
        },
      ],
    };
    const createResponse = await fetchWithTimeout(
      `${getBaseUrl()}/v2/checkout/orders`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify(createBody),
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:vault-charge-create" },
    );
    if (!createResponse.ok) {
      const text = await createResponse.text().catch(() => "");
      console.error("[paypal] chargeVaultedPayment: create order failed", createResponse.status, text);
      return { success: false, reason: `create_order_failed:${createResponse.status}` };
    }
    const createData = (await createResponse.json()) as { id: string; status?: string; purchase_units?: Array<{ payments?: { captures?: Array<{ id?: string; status?: string }> } }> };
    // If already captured (COMPLETED), return success
    if (createData.status === "COMPLETED") {
      const captureId = createData.purchase_units?.[0]?.payments?.captures?.[0]?.id;
      return { success: true, captureId };
    }
    // Otherwise capture the order
    const captureResponse = await fetchWithTimeout(
      `${getBaseUrl()}/v2/checkout/orders/${createData.id}/capture`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
        body: "{}",
      },
      { timeoutMs: PAYPAL_FETCH_TIMEOUT_MS, label: "paypal:vault-charge-capture" },
    );
    if (!captureResponse.ok) {
      const text = await captureResponse.text().catch(() => "");
      console.error("[paypal] chargeVaultedPayment: capture failed", captureResponse.status, text);
      return { success: false, reason: `capture_failed:${captureResponse.status}` };
    }
    const captureData = (await captureResponse.json()) as { id: string; status?: string; purchase_units?: Array<{ payments?: { captures?: Array<{ id?: string; status?: string }> } }> };
    const capture = captureData.purchase_units?.[0]?.payments?.captures?.[0];
    if (capture?.status === "COMPLETED") {
      return { success: true, captureId: capture.id };
    }
    return { success: false, reason: `unexpected_capture_status:${capture?.status ?? "unknown"}` };
  } catch (err: any) {
    console.error("[paypal] chargeVaultedPayment error:", err.message);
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
    const isProduction = process.env.NODE_ENV === "production";
    const logFn = isProduction ? console.error : console.warn;
    logFn(`[paypal]   ✗ PAYPAL_WEBHOOK_ID not set — all incoming webhook events will be rejected`);
  }
}
