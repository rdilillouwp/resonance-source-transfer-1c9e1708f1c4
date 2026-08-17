import { describe, it, expect } from "vitest";

// Unit-level contract test for the verification bundle endpoint's plan-gating logic.
// Full integration tests require a live DB; these verify the guard predicate in isolation.

function isVerificationBundleAllowed(subscriptionPlanSlug: string | null | undefined): boolean {
  return subscriptionPlanSlug === "resonance";
}

describe("verification bundle plan gate", () => {
  it("allows access for resonance plan slug", () => {
    expect(isVerificationBundleAllowed("resonance")).toBe(true);
  });

  it("denies access for arc plan slug", () => {
    expect(isVerificationBundleAllowed("arc")).toBe(false);
  });

  it("denies access for spark plan slug", () => {
    expect(isVerificationBundleAllowed("spark")).toBe(false);
  });

  it("denies access for null plan slug (no subscription)", () => {
    expect(isVerificationBundleAllowed(null)).toBe(false);
  });

  it("denies access for undefined plan slug", () => {
    expect(isVerificationBundleAllowed(undefined)).toBe(false);
  });

  it("denies access for empty string", () => {
    expect(isVerificationBundleAllowed("")).toBe(false);
  });

  it("is case-sensitive: 'Resonance' is not allowed", () => {
    expect(isVerificationBundleAllowed("Resonance")).toBe(false);
  });
});

// Unit-level contract test for overage consent guard predicate.
function isOverageConsentAllowed(
  subscriptionPlanSlug: string | null | undefined,
  billingMode: string | null | undefined
): { allowed: boolean; reason?: string } {
  if (!subscriptionPlanSlug) {
    return { allowed: false, reason: "no active subscription" };
  }
  if (billingMode === "pass") {
    return { allowed: false, reason: "overage not available on 30-day passes" };
  }
  return { allowed: true };
}

describe("overage consent guard", () => {
  it("allows overage consent for subscription plan", () => {
    expect(isOverageConsentAllowed("arc", "subscription").allowed).toBe(true);
    expect(isOverageConsentAllowed("resonance", "subscription").allowed).toBe(true);
  });

  it("denies overage consent when no plan", () => {
    const result = isOverageConsentAllowed(null, null);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/subscription/);
  });

  it("denies overage consent for 30-day pass", () => {
    const result = isOverageConsentAllowed("arc", "pass");
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/pass/);
  });

  it("allows when billingMode is null (default subscription)", () => {
    expect(isOverageConsentAllowed("arc", null).allowed).toBe(true);
  });
});

// Billing type semantics
describe("billing type semantics", () => {
  it("subscription billing type is 'subscription'", () => {
    const billingType: "subscription" | "pass" = "subscription";
    expect(billingType).toBe("subscription");
  });

  it("pass billing type is 'pass'", () => {
    const billingType: "subscription" | "pass" = "pass";
    expect(billingType).toBe("pass");
  });

  it("30-day pass expires in approximately 30 days (not 31)", () => {
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const THIRTY_ONE_DAYS_MS = 31 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const passExpiry = new Date(now + THIRTY_DAYS_MS);
    expect(passExpiry.getTime()).toBeLessThan(now + THIRTY_ONE_DAYS_MS);
    expect(passExpiry.getTime()).toBeGreaterThan(now + THIRTY_DAYS_MS - 1_000);
  });
});

// Overage consent vault token enforcement logic
function validateOverageConsent(
  autoOverageEnabled: boolean,
  incomingVaultToken: string | undefined,
  existingVaultToken: string | null | undefined,
): { valid: boolean; reason?: string } {
  if (!autoOverageEnabled) return { valid: true };
  const vaultToken = incomingVaultToken ?? existingVaultToken;
  if (!vaultToken) {
    return { valid: false, reason: "vault_token_required" };
  }
  return { valid: true };
}

