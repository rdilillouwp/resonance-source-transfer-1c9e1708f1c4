import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { describe, expect, it } from "vitest";
import { NATURALISTIC_FIXTURES } from "../../scripts/benchmarks/naturalistic-v1/fixtures";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  BENCHMARK_JUDGE_PANEL_IDENTITY,
  isApprovedJudgeIdentity,
} from "../../scripts/benchmarks/unified/benchmark-config";
import {
  HISTORICAL_FIXTURE_IDS,
  HISTORICAL_FIXTURES,
  HISTORICAL_STABLE7_PROMPT_HASH,
  REAL_LIFE_FIXTURES,
  hashFixtureCatalog,
} from "../../scripts/benchmarks/unified/fixtures";
import {
  deterministicBlindLabel,
  deterministicShuffle,
  parsePanelResponse,
} from "../../scripts/benchmarks/unified/judges";
import { compareMethodology, buildUnifiedReport } from "../../scripts/benchmarks/unified/report";
import { verifyPublicationProvenance } from "../../scripts/benchmarks/unified/runtime-client";
import { assertReadyCommit } from "../../scripts/benchmarks/unified/server-lifecycle";
import type {
  BenchmarkMethodologyIdentity,
  UnifiedBenchmarkManifest,
  UnifiedCollectedAnswer,
  UnifiedJudgeResult,
} from "../../scripts/benchmarks/unified/types";
import {
  PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION,
  UNIFIED_BENCHMARK_AGGREGATION_VERSION,
  UNIFIED_BENCHMARK_METHODOLOGY_VERSION,
  UNIFIED_BENCHMARK_SCHEMA_VERSION,
} from "../../scripts/benchmarks/unified/types";
import { UNIFIED_RUBRIC_HASH, UNIFIED_RUBRIC_VERSION } from "../../scripts/benchmarks/unified/rubric";
import { PART1B_CALIBRATION_HASH, PART1B_CALIBRATION_VERSION } from "../../scripts/benchmarks/unified/benchmark-config";

const read = (file: string) => fs.readFileSync(file, "utf8");
const observed = (value: number) => ({ value, observability: "observable" as const, source: "test" });
const unavailable = () => ({ value: null, observability: "not_observable" as const, source: null });

function methodology(overrides: Partial<BenchmarkMethodologyIdentity> = {}): BenchmarkMethodologyIdentity {
  return {
    version: UNIFIED_BENCHMARK_METHODOLOGY_VERSION,
    fixtureCatalogHash: hashFixtureCatalog(HISTORICAL_FIXTURES),
    rubricVersion: UNIFIED_RUBRIC_VERSION,
    rubricHash: UNIFIED_RUBRIC_HASH,
    judgePanelIdentity: BENCHMARK_JUDGE_PANEL_IDENTITY,
    judgeCalibrationVersion: PART1B_CALIBRATION_VERSION,
    judgeCalibrationHash: PART1B_CALIBRATION_HASH,
    aggregationVersion: UNIFIED_BENCHMARK_AGGREGATION_VERSION,
    selectedModelSet: ["resonance", "gpt-5", "claude-sonnet-4-5"],
    repetitionPolicy: { repetitions: 1, historicalCompetitors: "frozen" },
    publicOutputCollectionContractVersion: PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION,
    ...overrides,
  };
}

function manifest(): UnifiedBenchmarkManifest {
  const identity = methodology();
  return {
    schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
    runId: "test-run",
    commitHash: "a".repeat(40),
    sourceIdentity: {
      head: "a".repeat(40),
      tree: "b".repeat(40),
      sourceFingerprint: "c".repeat(64),
      workingTreeDirty: false,
    },
    createdAtIso: new Date(0).toISOString(),
    fixtureCatalogHash: identity.fixtureCatalogHash,
    historicalFixtureVersion: "historical",
    realLifeFixtureVersion: "naturalistic-v1",
    historicalBaselinePath: null,
    openingInspection: {
      required: true,
      status: "passed",
      command: "npx tsx scripts/readiness/run-current-head-readiness.ts --skip-live",
      durationMs: 1,
      completedAtIso: new Date(0).toISOString(),
    },
    methodologyIdentity: identity,
    judgeAuthority: {
      panelIdentity: BENCHMARK_JUDGE_PANEL_IDENTITY,
      requestedJudgeA: {
        judgeId: "judge_a",
        requestedProvider: "openai",
        requestedModel: BENCHMARK_JUDGE_MODEL,
        calibrationVersion: PART1B_CALIBRATION_VERSION,
        calibrationHash: PART1B_CALIBRATION_HASH,
      },
      requestedJudgeB: {
        judgeId: "judge_b",
        requestedProvider: "anthropic",
        requestedModel: BENCHMARK_ANTHROPIC_JUDGE_MODEL,
        calibrationVersion: PART1B_CALIBRATION_VERSION,
        calibrationHash: PART1B_CALIBRATION_HASH,
      },
    },
    config: {
      sections: ["historical"],
      models: ["resonance", "gpt-5", "claude-sonnet-4-5"],
      repetitions: 1,
      concurrency: 3,
      fixtureIds: null,
      limit: null,
      earlyStopFailures: null,
      historicalCompetitors: "frozen",
      serverMode: "external",
      baseUrl: "http://127.0.0.1:5000",
      maxSessionMs: null,
      skipJudges: false,
      skipReadiness: false,
    },
    runtimeContract: {
      resonanceEntryPoint: "/api/public/run",
      publicResponseEntryPoint: "/api/sessions/:id/public-response",
      sameRuntimePathForEveryResonanceOrder: true,
      specialCanaryPath: false,
      specialSmokePath: false,
      specialPilotPath: false,
    },
  };
}

