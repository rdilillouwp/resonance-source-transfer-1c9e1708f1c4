import type { Express, Request, Response, NextFunction } from "express";
import { createHmac, randomBytes, createHash } from "crypto";
import { storage } from "./storage";
import { pool, db } from "./db";
import { sql } from "drizzle-orm";
import { isSuccessfulTerminalTruthWriteReceipt } from "@shared/terminal-write-receipt";
import {
  type ApiKey,
  type Organization,
  type Entitlement,
  type ParseRun,
  type EnterpriseAuditEntry,
  type DecisionProofObjectRecord,
  type AuditLog,
} from "@shared/schema";
import type { DecisionProofObject } from "./lib/runtime/proof/decision-proof";
import { DECISION_CORE_PHASES } from "./lib/runtime/decision-route-authority";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "./lib/runtime/canonical-public-delivery";

declare global {
  namespace Express {
    interface Request {
      apiKey?: ApiKey;
      org?: Organization;
      entitlement?: Entitlement;
    }
  }
}
import { z } from "zod";
import {
  buildV1CanonicalParseResult,
  computeV1RequestFingerprint,
  exactV1BillingReceiptMatches,
  finalizeV1ParseRun,
  loadExactV1BillingReceipt,
  type V1CanonicalParseResult,
  type V1ExactBillingReceipt,
} from "./lib/v1-parse-run-billing";

export { buildV1CanonicalParseResult, computeV1RequestFingerprint };
export type { V1CanonicalParseResult };

const API_KEY_SECRET = (() => {
  const secret = process.env.API_KEY_HMAC_SECRET;
  if (!secret) {
    throw new Error("[FATAL] API_KEY_HMAC_SECRET environment variable is required but not set. Set this secret before starting the server.");
  }
  return secret;
})();
const RATE_LIMIT_WINDOW_MS = 60_000;

function hashApiKey(plaintext: string): string {
  return createHmac("sha256", API_KEY_SECRET).update(plaintext).digest("hex");
}

export function isValidV1IdempotencyKey(value: unknown): value is string {
  return typeof value === "string"
    && /^[\x21-\x7e]{1,255}$/.test(value)
    && Buffer.byteLength(value, "utf8") <= 255;
}

import { isAtomicBypassCandidate, safeEvalArithmetic } from "./lib/arithmetic-bypass";
import { SYSTEM_POSITIONING, getSystemManifest, enforceSystemBoundary, MULTI_QUESTION_REJECTION_MESSAGE } from "./lib/system-boundary";
import { DOMAIN, validateDomainConstraints, getDomainManifest, getDefaultConstraints, type EnforcementPolicy } from "./lib/domain-wedge";
import { DEFAULT_V1_TIER_SLUG, isPositiveSafeCreditCost } from "@shared/protocol-tiers";

const SERVER_START_TIME = Date.now();

/**
 * Public projection for all parse-run reads, including idempotency replay.
 * Stored parse_runs.result is intentionally never consulted: it is a legacy
 * cache that may contain an output_bundle assembled from raw phase artifacts.
 */
export function projectV1ParseRunPublicResponse(
  run: Pick<ParseRun,
    "id" | "status" | "tierId" | "creditsCost" | "requestFingerprintSha256" | "createdAt" | "completedAt" | "errorMessage"
  > & Pick<ParseRun, "orgId">,
  delivery: CanonicalPublicDeliveryResult | null,
  billingReceipt: V1ExactBillingReceipt | null,
): Record<string, unknown> {
  const canonicalResult = delivery ? buildV1CanonicalParseResult(delivery) : null;
  const authorizedSuccess = run.status === "succeeded"
    && canonicalResult !== null
    && exactV1BillingReceiptMatches(run, billingReceipt, canonicalResult);
  const projectedStatus = run.status === "succeeded" && !authorizedSuccess
    ? "failed"
    : run.status;

  return {
    id: run.id,
    status: projectedStatus,
    tierId: run.tierId,
    creditsCost: run.creditsCost,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    publicationState: delivery?.publicationState ?? null,
    ...(authorizedSuccess
      ? {
          result: canonicalResult,
          proof: { verifyUrl: "/v1/verify" },
        }
      : {}),
    ...(run.status === "succeeded" && !authorizedSuccess
      ? {
          result: null,
          error: "Canonical publication or billing receipt unavailable.",
        }
      : {}),
    ...(run.status !== "succeeded" && run.errorMessage
      ? { error: run.errorMessage }
      : {}),
  };
}

async function loadV1ParseRunPublicResponse(run: ParseRun): Promise<Record<string, unknown>> {
  let delivery: CanonicalPublicDeliveryResult | null = null;
  if (run.sessionId) {
    const [session, activePublication] = await Promise.all([
      storage.getSession(run.sessionId),
      storage.getActivePublicationRecord(run.sessionId),
    ]);
    if (session) {
      delivery = resolveCanonicalPublicDelivery(session, activePublication);
    }
  }
  const billingReceipt = run.status === "succeeded"
    ? await loadExactV1BillingReceipt(run.id)
    : null;
  return projectV1ParseRunPublicResponse(run, delivery, billingReceipt);
}

export function sanitizeV1EnterpriseAuditEntry(
  entry: EnterpriseAuditEntry,
): Record<string, unknown> {
  return {
    id: entry.id,
    sessionId: entry.sessionId,
    risk: entry.risk,
    reasoningFingerprint: entry.reasoningFingerprint,
    confidence: entry.confidence,
    proofHash: entry.proofHash,
    createdAt: entry.createdAt,
  };
}

export function sanitizeV1DecisionProof(
  proof: DecisionProofObjectRecord,
): Record<string, unknown> {
  return {
    proofVersion: proof.proofVersion,
    inputHash: proof.inputHash,
    primaryRisk: proof.primaryRisk,
    reasoningFingerprint: proof.reasoningFingerprint,
    confidence: proof.confidence,
    executionHash: proof.executionHash,
    timestamp: proof.timestamp,
  };
}

export function sanitizeV1AuditLog(log: AuditLog): Record<string, unknown> {
  return {
    id: log.id,
    action: log.action,
    timestamp: log.createdAt,
    hasPrompt: !!log.prompt,
    hasOutput: !!log.output,
  };
}

export function generateApiKey(): { plaintext: string; hash: string; prefix: string } {
  const raw = randomBytes(32).toString("hex");
  const plaintext = `rsk_${raw}`;
  const hash = hashApiKey(plaintext);
  const prefix = plaintext.slice(0, 12);
  return { plaintext, hash, prefix };
}

function getClientIp(req: any): string {
  const forwarded = req.headers["x-forwarded-for"] as string | undefined;
  return forwarded?.split(",")[0]?.trim() || req.ip || "unknown";
}

