import { callModel } from "./providers";
import type { ModelCallResult } from "./providers/openai";
import { detectAmbiguity } from "./ambiguity-detector";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

export type DifficultyEstimate = "trivial" | "express" | "analyze" | "deep";

export interface LiveFlag {
  id: string;
  text: string;
}

export interface LiveInputAnalysis {
  contradictions: LiveFlag[];
  assumptions: LiveFlag[];
  missingContext: LiveFlag[];
  difficultyEstimate: DifficultyEstimate;
  inevitable: boolean;
  isPersonalAdvisory: boolean;
  durationMs: number;
  skipped: boolean;
  skipReason?: string;
}

// Lightweight pattern check for personal/advisory/reflection-type input.
// Used to display the PAR point-of-use notice. Server-authoritative so the
// client never runs its own heuristics independently.
const PAR_PATTERNS: RegExp[] = [
  /\bmy (relationship|partner|ex|marriage|divorce|breakup|boyfriend|girlfriend|husband|wife|therapist|therapy|depression|anxiety|mental health|career)\b/i,
  /\b(should i|how do i|what should i do) (leave|stay|quit|end|tell|confront|forgive|move on|get help|seek help)\b/i,
  /\bi (feel|am feeling|have been feeling|don't know what to do|can't decide|need help deciding)\b/i,
  /\b(struggling|dealing) with (my|a|this|the)\b/i,
  /\b(personal|life|relationship|emotional) (advice|guidance|decision|question|situation|problem)\b/i,
];

function detectPersonalAdvisory(input: string): boolean {
  if (input.trim().length < 20) return false;
  return PAR_PATTERNS.some(p => p.test(input));
}

// Sub-1s cap per task spec. On timeout we fall back to the cheap pattern-only seeded result.
const LIVE_TIMEOUT_MS = 900;
const MIN_WORDS = 6;

class LiveInputAnalysisTimeoutError extends Error {
  constructor(public readonly timeoutMs: number) {
    super(`Live input analysis timed out after ${timeoutMs}ms`);
    this.name = "LiveInputAnalysisTimeoutError";
  }
}