function resonanceAnswer(status: UnifiedCollectedAnswer["status"], publicationState: string | null): UnifiedCollectedAnswer {
  const fixture = HISTORICAL_FIXTURES[0];
  return {
    schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
    runId: "test-run",
    fixtureId: fixture.id,
    section: fixture.section,
    category: fixture.category,
    repetition: 1,
    model: "resonance",
    modelVersion: "a".repeat(40),
    promptHash: createHash("sha256").update(fixture.prompt).digest("hex"),
    collectedAtIso: new Date(0).toISOString(),
    durationMs: 1000,
    status,
    output: status === "answered" ? "served answer" : "",
    error: status === "answered" ? null : status,
    failureStage: status === "failed" || status === "infrastructure_error" ? "kitchen" : null,
    source: "live",
    runtimePath: "public_session_api",
    commitHash: "a".repeat(40),
    resonance: {
      sessionId: 1,
      routeFamily: "personal_advisory_reflection",
      publicationState,
      terminalStatus: status === "incomplete" ? "in_progress" : "completed",
      phaseTimings: [],
      retryCount: observed(0),
      timeoutCount: unavailable(),
      continuationCount: unavailable(),
      semanticVerifierUnavailableCount: unavailable(),
      semanticRepairCount: unavailable(),
      semanticWholePhaseRerunCount: observed(0),
      fallbackUsed: false,
      models: ["gpt-5"],
      providers: ["openai"],
      proof: null,
    },
  };
}

function scoreRow(label: string) {
  return {
    label,
    usefulness: 5,
    trustworthiness: 5,
    specificity: 5,
    emotional_intelligence: 5,
    actionability: 5,
    decisiveness: 5,
    nuance: 5,
    after_effect: 5,
  };
}

