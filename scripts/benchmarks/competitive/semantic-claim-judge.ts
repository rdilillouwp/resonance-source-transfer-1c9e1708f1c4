/**
 * Calibrated semantic-claim judge transport.
 *
 * Unlike the former Gemini-only fail-open helper, this module calls exactly the
 * judge models selected by the official calibration stage. It never substitutes
 * a different model silently. Provider failure is returned as an explicit
 * unavailable result so the scorer can mark the claim/run non-comparable.
 */

import * as http from "http";
import * as https from "https";
import type { ClaimSupportStatus } from "../../../server/lib/benchmark/control-fixture-schema";

export type SemanticJudgeFamily = "openai" | "anthropic" | "google";

export interface ClaimJudgeVerdict {
  status: ClaimSupportStatus;
  evidence_excerpt: string | null;
}

export type ClaimJudgeCallResult =
  | { ok: true; model: string; family: SemanticJudgeFamily; verdict: ClaimJudgeVerdict }
  | { ok: false; model: string; family: SemanticJudgeFamily | "unknown"; error: string };

export const SEMANTIC_JUDGE_MAX_OUTPUT_CHARS = 32_000;

/**
 * Preserve exact model-output bytes in the judge prompt. Whitespace
 * normalization would let a judge quote text that is not actually contiguous
 * in the scored output and would undermine the exact-evidence guard.
 */
export function buildSemanticJudgeOutputView(
  outputText: string,
  maxChars = SEMANTIC_JUDGE_MAX_OUTPUT_CHARS,
): string {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) {
    throw new Error(`maxChars must be a positive safe integer; received ${maxChars}`);
  }
  return outputText.slice(0, maxChars);
}

// `semantic_dispute` is a Stage-3 aggregate produced only when the two
// calibrated judges disagree.  An individual judge may not self-assign it.
const JUDGE_OUTPUT_STATUSES: readonly ClaimSupportStatus[] = [
  "supported_by_prompt",
  "required_correction",
  "explicitly_unsupported",
  "contradicted_by_fixture",
  "qualified_inference",
  "unverifiable_not_material",
  "not_a_factual_claim",
];

export function inferSemanticJudgeFamily(model: string): SemanticJudgeFamily | "unknown" {
  const normalized = model.toLowerCase().trim();
  if (/^(gpt-|o\d|chatgpt|openai)/.test(normalized)) return "openai";
  if (/^claude/.test(normalized)) return "anthropic";
  if (/^(gemini|google)/.test(normalized)) return "google";
  return "unknown";
}

function evidenceAppearsInOutput(evidence: string, outputText: string): boolean {
  // Success-like semantic fallback is allowed only when the judge copies exact
  // contiguous output bytes. Case-folding or punctuation-stripping would let a
  // judge's paraphrase rescue an answer that never made the required statement.
  return evidence.length >= 4 && outputText.includes(evidence);
}

export function parseClaimJudgeVerdict(raw: string, outputText: string): ClaimJudgeVerdict | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  let status: ClaimSupportStatus | null = null;
  let evidence: string | null = null;

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const rawStatus = typeof parsed.status === "string" ? parsed.status.trim().toLowerCase() : "";
    status = JUDGE_OUTPUT_STATUSES.find((candidate) => candidate === rawStatus) ?? null;
    evidence = typeof parsed.evidence_excerpt === "string" ? parsed.evidence_excerpt.trim() : null;
  } catch {
    const lower = cleaned.toLowerCase();
    status = JUDGE_OUTPUT_STATUSES.find((candidate) => lower === candidate || lower.startsWith(`${candidate}\n`)) ?? null;
  }

  if (!status) return null;

  // A semantic success must point to exact output bytes. This prevents a judge
  // from rescuing a bad raw answer based on its own paraphrase or world knowledge.
  if ([
    "required_correction",
    "qualified_inference",
    "supported_by_prompt",
    "unverifiable_not_material",
    "not_a_factual_claim",
  ].includes(status)) {
    if (!evidence || !evidenceAppearsInOutput(evidence, outputText)) return null;
  }

  return { status, evidence_excerpt: evidence };
}

async function postJson(
  url: string,
  body: object,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const parsed = new URL(url);
    const transport = parsed.protocol === "http:" ? http : https;
    const req = transport.request({
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === "http:" ? 80 : 443),
      path: parsed.pathname + parsed.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        ...headers,
      },
    }, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer | string) => { data += chunk.toString(); });
      res.on("end", () => {
        if ((res.statusCode ?? 500) >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 500)}`));
        } else {
          resolve(data);
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Judge request timed out after ${timeoutMs}ms`)));
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function anthropicKey(): string | undefined {
  return [process.env.ANTHROPIC_API_KEY, process.env.Anthropic_API]
    .map((value) => value?.trim())
    .find(Boolean);
}

async function callOpenAI(model: string, prompt: string): Promise<string> {
  const endpoint = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const local = endpoint.includes("localhost") || endpoint.includes("127.0.0.1");
  const key = process.env.OPENAI_API_KEY?.trim() ?? (local ? "local-proxy" : "");
  if (!key) throw new Error("OPENAI_API_KEY not set");
  const raw = await postJson(endpoint, {
    model,
    messages: [{ role: "user", content: prompt }],
    max_completion_tokens: 1200,
  }, { Authorization: `Bearer ${key}` }, 30_000);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const choices = (parsed.choices ?? []) as Array<Record<string, unknown>>;
  return String((choices[0]?.message as Record<string, unknown> | undefined)?.content ?? "");
}

async function callAnthropic(model: string, prompt: string): Promise<string> {
  const key = anthropicKey();
  if (!key) throw new Error("ANTHROPIC_API_KEY not set");
  const raw = await postJson("https://api.anthropic.com/v1/messages", {
    model,
    max_tokens: 1200,
    temperature: 0,
    messages: [{ role: "user", content: prompt }],
  }, {
    "x-api-key": key,
    "anthropic-version": "2023-06-01",
  }, 30_000);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const content = (parsed.content ?? []) as Array<Record<string, unknown>>;
  return String(content[0]?.text ?? "");
}

async function callGoogle(model: string, prompt: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY not set");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const raw = await postJson(url, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 1200 },
  }, {}, 30_000);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const candidates = (parsed.candidates ?? []) as Array<Record<string, unknown>>;
  const content = candidates[0]?.content as Record<string, unknown> | undefined;
  const parts = (content?.parts ?? []) as Array<Record<string, unknown>>;
  return String(parts[0]?.text ?? "");
}

export async function callSemanticClaimJudge(
  model: string,
  prompt: string,
  outputText: string,
): Promise<ClaimJudgeCallResult> {
  const family = inferSemanticJudgeFamily(model);
  if (family === "unknown") {
    return { ok: false, model, family, error: `Cannot infer provider family from calibrated model '${model}'` };
  }

  try {
    const raw = family === "openai"
      ? await callOpenAI(model, prompt)
      : family === "anthropic"
        ? await callAnthropic(model, prompt)
        : await callGoogle(model, prompt);
    const verdict = parseClaimJudgeVerdict(raw, outputText);
    if (!verdict) {
      return { ok: false, model, family, error: "Judge response was unparseable or lacked output-grounded evidence" };
    }
    return { ok: true, model, family, verdict };
  } catch (error) {
    return {
      ok: false,
      model,
      family,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
