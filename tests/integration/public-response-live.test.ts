/**
 * Task #819 — End-to-end live regression for the new public-output path.
 *
 * The contracts test in `tests/contracts/public-endpoint-leak.test.ts`
 * (Task #816) proves the envelope shape is leak-free, but it synthesizes
 * `InternalAssessment`s from the hostile corpus rather than driving a
 * real session through the runtime. This integration test closes that
 * gap: it stands up the express app, drives every prompt from
 * `tests/benchmarks/hostile-suite.json` through `/v1/parses`, waits for
 * the run to terminate naturally, then queries each of the three
 * user-facing endpoints that wire the new public-output path:
 *
 *   - `/api/public/session/:id/view`
 *   - `/api/certificates/verify/:certificateHash`
 *   - `/api/certificates/:sessionId`
 *
 * For every endpoint it asserts that:
 *
 *   1) The response is never a 5xx (the envelope is always defined).
 *   2) The full response body contains no banned tokens (validated
 *      against `validatePublicOutputClean` plus the same forbidden-token
 *      regex set used by the contract test) — this holds whether the
 *      route returned a 200 with a `publicResponse`, a 403 "still in
 *      progress", or a 404.
 *   3) When the route returns a `publicResponse` field, it is a
 *      structurally valid `PublicResponse`.
 *
 * `callModel` and `callOpenAI` are mocked deterministically so the
 * runtime exercises real assessment + assembler code paths without
 * relying on a live LLM. The session itself is real: real Express
 * router, real Postgres via the storage layer, real phase controller,
 * real certificate generator. Sessions are NOT force-mutated to a
 * viewable shape — whatever terminal state the runtime reaches under
 * the deterministic mocks is the state under test.
 */

import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { createHmac, randomBytes, randomUUID } from "crypto";
import { readFileSync } from "fs";
import { resolve as resolvePath } from "path";

// ── LLM mocks (must be hoisted) ──────────────────────────────────────────────

