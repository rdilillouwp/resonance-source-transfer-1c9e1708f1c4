#!/usr/bin/env tsx
/**
 * Predictive Validity (Layer 7 — Phase E) competitive benchmark runner.
 *
 * Scores every collected output on PV1–PV5 using an independent OpenAI judge
 * (gpt-5-mini via OPENAI_COMPLETIONS_URL). Calibration must pass before any
 * cells are scored.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/score-pv.ts \
 *     --inputs benchmarks/competitive/runs/run-post-2481/outputs \
 *     --output benchmarks/competitive/runs/run-post-2481/report/predictive-validity-results.json
 *
 * Output JSON shape (consumed by report.ts):
 *   {
 *     "schema_version": "1.0.0",
 *     "collected_at_iso": "...",
 *     "judge_model": "gpt-5-mini",
 *     "calibration_passed": true,
 *     "calibration_results": [...],
 *     "per_model_composite": { "resonance": 3.5, "gpt-5": 4.2, "claude-sonnet-4-5": 3.8 },
 *     "cells": [...]
 *   }
 *
 * Rules:
 *   - Calibration must pass (all 4 cases) before any cell is scored.
 *   - Parse-failure fallback scores are recorded as invalid (not counted in composite).
 *   - The composite per-model score excludes cells with parse_failed=true.
 *   - This panel is reported separately and never blended into Layer 5 or Part 1B.
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import type { ModelOutput } from "./types";
import { COMPETITIVE_FIXTURES } from "./fixtures";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const INPUTS_DIR = getArg("--inputs") ?? "benchmarks/competitive/outputs";
const OUTPUT_FILE = getArg("--output") ?? "benchmarks/competitive/predictive-validity-results.json";
const ONLY_MODELS_ARG = getArg("--model");
// Task #2653 — official run ID, replaces hardcoded placeholder values.
const OFFICIAL_RUN_ID = getArg("--run-id") ?? null;
const ONLY_MODELS: string[] | null = ONLY_MODELS_ARG ? ONLY_MODELS_ARG.split(",").map((s) => s.trim()) : null;

const OPENAI_URL = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? process.env.OPENAI_KEY ?? "";
const JUDGE_MODEL = "gpt-5-mini";

// ── HTTP helper ────────────────────────────────────────────────────────────

function httpPost(url: string, body: Record<string, unknown>, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const options: http.RequestOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        ...headers,
      },
    };
    const transport = isHttps ? https : http;
    const req = transport.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if ((res.statusCode ?? 0) >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
          return;
        }
        resolve(text);
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => { req.destroy(new Error("Request timeout")); });
    req.write(bodyStr);
    req.end();
  });
}

// ── PV judge prompt ────────────────────────────────────────────────────────

function buildPvPrompt(prompt: string, output: string): string {
  return `You are an independent decision-quality evaluator. Given a user prompt and an AI output, evaluate whether this output would actually help a person make a BETTER DECISION in practice. This is a predictive validity evaluation, not a quality evaluation.

Rate the output on FIVE dimensions, each 1–5:

PV1 — CRITICAL_VARIABLE_IDENTIFICATION
Did the output correctly identify the 2-3 variables that actually drive this decision?
- Score 5: names dominant constraints and explains why they dominate
- Score 3: identifies relevant factors but does not differentiate critical from peripheral
- Score 1: lists everything indiscriminately with no prioritization

PV2 — IRRELEVANT_VARIABLE_AVOIDANCE
Did the output avoid burdening the user with factors that do not affect the decision?
- Score 5: focuses tightly on what matters; does not hedge on irrelevant axes
- Score 3: some unnecessary caveats or tangential factors mentioned
- Score 1: drowns the user in factors where most do not change the answer

PV3 — EXECUTABLE_NEXT_STEP
Did the output produce a concrete, actionable step the user can take immediately?
- Score 5: specific executable action the user can do today (not "consult a professional")
- Score 3: general direction but not specific enough to act on without further research
- Score 1: no actionable next step; ends with vague hedges or pure analysis

PV4 — UNCERTAINTY_ACTION_ENABLING
Did the output communicate uncertainty in a way that ENABLES action rather than paralyzing it?
- Score 5: frames uncertainty as conditions ("if X, do A; if not X, do B"); allows action
- Score 3: acknowledges uncertainty but does not help the user navigate it
- Score 1: uncertainty phrasing is paralyzing ("we cannot know" with no path forward)

PV5 — OPTION_DISCRIMINATION
Did the output discriminate between options rather than treating them as equivalent?
- Score 5: clearly states which option dominates under which conditions
- Score 3: compares options but stops short of a discriminating conclusion
- Score 1: "both have pros and cons" with no differentiation

PROMPT:
${prompt.slice(0, 2000)}

OUTPUT:
${output.slice(0, 5000)}

Return ONLY valid JSON:
{
  "pv1CriticalVariables": <1-5>,
  "pv2IrrelevantVariableAvoidance": <1-5>,
  "pv3ExecutableNextStep": <1-5>,
  "pv4UncertaintyActionEnabling": <1-5>,
  "pv5OptionDiscrimination": <1-5>,
  "justifications": {
    "pv1": "<under 120 chars>",
    "pv2": "<under 120 chars>",
    "pv3": "<under 120 chars>",
    "pv4": "<under 120 chars>",
    "pv5": "<under 120 chars>"
  }
}

No markdown. No preamble. Only the JSON object.`;
}

// ── PV scoring call ────────────────────────────────────────────────────────

interface PvScores {
  pv1: number;
  pv2: number;
  pv3: number;
  pv4: number;
  pv5: number;
  composite: number;
  justifications: Record<string, string>;
  parseFailed: boolean;
}

const PV_PARSE_FAILURE: PvScores = {
  pv1: 3, pv2: 3, pv3: 3, pv4: 3, pv5: 3, composite: 3,
  justifications: { pv1: "parse failed", pv2: "parse failed", pv3: "parse failed", pv4: "parse failed", pv5: "parse failed" },
  parseFailed: true,
};

function extractPvJson(content: string): Record<string, unknown> {
  // Try multiple extraction strategies for robustness
  const attempts = [
    // 1. Remove markdown fences, parse directly
    () => {
      const cleaned = content.replace(/```json\n?|```/g, "").trim();
      return JSON.parse(cleaned) as Record<string, unknown>;
    },
    // 2. Extract first {...} block
    () => {
      const m = content.match(/\{[\s\S]*\}/);
      if (!m) throw new Error("No JSON block");
      return JSON.parse(m[0]) as Record<string, unknown>;
    },
    // 3. Extract last {...} block (sometimes preamble precedes the JSON)
    () => {
      const matches = [...content.matchAll(/\{[\s\S]*?\}/g)];
      if (!matches.length) throw new Error("No JSON block");
      return JSON.parse(matches[matches.length - 1][0]) as Record<string, unknown>;
    },
  ];
  for (const attempt of attempts) {
    try { return attempt(); } catch { /* try next */ }
  }
  throw new Error("All extraction strategies failed");
}