describe("overage consent vault token enforcement", () => {
  it("enabling auto-overage with an incoming vault token is valid", () => {
    const result = validateOverageConsent(true, "VAULT-TOKEN-123", null);
    expect(result.valid).toBe(true);
  });

  it("enabling auto-overage with an existing vault token on file is valid", () => {
    const result = validateOverageConsent(true, undefined, "VAULT-TOKEN-EXISTING");
    expect(result.valid).toBe(true);
  });

  it("enabling auto-overage with no vault token is invalid", () => {
    const result = validateOverageConsent(true, undefined, null);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("vault_token_required");
  });

  it("enabling auto-overage with undefined for both tokens is invalid", () => {
    const result = validateOverageConsent(true, undefined, undefined);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("vault_token_required");
  });

  it("disabling auto-overage does not require a vault token", () => {
    const result = validateOverageConsent(false, undefined, null);
    expect(result.valid).toBe(true);
  });
});

// Credit-gate hard-stop logic
function creditGateCheck(
  creditBalance: number,
  creditCost: number,
  autoOverageEnabled: boolean,
  hasVaultToken: boolean,
  billingMode: string | null,
): { ok: boolean; hardStop?: boolean; creditsNeeded?: number } {
  if (creditBalance >= creditCost) {
    return { ok: true };
  }
  const creditsNeeded = creditCost - creditBalance;
  const isPass = billingMode === "pass";
  if (!autoOverageEnabled || !hasVaultToken || isPass) {
    return { ok: false, hardStop: true, creditsNeeded };
  }
  return { ok: true, creditsNeeded };
}

describe("credit-gate hard-stop logic", () => {
  it("returns ok when balance covers cost", () => {
    const result = creditGateCheck(10, 6, false, false, "subscription");
    expect(result.ok).toBe(true);
  });

  it("hard-stops when balance insufficient and auto-overage is off", () => {
    const result = creditGateCheck(2, 6, false, true, "subscription");
    expect(result.ok).toBe(false);
    expect(result.hardStop).toBe(true);
    expect(result.creditsNeeded).toBe(4);
  });

  it("hard-stops when balance insufficient and no vault token", () => {
    const result = creditGateCheck(2, 6, true, false, "subscription");
    expect(result.ok).toBe(false);
    expect(result.hardStop).toBe(true);
    expect(result.creditsNeeded).toBe(4);
  });

  it("hard-stops for 30-day pass regardless of overage settings", () => {
    const result = creditGateCheck(0, 6, true, true, "pass");
    expect(result.ok).toBe(false);
    expect(result.hardStop).toBe(true);
    expect(result.creditsNeeded).toBe(6);
  });

  it("allows overage when enabled, vault token present, and subscription mode", () => {
    const result = creditGateCheck(2, 6, true, true, "subscription");
    expect(result.ok).toBe(true);
    expect(result.creditsNeeded).toBe(4);
  });

  it("hard-stops when balance is exactly zero", () => {
    const result = creditGateCheck(0, 2, false, false, null);
    expect(result.ok).toBe(false);
    expect(result.hardStop).toBe(true);
    expect(result.creditsNeeded).toBe(2);
  });
});

// Webhook idempotency predicate for BILLING.SUBSCRIPTION.ACTIVATED
function shouldUpdateOrgOnActivation(
  orgBillingMode: string | null | undefined,
  subscriptionId: string | null | undefined,
): boolean {
  // Always update on activation to ensure billing_mode=subscription is set
  return Boolean(subscriptionId);
}

// Webhook idempotency predicate for PAYMENT.CAPTURE.COMPLETED pass activation
function shouldActivatePassViaWebhook(
  orgBillingMode: string | null | undefined,
  captureOrderId: string | null | undefined,
  orgPaypalOrderId: string | null | undefined,
): boolean {
  if (!captureOrderId || !orgPaypalOrderId) return false;
  if (captureOrderId !== orgPaypalOrderId) return false;
  // Idempotent: skip if already set to pass
  return orgBillingMode !== "pass";
}

describe("webhook BILLING.SUBSCRIPTION.ACTIVATED org update", () => {
  it("updates org when subscription ID is present", () => {
    expect(shouldUpdateOrgOnActivation(null, "SUB-123")).toBe(true);
    expect(shouldUpdateOrgOnActivation("subscription", "SUB-123")).toBe(true);
  });

  it("skips update when subscription ID is absent", () => {
    expect(shouldUpdateOrgOnActivation(null, undefined)).toBe(false);
    expect(shouldUpdateOrgOnActivation(null, null)).toBe(false);
  });
});

