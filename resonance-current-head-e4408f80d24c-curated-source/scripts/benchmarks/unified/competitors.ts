import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { requestJson } from "./http";
import type { ModelId, ModelOutput } from "./model-types";
import type { UnifiedBenchmarkFixture, UnifiedCollectedAnswer } from "./types";
import { UNIFIED_BENCHMARK_SCHEMA_VERSION } from "./types";

export async function collectCompetitor(input: {
  runId: string;
  fixture: UnifiedBenchmarkFixture;
  repetition: number;
  model: Exclude<ModelId, "resonance">;
  commitHash: string;
}): Promise<UnifiedCollectedAnswer> {
  const startedAt = Date.now();
  try {
    if (input.model === "gpt-5" || input.model === "gpt-4.1") {
      return await collectOpenAI(input, startedAt);
    }
    if (input.model === "claude-sonnet-4-5" || input.model === "claude-3-5-sonnet") {
      return await collectAnthropic(input, startedAt);
    }
    if (input.model === "gemini-2.5-flash") {
      return await collectGemini(input, startedAt);
    }
    throw new BenchmarkPreOrderError(`Unsupported comparison model: ${input.model}`);
  } catch (error) {
    return baseAnswer(input, startedAt, {
      status: "infrastructure_error",
      output: "",
      error: error instanceof Error ? error.message : String(error),
      modelVersion: input.model,
      failureStage: error instanceof BenchmarkPreOrderError ? "pre_order" : "kitchen",
    });
  }
}

export function loadFrozenHistoricalAnswer(input: {
  runId: string;
  fixture: UnifiedBenchmarkFixture;
  model: Exclude<ModelId, "resonance">;
  outputDir: string;
  commitHash: string;
}): UnifiedCollectedAnswer {
  const sourcePath = path.join(input.outputDir, `${input.model}--${input.fixture.historicalFixtureId ?? input.fixture.id}.json`);
  try {
    const source = JSON.parse(fs.readFileSync(sourcePath, "utf8")) as ModelOutput;
    if (source.error || !source.output?.trim()) {
      throw new Error(source.error ?? "Frozen reference has no output");
    }
    return {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId: input.runId,
      fixtureId: input.fixture.id,
      section: input.fixture.section,
      category: input.fixture.category,
      repetition: 1,
      model: input.model,
      modelVersion: source.model_version ?? input.model,
      promptHash: hashText(input.fixture.prompt),
      collectedAtIso: source.collected_at_iso ?? new Date().toISOString(),
      durationMs: source.duration_ms ?? 0,
      status: "answered",
      output: source.output,
      error: null,
      failureStage: null,
      source: "frozen_reference",
      runtimePath: "direct_model_api",
      commitHash: source.commit_hash ?? input.commitHash,
      tokenUsage: source.token_usage,
    };
  } catch (error) {
    return {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId: input.runId,
      fixtureId: input.fixture.id,
      section: input.fixture.section,
      category: input.fixture.category,
      repetition: 1,
      model: input.model,
      modelVersion: input.model,
      promptHash: hashText(input.fixture.prompt),
      collectedAtIso: new Date().toISOString(),
      durationMs: 0,
      status: "infrastructure_error",
      output: "",
      error: `Frozen historical reference unavailable: ${error instanceof Error ? error.message : String(error)}`,
      failureStage: "pre_order",
      source: "frozen_reference",
      runtimePath: "direct_model_api",
      commitHash: input.commitHash,
    };
  }
}

async function collectOpenAI(
  input: {
    runId: string;
    fixture: UnifiedBenchmarkFixture;
    repetition: number;
    model: Exclude<ModelId, "resonance">;
    commitHash: string;
  },
  startedAt: number,
): Promise<UnifiedCollectedAnswer> {
  const url = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const local = url.includes("localhost") || url.includes("127.0.0.1");
  const key = process.env.OPENAI_API_KEY ?? (local ? "local-proxy" : undefined);
  if (!key) throw new BenchmarkPreOrderError("OPENAI_API_KEY not set");
  const response = await requestJson<any>({
    url,
    method: "POST",
    body: {
      model: input.model,
      messages: [{ role: "user", content: input.fixture.prompt }],
      max_completion_tokens: 4096,
    },
    headers: { Authorization: `Bearer ${key}` },
  });
  if (response.status >= 400 || response.body?.error) {
    throw new Error(response.body?.error?.message ?? `OpenAI returned ${response.status}`);
  }
  const output = response.body?.choices?.[0]?.message?.content ?? "";
  if (typeof output !== "string" || output.trim().length === 0) throw new Error("OpenAI returned empty output");
  return baseAnswer(input, startedAt, {
    status: "answered",
    output,
    error: null,
    modelVersion: response.body?.model ?? input.model,
    tokenUsage: response.body?.usage
      ? {
          prompt: Number(response.body.usage.prompt_tokens ?? 0),
          completion: Number(response.body.usage.completion_tokens ?? 0),
        }
      : undefined,
  });
}