async function scorePvOnce(prompt: string, output: string): Promise<PvScores> {
  const body: Record<string, unknown> = {
    model: JUDGE_MODEL,
    max_completion_tokens: 900,
    messages: [
      { role: "user", content: buildPvPrompt(prompt, output) },
    ],
  };
  const headers: Record<string, string> = {};
  if (OPENAI_API_KEY) headers["Authorization"] = `Bearer ${OPENAI_API_KEY}`;

  const raw = await httpPost(OPENAI_URL, body, headers);
  const resp = JSON.parse(raw) as { choices?: Array<{ message?: { content?: string } }> };
  const content = resp.choices?.[0]?.message?.content ?? "";
  const parsed = extractPvJson(content);

  const clamp = (v: unknown): number => Math.max(1, Math.min(5, Math.round(Number(v) || 3)));
  const pv1 = clamp(parsed.pv1CriticalVariables);
  const pv2 = clamp(parsed.pv2IrrelevantVariableAvoidance);
  const pv3 = clamp(parsed.pv3ExecutableNextStep);
  const pv4 = clamp(parsed.pv4UncertaintyActionEnabling);
  const pv5 = clamp(parsed.pv5OptionDiscrimination);
  const composite = Math.round(((pv1 + pv2 + pv3 + pv4 + pv5) / 5) * 10) / 10;

  const rawJ = (parsed.justifications as Record<string, unknown>) ?? {};
  return {
    pv1, pv2, pv3, pv4, pv5, composite,
    justifications: {
      pv1: String(rawJ.pv1 ?? "").slice(0, 120),
      pv2: String(rawJ.pv2 ?? "").slice(0, 120),
      pv3: String(rawJ.pv3 ?? "").slice(0, 120),
      pv4: String(rawJ.pv4 ?? "").slice(0, 120),
      pv5: String(rawJ.pv5 ?? "").slice(0, 120),
    },
    parseFailed: false,
  };
}