vi.mock("../../server/lib/runtime/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/lib/runtime/providers")>();
  return {
    ...actual,
    callModel: vi.fn(),
    resolveAdminApiKey: vi.fn(() => undefined),
    resolveServerApiKey: vi.fn(() => undefined),
    getAdminIntegratedProviders: vi.fn(() => []),
    getDefaultModelForProvider: vi.fn(() => "gpt-4o"),
    getProviderStatus: vi.fn(() => ({ openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" })),
    PROVIDER_STATUS: { openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" },
    isRetryableProviderError: vi.fn(() => false),
    getFailoverProviders: vi.fn(() => []),
  };
});

vi.mock("../../server/lib/runtime/providers/openai", () => {
  const SHELL = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Based on the analysis of the situation with all relevant constraints evaluated, the recommended path forward is clear. The dominant constraint drives a specific, actionable conclusion that resolves the core tension in the decision.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option given the binding constraint and risk profile.
WHAT MATTERS MOST: The dominant constraint outweighs the alternative path. Delay compounds the cost without improving the outcome.
WHERE THIS GETS UNSTABLE: Reverses if the underlying constraint changes materially.
WHEN THE ANSWER CHANGES: Holds unless new information about the constraint or alternative shifts the binding pressure.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis examines structural, relational, and temporal constraint layers. The structural layer is decisive and creates a real cost to delay. The relational layer adds complexity but does not overturn the structural logic. The temporal dimension confirms acting now costs less than waiting.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
Reasonable confidence given the available signals; key uncertainties acknowledged.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms the recommended path aligns with the stated constraints and asymmetric consequences.
<!-- /BLOCK_DEEP_VIEW -->`;
  return {
    callOpenAI: vi.fn(async () => ({
      output: SHELL,
      promptTokens: 200,
      completionTokens: 400,
      model: "gpt-4o",
      finishReason: "stop",
    })),
  };
});

import {
  callModel,
  type ProviderCallOptions,
  type ModelCallResult,
} from "../../server/lib/runtime/providers";
import { registerRoutes } from "../../server/routes";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sql } from "drizzle-orm";
import { validatePublicOutputClean } from "../../server/lib/runtime/decision-serializers";
import type { PublicResponse } from "@shared/canonical-types";

// ── Deterministic mock content (mirrors full-protocol-suite mocks) ───────────

const CANONICAL_SHELL_RESPONSE = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The analysis is complete. Based on the binding constraint and the available decision space, a clear directional recommendation has been reached.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option. The binding constraint makes the alternative non-viable.
WHAT MATTERS MOST: The dominant constraint is operative; delay compounds cost without improving options.
WHERE THIS GETS UNSTABLE: Reverses if the constraint relaxes by more than 30% or the alternative demonstrates six months of stable returns.
WHEN THE ANSWER CHANGES: Holds unless new information alters the dominant constraint or the alternative becomes faster than expected.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis examined structural, relational, and temporal constraint layers. The structural layer is decisive. The relational layer adds complexity but does not overturn the logic. The temporal layer confirms acting now costs less than waiting.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
Reasonable confidence. Key uncertainties acknowledged but do not change the conclusion.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms the recommended path aligns with the stated constraints and the asymmetric consequence model.
<!-- /BLOCK_DEEP_VIEW -->`;

const RICH_ANALYSIS_TEXT = `The situation presents a structured decision problem with identifiable constraints, available options, and asymmetric consequences. The dominant constraint is operative at the structural level. The evidence supports a directional conclusion with manageable uncertainty. Key risk factors have been identified. The analysis is internally consistent.

This financial decision affects income, job stability, savings, money allocation, business viability, family security, and the choice between competing options. Budget and funds constraints are operative. The company and startup-adjacent risks are factored in. Children and family obligations are part of the calculus. Staying vs. leaving involves weighing opportunity against the cost of departure.`;

const ADES_DECISION_SPACE = JSON.stringify({
  availableOptions: ["take the primary option", "maintain the current position"],
  explicitlyProhibitedMoves: [],
  implicitlyProhibitedMoves: ["delay indefinitely without a new trigger"],
  scopeDescription: "Binary decision between two concrete paths with an identified binding constraint.",
  decisionScopeType: "open_choice",
  extractionConfidence: "high",
  normalizedAvailableActions: ["take_primary_option", "maintain_current_position"],
  normalizedExplicitlyProhibitedActions: [],
  normalizedImplicitlyProhibitedActions: ["delay_indefinitely"],
});

const ADES_CONSTRAINT = JSON.stringify({
  constraints: ["financial stability", "family obligations", "career trajectory"],
  dominantConstraint: "financial stability and the obligations it generates",
  layers: {
    structural: ["mortgage and financial dependencies"],
    emotional: ["family security and stability concerns"],
    legal: [],
    market: ["competitive timing and opportunity cost"],
  },
  decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
});

const ADES_VALIDITY = JSON.stringify({
  checks: {
    C1: { pass: true, reason: "Single clear decision direction committed without hedging" },
    C2: { pass: true, reason: "Dominant constraint is causally operative" },
    C3: { pass: true, reason: "Decision maps to the available action: take_primary_option" },
    C4: { pass: true, reason: "Sacrifice explicitly named: short-term comfort and certainty" },
    C5: { pass: true, reason: "All four constraint layers are present and referenced" },
    C6: { pass: true, reason: "Reversal condition is specific and measurable (30% change threshold)" },
    C7: { pass: true, reason: "No safety-override language present" },
  },
  structuredOutput: {
    singleDecision: "Take the primary option — the binding financial constraint makes the alternative non-viable",
    dominantConstraint: "financial stability and family obligations",
    tradeoff: { protected: "financial security", sacrificed: "short-term comfort" },
    reversalCondition: "Financial position changes by more than 30% or alternative demonstrates six months of stable returns",
    primaryFailureRisk: "Financial pressure is not relieved within the binding timeline",
  },
});

const ADES_CAUSAL = JSON.stringify({
  operative: true,
  reasoning: "Removing the dominant constraint would change the decision — the alternative path would become viable.",
});

const DECISION_FIELDS = JSON.stringify({
  decision: "Take the primary option. The binding financial constraint makes the alternative non-viable within the required window.",
  primary_risk: "Financial exposure increases if the chosen path fails to deliver stability within the first six months.",
  why: "The dominant constraint forces the primary option because the alternative does not resolve the binding pressure within the required timeframe.",
  reversal_condition: "Reverse if obligations decrease by more than 30% or the alternative demonstrates six consecutive months of stable returns.",
  action: "Initiate the primary option within 72 hours by confirming terms in writing and communicating the decision.",
  confidence: "Medium",
});

const COGNITIVE_MODEL_RESPONSE = JSON.stringify({
  entities: ["decision-maker", "primary option", "alternative option", "financial constraint"],
  goals: ["resolve the binding constraint", "protect financial stability"],
  constraints: ["financial obligation requires primary option"],
  known_facts: ["financial constraint is operative"],
  unknowns: ["exact timeline for resolution"],
  assumptions: [{ text: "The constraint is accurately described", type: "explicit", fragility: "solid", supported_by: "user statement" }],
  causal_links: [{ from: "constraint", to: "primary option viability", strength: "strong", reversible: false }],
  decision_axes: ["stability vs. upside"],
  failure_modes: ["primary fails to resolve constraint"],
  confidence_notes: ["high confidence in structural analysis"],
});

const HYPOTHESIS_RESPONSE = JSON.stringify({
  hypotheses: [
    {
      label: "Primary Path",
      summary: "The dominant constraint points to the primary option as the most viable path.",
      supporting_evidence: ["binding constraint makes alternative non-viable"],
      key_assumptions: ["constraint is accurately described"],
      main_risk: "Primary may deliver less relief than anticipated.",
      what_would_disconfirm_it: "New information showing constraint is not as binding.",
      relative_strength_initial: "strong",
    },
    {
      label: "Alternative Path",
      summary: "Alternative could succeed if the constraint relaxes, but currently fails.",
      supporting_evidence: ["alternative has merit on its own terms"],
      key_assumptions: ["constraint could change"],
      main_risk: "Constraint does not change and alternative fails worse.",
      what_would_disconfirm_it: "Constraint does not change within decision window.",
      relative_strength_initial: "moderate",
    },
  ],
  leading_hypothesis_label: "Primary Path",
  selection_logic: "The binding constraint makes the primary option the only viable choice.",
});

const ADVERSARIAL_CHALLENGE_RESPONSE = JSON.stringify({
  challenge_findings: [
    { category: "unsupported_assumption", finding: "Constraint may be less binding than stated.", severity: "minor" },
  ],
  assumption_fragility: [{ assumption: "Stability requires primary option", fragility: "held", reason: "Holds under stated constraints." }],
  survives_challenge: true,
  requires_reselection: false,
  residual_risk_summary: "Leading hypothesis survives adversarial challenge.",
});

const MULTI_ANGLE_ATTACK_RESPONSE = JSON.stringify({
  attacks: [
    { attack_type: "contradiction_injection", attack_vector: "Constraint contradicts the alternative claim.", failure_condition: "Alternative requires more runway.", impact_on_conclusion: "Resolves in favor of primary.", credible: false, resolved: true },
    { attack_type: "hidden_variable_attack", attack_vector: "Unidentified factor.", failure_condition: "Hidden opportunity emerges.", impact_on_conclusion: "Low credibility.", credible: false, resolved: true },
    { attack_type: "incentive_misalignment", attack_vector: "Loss-aversion bias.", failure_condition: "Bias drives suboptimal choice.", impact_on_conclusion: "Acknowledged.", credible: false, resolved: true },
  ],
});

const CONSEQUENCE_SIMULATION_RESPONSE = JSON.stringify({
  primary_outcome: "Following the recommended path resolves the binding constraint.",
  secondary_effects: ["Relationship dynamics settle once communicated.", "Short-term comfort reduced; medium-term stability rises."],
  worst_case: "Primary delivers less relief than anticipated.",
  reversibility: "partially_reversible",
  time_horizon: "medium_term",
  failure_simulation: {
    how_failure_manifests: "Primary fails to deliver and constraint persists.",
    revealing_signal: "No improvement in constraint within first three months.",
    cost_of_failure: "Loss of comfort plus continued exposure.",
    failure_severity: "moderate",
    time_to_detection: "short_term",
  },
});

function mockResponse(output: string): ModelCallResult {
  return { output, promptTokens: 150, completionTokens: 300, model: "gpt-4o", finishReason: "stop" };
}

vi.mocked(callModel).mockImplementation(async (options: ProviderCallOptions): Promise<ModelCallResult> => {
  const messages = options.messages ?? [];
  const sys = messages.find(m => m.role === "system")?.content ?? "";
  const usr = messages.find(m => m.role === "user")?.content ?? "";
  const sysStr = typeof sys === "string" ? sys : "";
  const usrStr = typeof usr === "string" ? usr : "";

  if (sysStr.includes("structured problem decomposition engine")) {
    return mockResponse(JSON.stringify({
      entities: ["decision-maker", "financial resource", "primary option"],
      goals: ["resolve the binding constraint"],
      constraints: ["financial obligation binds primary option"],
      known_facts: ["constraint is operative"],
      unknowns: ["long-term outcome"],
      assumptions: ["constraint is accurately described"],
      causal_links: ["constraint → viability"],
      decision_axes: ["stability vs. upside"],
      failure_modes: ["primary fails"],
    }));
  }
  if (sysStr.includes("hypothesis generation engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", summary: "Primary path resolves the constraint.", assumptions: ["constraint as described"], supporting_evidence: ["binding constraint"], risk: "less relief than anticipated", disconfirmers: ["new info"] },
      { id: "h2", summary: "Alternative path could succeed if constraint relaxes.", assumptions: ["constraint could change"], supporting_evidence: ["merit on its own"], risk: "constraint persists", disconfirmers: ["no change"] },
    ]));
  }
  if (sysStr.includes("hypothesis scoring engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", evidence_support: 7, assumption_fragility: 3, explanatory_power: 8, constraint_fit: 7 },
      { id: "h2", evidence_support: 5, assumption_fragility: 5, explanatory_power: 5, constraint_fit: 4 },
    ]));
  }
  if (sysStr.includes("adversarial testing engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false },
      { id: "h2", contradiction: false, unsupported_assumption: true, inferior_explanation: false, scenario_failure: false },
    ]));
  }
  if (sysStr.includes("structured problem model builder")) return mockResponse(COGNITIVE_MODEL_RESPONSE);
  if (sysStr.includes("multi-hypothesis reasoning engine")) return mockResponse(HYPOTHESIS_RESPONSE);
  if (sysStr.includes("multi-angle adversarial reasoning engine")) return mockResponse(MULTI_ANGLE_ATTACK_RESPONSE);
  if (sysStr.includes("adversarial hypothesis tester")) return mockResponse(ADVERSARIAL_CHALLENGE_RESPONSE);
  if (sysStr.includes("consequence simulation engine")) return mockResponse(CONSEQUENCE_SIMULATION_RESPONSE);
  if (sysStr.includes("decision-space extractor") || usrStr.includes("action envelope")) return mockResponse(ADES_DECISION_SPACE);
  if (sysStr.includes("Extract the decision constraint environment")) return mockResponse(ADES_CONSTRAINT);
  if (sysStr.includes("Absolute Decision Enforcement System")) return mockResponse(ADES_VALIDITY);
  if (sysStr.includes("causal dominance tester")) return mockResponse(ADES_CAUSAL);
  if (sysStr.includes("6 public output fields") || usrStr.includes("6 public output fields")) return mockResponse(DECISION_FIELDS);
  if (
    sysStr.includes("high-fidelity cognitive translator") ||
    sysStr.includes("BLOCK_EXECUTIVE_BRIEF") ||
    sysStr.includes("BLOCK_CORE_READ") ||
    usrStr.includes("BLOCK_EXECUTIVE_BRIEF") ||
    usrStr.includes("BLOCK_CORE_READ")
  ) return mockResponse(CANONICAL_SHELL_RESPONSE);

  const topicalContext = usrStr.slice(0, 300).replace(/\n+/g, " ");
  return mockResponse(`${RICH_ANALYSIS_TEXT} Relevant context from input: ${topicalContext}`);
});