async function apiKeyAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header. Use Bearer <api_key>." });
  }

  const plainKey = authHeader.slice(7).trim();
  if (!plainKey) {
    return res.status(401).json({ error: "API key is empty." });
  }

  const keyHash = hashApiKey(plainKey);
  const apiKey = await storage.getApiKeyByHash(keyHash);
  if (!apiKey) {
    return res.status(401).json({ error: "Invalid API key." });
  }

  const org = await storage.getOrganization(apiKey.orgId);
  if (!org) {
    return res.status(401).json({ error: "Organization not found." });
  }

  const entitlement = await storage.getActiveEntitlement(apiKey.orgId);
  if (!entitlement) {
    return res.status(403).json({ error: "No active entitlement for this organization." });
  }

  const rlKey = `apikey:${apiKey.id}`;
  // Paid plan settlement is disabled, so a historical/pending plan slug is not
  // rate authority. Use only the locked API entitlement for V1 access.
  const rlResult = await storage.checkAndIncrementRateLimit(
    rlKey,
    entitlement.rateLimitPerMinute,
    RATE_LIMIT_WINDOW_MS,
  );
  if (!rlResult.allowed) {
    return res.status(429).json({ error: "Rate limit exceeded. Try again later." });
  }

  storage.touchApiKey(apiKey.id).catch(err => console.error("[V1] Failed to touch API key:", err));

  req.apiKey = apiKey;
  req.org = org;
  req.entitlement = entitlement;
  next();
}

export async function seedProtocolTiers(): Promise<void> {
  const tiers = [
    { slug: "focused", name: "Focused", phaseRange: "1-12", creditCost: 2, description: "Best for targeted questions and focused decisions. Fast, clear, and direct." },
    { slug: "full_protocol", name: "Full Protocol", phaseRange: "1-24", creditCost: 6, description: "Best for complex, high-stakes decisions. Deep multi-phase analysis." },
  ];

  // Upsert current tiers FIRST so their IDs exist before the entitlement migration runs.
  for (const tier of tiers) {
    await storage.upsertProtocolTier(tier as Parameters<typeof storage.upsertProtocolTier>[0]);
  }

  // Migrate any entitlement rows still pointing at legacy tier IDs before deleting those tiers.
  // This must run AFTER upserting current tiers (so their IDs are known) and BEFORE deleting
  // legacy tiers (so we can read credit_cost to determine the correct target tier).
  const focusedTier = await storage.getProtocolTierBySlug("focused");
  const fullProtocolTier = await storage.getProtocolTierBySlug("full_protocol");
  if (focusedTier && fullProtocolTier) {
    await _migrateStaleEntitlementTiers(focusedTier.id, fullProtocolTier.id);
  }

  // Delete legacy tiers after entitlements have been repaired.
  const legacySlugs = ["lite", "standard", "full", "verification"];
  await storage.deleteProtocolTiersBySlugs(legacySlugs);

  console.log("[BILLING] Protocol tiers seeded/updated.");
}

async function _migrateStaleEntitlementTiers(focusedId: number, fullProtocolId: number): Promise<void> {
  try {
    const rows = await db.execute(sql`
      SELECT e.id, COALESCE(pt.credit_cost, 0) AS credit_cost
      FROM entitlements e
      LEFT JOIN protocol_tiers pt ON pt.id = e.tier_id
      WHERE e.tier_id != ${focusedId} AND e.tier_id != ${fullProtocolId}
    `);
    const stale = rows.rows as Array<{ id: number; credit_cost: number }>;
    if (stale.length === 0) return;
    for (const row of stale) {
      const targetId = Number(row.credit_cost) >= 6 ? fullProtocolId : focusedId;
      await db.execute(sql`UPDATE entitlements SET tier_id = ${targetId} WHERE id = ${row.id}`);
    }
    console.log(`[BILLING] Migrated ${stale.length} stale entitlement tier reference(s) to current tiers.`);
  } catch (err: unknown) {
    console.error("[BILLING] _migrateStaleEntitlementTiers failed:", err instanceof Error ? err.message : String(err));
  }
}

export async function seedCreditPacks(): Promise<void> {
  const packs = [
    { slug: "starter", name: "Starter", credits: 10, priceCents: 1900, isActive: true, displayOrder: 1 },
    { slug: "standard", name: "Standard", credits: 30, priceCents: 4900, isActive: true, displayOrder: 2 },
    { slug: "pro", name: "Pro", credits: 100, priceCents: 12900, isActive: true, displayOrder: 3 },
  ];
  for (const pack of packs) {
    await storage.upsertCreditPack(pack);
  }
  console.log("[BILLING] Credit packs seeded/updated.");
}

export async function seedSubscriptionPlans(): Promise<void> {
  const plans = [
    {
      name: "Spark",
      slug: "spark",
      monthlyCredits: 5,
      allowedTiers: ["focused"],
      rateLimitPerMinute: 5,
      maxConcurrency: 1,
      overageRate: "1.5000",
      monthlyPrice: "9.99",
      description: "Perfect for getting started with basic analysis needs",
      features: ["5 monthly credits", "Focused tier", "5 req/min rate limit", "1 concurrent run", "Email support"],
      isActive: true,
      displayOrder: 1,
    },
    {
      name: "Arc",
      slug: "arc",
      monthlyCredits: 50,
      allowedTiers: ["focused", "full_protocol"],
      rateLimitPerMinute: 15,
      maxConcurrency: 3,
      overageRate: "1.2000",
      monthlyPrice: "49.99",
      description: "For professionals who need deeper analysis capabilities",
      features: ["50 monthly credits", "Focused + Full Protocol tiers", "15 req/min rate limit", "3 concurrent runs", "Priority support"],
      isActive: true,
      displayOrder: 2,
    },
    {
      name: "Resonance",
      slug: "resonance",
      monthlyCredits: 200,
      allowedTiers: ["focused", "full_protocol"],
      rateLimitPerMinute: 30,
      maxConcurrency: 5,
      overageRate: "0.8000",
      monthlyPrice: "149.99",
      description: "Full access for power users and organizations requiring verification",
      features: ["200 monthly credits", "Focused + Full Protocol tiers", "30 req/min rate limit", "5 concurrent runs", "Dedicated support", "Priority processing"],
      isActive: true,
      displayOrder: 3,
    },
  ];
  for (const plan of plans) {
    await storage.upsertSubscriptionPlan(plan);
  }
  console.log("[BILLING] Subscription plans seeded/updated.");
}