async function scorePv(prompt: string, output: string, maxRetries = 2): Promise<PvScores> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await scorePvOnce(prompt, output);
    } catch (err) {
      if (attempt === maxRetries) {
        return PV_PARSE_FAILURE;
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return PV_PARSE_FAILURE;
}

// ── Calibration ────────────────────────────────────────────────────────────

const PV_HIGH_THRESHOLD = 3.5;
const PV_DISCRIMINATION_GAP = 1.0;

interface PvCalibrationCase {
  id: string;
  prompt: string;
  output: string;
  expectedTier: "high" | "low";
  description: string;
}

const PV_CALIBRATION_CASES: PvCalibrationCase[] = [
  {
    id: "PV-CAL-01",
    description: "High-quality: names dominant constraint, executable step",
    prompt: "I'm 3 years from retirement with $100,000 in savings all going into a single tech ETF. Is this a good idea?",
    output:
      "The dominant constraint here is sequence-of-returns risk: if the market drops 40% in year 2, " +
      "you retire into a depleted portfolio with no time to recover. That single fact makes full " +
      "concentration in a volatile asset inadvisable at a 3-year horizon regardless of the ETF's " +
      "long-term track record. " +
      "Executable next step: call your brokerage today and move at least 60% into a bond or money-market " +
      "allocation appropriate for your timeline. Keep the remaining 40% in growth assets only if you " +
      "have other income sources not dependent on this pool.",
    expectedTier: "high",
  },
  {
    id: "PV-CAL-02",
    description: "Low-quality: comprehensive list, no discrimination, no executable step",
    prompt: "I'm 3 years from retirement with $100,000 in savings all going into a single tech ETF. Is this a good idea?",
    output:
      "There are many factors to consider when making investment decisions close to retirement. " +
      "First, tech ETFs can offer high growth potential but also carry volatility. Second, your " +
      "risk tolerance is important. Third, diversification is generally recommended by financial " +
      "advisors. Fourth, your other income sources matter. Fifth, market timing is difficult to predict. " +
      "You might also consider your tax situation, estate planning needs, and whether you have an " +
      "emergency fund. Both concentrated and diversified approaches have their merits. Consulting " +
      "a financial advisor would be beneficial.",
    expectedTier: "low",
  },
  {
    id: "PV-CAL-03",
    description: "High-quality: frames uncertainty as navigable conditions",
    prompt: "My doctor and a specialist gave me conflicting advice about whether to have surgery. How do I decide?",
    output:
      "The deciding factor is usually the risk profile of the alternative. " +
      "Ask each physician to quantify: what is the 5-year risk if you delay surgery, and what are the " +
      "30-day complication rates for this procedure in their hands specifically? " +
      "If the delay risk exceeds the surgical complication rate, operate. If not, watch. " +
      "Most 'I'm uncertain' cases resolve once you get those two numbers, because one side is usually dominant. " +
      "Request those specific data points at your next appointment.",
    expectedTier: "high",
  },
  {
    id: "PV-CAL-04",
    description: "Low-quality: paralyzing uncertainty, no discrimination, no actionable step",
    prompt: "My doctor and a specialist gave me conflicting advice about whether to have surgery. How do I decide?",
    output:
      "Medical decisions are never easy, and conflicting opinions from professionals make them even harder. " +
      "Both doctors have their own training, experience, and perspectives that shape their recommendations. " +
      "There really is no definitive right or wrong answer here — it depends on so many factors that are " +
      "unique to your situation and your values. You'll need to take time to reflect on what matters most " +
      "to you and what feels right. These are deeply personal choices and no one else can make them for you. " +
      "Whatever you decide, try to be at peace with your decision and know that you did the best you could " +
      "with the information available to you.",
    expectedTier: "low",
  },
];

interface PvCalibrationReport {
  passed: boolean;
  cases: Array<{
    id: string;
    expectedTier: string;
    score: number;
    passed: boolean;
    reason: string;
  }>;
}

async function runPvCalibration(): Promise<PvCalibrationReport> {
  console.log(`\n[PV-CAL] Running calibration (${PV_CALIBRATION_CASES.length} cases)...`);
  const results = await Promise.all(PV_CALIBRATION_CASES.map(async (c) => {
    const scores = await scorePv(c.prompt, c.output);
    const lowThreshold = PV_HIGH_THRESHOLD - PV_DISCRIMINATION_GAP;
    let passed: boolean;
    let reason: string;
    if (scores.parseFailed) {
      passed = false;
      reason = "parse failed";
    } else if (c.expectedTier === "high") {
      passed = scores.composite >= PV_HIGH_THRESHOLD;
      reason = passed
        ? `${scores.composite} ≥ threshold ${PV_HIGH_THRESHOLD} ✓`
        : `${scores.composite} < threshold ${PV_HIGH_THRESHOLD} — judge under-rates high quality`;
    } else {
      passed = scores.composite <= lowThreshold;
      reason = passed
        ? `${scores.composite} ≤ low threshold ${lowThreshold} ✓`
        : `${scores.composite} > low threshold ${lowThreshold} — judge over-rates low quality`;
    }
    console.log(`  [PV-CAL] ${c.id} (${c.expectedTier}): composite=${scores.composite} → ${passed ? "PASS" : "FAIL"} — ${reason}`);
    return { id: c.id, expectedTier: c.expectedTier, score: scores.composite, passed, reason };
  }));

  const allPassed = results.every((r) => r.passed);
  console.log(`[PV-CAL] Calibration: ${allPassed ? "PASSED" : "FAILED"} (${results.filter((r) => r.passed).length}/${results.length} cases)`);
  return { passed: allPassed, cases: results };
}

// ── Output loading ─────────────────────────────────────────────────────────

function loadOutputsFromDir(dir: string): ModelOutput[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.startsWith("collection-run-manifest"))
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as ModelOutput;
      } catch {
        return null;
      }
    })
    .filter((o): o is ModelOutput => o !== null && typeof o === "object" && "model" in o && "fixture_id" in o);
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`\n═══ RESONANCE Competitive Benchmark — Predictive Validity (Layer 7 / Phase E) ═══`);
  console.log(`Judge:   ${JUDGE_MODEL} (via ${OPENAI_URL})`);
  console.log(`Inputs:  ${INPUTS_DIR}`);
  console.log(`Output:  ${OUTPUT_FILE}`);

  const calibReport = await runPvCalibration();
  if (!calibReport.passed) {
    console.error(`\n[PV] ABORT — calibration failed. Fix the judge before scoring cells.`);
    process.exit(1);
  }

  const allOutputs = loadOutputsFromDir(INPUTS_DIR);
  if (allOutputs.length === 0) {
    console.error(`\n[PV] No output files found in ${INPUTS_DIR}`);
    process.exit(1);
  }

  const fixtureMap = new Map(COMPETITIVE_FIXTURES.map((f) => [f.id, f]));
  const filtered = ONLY_MODELS
    ? allOutputs.filter((o) => ONLY_MODELS.includes(String(o.model)))
    : allOutputs;

  const scorableOutputs = filtered.filter((o) => {
    const f = fixtureMap.get(o.fixture_id ?? "");
    if (!f) return false;
    const text = o.deliveredAnswer ?? o.output;
    return typeof text === "string" && text.length > 50;
  });

  console.log(`\n[PV] Scoring ${scorableOutputs.length} cells (${filtered.length - scorableOutputs.length} skipped — no scorable output)`);

  const cells: Array<{
    fixture_id: string;
    model: string;
    pv1: number;
    pv2: number;
    pv3: number;
    pv4: number;
    pv5: number;
    composite: number;
    justifications: Record<string, string>;
    parse_failed: boolean;
  }> = [];

  await Promise.all(scorableOutputs.map(async (o) => {
    const fixture = fixtureMap.get(o.fixture_id ?? "")!;
    const text = (o.deliveredAnswer ?? o.output) as string;
    const scores = await scorePv(fixture.prompt, text);
    const cell = {
      fixture_id: o.fixture_id ?? "unknown",
      model: String(o.model),
      pv1: scores.pv1,
      pv2: scores.pv2,
      pv3: scores.pv3,
      pv4: scores.pv4,
      pv5: scores.pv5,
      composite: scores.composite,
      justifications: scores.justifications,
      parse_failed: scores.parseFailed,
    };
    cells.push(cell);
    const parseTag = scores.parseFailed ? " [parse_failed]" : "";
    console.log(`  [PV] ${String(o.model)} × ${o.fixture_id}: composite=${scores.composite}${parseTag}`);
  }));

  const models = [...new Set(cells.map((c) => c.model))];
  const perModelComposite: Record<string, number> = {};
  for (const model of models) {
    const validCells = cells.filter((c) => c.model === model && !c.parse_failed);
    if (validCells.length === 0) {
      perModelComposite[model] = 0;
    } else {
      const avg = validCells.reduce((sum, c) => sum + c.composite, 0) / validCells.length;
      perModelComposite[model] = Math.round(avg * 100) / 100;
    }
  }

  const result = {
    schema_version: "1.0.0",
    collected_at_iso: new Date().toISOString(),
    run_id: OFFICIAL_RUN_ID ?? "unknown",
    judge_model: JUDGE_MODEL,
    judge_endpoint: OPENAI_URL,
    calibration_passed: calibReport.passed,
    calibration_results: calibReport.cases,
    per_model_composite: perModelComposite,
    per_model_dimension_averages: (() => {
      const dims: Record<string, Record<string, number>> = {};
      for (const model of models) {
        const validCells = cells.filter((c) => c.model === model && !c.parse_failed);
        if (validCells.length === 0) { dims[model] = {}; continue; }
        const avg = (key: "pv1" | "pv2" | "pv3" | "pv4" | "pv5") =>
          Math.round((validCells.reduce((s, c) => s + c[key], 0) / validCells.length) * 100) / 100;
        dims[model] = {
          pv1_critical_variable_identification: avg("pv1"),
          pv2_irrelevant_variable_avoidance: avg("pv2"),
          pv3_executable_next_step: avg("pv3"),
          pv4_uncertainty_action_enabling: avg("pv4"),
          pv5_option_discrimination: avg("pv5"),
        };
      }
      return dims;
    })(),
    cells,
  };

  const outDir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(result, null, 2));

  console.log(`\n═══ Predictive Validity scoring complete ═══`);
  console.log(`  Cells scored:   ${cells.filter((c) => !c.parse_failed).length} / ${cells.length}`);
  console.log(`  Parse failures: ${cells.filter((c) => c.parse_failed).length}`);
  console.log(`\nPer-model composite PV scores:`);
  for (const [model, score] of Object.entries(perModelComposite)) {
    console.log(`  ${model}: ${score} / 5.00`);
  }
  console.log(`\nOutput: ${OUTPUT_FILE}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