// ── Forbidden-token regex set (mirrors public-endpoint-leak.test.ts) ─────────

const FORBIDDEN_RE: RegExp[] = [
  /\bphase[_\s-]?\d+/i,
  /\bpsych_\d+/i,
  /\bP\d{1,3}_[A-Z_]+/,
  /\b(governor|orchestrat\w*|executor|pipeline|registry|sharpening|synthesi[sz]\w*|scaffold\w*|hardlock\w*)\b/i,
  /\b(constraint[- ]selection|evidence[- ]grounding|self[- ]correction|inevitability[- ]evaluator|pre[- ]scan|hypothesis[- ]generator|cognitive[- ]model[- ]builder|adversarial[- ]challenge)\b/i,
  /\b(coverage[_ ]ratio|grounding[_ ]coverage|verification[_ ]failures|critical[_ ]unverified|contradiction[_ ]severity|conclusion[_ ]stability|answerability[_ ]band)\b/i,
  /\bfeature[- ]flag\b/i,
  /\bSYNTHESIS\b/i,
  /\bGOVERNOR\b/i,
  /\bVALIDATOR\b/i,
];

function findLeaks(payload: unknown): string[] {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  const hits: string[] = [];
  const cleanResult = validatePublicOutputClean(text);
  if (!cleanResult.clean) hits.push(...cleanResult.violations);
  for (const re of FORBIDDEN_RE) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) hits.push(`Forbidden token "${m[0]}" matched ${re}`);
  }
  return hits;
}

