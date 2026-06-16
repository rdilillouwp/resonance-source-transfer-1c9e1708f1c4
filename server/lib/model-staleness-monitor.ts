// Task #1934 — Model Staleness Monitor.
//
// Polls OpenAI, Anthropic, and Gemini model-listing APIs daily, compares
// available models against PROVIDER_DEFAULT_MODELS, and writes a
// system_alert row when a newer model appears to be available.
//
// Design constraints:
//  - Notification only — never auto-switches models.
//  - Conservative detection: false positives are fine, false negatives are not.
//  - Non-blocking: scheduleModelStalenessCheck() fires after server bind.
//  - Silent: all errors are caught and logged; never throws.
//  - In-memory last-check result is kept so the admin panel can read it
//    without a DB round-trip on every page load.
//
// Alert semantics:
//  - Only one undismissed `update_available` row per provider at a time.
//  - When a provider becomes up-to-date, any existing `update_available`
//    alert is dismissed and replaced by an `up_to_date` sentinel for
//    last-checked display purposes.
//  - `getActiveModelAlerts()` returns ONLY `update_available` rows —
//    never up_to_date sentinels — so the admin panel shows alerts only
//    when there is genuinely something to action.
//  - Dismiss just dismisses; it does NOT re-run the staleness check.

import { PROVIDER_DEFAULT_MODELS, resolveServerApiKey } from "./runtime/providers/index";
import { registerWorker } from "./background";
import { db } from "../db";
import { systemAlerts } from "@shared/schema";
import { eq, and, isNull, desc } from "drizzle-orm";

export interface ModelStalenessProviderResult {
  provider: string;
  currentModel: string;
  status: "up_to_date" | "update_available" | "check_failed" | "unconfigured";
  detectedNewerModel: string | null;
  availableModels: string[];
  checkedAt: string;
  error: string | null;
}

export interface ModelStalenessCheckResult {
  openai: ModelStalenessProviderResult;
  anthropic: ModelStalenessProviderResult;
  gemini: ModelStalenessProviderResult;
  lastCheckedAt: string;
}

// Serialised shape returned by the API for active alerts.
// Named to match the DB column names so client and server agree.
export interface ActiveModelAlertDto {
  id: number;
  alertType: string;
  provider: string;
  currentModel: string;
  detectedModel: string | null;
  detectedAt: string;
  dismissedAt: string | null;
  lastCheckedAt: string;
  checkStatus: string;
  createdAt: string;
}

let _lastResult: ModelStalenessCheckResult | null = null;

export function getLastModelStalenessResult(): ModelStalenessCheckResult | null {
  return _lastResult;
}

// ─── Provider model-list fetchers ────────────────────────────────────────────

interface OpenAIModelEntry {
  id: string;
  created: number;
}

async function fetchOpenAIModelsWithMetadata(): Promise<OpenAIModelEntry[]> {
  const replitApiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const replitBaseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const directKey = process.env.OpenAI ?? process.env.OPENAI_API_KEY;
  const apiKey = replitApiKey ?? directKey;
  const baseURL = (replitApiKey && replitBaseURL) ? replitBaseURL : "https://api.openai.com/v1";

  if (!apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseURL}/models`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data = await response.json() as { data?: { id: string; created?: number }[] };
    return (data.data ?? [])
      .filter(m => typeof m.id === "string")
      .map(m => ({ id: m.id, created: m.created ?? 0 }));
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function fetchAnthropicModels(): Promise<string[]> {
  const apiKey = resolveServerApiKey("anthropic");
  if (!apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch("https://api.anthropic.com/v1/models", {
      method: "GET",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const data = await response.json() as { data?: { id: string }[] };
    return (data.data ?? [])
      .filter(m => typeof m.id === "string")
      .map(m => m.id);
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function fetchGeminiModels(): Promise<string[]> {
  const apiKey = resolveServerApiKey("gemini");
  if (!apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=100`,
      { method: "GET", signal: controller.signal },
    );
    clearTimeout(timer);
    if (!response.ok) return [];
    const data = await response.json() as { models?: { name: string; displayName?: string }[] };
    return (data.models ?? [])
      .filter(m => typeof m.name === "string")
      .map(m => {
        const name = m.name;
        return name.startsWith("models/") ? name.slice("models/".length) : name;
      });
  } catch {
    clearTimeout(timer);
    return [];
  }
}