async function runLiveAnalysisWithAbortTimeout<T>(
  execute: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await execute(controller.signal);
  } catch (err) {
    if (timedOut) throw new LiveInputAnalysisTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const SYSTEM_PROMPT = `You are a fast pre-submission analyzer for a decision-support system.
Given an in-progress user prompt, scan for:
- "contradictions": opposing premises or goals stated in the same prompt (e.g., "maximize growth AND avoid all risk")
- "assumptions": implicit assumptions the user is making that the analysis would silently inherit
- "missingContext": specific concrete information whose absence would materially weaken the analysis (e.g., "current valuation", "timeline")

Also estimate "difficultyEstimate" — one of "trivial", "express", "analyze", "deep" — based on how much structured reasoning the prompt will require.
Set "inevitable" to true ONLY when the prompt's outcome is structurally pre-determined (e.g., a tautology, a math fact). Default false.

Rules:
- Each list: 0-3 items max. Each item ≤ 90 chars, concrete, not generic.
- Return [] for any list when nothing genuine is found. Do not invent flags.
- No format/style commentary. No restating the prompt.

Respond with ONLY valid JSON, no markdown:
{
  "contradictions": [{"id":"c1","text":"..."}],
  "assumptions":   [{"id":"a1","text":"..."}],
  "missingContext":[{"id":"m1","text":"..."}],
  "difficultyEstimate": "express",
  "inevitable": false
}`;

function emptyResult(startMs: number, reason?: string, input = ""): LiveInputAnalysis {
  return {
    contradictions: [],
    assumptions: [],
    missingContext: [],
    difficultyEstimate: "express",
    inevitable: false,
    isPersonalAdvisory: detectPersonalAdvisory(input),
    durationMs: Date.now() - startMs,
    skipped: !!reason,
    skipReason: reason,
  };
}

function clampList(arr: unknown, prefix: string): LiveFlag[] {
  if (!Array.isArray(arr)) return [];
  const out: LiveFlag[] = [];
  for (let i = 0; i < arr.length && out.length < 3; i++) {
    const item = arr[i] as { id?: unknown; text?: unknown } | string | null;
    if (!item) continue;
    let text: string;
    let id: string;
    if (typeof item === "string") {
      text = item;
      id = `${prefix}${out.length + 1}`;
    } else {
      text = typeof item.text === "string" ? item.text : "";
      id = typeof item.id === "string" && item.id ? item.id : `${prefix}${out.length + 1}`;
    }
    text = text.trim().slice(0, 200);
    if (!text) continue;
    out.push({ id, text });
  }
  return out;
}

function normalizeDifficulty(v: unknown): DifficultyEstimate {
  if (v === "trivial" || v === "express" || v === "analyze" || v === "deep") return v;
  return "express";
}

function parseJson<T>(content: string, fallback: T): T {
  try {
    const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    return JSON.parse(cleaned) as T;
  } catch (err: unknown) {
    console.warn('[LIVE-INPUT-ANALYZER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    const match = content.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]) as T; } catch { return fallback; }
    }
    return fallback;
  }
}

export async function analyzeLiveInput(input: string): Promise<LiveInputAnalysis> {
  const startMs = Date.now();
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  if (wordCount < MIN_WORDS) {
    return emptyResult(startMs, "Input too short", trimmed);
  }

  // Cheap pattern signals (instant) — seed the result so users see something even if LLM is slow.
  const ambiguity = detectAmbiguity(trimmed);
  const seededContradictions: LiveFlag[] = [];
  const seededAssumptions: LiveFlag[] = [];
  for (const sig of ambiguity.signals.slice(0, 2)) {
    if (sig.type === "contradiction" || sig.type === "paradox") {
      seededContradictions.push({ id: `cp${seededContradictions.length + 1}`, text: `Pattern: ${sig.type.replace("_", " ")} — "${sig.matchedPattern.slice(0, 60)}"` });
    } else if (sig.type === "self_reference" || sig.type === "intent_ambiguity") {
      seededAssumptions.push({ id: `ap${seededAssumptions.length + 1}`, text: `Pattern: ${sig.type.replace("_", " ")} detected` });
    }
  }

  try {
    const result = await runLiveAnalysisWithAbortTimeout<ModelCallResult>(
      signal => callModel({
        provider: "openai",
        model: OPENAI_MINI_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: trimmed.slice(0, 2000) },
        ],
        maxTokens: 400,
        skipInspection: true,
        signal,
      }),
      LIVE_TIMEOUT_MS,
    );

    const parsed = parseJson<{
      contradictions?: unknown;
      assumptions?: unknown;
      missingContext?: unknown;
      difficultyEstimate?: unknown;
      inevitable?: unknown;
    }>(result.output, {});

    const dedupeFlags = (flags: LiveFlag[]): LiveFlag[] => {
      const seen = new Set<string>();
      const out: LiveFlag[] = [];
      for (const f of flags) {
        const key = f.text.toLowerCase().replace(/\s+/g, " ").trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(f);
      }
      return out;
    };
    const contradictions = dedupeFlags([...seededContradictions, ...clampList(parsed.contradictions, "c")]).slice(0, 3);
    const assumptions = dedupeFlags([...seededAssumptions, ...clampList(parsed.assumptions, "a")]).slice(0, 3);
    const missingContext = dedupeFlags(clampList(parsed.missingContext, "m"));

    return {
      contradictions,
      assumptions,
      missingContext,
      difficultyEstimate: normalizeDifficulty(parsed.difficultyEstimate),
      inevitable: parsed.inevitable === true,
      isPersonalAdvisory: detectPersonalAdvisory(trimmed),
      durationMs: Date.now() - startMs,
      skipped: false,
    };
  } catch (err) {
    if (err instanceof LiveInputAnalysisTimeoutError) {
      return {
        ...emptyResult(startMs, "LLM timeout", trimmed),
        contradictions: seededContradictions,
        assumptions: seededAssumptions,
        skipped: false,
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[LIVE-INPUT-ANALYZER] Error:", msg);
    return {
      ...emptyResult(startMs, `error: ${msg}`, trimmed),
      contradictions: seededContradictions,
      assumptions: seededAssumptions,
      skipped: seededContradictions.length === 0 && seededAssumptions.length === 0,
    };
  }
}