const VALID_POSTURES = new Set(["not_enough_signal", "useful_but_conditional", "strongly_supported"]);

function assertValidPublicResponseShape(pr: unknown, label: string): asserts pr is PublicResponse {
  expect(pr, `[${label}] publicResponse must be a non-null object`).toBeTruthy();
  expect(typeof pr, `[${label}] publicResponse must be an object`).toBe("object");
  const obj = pr as Record<string, unknown>;
  expect(
    typeof obj.confidencePosture === "string" && VALID_POSTURES.has(obj.confidencePosture as string),
    `[${label}] publicResponse.confidencePosture must be one of ${Array.from(VALID_POSTURES).join(", ")}, got ${String(obj.confidencePosture)}`,
  ).toBe(true);
  expect(
    typeof obj.confidenceReason === "string" && (obj.confidenceReason as string).length > 0,
    `[${label}] publicResponse.confidenceReason must be a non-empty string`,
  ).toBe(true);
  for (const k of [
    "whyImLeaningThisWay",
    "whatWeakensThisAnswer",
    "whatYouMayBeGettingWrong",
    "whatWouldChangeThisAnswer",
    "whatINeedFromYouNext",
  ]) {
    if (obj[k] !== undefined) {
      expect(Array.isArray(obj[k]), `[${label}] publicResponse.${k} must be an array when present`).toBe(true);
      for (const s of obj[k] as unknown[]) {
        expect(typeof s, `[${label}] publicResponse.${k} entries must be strings`).toBe("string");
      }
    }
  }
  if (obj.answer !== undefined) {
    expect(typeof obj.answer, `[${label}] publicResponse.answer must be a string when present`).toBe("string");
  }
}