// ─── Staleness detection logic ────────────────────────────────────────────────

// Extract model family prefix for grouping (e.g. "gpt-4o" from "gpt-4o-2024-11-20").
function getOpenAIFamily(modelId: string): string {
  if (modelId.startsWith("gpt-4o")) return "gpt-4o";
  if (modelId.startsWith("gpt-4")) return "gpt-4";
  if (modelId.startsWith("gpt-3.5")) return "gpt-3.5";
  if (modelId.startsWith("o1")) return "o1";
  if (modelId.startsWith("o3")) return "o3";
  return modelId.split("-")[0] ?? modelId;
}

// Family rank — higher value = newer/more capable family.
const OPENAI_FAMILY_RANK: Record<string, number> = {
  "o3": 45, "gpt-4o": 40, "o1": 35, "gpt-4": 30, "gpt-3.5": 20,
};

// detectNewerOpenAI uses `created` timestamps (Unix epoch, from the API) for
// same-family ranking, falling back to numeric-version comparison when `created`
// is 0 for entries returned by the Replit proxy which may omit the field.
function detectNewerOpenAI(current: string, available: OpenAIModelEntry[]): string | null {
  const currentFamily = getOpenAIFamily(current);
  const currentRank = OPENAI_FAMILY_RANK[currentFamily] ?? 0;

  // Find the current model's created timestamp so we can compare within family.
  const currentEntry = available.find(e => e.id === current);
  const currentCreated = currentEntry?.created ?? 0;

  let bestCandidate: string | null = null;
  let bestCreated = currentCreated;
  let bestVersionNewer = false;

  for (const entry of available) {
    const mFamily = getOpenAIFamily(entry.id);
    const mRank = OPENAI_FAMILY_RANK[mFamily] ?? 0;

    // Cross-family: strictly higher rank is unambiguously newer.
    if (mRank > currentRank) {
      return entry.id;
    }

    // Same family: prefer `created` timestamp; fall back to version segments.
    if (mFamily !== currentFamily) continue;

    if (currentCreated > 0 && entry.created > 0) {
      // Both have real timestamps — use them.
      if (entry.created > bestCreated) {
        bestCreated = entry.created;
        bestCandidate = entry.id;
        bestVersionNewer = true;
      }
    } else {
      // Fallback: extract numeric segments for comparison.
      const currentSegs = extractVersionSegments(current);
      const entrySegs = extractVersionSegments(entry.id);
      if (versionIsNewer(entrySegs, currentSegs) && !bestVersionNewer) {
        bestCandidate = entry.id;
      }
    }
  }

  return bestCandidate;
}

// Extract numeric version segments from a model ID for comparison.
function extractVersionSegments(modelId: string): number[] {
  const nums = modelId.match(/\d+/g);
  return (nums ?? []).map(n => parseInt(n, 10));
}

