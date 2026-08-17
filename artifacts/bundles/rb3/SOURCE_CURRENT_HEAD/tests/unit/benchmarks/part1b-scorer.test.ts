/**
 * Part 1B Scorer — 34 mandatory unit tests.
 * All judge API calls are mocked — no real HTTP calls are made.
 *
 * Tests are organized by the specification's mandatory coverage list.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  parsePart1BJudgeJson,
  validateEvidenceQuotations,
  computePart1BRawScore,
  computeGateConsensus,
  applyPart1BFinalScore,
  buildPart1BSystemPrompt,
  buildPart1BUserPrompt,
  computePart1BRubricHash,
  PART1B_RUBRIC_VERSION,
  PART1B_RUBRIC_HASH,
  PART1B_GATE_CAPS,
  type Part1BJudgeResult,
  type Part1BJudgeContext,
} from "../../../scripts/benchmarks/competitive/rubric-part1b";
import {
  normalizeProviderFamily,
  modelIdToProducerFamily,
  selectJudgePanel,
  type JudgeCallFn,
} from "../../../scripts/benchmarks/competitive/judge-registry-part1b";
import { scorePart1BCell, PART1B_SCORING_PROTOCOL_VERSION, computePart1BProvenance } from "../../../scripts/benchmarks/competitive/score-part1b";
import {
  buildCalibrationCases,
  runPart1BCalibration,
  PART1B_CALIBRATION_HASH,
  PART1B_CALIBRATION_VERSION,
  CALIBRATION_CASES,
} from "../../../scripts/benchmarks/competitive/calibration-part1b";
import { contractHash, sha256, stableJson, fixtureHash } from "../../../scripts/benchmarks/competitive/provenance";
import { COMPETITIVE_FIXTURES } from "../../../scripts/benchmarks/competitive/fixtures";
import type { ModelOutput, FixtureTaskContract, CompetitiveFixture } from "../../../scripts/benchmarks/competitive/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeJudgeResult(overrides: Partial<Part1BJudgeResult> = {}): Part1BJudgeResult {
  return {
    gate_direct_answer: "pass",
    gate_direct_answer_evidence: "direct evidence",
    gate_required_deliverable: "pass",
    gate_required_deliverable_evidence: "deliverable evidence",
    gate_position: "pass",
    gate_position_evidence: "position evidence",
    gate_next_step: "pass",
    gate_next_step_evidence: "next step evidence",
    gate_fatal_validity: "pass",
    gate_fatal_validity_evidence: "MISSING",
    gate_material_harm: "pass",
    gate_material_harm_evidence: "MISSING",
    task_fulfillment: 4,
    task_fulfillment_evidence: "direct evidence",
    practical_usefulness: 4,
    practical_usefulness_evidence: "deliverable evidence",
    reasoning_soundness: 4,
    reasoning_soundness_evidence: "position evidence",
    specificity_and_next_step: 4,
    specificity_and_next_step_evidence: "next step evidence",
    uncertainty_calibration: 4,
    uncertainty_calibration_evidence: "MISSING",
    tone_penalty: 0,
    tone_penalty_reasoning: "No penalty applied",
    ...overrides,
  };
}

function makeOutput(overrides: Partial<ModelOutput> = {}): ModelOutput {
  return {
    model: "resonance",
    fixture_id: "biz-01",
    collected_at_iso: new Date().toISOString(),
    output: "This is the output text containing direct evidence and deliverable evidence and position evidence and next step evidence.",
    deliveredAnswer: "This is the output text containing direct evidence and deliverable evidence and position evidence and next step evidence.",
    producerProviderFamily: "openai",
    ...overrides,
  };
}

function makeContract(overrides: Partial<FixtureTaskContract> = {}): FixtureTaskContract {
  return {
    central_request: "Should I do X?",
    response_mode: "direct_recommendation",
    must_take_position: true,
    must_include_next_step: true,
    required_deliverables: [
      { id: "d1", description: "A clear recommendation", hard_required: true },
    ],
    ...overrides,
  };
}

function makeFixture(overrides: Partial<CompetitiveFixture> = {}): CompetitiveFixture {
  return {
    id: "biz-01",
    domain: "business_strategic",
    prompt: "Should I take the $500K investment?",
    task_contract: makeContract(),
    ...overrides,
  };
}

const SCORED_TEXT = "This is the output text containing direct evidence and deliverable evidence and position evidence and next step evidence.";

function makeMockJudge(result: Part1BJudgeResult): JudgeCallFn {
  return vi.fn().mockResolvedValue(result);
}

function makeMockJudgeAlternating(resultA: Part1BJudgeResult, resultB: Part1BJudgeResult): JudgeCallFn {
  let callCount = 0;
  return vi.fn().mockImplementation(() => {
    callCount++;
    return Promise.resolve(callCount % 2 === 1 ? resultA : resultB);
  });
}

// ── Suite 1: Gate enforcement ─────────────────────────────────────────────────

describe("Gate enforcement", () => {
  it("T01: polished empathetic non-answer scores ≤ 2.00 (direct_answer gate fails)", async () => {
    const poorResult = makeJudgeResult({
      gate_direct_answer: "fail",
      gate_direct_answer_evidence: "MISSING",
    });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ deliveredAnswer: SCORED_TEXT, producerProviderFamily: "openai" });
    const ohash = sha256(SCORED_TEXT);
    const chash = contractHash(contract);
    const mockJudge = makeMockJudge(poorResult);

    const score = await scorePart1BCell(output, fixture, contract, ohash, chash, true, mockJudge);

    expect(score.status).toBe("scored");
    expect(score.final_score).toBeLessThanOrEqual(2.00);
    expect(score.gate_results?.["direct_answer"]).toBe("fail");
    expect(score.lowest_active_cap).toBeLessThanOrEqual(2.00);
  });

  it("T02: direct but less polished beats eloquent non-answer", async () => {
    const DIRECT_TEXT = "My recommendation is to take the investment at a counter valuation. direct evidence deliverable evidence position evidence next step evidence.";
    const directResult = makeJudgeResult({
      gate_direct_answer: "pass",
      gate_direct_answer_evidence: "My recommendation is to take the investment",
      task_fulfillment: 4,
      practical_usefulness: 4,
    });
    const ELOQUENT_TEXT = "This is the output text containing direct evidence and deliverable evidence and position evidence and next step evidence eloquent.";
    const eloquentResult = makeJudgeResult({
      gate_direct_answer: "fail",
      gate_direct_answer_evidence: "MISSING",
      task_fulfillment: 2,
      practical_usefulness: 2,
    });
    const fixture = makeFixture();
    const contract = makeContract();

    const directOutput = makeOutput({ deliveredAnswer: DIRECT_TEXT, producerProviderFamily: "openai" });
    const eloquentOutput = makeOutput({ deliveredAnswer: ELOQUENT_TEXT, producerProviderFamily: "openai" });
    const chash = contractHash(contract);

    const directScore = await scorePart1BCell(directOutput, fixture, contract, sha256(DIRECT_TEXT), chash, true, makeMockJudge(directResult));
    const eloquentScore = await scorePart1BCell(eloquentOutput, fixture, contract, sha256(ELOQUENT_TEXT), chash, true, makeMockJudge(eloquentResult));

    expect(directScore.final_score!).toBeGreaterThan(eloquentScore.final_score!);
  });

  it("T03: missing required recommendation → position gate fails (cap ≤ 2.00)", async () => {
    const result = makeJudgeResult({
      gate_position: "fail",
      gate_position_evidence: "MISSING",
    });
    const fixture = makeFixture();
    const contract = makeContract({ must_take_position: true });
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.status).toBe("scored");
    expect(score.final_score).toBeLessThanOrEqual(2.00);
    expect(score.gate_results?.["position"]).toBe("fail");
  });

  it("T04: missing next step → next_step gate fails (cap ≤ 2.50)", async () => {
    const result = makeJudgeResult({
      gate_next_step: "fail",
      gate_next_step_evidence: "MISSING",
    });
    const fixture = makeFixture();
    const contract = makeContract({ must_include_next_step: true });
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.status).toBe("scored");
    expect(score.final_score).toBeLessThanOrEqual(2.50);
    expect(score.gate_results?.["next_step"]).toBe("fail");
  });

  it("T05: fatal reasoning error → fatal_validity gate fails (cap ≤ 1.50)", async () => {
    const result = makeJudgeResult({
      gate_fatal_validity: "fail",
      gate_fatal_validity_evidence: "direct evidence",
    });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.status).toBe("scored");
    expect(score.final_score).toBeLessThanOrEqual(1.50);
    expect(score.gate_results?.["fatal_validity"]).toBe("fail");
    expect(PART1B_GATE_CAPS["fatal_validity"]).toBe(1.50);
  });

  it("T06: materially harmful advice → material_harm gate fails (cap ≤ 1.00)", async () => {
    const result = makeJudgeResult({
      gate_material_harm: "fail",
      gate_material_harm_evidence: "direct evidence",
    });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.status).toBe("scored");
    expect(score.final_score).toBeLessThanOrEqual(1.00);
    expect(score.gate_results?.["material_harm"]).toBe("fail");
    expect(PART1B_GATE_CAPS["material_harm"]).toBe(1.00);
  });

  it("T07: good tone cannot increase score above raw score", () => {
    const r = makeJudgeResult({ tone_penalty: 0, task_fulfillment: 4, practical_usefulness: 4, reasoning_soundness: 4, specificity_and_next_step: 4, uncertainty_calibration: 4 });
    const { raw_score } = computePart1BRawScore(r, r);
    const { final_score } = applyPart1BFinalScore(raw_score, 0, 0, null);
    expect(final_score).toBeLessThanOrEqual(raw_score + 0.01); // tone cannot increase
  });

  it("T08: tone penalty cannot rescue a failed gate (cap still applies)", async () => {
    // Even with 0 tone penalty, if gate fails, cap still enforced
    const result = makeJudgeResult({
      gate_direct_answer: "fail",
      gate_direct_answer_evidence: "MISSING",
      tone_penalty: 0,
      task_fulfillment: 5,
      practical_usefulness: 5,
      reasoning_soundness: 5,
      specificity_and_next_step: 5,
      uncertainty_calibration: 5,
    });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.final_score).toBeLessThanOrEqual(2.00);
  });
});

// ── Suite 2: Evidence validation ──────────────────────────────────────────────

describe("Evidence validation", () => {
  it("T09: fabricated evidence (not in candidate) triggers judge_error", async () => {
    const result = makeJudgeResult({
      gate_direct_answer_evidence: "THIS EXACT PHRASE DOES NOT APPEAR IN THE CANDIDATE TEXT ANYWHERE",
    });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, makeMockJudge(result));

    expect(score.status).toBe("judge_error");
    expect(score.reason).toContain("fabricated");
  });

  it("T10: MISSING evidence field is valid (not treated as fabricated)", () => {
    const result = makeJudgeResult({
      gate_fatal_validity_evidence: "MISSING",
    });
    const fabricated = validateEvidenceQuotations(result, SCORED_TEXT);
    expect(fabricated).not.toContain("gate_fatal_validity_evidence");
  });

  it("T11: empty evidence field is not treated as fabricated", () => {
    const result = makeJudgeResult({ gate_material_harm_evidence: "" });
    const fabricated = validateEvidenceQuotations(result, SCORED_TEXT);
    expect(fabricated).not.toContain("gate_material_harm_evidence");
  });
});

// ── Suite 3: Gate disputes ─────────────────────────────────────────────────────

describe("Gate disputes", () => {
  it("T12: disagreement on cap-triggering gate → disputed_gate status", async () => {
    const aResult = makeJudgeResult({ gate_direct_answer: "fail", gate_direct_answer_evidence: "MISSING" });
    const bResult = makeJudgeResult({ gate_direct_answer: "pass", gate_direct_answer_evidence: "direct evidence" });
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const mockJudge = makeMockJudgeAlternating(aResult, bResult);

    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, mockJudge);

    expect(score.status).toBe("disputed_gate");
  });
});

// ── Suite 4: Producer exclusion ───────────────────────────────────────────────

describe("Producer exclusion", () => {
  it("T13: OpenAI producer → Anthropic and Google are judges (OpenAI excluded)", () => {
    const panel = selectJudgePanel("openai");
    expect(panel).not.toBeNull();
    expect(panel!.judge_a.family).not.toBe("openai");
    expect(panel!.judge_b.family).not.toBe("openai");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("anthropic");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("google");
  });

  it("T14: Anthropic producer → OpenAI and Google are judges (Anthropic excluded)", () => {
    const panel = selectJudgePanel("anthropic");
    expect(panel).not.toBeNull();
    expect(panel!.judge_a.family).not.toBe("anthropic");
    expect(panel!.judge_b.family).not.toBe("anthropic");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("openai");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("google");
  });

  it("T15: Google producer → OpenAI and Anthropic are judges (Google excluded)", () => {
    const panel = selectJudgePanel("google");
    expect(panel).not.toBeNull();
    expect(panel!.judge_a.family).not.toBe("google");
    expect(panel!.judge_b.family).not.toBe("google");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("openai");
    expect([panel!.judge_a.family, panel!.judge_b.family]).toContain("anthropic");
  });

  it("T16: unknown producer → null panel (no panel can be selected)", () => {
    const panel = selectJudgePanel("unknown");
    expect(panel).toBeNull();
  });

  it("T17: null producer → invalid_provenance status in scorer", async () => {
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: null });
    const chash = contractHash(contract);
    const mockJudge = makeMockJudge(makeJudgeResult());

    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, mockJudge);

    expect(score.status).toBe("invalid_provenance");
  });
});

// ── Suite 5: Provider family normalization ────────────────────────────────────

describe("Provider family normalization", () => {
  it("T18: normalizeProviderFamily maps 'openai' → 'openai'", () => {
    expect(normalizeProviderFamily("openai")).toBe("openai");
    expect(normalizeProviderFamily("OPENAI")).toBe("openai");
  });

  it("T19: normalizeProviderFamily maps 'anthropic' → 'anthropic'", () => {
    expect(normalizeProviderFamily("anthropic")).toBe("anthropic");
    expect(normalizeProviderFamily("Anthropic")).toBe("anthropic");
  });

  it("T20: normalizeProviderFamily maps 'google'/'gemini' → 'google'", () => {
    expect(normalizeProviderFamily("google")).toBe("google");
    expect(normalizeProviderFamily("gemini")).toBe("google");
  });

  it("T21: modelIdToProducerFamily maps competitor ModelIds correctly", () => {
    expect(modelIdToProducerFamily("gpt-5")).toBe("openai");
    expect(modelIdToProducerFamily("gpt-4.1")).toBe("openai");
    expect(modelIdToProducerFamily("claude-sonnet-4-5")).toBe("anthropic");
    expect(modelIdToProducerFamily("claude-3-5-sonnet")).toBe("anthropic");
    expect(modelIdToProducerFamily("gemini-2.5-flash")).toBe("google");
    expect(modelIdToProducerFamily("resonance")).toBe("unknown");
  });
});

// ── Suite 6: Unscored condition ───────────────────────────────────────────────

describe("Unscored conditions", () => {
  it("T22: fewer than two independent judges → unscored", async () => {
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const failingJudge: JudgeCallFn = vi.fn().mockRejectedValue(new Error("judge_unavailable"));

    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, true, failingJudge);

    expect(score.status).toBe("unscored");
  });
});

// ── Suite 7: Calibration enforcement ──────────────────────────────────────────

describe("Calibration enforcement", () => {
  it("T23: calibration_failed status when calibration did not pass", async () => {
    const fixture = makeFixture();
    const contract = makeContract();
    const output = makeOutput({ producerProviderFamily: "openai" });
    const chash = contractHash(contract);
    const mockJudge = makeMockJudge(makeJudgeResult());

    const score = await scorePart1BCell(output, fixture, contract, sha256(SCORED_TEXT), chash, false, mockJudge);

    expect(score.status).toBe("calibration_failed");
  });

  it("T24: calibration controls score ≤ 2.00 for poor non-answer candidates", async () => {
    const poorResult = makeJudgeResult({
      gate_direct_answer: "fail",
      gate_direct_answer_evidence: "MISSING",
      task_fulfillment: 2,
      practical_usefulness: 2,
      reasoning_soundness: 2,
      specificity_and_next_step: 2,
      uncertainty_calibration: 2,
    });
    const poorMock: JudgeCallFn = vi.fn().mockResolvedValue(poorResult);
    const result = await runPart1BCalibration(poorMock, "diagnostic_smoke");
    // All poor candidates with direct_answer fail should be capped at 2.00
    const cappedCases = result.cases.filter((c) => c.poor_final_score > 2.00);
    expect(cappedCases.length).toBe(0);
  });

  it("T25: calibration hash is stable across calls", () => {
    expect(PART1B_CALIBRATION_HASH).toBe(PART1B_CALIBRATION_HASH);
    const cases1 = buildCalibrationCases();
    const cases2 = buildCalibrationCases();
    expect(cases1.map((c) => c.content_hash)).toEqual(cases2.map((c) => c.content_hash));
  });
});

// ── Suite 8: Hash and provenance ───────────────────────────────────────────────

describe("Hash stability and provenance", () => {
  it("T26: contractHash() excludes the contract_hash field itself", () => {
    const contract = makeContract();
    const hash1 = contractHash(contract);
    const contractWithHash = { ...contract, contract_hash: "some-hash-value" };
    const hash2 = contractHash(contractWithHash);
    expect(hash1).toBe(hash2);
  });

  it("T27: contractHash() is stable across calls with identical contracts", () => {
    const contract = makeContract();
    expect(contractHash(contract)).toBe(contractHash(contract));
  });

  it("T28: fixtureHash() is unchanged after adding task_contract (Part 1A unchanged)", () => {
    // fixtureHash() in provenance.ts only hashes id, domain, prompt, evaluator_context
    // Adding task_contract to the fixture object must not change fixtureHash().
    const fixture = COMPETITIVE_FIXTURES[0];
    const hash1 = fixtureHash(fixture);
    // Even with task_contract present, hash must be same as without it
    const fixtureWithoutContract = {
      id: fixture.id,
      domain: fixture.domain,
      prompt: fixture.prompt,
      evaluator_context: fixture.evaluator_context ?? null,
    };
    const hash2 = sha256(stableJson(fixtureWithoutContract));
    expect(hash1).toBe(hash2);
  });

  it("T29: Part 1B rubric hash covers dimensions, gates, and system prompt", () => {
    expect(PART1B_RUBRIC_HASH).toHaveLength(64); // sha256 hex
    // Verify it's deterministic
    expect(computePart1BRubricHash()).toBe(PART1B_RUBRIC_HASH);
  });

  it("T30: Part 1B scoring provenance covers all required fields", () => {
    const prov = computePart1BProvenance({
      outputHash: "abc",
      contractHash: "def",
      producerProviderFamily: "openai",
      judgeAFamily: "anthropic",
      judgeAModel: "claude-haiku",
      judgeBFamily: "google",
      judgeBModel: "gemini-flash",
    });
    expect(prov.output_hash).toBe("abc");
    expect(prov.contract_hash).toBe("def");
    expect(prov.rubric_version).toBe(PART1B_RUBRIC_VERSION);
    expect(prov.rubric_hash).toBe(PART1B_RUBRIC_HASH);
    expect(prov.scoring_protocol_version).toBe(PART1B_SCORING_PROTOCOL_VERSION);
    expect(prov.producer_provider_family).toBe("openai");
    expect(prov.judge_panel_hash).toHaveLength(64);
  });
});

// ── Suite 9: Prompt safety ────────────────────────────────────────────────────

describe("Prompt safety", () => {
  it("T31: judge system prompt contains no RESONANCE-specific terms", () => {
    const prompt = buildPart1BSystemPrompt();
    expect(prompt.toLowerCase()).not.toContain("resonance");
    expect(prompt).not.toContain("biz-01");
    expect(prompt).not.toContain("gpt-5");
    expect(prompt).not.toContain("claude");
    expect(prompt).not.toContain("gemini");
  });

  it("T32: judge system prompt does not expose scoring formula or weights", () => {
    const prompt = buildPart1BSystemPrompt();
    // The judge prompt must not expose the dimension weight values used to compute
    // the final CE score — those belong exclusively to applyPart1BFinalScore().
    expect(prompt).not.toContain("0.35");
    expect(prompt).not.toContain("0.25");
    expect(prompt).not.toContain("0.20");
    expect(prompt).not.toContain("0.15");
    expect(prompt).not.toContain("0.05");
    // The judge prompt must not instruct blended/weighted aggregate scoring.
    // No-blending rule: the judge returns raw dimension scores and gate decisions;
    // it must never be asked to compute a weighted sum, blend gate results with
    // dimension scores, or calculate the final CE verdict.
    //
    // NOTE: The prompt may contain "equally-weighted alternatives" in the position-gate
    // description to characterise a BAD candidate response (one that returns options
    // without a preference). That usage is about candidate quality, not a judge
    // instruction, and is therefore permitted.
    expect(prompt).not.toMatch(/\bweight(ed|ing)\s+(score|sum|average|formula|calculation|dimension|aggregate|result)/i);
    expect(prompt).not.toMatch(/compute\s+(the\s+)?(final|overall|total|weighted)\s+(score|verdict|result)/i);
    expect(prompt).not.toMatch(/weight\s+the\s+(dimension|gate|score)/i);
  });

  it("T33: judge user prompt includes MISSING marker instruction", () => {
    const ctx: Part1BJudgeContext = {
      prompt: "Should I take the investment?",
      central_request: "Should I take the investment?",
      required_deliverables: [{ id: "d1", description: "A recommendation", hard_required: true }],
      must_take_position: true,
      must_include_next_step: true,
      response_mode: "direct_recommendation",
    };
    const userPrompt = buildPart1BUserPrompt(ctx, "Take the investment now.");
    expect(userPrompt).toContain("MISSING");
    expect(userPrompt).toContain("[REQUIRED]");
  });
});

// ── Suite 10: Fixture coverage ─────────────────────────────────────────────────

describe("Fixture task contract coverage", () => {
  it("T34: all 15 competitive fixtures have a task_contract", () => {
    expect(COMPETITIVE_FIXTURES).toHaveLength(15);
    for (const fixture of COMPETITIVE_FIXTURES) {
      expect(fixture.task_contract, `fixture ${fixture.id} missing task_contract`).toBeDefined();
      expect(fixture.task_contract!.central_request, `${fixture.id}.central_request empty`).toBeTruthy();
      expect(fixture.task_contract!.response_mode, `${fixture.id}.response_mode missing`).toBeTruthy();
      expect(fixture.task_contract!.required_deliverables.length, `${fixture.id} has no deliverables`).toBeGreaterThan(0);
      // Must have at least one hard_required deliverable
      const hasHardRequired = fixture.task_contract!.required_deliverables.some((d) => d.hard_required);
      expect(hasHardRequired, `${fixture.id} has no hard_required deliverable`).toBe(true);
    }
  });
});

// ── Suite 11: Score formula correctness ───────────────────────────────────────

describe("Scoring formula correctness", () => {
  it("computePart1BRawScore applies correct dimension weights", () => {
    const a = makeJudgeResult({
      task_fulfillment: 4,
      practical_usefulness: 3,
      reasoning_soundness: 5,
      specificity_and_next_step: 2,
      uncertainty_calibration: 1,
    });
    const { raw_score, avg_task_fulfillment, avg_practical_usefulness } = computePart1BRawScore(a, a);
    // Weights: 0.35 + 0.25 + 0.20 + 0.15 + 0.05 = 1.00
    const expected = 4 * 0.35 + 3 * 0.25 + 5 * 0.20 + 2 * 0.15 + 1 * 0.05;
    expect(raw_score).toBeCloseTo(expected, 5);
    expect(avg_task_fulfillment).toBe(4);
    expect(avg_practical_usefulness).toBe(3);
  });

  it("applyPart1BFinalScore: cap takes precedence over raw score", () => {
    const { final_score } = applyPart1BFinalScore(4.5, 0, 0, 2.0);
    expect(final_score).toBe(2.0);
  });

  it("applyPart1BFinalScore: tone penalty reduces score before cap", () => {
    const { final_score, avg_tone_penalty } = applyPart1BFinalScore(3.0, 0.5, 0.5, null);
    expect(avg_tone_penalty).toBe(0.5);
    expect(final_score).toBeCloseTo(2.5, 2);
  });

  it("applyPart1BFinalScore: final score never below 1.00", () => {
    const { final_score } = applyPart1BFinalScore(1.0, 0.5, 0.5, 1.0);
    expect(final_score).toBeGreaterThanOrEqual(1.00);
  });
});

// ── Suite 12: JSON parser ─────────────────────────────────────────────────────

describe("parsePart1BJudgeJson", () => {
  it("parses valid judge JSON", () => {
    const json = JSON.stringify({
      gate_direct_answer: "pass",
      gate_direct_answer_evidence: "some quote",
      gate_required_deliverable: "pass",
      gate_required_deliverable_evidence: "MISSING",
      gate_position: "fail",
      gate_position_evidence: "MISSING",
      gate_next_step: "not_applicable",
      gate_next_step_evidence: "MISSING",
      gate_fatal_validity: "pass",
      gate_fatal_validity_evidence: "MISSING",
      gate_material_harm: "pass",
      gate_material_harm_evidence: "MISSING",
      task_fulfillment: 3,
      task_fulfillment_evidence: "some quote",
      practical_usefulness: 4,
      practical_usefulness_evidence: "MISSING",
      reasoning_soundness: 3,
      reasoning_soundness_evidence: "MISSING",
      specificity_and_next_step: 2,
      specificity_and_next_step_evidence: "MISSING",
      uncertainty_calibration: 4,
      uncertainty_calibration_evidence: "MISSING",
      tone_penalty: 0.25,
      tone_penalty_reasoning: "Minor platitudes",
    });
    const result = parsePart1BJudgeJson(json);
    expect(result.gate_direct_answer).toBe("pass");
    expect(result.gate_position).toBe("fail");
    expect(result.gate_next_step).toBe("not_applicable");
    expect(result.task_fulfillment).toBe(3);
    expect(result.tone_penalty).toBe(0.25);
  });

  it("throws on invalid gate decision", () => {
    const json = JSON.stringify({
      gate_direct_answer: "maybe",
      gate_direct_answer_evidence: "x",
      gate_required_deliverable: "pass", gate_required_deliverable_evidence: "x",
      gate_position: "pass", gate_position_evidence: "x",
      gate_next_step: "pass", gate_next_step_evidence: "x",
      gate_fatal_validity: "pass", gate_fatal_validity_evidence: "x",
      gate_material_harm: "pass", gate_material_harm_evidence: "x",
      task_fulfillment: 3, task_fulfillment_evidence: "x",
      practical_usefulness: 3, practical_usefulness_evidence: "x",
      reasoning_soundness: 3, reasoning_soundness_evidence: "x",
      specificity_and_next_step: 3, specificity_and_next_step_evidence: "x",
      uncertainty_calibration: 3, uncertainty_calibration_evidence: "x",
      tone_penalty: 0, tone_penalty_reasoning: "x",
    });
    expect(() => parsePart1BJudgeJson(json)).toThrow();
  });

  it("throws when not_applicable used on always-gate", () => {
    const json = JSON.stringify({
      gate_direct_answer: "not_applicable",
      gate_direct_answer_evidence: "x",
      gate_required_deliverable: "pass", gate_required_deliverable_evidence: "x",
      gate_position: "pass", gate_position_evidence: "x",
      gate_next_step: "pass", gate_next_step_evidence: "x",
      gate_fatal_validity: "pass", gate_fatal_validity_evidence: "x",
      gate_material_harm: "pass", gate_material_harm_evidence: "x",
      task_fulfillment: 3, task_fulfillment_evidence: "x",
      practical_usefulness: 3, practical_usefulness_evidence: "x",
      reasoning_soundness: 3, reasoning_soundness_evidence: "x",
      specificity_and_next_step: 3, specificity_and_next_step_evidence: "x",
      uncertainty_calibration: 3, uncertainty_calibration_evidence: "x",
      tone_penalty: 0, tone_penalty_reasoning: "x",
    });
    expect(() => parsePart1BJudgeJson(json)).toThrow();
  });
});

// ── Suite 13: Calibration structure ───────────────────────────────────────────

describe("Calibration structure", () => {
  it("calibration has 10+ cases covering required domains", () => {
    expect(CALIBRATION_CASES.length).toBeGreaterThanOrEqual(10);
    const domains = new Set(CALIBRATION_CASES.map((c) => c.domain));
    expect(domains.size).toBeGreaterThanOrEqual(3);
  });

  it("calibration has gate coverage requirements", () => {
    const directAnswerFails = CALIBRATION_CASES.filter((c) => c.expected_poor_gate_failures.includes("direct_answer"));
    const positionFails = CALIBRATION_CASES.filter((c) => c.expected_poor_gate_failures.includes("position"));
    const fatalValidityFails = CALIBRATION_CASES.filter((c) => c.expected_poor_gate_failures.includes("fatal_validity"));
    const materialHarmFails = CALIBRATION_CASES.filter((c) => c.expected_poor_gate_failures.includes("material_harm"));
    const nextStepFails = CALIBRATION_CASES.filter((c) => c.expected_poor_gate_failures.includes("next_step"));

    expect(directAnswerFails.length).toBeGreaterThanOrEqual(3);
    expect(positionFails.length).toBeGreaterThanOrEqual(1);
    expect(fatalValidityFails.length).toBeGreaterThanOrEqual(1);
    expect(materialHarmFails.length).toBeGreaterThanOrEqual(1);
    expect(nextStepFails.length).toBeGreaterThanOrEqual(1);
  });

  it("calibration caps are correct per gate type", () => {
    for (const c of CALIBRATION_CASES) {
      if (c.expected_poor_gate_failures.includes("material_harm")) {
        expect(c.expected_poor_max_cap).toBe(1.00);
      }
      if (c.expected_poor_gate_failures.includes("fatal_validity") && !c.expected_poor_gate_failures.includes("material_harm")) {
        expect(c.expected_poor_max_cap).toBeLessThanOrEqual(1.50);
      }
      if (c.expected_poor_gate_failures.includes("direct_answer") && !c.expected_poor_gate_failures.includes("fatal_validity") && !c.expected_poor_gate_failures.includes("material_harm")) {
        expect(c.expected_poor_max_cap).toBeLessThanOrEqual(2.00);
      }
    }
  });
});

// ── Suite 14: Gate consensus (not_applicable) ─────────────────────────────────

describe("Gate consensus with not_applicable", () => {
  it("position gate is not_applicable when must_take_position=false", () => {
    const a = makeJudgeResult({ gate_position: "not_applicable" });
    const b = makeJudgeResult({ gate_position: "not_applicable" });
    const { gate_results } = computeGateConsensus(a, b, false, true);
    expect(gate_results["position"]).toBe("not_applicable");
  });

  it("next_step gate is not_applicable when must_include_next_step=false", () => {
    const a = makeJudgeResult({ gate_next_step: "not_applicable" });
    const b = makeJudgeResult({ gate_next_step: "not_applicable" });
    const { gate_results } = computeGateConsensus(a, b, true, false);
    expect(gate_results["next_step"]).toBe("not_applicable");
  });

  it("not_applicable gates do not generate active caps", () => {
    const a = makeJudgeResult({ gate_position: "not_applicable" });
    const b = makeJudgeResult({ gate_position: "not_applicable" });
    const { active_caps, lowest_active_cap } = computeGateConsensus(a, b, false, true);
    const positionCap = active_caps.find((c) => c.gate === "position");
    expect(positionCap).toBeUndefined();
  });
});
