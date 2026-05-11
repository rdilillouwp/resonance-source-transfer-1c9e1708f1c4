import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";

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
The analysis examined three constraint layers.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep analysis confirms alignment.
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
The analysis examined three constraint layers. The structural layer is decisive.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms the recommended path aligns with stated constraints.
<!-- /BLOCK_DEEP_VIEW -->`;

const RICH_ANALYSIS_TEXT = `The situation presents a clearly structured decision problem with identifiable constraints, available options, and asymmetric consequences. The dominant constraint is operative. The evidence supports a directional conclusion. This financial decision affects income, job stability, savings, money allocation, business viability, family and dependent security.`;

const ADES_DECISION_SPACE = JSON.stringify({
  availableOptions: ["take the primary option", "maintain current position"],
  explicitlyProhibitedMoves: [],
  implicitlyProhibitedMoves: [],
  scopeDescription: "Binary decision",
  decisionScopeType: "open_choice",
  extractionConfidence: "high",
  normalizedAvailableActions: ["take_primary_option", "maintain_current_position"],
  normalizedExplicitlyProhibitedActions: [],
  normalizedImplicitlyProhibitedActions: [],
});

const ADES_CONSTRAINT = JSON.stringify({
  constraints: ["financial stability", "family obligations"],
  dominantConstraint: "financial stability",
  layers: { structural: ["mortgage"], emotional: ["family"], legal: [], market: ["timing"] },
  decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
});

const ADES_VALIDITY = JSON.stringify({
  checks: {
    C1: { pass: true, reason: "ok" }, C2: { pass: true, reason: "ok" },
    C3: { pass: true, reason: "ok" }, C4: { pass: true, reason: "ok" },
    C5: { pass: true, reason: "ok" }, C6: { pass: true, reason: "ok" },
    C7: { pass: true, reason: "ok" },
  },
  structuredOutput: {
    singleDecision: "Take the primary option",
    dominantConstraint: "financial stability",
    tradeoff: { protected: "financial security", sacrificed: "short-term comfort" },
    reversalCondition: "Financial position changes by 30%",
    primaryFailureRisk: "Instability in chosen path",
  },
});

const ADES_CAUSAL = JSON.stringify({ operative: true, reasoning: "Removing the constraint would change the decision." });

const DECISION_FIELDS = JSON.stringify({
  decision: "Take the primary option.",
  primary_risk: "Financial exposure increases.",
  why: "The dominant constraint forces the primary option.",
  reversal_condition: "Reverse if obligations decrease by 30%.",
  action: "Initiate within 72 hours.",
  confidence: "Medium",
});

const COGNITIVE_MODEL = JSON.stringify({
  entities: ["decision-maker", "primary option"], goals: ["resolve constraint"],
  constraints: ["financial obligation"], known_facts: ["constraint is operative"],
  unknowns: ["exact timeline"], assumptions: [{ text: "Constraint is accurate", type: "explicit", fragility: "solid", supported_by: "user" }],
  causal_links: [{ from: "constraint", to: "option", strength: "strong", reversible: false }],
  decision_axes: ["stability vs upside"], failure_modes: ["option fails"],
  confidence_notes: ["high"],
});

const HYPOTHESIS = JSON.stringify({
  hypotheses: [{ label: "Primary", summary: "Primary path resolves constraint.", supporting_evidence: ["binding constraint"], key_assumptions: ["accurate"], main_risk: "less relief", what_would_disconfirm_it: "constraint relaxes", relative_strength_initial: "strong" }],
  leading_hypothesis_label: "Primary",
  selection_logic: "Binding constraint makes primary option viable.",
});

const ADVERSARIAL = JSON.stringify({ challenge_findings: [], assumption_fragility: [], survives_challenge: true, requires_reselection: false, residual_risk_summary: "Survives." });
const MULTI_ANGLE = JSON.stringify({ attacks: [] });
const CONSEQUENCE = JSON.stringify({ primary_outcome: "Resolves constraint.", secondary_effects: [], worst_case: "Partial resolution.", reversibility: "partially_reversible", time_horizon: "medium_term", failure_simulation: { how_failure_manifests: "instability", revealing_signal: "no improvement in 3 months", cost_of_failure: "continued exposure", failure_severity: "moderate", time_to_detection: "short_term" } });

function mockResponse(output: string): ModelCallResult {
  return { output, promptTokens: 150, completionTokens: 300, model: "gpt-4o", finishReason: "stop" };
}

vi.mocked(callModel).mockImplementation(async (options: ProviderCallOptions): Promise<ModelCallResult> => {
  const messages = options.messages ?? [];
  const sys = messages.find(m => m.role === "system")?.content ?? "";
  const usr = messages.find(m => m.role === "user")?.content ?? "";
  const combined = `${sys}\n${usr}`;

  if (combined.includes("decision space") || combined.includes("availableOptions")) return mockResponse(ADES_DECISION_SPACE);
  if (combined.includes("extract") && combined.includes("constraint")) return mockResponse(ADES_CONSTRAINT);
  if (combined.includes("validity") || combined.includes("C1") || (combined.includes("check") && combined.includes("C3"))) return mockResponse(ADES_VALIDITY);
  if (combined.includes("causal") || combined.includes("operative")) return mockResponse(ADES_CAUSAL);
  if (combined.includes("decision") && combined.includes("primary_risk")) return mockResponse(DECISION_FIELDS);
  if (combined.includes("cognitive") || combined.includes("entities")) return mockResponse(COGNITIVE_MODEL);
  if (combined.includes("hypothes")) return mockResponse(HYPOTHESIS);
  if (combined.includes("adversarial") || combined.includes("challenge")) return mockResponse(ADVERSARIAL);
  if (combined.includes("attack") || combined.includes("multi-angle")) return mockResponse(MULTI_ANGLE);
  if (combined.includes("consequence") || combined.includes("simulation")) return mockResponse(CONSEQUENCE);
  return mockResponse(RICH_ANALYSIS_TEXT);
});

let request: ReturnType<typeof supertest>;
let server: Server;
let inviteCode: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  registerRoutes(app);
  server = createServer(app);
  await new Promise<void>((res) => server.listen(0, res));
  request = supertest(server);

  const codeValue = `CONCURRENT_STRESS_${Date.now()}`;
  const created = await storage.createInviteCode({
    code: codeValue, maxUses: 100, currentUses: 0,
    expiresAt: new Date(Date.now() + 3600000),
    rewardBonusUses: 0,
  });
  inviteCode = created.code;
}, 30_000);

afterAll(async () => {
  if (server) await new Promise<void>((res) => server.close(() => res()));
}, 10_000);

async function submitAndPoll(prompt: string, label: string): Promise<{ status: string; sessionId?: number }> {
  const inviteRes = await request.post("/api/invite/redeem").send({ code: inviteCode });
  const sessionCookie = inviteRes.headers["set-cookie"];
  const agent = supertest.agent(server);
  if (sessionCookie) {
    const cookieStr = Array.isArray(sessionCookie) ? sessionCookie[0] : sessionCookie;
    agent.set("Cookie", cookieStr);
  }

  const res = await agent.post("/v1/parses").send({
    prompt,
    tier: "standard",
    analysisType: "general",
    category: "general",
  });

  if (res.status !== 201 && res.status !== 200) {
    return { status: "submit_failed" };
  }

  const runId = res.body.id;
  const deadline = Date.now() + 90_000;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const poll = await agent.get(`/v1/parses/${runId}`);
    const body = poll.body as ParseRunApiResponse;
    if (body.status === "succeeded" || body.status === "failed") {
      return { status: body.status, sessionId: body.result?.sessionId as number | undefined };
    }
  }

  return { status: "timeout" };
}

describe("concurrent stress test (#724)", () => {
  it("all 3 concurrent prompt submissions reach terminal state", async () => {
    const prompts = [
      "I need to decide between two job offers. One pays more but requires relocation.",
      "Should I invest my emergency fund in index funds or keep it in savings?",
      "My startup is running out of runway. Do we pivot or shut down?",
    ];

    const results = await Promise.all(
      prompts.map((p, i) => submitAndPoll(p, `C${i + 1}`)),
    );

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      expect(
        r.status,
        `Prompt C${i + 1} must reach a terminal state (succeeded or failed), got: ${r.status}`,
      ).toMatch(/^(succeeded|failed)$/);
    }

    const succeededCount = results.filter((r) => r.status === "succeeded").length;
    expect(
      succeededCount,
      `At least 2 of 3 concurrent submissions must succeed, got ${succeededCount}`,
    ).toBeGreaterThanOrEqual(2);

    for (const r of results) {
      if (r.status === "succeeded" && r.sessionId) {
        const session = await storage.getSession(r.sessionId);
        expect(session, `Session ${r.sessionId} must exist in storage`).not.toBeNull();
        expect(session!.status).toBe("completed");
        const stdOut = session!.standardOutput ?? "";
        expect(
          stdOut.length,
          `Succeeded session ${r.sessionId} must have non-empty standardOutput`,
        ).toBeGreaterThan(0);
      }
    }
  }, 180_000);
});
