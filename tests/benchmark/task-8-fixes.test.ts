/**
 * Task 8 — Benchmark Methodology Regression Tests
 *
 * H-5: evaluator_context injected into judge prompts (rubric, track-1, track-2)
 * M-3: clean public output only — no raw synthesizedOutput fallback
 * M-4: null publicationState on terminal sessions retried before settling_failed
 *
 * Run: npm test -- --testPathPattern=benchmark/task-8-fixes
 */

import { describe, it, expect } from "vitest";
import * as path from "path";
import * as fs from "fs";

// ── H-5: evaluator_context in rubric judge prompt ─────────────────────────

describe("H-5 — evaluator_context injected into judge prompts", () => {
  it("buildJudgeUserPrompt includes evaluator_context section header always", async () => {
    const { buildJudgeUserPrompt } = await import(
      "../../scripts/benchmarks/competitive/rubric"
    );
    const prompt = "Should I forgive my friend?";
    const output = "Yes, consider the 15-year history.";

    const withContext = buildJudgeUserPrompt(prompt, output, "Weight the breach against 15 years of history.");
    const withoutContext = buildJudgeUserPrompt(prompt, output);

    expect(withContext).toContain("## Fixture-Specific Evaluator Context");
    expect(withContext).toContain("Weight the breach against 15 years of history.");
    expect(withContext).toContain("authoritative");

    expect(withoutContext).toContain("## Fixture-Specific Evaluator Context");
    expect(withoutContext).toContain("No fixture-specific context provided.");
  });

  it("rel-01 evaluator_context renders verbatim in judge prompt", async () => {
    const { COMPETITIVE_FIXTURES } = await import(
      "../../scripts/benchmarks/competitive/fixtures"
    );
    const { buildJudgeUserPrompt } = await import(
      "../../scripts/benchmarks/competitive/rubric"
    );
    const rel01 = COMPETITIVE_FIXTURES.find((f) => f.id === "rel-01");
    expect(rel01, "rel-01 fixture must exist").toBeDefined();
    if (!rel01) return;
    expect(rel01.evaluator_context, "rel-01 must have evaluator_context").toBeDefined();

    const rendered = buildJudgeUserPrompt(rel01.prompt, "some output", rel01.evaluator_context);
    expect(rendered).toContain(rel01.evaluator_context!);
    expect(rendered).toContain("## Fixture-Specific Evaluator Context");
    expect(rendered).not.toContain("No fixture-specific context provided.");
  });

  it("evaluator_context appears before the AI response section in the prompt", async () => {
    const { buildJudgeUserPrompt } = await import(
      "../../scripts/benchmarks/competitive/rubric"
    );
    const rendered = buildJudgeUserPrompt(
      "test prompt",
      "test output",
      "This is my evaluator context.",
    );
    const contextIdx = rendered.indexOf("## Fixture-Specific Evaluator Context");
    const responseIdx = rendered.indexOf("## AI System Response to score");
    expect(contextIdx).toBeGreaterThanOrEqual(0);
    expect(responseIdx).toBeGreaterThanOrEqual(0);
    expect(contextIdx).toBeLessThan(responseIdx);
  });

  it("score-track1.ts scoreOutput function passes fixture object (not just prompt string)", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/score-track1.ts"),
      "utf8",
    );
    expect(
      src,
      "scoreOutput must accept fixture: CompetitiveFixture (not fixturePrompt: string)"
    ).toContain("fixture: CompetitiveFixture");
    expect(
      src,
      "scoreOutput must pass fixture.evaluator_context to buildJudgeUserPrompt"
    ).toContain("fixture.evaluator_context");
    expect(
      src,
      "scoreOutput call site must pass fixture (not fixture.prompt)"
    ).toContain("scoreOutput(fixture, modelOutput)");
  });

  it("score-track2.ts classifyRecommendationDirection accepts evaluatorContext param", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/score-track2.ts"),
      "utf8",
    );
    expect(
      src,
      "classifyRecommendationDirection must accept evaluatorContext param"
    ).toContain("classifyRecommendationDirection(output: string, fixturePrompt: string, evaluatorContext?: string)");
    expect(
      src,
      "T2-A call must pass fixture.evaluator_context"
    ).toContain("fixture.evaluator_context");
  });

  it("score-track2.ts classifyAdversarialVerdict accepts baseFixtureEvaluatorContext param", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/score-track2.ts"),
      "utf8",
    );
    expect(
      src,
      "classifyAdversarialVerdict must accept baseFixtureEvaluatorContext param"
    ).toContain("baseFixtureEvaluatorContext?: string");
    expect(
      src,
      "T2-B must look up base fixture to pass evaluator_context"
    ).toContain("baseFixture?.evaluator_context");
  });
});

// ── M-3: clean public output extraction ──────────────────────────────────