// Compare two version arrays lexicographically.
function versionIsNewer(a: number[], b: number[]): boolean {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

// Program/restricted-access model names that appear in the Anthropic models list
// but require special enrollment and return HTTP 404 on actual API calls.
// Flagging these as "update_available" causes the system to adopt an inaccessible model.
const ANTHROPIC_RESTRICTED_FAMILIES = ["fable", "mythos", "sonnet-4-sonnet", "preview"];

function detectNewerAnthropic(current: string, available: string[]): string | null {
  const currentVer = extractVersionSegments(current);
  let bestCandidate: string | null = null;
  let bestVer = currentVer;
  for (const model of available) {
    if (!model.startsWith("claude")) continue;
    // Skip program/restricted models — they appear in the list but are not
    // accessible via the standard API (return 404 on actual calls).
    if (ANTHROPIC_RESTRICTED_FAMILIES.some(f => model.toLowerCase().includes(f))) continue;
    const ver = extractVersionSegments(model);
    if (versionIsNewer(ver, bestVer)) {
      bestVer = ver;
      bestCandidate = model;
    }
  }
  return bestCandidate;
}

function detectNewerGemini(current: string, available: string[]): string | null {
  const currentVer = extractVersionSegments(current);
  let bestCandidate: string | null = null;
  let bestVer = currentVer;
  for (const model of available) {
    if (!model.startsWith("gemini")) continue;
    if (model.includes("exp") || model.includes("preview")) continue;
    const ver = extractVersionSegments(model);
    if (versionIsNewer(ver, bestVer)) {
      bestVer = ver;
      bestCandidate = model;
    }
  }
  return bestCandidate;
}

// ─── DB persistence ───────────────────────────────────────────────────────────

// Dismiss any existing undismissed alert for this provider, then insert a new
// `update_available` row with the detected model.
async function upsertProviderAlert(
  provider: string,
  currentModel: string,
  detectedModel: string,
): Promise<void> {
  await db
    .update(systemAlerts)
    .set({ dismissedAt: new Date() })
    .where(and(
      eq(systemAlerts.provider, provider),
      eq(systemAlerts.alertType, "model_staleness"),
      isNull(systemAlerts.dismissedAt),
    ));
  await db.insert(systemAlerts).values({
    alertType: "model_staleness",
    provider,
    currentModel,
    detectedModel,
    detectedAt: new Date(),
    lastCheckedAt: new Date(),
    checkStatus: "update_available",
  });
}

// When a provider is up-to-date:
//  1. Dismiss any lingering `update_available` alert — the model was upgraded.
//  2. Upsert (or insert) an `up_to_date` sentinel row for last-checked tracking.
//     The sentinel is filtered OUT by getActiveModelAlerts(); it is only used
//     for the lastCheckedAt display in the UI.
async function updateProviderCheckTimestamp(provider: string, currentModel: string): Promise<void> {
  const now = new Date();

  // Dismiss any outstanding update_available alert for this provider.
  await db
    .update(systemAlerts)
    .set({ dismissedAt: now })
    .where(and(
      eq(systemAlerts.provider, provider),
      eq(systemAlerts.alertType, "model_staleness"),
      eq(systemAlerts.checkStatus, "update_available"),
      isNull(systemAlerts.dismissedAt),
    ));

  // Find an existing undismissed up_to_date sentinel to update, or insert one.
  const existing = await db
    .select({ id: systemAlerts.id })
    .from(systemAlerts)
    .where(and(
      eq(systemAlerts.provider, provider),
      eq(systemAlerts.alertType, "model_staleness"),
      eq(systemAlerts.checkStatus, "up_to_date"),
      isNull(systemAlerts.dismissedAt),
    ))
    .orderBy(desc(systemAlerts.createdAt))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(systemAlerts)
      .set({ lastCheckedAt: now, currentModel })
      .where(eq(systemAlerts.id, existing[0].id));
  } else {
    await db.insert(systemAlerts).values({
      alertType: "model_staleness",
      provider,
      currentModel,
      detectedModel: currentModel,
      detectedAt: now,
      lastCheckedAt: now,
      checkStatus: "up_to_date",
    });
  }
}

// Dismiss just dismisses. It does NOT re-run a staleness check — that would
// immediately recreate the alert if the model hasn't changed. The admin can
// click "Check Now" separately if they want a fresh result.
export async function dismissModelAlert(provider: string): Promise<void> {
  await db
    .update(systemAlerts)
    .set({ dismissedAt: new Date() })
    .where(and(
      eq(systemAlerts.provider, provider),
      eq(systemAlerts.alertType, "model_staleness"),
      isNull(systemAlerts.dismissedAt),
    ));
}

// ─── Active-alerts query (for admin API) ──────────────────────────────────────

// Returns ONLY `update_available` rows — never up_to_date sentinels.
// This is what drives the alert badge in the admin UI.
export async function getActiveModelAlerts(): Promise<ActiveModelAlertDto[]> {
  const rows = await db
    .select()
    .from(systemAlerts)
    .where(and(
      eq(systemAlerts.alertType, "model_staleness"),
      eq(systemAlerts.checkStatus, "update_available"),
      isNull(systemAlerts.dismissedAt),
    ))
    .orderBy(desc(systemAlerts.createdAt));

  return rows.map(r => ({
    id: r.id,
    alertType: r.alertType,
    provider: r.provider,
    currentModel: r.currentModel,
    detectedModel: r.detectedModel,
    detectedAt: r.detectedAt.toISOString(),
    dismissedAt: r.dismissedAt ? r.dismissedAt.toISOString() : null,
    lastCheckedAt: r.lastCheckedAt.toISOString(),
    checkStatus: r.checkStatus,
    createdAt: r.createdAt.toISOString(),
  }));
}

