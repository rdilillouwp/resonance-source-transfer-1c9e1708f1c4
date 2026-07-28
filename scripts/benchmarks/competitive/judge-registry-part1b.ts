/**
 * Part 1B — Multi-family judge registry with hard exclusion.
 *
 * Three judge families: OpenAI, Anthropic, Google.
 * The producing provider family is HARD EXCLUDED from the judge panel.
 * Falling back to the producing provider under any condition is forbidden.
 * If fewer than two independent families are available, the cell is `unscored`.
 *
 * Transport specifications per family:
 *   OpenAI:    POST /v1/chat/completions (or OPENAI_COMPLETIONS_URL)
 *   Anthropic: POST https://api.anthropic.com/v1/messages
 *   Google:    POST https://generativelanguage.googleapis.com/v1beta/models/:model:generateContent
 */

import * as https from "https";
import * as http from "http";
import { parsePart1BJudgeJson } from "./rubric-part1b";
import type { Part1BJudgeResult } from "./rubric-part1b";

export type JudgeFamily = "openai" | "anthropic" | "google";

/** Normalize a raw provider string to a canonical family. */
export function normalizeProviderFamily(raw: string | null | undefined): JudgeFamily | "unknown" {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase().trim();
  if (lower === "openai") return "openai";
  if (lower === "anthropic") return "anthropic";
  if (lower === "google" || lower === "gemini") return "google";
  return "unknown";
}

/** Normalize ModelId (for competitor models) to producer family. */
export function modelIdToProducerFamily(modelId: string): JudgeFamily | "unknown" {
  if (modelId === "gpt-5" || modelId === "gpt-4.1") return "openai";
  if (modelId === "claude-sonnet-4-5" || modelId === "claude-3-5-sonnet") return "anthropic";
  if (modelId === "gemini-2.5-flash" || modelId === "gemini-3.5-flash") return "google";
  if (modelId === "resonance") return "unknown"; // determined from receipt
  return "unknown";
}

export interface JudgeSpec {
  family: JudgeFamily;
  model: string;
  endpoint: string;
}

export interface JudgePanel {
  judge_a: JudgeSpec;
  judge_b: JudgeSpec;
}

const OPENAI_DEFAULT_JUDGE = "gpt-5-mini";
const ANTHROPIC_DEFAULT_JUDGE = "claude-sonnet-4-5";
const ANTHROPIC_FALLBACK_JUDGE = "claude-haiku-4-5";
/** Priority waterfall — tried in order on model-not-found / deprecated errors. */
const GOOGLE_JUDGE_MODEL_PRIORITY = [
  "gemini-2.5-flash",
  "gemini-2.0-flash-001",
  "gemini-1.5-flash",
];
const GOOGLE_DEFAULT_JUDGE = GOOGLE_JUDGE_MODEL_PRIORITY[0]!;

/** Fixed producer → panel mapping. Hard exclusion of producing family. */
export function selectJudgePanel(producerFamily: JudgeFamily | "unknown" | null): JudgePanel | null {
  const openaiEndpoint = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const anthropicEndpoint = "https://api.anthropic.com/v1/messages";
  const googleBaseEndpoint = "https://generativelanguage.googleapis.com/v1beta/models";

  const openaiSpec: JudgeSpec = {
    family: "openai",
    model: OPENAI_DEFAULT_JUDGE,
    endpoint: openaiEndpoint,
  };
  const anthropicSpec: JudgeSpec = {
    family: "anthropic",
    model: ANTHROPIC_DEFAULT_JUDGE,
    endpoint: anthropicEndpoint,
  };
  const googleSpec: JudgeSpec = {
    family: "google",
    model: GOOGLE_DEFAULT_JUDGE,
    endpoint: `${googleBaseEndpoint}/${GOOGLE_DEFAULT_JUDGE}:generateContent`,
  };

  if (!producerFamily || producerFamily === "unknown") return null;

  switch (producerFamily) {
    case "openai":
      return { judge_a: anthropicSpec, judge_b: googleSpec };
    case "anthropic":
      return { judge_a: openaiSpec, judge_b: googleSpec };
    case "google":
      return { judge_a: openaiSpec, judge_b: anthropicSpec };
    default:
      return null;
  }
}

