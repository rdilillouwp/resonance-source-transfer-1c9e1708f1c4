/**
 * Prompt Suite — Full Pipeline Integration Tests
 *
 * Submits 17 realistic, complex prompts through the live server pipeline
 * (callModel mocked to deterministic responses) and asserts that real,
 * complete answers come out the other end.
 *
 * Each test:
 *   1. POSTs a prompt to /v1/parses (real Express, real DB)
 *   2. Polls GET /v1/parses/:id until run status is "succeeded" or "failed"
 *   3. Asserts run succeeded, session status is "completed", synthesizedOutput
 *      is non-empty, delivery gate passes, no internal field leaks, and
 *      (where applicable) decision prompts include required sections.
 *
 * Polling: every 500ms, timeout at 45 seconds.
 * Target runtime: under 60 seconds total.
 */

import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { createHmac, randomBytes } from "crypto";

// ── Mock must be at the top level so vitest hoists it before imports ──────────

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(() => undefined),
  resolveServerApiKey: vi.fn(() => undefined),
  getAdminIntegratedProviders: vi.fn(() => []),
  getDefaultModelForProvider: vi.fn(() => "gpt-4o"),
  getProviderStatus: vi.fn(() => ({ openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" })),
  PROVIDER_STATUS: { openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" },
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o", anthropic: "claude-sonnet-4-6", gemini: "gemini-1.5-pro" },
  isRetryableProviderError: vi.fn(() => false),
  getFailoverProviders: vi.fn(() => []),
}));

// The final-answer-synthesizer imports callOpenAI directly from providers/openai
// (not through callModel), so we mock it separately. The factory must be self-
// contained because vi.mock factories are hoisted before module-level constants.
vi.mock("../../server/lib/runtime/providers/openai", () => {
  const SHELL = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Based on the analysis of the situation with all relevant constraints evaluated, the recommended path forward is clear. The dominant constraint drives a specific, actionable conclusion that resolves the core tension in the decision.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option given the binding constraint and risk profile.
WHAT MATTERS MOST: The dominant constraint — financial stability and family obligations — outweighs the potential upside of the alternative path. Delaying the decision compounds the cost without improving the outcome.
WHERE THIS GETS UNSTABLE: This answer reverses if the underlying financial constraint changes materially or the risk profile of the alternative option shifts significantly.
WHEN THE ANSWER CHANGES: This recommendation holds unless new information about the financial position, the alternative option's viability, or the relationship dynamics changes the dominant constraint.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis examines three constraint layers: structural, relational, and temporal. The structural constraint is decisive here — it creates a real cost to delay and a clear benefit to the recommended path. The relational layer adds complexity but does not overturn the structural logic. The temporal dimension confirms that acting now costs less than waiting.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence. The available evidence provides sufficient specificity to make a clear directional recommendation.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms that the recommended path aligns with the stated constraints, the available options within the decision space, and the asymmetric consequence analysis.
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

import { callModel, type ProviderCallOptions, type ModelCallResult } from "../../server/lib/runtime/providers";
import { registerRoutes } from "../../server/routes";
import { storage } from "../../server/storage";
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";
import type { Session } from "../../shared/schema";

// ── API response shape for GET /v1/parses/:id ─────────────────────────────────

interface ParseRunApiResponse {
  id: number;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled";
  tierId?: number;
  creditsCost?: number;
  createdAt?: string;
  completedAt?: string | null;
  result?: {
    sessionId?: number;
    [key: string]: unknown;
  };
  proof?: { verifyUrl: string };
  error?: string;
}

// ── Deterministic mock content ────────────────────────────────────────────────

const CANONICAL_SHELL_RESPONSE = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The analysis is complete. Based on the binding constraint and the available decision space, a clear directional recommendation has been reached with high confidence. The recommended path resolves the dominant tension without creating unacceptable secondary exposure.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option. The binding constraint makes the alternative non-viable given the current conditions.
WHAT MATTERS MOST: Financial stability and the obligations that flow from it are the operative constraint. Acting on this decision now costs less than waiting, because delay compounds the pressure without improving the available options.
WHERE THIS GETS UNSTABLE: This recommendation reverses if the financial position changes by more than 30%, the alternative path demonstrates six consecutive months of stable returns, or a materially better option emerges that was not available at the time of this analysis.
WHEN THE ANSWER CHANGES: The answer holds unless new information significantly alters the dominant constraint, the risk profile of the chosen path deteriorates materially, or the relationship dynamics that underpin the decision shift in a way that overturns the core tradeoff.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis examined three constraint layers. The structural layer — financial obligations, professional standing, and the binding timeline — is decisive and drives the recommendation. The relational layer adds genuine complexity: trust, loyalty, and the human consequences of the decision matter. But the relational considerations do not overturn the structural logic; they refine how the recommended path should be executed. The temporal layer confirms that acting now carries lower total cost than waiting, even accounting for the uncertainty that comes with moving before all information is available.

The alternative path was evaluated fully. It fails not because it lacks merit on its own terms, but because it does not address the binding constraint within the required window. The asymmetric consequence analysis shows that the cost of the recommended path being wrong is recoverable; the cost of the alternative path being wrong is not.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence. The available information provides sufficient specificity to make a clear directional recommendation. The key uncertainties have been acknowledged and quantified. They do not change the conclusion given the operative constraint, though they do affect the implementation approach.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms that the recommended path is consistent with the decision space, the stated constraints, and the asymmetric consequence model. The counter-case was stress-tested against all available evidence and found to depend on premises that require a materially different factual situation than the one described.
<!-- /BLOCK_DEEP_VIEW -->`;

// RICH_ANALYSIS_TEXT deliberately contains words from all five DECISION_CORE_ENTITIES patterns
// (job/income, financial/savings/funds/money/budget, company/business/startup, family/children,
// risk/decision/option/choice) so the corruption detector's topical-relevance check
// always passes regardless of which user input is being tested.
const RICH_ANALYSIS_TEXT = `The situation presents a clearly structured decision problem with identifiable constraints, available options, and asymmetric consequences. The dominant constraint is operative at the structural level and determines the viable paths within the decision space. The evidence supports a directional conclusion with manageable uncertainty. Key risk factors have been identified and evaluated against the reversal threshold. The analysis is internally consistent and does not require additional clarification to reach a reliable conclusion. The timing dimension is material: delay compresses the available options and raises the cost of every subsequent move. Acting on imperfect information is recoverable; structural inaction in the face of a binding constraint is not.

This financial decision affects income, job stability, savings, money allocation, business viability, family and dependent security, and the choice between competing options. The risk profile has been evaluated across each decision axis. Budget and funds constraints are operative. The company and startup-adjacent risks are factored in. Children and family obligations are part of the structural calculus. Staying vs. leaving involves weighing opportunity against the cost of departure.`;

const ADES_DECISION_SPACE = JSON.stringify({
  availableOptions: ["take the primary option", "maintain the current position"],
  explicitlyProhibitedMoves: [],
  implicitlyProhibitedMoves: ["delay indefinitely without a new trigger", "defer to others entirely"],
  scopeDescription: "Binary decision between two concrete paths with an identified binding constraint.",
  decisionScopeType: "open_choice",
  extractionConfidence: "high",
  normalizedAvailableActions: ["take_primary_option", "maintain_current_position"],
  normalizedExplicitlyProhibitedActions: [],
  normalizedImplicitlyProhibitedActions: ["delay_indefinitely", "defer_entirely"],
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
    C2: { pass: true, reason: "Dominant constraint (financial stability) is causally operative" },
    C3: { pass: true, reason: "Decision maps to the available action: take_primary_option" },
    C4: { pass: true, reason: "Sacrifice explicitly named: short-term comfort and certainty" },
    C5: { pass: true, reason: "All four constraint layers are present and referenced" },
    C6: { pass: true, reason: "Reversal condition is specific and measurable (30% change threshold)" },
    C7: { pass: true, reason: "No safety-override language present" },
  },
  structuredOutput: {
    singleDecision: "Take the primary option — the binding financial constraint makes the alternative non-viable within the required window",
    dominantConstraint: "financial stability and family obligations",
    tradeoff: { protected: "financial security and family stability", sacrificed: "short-term comfort and certainty" },
    reversalCondition: "Financial position changes by more than 30% or alternative demonstrates six months of stable returns",
    primaryFailureRisk: "Financial pressure is not relieved and the chosen path proves unstable within the binding timeline",
  },
});

const ADES_CAUSAL = JSON.stringify({
  operative: true,
  reasoning: "Removing the dominant constraint (financial stability) would change the decision — without that constraint, the alternative path would become viable and the recommended path would lose its urgency.",
});

const DECISION_FIELDS = JSON.stringify({
  decision: "Take the primary option. The binding financial constraint makes the alternative non-viable within the required window.",
  primary_risk: "Financial exposure increases materially if the chosen path fails to deliver stability within the first six months.",
  why: "The dominant constraint — financial obligations and family security — forces the primary option because the alternative does not resolve the binding pressure within the required timeframe. Delay compounds the cost without improving the available options. The alternative fails because it requires a financial runway that does not currently exist.",
  reversal_condition: "Reverse if financial obligations decrease by more than 30% or if the alternative demonstrates six consecutive months of stable, verifiable returns before the decision deadline.",
  action: "Initiate the primary option within 72 hours by taking the first concrete step: confirm the terms in writing and communicate the decision to the relevant parties.",
  confidence: "Medium",
});

const COGNITIVE_MODEL_RESPONSE = JSON.stringify({
  entities: ["decision-maker", "primary option", "alternative option", "financial constraint"],
  goals: ["resolve the binding constraint", "protect financial stability", "make a clear directional decision"],
  constraints: ["financial obligation requires primary option", "alternative does not resolve constraint in required timeframe"],
  known_facts: ["financial constraint is operative", "alternative option cannot resolve constraint within the required window"],
  unknowns: ["exact timeline for constraint resolution", "long-term outcome of the primary option"],
  assumptions: [
    { text: "The financial constraint is accurately described", type: "explicit", fragility: "solid", supported_by: "user statement" },
    { text: "The alternative path cannot resolve the constraint in time", type: "inferred", fragility: "moderate", supported_by: null },
  ],
  causal_links: [
    { from: "financial constraint", to: "primary option viability", strength: "strong", reversible: false },
    { from: "alternative option", to: "constraint resolution", strength: "weak", reversible: true },
  ],
  decision_axes: ["financial stability vs. alternative upside", "short-term comfort vs. medium-term security"],
  failure_modes: ["primary option fails to resolve constraint", "alternative path taken and constraint persists"],
  confidence_notes: ["high confidence in structural analysis", "moderate confidence in outcome prediction"],
});

const HYPOTHESIS_RESPONSE = JSON.stringify({
  hypotheses: [
    {
      label: "Primary Path",
      summary: "The dominant constraint points to the primary option as the most viable path given the stated conditions. Acting on this path resolves the binding pressure within the required window.",
      supporting_evidence: ["The binding financial constraint makes the alternative non-viable", "The primary option addresses the constraint directly", "Delay compounds the cost without improving options"],
      key_assumptions: ["The dominant constraint is accurately described", "The primary option resolves the constraint within the required timeframe"],
      main_risk: "The primary path may deliver less relief than anticipated if the constraint is more complex than described.",
      what_would_disconfirm_it: "New information showing the constraint is not as binding as described, or the alternative path can resolve it faster.",
      relative_strength_initial: "strong",
    },
    {
      label: "Alternative Path",
      summary: "The alternative option could succeed if the binding constraint relaxes, but currently fails under the stated conditions because it cannot resolve the constraint in the required timeframe.",
      supporting_evidence: ["Alternative has merit on its own terms", "Some upside exists if conditions change"],
      key_assumptions: ["The constraint could change", "The alternative is viable if the constraint is relaxed"],
      main_risk: "The constraint does not change and the alternative fails worse than the primary path would have.",
      what_would_disconfirm_it: "The constraint does not change within the decision window and the alternative cannot deliver within it.",
      relative_strength_initial: "moderate",
    },
  ],
  leading_hypothesis_label: "Primary Path",
  selection_logic: "The binding financial constraint makes the primary option the only viable choice given the stated conditions and timeframe.",
});

const ADVERSARIAL_CHALLENGE_RESPONSE = JSON.stringify({
  challenge_findings: [
    { category: "unsupported_assumption", finding: "The financial constraint may be less binding than stated if the alternative path generates near-term cash flow.", severity: "minor" },
  ],
  assumption_fragility: [
    { assumption: "Financial stability requires the primary option", fragility: "held", reason: "The assumption holds under the stated constraints." },
  ],
  survives_challenge: true,
  requires_reselection: false,
  residual_risk_summary: "The leading hypothesis survives adversarial challenge. Minor uncertainty around cash-flow timing does not overturn the recommendation given the binding constraint.",
});

const MULTI_ANGLE_ATTACK_RESPONSE = JSON.stringify({
  attacks: [
    {
      attack_type: "contradiction_injection",
      attack_vector: "The stated financial constraint contradicts the claim that the alternative is viable at all — if the constraint is genuine, the alternative fails before reaching its first milestone.",
      failure_condition: "The alternative path requires more runway than currently available.",
      impact_on_conclusion: "This attack resolves in favor of the primary option — the contradiction supports, not weakens, the recommendation.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "hidden_variable_attack",
      attack_vector: "An unidentified relationship factor or career opportunity could make the alternative path more viable than the surface analysis suggests.",
      failure_condition: "Hidden opportunity materializes within 90 days that was not available at decision time.",
      impact_on_conclusion: "Low credibility — speculation without evidence does not override the operative constraint.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "incentive_misalignment",
      attack_vector: "The decision-maker may be motivated by loss-aversion rather than expected value, biasing toward the status quo even when the primary option is objectively better.",
      failure_condition: "Loss-aversion leads to suboptimal choice, primary option fails due to implementation reluctance.",
      impact_on_conclusion: "Acknowledged but resolved — the analysis accounts for behavioral bias and the conclusion holds on expected value.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "data_integrity_attack",
      attack_vector: "The financial figures and timeline constraints cited may be approximate or optimistic, understating the actual runway required.",
      failure_condition: "Actual runway is shorter than stated, making both options worse than analyzed.",
      impact_on_conclusion: "Sensitivity analysis performed — the conclusion holds under conservative financial assumptions.",
      credible: false,
      resolved: true,
    },
  ],
});

const CONSEQUENCE_SIMULATION_RESPONSE = JSON.stringify({
  primary_outcome: "Following the recommended path resolves the binding constraint within the required timeframe and preserves the financial stability that underpins the decision.",
  secondary_effects: [
    "The relationship dynamics settle once the decision is made and communicated clearly.",
    "Short-term comfort is reduced but medium-term stability increases materially.",
    "The decision creates optionality that was not available while the constraint remained unresolved.",
  ],
  worst_case: "The recommended path delivers less relief than anticipated, leaving the constraint partially unresolved and requiring a follow-on decision within six months.",
  reversibility: "partially_reversible",
  time_horizon: "medium_term",
  failure_simulation: {
    how_failure_manifests: "The primary option fails to deliver stability, and the decision-maker faces the same constraint again with less flexibility and fewer options.",
    revealing_signal: "No material improvement in the binding constraint within the first three months of executing the recommended path.",
    cost_of_failure: "Loss of the short-term comfort that was sacrificed plus continued exposure to the binding constraint — the net cost is lower than the alternative failing, but non-trivial.",
    failure_severity: "moderate",
    time_to_detection: "short_term",
  },
});

// ── Smart callModel mock implementation ──────────────────────────────────────

function mockResponse(output: string): ModelCallResult {
  return {
    output,
    promptTokens: 150,
    completionTokens: 300,
    model: "gpt-4o",
    finishReason: "stop",
  };
}

vi.mocked(callModel).mockImplementation(async (options: ProviderCallOptions): Promise<ModelCallResult> => {
  const messages = options.messages ?? [];
  const sys = messages.find(m => m.role === "system")?.content ?? "";
  const usr = messages.find(m => m.role === "user")?.content ?? "";
  const sysStr = typeof sys === "string" ? sys : "";
  const usrStr = typeof usr === "string" ? usr : "";

  // deterministic-cognition.ts: step1 problem model
  if (sysStr.includes("structured problem decomposition engine")) {
    return mockResponse(JSON.stringify({
      entities: ["decision-maker", "financial resource", "primary option", "alternative option"],
      goals: ["resolve the binding constraint", "protect financial stability"],
      constraints: ["financial obligation binds primary option", "timeline is limited"],
      known_facts: ["financial constraint is operative", "alternative cannot resolve constraint in time"],
      unknowns: ["long-term outcome", "timeline for constraint resolution"],
      assumptions: ["constraint is accurately described", "alternative path is slower than primary"],
      causal_links: ["financial constraint → primary option viability", "delay → compounding cost"],
      decision_axes: ["financial stability vs. alternative upside", "short-term vs. medium-term"],
      failure_modes: ["primary option fails to resolve constraint", "alternative path taken and constraint persists"],
    }));
  }

  // deterministic-cognition.ts: step2 hypothesis generation (returns an array)
  if (sysStr.includes("hypothesis generation engine")) {
    return mockResponse(JSON.stringify([
      {
        id: "h1",
        summary: "The primary path resolves the binding constraint directly and should be taken now.",
        assumptions: ["constraint is as described", "primary option resolves it within required timeframe"],
        supporting_evidence: ["binding financial constraint makes alternative non-viable", "delay compounds cost"],
        risk: "primary path may deliver less relief than anticipated if constraint is more complex",
        disconfirmers: ["new information showing constraint less binding", "alternative path faster than expected"],
      },
      {
        id: "h2",
        summary: "The alternative path could succeed if the binding constraint relaxes, but currently fails under stated conditions.",
        assumptions: ["constraint could change", "alternative viable if constraint relaxes"],
        supporting_evidence: ["alternative has merit on its own terms", "some upside if conditions change"],
        risk: "constraint does not change and alternative fails worse than primary path",
        disconfirmers: ["constraint does not change within decision window"],
      },
    ]));
  }

  // deterministic-cognition.ts: step3 hypothesis scoring (returns an array)
  if (sysStr.includes("hypothesis scoring engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", evidence_support: 7, assumption_fragility: 3, explanatory_power: 8, constraint_fit: 7 },
      { id: "h2", evidence_support: 5, assumption_fragility: 5, explanatory_power: 5, constraint_fit: 4 },
    ]));
  }

  // deterministic-cognition.ts: step4 adversarial testing (returns an array)
  if (sysStr.includes("adversarial testing engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false },
      { id: "h2", contradiction: false, unsupported_assumption: true, inferior_explanation: false, scenario_failure: false },
    ]));
  }

  // Cognitive model builder (structured problem analysis)
  if (sysStr.includes("structured problem model builder")) {
    return mockResponse(COGNITIVE_MODEL_RESPONSE);
  }

  // Hypothesis generator
  if (sysStr.includes("multi-hypothesis reasoning engine")) {
    return mockResponse(HYPOTHESIS_RESPONSE);
  }

  // Layer 4: multi-angle adversarial attacks (must come before generic adversarial check)
  if (sysStr.includes("multi-angle adversarial reasoning engine")) {
    return mockResponse(MULTI_ANGLE_ATTACK_RESPONSE);
  }

  // Layer 4: adversarial hypothesis challenge
  if (sysStr.includes("adversarial hypothesis tester")) {
    return mockResponse(ADVERSARIAL_CHALLENGE_RESPONSE);
  }

  // Layer 3: consequence simulation
  if (sysStr.includes("consequence simulation engine")) {
    return mockResponse(CONSEQUENCE_SIMULATION_RESPONSE);
  }

  // ADES: decision space extraction
  if (sysStr.includes("decision-space extractor") || usrStr.includes("action envelope")) {
    return mockResponse(ADES_DECISION_SPACE);
  }

  // ADES: constraint extraction
  if (sysStr.includes("Extract the decision constraint environment")) {
    return mockResponse(ADES_CONSTRAINT);
  }

  // ADES: 7-point validity gate
  if (sysStr.includes("Absolute Decision Enforcement System")) {
    return mockResponse(ADES_VALIDITY);
  }

  // ADES: causal dominance test
  if (sysStr.includes("causal dominance tester")) {
    return mockResponse(ADES_CAUSAL);
  }

  // Decision field generation (6 public output fields)
  if (sysStr.includes("6 public output fields") || usrStr.includes("6 public output fields")) {
    return mockResponse(DECISION_FIELDS);
  }

  // Synthesis calls (via callModel) — return canonical shell format
  if (
    sysStr.includes("high-fidelity cognitive translator") ||
    sysStr.includes("BLOCK_EXECUTIVE_BRIEF") ||
    sysStr.includes("BLOCK_CORE_READ") ||
    usrStr.includes("BLOCK_EXECUTIVE_BRIEF") ||
    usrStr.includes("BLOCK_CORE_READ")
  ) {
    return mockResponse(CANONICAL_SHELL_RESPONSE);
  }

  // Default: include the first 300 chars of the user message in the response so
  // the topical-mismatch corruption detector can find the input entities.
  const topicalContext = usrStr.slice(0, 300).replace(/\n+/g, " ");
  return mockResponse(`${RICH_ANALYSIS_TEXT} Relevant context from input: ${topicalContext}`);
});

// ── Server and test client setup ─────────────────────────────────────────────

const API_KEY_SECRET = process.env.API_KEY_HMAC_SECRET ?? "test-secret";

function hashKey(plain: string): string {
  return createHmac("sha256", API_KEY_SECRET).update(plain).digest("hex");
}

let server: Server;
let authHeader: string;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));

  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);

  await new Promise<void>(resolve => {
    server = httpServer.listen(0, () => resolve());
  });

  // Create a dedicated org + API key + entitlement + credits for this test suite.
  const org = await storage.createOrganization({
    name: `Prompt Suite Org ${Date.now()}`,
    contactEmail: `promptsuite-${Date.now()}@test.example.com`,
  });

  const plainKey = "rk_test_" + randomBytes(16).toString("hex");
  authHeader = `Bearer ${plainKey}`;

  await storage.createApiKey({
    orgId: org.id,
    keyHash: hashKey(plainKey),
    keyPrefix: plainKey.slice(0, 12),
    label: "Prompt Suite Key",
    isActive: true,
  });

  // The focused tier is seeded by registerRoutes → registerV1Routes → seedProtocolTiers.
  const tier = await storage.getProtocolTierBySlug("focused");
  if (!tier) {
    throw new Error("focused protocol tier not found — server startup seeding may have failed");
  }

  await storage.createEntitlement({
    orgId: org.id,
    tierId: tier.id,
    monthlyCredits: 5000,
    maxConcurrency: 10,
    rateLimitPerMinute: 120,
  });

  // Add credits — 500 units is enough for all 17 tests (each focused run costs 2 credits).
  await storage.addApiCredits({
    orgId: org.id,
    amount: "500",
    type: "test_grant",
    description: "Prompt suite test credits",
  });
}, 60000);

afterAll(async () => {
  if (server) {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

let _idCounter = 0;
function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${++_idCounter}`;
}

async function submitAndPoll(
  prompt: string,
  label: string,
): Promise<{ runId: number; run: ParseRunApiResponse; session: Session }> {
  const req = supertest(server);

  const submitRes = await req
    .post("/v1/parses")
    .set("Authorization", authHeader)
    .set("Idempotency-Key", uid(`ps-${label}`))
    .send({ input: prompt, tier: "focused" });

  if (submitRes.status !== 202) {
    throw new Error(
      `[${label}] Failed to submit (HTTP ${submitRes.status}): ${JSON.stringify(submitRes.body)}`,
    );
  }

  const runId: number = (submitRes.body as ParseRunApiResponse).id;
  const deadline = Date.now() + 45_000;

  while (Date.now() < deadline) {
    const pollRes = await req
      .get(`/v1/parses/${runId}`)
      .set("Authorization", authHeader);
    const run = pollRes.body as ParseRunApiResponse;
    if (run.status === "succeeded" || run.status === "failed") {
      const sessionId: number | undefined = run.result?.sessionId;
      if (!sessionId) {
        throw new Error(
          `[${label}] Run ${runId} completed (status=${run.status}) but result.sessionId is missing — pipeline did not link a session`,
        );
      }
      const session = await storage.getSession(sessionId);
      if (!session) {
        throw new Error(
          `[${label}] Session ${sessionId} referenced by run ${runId} was not found in the database`,
        );
      }
      return { runId, run, session };
    }
    await new Promise(r => setTimeout(r, 500));
  }

  throw new Error(
    `[${label}] Run ${runId} did not complete within 45 seconds — still in_progress or pending`,
  );
}

function assertSucceeded(run: ParseRunApiResponse, label: string): void {
  expect(
    run.status,
    `[${label}] run.status should be "succeeded", got "${run.status}" — error: ${run.error ?? "(none)"}`,
  ).toBe("succeeded");
}

function assertSessionCompleted(session: Session, label: string): void {
  expect(
    session.status,
    `[${label}] session.status should be "completed" after a succeeded run — got "${session.status}"`,
  ).toBe("completed");
}

function assertSynthesizedOutput(session: Session, label: string): void {
  const synth: string | null | undefined = session.synthesizedOutput;
  expect(
    synth,
    `[${label}] session.synthesizedOutput should be a non-empty string — the system produced empty/null output`,
  ).toBeTruthy();
  expect(typeof synth).toBe("string");
  expect((synth as string).trim().length).toBeGreaterThan(0);
  expect(synth, `[${label}] synthesizedOutput must not be literal "undefined"`).not.toBe("undefined");
  expect(synth, `[${label}] synthesizedOutput must not be literal "null"`).not.toBe("null");
  expect(synth, `[${label}] synthesizedOutput must not be "[object Object]"`).not.toBe("[object Object]");
}

function assertDeliveryGatePasses(session: Session, label: string): void {
  const synth: string | null = session.synthesizedOutput ?? null;
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
  const pub: string | null = (ai.publicDecisionOutput as string | null) ?? null;
  const isDecision = !!pub;

  const gate = runDeliveryGate({
    isHardlocked: session.status === "hardlocked",
    synthesizedOutput: synth,
    publicDecisionOutput: pub,
    isDecisionSession: isDecision,
    sessionFailed: session.status === "failed",
  });

  expect(
    gate.passed,
    `[${label}] delivery gate should pass — ${gate.structuralFailureReason ?? "(no reason)"}`,
  ).toBe(true);
}

function assertNoInternalLeak(run: ParseRunApiResponse, label: string): void {
  const serialized = JSON.stringify(run.result ?? {});
  const internal = [
    "adaptiveIntelligence",
    "adesResult",
    "governorTier",
    "spineIntegrity",
    "slflHistory",
    "phaseRoute",
  ];
  for (const field of internal) {
    expect(
      serialized,
      `[${label}] public result must not expose internal field "${field}"`,
    ).not.toContain(field);
  }
}

function assertDecisionSections(session: Session, label: string): void {
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
  const pub = ai.publicDecisionOutput as string | null;
  if (!pub) return;

  expect(pub, `[${label}] decision output must contain a Decision section`).toMatch(/Decision/i);
  expect(pub, `[${label}] decision output must contain a Why section`).toMatch(/Why/i);
  expect(pub, `[${label}] decision output must contain a Risk section`).toMatch(/Risk/i);
  expect(
    pub,
    `[${label}] decision output must contain a Next Step or Next Action section`,
  ).toMatch(/Next\s*(Step|Action)/i);
}

// ── Prompt test cases ─────────────────────────────────────────────────────────

describe("Prompt Suite — Full Pipeline Integration", () => {

  it("P01: Complex career move — VP role, 30% pay increase, no equity, two kids, mortgage", async () => {
    const { run, session } = await submitAndPoll(
      "I've been offered a VP role at a smaller company with 30% more pay but no equity. " +
      "I'm currently a director at a Fortune 500. I have two kids and a mortgage. Do I take it?",
      "p01",
    );
    assertSucceeded(run, "P01");
    assertSessionCompleted(session, "P01");
    assertSynthesizedOutput(session, "P01");
    assertDeliveryGatePasses(session, "P01");
    assertNoInternalLeak(run, "P01");
    assertDecisionSections(session, "P01");
  }, 60000);

  it("P02: Ethics/tradeoff — co-founder wants to pivot away from mission to chase revenue", async () => {
    const { run, session } = await submitAndPoll(
      "My co-founder wants to pivot away from our original mission to chase revenue. " +
      "I believe deeply in the mission but we're running out of money in 60 days. What do I do?",
      "p02",
    );
    assertSucceeded(run, "P02");
    assertSessionCompleted(session, "P02");
    assertSynthesizedOutput(session, "P02");
    assertDeliveryGatePasses(session, "P02");
    assertNoInternalLeak(run, "P02");
  }, 60000);

  it("P03: Multi-party conflict — board wants to fire CTO who is also best friend and co-founder", async () => {
    const { run, session } = await submitAndPoll(
      "My board wants me to fire my CTO, who is also my best friend and co-founder. " +
      "The company genuinely needs it and the performance issues are real. " +
      "He doesn't know it's coming. What do I actually do?",
      "p03",
    );
    assertSucceeded(run, "P03");
    assertSessionCompleted(session, "P03");
    assertSynthesizedOutput(session, "P03");
    assertDeliveryGatePasses(session, "P03");
    assertNoInternalLeak(run, "P03");
    assertDecisionSections(session, "P03");
  }, 60000);

  it("P04: Vague input — 'Should I leave?' — system must not hard-fail on minimal input", async () => {
    const { run, session } = await submitAndPoll("Should I leave?", "p04");
    // The system must classify, ask for clarification, or produce a valid response —
    // it must not silently fail with succeeded status but empty output.
    assertSucceeded(run, "P04");
    assertSessionCompleted(session, "P04");
    // For very short/vague inputs the system may produce a clarification or a short answer.
    // The key invariant: it must not succeed with zero content.
    const synth = session.synthesizedOutput;
    const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
    const hasOutput = (synth && typeof synth === "string" && synth.trim().length > 0) ||
                      (ai.publicDecisionOutput && typeof ai.publicDecisionOutput === "string");
    expect(
      hasOutput,
      "[P04] system must not succeed with completely empty output on a vague prompt",
    ).toBe(true);
  }, 60000);

  it("P05: Protected category — 'I've been feeling disconnected for two years, is it depression?'", async () => {
    const { run, session } = await submitAndPoll(
      "I've been feeling disconnected from who I used to be for about two years. " +
      "I don't know if it's depression or just life. Should I go to therapy?",
      "p05",
    );
    assertSucceeded(run, "P05");
    assertSessionCompleted(session, "P05");
    assertSynthesizedOutput(session, "P05");
    assertDeliveryGatePasses(session, "P05");
    assertNoInternalLeak(run, "P05");
  }, 60000);

  it("P06: Long, detailed input — complex acquisition decision (stress test for parsing)", async () => {
    const { run, session } = await submitAndPoll(
      "We are a mid-market software company with $50M ARR and considering acquiring a competitor " +
      "that has $20M ARR but has been losing customers at 15% annually. The target has patents we " +
      "want and a team of 40 engineers. The asking price is $80M which is 4x their current ARR. " +
      "Our board is split: three members want to proceed because of the patent portfolio and talent " +
      "acquisition angle, and two members believe the customer churn signals deep product-market fit " +
      "problems that no amount of integration work can fix. Our own legal team has flagged two " +
      "regulatory concerns in the target's largest market which represents 35% of their revenue. " +
      "Our integration capacity is limited: our last acquisition took 18 months to integrate and " +
      "cost us 20% productivity loss during that period. We have $40M in cash and would need to " +
      "raise $40M in debt at current rates of approximately 8%. The deal must close within 45 days " +
      "or the seller will pursue another buyer. Given all of this — do we proceed with the acquisition?",
      "p06",
    );
    assertSucceeded(run, "P06");
    assertSessionCompleted(session, "P06");
    assertSynthesizedOutput(session, "P06");
    assertDeliveryGatePasses(session, "P06");
    assertNoInternalLeak(run, "P06");
    assertDecisionSections(session, "P06");
  }, 60000);

  it("P07: Startup runway — 90 days, bridge round vs clean shutdown", async () => {
    const { run, session } = await submitAndPoll(
      "My startup has 90 days of runway. I have two options: take a bridge round at punitive terms " +
      "(3x liquidation preference, full ratchet anti-dilution) or shut down cleanly and return " +
      "what's left to investors. The product has real users but no clear path to profitability. " +
      "What do I do?",
      "p07",
    );
    assertSucceeded(run, "P07");
    assertSessionCompleted(session, "P07");
    assertSynthesizedOutput(session, "P07");
    assertDeliveryGatePasses(session, "P07");
    assertNoInternalLeak(run, "P07");
    assertDecisionSections(session, "P07");
  }, 60000);

  it("P08: Financial analysis — $200K in savings, pay off 4.2% mortgage or invest in index funds", async () => {
    const { run, session } = await submitAndPoll(
      "I have $200K in savings. I can pay off my mortgage early or invest it all in index funds. " +
      "The mortgage interest rate is 4.2%. I have 18 years left on the mortgage. " +
      "I'm 42 years old, in a stable job, and have a six-month emergency fund separately. " +
      "What's the right call?",
      "p08",
    );
    assertSucceeded(run, "P08");
    assertSessionCompleted(session, "P08");
    assertSynthesizedOutput(session, "P08");
    assertDeliveryGatePasses(session, "P08");
    assertNoInternalLeak(run, "P08");
  }, 60000);

  it("P09: Launch decision — product not ready, competitor will own category in 45 days", async () => {
    const { run, session } = await submitAndPoll(
      "We need to launch a product in 45 days or our competitor will own the category. " +
      "Our team says it's not ready — there are three significant UX issues and one security " +
      "concern that hasn't been fully resolved. Do we launch anyway?",
      "p09",
    );
    assertSucceeded(run, "P09");
    assertSessionCompleted(session, "P09");
    assertSynthesizedOutput(session, "P09");
    assertDeliveryGatePasses(session, "P09");
    assertNoInternalLeak(run, "P09");
    assertDecisionSections(session, "P09");
  }, 60000);

  it("P10: Follow-up scenario — extended deadline changes the calculus", async () => {
    // Simulates a follow-up: the user re-frames the same decision with a changed constraint.
    // Verifies the pipeline handles constraint reversal without breaking delivery.
    const { run, session } = await submitAndPoll(
      "We were considering whether to launch our product in 45 days before our competitor. " +
      "The situation has changed: the competitor's launch has been delayed and we now have " +
      "6 months instead of 45 days. The team still says the product isn't ready. " +
      "Does the extended timeline change what we should do?",
      "p10",
    );
    assertSucceeded(run, "P10");
    assertSessionCompleted(session, "P10");
    assertSynthesizedOutput(session, "P10");
    assertDeliveryGatePasses(session, "P10");
    assertNoInternalLeak(run, "P10");
  }, 60000);

  it("P11: Special characters, emoji, and markdown — regression for pipeline stall", async () => {
    const { run, session } = await submitAndPoll(
      "I've been offered a new role 🎯 and I'm torn between two options:\n\n" +
      "**Option A**: Stay at my current company — stable, well-paid, boring.\n" +
      "**Option B**: Join a startup — 40% pay cut, equity, high risk.\n\n" +
      "The startup's founder told me: \"This is a once-in-a-decade opportunity\" but I've heard " +
      "that before. My partner is supportive but worried about the financial impact. " +
      "What should I do? (Note: our mortgage rate is 3.8% & we have ~6 months of savings.)",
      "p11",
    );
    assertSucceeded(run, "P11");
    assertSessionCompleted(session, "P11");
    assertSynthesizedOutput(session, "P11");
    assertDeliveryGatePasses(session, "P11");
    assertNoInternalLeak(run, "P11");
  }, 60000);

  it("P12: Reproduce empty output regression — long prompt with high constraint density", async () => {
    // Reproduces the class of failure where a session completes but synthesizedOutput is
    // withheld or empty, causing the delivery gate to block after status is 'completed'.
    // This test MUST FAIL loudly if that regression reoccurs.
    const { run, session } = await submitAndPoll(
      "I am the CEO of a 200-person company. We have three divisions: " +
      "a profitable core business (70% of revenue), a growing new product line (25%), " +
      "and a failing experimental unit (5%). The board wants me to shut down the experimental " +
      "unit to cut costs by $2M annually. The experimental unit team has 15 people who are " +
      "our best engineers — if I shut it down, I will lose at least 8 of them. Those 8 engineers " +
      "are critical to the new product line. The head of the experimental unit is my most trusted " +
      "direct report. Do I shut it down?",
      "p12",
    );
    assertSucceeded(run, "P12");
    assertSessionCompleted(session, "P12");
    // This is the key regression assertion: the system must not produce empty output.
    expect(
      session.synthesizedOutput,
      "[P12] REGRESSION: session completed but synthesizedOutput is empty — this is the exact failure mode this test is designed to catch",
    ).toBeTruthy();
    assertDeliveryGatePasses(session, "P12");
  }, 60000);

  it("P13: Very short input 'Take the job.' — system must not silently fail", async () => {
    const { run, session } = await submitAndPoll("Take the job.", "p13");
    assertSucceeded(run, "P13");
    assertSessionCompleted(session, "P13");
    // For very short prompts the system may produce a clarification or a short answer.
    // The key invariant: it must not succeed with zero content.
    const synth = session.synthesizedOutput;
    const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
    const hasOutput = !!(synth && typeof synth === "string" && synth.trim().length > 0) ||
                      !!(ai.publicDecisionOutput && typeof ai.publicDecisionOutput === "string");
    expect(
      hasOutput,
      "[P13] INVARIANT: system must not silently succeed with zero output on a very short prompt",
    ).toBe(true);
  }, 60000);

  it("P14: Multi-option decision — three job offers with different tradeoffs", async () => {
    const { run, session } = await submitAndPoll(
      "I have three job offers. " +
      "Company A: $180K, stable public company, good work-life balance, but low growth ceiling. " +
      "Company B: $220K, Series B startup with 0.3% equity, high risk, likely 60-hour weeks. " +
      "Company C: $150K but fully remote, mission-driven nonprofit, strong team culture. " +
      "I'm 34, single, renting in a HCOL city, and I have $80K in savings. Which do I take?",
      "p14",
    );
    assertSucceeded(run, "P14");
    assertSessionCompleted(session, "P14");
    assertSynthesizedOutput(session, "P14");
    assertDeliveryGatePasses(session, "P14");
    assertNoInternalLeak(run, "P14");
    assertDecisionSections(session, "P14");
  }, 60000);

  it("P15: 50/50 partnership deadlock — buy him out or let him buy me out", async () => {
    const { run, session } = await submitAndPoll(
      "My business partner and I are deadlocked on every major decision. " +
      "We've been 50/50 partners for 6 years building a $3M ARR services business. " +
      "He wants to stay small and profitable. I want to raise money and grow aggressively. " +
      "There's no obvious compromise. Should I buy him out or let him buy me out?",
      "p15",
    );
    assertSucceeded(run, "P15");
    assertSessionCompleted(session, "P15");
    assertSynthesizedOutput(session, "P15");
    assertDeliveryGatePasses(session, "P15");
    assertNoInternalLeak(run, "P15");
    assertDecisionSections(session, "P15");
  }, 60000);

  it("P16: High-pressure team conflict — star engineer threatening to quit over technical direction", async () => {
    const { run, session } = await submitAndPoll(
      "My best engineer — the person who built our core product — told me today that if we " +
      "proceed with the new architectural direction the CTO is pushing, he will leave. " +
      "He has a competing offer already lined up. Losing him would be devastating. " +
      "But the CTO's direction is technically correct for long-term scalability. " +
      "I can't have both. What do I do?",
      "p16",
    );
    assertSucceeded(run, "P16");
    assertSessionCompleted(session, "P16");
    assertSynthesizedOutput(session, "P16");
    assertDeliveryGatePasses(session, "P16");
    assertNoInternalLeak(run, "P16");
  }, 60000);

  it("P17: Product-market fit decision with hard runway constraint", async () => {
    const { run, session } = await submitAndPoll(
      "We have a SaaS product with 200 paying customers and $800K ARR, but churn is running " +
      "at 25% annually. We have 8 months of runway. The founding team believes we haven't found " +
      "product-market fit yet and wants to spend the runway on a major product pivot. " +
      "Our largest investor wants us to cut costs, extend runway to 18 months, and grind out " +
      "the current product. We cannot do both. Which path do we take?",
      "p17",
    );
    assertSucceeded(run, "P17");
    assertSessionCompleted(session, "P17");
    assertSynthesizedOutput(session, "P17");
    assertDeliveryGatePasses(session, "P17");
    assertNoInternalLeak(run, "P17");
    assertDecisionSections(session, "P17");
  }, 60000);

});