describe("C-01 owner HTTP observability", () => {
  it("has no direct database client or manufactured diagnostic zero", () => {
    const source = read("scripts/benchmarks/unified/runtime-client.ts");
    expect(source).not.toMatch(/from ["']pg["']|DATABASE_URL|audit_logs|session_receipts/);
    expect(source).toContain("/api/sessions/${sessionId}/phase-models");
    expect(source).toContain("/api/public/sessions/${sessionId}/phases");
    expect(source).toContain("/api/sessions/${input.sessionId}/output-provenance");
    expect(source).toContain('observability: "not_observable"');
  });
});

describe("C-02 exact restaurant commit", () => {
  it("accepts only an exact served commit", () => {
    expect(() => assertReadyCommit({ deployedCommit: "abc" }, "abc")).not.toThrow();
    expect(() => assertReadyCommit({}, "abc")).toThrow("did not expose deployedCommit");
    expect(() => assertReadyCommit({ deployedCommit: "def" }, "abc")).toThrow("commit mismatch");
  });

  it("checks external and managed restaurants through the same start path", () => {
    const source = read("scripts/benchmarks/unified/server-lifecycle.ts");
    expect(source).toContain('if (this.options.mode === "external")');
    expect(source).toContain("await this.waitUntilReady()");
    expect(source).toContain("assertReadyCommit(response.body, this.options.expectedCommitHash)");
    expect(source).toContain("Managed RESONANCE server exited before the benchmark finished");
  });
});

describe("C-03 failure stage authority", () => {
  it("moves the active stage before collection, judging, and reporting", () => {
    const source = read("scripts/benchmarks/unified/run.ts");
    expect(source).toContain('let activeFailureStage: BenchmarkFailureStage = "pre_order"');
    expect(source.indexOf('activeFailureStage = "kitchen"')).toBeLessThan(source.indexOf("collectAll("));
    expect(source.indexOf('activeFailureStage = "judging"')).toBeLessThan(source.indexOf("judgePanel({"));
    expect(source.indexOf('activeFailureStage = "reporting"')).toBeLessThan(source.indexOf("buildUnifiedReport({"));
    expect(source).toContain("failureStage: activeFailureStage");
  });
});

describe("C-04 historical continuity and methodology", () => {
  it("keeps the seven prompts byte-locked and ordered", () => {
    expect(HISTORICAL_FIXTURES.map((fixture) => fixture.id)).toEqual([...HISTORICAL_FIXTURE_IDS]);
    const hash = createHash("sha256")
      .update(JSON.stringify(HISTORICAL_FIXTURES.map(({ id, prompt }) => ({ id, prompt }))))
      .digest("hex");
    expect(hash).toBe(HISTORICAL_STABLE7_PROMPT_HASH);
  });

  it("accepts only exact methodology identity", () => {
    const exact = methodology();
    expect(compareMethodology(exact, { ...exact })).toEqual([]);
    const mismatched = methodology({ rubricHash: "different" });
    expect(compareMethodology(exact, mismatched)).toEqual([
      expect.stringContaining("rubricHash"),
    ]);
    expect(compareMethodology(exact, null)).toEqual(["baseline.methodologyIdentity is missing"]);
  });
});

describe("real-life public payload", () => {
  it("imports all 25 approved prompts unchanged and never submits hidden evaluator context", () => {
    expect(REAL_LIFE_FIXTURES).toHaveLength(25);
    expect(REAL_LIFE_FIXTURES.map(({ id, prompt }) => ({ id, prompt }))).toEqual(
      NATURALISTIC_FIXTURES.map(({ id, prompt }) => ({ id, prompt })),
    );
    const source = read("scripts/benchmarks/unified/runtime-client.ts");
    expect(source).toContain("body: { input: input.fixture.prompt }");
    expect(source).not.toContain("evaluatorContext:");
  });
});

describe("C-05 calibrated judge authority", () => {
  it("uses the approved central models and requires both for authority", () => {
    expect(isApprovedJudgeIdentity({ judgeId: "judge_a", provider: "openai", model: BENCHMARK_JUDGE_MODEL })).toBe(true);
    expect(isApprovedJudgeIdentity({ judgeId: "judge_b", provider: "anthropic", model: BENCHMARK_ANTHROPIC_JUDGE_MODEL })).toBe(true);
    expect(isApprovedJudgeIdentity({ judgeId: "judge_b", provider: "anthropic", model: "local-pin" })).toBe(false);
    const source = read("scripts/benchmarks/unified/judges.ts");
    expect(source).toContain('receiptA && receiptB && receiptA.authority.approved && receiptB.authority.approved');
    expect(source).toContain('? "authoritative"');
  });
});

describe("C-06 blinded comparison panel", () => {
  it("assigns deterministic labels and deterministic presentation order", () => {
    const labels = ["resonance", "gpt-5", "claude-sonnet-4-5"].map((model) =>
      deterministicBlindLabel("run", "rel-01", 1, model as any),
    );
    expect(new Set(labels).size).toBe(3);
    expect(labels).toEqual(["resonance", "gpt-5", "claude-sonnet-4-5"].map((model) =>
      deterministicBlindLabel("run", "rel-01", 1, model as any),
    ));
    expect(deterministicShuffle(labels, "seed")).toEqual(deterministicShuffle(labels, "seed"));
  });

  it("requires complete scores, ranking, pairwise preferences, and rejects label corruption", () => {
    const labels = ["A", "B", "C"];
    const valid = JSON.stringify({
      scores: labels.map(scoreRow),
      ranking: ["A", "B", "C"],
      pairwise_preferences: [
        { preferred: "A", over: "B" },
        { preferred: "A", over: "C" },
        { preferred: "B", over: "C" },
      ],
      judge_reasoning: "complete",
    });
    expect(parsePanelResponse(valid, labels).ranking).toEqual(["A", "B", "C"]);
    expect(() => parsePanelResponse(JSON.stringify({
      scores: [scoreRow("A"), scoreRow("A"), scoreRow("C")],
      ranking: ["A", "B", "C"],
      pairwise_preferences: [],
    }), labels)).toThrow(/duplicate/i);
    expect(() => parsePanelResponse(JSON.stringify({
      scores: labels.map(scoreRow),
      ranking: ["A", "B", "UNKNOWN"],
      pairwise_preferences: [],
    }), labels)).toThrow(/labels do not match/i);
    expect(() => parsePanelResponse(JSON.stringify({
      scores: labels.map(scoreRow),
      ranking: ["A", "B", "C"],
      pairwise_preferences: [{ preferred: "A", over: "B" }],
    }), labels)).toThrow(/every answer pair/i);
  });
});

describe("publication status and proof remain separate from answer quality", () => {
  it("represents certified/advisory/withheld/failed/incomplete separately", () => {
    const answers = [
      resonanceAnswer("answered", "certified"),
      resonanceAnswer("answered", "advisory"),
      resonanceAnswer("withheld", "withheld"),
      resonanceAnswer("failed", null),
      resonanceAnswer("incomplete", null),
    ];
    const report = buildUnifiedReport({
      manifest: manifest(),
      fixtures: [HISTORICAL_FIXTURES[0]],
      answers,
      scores: [],
      judgeFailureCount: 0,
      baselinePath: null,
    });
    expect(report.deliveryOutcomes).toMatchObject({ certified: 1, advisory: 1, withheld: 1, failed: 1, incomplete: 1 });
    expect(report.sections.historical.models.resonance?.averageScore).toBeNull();
  });
});

describe("canonical publication bytes", () => {
  it("verifies body hash, length, and publication id together", () => {
    const output = "served answer";
    const hash = createHash("sha256").update(output).digest("hex");
    expect(verifyPublicationProvenance({
      output,
      expectedPublicationId: "pub-1",
      endpointPublicationId: "pub-1",
      ledger: { publication_id: "pub-1", final_public_body_sha256: hash, final_public_body_len: Buffer.byteLength(output) },
    })).toMatchObject({ hashVerified: true, lengthVerified: true, publicationIdVerified: true });
    expect(() => verifyPublicationProvenance({
      output,
      expectedPublicationId: "pub-1",
      endpointPublicationId: "pub-2",
      ledger: { publication_id: "pub-1", final_public_body_sha256: hash, final_public_body_len: Buffer.byteLength(output) },
    })).toThrow(/provenance mismatch/i);
  });
});

describe("retired external test bars and preserved internal regression bar", () => {
  it("removes canary, smoke, pilot, and post-deploy executables from active wiring", () => {
    const packageJson = JSON.parse(read("package.json"));
    const workflows = read(".replit");
    const server = read("server/index.ts");
    const routers = read("server/routers/index.ts");
    const routeInventory = read("server/lib/admin-access-control/route-inventory.ts");
    expect(packageJson.scripts.benchmark).toBe("tsx scripts/benchmarks/unified/run.ts");
    expect(workflows).toContain('name = "benchmark"');
    expect(workflows).not.toMatch(/benchmark-dev-collection|benchmark-official-part1|--canary-only|--pilot-only/);
    expect(server).not.toContain("post-deploy-trigger");
    expect(routers).not.toContain("deploy-hook");
    expect(routeInventory).not.toContain("deploy-hook");
    for (const file of [
      "scripts/smoke-test.ts",
      "scripts/qa/run-task1684-smoke-test.ts",
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      "scripts/benchmarks/competitive/run-official-control-benchmark.ts",
      "server/routers/deploy-hook.ts",
      "server/lib/boot/post-deploy-trigger.ts",
    ]) expect(fs.existsSync(file)).toBe(false);
  });

  it("keeps the internal regression bar and labels it non-comparable", () => {
    const page = read("client/src/pages/admin/benchmark-harness.tsx");
    expect(page).toContain("Internal Regression Harness");
    expect(page).toContain("Not the unified product benchmark; results are not externally comparable");
    expect(fs.existsSync("server/lib/benchmark")).toBe(true);
  });
});

describe("one opening inspection before any order or judge", () => {
  it("orders readiness, server/commit handoff, kitchen collection, judging, and reporting", () => {
    const source = read("scripts/benchmarks/unified/run.ts");
    const inspection = source.indexOf("runOpeningInspection({");
    const serverStart = source.indexOf("await server.start()");
    const collect = source.indexOf("collectAll({");
    const judge = source.indexOf("judgePanel({");
    const report = source.indexOf("buildUnifiedReport({");
    expect(inspection).toBeGreaterThanOrEqual(0);
    expect(inspection).toBeLessThan(serverStart);
    expect(serverStart).toBeLessThan(collect);
    expect(collect).toBeLessThan(judge);
    expect(judge).toBeLessThan(report);
  });
});
