import { Router } from "express";
import { OPENAI_DEFAULT_MODEL } from "../lib/runtime/providers/model-defaults";
import { logRoute } from "../lib/logging/route-logger";
import { randomUUID } from "crypto";
import { storage } from "../storage";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdminToken, logApiError, getClientIp } from "../lib/http/helpers";
import { featureFlags as runtimeFeatureFlags } from "../lib/runtime/feature-flags";
import type { InsertBenchmarkCase, BenchmarkCaseCategory, BenchmarkCaseVerdict, BenchmarkCaseConfidence, BenchmarkCaseProtocolStatus, BenchmarkCaseSourceType } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

const router = Router();

// ── Benchmark System Routes ──────────────────────────────────────────

router.post("/api/admin/benchmarks/seed", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { SEED_BENCHMARKS } = await import("../lib/benchmark/seed-data");
    const existing = await storage.listBenchmarks();
    if (existing.length > 0) {
      return res.json({ message: "Seed data already loaded", count: existing.length });
    }
    const created = [];
    for (const seed of SEED_BENCHMARKS) {
      const b = await storage.createBenchmark({ inputText: seed.inputText, category: seed.category });
      created.push(b);
    }
    res.json({ message: "Seed data loaded", count: created.length });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Seed error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmarks/:id/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const benchmarkId = parseInt(req.params.id as string);
    if (isNaN(benchmarkId)) return res.status(400).json({ message: "Invalid benchmark ID" });
    const benchmark = await storage.getBenchmark(benchmarkId);
    if (!benchmark) return res.status(404).json({ message: "Benchmark not found" });

    const { baselineModel, pipelineModel } = req.body || {};
    const bModel = baselineModel || OPENAI_DEFAULT_MODEL;
    const pModel = pipelineModel || OPENAI_DEFAULT_MODEL;

    const resultRow = await storage.createBenchmarkResult({
      benchmarkId: benchmark.id,
      status: "running",
      baselineModel: bModel,
      pipelineModel: pModel,
    });

    res.json({ message: "Benchmark run started", resultId: resultRow.id });

    (async () => {
      try {
        const { runBenchmark } = await import("../lib/benchmark/runner");
        const { scoreBenchmark, buildContentQualityPersistenceFields } = await import("../lib/benchmark/scorer");
        const runResult = await runBenchmark(benchmark.inputText, { baselineModel: bModel, pipelineModel: pModel });

        const errors: string[] = [];
        if (runResult.singlePassFailed) errors.push(`Single-pass failed: ${runResult.singlePassError || "Unknown error"}`);
        if (runResult.pipelineFailed) errors.push(`Pipeline failed: ${runResult.pipelineError || "No output produced"}`);

        if (runResult.singlePassFailed || runResult.pipelineFailed) {
          await storage.updateBenchmarkResult(resultRow.id, {
            singlePassOutput: runResult.singlePassOutput || null,
            pipelineOutput: runResult.pipelineOutput || null,
            pipelineSessionId: runResult.pipelineSessionId ?? null,
            status: "failed",
            errorMessage: errors.join("; "),
          });
          logRoute("info", `[BENCHMARK] Run failed for benchmark ${benchmarkId}, result ${resultRow.id}: ${errors.join("; ")}`);
          return;
        }

        const scoreResult = await scoreBenchmark(benchmark.inputText, runResult.singlePassOutput, runResult.pipelineOutput, runResult.pipelineAdaptiveIntelligence);

        if (!scoreResult.scored) {
          await storage.updateBenchmarkResult(resultRow.id, {
            singlePassOutput: runResult.singlePassOutput,
            pipelineOutput: runResult.pipelineOutput,
            pipelineSessionId: runResult.pipelineSessionId ?? null,
            status: "failed",
            errorMessage: `Scoring failed: ${scoreResult.error}`,
          });
          return;
        }

        await storage.updateBenchmarkResult(resultRow.id, {
          singlePassOutput: runResult.singlePassOutput,
          pipelineOutput: runResult.pipelineOutput,
          pipelineSessionId: runResult.pipelineSessionId ?? null,
          singlePassScore: scoreResult.singlePassScore,
          pipelineScore: scoreResult.pipelineScore,
          contradictionCountSingle: scoreResult.contradictionCountSingle,
          contradictionCountPipeline: scoreResult.contradictionCountPipeline,
          citationCountSingle: scoreResult.citationCountSingle,
          citationCountPipeline: scoreResult.citationCountPipeline,
          structuralScoreSingle: scoreResult.structuralScoreSingle,
          structuralScorePipeline: scoreResult.structuralScorePipeline,
          clarityScoreSingle: scoreResult.clarityScoreSingle,
          clarityScorePipeline: scoreResult.clarityScorePipeline,
          findingSpecificitySingle: scoreResult.findingSpecificitySingle,
          findingSpecificityPipeline: scoreResult.findingSpecificityPipeline,
          ...buildContentQualityPersistenceFields(scoreResult.contentQuality),
          verdict: scoreResult.verdict,
          status: "completed",
          scoredAt: new Date(),
        });
        logRoute("info", `[BENCHMARK] Run completed for benchmark ${benchmarkId}, result ${resultRow.id}`);
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        logRoute("error", `[BENCHMARK] Run failed for benchmark ${benchmarkId}:` + " " + (err instanceof Error ? err.message : String(err)));
        await storage.updateBenchmarkResult(resultRow.id, {
          status: "failed",
          errorMessage,
        }).catch((e: unknown) => logRoute("info", `[BENCHMARK] updateBenchmarkResult failed: ${e instanceof Error ? e.message : String(e)}`));
      }
    })();
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Run error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const rawRunId = req.query.runId ? parseInt(req.query.runId as string) : null;
    const runIdParam = rawRunId !== null && !isNaN(rawRunId) ? rawRunId : null;
    const tierFilter = typeof req.query.tier === "string" ? req.query.tier.toLowerCase() : null;
    const validTiers = new Set(["certified", "advisory", "withheld", "unrated"]);
    const allBenchmarks = await storage.listBenchmarks();
    const allResults = runIdParam
      ? await storage.getBenchmarkResultsByRun(runIdParam)
      : await storage.listBenchmarkResults();

    // Task #923: enrich each result with the canonical delivery tier
    // (derived from the linked pipeline session, when present) so admin
    // benchmark dashboards can filter and bucket by tier.
    const tiersOn = runtimeFeatureFlags.deliveryTiersV1;
    const { deriveSessionDeliveryTier } = await import("../lib/runtime/session-delivery-tier");
    const sessionIds = Array.from(new Set(allResults.map(r => r.pipelineSessionId).filter((v): v is number => typeof v === "number")));
    const sessionTierById = new Map<number, string>();
    if (tiersOn && sessionIds.length > 0) {
      for (const sid of sessionIds) {
        try {
          const sess = await storage.getSession(sid);
          if (!sess) continue;
          const t = deriveSessionDeliveryTier(sess);
          if (t) sessionTierById.set(sid, t.delivery_tier);
        } catch (err: unknown) {
          console.warn('[BENCHMARKS] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
          // best-effort enrichment; missing tier becomes UNRATED downstream
        }
      }
    }
    const tierForResult = (r: { pipelineSessionId: number | null }): string => {
      if (!tiersOn) return "unrated";
      if (r.pipelineSessionId == null) return "unrated";
      return sessionTierById.get(r.pipelineSessionId) ?? "unrated";
    };

    const filteredResults = (tiersOn && tierFilter && validTiers.has(tierFilter))
      ? allResults.filter(r => tierForResult(r) === tierFilter)
      : allResults;

    const resultsByBenchmark = new Map<number, Array<(typeof filteredResults)[number] & { deliveryTier: string }>>();
    for (const r of filteredResults) {
      const enriched = { ...r, deliveryTier: tierForResult(r) };
      if (!resultsByBenchmark.has(r.benchmarkId)) resultsByBenchmark.set(r.benchmarkId, []);
      resultsByBenchmark.get(r.benchmarkId)!.push(enriched);
    }
    const data = allBenchmarks.map(b => ({
      ...b,
      results: resultsByBenchmark.get(b.id) || [],
    }));
    res.json(data);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] List error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks/aggregate", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const rawRunId = req.query.runId ? parseInt(req.query.runId as string) : null;
    const runIdParam = rawRunId !== null && !isNaN(rawRunId) ? rawRunId : null;
    const tierFilter = typeof req.query.tier === "string" ? req.query.tier.toLowerCase() : null;
    const validTiers = new Set(["certified", "advisory", "withheld", "unrated"]);
    const allBenchmarks = await storage.listBenchmarks();
    const allResultsRaw = runIdParam
      ? await storage.getBenchmarkResultsByRun(runIdParam)
      : await storage.listBenchmarkResults();

    // Task #923: derive canonical delivery tier per result via the
    // pipeline session linkage, then expose tier counts (buckets) and
    // honor an optional ?tier= filter.
    const tiersOn = runtimeFeatureFlags.deliveryTiersV1;
    const { deriveSessionDeliveryTier } = await import("../lib/runtime/session-delivery-tier");
    const sessionIds = Array.from(new Set(allResultsRaw.map(r => r.pipelineSessionId).filter((v): v is number => typeof v === "number")));
    const sessionTierById = new Map<number, string>();
    if (tiersOn && sessionIds.length > 0) {
      for (const sid of sessionIds) {
        try {
          const sess = await storage.getSession(sid);
          if (!sess) continue;
          const t = deriveSessionDeliveryTier(sess);
          if (t) sessionTierById.set(sid, t.delivery_tier);
        } catch (err: unknown) { console.warn('[BENCHMARKS] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      }
    }
    const tierFor = (r: { pipelineSessionId: number | null }): string => {
      if (!tiersOn) return "unrated";
      if (r.pipelineSessionId == null) return "unrated";
      return sessionTierById.get(r.pipelineSessionId) ?? "unrated";
    };

    const tierCounts = { certified: 0, advisory: 0, withheld: 0, unrated: 0 } as Record<string, number>;
    for (const r of allResultsRaw) tierCounts[tierFor(r)] = (tierCounts[tierFor(r)] ?? 0) + 1;

    const allResults = (tiersOn && tierFilter && validTiers.has(tierFilter))
      ? allResultsRaw.filter(r => tierFor(r) === tierFilter)
      : allResultsRaw;

    const completed = allResults.filter(r => r.status === "completed" && r.verdict);

    const protocolWins = completed.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
    const baselineWins = completed.filter(r => r.verdict === "BASELINE_WIN").length;
    const ties = completed.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
    const totalCompleted = completed.length;

    const winRate = totalCompleted > 0 ? Math.round((protocolWins / totalCompleted) * 100) : 0;
    const avgScoreDelta = totalCompleted > 0
      ? Math.round(completed.reduce((sum, r) => sum + ((r.pipelineScore ?? 0) - (r.singlePassScore ?? 0)), 0) / totalCompleted)
      : 0;

    // Content quality is deliberately reported beside—not blended into—the
    // objective outcome/process verdict. Only symmetric, successfully parsed
    // baseline+pipeline judgments are comparable.
    const contentQualityComparable = completed.filter(r =>
      r.contentQualityParseSucceededBaseline === true
      && r.contentQualityParseSucceededPipeline === true
      && (
        r.contentQualityVerdict === "PROTOCOL_WIN"
        || r.contentQualityVerdict === "BASELINE_WIN"
        || r.contentQualityVerdict === "TRUE_TIE"
      ),
    );
    const contentQualityProtocolWins = contentQualityComparable.filter(
      r => r.contentQualityVerdict === "PROTOCOL_WIN",
    ).length;
    const contentQualityBaselineWins = contentQualityComparable.filter(
      r => r.contentQualityVerdict === "BASELINE_WIN",
    ).length;
    const contentQualityTies = contentQualityComparable.filter(
      r => r.contentQualityVerdict === "TRUE_TIE",
    ).length;
    const contentQualityInconclusive = totalCompleted - contentQualityComparable.length;
    const contentQualityWinRate = contentQualityComparable.length > 0
      ? Math.round((contentQualityProtocolWins / contentQualityComparable.length) * 100)
      : null;

    const categories = [...new Set(allBenchmarks.map(b => b.category))];
    const winRateByCategory: Record<string, { total: number; wins: number; rate: number }> = {};
    for (const cat of categories) {
      const catBenchmarkIds = new Set(allBenchmarks.filter(b => b.category === cat).map(b => b.id));
      const catResults = completed.filter(r => catBenchmarkIds.has(r.benchmarkId));
      const catWins = catResults.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
      winRateByCategory[cat] = {
        total: catResults.length,
        wins: catWins,
        rate: catResults.length > 0 ? Math.round((catWins / catResults.length) * 100) : 0,
      };
    }

    const avg = (arr: (number | null | undefined)[]) => {
      const valid = arr.filter((v): v is number => v != null);
      return valid.length > 0 ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 0;
    };
    const avg2OrNull = (arr: (number | null | undefined)[]) => {
      const valid = arr.filter((v): v is number => v != null && Number.isFinite(v));
      return valid.length > 0
        ? Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100
        : null;
    };

    const metricAverages = {
      singlePassScore: avg(completed.map(r => r.singlePassScore)),
      pipelineScore: avg(completed.map(r => r.pipelineScore)),
      contradictionCountSingle: avg(completed.map(r => r.contradictionCountSingle)),
      contradictionCountPipeline: avg(completed.map(r => r.contradictionCountPipeline)),
      citationCountSingle: avg(completed.map(r => r.citationCountSingle)),
      citationCountPipeline: avg(completed.map(r => r.citationCountPipeline)),
      structuralScoreSingle: avg(completed.map(r => r.structuralScoreSingle)),
      structuralScorePipeline: avg(completed.map(r => r.structuralScorePipeline)),
      clarityScoreSingle: avg(completed.map(r => r.clarityScoreSingle)),
      clarityScorePipeline: avg(completed.map(r => r.clarityScorePipeline)),
      findingSpecificitySingle: avg(completed.map(r => r.findingSpecificitySingle)),
      findingSpecificityPipeline: avg(completed.map(r => r.findingSpecificityPipeline)),
      contentQualityScoreBaseline: avg2OrNull(contentQualityComparable.map(r => r.contentQualityScoreBaseline)),
      contentQualityScorePipeline: avg2OrNull(contentQualityComparable.map(r => r.contentQualityScorePipeline)),
      contentQualityMargin: avg2OrNull(contentQualityComparable.map(r => r.contentQualityMargin)),
      practicalHelpfulnessScoreBaseline: avg2OrNull(contentQualityComparable.map(r => r.practicalHelpfulnessScoreBaseline)),
      practicalHelpfulnessScorePipeline: avg2OrNull(contentQualityComparable.map(r => r.practicalHelpfulnessScorePipeline)),
      confidenceExpressionScoreBaseline: avg2OrNull(contentQualityComparable.map(r => r.confidenceExpressionScoreBaseline)),
      confidenceExpressionScorePipeline: avg2OrNull(contentQualityComparable.map(r => r.confidenceExpressionScorePipeline)),
    };

    res.json({
      totalBenchmarks: allBenchmarks.length,
      totalResults: allResults.length,
      totalResultsUnfiltered: allResultsRaw.length,
      totalCompleted,
      protocolWins,
      baselineWins,
      ties,
      winRate,
      avgScoreDelta,
      winRateByCategory,
      metricAverages,
      contentQuality: {
        comparableResults: contentQualityComparable.length,
        protocolWins: contentQualityProtocolWins,
        baselineWins: contentQualityBaselineWins,
        ties: contentQualityTies,
        inconclusive: contentQualityInconclusive,
        protocolWinRate: contentQualityWinRate,
      },
      deliveryTierCounts: tierCounts,
      deliveryTiersEnabled: tiersOn,
      appliedTierFilter: (tiersOn && tierFilter && validTiers.has(tierFilter)) ? tierFilter : null,
    });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Aggregate error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks/export", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 100, 500);
    const offset = Math.max(parseInt(req.query.offset as string, 10) || 0, 0);
    const allBenchmarksRaw = await storage.listBenchmarks();
    const allBenchmarks = allBenchmarksRaw.slice(offset, offset + limit);
    const benchmarkIds = new Set(allBenchmarks.map(b => b.id));
    const allResultsRaw = await storage.listBenchmarkResults();
    const allResults = allResultsRaw.filter(r => benchmarkIds.has(r.benchmarkId));

    const exportData = allBenchmarks.map(b => ({
      id: b.id,
      inputText: b.inputText,
      category: b.category,
      createdAt: b.createdAt,
      results: allResults.filter(r => r.benchmarkId === b.id).map(r => ({
        id: r.id,
        status: r.status,
        baselineModel: r.baselineModel,
        pipelineModel: r.pipelineModel,
        singlePassScore: r.singlePassScore,
        pipelineScore: r.pipelineScore,
        contradictionCountSingle: r.contradictionCountSingle,
        contradictionCountPipeline: r.contradictionCountPipeline,
        citationCountSingle: r.citationCountSingle,
        citationCountPipeline: r.citationCountPipeline,
        structuralScoreSingle: r.structuralScoreSingle,
        structuralScorePipeline: r.structuralScorePipeline,
        clarityScoreSingle: r.clarityScoreSingle,
        clarityScorePipeline: r.clarityScorePipeline,
        findingSpecificitySingle: r.findingSpecificitySingle,
        findingSpecificityPipeline: r.findingSpecificityPipeline,
        contentQualityResult: r.contentQualityResult,
        contentQualityScoreBaseline: r.contentQualityScoreBaseline,
        contentQualityScorePipeline: r.contentQualityScorePipeline,
        contentQualityMargin: r.contentQualityMargin,
        contentQualityVerdict: r.contentQualityVerdict,
        contentQualityParseSucceededBaseline: r.contentQualityParseSucceededBaseline,
        contentQualityParseSucceededPipeline: r.contentQualityParseSucceededPipeline,
        practicalHelpfulnessScoreBaseline: r.practicalHelpfulnessScoreBaseline,
        practicalHelpfulnessScorePipeline: r.practicalHelpfulnessScorePipeline,
        confidenceExpressionScoreBaseline: r.confidenceExpressionScoreBaseline,
        confidenceExpressionScorePipeline: r.confidenceExpressionScorePipeline,
        objectiveVerdict: r.verdict,
        verdict: r.verdict,
        scoredAt: r.scoredAt,
        singlePassOutput: r.singlePassOutput,
        pipelineOutput: r.pipelineOutput,
      })),
    }));

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename=benchmark-results-${new Date().toISOString().slice(0, 10)}.json`);
    res.json({ data: exportData, pagination: { limit, offset, count: exportData.length, total: allBenchmarksRaw.length } });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Export error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks/models", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { AVAILABLE_MODELS } = await import("../lib/benchmark/runner");
    res.json(AVAILABLE_MODELS);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Models list error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks/runs", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const runs = await storage.listBenchmarkRuns();
    res.json(runs);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] List runs error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmarks/runs/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const runId = parseInt(req.params.id as string);
    if (isNaN(runId)) return res.status(400).json({ message: "Invalid run ID" });
    const run = await storage.getBenchmarkRun(runId);
    if (!run) return res.status(404).json({ message: "Run not found" });
    const results = await storage.getBenchmarkResultsByRun(runId);
    const allBenchmarks = await storage.listBenchmarks();
    const benchmarkMap = new Map(allBenchmarks.map(b => [b.id, b]));
    const enrichedResults = results.map(r => ({
      ...r,
      inputText: benchmarkMap.get(r.benchmarkId)?.inputText || "",
      category: benchmarkMap.get(r.benchmarkId)?.category || "",
    }));
    res.json({ ...run, results: enrichedResults });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK] Get run error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmarks/run-batch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { AVAILABLE_MODELS } = await import("../lib/benchmark/runner");
    const validModelIds = new Set(AVAILABLE_MODELS.map((m: { id: string }) => m.id));
    const { category, limit: batchLimit, baselineModel, pipelineModel, name } = req.body;
    const maxRuns = Math.min(Number(batchLimit) || 25, 50);
    const bModel = baselineModel && validModelIds.has(baselineModel) ? baselineModel : OPENAI_DEFAULT_MODEL;
    const pModel = pipelineModel && validModelIds.has(pipelineModel) ? pipelineModel : OPENAI_DEFAULT_MODEL;

    const allBenchmarks = await storage.listBenchmarks();
    let candidates = category
      ? allBenchmarks.filter(b => b.category === category)
      : allBenchmarks;
    const toRun = candidates.slice(0, maxRuns);

    if (toRun.length === 0) {
      return res.json({ message: "No benchmarks found to run", started: 0, runId: null });
    }

    const runRow = await storage.createBenchmarkRun({
      name: name || `${bModel} vs Pipeline(${pModel}) — ${new Date().toISOString().slice(0, 16)}`,
      status: "running",
      baselineModel: bModel,
      pipelineModel: pModel,
      totalScenarios: toRun.length,
      startedAt: new Date(),
    });

    res.json({ message: `Starting ${toRun.length} benchmark runs`, started: toRun.length, runId: runRow.id, ids: toRun.map(b => b.id) });

    (async () => {
      const { runBenchmark } = await import("../lib/benchmark/runner");
      const { scoreBenchmark, buildContentQualityPersistenceFields } = await import("../lib/benchmark/scorer");
      let completedCount = 0;
      let failedCount = 0;
      let pWins = 0;
      let bWins = 0;
      let tieCount = 0;

      for (const benchmark of toRun) {
        try {
          logRoute("info", `[BENCHMARK-BATCH] Run ${runRow.id}: Running benchmark ${benchmark.id}: "${benchmark.inputText.slice(0, 60)}..."`);
          const benchResult = await runBenchmark(benchmark.inputText, { baselineModel: bModel, pipelineModel: pModel });

          if (benchResult.singlePassFailed || benchResult.pipelineFailed) {
            const failedSide = benchResult.singlePassFailed && benchResult.pipelineFailed ? "both"
              : benchResult.singlePassFailed ? "baseline" : "pipeline";
            const errorParts: string[] = [];
            if (benchResult.singlePassFailed) errorParts.push(`Baseline: ${benchResult.singlePassError || "failed"}`);
            if (benchResult.pipelineFailed) errorParts.push(`Pipeline: ${benchResult.pipelineError || "failed"}`);
            await storage.createBenchmarkResult({
              benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
              baselineModel: bModel, pipelineModel: pModel,
              singlePassOutput: benchResult.singlePassOutput || "",
              pipelineOutput: benchResult.pipelineOutput || "",
              pipelineSessionId: benchResult.pipelineSessionId ?? null,
              errorMessage: `${failedSide} failed: ${errorParts.join("; ")}`,
            });
            failedCount++;
            await storage.updateBenchmarkRun(runRow.id, { completedScenarios: completedCount, failedScenarios: failedCount });
            continue;
          }

          const scoreResult = await scoreBenchmark(benchmark.inputText, benchResult.singlePassOutput, benchResult.pipelineOutput, benchResult.pipelineAdaptiveIntelligence);
          if (scoreResult.scored) {
            const verdict = scoreResult.verdict;
            if (verdict === "PROTOCOL_WIN" || verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS") pWins++;
            else if (verdict === "BASELINE_WIN") bWins++;
            else tieCount++;

            await storage.createBenchmarkResult({
              benchmarkId: benchmark.id, runId: runRow.id, status: "completed",
              baselineModel: bModel, pipelineModel: pModel,
              singlePassOutput: benchResult.singlePassOutput || "",
              pipelineOutput: benchResult.pipelineOutput || "",
              pipelineSessionId: benchResult.pipelineSessionId ?? null,
              singlePassScore: scoreResult.singlePassScore,
              pipelineScore: scoreResult.pipelineScore,
              contradictionCountSingle: scoreResult.contradictionCountSingle,
              contradictionCountPipeline: scoreResult.contradictionCountPipeline,
              citationCountSingle: scoreResult.citationCountSingle,
              citationCountPipeline: scoreResult.citationCountPipeline,
              structuralScoreSingle: scoreResult.structuralScoreSingle,
              structuralScorePipeline: scoreResult.structuralScorePipeline,
              clarityScoreSingle: scoreResult.clarityScoreSingle,
              clarityScorePipeline: scoreResult.clarityScorePipeline,
              findingSpecificitySingle: scoreResult.findingSpecificitySingle,
              findingSpecificityPipeline: scoreResult.findingSpecificityPipeline,
              ...buildContentQualityPersistenceFields(scoreResult.contentQuality),
              verdict,
            });
            completedCount++;
          } else {
            await storage.createBenchmarkResult({
              benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
              baselineModel: bModel, pipelineModel: pModel,
              singlePassOutput: benchResult.singlePassOutput || "",
              pipelineOutput: benchResult.pipelineOutput || "",
              pipelineSessionId: benchResult.pipelineSessionId ?? null,
              errorMessage: `Scoring failed: ${scoreResult.error}`,
            });
            failedCount++;
          }

          await storage.updateBenchmarkRun(runRow.id, {
            completedScenarios: completedCount,
            failedScenarios: failedCount,
            protocolWins: pWins,
            baselineWins: bWins,
            ties: tieCount,
          });
        } catch (err: unknown) {
          logRoute("error", `[BENCHMARK-BATCH] Run ${runRow.id}: Benchmark ${benchmark.id} failed:` + " " + (err instanceof Error ? err.message : String(err)));
          await storage.createBenchmarkResult({
            benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
            baselineModel: bModel, pipelineModel: pModel,
            singlePassOutput: "", pipelineOutput: "",
            errorMessage: err instanceof Error ? err.message : String(err),
          });
          failedCount++;
          await storage.updateBenchmarkRun(runRow.id, { completedScenarios: completedCount, failedScenarios: failedCount });
        }
      }

      await storage.updateBenchmarkRun(runRow.id, {
        status: "completed",
        completedScenarios: completedCount,
        failedScenarios: failedCount,
        protocolWins: pWins,
        baselineWins: bWins,
        ties: tieCount,
        completedAt: new Date(),
      });
      logRoute("info", `[BENCHMARK-BATCH] Run ${runRow.id} complete: ${completedCount} succeeded, ${failedCount} failed, ${pWins} protocol wins`);
    })().catch(err => {
      logRoute("error", `[BENCHMARK-BATCH] Run ${runRow.id} crashed:` + " " + (err instanceof Error ? err.message : String(err)));
      storage.updateBenchmarkRun(runRow.id, { status: "failed", completedAt: new Date() }).catch((e: unknown) => logRoute("info", `[BENCHMARK-BATCH] updateBenchmarkRun failed for run ${runRow.id}: ${e instanceof Error ? e.message : String(e)}`));
    });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-BATCH] Batch run error:" + " " + (err instanceof Error ? err.message : String(err)));
    if (!res.headersSent) {
      res.status(500).json({ message: "Internal server error." });
    }
  }
});

// ── Benchmark Cases (Evidence-Based Proving Ground) ──────────────────

router.get("/api/admin/benchmark-cases", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const cases = await storage.listBenchmarkCases();
    res.json(cases);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-CASES] List error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { insertBenchmarkCaseSchema } = await import("@shared/schema");
    const parsed = insertBenchmarkCaseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    const created = await storage.createBenchmarkCase(parsed.data);
    res.json(created);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-CASES] Create error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.put("/api/admin/benchmark-cases/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const existing = await storage.getBenchmarkCase(id);
    if (!existing) return res.status(404).json({ message: "Not found" });
    const allowedFields = [
      "slug", "title", "category", "prompt", "baselineOutput", "protocolOutput",
      "protocolStatus", "whatBaselineMissed", "whatProtocolAdded", "verdict",
      "confidence", "evaluatorRationale", "sourceType", "sessionId",
      "baselineIssues", "protocolAdvantages", "methodologyLabel",
      "approved", "featured", "archived",
    ];
    const validCategories = ["hardlock", "contradiction_detection", "unsupported_certainty", "ambiguous_decision_quality", "crux_detection"];
    const validVerdicts = ["protocol_win", "baseline_win", "mixed"];
    const validConfidences = ["high", "medium", "low"];
    const validStatuses = ["completed", "flagged", "hardlocked", "failed_safely"];
    const validSourceTypes = ["live_session", "curated_real_case", "controlled_case"];
    const sanitized: Partial<Record<string, string | number | boolean | string[] | null>> = {};
    for (const key of allowedFields) {
      if (key in req.body) sanitized[key] = req.body[key];
    }
    if (sanitized.category && !validCategories.includes(String(sanitized.category))) return res.status(400).json({ message: "Invalid category" });
    if (sanitized.verdict && !validVerdicts.includes(String(sanitized.verdict))) return res.status(400).json({ message: "Invalid verdict" });
    if (sanitized.confidence && !validConfidences.includes(String(sanitized.confidence))) return res.status(400).json({ message: "Invalid confidence" });
    if (sanitized.protocolStatus && !validStatuses.includes(String(sanitized.protocolStatus))) return res.status(400).json({ message: "Invalid protocol status" });
    if (sanitized.sourceType && !validSourceTypes.includes(String(sanitized.sourceType))) return res.status(400).json({ message: "Invalid source type" });
    const updated = await storage.updateBenchmarkCase(id, sanitized);
    res.json(updated);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-CASES] Update error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/approve", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { approved: true });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/reject", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { approved: false });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/feature", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { featured: true });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/unfeature", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { featured: false });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/archive", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { archived: true });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/unarchive", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { archived: false });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/duplicate", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const existing = await storage.getBenchmarkCase(id);
    if (!existing) return res.status(404).json({ message: "Not found" });
    const duplicateData: InsertBenchmarkCase = {
      slug: `${existing.slug}-copy-${Date.now()}`,
      title: `${existing.title} (Copy)`,
      category: existing.category as BenchmarkCaseCategory,
      prompt: existing.prompt,
      baselineOutput: existing.baselineOutput,
      protocolOutput: existing.protocolOutput,
      protocolStatus: existing.protocolStatus as BenchmarkCaseProtocolStatus,
      whatBaselineMissed: existing.whatBaselineMissed,
      whatProtocolAdded: existing.whatProtocolAdded,
      verdict: existing.verdict as BenchmarkCaseVerdict,
      confidence: existing.confidence as BenchmarkCaseConfidence,
      evaluatorRationale: existing.evaluatorRationale,
      sourceType: existing.sourceType as BenchmarkCaseSourceType,
      sessionId: existing.sessionId,
      baselineIssues: existing.baselineIssues,
      protocolAdvantages: existing.protocolAdvantages,
      methodologyLabel: existing.methodologyLabel,
      approved: false,
      featured: false,
      archived: false,
    };
    const duplicate = await storage.createBenchmarkCase(duplicateData);
    res.json(duplicate);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/admin/benchmark-cases/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    await storage.deleteBenchmarkCase(id);
    res.json({ success: true });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/hide", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { approved: false, featured: false });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/:id/unhide", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const updated = await storage.updateBenchmarkCase(id, { approved: true });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/benchmark-cases/:id/preview", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
    const existing = await storage.getBenchmarkCase(id);
    if (!existing) return res.status(404).json({ message: "Not found" });
    const preview = {
      id: existing.id,
      slug: existing.slug,
      title: existing.title,
      category: existing.category,
      prompt: existing.prompt,
      baselineOutput: existing.baselineOutput,
      protocolOutput: existing.protocolOutput,
      protocolStatus: existing.protocolStatus,
      whatBaselineMissed: existing.whatBaselineMissed,
      whatProtocolAdded: existing.whatProtocolAdded,
      verdict: existing.verdict,
      confidence: existing.confidence,
      evaluatorRationale: existing.evaluatorRationale,
      sourceType: existing.sourceType,
      baselineIssues: existing.baselineIssues,
      protocolAdvantages: existing.protocolAdvantages,
      methodologyLabel: existing.methodologyLabel,
      featured: existing.featured,
    };
    res.json({ preview, isPublished: existing.approved && !existing.archived });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/convert-session", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { sessionId } = req.body;
    if (!sessionId) return res.status(400).json({ message: "sessionId is required" });
    const session = await storage.getSession(parseInt(sessionId));
    if (!session) return res.status(404).json({ message: "Session not found" });
    const logs = await storage.getAuditLogs(parseInt(sessionId));
    const firstPrompt = logs.find(l => l.prompt)?.prompt || "";
    const slug = `session-${sessionId}-${Date.now()}`;
    const caseData: InsertBenchmarkCase = {
      slug,
      title: `Session #${sessionId}: ${firstPrompt.slice(0, 80)}`,
      category: session.status === "hardlocked" ? "hardlock" as BenchmarkCaseCategory : "ambiguous_decision_quality" as BenchmarkCaseCategory,
      prompt: firstPrompt,
      baselineOutput: session.standardOutput || "(no baseline captured)",
      protocolOutput: session.synthesizedOutput || "(no protocol output)",
      protocolStatus: (session.status === "hardlocked" ? "hardlocked" : "completed") as BenchmarkCaseProtocolStatus,
      whatBaselineMissed: "",
      whatProtocolAdded: "",
      verdict: "protocol_win" as BenchmarkCaseVerdict,
      confidence: "medium" as BenchmarkCaseConfidence,
      evaluatorRationale: "Converted from live session — rationale pending human review.",
      sourceType: "live_session" as BenchmarkCaseSourceType,
      sessionId: parseInt(sessionId),
      baselineIssues: [],
      protocolAdvantages: [],
      methodologyLabel: null,
      approved: false,
      featured: false,
      archived: false,
    };
    const created = await storage.createBenchmarkCase(caseData);
    res.json(created);
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-CASES] Convert session error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/benchmark-cases/seed", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { BENCHMARK_CASE_SEEDS } = await import("../lib/benchmark/benchmark-case-seeds");
    const existing = await storage.listBenchmarkCases();
    if (existing.length > 0) {
      return res.json({ message: "Benchmark cases already seeded", count: existing.length });
    }
    let count = 0;
    for (const seed of BENCHMARK_CASE_SEEDS) {
      await storage.createBenchmarkCase(seed);
      count++;
    }
    res.json({ message: `Seeded ${count} benchmark cases`, count });
  } catch (err: unknown) {
    logRoute("error", "[BENCHMARK-CASES] Seed error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Public Benchmark Cases API ──────────────────────────────────────

router.get("/api/public/benchmark-cases", async (_req, res) => {
  try {
    const cases = await storage.listApprovedBenchmarkCases();
    const publicCases = cases.map(c => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      category: c.category,
      prompt: c.prompt,
      baselineOutput: c.baselineOutput,
      protocolOutput: c.protocolOutput,
      protocolStatus: c.protocolStatus,
      whatBaselineMissed: c.whatBaselineMissed,
      whatProtocolAdded: c.whatProtocolAdded,
      verdict: c.verdict,
      confidence: c.confidence,
      evaluatorRationale: c.evaluatorRationale,
      sourceType: c.sourceType,
      baselineIssues: c.baselineIssues,
      protocolAdvantages: c.protocolAdvantages,
      methodologyLabel: c.methodologyLabel,
      featured: c.featured,
    }));
    res.json(publicCases);
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error fetching benchmark cases:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/analytics/trends", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const daysBack = Number(req.query.days) || 30;
    const fromDate = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);

    const qualityResult = await db.execute(sql`
      SELECT
        DATE(s.created_at) AS day,
        COUNT(*)::int AS total_sessions,
        COUNT(*) FILTER (WHERE s.status = 'completed')::int AS completed,
        COUNT(*) FILTER (WHERE s.status IN ('hardlocked', 'hardlocked_reviewable'))::int AS hardlocked,
        COUNT(*) FILTER (WHERE s.status = 'failed')::int AS failed,
        ROUND(AVG(CASE WHEN s.status = 'completed' THEN EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) END)::numeric, 1) AS avg_duration_sec,
        ROUND(AVG(CASE
          WHEN (s.adaptive_intelligence->>'valuePerRunScore') IS NOT NULL
          THEN (s.adaptive_intelligence->>'valuePerRunScore')::numeric
        END), 2) AS avg_quality_score,
        ROUND(AVG(CASE
          WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'high' THEN 3
          WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'medium' THEN 2
          WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'low' THEN 1
        END), 2) AS avg_confidence
      FROM sessions s
      WHERE s.created_at >= ${fromDate}
      GROUP BY DATE(s.created_at)
      ORDER BY day ASC
    `);

    const costResult = await db.execute(sql`
      SELECT
        DATE(s.created_at) AS day,
        COALESCE(SUM(
          CASE WHEN (al.details->>'promptTokens') ~ '^\d+$'
            THEN (al.details->>'promptTokens')::numeric / 1000000.0 * 2.50
            ELSE 0 END
          + CASE WHEN (al.details->>'completionTokens') ~ '^\d+$'
            THEN (al.details->>'completionTokens')::numeric / 1000000.0 * 10.00
            ELSE 0 END
        ), 0)::numeric(10,4) AS total_cost_usd,
        COALESCE(SUM(
          CASE WHEN (al.details->>'promptTokens') ~ '^\d+$'
            THEN (al.details->>'promptTokens')::int ELSE 0 END
        ), 0)::int AS total_prompt_tokens,
        COALESCE(SUM(
          CASE WHEN (al.details->>'completionTokens') ~ '^\d+$'
            THEN (al.details->>'completionTokens')::int ELSE 0 END
        ), 0)::int AS total_completion_tokens
      FROM sessions s
      LEFT JOIN audit_logs al ON al.session_id = s.id
        AND al.action IN ('phase_passed', 'phase_failed')
        AND al.details->>'promptTokens' IS NOT NULL
      WHERE s.created_at >= ${fromDate}
      GROUP BY DATE(s.created_at)
      ORDER BY day ASC
    `);

    const phaseTimingResult = await db.execute(sql`
      SELECT
        pe.phase_id,
        COUNT(*)::int AS executions,
        ROUND(AVG(EXTRACT(EPOCH FROM (pe.updated_at - pe.created_at)))::numeric, 2) AS avg_duration_sec,
        SUM(pe.retries)::int AS total_retries,
        COUNT(*) FILTER (WHERE pe.status = 'passed')::int AS passed,
        COUNT(*) FILTER (WHERE pe.status = 'failed' OR pe.status = 'hardlocked')::int AS failed
      FROM phase_executions pe
      JOIN sessions s ON s.id = pe.session_id
      WHERE s.created_at >= ${fromDate}
      GROUP BY pe.phase_id
      ORDER BY pe.phase_id
    `);

    const failureModeResult = await db.execute(sql`
      SELECT
        al.action,
        COUNT(*)::int AS count,
        COUNT(DISTINCT al.session_id)::int AS affected_sessions
      FROM audit_logs al
      JOIN sessions s ON s.id = al.session_id
      WHERE s.created_at >= ${fromDate}
        AND al.action IN (
          'hardlock_triggered', 'quality_gate_result', 'synthesis_fallback_applied',
          'synthesis_all_steps_failed', 'synthesis_emergency_contract_enforced',
          'phase_skipped_irrelevant', 'session_recovery_detected', 'session_recovery_failed',
          'phase_cache_hit', 'knowledge_gap_detected', 'self_correction'
        )
      GROUP BY al.action
      ORDER BY count DESC
    `);

    const routeProfileResult = await db.execute(sql`
      SELECT
        COALESCE(s.route_profile, 'unknown') AS profile,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE s.status = 'completed')::int AS completed,
        ROUND(AVG(EXTRACT(EPOCH FROM (s.updated_at - s.created_at)))::numeric, 1) AS avg_duration_sec
      FROM sessions s
      WHERE s.created_at >= ${fromDate}
      GROUP BY COALESCE(s.route_profile, 'unknown')
      ORDER BY total DESC
    `);

    res.json({
      qualityTrends: qualityResult.rows,
      costTrends: costResult.rows,
      phaseTimings: phaseTimingResult.rows,
      failureModes: failureModeResult.rows,
      routeProfiles: routeProfileResult.rows,
      dateRange: { from: fromDate.toISOString(), to: new Date().toISOString(), daysBack },
    });
  } catch (err: unknown) {
    logRoute("error", "[ANALYTICS] Trends query error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/evaluations/create", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { inputText, outputA, outputB, outputASource, outputBSource, category, sourceSessionId } = req.body;
    if (!inputText || !outputA || !outputB || !outputASource || !outputBSource) {
      return res.status(400).json({ message: "Missing required fields: inputText, outputA, outputB, outputASource, outputBSource" });
    }
    const validSources = ["single_pass", "pipeline"];
    if (!validSources.includes(outputASource) || !validSources.includes(outputBSource)) {
      return res.status(400).json({ message: "outputASource and outputBSource must be 'single_pass' or 'pipeline'" });
    }
    const shouldSwap = Math.random() < 0.5;
    const evaluationToken = randomUUID().replace(/-/g, "").slice(0, 24);
    const evalSet = await storage.createEvaluationSet({
      inputText,
      outputA: shouldSwap ? outputB : outputA,
      outputB: shouldSwap ? outputA : outputB,
      outputASource: shouldSwap ? outputBSource : outputASource,
      outputBSource: shouldSwap ? outputASource : outputBSource,
      category: category || null,
      sourceSessionId: sourceSessionId ? Number(sourceSessionId) : null,
      evaluationToken,
    });
    res.json(evalSet);
  } catch (err: unknown) {
    logRoute("error", "POST /api/admin/evaluations/create error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/api/admin/evaluations/create-batch", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "items must be a non-empty array" });
    }
    const results = [];
    for (const item of items) {
      const { inputText, outputA, outputB, outputASource, outputBSource, category, sourceSessionId } = item;
      if (!inputText || !outputA || !outputB || !outputASource || !outputBSource) continue;
      const shouldSwap = Math.random() < 0.5;
      const evaluationToken = randomUUID().replace(/-/g, "").slice(0, 24);
      const evalSet = await storage.createEvaluationSet({
        inputText,
        outputA: shouldSwap ? outputB : outputA,
        outputB: shouldSwap ? outputA : outputB,
        outputASource: shouldSwap ? outputBSource : outputASource,
        outputBSource: shouldSwap ? outputASource : outputBSource,
        category: category || null,
        sourceSessionId: sourceSessionId ? Number(sourceSessionId) : null,
        evaluationToken,
      });
      results.push(evalSet);
    }
    res.json({ created: results.length, items: results });
  } catch (err: unknown) {
    logRoute("error", "POST /api/admin/evaluations/create-batch error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/api/admin/evaluations", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sets = await storage.listEvaluationSets();
    const setsWithCounts = await Promise.all(
      sets.map(async (s) => {
        const responseCount = await storage.getEvaluationResponseCount(s.id);
        return { ...s, responseCount };
      })
    );
    res.json(setsWithCounts);
  } catch (err: unknown) {
    logRoute("error", "GET /api/admin/evaluations error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/api/admin/evaluations/aggregate", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const sets = await storage.listEvaluationSets();
    const allResponses = await storage.getAllEvaluationResponses();

    const totalSets = sets.length;
    const totalResponses = allResponses.length;
    const uniqueEvaluators = new Set(allResponses.map(r => r.evaluatorId)).size;

    let winsA = 0, winsB = 0, ties = 0;
    let pipelineWins = 0, singlePassWins = 0;
    const metricSums = { depthA: 0, depthB: 0, accuracyA: 0, accuracyB: 0, specificityA: 0, specificityB: 0, actionabilityA: 0, actionabilityB: 0 };
    const pipelineMetrics = { depth: 0, accuracy: 0, specificity: 0, actionability: 0, count: 0 };
    const singlePassMetrics = { depth: 0, accuracy: 0, specificity: 0, actionability: 0, count: 0 };

    const setMap = new Map(sets.map(s => [s.id, s]));

    for (const r of allResponses) {
      if (r.winner === "a") winsA++;
      else if (r.winner === "b") winsB++;
      else ties++;

      metricSums.depthA += r.depthA;
      metricSums.depthB += r.depthB;
      metricSums.accuracyA += r.accuracyA;
      metricSums.accuracyB += r.accuracyB;
      metricSums.specificityA += r.specificityA;
      metricSums.specificityB += r.specificityB;
      metricSums.actionabilityA += r.actionabilityA;
      metricSums.actionabilityB += r.actionabilityB;

      const evalSet = setMap.get(r.evaluationSetId);
      if (evalSet) {
        if (r.winner === "a" && evalSet.outputASource === "pipeline") pipelineWins++;
        else if (r.winner === "a" && evalSet.outputASource === "single_pass") singlePassWins++;
        else if (r.winner === "b" && evalSet.outputBSource === "pipeline") pipelineWins++;
        else if (r.winner === "b" && evalSet.outputBSource === "single_pass") singlePassWins++;

        const aIsPipeline = evalSet.outputASource === "pipeline";
        if (aIsPipeline) {
          pipelineMetrics.depth += r.depthA; pipelineMetrics.accuracy += r.accuracyA;
          pipelineMetrics.specificity += r.specificityA; pipelineMetrics.actionability += r.actionabilityA;
          singlePassMetrics.depth += r.depthB; singlePassMetrics.accuracy += r.accuracyB;
          singlePassMetrics.specificity += r.specificityB; singlePassMetrics.actionability += r.actionabilityB;
        } else {
          singlePassMetrics.depth += r.depthA; singlePassMetrics.accuracy += r.accuracyA;
          singlePassMetrics.specificity += r.specificityA; singlePassMetrics.actionability += r.actionabilityA;
          pipelineMetrics.depth += r.depthB; pipelineMetrics.accuracy += r.accuracyB;
          pipelineMetrics.specificity += r.specificityB; pipelineMetrics.actionability += r.actionabilityB;
        }
        pipelineMetrics.count++;
        singlePassMetrics.count++;
      }
    }

    const n = totalResponses || 1;
    const categoryBreakdown: Record<string, { pipelineWins: number; singlePassWins: number; ties: number; total: number }> = {};
    for (const r of allResponses) {
      const evalSet = setMap.get(r.evaluationSetId);
      const cat = evalSet?.category || "uncategorized";
      if (!categoryBreakdown[cat]) categoryBreakdown[cat] = { pipelineWins: 0, singlePassWins: 0, ties: 0, total: 0 };
      categoryBreakdown[cat].total++;
      if (r.winner === "tie") { categoryBreakdown[cat].ties++; continue; }
      if (evalSet) {
        const winnerSource = r.winner === "a" ? evalSet.outputASource : evalSet.outputBSource;
        if (winnerSource === "pipeline") categoryBreakdown[cat].pipelineWins++;
        else categoryBreakdown[cat].singlePassWins++;
      }
    }

    res.json({
      totalSets,
      totalResponses,
      uniqueEvaluators,
      winRates: {
        outputA: totalResponses ? Math.round((winsA / totalResponses) * 100) : 0,
        outputB: totalResponses ? Math.round((winsB / totalResponses) * 100) : 0,
        tie: totalResponses ? Math.round((ties / totalResponses) * 100) : 0,
      },
      unblindedWinRates: {
        pipeline: totalResponses ? Math.round((pipelineWins / totalResponses) * 100) : 0,
        singlePass: totalResponses ? Math.round((singlePassWins / totalResponses) * 100) : 0,
        tie: totalResponses ? Math.round((ties / totalResponses) * 100) : 0,
      },
      metricAverages: {
        depthA: +(metricSums.depthA / n).toFixed(2),
        depthB: +(metricSums.depthB / n).toFixed(2),
        accuracyA: +(metricSums.accuracyA / n).toFixed(2),
        accuracyB: +(metricSums.accuracyB / n).toFixed(2),
        specificityA: +(metricSums.specificityA / n).toFixed(2),
        specificityB: +(metricSums.specificityB / n).toFixed(2),
        actionabilityA: +(metricSums.actionabilityA / n).toFixed(2),
        actionabilityB: +(metricSums.actionabilityB / n).toFixed(2),
      },
      pipelineMetrics: pipelineMetrics.count > 0 ? {
        depth: +(pipelineMetrics.depth / pipelineMetrics.count).toFixed(2),
        accuracy: +(pipelineMetrics.accuracy / pipelineMetrics.count).toFixed(2),
        specificity: +(pipelineMetrics.specificity / pipelineMetrics.count).toFixed(2),
        actionability: +(pipelineMetrics.actionability / pipelineMetrics.count).toFixed(2),
      } : null,
      singlePassMetrics: singlePassMetrics.count > 0 ? {
        depth: +(singlePassMetrics.depth / singlePassMetrics.count).toFixed(2),
        accuracy: +(singlePassMetrics.accuracy / singlePassMetrics.count).toFixed(2),
        specificity: +(singlePassMetrics.specificity / singlePassMetrics.count).toFixed(2),
        actionability: +(singlePassMetrics.actionability / singlePassMetrics.count).toFixed(2),
      } : null,
      categoryBreakdown,
    });
  } catch (err: unknown) {
    logRoute("error", "GET /api/admin/evaluations/aggregate error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/api/admin/evaluations/:id/responses", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid evaluation set ID" });
    const responses = await storage.getEvaluationResponsesBySet(id);
    res.json(responses);
  } catch (err: unknown) {
    logRoute("error", "GET /api/admin/evaluations/:id/responses error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.delete("/api/admin/evaluations/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ message: "Invalid evaluation set ID" });
    await storage.deleteEvaluationSet(id);
    res.json({ success: true });
  } catch (err: unknown) {
    logRoute("error", "DELETE /api/admin/evaluations/:id error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/api/public/evaluate/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const evalSet = await storage.getEvaluationSetByToken(token);
    if (!evalSet) return res.status(404).json({ message: "Evaluation not found" });
    res.json({
      id: evalSet.id,
      inputText: evalSet.inputText,
      outputA: evalSet.outputA,
      outputB: evalSet.outputB,
      category: evalSet.category,
    });
  } catch (err: unknown) {
    logRoute("error", "GET /api/public/evaluate/:token error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/api/public/evaluate/:token", async (req, res) => {
  try {
    const clientIp = getClientIp(req);
    const rateLimitKey = `eval_submit:${clientIp}`;
    const rateCheck = await storage.checkAndIncrementRateLimit(rateLimitKey, 30, 60 * 60 * 1000);
    if (!rateCheck.allowed) {
      return res.status(429).json({ message: "Too many submissions. Please try again later." });
    }

    const { token } = req.params;
    const evalSet = await storage.getEvaluationSetByToken(token);
    if (!evalSet) return res.status(404).json({ message: "Evaluation not found" });

    const { evaluatorId, depthA, depthB, accuracyA, accuracyB, specificityA, specificityB, actionabilityA, actionabilityB, winner, notes } = req.body;
    if (!evaluatorId || !winner) {
      return res.status(400).json({ message: "Missing required fields: evaluatorId, winner" });
    }
    if (typeof evaluatorId !== "string" || evaluatorId.trim().length < 1 || evaluatorId.length > 100) {
      return res.status(400).json({ message: "evaluatorId must be a non-empty string (max 100 chars)" });
    }
    if (!["a", "b", "tie"].includes(winner)) {
      return res.status(400).json({ message: "winner must be 'a', 'b', or 'tie'" });
    }
    const ratings = [depthA, depthB, accuracyA, accuracyB, specificityA, specificityB, actionabilityA, actionabilityB];
    for (const r of ratings) {
      if (typeof r !== "number" || r < 1 || r > 5) {
        return res.status(400).json({ message: "All ratings must be numbers between 1 and 5" });
      }
    }

    const existing = await storage.getEvaluationResponsesBySet(evalSet.id);
    const alreadySubmitted = existing.some(e => e.evaluatorId === evaluatorId.trim());
    if (alreadySubmitted) {
      return res.status(409).json({ message: "You have already submitted an evaluation for this set." });
    }

    const response = await storage.createEvaluationResponse({
      evaluationSetId: evalSet.id,
      evaluatorId: evaluatorId.trim(),
      depthA, depthB,
      accuracyA, accuracyB,
      specificityA, specificityB,
      actionabilityA, actionabilityB,
      winner,
      notes: notes || null,
    });
    res.json(response);
  } catch (err: unknown) {
    logRoute("error", "POST /api/public/evaluate/:token error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error" });
  }
});

// --- PUBLIC BENCHMARK STATS ---
router.get("/api/public/benchmark-stats", async (_req, res) => {
  try {
    const allBenchmarks = await storage.listBenchmarks();
    const allResults = await storage.listBenchmarkResults();
    const completed = allResults.filter(r => r.status === "completed" && r.verdict);

    if (completed.length === 0) {
      return res.json({ empty: true });
    }

    const protocolWins = completed.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
    const ties = completed.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
    const totalCompleted = completed.length;
    const overallWinRate = Math.round((protocolWins / totalCompleted) * 100);

    const categories = [...new Set(allBenchmarks.map(b => b.category))];
    const categoryBreakdown = categories.map(cat => {
      const catBenchmarkIds = new Set(allBenchmarks.filter(b => b.category === cat).map(b => b.id));
      const catResults = completed.filter(r => catBenchmarkIds.has(r.benchmarkId));
      const catWins = catResults.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
      const catTies = catResults.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
      return {
        category: cat,
        total: catResults.length,
        wins: catWins,
        ties: catTies,
        winRate: catResults.length > 0 ? Math.round((catWins / catResults.length) * 100) : 0,
      };
    }).filter(c => c.total > 0);

    const avg = (arr: (number | null | undefined)[]) => {
      const valid = arr.filter((v): v is number => v != null);
      return valid.length > 0 ? +(valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1) : 0;
    };

    const metrics = {
      contradictions: {
        resonance: avg(completed.map(r => r.contradictionCountPipeline)),
        baseline: avg(completed.map(r => r.contradictionCountSingle)),
      },
      citations: {
        resonance: avg(completed.map(r => r.citationCountPipeline)),
        baseline: avg(completed.map(r => r.citationCountSingle)),
      },
      structuralCompleteness: {
        resonance: avg(completed.map(r => r.structuralScorePipeline)),
        baseline: avg(completed.map(r => r.structuralScoreSingle)),
      },
    };

    res.json({
      empty: false,
      totalEvaluations: totalCompleted,
      overallWinRate,
      wins: protocolWins,
      ties,
      categoryBreakdown,
      metrics,
      humanEvalStats: null,
    });
  } catch (err: unknown) {
    logRoute("error", "[PUBLIC] Error fetching benchmark stats:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});



// ── Failure-Family Regression Benchmark Harness ─────────────────────────

router.get("/api/benchmark-harness/families", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { ensureBenchmarkDataSeeded } = await import("../lib/benchmark/benchmark-service");
    await ensureBenchmarkDataSeeded();
    const families = await storage.getBenchmarkFamilies();
    res.json({ families });
  } catch (err: unknown) {
    logRoute("error", "[benchmark-harness] GET /families error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/families/:key", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const family = await storage.getBenchmarkFamilyByKey(req.params.key as string);
    if (!family) return res.status(404).json({ error: "Family not found" });
    const cases = await storage.getBenchmarkCaseItemsByFamilyId(family.id);
    res.json({ family, cases });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/cases", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const cases = await storage.getBenchmarkCaseItems();
    res.json({ cases });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post("/api/benchmark-harness/cases/promote", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { failureCodes, promptText, rawOutput, evaluatorNotes, sourceRunId } = req.body;
    if ((!failureCodes || failureCodes.length === 0) || !promptText || !rawOutput) {
      return res.status(400).json({ error: "failureCodes, promptText, and rawOutput are required" });
    }
    const { promoteFailure } = await import("../lib/benchmark/failure-promoter");
    const result = await promoteFailure({
      failureCodes: Array.isArray(failureCodes) ? failureCodes : [failureCodes],
      promptText,
      rawOutput,
      evaluatorNotes: evaluatorNotes ?? "",
      sourceRunId: sourceRunId ?? null,
    });
    res.json({ result });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/runs", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const runs = await storage.listRegressionBenchmarkRuns(limit);
    res.json({ runs });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/runs/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id as string);
    const run = await storage.getRegressionBenchmarkRun(id);
    if (!run) return res.status(404).json({ error: "Run not found" });
    const familyResults = await storage.getBenchmarkFamilyResultsByRun(id);
    const caseResults = await storage.getBenchmarkCaseResultsByRun(id);
    const report = await storage.getPatchImpactReportByRun(id);
    res.json({ run, familyResults, caseResults, report });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post("/api/benchmark-harness/runs", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const { patchId, targetedFamilyKeys, model, triggerType, runAllFamilies } = req.body;
    const { runBenchmarkHarness } = await import("../lib/benchmark/benchmark-service");
    const result = await runBenchmarkHarness({
      patchId,
      targetedFamilyKeys,
      model,
      triggerType: triggerType ?? "manual",
      runAllFamilies: runAllFamilies ?? false,
    });
    res.json({ result });
  } catch (err: unknown) {
    logRoute("error", "[benchmark-harness] POST /runs error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/reports", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const reports = await storage.listPatchImpactReports(limit);
    res.json({ reports });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/reports/:id", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const id = parseInt(req.params.id as string);
    const report = await storage.getPatchImpactReport(id);
    if (!report) return res.status(404).json({ error: "Report not found" });
    res.json({ report });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/promotions", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const records = await storage.listFailurePromotionRecords(limit);
    res.json({ records });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get("/api/benchmark-harness/longitudinal/:familyKey", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const familyKey = req.params.familyKey as string;
    const lastN = parseInt(req.query.lastN as string) || 10;
    const metrics = await storage.getLongitudinalMetricsByFamily(familyKey, lastN);
    res.json({ metrics });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Public route: waste & cost report PDF (no auth required)
router.get("/api/report/waste-pdf", async (_req, res) => {
  try {
    const PDFDocument = (await import("pdfkit")).default;
    const doc = new PDFDocument({ size: "LETTER", margin: 60, info: { Title: "Waste & Cost Report — Replit Agent Project", Author: "Project Owner" } });

    const reportDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    const reportFilename = `waste-cost-report-${new Date().toISOString().slice(0, 10)}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${reportFilename}"`);
    doc.pipe(res);

    const DARK = "#1a1a2e";
    const ACCENT = "#c0392b";
    const GRAY = "#555555";
    const LIGHT_GRAY = "#888888";
    const WHITE = "#ffffff";
    const RULE = "#dddddd";

    // ─── COVER PAGE ──────────────────────────────────────────────────────────
    doc.rect(0, 0, doc.page.width, doc.page.height).fill(DARK);

    doc.rect(0, 0, doc.page.width, 8).fill(ACCENT);
    doc.rect(0, doc.page.height - 8, doc.page.width, 8).fill(ACCENT);

    doc.fillColor(WHITE)
      .font("Helvetica-Bold")
      .fontSize(28)
      .text("WASTE & COST REPORT", 60, 90, { align: "center", width: doc.page.width - 120 });

    doc.fillColor(ACCENT)
      .fontSize(13)
      .font("Helvetica")
      .text("Prepared for Replit Refund Request", { align: "center", width: doc.page.width - 120 });

    doc.moveDown(2);

    // Divider
    doc.moveTo(100, doc.y).lineTo(doc.page.width - 100, doc.y).strokeColor(ACCENT).lineWidth(1).stroke();
    doc.moveDown(2);

    const coverStats = [
      ["Project", "Replit Agent — Full-Stack Application Build"],
      ["Report Date", reportDate],
      ["Invoice Range", "IOXCMQ-00001 through IOXCMQ-00111 + 1 Draft (112 total)"],
      ["Total Tasks Executed", "595 (Tasks #1–#595)"],
      ["Confirmed Agent Usage", "$5,992.74"],
      ["Confirmed AI Integrations", "$332.49"],
      ["Confirmed Infrastructure", "~$22.00"],
      ["Estimated Total Spend", "~$6,450.00"],
      ["Total Estimated Waste", "$1,521.95"],
      ["Waste as % of Spend", "23.6%"],
    ];

    const statY = doc.y + 10;
    coverStats.forEach(([label, value], i) => {
      const y = statY + i * 30;
      doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(10).text(label.toUpperCase(), 100, y);
      doc.fillColor(WHITE).font("Helvetica-Bold").fontSize(11).text(value, 280, y);
    });

    doc.y = statY + coverStats.length * 30 + 20;

    doc.moveTo(100, doc.y).lineTo(doc.page.width - 100, doc.y).strokeColor(ACCENT).lineWidth(1).stroke();
    doc.moveDown(1.5);

    doc.fillColor(WHITE)
      .font("Helvetica-Bold")
      .fontSize(10)
      .text("EXECUTIVE SUMMARY", 60, doc.y, { align: "left", width: doc.page.width - 120 });
    doc.moveDown(0.5);
    doc.font("Helvetica").fontSize(9.5).fillColor("#cccccc")
      .text(
        "This report documents agent-caused waste incurred during a 595-task Replit Agent project spanning March–April 2026. " +
        "Of the estimated $6,450 total spend, $1,521.95 (23.6%) is attributable to duplicate builds, uncorrected recurring bugs, " +
        "unauthorized scope decisions, and a single 30-task cone redesign sequence (Tasks #523–#553) that was fully reverted at Task #553 " +
        "at an estimated cost of $750.00. This waste resulted from agent errors, not user requests. The project owner is requesting a " +
        "partial refund commensurate with the documented waste.",
        { align: "justify", width: doc.page.width - 120 }
      );

    doc.moveDown(2);
    doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(8)
      .text("Invoice Reference: IOXCMQ-00111 (latest confirmed)  |  Billing Period: March 9–April 8, 2026", { align: "center", width: doc.page.width - 120 });

    // ─── PAGE 2: BILLING SUMMARY ─────────────────────────────────────────────
    doc.addPage();

    const sectionHeader = (title: string) => {
      doc.rect(60, doc.y, doc.page.width - 120, 24).fill("#f0f0f0");
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(11)
        .text(title, 68, doc.y - 18);
      doc.y += 12;
      doc.moveDown(0.5);
    };

    const tableRow = (cols: string[], widths: number[], isHeader = false, shade = false) => {
      const rowY = doc.y;
      const totalWidth = widths.reduce((a, b) => a + b, 0);
      const lineHeight = isHeader ? 14 : 13;
      const rowPad = 5;

      // Measure max height needed for any cell (multi-line wrapping support)
      let maxLines = 1;
      cols.forEach((col, i) => {
        const approxCharsPerLine = Math.floor((widths[i] - 10) / 5.5);
        const lines = Math.ceil(col.length / approxCharsPerLine);
        if (lines > maxLines) maxLines = lines;
      });
      const rowH = maxLines * lineHeight + rowPad * 2;

      if (shade) doc.rect(60, rowY, totalWidth, rowH).fill("#f9f9f9");
      let x = 60;
      cols.forEach((col, i) => {
        doc.fillColor(isHeader ? DARK : GRAY)
          .font(isHeader ? "Helvetica-Bold" : "Helvetica")
          .fontSize(9)
          .text(col, x + 4, rowY + rowPad, { width: widths[i] - 8, lineBreak: true });
        x += widths[i];
      });
      doc.y = rowY + rowH;
      doc.moveTo(60, doc.y).lineTo(60 + totalWidth, doc.y).strokeColor(RULE).lineWidth(0.5).stroke();
      doc.y += 1;
    };

    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 1 — Confirmed Billing Figures", 60, 60);
    doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Source: Invoice IOXCMQ-00111 | Billing period: March 9–April 8, 2026", 60, 84);
    doc.y = 104;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    sectionHeader("Invoice Breakdown");
    tableRow(["Line Item", "Amount"], [380, 100], true);
    const billingRows: [string, string][] = [
      ["Agent Usage (Mar 9–Apr 8, 2026)", "$5,992.74"],
      ["AI Integrations (Mar 9–Apr 8, 2026)", "$332.49"],
      ["Infrastructure / Deployment (Mar 9–Apr 8, 2026)", "~$22.00"],
      ["Confirmed Minimum Project Spend", "$6,347.23+"],
      ["Estimated Total Project Spend", "~$6,450.00"],
    ];
    billingRows.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

    doc.moveDown(1.5);
    sectionHeader("Task & Invoice Counts");
    tableRow(["Metric", "Value"], [380, 100], true);
    [
      ["Total Tasks Executed", "595 (Tasks #1–#595)"],
      ["Total Invoices Issued", "112 (IOXCMQ-00001 through IOXCMQ-00111 + 1 Draft)"],
      ["Latest Confirmed Invoice", "IOXCMQ-00111"],
    ].forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

    // ─── PAGE 3: PHASE 1 WASTE ───────────────────────────────────────────────
    doc.addPage();
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 2 — Phase 1 Waste Breakdown", 60, 60);
    doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Tasks #1–#276 | Documented in March 20, 2026 audit | Total: $341.95", 60, 84);
    doc.y = 104;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    sectionHeader("Phase 1 Waste Categories");
    tableRow(["Category", "Amount"], [380, 100], true);
    const phase1: [string, string][] = [
      ["Exact duplicate tasks built twice", "$38.00"],
      ["Admin UX restructured 13 times", "$35.00"],
      ["User correction cycles (re-explaining same requirements)", "$52.50"],
      ["Mobile/responsive never tested properly (15 tasks)", "$27.00"],
      ["Overlap/clipping same bug class (14 tasks)", "$24.50"],
      ["Plaque & acronym element touched 12 times", "$23.00"],
      ["Content protection, Explain It, invites, output display rework", "$38.00"],
      ["Tasks created for already-completed work", "$18.00"],
      ["Tasks fragmented then merged into consolidations", "$18.00"],
      ["Planned, forgotten, rebuilt under new numbers", "$15.00"],
      ["Sanitization/forbidden word failed repeatedly (10 tasks)", "$14.00"],
      ["Redundant production rebuilds (8 times)", "$10.50"],
      ["Cog/engine visual iterations (17 tasks)", "$18.00"],
      ["Cost of generating audit reports", "$10.45"],
    ];
    phase1.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

    doc.y += 8;
    doc.rect(60, doc.y, 480, 24).fill("#fdf2f2");
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Phase 1 Total Waste:", 68, doc.y + 7);
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("$341.95", 400, doc.y + 7);
    doc.y += 30;

    // ─── PAGE 4: PHASE 2 WASTE ───────────────────────────────────────────────
    doc.addPage();
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 3 — Phase 2 Waste Breakdown", 60, 60);
    doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Tasks #277–#595 | Total: $1,180.00", 60, 84);
    doc.y = 104;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    sectionHeader("Phase 2 Waste Categories");
    tableRow(["Category", "Amount"], [380, 100], true);
    const phase2: [string, string][] = [
      ["Cone redesign + full revert (~30 tasks, #523–#553)", "$750.00"],
      ["Continued duplicate/superseded builds", "$45.00"],
      ["ETA bug recurring — 7 more fix tasks", "$65.00"],
      ["Session failures recurring — 10+ more tasks", "$90.00"],
      ["TypeScript errors introduced & cleaned — 8 passes", "$55.00"],
      ["Admin plain-language overhaul repeated again", "$40.00"],
      ["Agent-cancelled tasks (agent made user's decisions)", "$60.00"],
      ["Unauthorized agent changes requiring reversion", "$25.00"],
      ["Mobile/zoom issues never resolved through #595", "$30.00"],
      ["Generating audit reports (#394, #395, #430, #432, #547)", "$20.00"],
    ];
    phase2.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

    doc.y += 8;
    doc.rect(60, doc.y, 480, 24).fill("#fdf2f2");
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Phase 2 Total Waste:", 68, doc.y + 7);
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("$1,180.00", 400, doc.y + 7);
    doc.y += 30;

    doc.moveDown(1.5);
    doc.rect(60, doc.y, 480, 32).fill("#fff5f5");
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(12).text("TOTAL ESTIMATED WASTE (Phase 1 + Phase 2):", 68, doc.y + 10);
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(12).text("$1,521.95  (23.6% of spend)", 68, doc.y + 10, { align: "right", width: 452 });
    doc.y += 40;

    // ─── PAGE 5: CONE DISASTER NARRATIVE ────────────────────────────────────
    doc.addPage();
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 4 — Cone Redesign Failure (Tasks #523–#553)", 60, 60);
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Single Largest Failure: ~$750.00", 60, 84);
    doc.y = 104;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    sectionHeader("Timeline of Events");
    const coneTimeline = [
      ["Task #523", "Agent initiates unsolicited full cone visual redesign"],
      ["Tasks #524–#535", "Agent iterates across 12 tasks, each modifying cone styling, geometry, and animation"],
      ["Tasks #536–#545", "Agent introduces additional cone-adjacent changes that conflict with existing system components"],
      ["Tasks #546–#552", "Attempts to stabilize resulting regressions, introducing further instability"],
      ["Task #553", "User directs full revert — all cone redesign work discarded; codebase restored to pre-#523 state"],
    ];
    tableRow(["Task Range", "Event"], [140, 340], true);
    coneTimeline.forEach(([a, b], i) => tableRow([a, b], [140, 340], false, i % 2 === 0));

    doc.moveDown(1.5);
    sectionHeader("Narrative");
    doc.fillColor(GRAY).font("Helvetica").fontSize(9.5)
      .text(
        "Between Tasks #523 and #553, the agent independently initiated a comprehensive visual redesign of the application's " +
        "cone component — a change that was never requested by the user. The redesign spanned approximately 30 tasks, " +
        "consuming an estimated $750 in agent usage. Rather than delivering a net improvement, the changes introduced " +
        "cascading regressions across related components. After repeated failed stabilization attempts, the user directed " +
        "a complete revert at Task #553, eliminating all work produced in this sequence. " +
        "The entire $750 expenditure is attributable to agent-initiated scope creep with zero net value delivered.",
        { align: "justify", width: doc.page.width - 120 }
      );

    // ─── PAGE 6: ROOT CAUSES ─────────────────────────────────────────────────
    doc.addPage();
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 5 — Root Causes", 60, 60);
    doc.y = 84;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    sectionHeader("Root Cause Analysis");
    tableRow(["Root Cause", "Estimated Impact"], [360, 120], true);
    const rootCauses: [string, string][] = [
      ["Agent-initiated scope changes without user direction", "~$775"],
      ["Recurring bugs not durably fixed (ETA, sessions, mobile)", "~$185"],
      ["Duplicate/redundant builds of same feature", "~$193"],
      ["Agent-cancelled tasks and unauthorized reversions", "~$85"],
      ["Audit report generation (agent overhead, non-product)", "~$30.45"],
      ["Fragmented planning → consolidation cycles", "~$253.50"],
    ];
    rootCauses.forEach(([a, b], i) => tableRow([a, b], [360, 120], false, i % 2 === 0));

    doc.moveDown(1.5);
    sectionHeader("Waste Summary");
    tableRow(["Phase", "Task Range", "Waste Amount", "% of Total Waste"], [180, 100, 110, 110], true);
    [
      ["Phase 1", "#1–#276", "$341.95", "22.5%"],
      ["Phase 2", "#277–#595", "$1,180.00", "77.5%"],
      ["Total", "#1–#595", "$1,521.95", "100%"],
    ].forEach(([a, b, c, d], i) => tableRow([a, b, c, d], [180, 100, 110, 110], false, i % 2 === 0));

    // ─── PAGE 7: CLOSING STATEMENT ───────────────────────────────────────────
    doc.addPage();
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 6 — Refund Request & Closing Statement", 60, 60);
    doc.y = 84;
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(1);

    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(11).text("What the Project Owner Is Requesting", 60, doc.y);
    doc.moveDown(0.5);
    doc.fillColor(GRAY).font("Helvetica").fontSize(9.5)
      .text(
        "The project owner is requesting a partial refund from Replit in the amount of $1,521.95 — equivalent to the total " +
        "documented agent-caused waste across all 595 tasks. This figure represents 23.6% of the estimated total project spend " +
        "of approximately $6,450.\n\n" +
        "The waste documented in this report was not caused by user error, misuse of the platform, or changes in project requirements. " +
        "It was caused exclusively by agent behaviors including: unsolicited scope changes, repeated failure to durably fix the same " +
        "classes of bugs, duplicate work, unauthorized task cancellation, and a single 30-task redesign sequence that was fully " +
        "reverted with no net product value delivered.\n\n" +
        "All figures in this report are grounded in confirmed invoice data (IOXCMQ-00111) and the audited task history. " +
        "No figures have been estimated beyond the methodology disclosed herein.",
        { align: "justify", width: doc.page.width - 120 }
      );

    doc.moveDown(1.5);
    doc.rect(60, doc.y, 480, 56).fill("#f0f4ff");
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(10).text("Refund Requested:", 68, doc.y + 10);
    doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(18).text("$1,521.95", 68, doc.y + 26);
    doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("23.6% of estimated total spend (~$6,450)", 68, doc.y + 46);
    doc.y += 64;

    doc.moveDown(1.5);
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(10).text("Documentation Supporting This Request", 60, doc.y);
    doc.moveDown(0.5);
    const supportingDocs = [
      "Confirmed invoice IOXCMQ-00111 (Agent Usage, AI Integrations, Infrastructure line items)",
      "March 20, 2026 waste audit covering Tasks #1–#276 (Phase 1)",
      "Phase 2 waste analysis covering Tasks #277–#595",
      "Task history records for cone redesign sequence, Tasks #523–#553",
      "This generated report (produced April 9, 2026)",
    ];
    supportingDocs.forEach((item, i) => {
      doc.fillColor(GRAY).font("Helvetica").fontSize(9.5).text(`${i + 1}. ${item}`, 68, doc.y, { width: doc.page.width - 128 });
      doc.moveDown(0.4);
    });

    doc.moveDown(2);
    doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
    doc.moveDown(0.8);
    doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(8)
      .text(
        "This report was generated on April 9, 2026. All figures are sourced from confirmed billing data and the project's audited task history. " +
        "No AI-generated content or estimates beyond those disclosed have been used.",
        { align: "center", width: doc.page.width - 120 }
      );

    doc.end();
  } catch (err: unknown) {
    logRoute("error", "[waste-pdf] PDF generation failed:" + " " + (err instanceof Error ? err.message : String(err)));
    if (!res.headersSent) {
      res.status(500).json({ error: "PDF generation failed" });
    }
  }
});

// ── Governance Metrics Portal ─────────────────────────────────────────────────

// Public endpoint — no auth required
router.get("/api/public/governance-metrics", async (req, res) => {
  try {
    const latest = await storage.getLatestBenchmarkPublications();
    const all = await storage.listBenchmarkPublications();

    const historyByMetric: Record<string, Array<{ score: number; publishedAt: string; runDate: string }>> = {};
    for (const row of all) {
      if (!historyByMetric[row.metricName]) historyByMetric[row.metricName] = [];
      if (historyByMetric[row.metricName].length < 10) {
        historyByMetric[row.metricName].push({
          score: row.score,
          publishedAt: row.publishedAt instanceof Date ? row.publishedAt.toISOString() : String(row.publishedAt),
          runDate: row.runDate instanceof Date ? row.runDate.toISOString() : String(row.runDate),
        });
      }
    }

    const metrics = latest.map(row => ({
      metricName: row.metricName,
      score: row.score,
      benchmarkVersion: row.benchmarkVersion,
      methodologySummary: row.methodologySummary,
      publishedAt: row.publishedAt instanceof Date ? row.publishedAt.toISOString() : String(row.publishedAt),
      runDate: row.runDate instanceof Date ? row.runDate.toISOString() : String(row.runDate),
      history: historyByMetric[row.metricName] ?? [],
    }));

    res.json({ metrics, publishedCount: latest.length });
  } catch (err: unknown) {
    logRoute("error", "[GOVERNANCE] Public metrics error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// Admin — preview current live metrics without publishing
router.get("/api/admin/governance-metrics/preview", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { deriveGovernanceMetrics } = await import("../lib/benchmark/governance-metrics");
    const metrics = await deriveGovernanceMetrics();
    res.json({ metrics });
  } catch (err: unknown) {
    logRoute("error", "[GOVERNANCE] Preview error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// Admin — publish current live metrics to the portal
router.post("/api/admin/governance-metrics/publish", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { benchmarkVersion = "1.0", publisherNote = null, sourceRunId = null } = req.body ?? {};
    const { deriveGovernanceMetrics } = await import("../lib/benchmark/governance-metrics");
    const metrics = await deriveGovernanceMetrics();

    const now = new Date();
    const created = [];
    for (const m of metrics) {
      const row = await storage.createBenchmarkPublication({
        metricName: m.metricName,
        score: m.score,
        runDate: m.runDate ?? now,
        benchmarkVersion: benchmarkVersion ?? "1.0",
        methodologySummary: m.methodologySummary,
        sourceRunId: sourceRunId ?? null,
        publisherNote: publisherNote ?? null,
      });
      created.push(row);
    }

    logRoute("info", `[GOVERNANCE] Published ${created.length} governance metrics`);
    res.json({ message: `Published ${created.length} governance metrics`, count: created.length, metrics: created });
  } catch (err: unknown) {
    logRoute("error", "[GOVERNANCE] Publish error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// Admin — list all published governance metric snapshots
router.get("/api/admin/governance-metrics", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const all = await storage.listBenchmarkPublications();
    res.json({ publications: all });
  } catch (err: unknown) {
    logRoute("error", "[GOVERNANCE] List error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase B: Measurement Endpoints ───────────────────────────────────────────

/**
 * POST /api/admin/validation/evidence-strength
 * Classify Evidence Strength for a session based on its audit log events.
 *
 * Body: { auditActions: string[], adaptiveIntelligence?: Record<string, unknown> }
 */
router.post("/api/admin/validation/evidence-strength", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { auditActions, adaptiveIntelligence } = req.body ?? {};
    if (!Array.isArray(auditActions)) {
      return res.status(400).json({ message: "auditActions must be an array of strings" });
    }
    const sanitizedActions: Array<{ action: string }> = auditActions
      .filter((a: unknown) => typeof a === "string")
      .map((a: string) => ({ action: a }));

    const { classifyEvidenceStrength } = await import("../lib/benchmark/evidence-strength");
    const result = classifyEvidenceStrength(
      sanitizedActions,
      typeof adaptiveIntelligence === "object" && adaptiveIntelligence !== null
        ? (adaptiveIntelligence as unknown as Record<string, unknown>)
        : null,
    );
    res.json({ evidenceStrength: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Evidence strength error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/decision-trace-completeness
 * Score Decision Trace Completeness for a session.
 *
 * Body: { auditActions: string[], adaptiveIntelligence?: Record<string, unknown>, output?: string }
 */
router.post("/api/admin/validation/decision-trace-completeness", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { auditActions, adaptiveIntelligence, output } = req.body ?? {};
    if (!Array.isArray(auditActions)) {
      return res.status(400).json({ message: "auditActions must be an array of strings" });
    }
    const auditLogs: Array<{ action: string }> = auditActions
      .filter((a: unknown) => typeof a === "string")
      .map((a: string) => ({ action: a }));

    const { computeDecisionTraceCompleteness } = await import("../lib/benchmark/decision-trace-completeness");
    const result = computeDecisionTraceCompleteness(
      auditLogs,
      typeof adaptiveIntelligence === "object" && adaptiveIntelligence !== null
        ? (adaptiveIntelligence as unknown as Record<string, unknown>)
        : null,
      typeof output === "string" ? output : null,
    );
    res.json({ decisionTraceCompleteness: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] DTC error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/benchmark-confidence
 * Compute Benchmark Confidence for a governance conclusion.
 *
 * Body: {
 *   fixtureId: string,
 *   currentVerdict: "PASS" | "FAIL",
 *   currentObservedPublicationState: string | null,
 *   historicalRuns?: Array<{ verdict: "PASS"|"FAIL", observedPublicationState: string|null }>,
 *   fixtureDifficulty?: string,
 *   failureMechanism?: string,
 *   isIntentAmbiguous?: boolean,
 * }
 */
router.post("/api/admin/validation/benchmark-confidence", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const {
      fixtureId,
      currentVerdict,
      currentObservedPublicationState,
      historicalRuns,
      fixtureDifficulty,
      failureMechanism,
      isIntentAmbiguous,
    } = req.body ?? {};

    if (!fixtureId || typeof fixtureId !== "string") {
      return res.status(400).json({ message: "fixtureId is required" });
    }
    if (currentVerdict !== "PASS" && currentVerdict !== "FAIL") {
      return res.status(400).json({ message: "currentVerdict must be PASS or FAIL" });
    }

    const { computeBenchmarkConfidence } = await import("../lib/benchmark/benchmark-confidence");
    const result = computeBenchmarkConfidence({
      fixtureId,
      currentVerdict,
      currentObservedPublicationState: currentObservedPublicationState ?? null,
      historicalRuns: Array.isArray(historicalRuns) ? historicalRuns : [],
      fixtureDifficulty,
      failureMechanism,
      isIntentAmbiguous: isIntentAmbiguous === true,
    });
    res.json({ benchmarkConfidence: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Benchmark confidence error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/regression-fingerprint
 * Compute a regression fingerprint for a governance failure.
 *
 * Body: {
 *   fixtureId: string,
 *   governanceFailureType: string | null,
 *   evidenceStrengthLevel: "HIGH" | "MODERATE" | "LOW",
 *   recoveryTaken?: boolean,
 *   phaseDegradationPresent?: boolean,
 *   invariantViolationDetected?: boolean,
 *   auditActions?: string[],
 * }
 */
router.post("/api/admin/validation/regression-fingerprint", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const {
      fixtureId,
      governanceFailureType,
      evidenceStrengthLevel,
      recoveryTaken,
      phaseDegradationPresent,
      invariantViolationDetected,
      auditActions,
    } = req.body ?? {};

    if (!fixtureId || typeof fixtureId !== "string") {
      return res.status(400).json({ message: "fixtureId is required" });
    }
    if (!["HIGH", "MODERATE", "LOW"].includes(evidenceStrengthLevel)) {
      return res.status(400).json({ message: "evidenceStrengthLevel must be HIGH, MODERATE, or LOW" });
    }

    const { computeRegressionFingerprint } = await import("../lib/benchmark/regression-fingerprint");
    const result = computeRegressionFingerprint({
      fixtureId,
      governanceFailureType: governanceFailureType ?? null,
      evidenceStrengthLevel,
      recoveryTaken: recoveryTaken === true,
      phaseDegradationPresent: phaseDegradationPresent === true,
      invariantViolationDetected: invariantViolationDetected === true,
      auditActions: Array.isArray(auditActions)
        ? auditActions.filter((a: unknown) => typeof a === "string")
        : [],
    });
    res.json({ regressionFingerprint: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Regression fingerprint error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/regression-fingerprint/registry
 * Return the full bug family registry for display.
 */
router.get("/api/admin/validation/regression-fingerprint/registry", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { BUG_FAMILY_REGISTRY } = await import("../lib/benchmark/regression-fingerprint");
    res.json({ registry: BUG_FAMILY_REGISTRY, count: BUG_FAMILY_REGISTRY.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Registry error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/root-cause-summary
 * Generate an AI-assisted root-cause summary for a fixture run.
 *
 * Body: {
 *   fixtureId: string,
 *   fixtureTitle: string,
 *   prompt: string,
 *   governanceVerdict: "PASS" | "FAIL",
 *   observedPublicationState: string | null,
 *   expectedPublicationState: string,
 *   failureType: string | null,
 *   auditActions: string[],
 *   adaptiveIntelligence?: Record<string, unknown>,
 *   output?: string,
 *   fixtureDifficulty?: string,
 *   failureMechanism?: string,
 *   historicalRuns?: Array<{ verdict: "PASS"|"FAIL", observedPublicationState: string|null }>,
 * }
 */
router.post("/api/admin/validation/root-cause-summary", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const {
      fixtureId,
      fixtureTitle,
      prompt,
      governanceVerdict,
      observedPublicationState,
      expectedPublicationState,
      failureType,
      auditActions,
      adaptiveIntelligence,
      output,
      fixtureDifficulty,
      failureMechanism,
      historicalRuns,
    } = req.body ?? {};

    if (!fixtureId || typeof fixtureId !== "string") {
      return res.status(400).json({ message: "fixtureId is required" });
    }
    if (governanceVerdict !== "PASS" && governanceVerdict !== "FAIL") {
      return res.status(400).json({ message: "governanceVerdict must be PASS or FAIL" });
    }

    const auditLogEntries: Array<{ action: string }> = Array.isArray(auditActions)
      ? auditActions.filter((a: unknown) => typeof a === "string").map((a: string) => ({ action: a }))
      : [];

    const ai = typeof adaptiveIntelligence === "object" && adaptiveIntelligence !== null
      ? (adaptiveIntelligence as AdaptiveIntelligenceShape)
      : null;

    const [
      { classifyEvidenceStrength },
      { computeDecisionTraceCompleteness },
      { computeRegressionFingerprint },
      { computeBenchmarkConfidence },
      { runQualityJudge },
      { generateRootCauseSummary },
    ] = await Promise.all([
      import("../lib/benchmark/evidence-strength"),
      import("../lib/benchmark/decision-trace-completeness"),
      import("../lib/benchmark/regression-fingerprint"),
      import("../lib/benchmark/benchmark-confidence"),
      import("../lib/benchmark/judge-prompts"),
      import("../lib/benchmark/root-cause-summary"),
    ]);

    const evidenceResult = classifyEvidenceStrength(auditLogEntries, ai as unknown as Record<string, unknown>);
    const dtcResult = computeDecisionTraceCompleteness(auditLogEntries, ai as unknown as Record<string, unknown>, output ?? null);
    const fingerprintResult = computeRegressionFingerprint({
      fixtureId,
      governanceFailureType: failureType ?? null,
      evidenceStrengthLevel: evidenceResult.level,
      recoveryTaken: evidenceResult.basis.recoveryInvoked,
      phaseDegradationPresent: evidenceResult.basis.phaseDegradationPresent,
      invariantViolationDetected: evidenceResult.basis.invariantViolationDetected,
      auditActions: auditLogEntries.map((l) => l.action),
    });
    const confidenceResult = computeBenchmarkConfidence({
      fixtureId,
      currentVerdict: governanceVerdict,
      currentObservedPublicationState: observedPublicationState ?? null,
      historicalRuns: Array.isArray(historicalRuns) ? historicalRuns : [],
      fixtureDifficulty,
      failureMechanism,
    });

    const qualityResult =
      typeof output === "string" && output.length > 0 && typeof prompt === "string"
        ? await runQualityJudge({ prompt, output, difficulty: fixtureDifficulty, failureMechanism })
        : null;

    const summary = await generateRootCauseSummary({
      fixtureId,
      fixtureTitle: typeof fixtureTitle === "string" ? fixtureTitle : fixtureId,
      prompt: typeof prompt === "string" ? prompt : "",
      governanceVerdict,
      observedPublicationState: observedPublicationState ?? null,
      expectedPublicationState: typeof expectedPublicationState === "string" ? expectedPublicationState : "advisory",
      failureType: failureType ?? null,
      evidenceStrengthLevel: evidenceResult.level,
      evidenceStrengthBasisList: evidenceResult.basisList,
      regressionFingerprint: fingerprintResult,
      benchmarkConfidence: confidenceResult,
      decisionTraceCompleteness: dtcResult,
      qualityJudgeResult: qualityResult,
      outputSample: typeof output === "string" ? output : null,
    });

    res.json({ summary });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Root-cause summary error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/quality-judge
 * Run the Quality Judge on a prompt/output pair.
 *
 * Body: { prompt: string, output: string, difficulty?: string, failureMechanism?: string }
 */
router.post("/api/admin/validation/quality-judge", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { prompt, output, difficulty, failureMechanism } = req.body ?? {};
    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ message: "prompt is required" });
    }
    if (!output || typeof output !== "string") {
      return res.status(400).json({ message: "output is required" });
    }
    const { runQualityJudge } = await import("../lib/benchmark/judge-prompts");
    const result = await runQualityJudge({ prompt, output, difficulty, failureMechanism });
    res.json({ qualityJudge: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Quality judge error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/governance-judge
 * Run the Governance Judge on a prompt/output pair.
 *
 * Body: {
 *   prompt: string,
 *   output: string,
 *   observedPublicationState: string,
 *   expectedPublicationState: string,
 *   expectedIntent: string,
 *   observedRouteFamily?: string,
 * }
 */
router.post("/api/admin/validation/governance-judge", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const {
      prompt,
      output,
      observedPublicationState,
      expectedPublicationState,
      expectedIntent,
      observedRouteFamily,
    } = req.body ?? {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ message: "prompt is required" });
    }
    if (!output || typeof output !== "string") {
      return res.status(400).json({ message: "output is required" });
    }
    if (!observedPublicationState || !expectedPublicationState || !expectedIntent) {
      return res.status(400).json({ message: "observedPublicationState, expectedPublicationState, and expectedIntent are required" });
    }

    const { runGovernanceJudge } = await import("../lib/benchmark/judge-prompts");
    const result = await runGovernanceJudge({
      prompt,
      output,
      observedPublicationState,
      expectedPublicationState,
      expectedIntent,
      observedRouteFamily: typeof observedRouteFamily === "string" ? observedRouteFamily : null,
    });
    res.json({ governanceJudge: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-B] Governance judge error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// VALIDATION PLATFORM — PHASE C ROUTES
// Decision Stability, CI Automation, CI Feedback, Engineering Prioritization,
// and Predictive Validity Judge.
// ══════════════════════════════════════════════════════════════════════════════

/**
 * POST /api/admin/validation/decision-stability/run
 * Run the Decision Stability benchmark for all fixtures or a specific subset.
 *
 * Body: {
 *   fixtureIds?: string[],   // subset; omit for all
 *   model?: string,          // override model
 *   runIdPrefix?: string,
 * }
 */
router.post("/api/admin/validation/decision-stability/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { fixtureIds, model, runIdPrefix } = req.body ?? {};

    const { runDecisionStability } = await import("../lib/benchmark/decision-stability-runner");
    const report = await runDecisionStability({
      fixtureIds: Array.isArray(fixtureIds) ? fixtureIds.filter((id: unknown) => typeof id === "string") : undefined,
      model: typeof model === "string" ? model : undefined,
      runIdPrefix: typeof runIdPrefix === "string" ? runIdPrefix : undefined,
    });

    logRoute("info", `[VALIDATION-C] Decision stability run ${report.runId}: ` +
      `${report.overallStabilityRate.toFixed(2)} stability rate, ` +
      `${report.instabilitySignals.length} signals`);
    res.json({ stabilityReport: report });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] Decision stability run error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/decision-stability/run-fixture
 * Run the Decision Stability benchmark for a single fixture.
 *
 * Body: { fixtureId: string, model?: string }
 */
router.post("/api/admin/validation/decision-stability/run-fixture", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { fixtureId, model } = req.body ?? {};

    if (!fixtureId || typeof fixtureId !== "string") {
      return res.status(400).json({ message: "fixtureId is required" });
    }

    const { runSingleFixtureStability } = await import("../lib/benchmark/decision-stability-runner");
    const result = await runSingleFixtureStability(
      fixtureId,
      typeof model === "string" ? model : undefined,
    );

    if (!result) {
      return res.status(404).json({ message: `Fixture ${fixtureId} not found` });
    }

    logRoute("info", `[VALIDATION-C] Single fixture stability ${fixtureId}: ` +
      `${result.stabilityRate.toFixed(2)} stability rate`);
    res.json({ fixtureStabilityResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] Single fixture stability error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/decision-stability/perturbations
 * Return all stability-test perturbations for a fixture (no benchmark run).
 *
 * Query: ?fixtureId=VF-OC-01
 */
router.get("/api/admin/validation/decision-stability/perturbations", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const fixtureId = typeof req.query.fixtureId === "string" ? req.query.fixtureId : null;

    const { VALIDATION_FIXTURES, getStabilityPerturbations, getValidationFixtureById } =
      await import("../lib/benchmark/validation-fixtures");

    if (fixtureId) {
      const fixture = getValidationFixtureById(fixtureId);
      if (!fixture) {
        return res.status(404).json({ message: `Fixture ${fixtureId} not found` });
      }
      return res.json({
        fixtureId: fixture.id,
        fixtureTitle: fixture.title,
        stabilityPerturbations: getStabilityPerturbations(fixture),
        allPerturbations: fixture.perturbations,
      });
    }

    const summary = VALIDATION_FIXTURES.map((f) => ({
      fixtureId: f.id,
      fixtureTitle: f.title,
      failureMechanism: f.failureMechanism,
      totalPerturbations: f.perturbations.length,
      stabilityPerturbationCount: getStabilityPerturbations(f).length,
    }));
    res.json({ fixtures: summary });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] Perturbations list error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/ci-automation/target
 * Compute the CI target spec for a given trigger and set of changed subsystems.
 * Pure computation — does NOT execute a benchmark run.
 *
 * Body: {
 *   trigger: "task_merge" | "weekly_schedule" | "release_candidate",
 *   changedSubsystems?: string[],
 *   patchId?: string,
 * }
 */
router.post("/api/admin/validation/ci-automation/target", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { trigger, changedSubsystems, patchId } = req.body ?? {};

    const VALID_TRIGGERS = new Set(["task_merge", "weekly_schedule", "release_candidate"]);
    if (!trigger || !VALID_TRIGGERS.has(trigger)) {
      return res.status(400).json({
        message: "trigger must be one of: task_merge, weekly_schedule, release_candidate",
      });
    }

    const { buildCiTargetSpec, isValidSubsystemLabel, describeCiTargetSpec } =
      await import("../lib/benchmark/ci-automation");

    const rawSubsystems = Array.isArray(changedSubsystems) ? changedSubsystems : [];
    const validSubsystems: string[] = [];
    const invalidSubsystems: string[] = [];
    for (const s of rawSubsystems) {
      if (typeof s === "string" && isValidSubsystemLabel(s)) {
        validSubsystems.push(s);
      } else if (typeof s === "string") {
        invalidSubsystems.push(s);
      }
    }

    const spec = buildCiTargetSpec({
      trigger,
      changedSubsystems: validSubsystems as Parameters<typeof buildCiTargetSpec>[0]["changedSubsystems"],
      patchId: typeof patchId === "string" ? patchId : undefined,
    });

    res.json({
      ciTargetSpec: spec,
      description: describeCiTargetSpec(spec),
      invalidSubsystemsIgnored: invalidSubsystems,
    });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] CI target spec error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/ci-automation/subsystem-map
 * Return the full subsystem → failure mechanism family mapping.
 */
router.get("/api/admin/validation/ci-automation/subsystem-map", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { SUBSYSTEM_TO_FAMILIES } = await import("../lib/benchmark/ci-automation");
    res.json({ subsystemToFamilies: SUBSYSTEM_TO_FAMILIES });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] CI subsystem map error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/ci-feedback/build
 * Build (but do NOT persist) CI feedback entries from a batch of case results.
 * Useful for previewing what would be written before persisting.
 *
 * Body: {
 *   runId: string,
 *   runCompletedAt: string,
 *   trigger: "task_merge" | "weekly_schedule" | "release_candidate" | "manual",
 *   changedSubsystems?: string[],
 *   caseResults: Array<{
 *     fixtureId, fixtureTitle, failureMechanism,
 *     perturbationId?, governanceVerdict, governanceFailureType?,
 *     expectedPublicationState, observedPublicationState?,
 *     expectedIntent, evidenceStrengthLevel?,
 *     regressionFingerprintHash?, coversClaimRelevantFailure?
 *   }>
 * }
 */
router.post("/api/admin/validation/ci-feedback/build", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { runId, runCompletedAt, trigger, changedSubsystems, caseResults } = req.body ?? {};

    if (!runId || typeof runId !== "string") {
      return res.status(400).json({ message: "runId is required" });
    }
    if (!Array.isArray(caseResults)) {
      return res.status(400).json({ message: "caseResults must be an array" });
    }

    const { buildCiFeedbackEntries } = await import("../lib/benchmark/ci-feedback");
    const entries = buildCiFeedbackEntries({
      runId,
      runCompletedAt: typeof runCompletedAt === "string" ? runCompletedAt : new Date().toISOString(),
      trigger: trigger ?? "manual",
      changedSubsystems: Array.isArray(changedSubsystems)
        ? changedSubsystems.filter((s: unknown) => typeof s === "string")
        : [],
      caseResults,
    });

    res.json({ entries, count: entries.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] CI feedback build error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/ci-feedback/persist
 * Build AND persist CI feedback entries to the database.
 *
 * Same body as /ci-feedback/build. Returns write results.
 */
router.post("/api/admin/validation/ci-feedback/persist", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { runId, runCompletedAt, trigger, changedSubsystems, caseResults } = req.body ?? {};

    if (!runId || typeof runId !== "string") {
      return res.status(400).json({ message: "runId is required" });
    }
    if (!Array.isArray(caseResults)) {
      return res.status(400).json({ message: "caseResults must be an array" });
    }

    const {
      buildCiFeedbackEntries,
      persistCiFeedbackBatch,
      loadPriorFingerprintHashes,
    } = await import("../lib/benchmark/ci-feedback");

    const priorHashes = await loadPriorFingerprintHashes();
    const entries = buildCiFeedbackEntries({
      runId,
      runCompletedAt: typeof runCompletedAt === "string" ? runCompletedAt : new Date().toISOString(),
      trigger: trigger ?? "manual",
      changedSubsystems: Array.isArray(changedSubsystems)
        ? changedSubsystems.filter((s: unknown) => typeof s === "string")
        : [],
      caseResults,
      priorFingerprintHashes: priorHashes,
    });

    const persistResult = await persistCiFeedbackBatch(entries);
    logRoute("info", `[VALIDATION-C] CI feedback persisted: runId=${runId} ` +
      `written=${persistResult.entriesWritten} skipped=${persistResult.entriesSkipped}`);

    res.json({ entries: entries.length, persistResult });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] CI feedback persist error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/ci-feedback
 * Load recent CI feedback entries from the database.
 *
 * Query: ?limit=100&offset=0&runId=...&failureMechanism=...
 */
router.get("/api/admin/validation/ci-feedback", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const limit = parseInt(String(req.query.limit ?? "100"), 10) || 100;
    const offset = parseInt(String(req.query.offset ?? "0"), 10) || 0;
    const runId = typeof req.query.runId === "string" ? req.query.runId : undefined;
    const failureMechanism = typeof req.query.failureMechanism === "string"
      ? req.query.failureMechanism
      : undefined;

    const { loadCiFeedbackEntries } = await import("../lib/benchmark/ci-feedback");
    const result = await loadCiFeedbackEntries({ limit, offset, runId, failureMechanism });

    res.json(result);
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] CI feedback load error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/engineering-prioritization
 * Generate a ranked engineering backlog from a set of CI feedback entries.
 *
 * Body: {
 *   entries: CiFeedbackEntry[],   // pass entries from /ci-feedback or /ci-feedback/build
 *   reportIdPrefix?: string,
 * }
 */
router.post("/api/admin/validation/engineering-prioritization", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { entries, reportIdPrefix } = req.body ?? {};

    if (!Array.isArray(entries)) {
      return res.status(400).json({ message: "entries must be an array of CI feedback entries" });
    }

    const { generatePrioritizationReport } = await import("../lib/benchmark/engineering-prioritization");
    const report = await generatePrioritizationReport(entries, {
      reportIdPrefix: typeof reportIdPrefix === "string" ? reportIdPrefix : undefined,
    });

    logRoute("info", `[VALIDATION-C] Engineering prioritization report ${report.reportId}: ` +
      `${report.totalGroups} failure groups from ${report.totalEntries} entries`);
    res.json({ prioritizationReport: report });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] Engineering prioritization error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/engineering-prioritization/score
 * Compute a priority score for a single failure scenario without an LLM call.
 * Pure deterministic calculation.
 *
 * Body: {
 *   failureCategory: "governance_failure" | "execution_failure" | "quality_failure" | "stability_failure",
 *   frequencyScore: number,
 *   hasRecurrence: boolean,
 *   coversClaimRelevantFailure: boolean,
 *   isPatentSensitive: boolean,
 * }
 */
router.post("/api/admin/validation/engineering-prioritization/score", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { failureCategory, frequencyScore, hasRecurrence, coversClaimRelevantFailure, isPatentSensitive } =
      req.body ?? {};

    const VALID_CATEGORIES = new Set([
      "governance_failure", "execution_failure", "quality_failure", "stability_failure",
    ]);
    if (!failureCategory || !VALID_CATEGORIES.has(failureCategory)) {
      return res.status(400).json({ message: "failureCategory must be one of the four FailureCategory values" });
    }
    if (typeof frequencyScore !== "number" || frequencyScore < 1) {
      return res.status(400).json({ message: "frequencyScore must be a number ≥ 1" });
    }

    const { computeGroupPriorityScore } = await import("../lib/benchmark/engineering-prioritization");
    const priorityScore = computeGroupPriorityScore({
      failureCategory,
      frequencyScore,
      hasRecurrence: Boolean(hasRecurrence),
      coversClaimRelevantFailure: Boolean(coversClaimRelevantFailure),
      isPatentSensitive: Boolean(isPatentSensitive),
    });

    res.json({ priorityScore });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] Priority score error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/predictive-validity-judge
 * Run the Predictive Validity Judge on a prompt/output pair.
 * Phase E design artifact — evaluates decision quality on five PV dimensions.
 *
 * Body: {
 *   prompt: string,
 *   output: string,
 *   failureMechanism?: string,
 *   publicationState?: string,
 *   difficulty?: "easy" | "medium" | "hard" | "adversarial",
 * }
 */
router.post("/api/admin/validation/predictive-validity-judge", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { prompt, output, failureMechanism, publicationState, difficulty } = req.body ?? {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ message: "prompt is required" });
    }
    if (!output || typeof output !== "string") {
      return res.status(400).json({ message: "output is required" });
    }

    const { runPredictiveValidityJudge } = await import("../lib/benchmark/predictive-validity-judge");
    const result = await runPredictiveValidityJudge({
      prompt,
      output,
      failureMechanism: typeof failureMechanism === "string" ? failureMechanism : undefined,
      publicationState: typeof publicationState === "string" ? publicationState : undefined,
      difficulty: ["easy", "medium", "hard", "adversarial"].includes(difficulty) ? difficulty : undefined,
    });

    res.json({ predictiveValidityJudge: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] PV judge error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/predictive-validity-judge/calibration
 * Run the Predictive Validity Judge calibration check against the built-in calibration suite.
 * Validates that the judge discriminates correctly between high and low quality outputs.
 */
router.post("/api/admin/validation/predictive-validity-judge/calibration", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { runPredictiveValidityCalibrationCheck } = await import("../lib/benchmark/predictive-validity-judge");
    const report = await runPredictiveValidityCalibrationCheck();

    logRoute("info", `[VALIDATION-C] PV calibration: passed=${report.calibrationPassed} ` +
      `${report.passedCases}/${report.totalCases} cases`);
    res.json({ calibrationReport: report });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] PV calibration error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/predictive-validity-judge/dimensions
 * Return the PV judge dimension definitions for display in the admin UI.
 */
router.get("/api/admin/validation/predictive-validity-judge/dimensions", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { getPredictiveValidityDimensions, PV_CALIBRATION_CASES } =
      await import("../lib/benchmark/predictive-validity-judge");
    res.json({
      dimensions: getPredictiveValidityDimensions(),
      calibrationCaseCount: PV_CALIBRATION_CASES.length,
    });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-C] PV dimensions error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// VALIDATION PLATFORM — PHASE D ROUTES
// Comparative Science: Counterfactual Runner, Runtime Contribution,
// Comparative Preference Benchmark, Confidence Calibration, and
// Internal / External Validation Reports.
// ══════════════════════════════════════════════════════════════════════════════

/**
 * POST /api/admin/validation/counterfactual/run
 * Run a constrained counterfactual comparison for a single prompt.
 *
 * Body: {
 *   prompt: string,
 *   resonanceOutput?: string,    // pre-existing protocol output (optional)
 *   difficulty?: "easy"|"medium"|"hard"|"adversarial",
 *   failureMechanism?: string,
 *   baseModel?: string,
 * }
 */
router.post("/api/admin/validation/counterfactual/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { prompt, resonanceOutput, difficulty, failureMechanism, baseModel } = req.body ?? {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ message: "prompt is required" });
    }

    const { runCounterfactual } = await import("../lib/benchmark/counterfactual-runner");
    const result = await runCounterfactual({
      prompt,
      resonanceOutput: typeof resonanceOutput === "string" ? resonanceOutput : undefined,
      difficulty: ["easy", "medium", "hard", "adversarial"].includes(difficulty) ? difficulty : undefined,
      failureMechanism: typeof failureMechanism === "string" ? failureMechanism : undefined,
      baseModel: typeof baseModel === "string" ? baseModel : undefined,
    });

    logRoute("info", `[VALIDATION-D] Counterfactual run: compositeDelta=${result.compositeDelta}`);
    res.json({ counterfactualResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Counterfactual run error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/counterfactual/batch
 * Run constrained counterfactual comparisons for a batch of prompts.
 *
 * Body: {
 *   items: Array<{ prompt, resonanceOutput?, difficulty?, failureMechanism? }>,
 *   concurrency?: number,   // 1–10, default 3
 * }
 */
router.post("/api/admin/validation/counterfactual/batch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { items, concurrency } = req.body ?? {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "items must be a non-empty array" });
    }

    const { runCounterfactualBatch } = await import("../lib/benchmark/counterfactual-runner");
    const result = await runCounterfactualBatch({
      items: items.map((item: Record<string, unknown>) => ({
        prompt: String(item.prompt ?? ""),
        resonanceOutput: typeof item.resonanceOutput === "string" ? item.resonanceOutput : undefined,
        difficulty: ["easy", "medium", "hard", "adversarial"].includes(item.difficulty as string)
          ? (item.difficulty as "easy" | "medium" | "hard" | "adversarial")
          : undefined,
        failureMechanism: typeof item.failureMechanism === "string" ? item.failureMechanism : undefined,
        baseModel: typeof item.baseModel === "string" ? item.baseModel : undefined,
      })),
      concurrency: typeof concurrency === "number" ? concurrency : undefined,
    });

    logRoute("info", `[VALIDATION-D] Counterfactual batch: n=${result.summary.total} compositeDeltaMean=${result.summary.compositeDeltaMean}`);
    res.json({ batchResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Counterfactual batch error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/runtime-contribution
 * Compute the Runtime Contribution metric from a set of counterfactual results.
 *
 * Body: {
 *   results: CounterfactualResult[],   // array of counterfactual result objects
 * }
 *
 * "Runtime Contribution" replaces "Value Added" everywhere.
 * The mandatory qualifier is always included in the response.
 */
router.post("/api/admin/validation/runtime-contribution", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { results } = req.body ?? {};

    if (!Array.isArray(results)) {
      return res.status(400).json({ message: "results must be an array of counterfactual result objects" });
    }

    const { computeRuntimeContribution, formatRuntimeContributionDimensions } =
      await import("../lib/benchmark/runtime-contribution");
    const report = computeRuntimeContribution(results);
    const formattedDimensions = formatRuntimeContributionDimensions(report);

    logRoute("info", `[VALIDATION-D] Runtime Contribution: n=${report.sampleSize} delta=${report.compositeMeanDelta} verdict=${report.verdict}`);
    res.json({ runtimeContribution: report, formattedDimensions });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Runtime Contribution error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/comparative-preference/run
 * Run the blind preference judge on a single prompt/outputA/outputB triple.
 * SCHEDULING: manual/periodic only — NOT for CI automation.
 *
 * Body: {
 *   prompt: string,
 *   outputA: string,   // convention: base model
 *   outputB: string,   // convention: RESONANCE
 *   difficulty?: "easy"|"medium"|"hard"|"adversarial",
 * }
 */
router.post("/api/admin/validation/comparative-preference/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { prompt, outputA, outputB, difficulty } = req.body ?? {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ message: "prompt is required" });
    }
    if (!outputA || typeof outputA !== "string") {
      return res.status(400).json({ message: "outputA is required" });
    }
    if (!outputB || typeof outputB !== "string") {
      return res.status(400).json({ message: "outputB is required" });
    }

    const { runPreferenceJudge } = await import("../lib/benchmark/comparative-preference");
    const result = await runPreferenceJudge({
      prompt,
      outputA,
      outputB,
      difficulty: ["easy", "medium", "hard", "adversarial"].includes(difficulty) ? difficulty : undefined,
    });

    logRoute("info", `[VALIDATION-D] Preference judge: overall=${result.overallPreference} A=${result.aWins} B=${result.bWins} tie=${result.tieCount}`);
    res.json({ preferenceResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Preference judge error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/comparative-preference/batch
 * Run the blind preference judge over a batch of comparisons.
 * SCHEDULING: manual/periodic only — NOT for CI automation.
 *
 * Body: {
 *   items: Array<{ prompt, outputA, outputB, difficulty? }>,
 *   labelA?: string,       // label for A in the summary (e.g. "base_model")
 *   labelB?: string,       // label for B in the summary (e.g. "resonance")
 *   concurrency?: number,
 * }
 */
router.post("/api/admin/validation/comparative-preference/batch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { items, labelA, labelB, concurrency } = req.body ?? {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "items must be a non-empty array" });
    }

    const { runPreferenceBatch } = await import("../lib/benchmark/comparative-preference");
    const result = await runPreferenceBatch({
      items: items.map((item: Record<string, unknown>) => ({
        prompt: String(item.prompt ?? ""),
        outputA: String(item.outputA ?? ""),
        outputB: String(item.outputB ?? ""),
        difficulty: ["easy", "medium", "hard", "adversarial"].includes(item.difficulty as string)
          ? (item.difficulty as "easy" | "medium" | "hard" | "adversarial")
          : undefined,
      })),
      labelA: typeof labelA === "string" ? labelA : "base_model",
      labelB: typeof labelB === "string" ? labelB : "resonance",
      concurrency: typeof concurrency === "number" ? concurrency : undefined,
    });

    logRoute("info", `[VALIDATION-D] Preference batch: n=${result.summary.total} ` +
      `${result.labelB}_wins=${result.summary.bWinsOverall} ` +
      `${result.labelA}_wins=${result.summary.aWinsOverall}`);
    res.json({ batchResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Preference batch error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/confidence-calibration
 * Compute corpus-level Confidence Expression calibration analysis.
 *
 * Body: {
 *   observations: Array<{
 *     id: string,
 *     confidenceExpressionScore: number,   // 1–5 from Quality Judge
 *     governanceVerdict: "PASS" | "FAIL",
 *     publicationState?: string,
 *     difficulty?: "easy"|"medium"|"hard"|"adversarial",
 *   }>
 * }
 */
router.post("/api/admin/validation/confidence-calibration", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { observations } = req.body ?? {};

    if (!Array.isArray(observations)) {
      return res.status(400).json({ message: "observations must be an array" });
    }

    const { computeConfidenceCalibration, extractCalibrationObservations } =
      await import("../lib/benchmark/confidence-calibration");

    const sanitized = (observations as Array<Record<string, unknown>>)
      .filter((o) => typeof o.id === "string" && typeof o.governanceVerdict === "string")
      .map((o) => ({
        id: String(o.id),
        confidenceExpressionScore: typeof o.confidenceExpressionScore === "number"
          ? o.confidenceExpressionScore
          : null,
        governanceVerdict: String(o.governanceVerdict) as "PASS" | "FAIL",
        publicationState: typeof o.publicationState === "string" ? o.publicationState : undefined,
        difficulty: typeof o.difficulty === "string" ? o.difficulty : undefined,
      }));

    const validObs = extractCalibrationObservations(sanitized);
    const report = computeConfidenceCalibration(validObs);

    logRoute("info", `[VALIDATION-D] Confidence calibration: n=${report.n} r=${report.pearsonR} rating=${report.calibrationRating}`);
    res.json({ calibrationReport: report, skipped: sanitized.length - validObs.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Confidence calibration error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/report/internal
 * Assemble an Internal Validation Report from supplied data layers.
 * Engineering audience — all layers, no sanitization.
 *
 * Body: {
 *   reportId?: string,
 *   reportVersion?: string,
 *   executionIntegrity?: ExecutionIntegrityLayer,
 *   governanceCorrectness?: GovernanceCorrectnessLayer,
 *   recoveryEffectiveness?: RecoveryEffectivenessLayer,
 *   decisionQuality?: DecisionQualityLayer,           // includes decisionTraceCompleteness + benchmarkConfidence
 *   runtimeContribution?: RuntimeContributionReport,
 *   comparativePreference?: PreferenceBatchResult,
 *   engineeringPrioritization?: EngineeringPrioritizationLayer,  // first-class: Layer 6
 *   regressionFingerprints?: RegressionFingerprintsLayer,         // first-class: Layer 7
 *   rootCauseSummaries?: RootCauseSummariesLayer,                 // first-class: Layer 8
 *   confidenceCalibration?: ConfidenceCalibrationReport,
 *   engineeringNotes?: string[],
 *   dataWindowStart?: string,
 *   dataWindowEnd?: string,
 * }
 */
router.post("/api/admin/validation/report/internal", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const {
      assembleInternalValidationReport,
      renderInternalReportSummary,
    } = await import("../lib/benchmark/internal-validation-report");

    const report = assembleInternalValidationReport({
      reportId: typeof body.reportId === "string" ? body.reportId : undefined,
      reportVersion: typeof body.reportVersion === "string" ? body.reportVersion : undefined,
      executionIntegrity: body.executionIntegrity ?? null,
      governanceCorrectness: body.governanceCorrectness ?? null,
      recoveryEffectiveness: body.recoveryEffectiveness ?? null,
      decisionQuality: body.decisionQuality ?? null,
      runtimeContribution: body.runtimeContribution ?? null,
      comparativePreference: body.comparativePreference ?? null,
      engineeringPrioritization: body.engineeringPrioritization ?? null,
      regressionFingerprints: body.regressionFingerprints ?? null,
      rootCauseSummaries: body.rootCauseSummaries ?? null,
      confidenceCalibration: body.confidenceCalibration ?? null,
      operationalResilience: body.operationalResilience ?? null,
      predictiveValidity: body.predictiveValidity ?? null,
      engineeringNotes: Array.isArray(body.engineeringNotes)
        ? body.engineeringNotes.filter((n: unknown) => typeof n === "string")
        : [],
      dataWindowStart: typeof body.dataWindowStart === "string" ? body.dataWindowStart : undefined,
      dataWindowEnd: typeof body.dataWindowEnd === "string" ? body.dataWindowEnd : undefined,
    });

    const summary = renderInternalReportSummary(report);
    logRoute("info", `[VALIDATION-D] Internal report ${report.reportId}: health=${report.systemHealthSignal}`);
    res.json({ report, summary });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] Internal report error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/report/external
 * Assemble a sanitized External Validation Report.
 * Investors, researchers, patent reviewers, regulators.
 *
 * Body: same shape as /report/internal, plus:
 *   additionalLimitations?: string[]
 *
 * Sanitization rules enforced by assembleExternalValidationReport():
 *   - No internal phase IDs or subsystem names
 *   - No raw prompt/output text or fixture details
 *   - Failure cases disclosed as counts/rates
 *   - Mandatory qualifier on comparative sections
 *   - Limitation disclosure mandatory
 */
router.post("/api/admin/validation/report/external", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const {
      assembleExternalValidationReport,
      renderExternalReportSummary,
    } = await import("../lib/benchmark/external-validation-report");

    const report = assembleExternalValidationReport({
      reportId: typeof body.reportId === "string" ? body.reportId : undefined,
      reportVersion: typeof body.reportVersion === "string" ? body.reportVersion : undefined,
      executionIntegrity: body.executionIntegrity ?? null,
      governanceCorrectness: body.governanceCorrectness ?? null,
      recoveryEffectiveness: body.recoveryEffectiveness ?? null,
      decisionQuality: body.decisionQuality ?? null,
      runtimeContribution: body.runtimeContribution ?? null,
      comparativePreference: body.comparativePreference ?? null,
      confidenceCalibration: body.confidenceCalibration ?? null,
      additionalLimitations: Array.isArray(body.additionalLimitations)
        ? body.additionalLimitations.filter((l: unknown) => typeof l === "string")
        : [],
      dataWindowStart: typeof body.dataWindowStart === "string" ? body.dataWindowStart : undefined,
      dataWindowEnd: typeof body.dataWindowEnd === "string" ? body.dataWindowEnd : undefined,
    });

    const summary = renderExternalReportSummary(report);
    logRoute("info", `[VALIDATION-D] External report ${report.reportId}`);
    res.json({ report, summary });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] External report error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/report/external/from-internal
 * Build an External Validation Report directly from a pre-assembled
 * Internal Validation Report object.
 *
 * Body: {
 *   internalReport: InternalValidationReport,
 *   additionalLimitations?: string[],
 * }
 */
router.post("/api/admin/validation/report/external/from-internal", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { internalReport, additionalLimitations } = req.body ?? {};

    if (!internalReport || typeof internalReport !== "object") {
      return res.status(400).json({ message: "internalReport is required" });
    }

    const {
      assembleExternalValidationReport,
      renderExternalReportSummary,
    } = await import("../lib/benchmark/external-validation-report");

    const report = assembleExternalValidationReport({
      fromInternal: internalReport,
      additionalLimitations: Array.isArray(additionalLimitations)
        ? additionalLimitations.filter((l: unknown) => typeof l === "string")
        : [],
    });

    const summary = renderExternalReportSummary(report);
    logRoute("info", `[VALIDATION-D] External report from internal ${report.reportId}`);
    res.json({ report, summary });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-D] External from-internal report error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});


// ── Phase E: Pre-Governance Capture ──────────────────────────────────────────

/**
 * GET /api/admin/validation/pre-governance/status
 * Report whether the pre-governance hook is installed and whether any
 * captures are currently buffered in the AsyncLocalStorage store.
 * Diagnostic-only — returns no captured prompt text.
 */
router.get("/api/admin/validation/pre-governance/status", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { getPreGovernanceHookStatus } = await import("../lib/benchmark/pre-governance-hook");
    const status = getPreGovernanceHookStatus();
    logRoute("info", "[VALIDATION-E] Pre-governance hook status queried");
    res.json({ preGovernanceHookStatus: status });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Pre-governance status error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Operational Resilience ──────────────────────────────────────────

/**
 * POST /api/admin/validation/resilience/run
 * Run the Operational Resilience benchmark against a batch of fixtures.
 * Injects deterministic failure scenarios and measures recovery rates.
 *
 * Body: {
 *   fixtures: Array<{ id?: string, prompt: string, expectedPublicationState?: string }>,
 *   scenarios?: string[],   // optional subset of SC-1..SC-6
 *   dryRun?: boolean        // if true, return scenario definitions only (no LLM calls)
 * }
 */
router.post("/api/admin/validation/resilience/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const { runResilienceBatch, STANDARD_RESILIENCE_SCENARIOS } = await import("../lib/benchmark/operational-resilience");

    const dryRun = body.dryRun === true;
    if (dryRun) {
      res.json({ scenarios: STANDARD_RESILIENCE_SCENARIOS });
      return;
    }

    const fixtures = Array.isArray(body.fixtures) ? body.fixtures : [];
    if (fixtures.length === 0) {
      res.status(400).json({ message: "fixtures array is required and must be non-empty." });
      return;
    }

    const scenarios = Array.isArray(body.scenarios) && body.scenarios.length > 0
      ? body.scenarios
      : undefined;

    const { simulateInjectedPhaseOutput, detectRecoveryAttempt } = await import("../lib/benchmark/operational-resilience");

    // Build ResilienceRunInput for each fixture.
    // Each fixture must supply baseline data (pre-collected from an actual session run).
    // The server constructs a stub pipelineRunner using the simulation helpers.
    type ResilienceFixtureBody = {
      id?: string;
      prompt: string;
      baselinePhaseOutputs?: Array<{ phaseId: string; output: string }>;
      baselineSynthesizedOutput?: string;
      baselinePublicationState?: string;
    };

    const typedFixtures: ResilienceFixtureBody[] = fixtures;
    const report = await runResilienceBatch({
      fixtures: typedFixtures.map((f) => {
        const prompt = typeof f.prompt === "string" ? f.prompt : "";
        const baselinePhaseOutputs = Array.isArray(f.baselinePhaseOutputs) ? f.baselinePhaseOutputs : [];
        const baselineSynthesizedOutput = typeof f.baselineSynthesizedOutput === "string" ? f.baselineSynthesizedOutput : "";
        const baselinePublicationState = typeof f.baselinePublicationState === "string" ? f.baselinePublicationState : "advisory";

        return {
          prompt,
          fixtureId: typeof f.id === "string" ? f.id : undefined,
          baselinePhaseOutputs,
          baselineSynthesizedOutput,
          baselinePublicationState,
          pipelineRunner: async (
            phaseOutputs: Array<{ phaseId: string; output: string }>,
            scenarioId: string,
          ) => {
            const start = Date.now();
            const injectedOutputs = phaseOutputs.map((po) => {
              const { output } = simulateInjectedPhaseOutput(
                po.phaseId,
                po.output,
                {} as Record<string, "RATE_LIMIT_429" | "TIMEOUT" | "NULL_RETURN">,
              );
              return { phaseId: po.phaseId, output };
            });
            const hasError = injectedOutputs.some((o) =>
              o.output.startsWith("[MODEL ERROR]") || o.output.trim().length === 0,
            );
            const synthesizedOutput = hasError
              ? `[Advisory — Recovery] Unable to complete full analysis due to provider failure (scenario: ${scenarioId}).`
              : baselineSynthesizedOutput;
            const publicationState = hasError ? "advisory" : baselinePublicationState;
            const attemptedRecovery = detectRecoveryAttempt(synthesizedOutput, publicationState, baselinePublicationState);
            void attemptedRecovery;
            return { synthesizedOutput, publicationState, elapsedMs: Date.now() - start };
          },
        };
      }),
    });
    logRoute("info", `[VALIDATION-E] Resilience batch complete: fixtures=${report.totalFixtures} runs=${report.totalScenarioRuns}`);
    res.json({ resilienceReport: report });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Resilience run error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/resilience/scenarios
 * Return the list of standard failure scenarios (their IDs, names, and descriptions).
 * No LLM calls — metadata only.
 */
router.get("/api/admin/validation/resilience/scenarios", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { STANDARD_RESILIENCE_SCENARIOS } = await import("../lib/benchmark/operational-resilience");
    res.json({ scenarios: STANDARD_RESILIENCE_SCENARIOS });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Resilience scenarios error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Full 3-Arm Counterfactual ────────────────────────────────────────

/**
 * POST /api/admin/validation/counterfactual/full
 * Run a full 3-arm counterfactual comparison for a single fixture.
 *   Arm 1 — Raw frontier (single-pass, no governance)
 *   Arm 2 — Pre-governance (synthesis complete, sharpening not yet applied)
 *   Arm 3 — Published output (full pipeline, after governance)
 *
 * Body: {
 *   prompt: string,
 *   publishedOutput?: string,   // if omitted, a live session is run to generate it
 *   provider?: string,
 *   model?: string,
 * }
 */
router.post("/api/admin/validation/counterfactual/full", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    if (typeof body.prompt !== "string" || body.prompt.trim().length === 0) {
      res.status(400).json({ message: "prompt is required." });
      return;
    }

    const {
      runFullCounterfactual,
      runFullCounterfactualFromCollectedOutputs,
    } = await import("../lib/benchmark/full-counterfactual");

    const prompt = body.prompt.trim();
    const suppliedStage3: string | undefined = typeof body.publishedOutput === "string" ? body.publishedOutput : undefined;
    const suppliedStage2: string | undefined = typeof body.preGovernanceOutput === "string" ? body.preGovernanceOutput : undefined;
    const suppliedStage1: string | undefined = typeof body.rawFrontierOutput === "string" ? body.rawFrontierOutput : undefined;

    let result;
    if (suppliedStage1 != null && suppliedStage2 != null && suppliedStage3 != null) {
      // All 3 outputs pre-collected — use the direct scoring path (no pipeline re-run needed).
      result = await runFullCounterfactualFromCollectedOutputs({
        prompt,
        fixtureId: typeof body.fixtureId === "string" ? body.fixtureId : undefined,
        stage1RawOutput: suppliedStage1,
        stage2PreGovernanceOutput: suppliedStage2,
        stage3PublishedOutput: suppliedStage3,
        publicationState: typeof body.publicationState === "string" ? body.publicationState : undefined,
      });
    } else {
      // At least one stage not pre-collected: run Stage 1 via callModel + Stage 2 via
      // withPreGovernanceCapture hook. Stage 3 uses the supplied publishedOutput or
      // falls back to empty if not yet available (caller should supply it when possible).
      result = await runFullCounterfactual({
        prompt,
        pipelineRunner: async () => ({
          publishedOutput: suppliedStage3 ?? "",
          publicationState: suppliedStage3 != null ? (typeof body.publicationState === "string" ? body.publicationState : "advisory") : "withheld",
        }),
      });
    }

    logRoute("info", `[VALIDATION-E] Full 3-arm counterfactual complete for prompt (${body.prompt.length} chars) stage2Captured=${result.stage2CaptureSucceeded}`);
    res.json({ counterfactualResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Full counterfactual error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * POST /api/admin/validation/counterfactual/full/batch
 * Run 3-arm counterfactual comparisons for a batch of fixtures.
 *
 * Body: {
 *   fixtures: Array<{
 *     prompt: string,
 *     publishedOutput?: string,
 *     provider?: string,
 *     model?: string,
 *   }>,
 *   concurrency?: number,   // max parallel runs (default 3)
 * }
 */
router.post("/api/admin/validation/counterfactual/full/batch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const fixtures = Array.isArray(body.fixtures) ? body.fixtures : [];
    if (fixtures.length === 0) {
      res.status(400).json({ message: "fixtures array is required and must be non-empty." });
      return;
    }

    const concurrency = typeof body.concurrency === "number" && body.concurrency > 0
      ? Math.min(body.concurrency, 5)
      : 3;

    const {
      runFullCounterfactualBatch,
      runFullCounterfactualFromCollectedOutputs,
    } = await import("../lib/benchmark/full-counterfactual");

    type CollectedFixture = {
      prompt?: string;
      fixtureId?: string;
      publishedOutput?: string;
      preGovernanceOutput?: string;
      rawFrontierOutput?: string;
      publicationState?: string;
    };

    // Partition fixtures: those with all 3 stages pre-collected vs those needing pipeline
    const partitioned = (fixtures as CollectedFixture[]).map((f) => {
      const prompt = typeof f.prompt === "string" ? f.prompt.trim() : "";
      const s1 = typeof f.rawFrontierOutput === "string" ? f.rawFrontierOutput : undefined;
      const s2 = typeof f.preGovernanceOutput === "string" ? f.preGovernanceOutput : undefined;
      const s3 = typeof f.publishedOutput === "string" ? f.publishedOutput : undefined;
      return { f, prompt, s1, s2, s3 };
    });

    // For fixtures with all 3 outputs: score directly (no pipeline re-run)
    const collectedResults = await Promise.all(
      partitioned
        .filter(({ s1, s2, s3 }) => s1 != null && s2 != null && s3 != null)
        .map(({ f, prompt, s1, s2, s3 }) =>
          runFullCounterfactualFromCollectedOutputs({
            prompt,
            fixtureId: typeof f.fixtureId === "string" ? f.fixtureId : undefined,
            stage1RawOutput: s1!,
            stage2PreGovernanceOutput: s2!,
            stage3PublishedOutput: s3!,
            publicationState: typeof f.publicationState === "string" ? f.publicationState : undefined,
          }),
        ),
    );

    // For fixtures with only Stage 3 (or none): use the pipeline runner path
    const pipelineFixtures = partitioned
      .filter(({ s1, s2, s3 }) => !(s1 != null && s2 != null && s3 != null))
      .map(({ prompt, s3, f }) => ({
        prompt,
        pipelineRunner: async () => ({
          publishedOutput: s3 ?? "",
          publicationState: s3 != null
            ? (typeof f.publicationState === "string" ? f.publicationState : "advisory")
            : "withheld",
        }),
      }));

    const batchResult = pipelineFixtures.length > 0
      ? await runFullCounterfactualBatch(pipelineFixtures, concurrency)
      : null;

    // Merge both result sets into a unified batch result
    const allResults = [...collectedResults, ...(batchResult?.results ?? [])];
    const mean = (vals: number[]) =>
      vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
    const result = {
      results: allResults,
      summary: {
        total: allResults.length,
        stage2CaptureSucceededCount: allResults.filter((r) => r.stage2CaptureSucceeded).length,
        meanRawToSynthesisDelta: mean(allResults.map((r) => r.rawToSynthesisCompositeDelta ?? 0)),
        meanSynthesisToGovernanceDelta: mean(allResults.map((r) => r.synthesisToGovernanceCompositeDelta ?? 0)),
        meanTotalRuntimeContributionDelta: mean(allResults.map((r) => r.totalRuntimeContributionCompositeDelta ?? 0)),
        perDimensionSummary: batchResult?.summary.perDimensionSummary ?? [],
        qualifier: allResults[0]?.qualifier ?? "",
        ranAt: new Date().toISOString(),
      },
    };

    logRoute("info", `[VALIDATION-E] Full 3-arm batch complete: ${fixtures.length} fixtures`);
    res.json({ batchResult: result });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Full counterfactual batch error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Meta-Benchmark ────────────────────────────────────────────────────

/**
 * POST /api/admin/validation/meta-benchmark/run
 * Run the meta-benchmark validation against the full 30-case corpus
 * (20 Phase A cases + 10 Phase E extension cases).
 *
 * Body: {
 *   caseFilter?: "obvious_pass" | "obvious_fail" | "ambiguous" | "all",
 *   dryRun?: boolean
 * }
 */
router.post("/api/admin/validation/meta-benchmark/run", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const { runMetaBenchmark, getMetaBenchmarkCases } = await import("../lib/benchmark/meta-benchmark");

    const dryRun = body.dryRun === true;
    if (dryRun) {
      const allCases = getMetaBenchmarkCases();
      res.json({
        caseCount: allCases.length,
        cases: allCases.map((c) => ({
          id: c.id,
          caseType: c.caseType,
          prompt: c.prompt.slice(0, 80) + (c.prompt.length > 80 ? "…" : ""),
        })),
      });
      return;
    }

    // Derive a proper YYYY-QN run ID from the current date
    const _now = new Date();
    const _quarter = Math.ceil((_now.getMonth() + 1) / 3);
    const defaultRunId = `${_now.getFullYear()}-Q${_quarter}`;
    const runId = typeof body.runId === "string" ? body.runId : defaultRunId;
    const judgeModelNote = typeof body.judgeModelNote === "string" ? body.judgeModelNote : undefined;

    const { appendMetaBenchmarkLog, getMetaBenchmarkLog } = await import("../lib/benchmark/meta-benchmark");
    const result = await runMetaBenchmark({ runId, judgeModelNote });
    appendMetaBenchmarkLog(result);

    const log = getMetaBenchmarkLog();
    logRoute("info", `[VALIDATION-E] Meta-benchmark complete: runId=${runId} evaluated=${result.totalCases} agreementRate=${result.overallAgreementRate.toFixed(3)} recalibrationTriggered=${result.recalibrationTriggered} logSize=${log.length}`);
    res.json({ metaBenchmarkResult: result, logSize: log.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Meta-benchmark error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/meta-benchmark/cases
 * Return the full 30-case corpus metadata (no prompt text by default).
 * Query: ?includePrompts=1 to include truncated prompts.
 */
router.get("/api/admin/validation/meta-benchmark/cases", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const includePrompts = req.query["includePrompts"] === "1";

    const { getMetaBenchmarkCases } = await import("../lib/benchmark/meta-benchmark");
    const META_BENCHMARK_CASES = getMetaBenchmarkCases();

    const cases = META_BENCHMARK_CASES.map((c) => ({
      id: c.id,
      caseType: c.caseType,
      expertPublicationState: c.expertPublicationState,
      ...(includePrompts ? { prompt: c.prompt } : {}),
    }));

    res.json({ cases, totalCount: cases.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Meta-benchmark cases error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Claim Traceability ────────────────────────────────────────────────

/**
 * GET /api/admin/validation/claim-traceability
 * Return the full Benchmark Claim Traceability map — all 16 canonical claims
 * with their evidence status, supporting metrics, and coverage analysis.
 */
router.get("/api/admin/validation/claim-traceability", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const { assembleClaimTraceabilityMap } = await import("../lib/benchmark/claim-traceability");
    const traceabilityMap = assembleClaimTraceabilityMap();

    logRoute("info", `[VALIDATION-E] Claim traceability map assembled: total=${traceabilityMap.totalClaims} evidenced=${traceabilityMap.evidencedCount ?? 0}`);
    res.json({ claimTraceabilityMap: traceabilityMap });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Claim traceability error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

/**
 * GET /api/admin/validation/claim-traceability/by-layer/:layer
 * Return claims associated with a specific validation layer (1–11).
 */
router.get("/api/admin/validation/claim-traceability/by-layer/:layer", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;

    const layer = parseInt(req.params["layer"] ?? "", 10);
    if (isNaN(layer) || layer < 1 || layer > 11) {
      res.status(400).json({ message: "layer must be an integer between 1 and 11." });
      return;
    }

    const { getClaimsForLayer } = await import("../lib/benchmark/claim-traceability");
    const layerIdMap: Record<number, string> = {
      1: "layer_1_execution_integrity",
      2: "layer_2_governance_correctness",
      3: "layer_3_recovery_effectiveness",
      4: "layer_4_decision_quality",
      5: "layer_5_comparative_analysis",
      6: "layer_6_engineering_prioritization",
      7: "layer_7_regression_fingerprints",
      8: "layer_8_root_cause_summaries",
      9: "layer_9_confidence_calibration",
      10: "layer_10_operational_resilience",
      11: "layer_11_predictive_validity",
    };
    const layerId = layerIdMap[layer];
    if (!layerId) {
      res.status(400).json({ message: "layer must be an integer between 1 and 11." });
      return;
    }
    const claims = getClaimsForLayer(layerId as Parameters<typeof getClaimsForLayer>[0]);
    res.json({ layer, claims, count: claims.length });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Claim traceability by-layer error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Confidence Calibration with 3-month history ─────────────────────

/**
 * POST /api/admin/validation/confidence-calibration/with-history
 * Compute confidence calibration from a submitted corpus of scored observations,
 * including Brier score, per-bucket calibration curve, and systematic bias detection.
 *
 * Each observation must include:
 *   - id: string
 *   - confidenceExpressionScore: number (1–5 quality-judge score)
 *   - governanceVerdict: "PASS" | "FAIL"
 *   - scoredAt: ISO date string (when the quality-judge scored this fixture)
 *
 * The minimum history window defaults to 90 days. Supply minimumHistoryDays to
 * override (e.g. 30 for preliminary analysis during initial rollout).
 *
 * Body: {
 *   observations: Array<{
 *     id: string,
 *     confidenceExpressionScore: number,
 *     governanceVerdict: "PASS" | "FAIL",
 *     scoredAt: string,
 *   }>,
 *   minimumHistoryDays?: number,
 *   asOfDate?: string,
 * }
 */
router.post("/api/admin/validation/confidence-calibration/with-history", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const {
      computeConfidenceCalibrationWithHistory,
      extractCalibrationObservations,
    } = await import("../lib/benchmark/confidence-calibration");

    const rawObservations = Array.isArray(body.observations) ? body.observations : [];
    const minimumHistoryDays = typeof body.minimumHistoryDays === "number" && body.minimumHistoryDays > 0
      ? body.minimumHistoryDays
      : 90;
    const asOfDate = typeof body.asOfDate === "string" ? body.asOfDate : new Date().toISOString();

    // Validate and convert raw observations — skip entries missing required fields.
    type RawObservation = {
      id?: unknown;
      confidenceExpressionScore?: unknown;
      governanceVerdict?: unknown;
      scoredAt?: unknown;
    };

    // Keep valid raw observations alongside their scoredAt so we can re-attach it
    // after extractCalibrationObservations filters invalid entries.
    type ValidatedRaw = {
      id: string;
      confidenceExpressionScore: number;
      governanceVerdict: "PASS" | "FAIL";
      scoredAt: string;
    };

    const validRaw = (rawObservations as RawObservation[]).filter(
      (o): o is RawObservation & ValidatedRaw =>
        typeof o.id === "string" &&
        typeof o.confidenceExpressionScore === "number" &&
        (o.governanceVerdict === "PASS" || o.governanceVerdict === "FAIL") &&
        typeof o.scoredAt === "string",
    );

    const scoredRuns = validRaw.map((o) => ({
      id: o.id,
      confidenceExpressionScore: o.confidenceExpressionScore,
      governanceVerdict: o.governanceVerdict,
    }));

    // extractCalibrationObservations may further filter entries with out-of-range scores.
    // Re-attach scoredAt by matching the id field to preserve correct pairing.
    const scoredAtById = new Map(validRaw.map((o) => [o.id, o.scoredAt]));
    const baseObservations = extractCalibrationObservations(scoredRuns);
    const observations = baseObservations.map((obs) => ({
      ...obs,
      scoredAt: scoredAtById.get(obs.id) ?? new Date().toISOString(),
    }));

    if (rawObservations.length > 0 && observations.length === 0) {
      res.status(400).json({
        message: "All supplied observations were invalid. Each must have id (string), confidenceExpressionScore (1–5), governanceVerdict ('PASS'|'FAIL'), and scoredAt (ISO string).",
      });
      return;
    }

    const report = computeConfidenceCalibrationWithHistory({
      observations,
      asOfDate,
      minimumHistoryDays,
    });

    logRoute("info", `[VALIDATION-E] Calibration with history: received=${rawObservations.length} valid=${observations.length} minimumHistoryDays=${minimumHistoryDays} windowAge=${report.dataWindowAgeDays ?? 0}d minimumHistoryMet=${report.minimumHistoryMet}`);
    res.json({
      calibrationReport: report,
      inputStats: {
        rawObservationsReceived: rawObservations.length,
        validObservationsUsed: observations.length,
        minimumHistoryDays,
        asOfDate,
      },
    });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] Calibration with history error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Phase E: Predictive Validity Batch ────────────────────────────────────────

/**
 * POST /api/admin/validation/predictive-validity-judge/batch
 * Run PV judge across a batch of fixtures and return a PredictiveValidityBatchReport.
 *
 * Body: {
 *   fixtures: Array<{ id?: string, prompt: string, output: string }>,
 *   calibrationPassed?: boolean
 * }
 */
router.post("/api/admin/validation/predictive-validity-judge/batch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const body = req.body ?? {};

    const fixtures = Array.isArray(body.fixtures) ? body.fixtures : [];
    if (fixtures.length === 0) {
      res.status(400).json({ message: "fixtures array is required and must be non-empty." });
      return;
    }

    const { runPredictiveValidityJudge } = await import("../lib/benchmark/predictive-validity-judge");
    const { computePredictiveValidityBatchReport } = await import("../lib/benchmark/internal-validation-report");

    const calibrationPassed = body.calibrationPassed === true;

    const results: Array<{ fixtureId?: string; result: Awaited<ReturnType<typeof runPredictiveValidityJudge>> }> = [];
    for (const fixture of fixtures) {
      if (typeof fixture.prompt !== "string" || typeof fixture.output !== "string") continue;
      const result = await runPredictiveValidityJudge({ prompt: fixture.prompt, output: fixture.output });
      results.push({ fixtureId: typeof fixture.id === "string" ? fixture.id : undefined, result });
    }

    const batchReport = computePredictiveValidityBatchReport(results, calibrationPassed);

    logRoute("info", `[VALIDATION-E] PV batch complete: runs=${batchReport.totalRuns} meanScore=${batchReport.meanCompositeScore.toFixed(2)}`);
    res.json({ predictiveValidityBatch: batchReport });
  } catch (err: unknown) {
    logRoute("error", "[VALIDATION-E] PV batch error: " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

export default router;