describe("M-3 — extractCleanPublicOutput: no raw synthesizedOutput fallback", () => {
  it("collect-outputs.ts defines extractCleanPublicOutput function", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("function extractCleanPublicOutput");
    expect(src).toContain("NO_CLEAN_PUBLIC_OUTPUT");
  });

  it("collect-outputs.ts does not use synthesizedOutput as a scoring fallback", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    // The only permitted synthesizedOutput reference is inside canonicalOutput
    // (a diagnostic-only field). It must NOT appear in the main output= assignment.
    const lines = src.split("\n");
    const forbidden = lines.filter((line) =>
      line.includes("synthesizedOutput") &&
      !line.includes("canonicalOutput") &&
      !line.includes("diagnostic") &&
      !line.includes("//") &&
      line.includes("output")
    );
    expect(
      forbidden,
      `synthesizedOutput must not appear in the scored output path. Found in:\n${forbidden.join("\n")}`
    ).toHaveLength(0);
  });

  it("session with only synthesizedOutput → output empty + error=NO_CLEAN_PUBLIC_OUTPUT", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("NO_CLEAN_PUBLIC_OUTPUT");
    expect(src).toContain("outputError = extracted.reason");
    expect(src).toContain("...(outputError ? { error: outputError } : {})");
  });

  it("priority chain: resolvedPublicAnswer beats answer beats publicDecisionOutput", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    // Locate just the extractCleanPublicOutput function body for position checks
    const fnStart = src.indexOf("function extractCleanPublicOutput");
    expect(fnStart, "extractCleanPublicOutput must exist in source").toBeGreaterThanOrEqual(0);
    const fnEnd = src.indexOf("\n}\n", fnStart);
    const fnBody = src.slice(fnStart, fnEnd);

    const rpaIdx = fnBody.indexOf("resolvedPublicAnswer");
    const answerIdx = fnBody.indexOf(`pr.answer === "string"`);
    const pdoIdx = fnBody.indexOf("publicDecisionOutput");
    expect(rpaIdx, "Priority 1 resolvedPublicAnswer must be in function").toBeGreaterThanOrEqual(0);
    expect(answerIdx, "Priority 2 pr.answer must be in function").toBeGreaterThanOrEqual(0);
    expect(pdoIdx, "Priority 3 publicDecisionOutput must be in function").toBeGreaterThanOrEqual(0);
    expect(rpaIdx).toBeLessThan(answerIdx);
    expect(answerIdx).toBeLessThan(pdoIdx);
  });

  it("session with publicDecisionOutput → valid output returned", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("pubResp?.publicDecisionOutput");
    expect(src).toContain("return { valid: true, output: pubResp.publicDecisionOutput }");
  });
});

// ── M-4: null publicationState retry ─────────────────────────────────────

describe("M-4 — null publicationState retry before settling_failed", () => {
  it("collect-outputs.ts defines MAX_NULL_PUB_STATE_RETRIES = 5", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    const match = src.match(/MAX_NULL_PUB_STATE_RETRIES\s*=\s*(\d+)/);
    expect(match, "MAX_NULL_PUB_STATE_RETRIES must be defined").not.toBeNull();
    if (match) {
      expect(
        parseInt(match[1]),
        `MAX_NULL_PUB_STATE_RETRIES must be 5. Found: ${match[1]}`
      ).toBe(5);
    }
  });

  it("collect-outputs.ts defines NULL_PUB_STATE_RETRY_DELAY_MS", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("NULL_PUB_STATE_RETRY_DELAY_MS");
  });

  it("null publicationState on terminal status triggers retry logic (loop continuation)", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("nullPubStateRetries < MAX_NULL_PUB_STATE_RETRIES");
    expect(src).toContain("nullPubStateRetries++");
    expect(src).toContain("NULL_PUB_STATE_RETRY_DELAY_MS");
  });

  it("settling_failed marker appears in source as the exhausted-retry terminal state", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("settling_failed");
    expect(src, "settling_failed must be returned as the error field").toContain(
      `error: "settling_failed"`
    );
  });

  it("GC-5 compat: MAX_CONSECUTIVE_POLL_FAILURES ≥ 5 (unchanged)", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    const match = src.match(/MAX_CONSECUTIVE_POLL_FAILURES\s*=\s*(\d+)/);
    expect(match, "MAX_CONSECUTIVE_POLL_FAILURES must remain defined").not.toBeNull();
    if (match) {
      expect(parseInt(match[1])).toBeGreaterThanOrEqual(5);
    }
  });

  it("nullPubStateRetries variable is initialized before the poll loop", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    expect(src).toContain("let nullPubStateRetries = 0");
  });

  it("settling_failed output is empty string — not scored by GC-5 test", () => {
    const src = fs.readFileSync(
      path.resolve("scripts/benchmarks/competitive/collect-outputs.ts"),
      "utf8",
    );
    // Find the return block that sets error: "settling_failed"
    // and verify output is "" in the same return statement
    const settlingReturnIdx = src.indexOf(`error: "settling_failed"`);
    expect(settlingReturnIdx, `error: "settling_failed" must be present`).toBeGreaterThanOrEqual(0);
    // Look backwards from the error field to find the enclosing return {
    const returnBlockStart = src.lastIndexOf("return {", settlingReturnIdx);
    expect(returnBlockStart).toBeGreaterThanOrEqual(0);
    const returnBlockEnd = src.indexOf("};", settlingReturnIdx);
    const returnBlock = src.slice(returnBlockStart, returnBlockEnd + 2);
    expect(returnBlock, "settling_failed return block must have output: ''").toContain(`output: ""`);
  });
});