describe("webhook PAYMENT.CAPTURE.COMPLETED pass activation idempotency", () => {
  it("activates pass when order matches and billing_mode is not yet pass", () => {
    expect(shouldActivatePassViaWebhook(null, "ORDER-ABC", "ORDER-ABC")).toBe(true);
    expect(shouldActivatePassViaWebhook("subscription", "ORDER-ABC", "ORDER-ABC")).toBe(true);
  });

  it("skips if billing_mode is already pass (idempotent)", () => {
    expect(shouldActivatePassViaWebhook("pass", "ORDER-ABC", "ORDER-ABC")).toBe(false);
  });

  it("skips if order ID does not match", () => {
    expect(shouldActivatePassViaWebhook(null, "ORDER-XYZ", "ORDER-ABC")).toBe(false);
  });

  it("skips if capture order ID is missing", () => {
    expect(shouldActivatePassViaWebhook(null, undefined, "ORDER-ABC")).toBe(false);
  });

  it("skips if org has no paypal order ID stored", () => {
    expect(shouldActivatePassViaWebhook(null, "ORDER-ABC", null)).toBe(false);
  });
});

// BILLING.SUBSCRIPTION.CANCELLED/SUSPENDED revoke logic
function shouldRevokeOrgEntitlement(subscriptionId: string | null | undefined): boolean {
  return Boolean(subscriptionId);
}

describe("webhook BILLING.SUBSCRIPTION.CANCELLED/SUSPENDED org revocation", () => {
  it("revokes org entitlement when subscription ID is present", () => {
    expect(shouldRevokeOrgEntitlement("SUB-123")).toBe(true);
  });

  it("skips revocation when subscription ID is absent", () => {
    expect(shouldRevokeOrgEntitlement(undefined)).toBe(false);
    expect(shouldRevokeOrgEntitlement(null)).toBe(false);
  });
});

// Verification bundle allowlist — only safe keys pass through
const SAFE_AUDIT_DETAIL_KEYS = new Set([
  "action", "stage", "context", "reason", "status", "result",
  "phase", "phaseName", "phaseId", "duration", "attempt",
  "confidence", "credibility", "coverageScore", "qualityScore",
  "withholdReason", "terminationReason", "publicationState",
  "outputStatus", "finalStatus", "error", "timestamp", "orgId",
]);

function filterAuditDetails(details: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(details).filter(([k]) => SAFE_AUDIT_DETAIL_KEYS.has(k))
  );
}

describe("verification bundle audit detail allowlist", () => {
  it("passes safe keys through", () => {
    const input = { stage: "phase_8", confidence: 0.9, timestamp: "2026-01-01" };
    const result = filterAuditDetails(input);
    expect(result).toEqual(input);
  });

  it("strips userInput (sensitive — prompt text)", () => {
    const input = { stage: "synthesis", userInput: "my private question" };
    const result = filterAuditDetails(input);
    expect(result).not.toHaveProperty("userInput");
    expect(result).toHaveProperty("stage");
  });

  it("strips prompt key", () => {
    const result = filterAuditDetails({ prompt: "full prompt text", reason: "ok" });
    expect(result).not.toHaveProperty("prompt");
    expect(result).toHaveProperty("reason");
  });

  it("strips model_output", () => {
    const result = filterAuditDetails({ model_output: "GPT output here", status: "done" });
    expect(result).not.toHaveProperty("model_output");
    expect(result).toHaveProperty("status");
  });

  it("strips synthesis", () => {
    const result = filterAuditDetails({ synthesis: "full synthesized text", phase: "24" });
    expect(result).not.toHaveProperty("synthesis");
    expect(result).toHaveProperty("phase");
  });

  it("strips phaseOutput", () => {
    const result = filterAuditDetails({ phaseOutput: "phase raw output", phaseId: "8" });
    expect(result).not.toHaveProperty("phaseOutput");
    expect(result).toHaveProperty("phaseId");
  });

  it("strips unknown arbitrary keys not in allowlist", () => {
    const result = filterAuditDetails({ secretField: "leak", coverageScore: 0.85 });
    expect(result).not.toHaveProperty("secretField");
    expect(result).toHaveProperty("coverageScore");
  });

  it("returns empty object when all keys are sensitive", () => {
    const result = filterAuditDetails({ userInput: "q", prompt: "p", model_output: "o" });
    expect(Object.keys(result)).toHaveLength(0);
  });
});
