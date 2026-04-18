import { describe, it, expect } from "vitest";
import { storage } from "../../server/storage";
import crypto from "crypto";

describe("API Key Management", () => {
  let orgId: number;
  const keyHash = crypto.randomBytes(32).toString("hex");
  const keyPrefix = "rk_test_" + Date.now().toString(36);

  it("should create an organization for API keys", async () => {
    const org = await storage.createOrganization({
      name: `Test Org ${Date.now()}`,
      contactEmail: "test@example.com",
    });
    expect(org.id).toBeDefined();
    expect(org.name).toContain("Test Org");
    orgId = org.id;
  });

  it("should create an API key", async () => {
    const key = await storage.createApiKey({
      orgId,
      keyHash,
      keyPrefix,
      label: "Test Key",
      isActive: true,
    });
    expect(key.id).toBeDefined();
    expect(key.orgId).toBe(orgId);
    expect(key.keyHash).toBe(keyHash);
    expect(key.keyPrefix).toBe(keyPrefix);
    expect(key.isActive).toBe(true);
  });

  it("should retrieve API key by hash", async () => {
    const key = await storage.getApiKeyByHash(keyHash);
    expect(key).toBeDefined();
    expect(key!.keyHash).toBe(keyHash);
    expect(key!.orgId).toBe(orgId);
  });

  it("should return undefined for nonexistent key hash", async () => {
    const key = await storage.getApiKeyByHash("nonexistent_hash_" + Date.now());
    expect(key).toBeUndefined();
  });

  it("should retrieve organization by id", async () => {
    const org = await storage.getOrganization(orgId);
    expect(org).toBeDefined();
    expect(org!.id).toBe(orgId);
    expect(org!.contactEmail).toBe("test@example.com");
  });

  it("should return undefined for nonexistent org", async () => {
    const org = await storage.getOrganization(999999);
    expect(org).toBeUndefined();
  });
});

describe("Billing Organization & Credits", () => {
  let billingOrgId: number;
  const slug = `test-billing-${Date.now()}`;

  it("should create a billing organization", async () => {
    const org = await storage.createBillingOrg({
      name: "Test Billing Org",
      slug,
      planName: "starter",
      creditBalance: "100.0000",
      contactEmail: "billing@example.com",
      status: "active",
    });
    expect(org.id).toBeDefined();
    expect(org.name).toBe("Test Billing Org");
    expect(org.slug).toBe(slug);
    expect(org.planName).toBe("starter");
    expect(parseFloat(org.creditBalance)).toBe(100);
    billingOrgId = org.id;
  });

  it("should retrieve billing organization by id", async () => {
    const org = await storage.getBillingOrg(billingOrgId);
    expect(org).toBeDefined();
    expect(org!.slug).toBe(slug);
  });

  it("should list billing organizations", async () => {
    const orgs = await storage.listBillingOrgs();
    expect(Array.isArray(orgs)).toBe(true);
    expect(orgs.some(o => o.slug === slug)).toBe(true);
  });

  it("should update billing organization", async () => {
    const updated = await storage.updateBillingOrg(billingOrgId, {
      planName: "pro",
      notes: "Upgraded plan",
    });
    expect(updated.planName).toBe("pro");
    expect(updated.notes).toBe("Upgraded plan");
  });

  it("should update credit balance via updateBillingOrg", async () => {
    const orgBefore = await storage.getBillingOrg(billingOrgId);
    const beforeBalance = parseFloat(orgBefore!.creditBalance);

    await storage.updateBillingOrg(billingOrgId, {
      creditBalance: (beforeBalance + 50).toFixed(4),
    });
    const orgAfter = await storage.getBillingOrg(billingOrgId);
    const afterBalance = parseFloat(orgAfter!.creditBalance);

    expect(afterBalance).toBeCloseTo(beforeBalance + 50, 2);
  });
});

describe("Credits Ledger", () => {
  let orgId: number;

  it("should create org and add credits ledger entry", async () => {
    const org = await storage.createOrganization({
      name: `Credits Org ${Date.now()}`,
      contactEmail: "credits@example.com",
    });
    orgId = org.id;

    const entry = await storage.addCredits(orgId, "100", "initial deposit");
    expect(entry).toBeDefined();
    expect(entry.orgId).toBe(orgId);
    expect(Number(entry.amount)).toBe(100);
    expect(entry.type).toBe("credit");
  });

  it("should list credits ledger entries", async () => {
    const entries = await storage.listCreditsLedger(orgId);
    expect(Array.isArray(entries)).toBe(true);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0].orgId).toBe(orgId);
  });
});

describe("Subscription Status", () => {
  it("should get organization subscription status", async () => {
    const org = await storage.createOrganization({
      name: `Sub Org ${Date.now()}`,
      contactEmail: "sub@example.com",
    });
    const status = await storage.getOrganizationSubscriptionStatus(org.id);
    expect(status).not.toBeNull();
    expect(status!.org.id).toBe(org.id);
    expect(typeof status!.creditsBalance).toBe("number");
    expect(typeof status!.monthlyCreditsUsed).toBe("number");
  });

  it("should return null for nonexistent org subscription status", async () => {
    const status = await storage.getOrganizationSubscriptionStatus(999999);
    expect(status).toBeNull();
  });
});