async function collectAnthropic(
  input: {
    runId: string;
    fixture: UnifiedBenchmarkFixture;
    repetition: number;
    model: Exclude<ModelId, "resonance">;
    commitHash: string;
  },
  startedAt: number,
): Promise<UnifiedCollectedAnswer> {
  const key = process.env.ANTHROPIC_API_KEY ?? process.env.Anthropic_API ?? process.env.ANTHROPIC_API;
  if (!key) throw new BenchmarkPreOrderError("Anthropic API key not set");
  const model = input.model === "claude-sonnet-4-5" ? "claude-sonnet-4-5-20250929" : "claude-3-5-sonnet-latest";
  const response = await requestJson<any>({
    url: "https://api.anthropic.com/v1/messages",
    method: "POST",
    body: {
      model,
      max_tokens: 4096,
      messages: [{ role: "user", content: input.fixture.prompt }],
    },
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
  });
  if (response.status >= 400 || response.body?.error) {
    throw new Error(response.body?.error?.message ?? `Anthropic returned ${response.status}`);
  }
  const output = response.body?.content?.find((item: any) => item?.type === "text")?.text ?? "";
  if (typeof output !== "string" || output.trim().length === 0) throw new Error("Anthropic returned empty output");
  return baseAnswer(input, startedAt, {
    status: "answered",
    output,
    error: null,
    modelVersion: response.body?.model ?? model,
    tokenUsage: response.body?.usage
      ? {
          prompt: Number(response.body.usage.input_tokens ?? 0),
          completion: Number(response.body.usage.output_tokens ?? 0),
        }
      : undefined,
  });
}

async function collectGemini(
  input: {
    runId: string;
    fixture: UnifiedBenchmarkFixture;
    repetition: number;
    model: Exclude<ModelId, "resonance">;
    commitHash: string;
  },
  startedAt: number,
): Promise<UnifiedCollectedAnswer> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new BenchmarkPreOrderError("GEMINI_API_KEY not set");
  const response = await requestJson<any>({
    url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    method: "POST",
    body: {
      contents: [{ parts: [{ text: input.fixture.prompt }] }],
      generationConfig: { maxOutputTokens: 4096 },
    },
  });
  if (response.status >= 400 || response.body?.error) {
    throw new Error(response.body?.error?.message ?? `Gemini returned ${response.status}`);
  }
  const output = response.body?.candidates?.[0]?.content?.parts?.map((part: any) => part?.text ?? "").join("") ?? "";
  if (typeof output !== "string" || output.trim().length === 0) throw new Error("Gemini returned empty output");
  return baseAnswer(input, startedAt, {
    status: "answered",
    output,
    error: null,
    modelVersion: response.body?.modelVersion ?? "gemini-2.5-flash",
  });
}

function baseAnswer(
  input: {
    runId: string;
    fixture: UnifiedBenchmarkFixture;
    repetition: number;
    model: Exclude<ModelId, "resonance">;
    commitHash: string;
  },
  startedAt: number,
  result: {
    status: UnifiedCollectedAnswer["status"];
    output: string;
    error: string | null;
    modelVersion: string;
    tokenUsage?: { prompt: number; completion: number };
    failureStage?: "pre_order" | "kitchen";
  },
): UnifiedCollectedAnswer {
  return {
    schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
    runId: input.runId,
    fixtureId: input.fixture.id,
    section: input.fixture.section,
    category: input.fixture.category,
    repetition: input.repetition,
    model: input.model,
    modelVersion: result.modelVersion,
    promptHash: hashText(input.fixture.prompt),
    collectedAtIso: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    status: result.status,
    output: result.output,
    error: result.error,
    failureStage: result.status === "infrastructure_error" ? (result.failureStage ?? "kitchen") : null,
    source: "live",
    runtimePath: "direct_model_api",
    commitHash: input.commitHash,
    tokenUsage: result.tokenUsage,
  };
}

function hashText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

class BenchmarkPreOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BenchmarkPreOrderError";
  }
}