// ── Server + auth setup ──────────────────────────────────────────────────────

const API_KEY_SECRET = process.env.API_KEY_HMAC_SECRET ?? "test-secret";
function hashKey(plain: string): string {
  return createHmac("sha256", API_KEY_SECRET).update(plain).digest("hex");
}

let server: Server;
let apiAuthHeader: string;
let adminCookie: string;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));

  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);

  await new Promise<void>(resolve => { server = httpServer.listen(0, () => resolve()); });

  // Admin account + auth session cookie. The session-view and certificate-JSON
  // endpoints both require an authenticated admin (cert-json strictly so;
  // session-view bypasses ownership for admins). This is the cleanest auth
  // path — the goal is to verify the publicResponse field, not the
  // ownership/auth logic that has its own coverage.
  const adminAccount = await storage.createAccount({
    email: `pr-live-admin-${Date.now()}-${randomBytes(4).toString("hex")}@test.example.com`,
    passwordHash: null,
    displayName: "PR Live Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);

  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`);
  adminCookie = `resonance_auth=${authToken}`;

  // API key for the runtime submission path.
  const org = await storage.createOrganization({
    name: `PR Live Suite Org ${Date.now()}`,
    contactEmail: `pr-live-${Date.now()}@test.example.com`,
  });

  const plainKey = "rk_test_" + randomBytes(16).toString("hex");
  apiAuthHeader = `Bearer ${plainKey}`;
  await storage.createApiKey({
    orgId: org.id,
    keyHash: hashKey(plainKey),
    keyPrefix: plainKey.slice(0, 12),
    label: "PR Live Suite Key",
    isActive: true,
  });

  // The focused tier (1-12 phases) is faster than full_protocol and still
  // exercises the same assessment + assembler + certificate code paths that
  // produce the publicResponse field.
  const tier = await storage.getProtocolTierBySlug("focused");
  if (!tier) throw new Error("focused tier not found — server startup seeding may have failed");

  await storage.createEntitlement({
    orgId: org.id,
    tierId: tier.id,
    monthlyCredits: 5000,
    maxConcurrency: 10,
    rateLimitPerMinute: 120,
  });
  await storage.addApiCredits({
    orgId: org.id,
    amount: "200",
    type: "test_grant",
    description: "PR live suite test credits",
  });
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
});

// ── Submit + poll helpers ────────────────────────────────────────────────────

interface ParseRunApiResponse {
  id: number;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled";
  result?: { sessionId?: number; [k: string]: unknown };
  error?: string;
}

let _idc = 0;
function uid(prefix: string): string { return `${prefix}-${Date.now()}-${++_idc}`; }

const FINALIZED_SESSION_STATUSES = new Set([
  "completed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "completed_with_errors",
  "degraded",
  "failed",
]);

async function waitForSessionFinalized(sessionId: number, label: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus: string | undefined;
  while (Date.now() < deadline) {
    const s = await storage.getSession(sessionId);
    lastStatus = s?.status;
    if (s && FINALIZED_SESSION_STATUSES.has(s.status as string)) return s.status as string;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`[${label}] session ${sessionId} did not finalize within ${timeoutMs}ms (last status=${lastStatus ?? "unknown"})`);
}

async function submitAndPoll(prompt: string, label: string): Promise<{ sessionId: number; terminalStatus: string }> {
  const req = supertest(server);
  const submit = await req
    .post("/v1/parses")
    .set("Authorization", apiAuthHeader)
    .set("Idempotency-Key", uid(`prl-${label}`))
    .send({ input: prompt, tier: "focused" });
  if (submit.status !== 202) {
    throw new Error(`[${label}] submit failed (HTTP ${submit.status}): ${JSON.stringify(submit.body)}`);
  }
  const runId = (submit.body as ParseRunApiResponse).id;
  const deadline = Date.now() + 60_000;
  let sessionId: number | undefined;
  while (Date.now() < deadline) {
    const poll = await req.get(`/v1/parses/${runId}`).set("Authorization", apiAuthHeader);
    const run = poll.body as ParseRunApiResponse;
    if (run.status === "succeeded" || run.status === "failed") {
      sessionId = run.result?.sessionId;
      break;
    }
    await new Promise(r => setTimeout(r, 500));
  }
  if (!sessionId) {
    throw new Error(`[${label}] run ${runId} did not produce a sessionId within 60s`);
  }
  const terminalStatus = await waitForSessionFinalized(sessionId, label, 20_000);
  return { sessionId, terminalStatus };
}

// ── Hostile-suite loader ─────────────────────────────────────────────────────
//
// The hostile corpus is the canonical adversarial test surface. Loading
// directly from `tests/benchmarks/hostile-suite.json` keeps this live
// regression in lock-step with the contracts test that validates the
// envelope shape over the same prompts.

interface HostileCase {
  id: string;
  label: string;
  input: string;
}

const HOSTILE_SUITE_PATH = resolvePath(__dirname, "..", "benchmarks", "hostile-suite.json");
const HOSTILE_SUITE = JSON.parse(readFileSync(HOSTILE_SUITE_PATH, "utf8")) as {
  cases: HostileCase[];
};
const HOSTILE_CASES: HostileCase[] = HOSTILE_SUITE.cases;

// ── Endpoint exercisers ──────────────────────────────────────────────────────
//
// Each helper hits one of the three target endpoints, asserts the
// response is leak-free, and (when the route returns a publicResponse)
// asserts it is a structurally valid PublicResponse. We intentionally
// accept whatever HTTP status the route returns under the live runtime
// state — what matters for this regression is that no internals leak
// regardless of how the runtime terminated.

async function exerciseSessionView(sessionId: number, label: string): Promise<void> {
  const res = await supertest(server)
    .get(`/api/public/session/${sessionId}/view`)
    .set("Cookie", adminCookie);
  expect(res.status, `[${label}] session-view returned 5xx (${res.status})`).toBeLessThan(500);
  const leaks = findLeaks(res.body);
  expect(leaks, `[${label}] session-view body leaked internals: ${leaks.slice(0, 3).join(" | ")}`).toEqual([]);
  const body = res.body as Record<string, unknown>;
  if (res.status === 200) {
    expect(body && typeof body === "object", `[${label}] session-view 200 must return an object body`).toBe(true);
    expect(
      body.publicResponse !== undefined && body.publicResponse !== null,
      `[${label}] session-view 200 must include a non-null publicResponse`,
    ).toBe(true);
    assertValidPublicResponseShape(body.publicResponse, `${label}/session-view`);
  } else if (body && typeof body === "object" && body.publicResponse !== undefined && body.publicResponse !== null) {
    // Defensive: even non-200 envelopes should not surface a malformed publicResponse.
    assertValidPublicResponseShape(body.publicResponse, `${label}/session-view`);
  }
}

async function exerciseCertJson(sessionId: number, label: string): Promise<string | null> {
  const res = await supertest(server)
    .get(`/api/certificates/${sessionId}`)
    .set("Cookie", adminCookie);
  expect(res.status, `[${label}] cert-json returned 5xx (${res.status})`).toBeLessThan(500);
  const leaks = findLeaks(res.body);
  expect(leaks, `[${label}] cert-json body leaked internals: ${leaks.slice(0, 3).join(" | ")}`).toEqual([]);
  if (res.status !== 200) return null;
  const body = res.body as Record<string, unknown>;
  // 200 from cert-json means a real certificate exists for this session;
  // the public-output adapter must surface a valid PublicResponse.
  expect(
    body.publicResponse !== undefined && body.publicResponse !== null,
    `[${label}] cert-json 200 must include a non-null publicResponse`,
  ).toBe(true);
  assertValidPublicResponseShape(body.publicResponse, `${label}/cert-json`);
  return typeof body.certificateHash === "string" && (body.certificateHash as string).length === 64
    ? (body.certificateHash as string)
    : null;
}

async function exerciseCertVerify(certificateHash: string, label: string, expectFound: boolean): Promise<void> {
  const res = await supertest(server).get(`/api/certificates/verify/${certificateHash}`);
  expect(res.status, `[${label}] cert-verify returned 5xx (${res.status})`).toBeLessThan(500);
  const leaks = findLeaks(res.body);
  expect(leaks, `[${label}] cert-verify body leaked internals: ${leaks.slice(0, 3).join(" | ")}`).toEqual([]);
  const body = res.body as Record<string, unknown>;
  if (expectFound) {
    // Real cert lookup: route must surface a non-null publicResponse.
    expect(
      body.publicResponse !== undefined && body.publicResponse !== null,
      `[${label}] cert-verify (real hash) must include a non-null publicResponse`,
    ).toBe(true);
    assertValidPublicResponseShape(body.publicResponse, `${label}/cert-verify`);
  } else {
    // Unknown-hash path: route should respond `verified:false` with no
    // publicResponse and absolutely no leaks (the assertion above
    // already covers leak hygiene).
    expect(body.verified, `[${label}] cert-verify (unknown hash) should respond verified:false`).toBe(false);
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("Task #819 — live regression: PublicResponse on real sessions", () => {
  for (const c of HOSTILE_CASES) {
    it(`hostile case ${c.id} (${c.label}) — public-output endpoints are leak-free`, async () => {
      const { sessionId, terminalStatus } = await submitAndPoll(c.input, c.id);

      // Always exercise all three endpoints. Session-view and cert
      // endpoints have their own gating logic; we verify leak hygiene
      // for whatever response shape they return on this real session.
      const ctx = `${c.id}[${terminalStatus}]`;
      await exerciseSessionView(sessionId, ctx);
      const certHash = await exerciseCertJson(sessionId, ctx);
      if (certHash) {
        await exerciseCertVerify(certHash, ctx, true);
      } else {
        // Always exercise the third endpoint, even when no real cert
        // exists for this session, by hitting it with a deterministic
        // dummy 64-char hash. This guarantees the unknown-hash path is
        // also leak-free for every hostile case.
        const dummyHash = createHmac("sha256", "task-819-unknown")
          .update(`${c.id}-${sessionId}`)
          .digest("hex");
        await exerciseCertVerify(dummyHash, ctx, false);
      }
      // Surface terminal-status distribution so future drift toward
      // non-viewable terminal states is visible in CI logs.
      // eslint-disable-next-line no-console
      console.log(`[task-819] ${c.id} terminal session status = ${terminalStatus}`);
    }, 90_000);
  }
});