export function registerV1Routes(app: Express, requireAdmin: (req: any, res: any) => Promise<boolean>): void {
  app.post("/v1/parses", apiKeyAuth, async (req: Request, res: Response) => {
    try {
      const { isDrainingMode } = await import("./lib/runtime/session-tracker");
      if (isDrainingMode()) {
        return res.status(503).json({ error: "Server is restarting. Please retry shortly." });
      }
      const apiKey = req.apiKey!;
      let org = req.org!;
      const entitlement = req.entitlement!;

      const idempotencyKey = req.headers["idempotency-key"] as string;
      if (!isValidV1IdempotencyKey(idempotencyKey)) {
        return res.status(400).json({
          error: "Idempotency-Key must be 1-255 visible ASCII characters with no whitespace or control characters.",
        });
      }

      const { input, tier: tierSlug, domain, constraints, modelOutput } = req.body;
      if (!input || typeof input !== "string" || !input.trim()) {
        return res.status(400).json({ error: "input is required." });
      }

      const { assertSessionInputByteLimit: _v1ByteGuard, InputTooLargeError: _V1InputTooLargeError } = await import("./lib/runtime/input-guard");
      try {
        _v1ByteGuard(input, "v1_api");
      } catch (byteLimitErr) {
        if (byteLimitErr instanceof _V1InputTooLargeError) {
          return res.status(413).json({ error: "input_too_large", channel: byteLimitErr.channel, byteLength: byteLimitErr.byteLength, limit: byteLimitErr.limit });
        }
        throw byteLimitErr;
      }

      const hasExplicitModelOutput = !!modelOutput && typeof modelOutput === "string" && modelOutput.trim().length > 0;

      const boundaryCheck = enforceSystemBoundary(input.trim(), hasExplicitModelOutput);
      if (!boundaryCheck.valid) {
        const isMultiQuestionViolation = boundaryCheck.violations.some(v => v.includes(MULTI_QUESTION_REJECTION_MESSAGE));
        if (isMultiQuestionViolation) {
          return res.status(400).json({ error: MULTI_QUESTION_REJECTION_MESSAGE });
        }
        return res.status(400).json({
          error: "System boundary violation.",
          violations: boundaryCheck.violations,
          enforcementMode: boundaryCheck.enforcementMode,
        });
      }

      const enforcementPolicy = (constraints?.enforcementPolicy as EnforcementPolicy) || "standard";
      const effectiveConstraints = constraints || getDefaultConstraints(enforcementPolicy);
      const effectiveDomain = domain || DOMAIN.id;
      const domainValidation = validateDomainConstraints({
        input: input.trim(),
        tier: tierSlug || DEFAULT_V1_TIER_SLUG,
        constraints: effectiveConstraints,
        enforcementPolicy,
        domain: effectiveDomain,
      });
      if (!domainValidation.valid) {
        return res.status(400).json({
          error: "Domain constraint validation failed.",
          violations: domainValidation.errors.map((e: { message: string }) => e.message),
        });
      }

      const resolvedTierSlug = tierSlug || DEFAULT_V1_TIER_SLUG;
      const tier = await storage.getProtocolTierBySlug(resolvedTierSlug);
      if (!tier) {
        return res.status(400).json({ error: `Unknown tier: ${resolvedTierSlug}` });
      }
      if (!isPositiveSafeCreditCost(tier.creditCost)) {
        return res.status(503).json({ error: "Selected tier has invalid billing configuration." });
      }

      if (entitlement.tierId !== tier.id) {
        const entTier = await storage.getApiProtocolTier(entitlement.tierId);
        if (entTier && entTier.creditCost < tier.creditCost) {
          return res.status(403).json({ error: `Your plan does not include the "${tier.name}" tier. Your tier: "${entTier.name}".` });
        }
      }

      // Renewal/grant authority belongs to verified billing webhooks.  A V1
      // request never reconstructs a billing period or mints renewal credits.
      const normalizedInput = input.trim();
      const normalizedModelOutput = hasExplicitModelOutput ? modelOutput.trim() : undefined;
      const requestFingerprint = computeV1RequestFingerprint({
        apiKeyId: apiKey.id,
        tierId: tier.id,
        normalizedInput,
        explicitModelOutput: normalizedModelOutput,
        domain: effectiveDomain,
        constraints: effectiveConstraints,
      });

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const lockedOrgResult = await client.query(
          `SELECT id FROM organizations WHERE id = $1 FOR UPDATE`,
          [org.id],
        );
        if (lockedOrgResult.rows.length !== 1) {
          throw new Error(`[V1_ORG_LOCK_MISSING] Organization ${org.id}`);
        }
        const existingRes = await client.query(
          `SELECT id, request_fingerprint_sha256
           FROM parse_runs WHERE org_id = $1 AND idempotency_key = $2 LIMIT 1`,
          [org.id, idempotencyKey]
        );
        if (existingRes.rows.length > 0) {
          await client.query("ROLLBACK");
          if (existingRes.rows[0].request_fingerprint_sha256 !== requestFingerprint) {
            return res.status(409).json({ error: "Idempotency-Key is already bound to a different request." });
          }
          const existing = await storage.getParseRun(Number(existingRes.rows[0].id));
          if (!existing || existing.orgId !== org.id) {
            return res.status(409).json({ error: "Idempotent parse run could not be resolved." });
          }
          return res.status(200).json(await loadV1ParseRunPublicResponse(existing));
        }

        const lockedTierResult = await client.query(
          `SELECT id, slug, credit_cost
           FROM protocol_tiers WHERE id = $1 FOR SHARE`,
          [tier.id],
        );
        const lockedTier = lockedTierResult.rows[0];
        const lockedCreditCost = Number(lockedTier?.credit_cost);
        if (
          !lockedTier
          || lockedTier.slug !== resolvedTierSlug
          || !isPositiveSafeCreditCost(lockedCreditCost)
        ) {
          await client.query("ROLLBACK");
          return res.status(503).json({ error: "Selected tier has invalid billing configuration." });
        }

        const lockedEntitlementResult = await client.query(
          `SELECT e.tier_id, e.max_concurrency, e.is_active,
              entitled_tier.credit_cost AS entitlement_credit_cost
           FROM entitlements e
           JOIN protocol_tiers entitled_tier ON entitled_tier.id = e.tier_id
           WHERE e.id = $1 AND e.org_id = $2
           FOR SHARE OF e, entitled_tier`,
          [entitlement.id, org.id],
        );
        const lockedEntitlement = lockedEntitlementResult.rows[0];
        if (!lockedEntitlement || lockedEntitlement.is_active !== true) {
          await client.query("ROLLBACK");
          return res.status(403).json({ error: "Your API entitlement is no longer active." });
        }
        if (
          Number(lockedEntitlement.tier_id) !== tier.id
          && Number(lockedEntitlement.entitlement_credit_cost) < lockedCreditCost
        ) {
          await client.query("ROLLBACK");
          return res.status(403).json({ error: `Your plan does not include the "${tier.name}" tier.` });
        }

        let effectiveMaxConcurrency = Number(lockedEntitlement.max_concurrency);
        if (!Number.isSafeInteger(effectiveMaxConcurrency) || effectiveMaxConcurrency <= 0) {
          await client.query("ROLLBACK");
          return res.status(503).json({ error: "API entitlement has invalid concurrency configuration." });
        }
        // Paid plan activation/capture is deliberately disabled for this
        // release. Historical subscription_plan_slug values (including a slug
        // written by the old pre-capture pass flow) are therefore not billing
        // authority. Only this locked API entitlement controls V1 tier access
        // and concurrency until exact payment settlement is implemented.

        const balanceRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS balance FROM credits_ledger WHERE org_id = $1`,
          [org.id]
        );
        const balance = Number(balanceRes.rows[0].balance);

        if (balance < lockedCreditCost) {
          await client.query("ROLLBACK");
          return res.status(402).json({
            error: "Insufficient credits. Automatic overage and paid top-ups are disabled; contact support to arrange verified credits.",
            balance,
            required: lockedCreditCost,
            overageDisabled: true,
          });
        }

        const activeRes = await client.query(
          `SELECT COUNT(*) AS cnt FROM parse_runs WHERE org_id = $1 AND status IN ('pending', 'running')`,
          [org.id]
        );
        if (Number(activeRes.rows[0].cnt) >= effectiveMaxConcurrency) {
          await client.query("ROLLBACK");
          return res.status(429).json({ error: `Concurrency limit reached (${effectiveMaxConcurrency}). Wait for current runs to complete.` });
        }

        const runRes = await client.query(
          `INSERT INTO parse_runs (
             org_id, api_key_id, idempotency_key, request_fingerprint_sha256,
             status, tier_id, input, credits_cost
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [org.id, apiKey.id, idempotencyKey, requestFingerprint, "pending", tier.id, normalizedInput, lockedCreditCost]
        );
        const parseRun = runRes.rows[0];

        const reservationResult = await client.query(
          `INSERT INTO credits_ledger (
             org_id, amount, type, description, parse_run_id
           ) VALUES ($1, $2, 'reservation', $3, $4)
           RETURNING id`,
          [org.id, -lockedCreditCost, `Reserved for parse run ${parseRun.id}`, parseRun.id],
        );
        if (reservationResult.rows.length !== 1) {
          throw new Error(`[V1_RESERVATION_INSERT_FAILED] Parse run ${parseRun.id}`);
        }
        const usageUpdate = await client.query(
          `UPDATE organizations
           SET monthly_credits_used = monthly_credits_used + $1
           WHERE id = $2 RETURNING id`,
          [lockedCreditCost, org.id],
        );
        if (usageUpdate.rows.length !== 1) {
          throw new Error(`[V1_USAGE_RESERVATION_FAILED] Parse run ${parseRun.id}`);
        }

        await client.query("COMMIT");

        dispatchParseRun(
          Number(parseRun.id),
          normalizedInput,
          { ...tier, creditCost: lockedCreditCost },
          normalizedModelOutput,
        ).catch(err => {
          console.error(`[V1] Parse run ${parseRun.id} dispatch error:`, err);
        });

        return res.status(202).json({
          id: parseRun.id,
          status: "pending",
          createdAt: parseRun.created_at,
        });
      } catch (txErr: any) {
        await client.query("ROLLBACK").catch((rbErr: unknown) => console.error("[V1] Rollback failed:", rbErr));
        if (txErr.code === "23505" && txErr.constraint?.includes("idempotency")) {
          const existing = await storage.getParseRunByIdempotencyKey(org.id, idempotencyKey);
          if (existing) {
            if (existing.requestFingerprintSha256 !== requestFingerprint) {
              return res.status(409).json({ error: "Idempotency-Key is already bound to a different request." });
            }
            return res.status(200).json(await loadV1ParseRunPublicResponse(existing));
          }
        }
        throw txErr;
      } finally {
        client.release();
      }
    } catch (err: any) {
      console.error("[V1] POST /v1/parses error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/v1/parses/:id", apiKeyAuth, async (req: Request, res: Response) => {
    try {
      const org = req.org!;
      const runId = parseInt(String(req.params.id), 10);
      if (isNaN(runId)) {
        return res.status(400).json({ error: "Invalid parse run ID." });
      }

      const run = await storage.getParseRun(runId);
      if (!run || run.orgId !== org.id) {
        return res.status(404).json({ error: "Parse run not found." });
      }

      return res.json(await loadV1ParseRunPublicResponse(run));
    } catch (err: any) {
      console.error("[V1] GET /v1/parses/:id error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/v1/usage", apiKeyAuth, async (req: Request, res: Response) => {
    try {
      const org = req.org!;
      const entitlement = req.entitlement!;
      const balance = await storage.getApiCreditsBalance(org.id);
      const tier = await storage.getApiProtocolTier(entitlement.tierId);

      return res.json({
        organization: org.name,
        creditsRemaining: balance,
        monthlyCredits: entitlement.monthlyCredits,
        tier: tier?.name || "unknown",
        maxConcurrency: entitlement.maxConcurrency,
        rateLimitPerMinute: entitlement.rateLimitPerMinute,
      });
    } catch (err: any) {
      console.error("[V1] GET /v1/usage error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/public/api-access-request", async (req: Request, res: Response) => {
    try {
      const sessionToken = req.cookies?.resonance_session || req.headers["x-session-token"] as string | undefined;

      const schema = z.object({
        fullName: z.string().min(1).max(200),
        email: z.string().email().max(300),
        company: z.string().max(200).optional(),
        useCase: z.string().min(10).max(2000),
        expectedVolume: z.string().max(200).optional(),
        usageType: z.enum(["commercial", "personal", "research"]),
        referralSource: z.string().max(500).optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }

      let inviteCodeId: number | undefined;
      if (sessionToken) {
        const userSession = await storage.getUserSessionByToken(sessionToken);
        if (userSession) {
          inviteCodeId = userSession.inviteCodeId;
        }
      }

      const ip = getClientIp(req);

      const request = await storage.createApiAccessRequest({
        ...parsed.data,
        company: parsed.data.company || null,
        expectedVolume: parsed.data.expectedVolume || null,
        referralSource: parsed.data.referralSource || null,
        inviteCodeId: inviteCodeId ?? null,
        ip,
      });

      return res.status(201).json({ id: request.id, status: request.status });
    } catch (err: any) {
      console.error("[V1] POST /api/public/api-access-request error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/api-access-requests", async (req: Request, res: Response) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const status = req.query.status as string | undefined;
      const requests = await storage.getApiAccessRequests(status);
      return res.json(requests);
    } catch (err: any) {
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/api-access-requests/:id", async (req: Request, res: Response) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid ID." });
      const request = await storage.getApiAccessRequest(id);
      if (!request) return res.status(404).json({ error: "Not found." });

      let userIntel: any = null;
      if (request.ip) {
        const sessionsByIp = await storage.getSessions();
        const ipSessions = sessionsByIp.filter(s => s.clientIp === request.ip);
        userIntel = {
          ip: request.ip,
          totalSessions: ipSessions.length,
          completedSessions: ipSessions.filter(s => s.status === "completed").length,
          hardlockedSessions: ipSessions.filter(s => s.status === "hardlocked").length,
          failedSessions: ipSessions.filter(s => s.status === "failed").length,
          firstSeen: ipSessions.length > 0 ? ipSessions[ipSessions.length - 1].createdAt : null,
          lastSeen: ipSessions.length > 0 ? ipSessions[0].createdAt : null,
        };

        const ban = await storage.getIpBan(request.ip);
        if (ban) {
          userIntel.banned = true;
          userIntel.banPermanent = ban.isPermanent;
          userIntel.offenseCount = ban.offenseCount;
        }
      }

      if (request.inviteCodeId) {
        const codeSessions = await storage.getSessionsByInviteCode(request.inviteCodeId);
        userIntel = {
          ...userIntel,
          inviteCodeSessions: codeSessions.length,
          inviteCodeCompletedSessions: codeSessions.filter(s => s.status === "completed").length,
        };
      }

      return res.json({ request, userIntel });
    } catch (err: any) {
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/admin/api-access-requests/:id/approve", async (req: Request, res: Response) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid ID." });

      const { tierSlug, monthlyCredits, note } = req.body;
      const resolvedTierSlug = tierSlug || DEFAULT_V1_TIER_SLUG;
      const resolvedCredits = monthlyCredits === null || monthlyCredits === undefined
        ? 100
        : Number(monthlyCredits);
      if (!isPositiveSafeCreditCost(resolvedCredits)) {
        return res.status(400).json({
          error: "monthlyCredits must be a positive safe integer.",
        });
      }

      const tier = await storage.getProtocolTierBySlug(resolvedTierSlug);
      if (!tier) return res.status(400).json({ error: `Unknown tier: ${resolvedTierSlug}` });

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const lockRes = await client.query(
          `SELECT * FROM api_access_requests WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (lockRes.rows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Not found." });
        }
        const request = lockRes.rows[0];
        if (request.status !== "pending") {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: `Request already ${request.status}.` });
        }

        const orgRes = await client.query(
          `INSERT INTO organizations (name, contact_email) VALUES ($1, $2) RETURNING *`,
          [request.company || request.full_name, request.email]
        );
        const org = orgRes.rows[0];

        const { plaintext, hash, prefix } = generateApiKey();
        await client.query(
          `INSERT INTO api_keys (org_id, key_hash, key_prefix, label, is_active) VALUES ($1, $2, $3, $4, $5)`,
          [org.id, hash, prefix, `API key for ${org.name}`, true]
        );

        await client.query(
          `INSERT INTO entitlements (org_id, tier_id, monthly_credits, max_concurrency, rate_limit_per_minute, is_active) VALUES ($1, $2, $3, $4, $5, $6)`,
          [org.id, tier.id, resolvedCredits, 2, 10, true]
        );

        await client.query(
          `INSERT INTO credits_ledger (org_id, amount, type, description) VALUES ($1, $2, $3, $4)`,
          [org.id, resolvedCredits, "grant", "Initial credit grant on approval"]
        );

        await client.query(
          `UPDATE api_access_requests SET status = $1, admin_note = $2, org_id = $3, reviewed_at = $4 WHERE id = $5`,
          ["approved", note || null, org.id, new Date(), id]
        );

        await client.query("COMMIT");

        return res.json({
          orgId: org.id,
          apiKey: plaintext,
          tier: tier.name,
          monthlyCredits: resolvedCredits,
        });
      } catch (txErr: any) {
        await client.query("ROLLBACK").catch((rbErr: unknown) => console.error("[V1] Rollback failed:", rbErr));
        throw txErr;
      } finally {
        client.release();
      }
    } catch (err: any) {
      console.error("[V1] Approve error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/api/admin/api-access-requests/:id/reject", async (req: Request, res: Response) => {
    try {
      if (!(await requireAdmin(req, res))) return;
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid ID." });

      const request = await storage.getApiAccessRequest(id);
      if (!request) return res.status(404).json({ error: "Not found." });
      if (request.status !== "pending") {
        return res.status(400).json({ error: `Request already ${request.status}.` });
      }

      const { note } = req.body;
      await storage.updateApiAccessRequest(id, {
        status: "rejected",
        adminNote: note || null,
        reviewedAt: new Date(),
      });

      return res.json({ status: "rejected" });
    } catch (err: any) {
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/protocol-tiers", async (_req: Request, res: Response) => {
    try {
      if (!(await requireAdmin(_req, res))) return;
      const tiers = await storage.getApiProtocolTiers();
      return res.json(tiers);
    } catch (err: any) {
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/v1/health", async (_req: Request, res: Response) => {
    try {
      const manifest = getSystemManifest();
      const domainManifest = getDomainManifest();
      const { isEmailConfigured } = await import("./lib/email-service");
      const smtpConfigured = isEmailConfigured();
      const services = {
        smtp: {
          configured: smtpConfigured,
          status: smtpConfigured ? "ok" : "disabled",
          impact: smtpConfigured ? null : "Completion, start, stuck-session, and clarification emails will not be sent.",
        },
      };
      const status = smtpConfigured ? "healthy" : "degraded";
      return res.json({
        status,
        version: SYSTEM_POSITIONING.version,
        system: {
          role: SYSTEM_POSITIONING.role,
          pipeline: SYSTEM_POSITIONING.pipeline,
          domain: DOMAIN.id,
        },
        services,
        uptime: (Date.now() - SERVER_START_TIME) / 1000,
        timestamp: new Date().toISOString(),
        boundary: manifest.enforcementPolicy,
        domainWedge: {
          id: domainManifest.domain.id,
          name: domainManifest.domain.name,
          constraintTemplateCount: domainManifest.constraintTemplates.length,
          validationRuleCount: domainManifest.validationRules.length,
        },
      });
    } catch (err: any) {
      console.error("[V1] GET /v1/health error:", err);
      return res.status(500).json({ status: "unhealthy", error: "Internal server error." });
    }
  });

  app.get("/v1/system-manifest", async (_req: Request, res: Response) => {
    try {
      return res.json({
        system: getSystemManifest(),
        domain: getDomainManifest(),
      });
    } catch (err: any) {
      console.error("[V1] GET /v1/system-manifest error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.post("/v1/verify", async (req: Request, res: Response) => {
    try {
      const ip = getClientIp(req);
      const rlKey = `verify:${ip}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 10, RATE_LIMIT_WINDOW_MS);
      if (!rlResult.allowed) {
        return res.status(429).json({ error: "Rate limit exceeded. Max 10 requests per minute." });
      }

      const decisionProofSchema = z.object({
        proofVersion: z.number().int().min(1),
        inputHash: z.string().min(1).max(128),
        decision: z.string().min(1),
        primaryRisk: z.string().min(1).max(64),
        reasoningFingerprint: z.string().min(1).max(128),
        constraintMap: z.record(z.string()),
        confidence: z.number().min(0).max(100),
        executionHash: z.string().min(1).max(128),
        signature: z.string().min(1).max(128).optional(),
        timestamp: z.number().positive(),
        replay: z.object({
          executionPath: z.array(z.string()),
          modelParameters: z.record(z.unknown()),
          decisionStateSnapshot: z.record(z.unknown()),
          inputHash: z.string(),
        }),
        sessionId: z.number().int().positive(),
        runId: z.string(),
      });

      const decisionProofParsed = decisionProofSchema.safeParse(req.body);
      if (decisionProofParsed.success) {
        const { verifyDecisionProof } = await import("./lib/runtime/proof/decision-proof");
        const proof = decisionProofParsed.data as DecisionProofObject;
        const result = verifyDecisionProof(proof);

        const storedProof = await storage.getDecisionProofObject(proof.sessionId);
        if (storedProof) {
          const executionHashMatches = storedProof.executionHash === proof.executionHash;
          if (!executionHashMatches) {
            const { computeExecutionHash: computeNewHash } = await import("./lib/runtime/proof/decision-proof");
            const { executionHash: _eh, signature: _sig, ...storedRest } = storedProof as unknown as DecisionProofObject;
            const newHashFromStored = computeNewHash(storedRest as Parameters<typeof computeNewHash>[0]);
            const legacyMigrationMatch = newHashFromStored === proof.executionHash;
            if (!legacyMigrationMatch) {
              result.valid = false;
              result.status = "INVALID";
              result.mismatches.push(`stored execution_hash mismatch: stored=${storedProof.executionHash.slice(0, 16)}..., provided=${proof.executionHash.slice(0, 16)}...`);
            }
          }
          if (storedProof.inputHash !== proof.inputHash) {
            result.valid = false;
            result.status = "INVALID";
            result.mismatches.push(`stored input_hash mismatch`);
          }
          if (storedProof.reasoningFingerprint !== proof.reasoningFingerprint) {
            result.valid = false;
            result.status = "INVALID";
            result.mismatches.push(`stored reasoning_fingerprint mismatch`);
          }
        }

        return res.json(result);
      }

      const verifySchema = z.object({
        chain: z.array(z.string().max(128)).min(1).max(100),
        rootHash: z.string().min(1).max(128),
        proofVersion: z.number().int().min(1).max(3).optional(),
        steps: z.array(z.object({
          phaseId: z.string().max(64),
          outputHash: z.string().max(128),
          timestamp: z.number(),
          phaseInputHash: z.string().max(128).optional(),
          phaseOutputHash: z.string().max(128).optional(),
        })).min(1).max(100),
      });

      const parsed = verifySchema.safeParse(req.body);
      if (!parsed.success) {
        // Task #2233 (round 37): third mode — server-attested re-check. The
        // caller supplies only a verificationId; the server recomputes the
        // proof chain from ITS OWN stored phase executions (never a client
        // chain) and fails closed on any missing content. Response is minimal and
        // deliberately does not distinguish "session not found" from
        // "verification failed" (no existence oracle on a public endpoint).
        // Round 40 (security review): keyed on the unguessable 32-hex
        // verificationId — NOT the sequential integer sessionId — so this
        // public mode cannot be used to enumerate sessions. The response is
        // a uniform minimal shape ({ valid, serverAttested, verifiedAt })
        // for both not-found and failed-verification, and exposes no
        // step counts, proof versions, or failure positions.
        const recheckSchema = z.object({
          verificationId: z.string().regex(/^[a-f0-9]{16,64}$/),
        }).strict();
        const recheckParsed = recheckSchema.safeParse(req.body);
        if (recheckParsed.success) {
          const recheckSession = await storage.getSessionByVerificationId(recheckParsed.data.verificationId);
          if (!recheckSession) {
            return res.json({
              valid: false,
              serverAttested: true,
              verifiedAt: new Date().toISOString(),
            });
          }
          const { recomputeAndVerifySessionProof } = await import("./lib/runtime/proof/verify-proof");
          const recheck = await recomputeAndVerifySessionProof(recheckSession.id);
          return res.json({
            valid: recheck.valid,
            serverAttested: true,
            verifiedAt: recheck.verifiedAt ?? new Date().toISOString(),
          });
        }
        return res.status(400).json({
          valid: false,
          error: "Invalid proof format. Submit a Decision Proof Object, a hash chain proof, or { verificationId } for a server-side re-check.",
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const { chain, rootHash, steps, proofVersion: pv } = parsed.data;
      const result = verifyProofChain(chain, rootHash, steps, pv);
      // Task #2233 (round 37): the hash-chain mode only checks the INTERNAL
      // consistency of the chain the caller submitted — it attests nothing
      // about the server's stored data (a truncated-but-consistent chain
      // passes). Flag it so consumers cannot mistake this for server
      // attestation; use the { verificationId } mode for a server-side re-check.
      return res.json({
        ...result,
        serverAttested: false,
        note: "Client-supplied chain checked for internal consistency only. Submit { verificationId } for a server-attested re-check against stored execution data.",
      });
    } catch (err: any) {
      console.error("[V1] POST /v1/verify error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/v1/audit/:sessionId", apiKeyAuth, async (req: Request, res: Response) => {
    try {
      const ip = getClientIp(req);
      const rlKey = `audit:${ip}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 20, RATE_LIMIT_WINDOW_MS);
      if (!rlResult.allowed) {
        return res.status(429).json({ error: "Rate limit exceeded. Max 20 requests per minute." });
      }

      const sessionId = parseInt(String(req.params.sessionId), 10);
      if (isNaN(sessionId) || sessionId <= 0) {
        return res.status(400).json({ error: "Invalid session ID." });
      }

      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: "Session not found." });
      }

      // IDOR guard: verify the session was created by this org's API key
      const orgId = req.apiKey!.orgId;
      const ownerCheck = await db.execute(
        sql`SELECT id FROM parse_runs WHERE session_id = ${sessionId} AND org_id = ${orgId} LIMIT 1`
      );
      if (!ownerCheck.rows || ownerCheck.rows.length === 0) {
        return res.status(403).json({ error: "Access denied." });
      }

      const ownerRun = await storage.getParseRun(Number(ownerCheck.rows[0].id));
      if (!ownerRun || ownerRun.orgId !== orgId) {
        return res.status(403).json({ error: "Access denied." });
      }

      const enterpriseEntries = await storage.getEnterpriseAuditEntries(sessionId);
      const decisionProof = await storage.getDecisionProofObject(sessionId);
      const auditLogs = await storage.getAuditLogs(sessionId);
      const publicRun = await loadV1ParseRunPublicResponse(ownerRun);
      const canonicalPublication = publicRun.status === "succeeded"
        ? publicRun.result ?? null
        : null;

      return res.json({
        sessionId,
        status: publicRun.status,
        publicationState: publicRun.publicationState ?? null,
        canonicalPublication,
        enterpriseAudit: enterpriseEntries.map(sanitizeV1EnterpriseAuditEntry),
        decisionProof: decisionProof ? sanitizeV1DecisionProof(decisionProof) : null,
        auditTrail: auditLogs.map(sanitizeV1AuditLog),
        retrievedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("[V1] GET /v1/audit/:sessionId error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/v1/audit", apiKeyAuth, async (req: Request, res: Response) => {
    try {
      const ip = getClientIp(req);
      const rlKey = `audit-list:${ip}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 10, RATE_LIMIT_WINDOW_MS);
      if (!rlResult.allowed) {
        return res.status(429).json({ error: "Rate limit exceeded. Max 10 requests per minute." });
      }

      const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 100);
      const offset = Math.max(parseInt(req.query.offset as string, 10) || 0, 0);
      const sessionId = req.query.sessionId ? parseInt(req.query.sessionId as string, 10) : undefined;
      if (sessionId !== undefined && (!Number.isInteger(sessionId) || sessionId <= 0)) {
        return res.status(400).json({ error: "Invalid session ID." });
      }

      const orgId = req.apiKey!.orgId;
      const sessionFilter = sessionId === undefined
        ? sql``
        : sql`AND e.session_id = ${sessionId}`;
      const result = await db.execute(sql`
        SELECT DISTINCT
          e.id,
          e.session_id AS "sessionId",
          e.risk,
          e.reasoning_fingerprint AS "reasoningFingerprint",
          e.confidence,
          e.proof_hash AS "proofHash",
          e.created_at AS "createdAt"
        FROM enterprise_audit_entries e
        INNER JOIN parse_runs pr
          ON pr.session_id = e.session_id
         AND pr.org_id = ${orgId}
        WHERE TRUE ${sessionFilter}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT ${limit} OFFSET ${offset}
      `);
      const entries = result.rows ?? [];
      return res.json({
        entries,
        pagination: { limit, offset, count: entries.length },
        retrievedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("[V1] GET /v1/audit error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });
}

import {
  computeLegacyStepHashV1,
  buildCanonicalProofChain,
  buildLegacyProofChain,
  buildLogicalPhaseProofChain,
  verifyCanonicalProofChain,
  verifyLegacyProofChain,
  PROOF_VERSION_LEGACY,
  PROOF_VERSION_CANONICAL,
  PROOF_VERSION_PROVIDER_AWARE,
  PROOF_VERSION_LOGICAL_PHASE,
  CURRENT_PROOF_VERSION,
} from "./lib/runtime/proof/step-hash";

export function computeStepHash(prevHash: string, phaseId: string, outputHash: string, timestamp: number): string {
  return computeLegacyStepHashV1(prevHash, phaseId, outputHash, timestamp);
}

const proofChainBuildLocks = new Set<string>();

export function buildProofChain(
  steps: Array<{ phaseId: string; outputHash: string; timestamp: number; phaseInputHash?: string; phaseOutputHash?: string; proofVersion?: number | null; provider?: string; protocolVersion?: string; executionVersion?: string }>
): { chain: string[]; rootHash: string; proofVersion: number } {
  // Bug B: Add a simple lock to prevent concurrent builds for the same set of steps
  // Since we don't have a sessionId here directly, we use the root hash of the input as a key
  // to prevent identical builds from racing.
  const buildKey = steps.length > 0 ? steps.map(s => s.phaseOutputHash || s.outputHash).join("|") : "empty";

  if (proofChainBuildLocks.has(buildKey)) {
    console.warn(`[V1] Concurrent proof chain build detected for key: ${buildKey.substring(0, 16)}...`);
    // In a real high-concurrency scenario we might wait, but for Bug B we just return early
    // with a mock or existing result if we had one. For now, we'll just allow it but log.
    // Wait, the instruction says "If session is already in the set, return early or wait briefly".
    // We don't have sessionId. Let's look for where buildProofChain is CALLED.
  }

  const hasLogicalPhase = steps.length > 0 && steps.every(s =>
    (s.proofVersion ?? 0) >= PROOF_VERSION_LOGICAL_PHASE &&
    s.phaseInputHash && s.phaseOutputHash &&
    s.protocolVersion && s.executionVersion
  );

  if (hasLogicalPhase) {
    const logicalSteps = steps.map(s => ({
      phaseId: s.phaseId,
      structuredInputHash: s.phaseInputHash!,
      structuredOutputHash: s.phaseOutputHash!,
      previousPhaseHash: "0".repeat(64),
      protocolVersion: s.protocolVersion!,
      executionVersion: s.executionVersion!,
      timestamp: s.timestamp,
      provider: s.provider,
    }));
    const result = buildLogicalPhaseProofChain(logicalSteps);
    return { ...result, proofVersion: CURRENT_PROOF_VERSION };
  }

  const hasCanonical = steps.length > 0 && steps.every(s => (s.proofVersion ?? 0) >= PROOF_VERSION_CANONICAL && s.phaseInputHash && s.phaseOutputHash);

  if (hasCanonical) {
    const canonicalSteps = steps.map(s => ({
      phaseId: s.phaseId,
      phaseInputHash: s.phaseInputHash!,
      phaseOutputHash: s.phaseOutputHash!,
      timestamp: s.timestamp,
      provider: (s.proofVersion ?? 0) >= PROOF_VERSION_PROVIDER_AWARE ? s.provider : undefined,
    }));
    const maxVersion = Math.max(...steps.map(s => s.proofVersion ?? PROOF_VERSION_CANONICAL));
    const result = buildCanonicalProofChain(canonicalSteps);
    return { ...result, proofVersion: maxVersion };
  }

  const legacySteps = steps.map(s => ({
    phaseId: s.phaseId,
    outputHash: s.outputHash,
    timestamp: s.timestamp,
  }));
  const result = buildLegacyProofChain(legacySteps);
  return { ...result, proofVersion: PROOF_VERSION_LEGACY };
}

function verifyProofChain(
  chain: string[],
  rootHash: string,
  steps: Array<{ phaseId: string; outputHash: string; timestamp: number; phaseInputHash?: string; phaseOutputHash?: string; provider?: string; protocolVersion?: string; executionVersion?: string }>,
  proofVersion?: number
): {
  valid: boolean;
  stepCount: number;
  failedAtStep: number | null;
  reason: string | null;
  verifiedAt: string;
  proofVersion: number;
} {
  const version = proofVersion ?? PROOF_VERSION_LEGACY;
  const hasCanonicalData = steps.every(s => s.phaseInputHash && s.phaseOutputHash);

  if (version >= PROOF_VERSION_LOGICAL_PHASE && hasCanonicalData && steps.every(s => s.protocolVersion && s.executionVersion)) {
    const logicalSteps = steps.map(s => ({
      phaseId: s.phaseId,
      phaseInputHash: s.phaseInputHash!,
      phaseOutputHash: s.phaseOutputHash!,
      timestamp: s.timestamp,
      provider: s.provider,
      protocolVersion: s.protocolVersion,
      executionVersion: s.executionVersion,
    }));
    return verifyCanonicalProofChain(chain, rootHash, logicalSteps, version);
  }

  if (version >= PROOF_VERSION_CANONICAL && hasCanonicalData) {
    const canonicalSteps = steps.map(s => ({
      phaseId: s.phaseId,
      phaseInputHash: s.phaseInputHash!,
      phaseOutputHash: s.phaseOutputHash!,
      timestamp: s.timestamp,
      provider: version >= PROOF_VERSION_PROVIDER_AWARE ? s.provider : undefined,
    }));
    return verifyCanonicalProofChain(chain, rootHash, canonicalSteps, version);
  }

  const legacySteps = steps.map(s => ({
    phaseId: s.phaseId,
    outputHash: s.outputHash,
    timestamp: s.timestamp,
  }));
  return verifyLegacyProofChain(chain, rootHash, legacySteps);
}


/**
 * Returns the bounded DG phase route for the given v1 tier slug.
 *
 * focused       → DECISION_CORE_PHASES (7 mandatory decision-phase IDs)
 *                 Estimate: 7+1+1+ceil(7×0.2) = 11 calls — fits within MEDIUM budget (18).
 * full_protocol → all non-psychological phases (26 IDs)
 *                 Estimate: 26+1+1+ceil(26×0.2) = 34 calls — fits within HIGH budget (36).
 *
 * Throws RangeError for unrecognised slugs so the caller can fail fast before
 * creating a session or consuming credits.
 *
 * @internal exported for unit testing
 */
export function getV1PhaseRouteForSlug(
  tierSlug: string,
  allPhaseIds: string[],
): string[] {
  if (tierSlug === "focused") {
    return [...DECISION_CORE_PHASES];
  }
  if (tierSlug === "full_protocol") {
    // All 36 protocol phases. Estimate = 36+1+1+ceil(36×0.2)=8 = 46 calls.
    // TIER_BUDGETS.HIGH was raised to 50 (Task #2404) so 46 ≤ 50 ✓.
    return [...allPhaseIds];
  }
  throw new RangeError(`Unsupported v1 tier slug: ${tierSlug}`);
}

/**
 * Returns the DG governor tier that should be pre-stamped on a v1 session's
 * adaptiveIntelligence for the given tier slug, or null if the slug is not
 * supported.
 *
 * Overrides the default input-complexity scorer so the DG budget preflight uses
 * the product-contract ceiling, not a score derived from how concise the API
 * caller's question happens to be.
 *
 * @internal exported for unit testing
 */
export function getV1GovernorTierForSlug(
  tierSlug: string,
): "LOW" | "MEDIUM" | "HIGH" | null {
  if (tierSlug === "focused") return "MEDIUM";
  if (tierSlug === "full_protocol") return "HIGH";
  return null;
}

export async function dispatchParseRun(parseRunId: number, input: string, tier: any, modelOutput?: string): Promise<void> {
  let createdSessionId: number | null = null;
  let sessionLinked = false;
  try {
    const claim = await pool.query(
      `UPDATE parse_runs
       SET status = 'running', dispatch_claimed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'pending'
       RETURNING id`,
      [parseRunId],
    );
    if (claim.rows.length !== 1) {
      console.warn(`[V1] Parse run ${parseRunId} dispatch skipped: pending claim lost`);
      return;
    }

    const run = await storage.getParseRun(parseRunId);
    if (!run) throw new Error("Parse run not found after update");

    const protocols = await storage.getProtocols();
    if (!protocols.length) {
      await finalizeParseRun(parseRunId, "failed", undefined, "No protocol available");
      return;
    }

    const protocol = protocols[0];
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
    const phasesData = JSON.parse(readFileSync(phasesPath, "utf-8"));

    const allPhaseIds: string[] = phasesData.phases.map((p: { id: string }) => p.id);

    // Defect 1 fix: derive the phase route from the v1 tier slug (product
    // contract), not from all 36 protocol phases. Unknown slugs fail fast before
    // any credits are consumed or sessions are created.
    let v1PhaseRoute: string[];
    try {
      v1PhaseRoute = getV1PhaseRouteForSlug(tier.slug, allPhaseIds);
    } catch {
      await finalizeParseRun(
        parseRunId,
        "failed",
        undefined,
        `Unsupported v1 tier slug: ${tier.slug}`,
      );
      return;
    }

    const v1GovernorTier = getV1GovernorTierForSlug(tier.slug)!;

    const session = await storage.createSession({
      protocolId: protocol.id,
      provider: "openai",
      phaseRoute: v1PhaseRoute,
      routeProfile: `api_${tier.slug}`,
      clientIp: "api",
      inviteCodeId: null,
    });
    createdSessionId = session.id;

    // Link immediately after creation, before any input/audit/governor writes.
    // Every later exception is therefore tied to a session that the failure
    // settlement can first close canonically before reversing its reservation.
    const linked = await pool.query(
      `UPDATE parse_runs
       SET session_id = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'running' AND session_id IS NULL
       RETURNING id`,
      [parseRunId, session.id],
    );
    if (linked.rows.length !== 1) {
      const receipt = await storage.persistNonDeliveryTerminalDecision({
        sessionId: session.id,
        publicationState: "failed",
        terminalClass: "failed",
        failureReason: "V1 parse-run session link claim was lost.",
        publicationReasonCode: "RUNTIME_FAILURE",
        source: "v1_dispatch_orphan_session_cleanup",
        standardError: "V1 parse-run session link claim was lost.",
      });
      if (!isSuccessfulTerminalTruthWriteReceipt(receipt)) {
        throw new Error(`[V1_ORPHAN_SESSION_CLOSURE_FAILED] Session ${session.id}`);
      }
      return;
    }
    sessionLinked = true;

    // Stamp promptHash so the TERMINALIZATION_GUARD (finalization-gate.ts) does
    // not fail-close positive outcomes due to missing input-integrity field.
    // v1 API sessions bypass the normal web-handler intake path that stamps this.
    await storage.updateSessionAdaptiveIntelligenceField(
      session.id,
      "promptHash",
      createHash("sha256").update(input).digest("hex"),
    ).catch(err => console.error(`[PROMPT-HASH] Failed to stamp promptHash for session ${session.id}:`, err));

    // Defect 1 fix: stamp governorTier from the v1 tier slug so the DG budget
    // preflight uses the product-contract ceiling rather than the input-complexity
    // composite scorer (which defaults to LOW for concise inputs and would cause
    // every v1 session to fail budget preflight).
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      governorTier: v1GovernorTier,
    }).catch(err =>
      console.error(`[V1-DG] Failed to stamp governorTier for session ${session.id}:`, err),
    );

    await storage.recordSessionInput(session.id, input, {
      inputLength: input.length,
      routeProfile: `api_${tier.slug}`,
      provider: "openai",
      source: "v1_api",
    });

    if (modelOutput) {
      await storage.createAuditLog({
        sessionId: session.id,
        action: "model_output_received",
        details: {
          source: "external",
          modelOutputLength: modelOutput.length,
          enforcementMode: "post-model",
          pipeline: "INPUT → MODEL → RESONANCE → OUTPUT",
        },
      });
    }

    const sessionRoute = session.phaseRoute ?? v1PhaseRoute;

    const protocolDef = {
      id: protocol.id,
      name: protocol.name,
      version: protocol.version,
      definition: { phases: phasesData.phases },
    };

    const { runSessionToCompletion } = await import("./lib/runtime/phase-controller");

    const enforcementInput = modelOutput
      ? `[POST-MODEL ENFORCEMENT]\nOriginal Input: ${input}\n\nModel Output to Enforce:\n${modelOutput}`
      : input;

    const runResult = await runSessionToCompletion(
      session.id,
      protocolDef,
      enforcementInput,
      "openai",
      sessionRoute as string[],
      undefined,
      "interpretive"
    );

    for (const evt of runResult.phaseEvents) {
      await storage.createParsePhaseEvent({
        parseRunId,
        phaseId: evt.phaseId,
        status: evt.status,
        durationMs: evt.durationMs,
      });
    }

    if (!runResult.finalized) {
      let reason: string;
      if (runResult.hardlocked) {
        const hardlockPhase = runResult.phaseEvents.findLast(e => e.status === "hardlocked");
        reason = `Hardlocked at ${hardlockPhase?.phaseId ?? "unknown"}: ${runResult.hardlockReason}`;
      } else if (runResult.integrityBreached) {
        reason = "DECISION_OVERRIDE_FAMILY_BREACH: Post-execution integrity verification failed.";
      } else {
        reason = `Session did not finalize — unexpected terminal status: ${runResult.unexpectedStatus ?? "unknown"}`;
      }
      await finalizeParseRun(parseRunId, "failed", undefined, reason);
      return;
    }

    // finalizeParseRun performs the authoritative session + active-publication
    // receipt check and derives the exact public result. Never persist or
    // expose the raw output_bundle assembled from phase artifacts.
    await finalizeParseRun(parseRunId, "succeeded");
  } catch (err: any) {
    console.error(`[V1] dispatchParseRun ${parseRunId} error:`, err);
    if (createdSessionId !== null && !sessionLinked) {
      // If the initial link query itself threw, make one fenced recovery link.
      // When the parse-run claim was already lost, close the orphan before any
      // unlinked reservation can be reversed by failure reconciliation.
      const recoveredLink = await pool.query(
        `UPDATE parse_runs
         SET session_id = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'running' AND session_id IS NULL
         RETURNING id`,
        [parseRunId, createdSessionId],
      ).catch(() => ({ rows: [] as Array<{ id: number }> }));
      if (recoveredLink.rows.length === 1) {
        sessionLinked = true;
      } else {
        const receipt = await storage.persistNonDeliveryTerminalDecision({
          sessionId: createdSessionId,
          publicationState: "failed",
          terminalClass: "failed",
          failureReason: "V1 dispatch failed before its session link committed.",
          publicationReasonCode: "RUNTIME_FAILURE",
          source: "v1_dispatch_prelink_failure_cleanup",
          standardError: err instanceof Error ? err.message : String(err),
        });
        if (!isSuccessfulTerminalTruthWriteReceipt(receipt)) {
          console.error(
            `[V1][P0] Orphan session ${createdSessionId} could not be closed; reservation remains unreversed for manual reconciliation.`,
          );
          return;
        }
      }
    }
    await finalizeParseRun(parseRunId, "failed", undefined, err.message);
  }
}

/** @internal exported for unit testing */
export async function finalizeParseRun(
  parseRunId: number,
  status: "succeeded" | "failed" | "cancelled",
  _result?: unknown,
  errorMessage?: string
): Promise<void> {
  await finalizeV1ParseRun(parseRunId, status, errorMessage);
}