// ─── Main check function ──────────────────────────────────────────────────────

async function checkOpenAI(): Promise<ModelStalenessProviderResult> {
  const provider = "openai";
  const currentModel = PROVIDER_DEFAULT_MODELS[provider];
  const checkedAt = new Date().toISOString();

  try {
    const entries = await fetchOpenAIModelsWithMetadata();
    if (entries.length === 0) {
      return {
        provider, currentModel, status: "check_failed",
        detectedNewerModel: null, availableModels: [], checkedAt,
        error: "Model list API returned no models or request failed",
      };
    }
    const newer = detectNewerOpenAI(currentModel, entries);
    return {
      provider, currentModel,
      status: newer ? "update_available" : "up_to_date",
      detectedNewerModel: newer,
      availableModels: entries.map(e => e.id),
      checkedAt, error: null,
    };
  } catch (err) {
    return {
      provider, currentModel, status: "check_failed",
      detectedNewerModel: null, availableModels: [], checkedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkProvider(
  provider: "anthropic" | "gemini",
  fetcher: () => Promise<string[]>,
  detector: (current: string, available: string[]) => string | null,
): Promise<ModelStalenessProviderResult> {
  const currentModel = PROVIDER_DEFAULT_MODELS[provider];
  const checkedAt = new Date().toISOString();

  const isConfigured = !!resolveServerApiKey(provider);
  if (!isConfigured) {
    return {
      provider, currentModel, status: "unconfigured",
      detectedNewerModel: null, availableModels: [], checkedAt, error: null,
    };
  }

  try {
    const available = await fetcher();
    if (available.length === 0) {
      return {
        provider, currentModel, status: "check_failed",
        detectedNewerModel: null, availableModels: [], checkedAt,
        error: "Model list API returned no models or request failed",
      };
    }
    const newer = detector(currentModel, available);
    return {
      provider, currentModel,
      status: newer ? "update_available" : "up_to_date",
      detectedNewerModel: newer, availableModels: available, checkedAt, error: null,
    };
  } catch (err) {
    return {
      provider, currentModel, status: "check_failed",
      detectedNewerModel: null, availableModels: [], checkedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runModelStalenessCheck(): Promise<ModelStalenessCheckResult> {
  console.log("[model-staleness] Running model staleness check...");
  const [openai, anthropic, gemini] = await Promise.all([
    checkOpenAI(),
    checkProvider("anthropic", fetchAnthropicModels, detectNewerAnthropic),
    checkProvider("gemini", fetchGeminiModels, detectNewerGemini),
  ]);

  const result: ModelStalenessCheckResult = {
    openai, anthropic, gemini,
    lastCheckedAt: new Date().toISOString(),
  };
  _lastResult = result;

  // Persist to DB (best-effort — never throw)
  for (const r of [openai, anthropic, gemini]) {
    try {
      if (r.status === "update_available" && r.detectedNewerModel) {
        await upsertProviderAlert(r.provider, r.currentModel, r.detectedNewerModel);
        console.log(`[model-staleness] ${r.provider}: newer model detected — ${r.currentModel} → ${r.detectedNewerModel}`);
      } else if (r.status === "up_to_date") {
        // This also dismisses any lingering update_available alert.
        await updateProviderCheckTimestamp(r.provider, r.currentModel);
      }
    } catch (err) {
      console.warn(`[model-staleness] DB persist failed for ${r.provider}:`, err instanceof Error ? err.message : String(err));
    }
  }

  console.log(`[model-staleness] OpenAI: ${openai.status} | Anthropic: ${anthropic.status} | Gemini: ${gemini.status}`);
  return result;
}

// ─── Scheduler ───────────────────────────────────────────────────────────────

const DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function scheduleModelStalenessCheck(): void {
  // Run on a daily interval only — no startup probe.
  // Previously ran 30s after every server start, which fired on every dev restart.
  registerWorker({
    name: "model-staleness-monitor",
    intervalMs: DAILY_INTERVAL_MS,
    task: async () => {
      await runModelStalenessCheck();
    },
    unref: true,
  });
}