/** Resolve Anthropic API key from env (accepts multiple aliases). */
function getAnthropicKey(): string | undefined {
  for (const raw of [
    process.env.ANTHROPIC_API_KEY,
    process.env.Anthropic_API,
    process.env.ANTHROPIC_API,
  ]) {
    const trimmed = raw?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

/** Check that required API keys are present for all three families. */
export function checkRequiredKeys(): { missing: JudgeFamily[] } {
  const missing: JudgeFamily[] = [];
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const isLocalProxy = (process.env.OPENAI_COMPLETIONS_URL ?? "").includes("localhost") ||
    (process.env.OPENAI_COMPLETIONS_URL ?? "").includes("127.0.0.1");
  if (!openaiKey && !isLocalProxy) missing.push("openai");
  if (!getAnthropicKey()) missing.push("anthropic");
  if (!process.env.GEMINI_API_KEY?.trim()) missing.push("google");
  return { missing };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function httpPostRaw(url: string, body: object, headers: Record<string, string>, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        ...headers,
      },
    };
    const transport = urlObj.protocol === "http:" ? http : https;
    const req = transport.request(options, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => resolve(data));
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`Judge request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

async function callOpenAIJudge(spec: JudgeSpec, systemPrompt: string, userPrompt: string): Promise<Part1BJudgeResult> {
  const isLocalProxy = spec.endpoint.includes("localhost") || spec.endpoint.includes("127.0.0.1");
  const apiKey = process.env.OPENAI_API_KEY ?? (isLocalProxy ? "local-proxy" : "");
  if (!apiKey) throw new Error("OPENAI_API_KEY not set");

  // gpt-5-mini is a reasoning model: it consumes reasoning tokens internally before
  // emitting any content. 1024 tokens is exhausted by thinking alone (empty output).
  // Must use 4096+ to leave room for actual JSON response content.
  const body: Record<string, unknown> = {
    model: spec.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    max_completion_tokens: 4096,
  };

  let lastErr: Error = new Error("no attempts");
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await httpPostRaw(spec.endpoint, body, { Authorization: `Bearer ${apiKey}` }, 30000);
      const resp = JSON.parse(raw) as Record<string, unknown>;
      if ((resp as Record<string, unknown>).error) {
        const errObj = (resp as Record<string, Record<string, unknown>>).error;
        throw new Error(`OpenAI judge error: ${String(errObj.message ?? JSON.stringify(errObj))}`);
      }
      const choices = (resp as Record<string, unknown[]>).choices ?? [];
      const content = ((choices[0] as Record<string, Record<string, string>>)?.message)?.content ?? "";
      if (!content && attempt < 2) {
        await sleep(1000);
        continue;
      }
      return parsePart1BJudgeJson(content);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2 && isServerError(lastErr.message)) {
        await sleep(2000);
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr;
}

async function callAnthropicJudge(spec: JudgeSpec, systemPrompt: string, userPrompt: string): Promise<Part1BJudgeResult> {
  const apiKey = getAnthropicKey();
  if (!apiKey) throw new Error("No Anthropic API key set (ANTHROPIC_API_KEY / Anthropic_API)");

  const tryModel = async (model: string): Promise<Part1BJudgeResult> => {
    const body = {
      model,
      max_tokens: 1024,
      temperature: 0,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    };
    const raw = await httpPostRaw(spec.endpoint, body, {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }, 30000);
    const resp = JSON.parse(raw) as Record<string, unknown>;
    if ((resp as Record<string, unknown>).error) {
      const errObj = (resp as Record<string, Record<string, unknown>>).error;
      throw new Error(`Anthropic judge error: ${String(errObj.message ?? JSON.stringify(errObj))}`);
    }
    const content: string = ((resp as Record<string, Array<Record<string, string>>>).content?.[0])?.text ?? "";
    return parsePart1BJudgeJson(content);
  };

  let lastErr: Error = new Error("no attempts");
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await tryModel(spec.model);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      const msg = lastErr.message;
      // Fall back within Anthropic family on model-not-found or JSON parse errors
      // (some models embed unescaped quotes in evidence strings; fallback produces cleaner JSON)
      const isJsonParseErr = msg.includes("JSON") || msg.includes("position") || msg.startsWith("Expected");
      if ((isModelNotFound(msg) || isJsonParseErr) && spec.model !== ANTHROPIC_FALLBACK_JUDGE) {
        try {
          return await tryModel(ANTHROPIC_FALLBACK_JUDGE);
        } catch (fallbackErr) {
          lastErr = fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
        }
      }
      if (attempt < 2 && isServerError(msg)) {
        await sleep(2000);
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr;
}

async function callGoogleJudge(spec: JudgeSpec, systemPrompt: string, userPrompt: string): Promise<Part1BJudgeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");

  const googleBaseEndpoint = "https://generativelanguage.googleapis.com/v1beta/models";
  const combinedPrompt = `${systemPrompt}\n\n${userPrompt}`;
  const body = {
    contents: [{ role: "user", parts: [{ text: combinedPrompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 4096 },
  };

  // Build a deduplicated priority list: primary model first, then the rest of the waterfall.
  const modelQueue = [
    spec.model,
    ...GOOGLE_JUDGE_MODEL_PRIORITY.filter((m) => m !== spec.model),
  ];

  let lastErr: Error = new Error("no attempts");
  for (const model of modelQueue) {
    const url = `${googleBaseEndpoint}/${model}:generateContent?key=${apiKey}`;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const raw = await httpPostRaw(url, body, {}, 30000);
        const resp = JSON.parse(raw) as Record<string, unknown>;
        if ((resp as Record<string, unknown>).error) {
          const errObj = (resp as Record<string, Record<string, unknown>>).error;
          throw new Error(`Google judge error: ${String(errObj.message ?? JSON.stringify(errObj))}`);
        }
        const candidates = (resp as Record<string, Array<Record<string, unknown>>>).candidates ?? [];
        const content = ((candidates[0] as Record<string, Record<string, Array<Record<string, string>>>>)
          ?.content?.parts?.[0])?.text ?? "";
        if (!content && attempt < 2) {
          await sleep(1000);
          continue;
        }
        return parsePart1BJudgeJson(content);
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        const msg = lastErr.message;
        // On model-deprecated / not-found, break inner retry loop and try next model.
        if (isModelNotFound(msg)) break;
        if (attempt < 2 && isServerError(msg)) {
          await sleep(2000);
          continue;
        }
        throw lastErr;
      }
    }
  }
  throw lastErr;
}

function isServerError(msg: string): boolean {
  return /5\d\d|server error|internal error|timeout|service unavailable/i.test(msg);
}

function isModelNotFound(msg: string): boolean {
  return /model_not_found|does not exist|no such model|not found|no longer available|deprecated|404/i.test(msg);
}

/**
 * Call one judge from the specified family.
 * Throws if the call fails after retries.
 */
export async function callJudge(
  spec: JudgeSpec,
  systemPrompt: string,
  userPrompt: string,
): Promise<Part1BJudgeResult> {
  switch (spec.family) {
    case "openai":
      return callOpenAIJudge(spec, systemPrompt, userPrompt);
    case "anthropic":
      return callAnthropicJudge(spec, systemPrompt, userPrompt);
    case "google":
      return callGoogleJudge(spec, systemPrompt, userPrompt);
    default:
      throw new Error(`Unknown judge family: ${String(spec.family)}`);
  }
}

/**
 * Type for a mockable judge call function (used in calibration and tests).
 * Receives family, model, systemPrompt, userPrompt; returns Part1BJudgeResult.
 */
export type JudgeCallFn = (
  spec: JudgeSpec,
  systemPrompt: string,
  userPrompt: string,
) => Promise<Part1BJudgeResult>;

// ── Pre-flight probe utilities ────────────────────────────────────────────

export interface JudgeFamilyProbeResult {
  family: JudgeFamily;
  /** true if at least one model in this family responded successfully */
  available: boolean;
  /** the first model that succeeded; null if all failed */
  adoptedModel: string | null;
  /** all models attempted during the probe */
  triedModels: string[];
  /**
   * Error per model (key = model name) or `_family` for family-level errors
   * (e.g. missing API key, connection refused before trying any model).
   */
  errors: Record<string, string>;
}

/** Minimal probe body used for Google pre-flight. */
const PROBE_BODY_GOOGLE = {
  contents: [{ role: "user", parts: [{ text: "Reply with 'ok'." }] }],
  generationConfig: { temperature: 0, maxOutputTokens: 16 },
};

/**
 * Probe the Google judge waterfall — tries each model in GOOGLE_JUDGE_MODEL_PRIORITY
 * in order and returns on the first successful response.
 *
 * A quota-exhaustion (429) or auth (401) error stops the waterfall immediately
 * because those errors apply to the key, not to the model. A model-not-found
 * (404) advances to the next model.
 */
export async function probeGoogleJudgeWaterfall(): Promise<JudgeFamilyProbeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      family: "google",
      available: false,
      adoptedModel: null,
      triedModels: [],
      errors: { _family: "GEMINI_API_KEY not set" },
    };
  }

  const googleBaseEndpoint = "https://generativelanguage.googleapis.com/v1beta/models";
  const triedModels: string[] = [];
  const errors: Record<string, string> = {};

  for (const model of GOOGLE_JUDGE_MODEL_PRIORITY) {
    triedModels.push(model);
    const url = `${googleBaseEndpoint}/${model}:generateContent?key=${apiKey}`;
    try {
      const raw = await httpPostRaw(url, PROBE_BODY_GOOGLE, {}, 20000);
      const resp = JSON.parse(raw) as Record<string, unknown>;
      if ((resp as Record<string, unknown>).error) {
        const errObj = (resp as Record<string, Record<string, unknown>>).error;
        const errMsg = String(errObj.message ?? JSON.stringify(errObj));
        errors[model] = errMsg;
        // Quota / auth errors are key-level — stop immediately, don't try more models.
        if (!isModelNotFound(errMsg)) break;
        continue;
      }
      // Any successful response (candidates present or empty) means the model is reachable.
      return { family: "google", available: true, adoptedModel: model, triedModels, errors };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      errors[model] = errMsg;
      // Stop on quota / auth / connection errors — trying the next model won't help.
      if (!isModelNotFound(errMsg)) break;
    }
  }

  return { family: "google", available: false, adoptedModel: null, triedModels, errors };
}

/** Probe the OpenAI judge (single model, no waterfall). */
export async function probeOpenAIJudge(): Promise<JudgeFamilyProbeResult> {
  const endpoint = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const isLocalProxy = endpoint.includes("localhost") || endpoint.includes("127.0.0.1");
  const apiKey = process.env.OPENAI_API_KEY?.trim() ?? (isLocalProxy ? "local-proxy" : "");
  if (!apiKey) {
    return {
      family: "openai",
      available: false,
      adoptedModel: null,
      triedModels: [],
      errors: { _family: "OPENAI_API_KEY not set" },
    };
  }

  const model = OPENAI_DEFAULT_JUDGE;
  try {
    const raw = await httpPostRaw(
      endpoint,
      {
        model,
        messages: [{ role: "user", content: "Reply with 'ok'." }],
        max_completion_tokens: 16,
      },
      { Authorization: `Bearer ${apiKey}` },
      20000,
    );
    const resp = JSON.parse(raw) as Record<string, unknown>;
    if ((resp as Record<string, unknown>).error) {
      const errObj = (resp as Record<string, Record<string, unknown>>).error;
      return {
        family: "openai",
        available: false,
        adoptedModel: null,
        triedModels: [model],
        errors: { [model]: String(errObj.message ?? JSON.stringify(errObj)) },
      };
    }
    return { family: "openai", available: true, adoptedModel: model, triedModels: [model], errors: {} };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      family: "openai",
      available: false,
      adoptedModel: null,
      triedModels: [model],
      errors: { [model]: errMsg },
    };
  }
}

/** Probe the Anthropic judge (tries primary, then fallback model). */
export async function probeAnthropicJudge(): Promise<JudgeFamilyProbeResult> {
  const apiKey = getAnthropicKey();
  if (!apiKey) {
    return {
      family: "anthropic",
      available: false,
      adoptedModel: null,
      triedModels: [],
      errors: { _family: "No Anthropic key set (ANTHROPIC_API_KEY / Anthropic_API)" },
    };
  }

  const modelsToTry = [ANTHROPIC_DEFAULT_JUDGE, ANTHROPIC_FALLBACK_JUDGE];
  const triedModels: string[] = [];
  const errors: Record<string, string> = {};

  for (const model of modelsToTry) {
    triedModels.push(model);
    try {
      const raw = await httpPostRaw(
        "https://api.anthropic.com/v1/messages",
        {
          model,
          max_tokens: 16,
          temperature: 0,
          messages: [{ role: "user", content: "Reply with 'ok'." }],
        },
        { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        20000,
      );
      const resp = JSON.parse(raw) as Record<string, unknown>;
      if ((resp as Record<string, unknown>).error) {
        const errObj = (resp as Record<string, Record<string, unknown>>).error;
        const errMsg = String(errObj.message ?? JSON.stringify(errObj));
        errors[model] = errMsg;
        if (!isModelNotFound(errMsg)) break;
        continue;
      }
      return { family: "anthropic", available: true, adoptedModel: model, triedModels, errors };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      errors[model] = errMsg;
      if (!isModelNotFound(errMsg)) break;
    }
  }

  return { family: "anthropic", available: false, adoptedModel: null, triedModels, errors };
}

/**
 * Run pre-flight probes for each requested judge family in parallel.
 * Returns one result per family, in the same order as `families`.
 */
export async function runJudgePreflight(families: JudgeFamily[]): Promise<JudgeFamilyProbeResult[]> {
  const probes = families.map((family) => {
    switch (family) {
      case "openai":    return probeOpenAIJudge();
      case "anthropic": return probeAnthropicJudge();
      case "google":    return probeGoogleJudgeWaterfall();
      default:          return Promise.resolve<JudgeFamilyProbeResult>({
        family,
        available: false,
        adoptedModel: null,
        triedModels: [],
        errors: { _family: `Unknown family: ${String(family)}` },
      });
    }
  });
  return Promise.all(probes);
}
