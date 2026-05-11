import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { createHmac, randomBytes } from "crypto";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(() => undefined),
  resolveServerApiKey: vi.fn(() => undefined),
  getAdminIntegratedProviders: vi.fn(() => []),
  getDefaultModelForProvider: vi.fn(() => "gpt-4o"),
  getProviderStatus: vi.fn(() => ({ openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" })),
  PROVIDER_STATUS: { openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" },
  isRetryableProviderError: vi.fn(() => false),
  getFailoverProviders: vi.fn(() => []),
}));

vi.mock("../../server/lib/runtime/providers/openai", () => {
  const SHELL = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Based on the analysis, the recommended path forward is clear.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option.
WHAT MATTERS MOST: The dominant constraint outweighs alternatives.
WHERE THIS GETS UNSTABLE: If financial position changes by 30%.
WHEN THE ANSWER CHANGES: If new information alters the constraint.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The analysis examined three constraint layers. The structural layer is decisive.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep analysis confirms alignment with stated constraints and decision space.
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

interface ParseRunApiResponse {
  id: number;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled";
  result?: { sessionId?: number; [key: string]: unknown };
  error?: string;
}

const CANONICAL_SHELL_RESPONSE = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The analysis is complete. The recommended path resolves the dominant tension.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option.
WHAT MATTERS MOST: Financial stability is the operative constraint.
WHERE THIS GETS UNSTABLE: If financial position changes by more than 30%.
WHEN THE ANSWER CHANGES: If new information alters the dominant constraint.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The analysis examined three constraint layers. The structural layer is decisive and drives the recommendation. The relational layer adds complexity but does not overturn the structural logic.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence. The available evidence provides sufficient specificity.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms the recommended path aligns with stated constraints.
<!-- /BLOCK_DEEP_VIEW -->`;

const RICH_ANALYSIS_TEXT = `The situation presents a clearly structured decision problem with identifiable constraints, available options, and asymmetric consequences. The dominant constraint is operative. The evidence supports a directional conclusion. This financial decision affects income, job stability, savings, money allocation, business viability, family and dependent security. The risk profile has been evaluated across each decision axis. Budget and funds constraints are operative. The company and startup-adjacent risks are factored in. Children and family obligations are part of the structural calculus. Staying vs. leaving involves weighing opportunity against the cost of departure.`;

const ADES_DECISION_SPACE = JSON.stringify({
  availableOptions: ["take the primary option", "maintain current position"],
  explicitlyProhibitedMoves: [],
  implicitlyProhibitedMoves: ["delay indefinitely without a new trigger", "defer to others entirely"],
  scopeDescription: "Binary decision between two concrete paths with a binding constraint.",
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
  reasoning: "Removing the dominant constraint (financial stability) would change the decision.",
});

const DECISION_FIELDS = JSON.stringify({
  decision: "Take the primary option. The binding financial constraint makes the alternative non-viable.",
  primary_risk: "Financial exposure increases materially if the chosen path fails to deliver stability.",
  why: "The dominant constraint — financial obligations and family security — forces the primary option.",
  reversal_condition: "Reverse if financial obligations decrease by more than 30%.",
  action: "Initiate the primary option within 72 hours.",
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
      summary: "The dominant constraint points to the primary option as the most viable path.",
      supporting_evidence: ["The binding financial constraint makes the alternative non-viable", "The primary option addresses the constraint directly"],
      key_assumptions: ["The dominant constraint is accurately described", "The primary option resolves the constraint within the required timeframe"],
      main_risk: "The primary path may deliver less relief than anticipated.",
      what_would_disconfirm_it: "New information showing the constraint is not as binding as described.",
      relative_strength_initial: "strong",
    },
    {
      label: "Alternative Path",
      summary: "The alternative option could succeed if the binding constraint relaxes.",
      supporting_evidence: ["Alternative has merit on its own terms"],
      key_assumptions: ["The constraint could change"],
      main_risk: "The constraint does not change.",
      what_would_disconfirm_it: "Constraint does not change within decision window.",
      relative_strength_initial: "moderate",
    },
  ],
  leading_hypothesis_label: "Primary Path",
  selection_logic: "The binding financial constraint makes the primary option the only viable choice.",
});

const ADVERSARIAL_CHALLENGE_RESPONSE = JSON.stringify({
  challenge_findings: [
    { category: "unsupported_assumption", finding: "The financial constraint may be less binding than stated.", severity: "minor" },
  ],
  assumption_fragility: [
    { assumption: "Financial stability requires the primary option", fragility: "held", reason: "Holds under stated constraints." },
  ],
  survives_challenge: true,
  requires_reselection: false,
  residual_risk_summary: "The leading hypothesis survives adversarial challenge.",
});

const MULTI_ANGLE_ATTACK_RESPONSE = JSON.stringify({
  attacks: [
    { attack_type: "contradiction_injection", attack_vector: "Stated constraint contradicts alternative viability.", failure_condition: "Alternative requires more runway.", impact_on_conclusion: "Resolves in favor of primary.", credible: false, resolved: true },
    { attack_type: "hidden_variable_attack", attack_vector: "Unidentified factor could help alternative.", failure_condition: "Hidden opportunity materializes.", impact_on_conclusion: "Low credibility.", credible: false, resolved: true },
  ],
});

const CONSEQUENCE_SIMULATION_RESPONSE = JSON.stringify({
  primary_outcome: "Following the recommended path resolves the binding constraint.",
  secondary_effects: ["Relationship dynamics settle.", "Short-term comfort reduced but medium-term stability increases."],
  worst_case: "Recommended path delivers less relief than anticipated.",
  reversibility: "partially_reversible",
  time_horizon: "medium_term",
  failure_simulation: {
    how_failure_manifests: "Primary option fails to deliver stability.",
    revealing_signal: "No improvement in 3 months.",
    cost_of_failure: "Continued exposure to constraint.",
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
  if (sysStr.includes("hypothesis generation engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", summary: "Primary path resolves binding constraint.", assumptions: ["constraint is as described"], supporting_evidence: ["binding financial constraint"], risk: "less relief", disconfirmers: ["constraint less binding"] },
      { id: "h2", summary: "Alternative could succeed if constraint relaxes.", assumptions: ["constraint could change"], supporting_evidence: ["alternative has merit"], risk: "constraint persists", disconfirmers: ["constraint unchanged"] },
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
  if (sysStr.includes("high-fidelity cognitive translator") || sysStr.includes("BLOCK_EXECUTIVE_BRIEF") || sysStr.includes("BLOCK_CORE_READ") || usrStr.includes("BLOCK_EXECUTIVE_BRIEF") || usrStr.includes("BLOCK_CORE_READ")) return mockResponse(CANONICAL_SHELL_RESPONSE);

  const topicalContext = usrStr.slice(0, 300).replace(/\n+/g, " ");
  return mockResponse(`${RICH_ANALYSIS_TEXT} Relevant context from input: ${topicalContext}`);
});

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

  const org = await storage.createOrganization({
    name: `Concurrent Stress Org ${Date.now()}`,
    contactEmail: `concurrent-stress-${Date.now()}@test.example.com`,
  });

  const plainKey = "rk_test_" + randomBytes(16).toString("hex");
  authHeader = `Bearer ${plainKey}`;

  await storage.createApiKey({
    orgId: org.id,
    keyHash: hashKey(plainKey),
    keyPrefix: plainKey.slice(0, 12),
    label: "Concurrent Stress Key",
    isActive: true,
  });

  const tier = await storage.getProtocolTierBySlug("full_protocol");
  if (!tier) {
    throw new Error("full_protocol tier not found — server startup seeding may have failed");
  }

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
    description: "Concurrent stress test credits",
  });
}, 60000);

afterAll(async () => {
  if (server) {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 10_000);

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
    .set("Idempotency-Key", uid(`cs-${label}`))
    .send({ input: prompt, tier: "full_protocol" });

  if (submitRes.status !== 202) {
    throw new Error(
      `[${label}] Failed to submit (HTTP ${submitRes.status}): ${JSON.stringify(submitRes.body)}`,
    );
  }

  const runId: number = (submitRes.body as ParseRunApiResponse).id;
  const deadline = Date.now() + 90_000;

  while (Date.now() < deadline) {
    const pollRes = await req
      .get(`/v1/parses/${runId}`)
      .set("Authorization", authHeader);
    const run = pollRes.body as ParseRunApiResponse;
    if (run.status === "succeeded" || run.status === "failed") {
      const sessionId: number | undefined = run.result?.sessionId;
      if (!sessionId) {
        throw new Error(
          `[${label}] Run ${runId} completed (status=${run.status}) but result.sessionId is missing`,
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
    `[${label}] Run ${runId} did not complete within 90 seconds`,
  );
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
  const internal = ["adaptiveIntelligence", "adesResult", "governorTier", "spineIntegrity", "slflHistory", "phaseRoute"];
  for (const field of internal) {
    expect(
      serialized,
      `[${label}] public result must not expose internal field "${field}"`,
    ).not.toContain(field);
  }
}

describe("concurrent stress test — full_protocol 24-phase (#724)", () => {
  it("all 3 concurrent full_protocol submissions succeed with non-empty synthesizedOutput", async () => {
    const prompts = [
      "I need to decide between two job offers. One pays 40% more but requires relocating my family across the country. My spouse has a career here and my children are in a critical school year. The higher-paying job has better long-term prospects but the lower-paying job offers stability and keeps our support network intact. We have $50K in savings and a mortgage.",
      "Should I invest my $200K emergency fund in index funds or keep it in high-yield savings? I am 42 with two dependents, a mortgage with 22 years remaining, and my employer just announced potential layoffs in Q3. My spouse works part-time. We have no other liquid savings beyond retirement accounts.",
      "My startup is running out of runway in 4 months. We have 12 employees, $800K ARR growing 15% quarterly, and a term sheet for $3M at a 40% dilution. The alternative is to cut staff to 5 people and try to reach profitability. Three of our best engineers have competing offers. The board is split.",
    ];

    const results = await Promise.all(
      prompts.map((p, i) => submitAndPoll(p, `CS${i + 1}`)),
    );

    for (let i = 0; i < results.length; i++) {
      const { run, session } = results[i];
      const label = `CS${i + 1}`;

      expect(
        run.status,
        `[${label}] run must succeed, got "${run.status}" — error: ${run.error ?? "(none)"}`,
      ).toBe("succeeded");

      expect(
        session.status,
        `[${label}] session must be completed after a succeeded run — got "${session.status}"`,
      ).toBe("completed");

      assertSynthesizedOutput(session, label);
      assertDeliveryGatePasses(session, label);
      assertNoInternalLeak(run, label);
    }
  }, 180_000);

  it("concurrent runs produce independent sessions with distinct output", async () => {
    const prompts = [
      "We are considering acquiring a competitor for $15M. They have patents we need and 30 enterprise customers, but their tech debt is significant and two key engineers plan to leave post-acquisition.",
      "I have been offered a partnership at my law firm. It requires a $500K capital contribution. My current compensation would increase 60% but I would lose the flexibility to leave. My spouse wants me to take it. I am not sure the firm will survive the next five years of market consolidation.",
    ];

    const results = await Promise.all(
      prompts.map((p, i) => submitAndPoll(p, `INDEP${i + 1}`)),
    );

    const sessionIds = results.map(r => r.session.id);
    expect(new Set(sessionIds).size, "Each concurrent run must create a distinct session").toBe(sessionIds.length);

    for (let i = 0; i < results.length; i++) {
      const { run, session } = results[i];
      expect(run.status).toBe("succeeded");
      assertSynthesizedOutput(session, `INDEP${i + 1}`);
    }

    const output0 = results[0].session.synthesizedOutput ?? "";
    const output1 = results[1].session.synthesizedOutput ?? "";
    expect(
      output0 === output1 && output0.length > 0,
      "Concurrent sessions should not produce identical output (cross-contamination check)",
    ).toBe(false);
  }, 180_000);
});
