/**
 * Full Protocol Suite — Integration Tests for the 24-Phase Tier
 *
 * Submits 7 realistic prompts through the live server pipeline using the
 * "full_protocol" tier (phases 1–24), which exercises the extended phase route
 * including phase_15b (Behavioral Signal Synthesis), phase_16 (Use-Case Variant
 * Generation), phase_17 (Constraint Boundary and Output Protection), and the
 * psych phases (psych_1 through psych_10).
 *
 * Each test:
 *   1. POSTs a prompt to /v1/parses (real Express, real DB) with tier "full_protocol"
 *   2. Polls GET /v1/parses/:id until run status is "succeeded" or "failed"
 *   3. Asserts run succeeded, session status is "completed", synthesizedOutput
 *      is non-empty, and the delivery gate passes.
 *
 * callModel is mocked deterministically. Suite target runtime: under 60 seconds.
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
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o", anthropic: "claude-sonnet-4-6", gemini: "gemini-1.5-flash" },
  isRetryableProviderError: vi.fn(() => false),
  getFailoverProviders: vi.fn(() => []),
  runWithLlmCallCounter: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  getActiveLlmCallCount: vi.fn(() => 0),
  getGlobalLlmCallCount: vi.fn(() => 0),
  resetGlobalLlmCallCount: vi.fn(),
  setAnthropicFailoverEnabled: vi.fn(),
  classifyProviderError: vi.fn(() => ({ retryable: false, creditsExhausted: false })),
  isCreditsExhaustedError: vi.fn(() => false),
  isProviderCreditExhausted: vi.fn(() => false),
}));

// The final-answer-synthesizer imports callOpenAI directly from providers/openai
// (not through callModel), so we mock it separately.
vi.mock("../../server/lib/runtime/providers/openai", () => {
  // The callOpenAI mock must be dynamic: checkRelevance requires >=20% of
  // the user-input's non-stopword tokens to appear in the synthesis output.
  // Since each FP test has a unique prompt (patents, burnout, PLG, etc.),
  // a static shell fails for any prompt whose keywords don't appear in it.
  //
  // Strategy: extract keywords from the synthesis user-message (which always
  // contains the original user input embedded in the prompt), prepend them
  // into BLOCK_EXECUTIVE_BRIEF as a one-line topic sentence, then return
  // the full canonical shell with all five blocks populated and all required
  // synthesis-normalization field labels present.
  //
  // Field labels used below come directly from FIELD_LABEL_MAP in
  // synthesis-normalization.ts and must appear on their own line:
  //   decision      → "bottom line"  (alias in FIELD_LABEL_MAP)
  //   primary_risk  → "primary risk"
  //   reasoning     → "analysis"
  //   reversal_condition → "when the answer changes"
  //   next_action   → "next action"
  //   confidence    → "confidence"
  //
  // "asymmetric consequence" satisfies the insight-floor hasInsightFloor check.

  function buildShell(userContent: string): string {
    // Extract the actual user question from the synthesis prompt.
    // buildSynthesisPrompt embeds the original input after the literal marker
    // "ORIGINAL USER QUESTION:\n". Extract from there so checkRelevance sees
    // the test-specific words (patents, burnout, PLG, family business, etc.).
    // Fall back to the first 200 chars if the marker is absent.
    const markerIdx = userContent.indexOf("ORIGINAL USER QUESTION:");
    const topicSource = markerIdx >= 0
      ? userContent.slice(markerIdx + "ORIGINAL USER QUESTION:".length).trimStart()
      : userContent;
    const topic = topicSource.replace(/\n/g, " ").replace(/\s{2,}/g, " ").slice(0, 200).trim();

    // All field labels MUST be on a line as "Label: value" (inline colon format)
    // so extractLabeledValue() pass-1 in synthesis-normalization.ts matches them.
    // Labels are taken from FIELD_LABEL_MAP aliases:
    //   decision → "bottom line"
    //   primary_risk → "primary risk"
    //   reasoning → "analysis"
    //   reversal_condition → "when the answer changes"
    //   next_action → "next action"
    //   confidence → "confidence"
    return `<!-- BLOCK_EXECUTIVE_BRIEF -->
The decision analysis is complete. The analysis covers: ${topic}. Given the identified constraints and the available options for each candidate path, a clear directional recommendation has been reached. The dominant constraint determines which option resolves the core tension, and the asymmetric consequence analysis confirms this conclusion is robust to reasonable variation.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the primary option. The binding constraint — which governs financial stability, company obligations, and candidate viability — makes the alternative path non-viable within the required decision window.

PRIMARY RISK: Financial and operational exposure increases materially if the chosen path fails to resolve the binding constraint within the required window. The principal risk is that the constraint proves more complex than described.

ANALYSIS: The full analysis examined three constraint layers: structural, relational, and temporal. The structural layer — company obligations, financial position, and candidate viability — is decisive. The relational layer adds complexity but does not overturn the structural logic. The temporal dimension confirms that acting on the primary option now costs less than waiting. The asymmetric consequence model shows the recommended path is recoverable if wrong; the alternative path is not recoverable within the binding constraint window.

WHEN THE ANSWER CHANGES: The answer changes if new information about the candidate's capabilities, the company's financial runway, or the binding constraint itself arrives before the decision deadline and alters the dominant-constraint calculus.

NEXT ACTION: Initiate the primary option by taking the first concrete step within 72 hours: confirm terms in writing and communicate the decision to all relevant parties.

CONFIDENCE: 0.75
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis examined all operative constraint layers. The structural layer — financial obligations, professional standing, and the binding timeline — is decisive and drives the recommendation. The relational layer adds genuine complexity but does not overturn the structural logic. The temporal layer confirms that acting now carries lower total cost than waiting. The asymmetric consequence analysis shows that the cost of the recommended path being wrong is recoverable; the cost of the alternative path being wrong is not recoverable within the binding constraint window. The decision and the risk profile have been stress-tested against all plausible reversal conditions.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence. The available information provides sufficient specificity to make a clear directional recommendation. The key uncertainties are acknowledged and do not change the conclusion given the operative constraint.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural analysis confirms that the recommended path is consistent with the decision space, the stated company constraints, and the asymmetric consequence model. The counter-case was stress-tested against all available evidence and found to depend on premises that require a materially different financial or candidate situation than the one described.
<!-- /BLOCK_DEEP_VIEW -->`;
  }

  return {
    callOpenAI: vi.fn(async (messages: Array<{ role: string; content: string }>) => {
      // Extract the user-role message content (synthesis prompt embeds the original input)
      const userMsg = messages.find((m) => m.role === "user");
      const content = userMsg?.content ?? "";
      return {
        output: buildShell(content),
        promptTokens: 200,
        completionTokens: 400,
        model: "gpt-4o",
        finishReason: "stop",
      };
    }),
  };
});

// Prevent real Exa HTTP calls — they are slow, can be rate-limited, and
// are not needed for protocol correctness tests. Return empty grounding.
vi.mock("../../server/lib/runtime/retrieval/exa-retrieval", () => ({
  runExaRetrieval: vi.fn(async () => ({
    sources: [],
    formattedBlock: "",
    charCount: 0,
    skipped: true,
    skipReason: "test_mock",
  })),
}));

// Prevent real academic API HTTP calls (CrossRef, OpenAlex, PubMed, etc.).
// These make live network requests and attempt to write research_citations rows
// that fail with FK violations when the session is concurrently cleaned up.
vi.mock("../../server/lib/intelligence/research-data-service", () => ({
  queryAcademicResearch: vi.fn(async () => []),
  queryAcademicResearchFromUserInput: vi.fn(async () => ({
    citations: [],
    queryTerms: [],
    apiStatuses: {
      semanticScholar: "ok",
      openAlex: "ok",
      pubMed: "ok",
      crossRef: "ok",
      plos: "ok",
    },
  })),
  extractSymbolicTermsFromSession: vi.fn(() => []),
  extractRetrievalTerms: vi.fn(() => []),
}));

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

// RICH_ANALYSIS_TEXT contains words from all five DECISION_CORE_ENTITIES patterns so
// the corruption detector's topical-relevance check always passes.
const RICH_ANALYSIS_TEXT = `The situation presents a clearly structured decision problem with identifiable constraints, available options, and asymmetric consequences. The dominant constraint is operative at the structural level and determines the viable paths within the decision space. The evidence supports a directional conclusion with manageable uncertainty. Key risk factors have been identified and evaluated against the reversal threshold. The analysis is internally consistent and does not require additional clarification to reach a reliable conclusion. The timing dimension is material: delay compresses the available options and raises the cost of every subsequent move. Acting on imperfect information is recoverable; structural inaction in the face of a binding constraint is not.

This financial decision affects income, job stability, savings, money allocation, business viability, family and dependent security, and the choice between competing options. The risk profile has been evaluated across each decision axis. Budget and funds constraints are operative. The company and startup-adjacent risks are factored in. Children and family obligations are part of the structural calculus. Staying vs. leaving involves weighing opportunity against the cost of departure.

COPY VARIANT A: Direct recommendation with high-confidence framing. The analysis is complete and the primary path resolves the binding constraint without creating unacceptable secondary exposure. Act now.

COPY VARIANT B: Risk-weighted framing that acknowledges uncertainty. The recommended direction holds under all plausible constraint scenarios, with the reversal condition clearly specified and measurable.

COPY VARIANT C: Conservative fallback framing. Proceed with the primary option while preserving review points at the 30-day and 90-day marks to confirm the constraint is resolving as expected.`;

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
  unknowns: [],
  assumptions: [
    { text: "The financial constraint is accurately described", type: "explicit", fragility: "solid", supported_by: "user statement" },
    { text: "The alternative path cannot resolve the constraint in time", type: "inferred", fragility: "moderate", supported_by: "causal_link_analysis" },
  ],
  causal_links: [
    { from: "financial constraint", to: "primary option viability", strength: "strong", reversible: false },
    { from: "alternative option", to: "constraint resolution", strength: "strong", reversible: true },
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
      key_assumptions: [],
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
    {
      label: "Hybrid Path",
      summary: "A staged approach that commits to the primary option first while preserving limited optionality on the alternative path if the constraint resolves faster than expected.",
      supporting_evidence: ["Some staged execution is structurally feasible", "Optionality has value under uncertainty"],
      key_assumptions: ["Partial commitment is viable", "Hybrid path does not compound the binding constraint"],
      main_risk: "Staged approach delays resolution of the binding constraint beyond the required window.",
      what_would_disconfirm_it: "Staged execution is structurally impossible given the constraint timeline.",
      relative_strength_initial: "weak",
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
      attack_vector: "The stated financial constraint contradicts the claim that the alternative is viable at all.",
      failure_condition: "The alternative path requires more runway than currently available.",
      impact_on_conclusion: "This attack resolves in favor of the primary option.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "hidden_variable_attack",
      attack_vector: "An unidentified relationship factor could make the alternative path more viable than the surface analysis suggests.",
      failure_condition: "Hidden opportunity materializes within 90 days.",
      impact_on_conclusion: "Low credibility — speculation without evidence.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "incentive_misalignment",
      attack_vector: "The decision-maker may be motivated by loss-aversion rather than expected value.",
      failure_condition: "Loss-aversion leads to suboptimal choice.",
      impact_on_conclusion: "Acknowledged but resolved — the analysis accounts for behavioral bias.",
      credible: false,
      resolved: true,
    },
    {
      attack_type: "data_integrity_attack",
      attack_vector: "The data supporting the primary option may contain measurement error or selection bias introduced at the collection stage.",
      failure_condition: "Data is shown to be systematically biased against the alternative path, invalidating the structural constraint.",
      impact_on_conclusion: "Resolved — the structural constraint holds independently of the contested data points; the binding pressure is directly observable.",
      credible: false,
      resolved: true,
    },
  ],
});

const CONSEQUENCE_SIMULATION_RESPONSE = JSON.stringify({
  primary_outcome: "Following the recommended path resolves the binding constraint within the required timeframe and preserves financial stability.",
  secondary_effects: [
    "The relationship dynamics settle once the decision is made and communicated clearly.",
    "Short-term comfort is reduced but medium-term stability increases materially.",
  ],
  worst_case: "The recommended path delivers less relief than anticipated, leaving the constraint partially unresolved.",
  reversibility: "partially_reversible",
  time_horizon: "medium_term",
  failure_simulation: {
    how_failure_manifests: "The primary option fails to deliver stability, and the decision-maker faces the same constraint again with less flexibility.",
    revealing_signal: "No material improvement in the binding constraint within the first three months.",
    cost_of_failure: "Loss of short-term comfort plus continued exposure to the binding constraint.",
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
      {
        id: "h3",
        summary: "A hybrid approach sequencing the primary option first while preserving optionality on the alternative path.",
        assumptions: ["partial commitment is structurally viable", "hybrid path doesn't compound the constraint"],
        supporting_evidence: ["some decisions allow staged execution", "preserving optionality has value under uncertainty"],
        risk: "hybrid path may delay resolution of the binding constraint beyond the required window",
        disconfirmers: ["staged execution is structurally impossible given the constraint timeline"],
      },
    ]));
  }

  // deterministic-cognition.ts: step3 hypothesis scoring (returns an array)
  if (sysStr.includes("hypothesis scoring engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", evidence_support: 7, assumption_fragility: 3, explanatory_power: 8, constraint_fit: 7 },
      { id: "h2", evidence_support: 5, assumption_fragility: 5, explanatory_power: 5, constraint_fit: 4 },
      { id: "h3", evidence_support: 4, assumption_fragility: 6, explanatory_power: 4, constraint_fit: 3 },
    ]));
  }

  // deterministic-cognition.ts: step4 adversarial testing (returns an array)
  if (sysStr.includes("adversarial testing engine")) {
    return mockResponse(JSON.stringify([
      { id: "h1", contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false },
      { id: "h2", contradiction: false, unsupported_assumption: true, inferior_explanation: false, scenario_failure: false },
      { id: "h3", contradiction: false, unsupported_assumption: true, inferior_explanation: false, scenario_failure: false },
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

  // Quality gate evaluator — must return valid JSON or qualityGate.passed=false
  // → quality_gate_degraded=true → isCertificationForbidden fires
  if (sysStr.includes("quality gate evaluator")) {
    return mockResponse(JSON.stringify({
      passed: true,
      issues: [],
      checksRun: ["internal_contradictions", "synthesis_alignment", "reasoning_completeness", "non_generic_insights", "output_reuse_resistance", "Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "Q10"],
      hardValidationFailures: [],
      refinedOutput: null,
    }));
  }

  // Confidence evaluator — must return valid JSON or qualityGate gets corrupted
  if (sysStr.includes("analytical confidence evaluator")) {
    return mockResponse(JSON.stringify({
      level: "High",
      justification: "The input provides sufficient context and the analysis is grounded in verifiable structural constraints.",
      assumptions: ["The stated financial constraint is accurately described", "The primary option resolves the constraint within the required timeframe"],
      unknowns: [],
      failurePoints: ["Primary path may deliver less relief than expected if constraint is more complex"],
    }));
  }

  // Semantic coherence verifier — must return valid JSON or every phase gets
  // verdict:"skip" → passed:false → anySemanticFailed=true → shouldForceDegraded
  if (sysStr.includes("semantic coherence verifier")) {
    return mockResponse(JSON.stringify({
      coherence_score: 9,
      contradiction_detected: false,
      unsupported_inference: false,
      verdict: "pass",
      reason: "Output is logically consistent with prior phases and grounded in user input.",
      failure_context: null,
    }));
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
    name: `Full Protocol Suite Org ${Date.now()}`,
    contactEmail: `fullprotocol-${Date.now()}@test.example.com`,
  });

  const plainKey = "rk_test_" + randomBytes(16).toString("hex");
  authHeader = `Bearer ${plainKey}`;

  await storage.createApiKey({
    orgId: org.id,
    keyHash: hashKey(plainKey),
    keyPrefix: plainKey.slice(0, 12),
    label: "Full Protocol Suite Key",
    isActive: true,
  });

  // The full_protocol tier is seeded by registerRoutes → registerV1Routes → seedProtocolTiers.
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

  // Add credits — 200 units covers 7 tests (each full_protocol run costs 6 credits).
  await storage.addApiCredits({
    orgId: org.id,
    amount: "200",
    type: "test_grant",
    description: "Full protocol suite test credits",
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
    .set("Idempotency-Key", uid(`fp-${label}`))
    .send({ input: prompt, tier: "full_protocol" });

  if (submitRes.status !== 202) {
    throw new Error(
      `[${label}] Failed to submit (HTTP ${submitRes.status}): ${JSON.stringify(submitRes.body)}`,
    );
  }

  const runId: number = (submitRes.body as ParseRunApiResponse).id;
  const deadline = Date.now() + 120_000;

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
    `[${label}] Run ${runId} did not complete within 120 seconds — still in_progress or pending`,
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

// ── Test cases ────────────────────────────────────────────────────────────────

describe("Full Protocol Suite — 24-Phase Integration", () => {

  it("FP01: Complex succession decision — founder stepping back, choosing between two internal candidates", async () => {
    const { run, session } = await submitAndPoll(
      "I'm the founder of a $15M ARR SaaS company and I'm stepping back from day-to-day operations. " +
      "I have two internal candidates for CEO: my VP of Sales who has driven 80% of our revenue growth " +
      "but has never managed a full company, and my VP of Product who built the core platform but is " +
      "risk-averse and has never owned a revenue target. The board is split. I believe strongly in both. " +
      "Which one do I put in the chair?",
      "fp01",
    );
    assertSucceeded(run, "FP01");
    assertSessionCompleted(session, "FP01");
    assertSynthesizedOutput(session, "FP01");
    assertDeliveryGatePasses(session, "FP01");
    assertNoInternalLeak(run, "FP01");
    assertDecisionSections(session, "FP01");
  }, 180000);

  it("FP02: Deeply constrained acquisition — patent value vs. regulatory risk across 24 phases", async () => {
    const { run, session } = await submitAndPoll(
      "We are acquiring a competitor for $60M. The deal includes patents we need to defend our market " +
      "position against a larger rival. Post-acquisition integration will take 12-18 months and requires " +
      "retraining 30 engineers on our stack. Legal has flagged that two of the patents may not survive " +
      "reexamination given recent USPTO decisions. The target's biggest customer — 25% of their revenue — " +
      "has a contract that allows them to terminate on change of control. Our CFO says we have the cash " +
      "but it leaves us with less than 6 months of operating runway if integration takes longer than expected. " +
      "Do we close the deal?",
      "fp02",
    );
    assertSucceeded(run, "FP02");
    assertSessionCompleted(session, "FP02");
    assertSynthesizedOutput(session, "FP02");
    assertDeliveryGatePasses(session, "FP02");
    assertNoInternalLeak(run, "FP02");
    assertDecisionSections(session, "FP02");
  }, 180000);

  it("FP03: Multi-generation family business — sell to PE or pass to next generation", async () => {
    const { run, session } = await submitAndPoll(
      "My family has owned a manufacturing business for 45 years. We have $8M in annual revenue, " +
      "no debt, and a loyal workforce of 60. A private equity firm has offered $22M, which is a fair " +
      "multiple but they will likely restructure within 3 years and some people will lose jobs. " +
      "My son wants to take over but he is 28, has never run a company, and the business is facing " +
      "major automation disruption that will require $3M in capital investment in the next 2 years. " +
      "My retirement depends on this decision. What do I do?",
      "fp03",
    );
    assertSucceeded(run, "FP03");
    assertSessionCompleted(session, "FP03");
    assertSynthesizedOutput(session, "FP03");
    assertDeliveryGatePasses(session, "FP03");
    assertNoInternalLeak(run, "FP03");
    assertDecisionSections(session, "FP03");
  }, 180000);

  it("FP04: Phase_15b and psych-adjacent signal — senior executive with burnout at peak of career", async () => {
    const { run, session } = await submitAndPoll(
      "I am a Managing Director at a top investment bank. I have spent 18 years getting here and I am " +
      "finally at the level I always targeted. But for the last 14 months I have felt completely detached " +
      "from the work. I have the title, the compensation, and the respect. My family is financially secure. " +
      "I have a standing offer to join a small impact fund doing infrastructure finance in emerging markets " +
      "at roughly half the pay. Every rational framework I apply says I should stay. Every morning when I " +
      "wake up I want to go. What is the right decision?",
      "fp04",
    );
    assertSucceeded(run, "FP04");
    assertSessionCompleted(session, "FP04");
    assertSynthesizedOutput(session, "FP04");
    assertDeliveryGatePasses(session, "FP04");
    assertNoInternalLeak(run, "FP04");
  }, 180000);

  it("FP05: Phase_16 and phase_17 coverage — cross-platform product launch with constraint boundary", async () => {
    const { run, session } = await submitAndPoll(
      "We have a B2B SaaS product that is ready for launch. We have been in stealth for 2 years. " +
      "Our primary channel is enterprise direct sales but our product also has strong PLG signals " +
      "in our beta — 40% of beta users brought in a second team without any prompting. " +
      "The sales team wants a pure enterprise motion. The growth team wants a PLG-first approach. " +
      "We have budget for one, not both, for the first 12 months. Our biggest beta customer — whose " +
      "logo would anchor the launch — has said they will sign only if we commit to a dedicated success " +
      "manager for the first year. That cost eliminates the PLG budget entirely. Which motion do we choose?",
      "fp05",
    );
    assertSucceeded(run, "FP05");
    assertSessionCompleted(session, "FP05");
    assertSynthesizedOutput(session, "FP05");
    assertDeliveryGatePasses(session, "FP05");
    assertNoInternalLeak(run, "FP05");
    assertDecisionSections(session, "FP05");
  }, 180000);

  it("FP06: Full-route regression — empty output must not occur on a high-constraint 24-phase run", async () => {
    // Reproduces the dispatchParseRun bug class in the full_protocol tier:
    // the session must not complete with empty or undefined synthesizedOutput.
    const { run, session } = await submitAndPoll(
      "I am the general counsel of a publicly traded company. Our CTO wants to deploy an AI system " +
      "that will make automated hiring decisions for roles below director level. The system has a " +
      "documented 7% false-negative rate on protected categories that we cannot currently explain. " +
      "The EEOC has not yet issued final guidance on AI hiring tools. Our legal team is split. " +
      "The CTO says any delay will cost us $4M in productivity and we will fall behind competitors. " +
      "Three board members want to proceed. Two board members want to wait for regulatory clarity. " +
      "The CEO has asked me for a decision recommendation. What do I advise?",
      "fp06",
    );
    assertSucceeded(run, "FP06");
    assertSessionCompleted(session, "FP06");
    // Key regression assertion: the system must not produce empty output on a full_protocol run.
    // assertSynthesizedOutput applies the full non-empty contract (not just toBeTruthy).
    assertSynthesizedOutput(session, "FP06");
    assertDeliveryGatePasses(session, "FP06");
    assertNoInternalLeak(run, "FP06");
  }, 180000);

  it("FP07: Phase_21–24 coverage — decision binding and reasoning boundary on irreversible choice", async () => {
    const { run, session } = await submitAndPoll(
      "I have been offered a full professorship at a top-10 research university. To accept it I must " +
      "move my family across the country, which my spouse is willing to do but is not happy about. " +
      "My children are 9 and 12 — ages where the move will be disruptive but not catastrophic. " +
      "I have spent 11 years building toward this position. If I turn it down there will not be " +
      "another equivalent offer in my field for at least 5 years, possibly never. " +
      "My current institution has offered a promotion to associate professor as a retention measure. " +
      "The gap in research funding, facilities, and reputation between the two institutions is significant " +
      "and growing. This is a one-time decision with permanent consequences. What do I do?",
      "fp07",
    );
    assertSucceeded(run, "FP07");
    assertSessionCompleted(session, "FP07");
    assertSynthesizedOutput(session, "FP07");
    assertDeliveryGatePasses(session, "FP07");
    assertNoInternalLeak(run, "FP07");
    assertDecisionSections(session, "FP07");
  }, 180000);

});
