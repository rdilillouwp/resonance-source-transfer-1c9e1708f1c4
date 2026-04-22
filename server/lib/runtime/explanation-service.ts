/**
 * Task #972 — Persisted admin "Explain It" service.
 *
 * Provides a single entry point that wraps the storage-level claim/complete
 * primitives with the read-before-generate logic, source-hashing, stale
 * detection, and concurrent-generation safety described in the task.
 *
 * Callers (server/routes.ts) supply a generator callback that performs the
 * actual LLM call. The service handles cache lookup, race-loss polling, and
 * persistence so each route handler stays thin.
 */
import { createHash } from "crypto";
import { storage } from "../../storage";
import type { Explanation, ExplanationTargetType, ExplanationVisibility } from "@shared/schema";

export interface ExplanationResolution {
  explanation: Explanation;
  reused: boolean;
  regenerated: boolean;
}

export interface ExplanationGeneratorContext {
  sourceHash: string;
}

export interface ResolveExplanationArgs {
  targetType: ExplanationTargetType;
  targetId: string;
  sourceHash: string;
  generatedBy: string;
  modelFingerprint: string;
  /** When true, marks any existing active row stale and forces a fresh generation. */
  forceRegenerate?: boolean;
  /** When true, run generator inline; when false (default), produce body. */
  generate: (ctx: ExplanationGeneratorContext) => Promise<{ body: string; format?: string }>;
  /** Optional initial visibility override for newly-claimed rows. */
  visibility?: ExplanationVisibility;
}

const REGEN_POLL_INTERVAL_MS = 250;
const REGEN_POLL_TIMEOUT_MS = 60_000;

/**
 * Stable hash for explanation source data. Sorted-key JSON ensures key
 * ordering does not affect the hash; values are coerced via JSON.stringify.
 */
export function hashExplanationSource(input: unknown): string {
  const stable = stableStringify(input);
  return createHash("sha256").update(stable).digest("hex").slice(0, 32);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(obj[k])).join(",") + "}";
}

export async function resolveExplanation(args: ResolveExplanationArgs): Promise<ExplanationResolution> {
  const { targetType, targetId, sourceHash, generatedBy, modelFingerprint, forceRegenerate, visibility } = args;

  // 1. Read-before-generate. The latest row tells us if there's a cached
  //    body matching the current source_hash, or a stale row to invalidate.
  const latest = await storage.getLatestExplanation(targetType, targetId);

  // Stale detection — if the latest active row's source_hash diverges from
  // the current one, mark it stale so the unique index lets us re-claim.
  if (latest && (latest.status === "ready" || latest.status === "regenerating") && latest.sourceHash !== sourceHash) {
    await storage.markExplanationsStaleForTarget(targetType, targetId).catch(() => undefined);
  }

  if (!forceRegenerate) {
    const active = await storage.getActiveExplanationByHash(targetType, targetId, sourceHash);
    if (active && active.status === "ready" && active.body) {
      return { explanation: active, reused: true, regenerated: false };
    }
    if (active && active.status === "regenerating") {
      // Another caller is generating. Poll briefly for completion.
      const finished = await pollForReady(active.id);
      if (finished) return { explanation: finished, reused: true, regenerated: false };
    }
  } else {
    // Explicit regenerate — wipe any active rows so the claim insert below
    // does not collide with the unique index.
    await storage.markExplanationsStaleForTarget(targetType, targetId).catch(() => undefined);
  }

  // 2. Try to claim the generation slot atomically.
  const claimed = await storage.claimExplanationGeneration({
    targetType,
    targetId,
    sourceHash,
    visibility,
    generatedBy,
    modelFingerprint,
  });

  if (!claimed) {
    // Lost the race against a concurrent caller. Their row is now the active
    // one for this hash; poll for it to flip to "ready".
    const active = await storage.getActiveExplanationByHash(targetType, targetId, sourceHash);
    if (active) {
      const finished = await pollForReady(active.id);
      if (finished) return { explanation: finished, reused: true, regenerated: false };
      // Polling timed out — return whatever state we have so the caller can
      // surface a clear "still generating" message instead of hanging forever.
      return { explanation: active, reused: true, regenerated: false };
    }
    // Extremely unlikely race: the conflicting row was marked stale between
    // the failed insert and the lookup. Recurse once to retry.
    return resolveExplanation({ ...args, forceRegenerate: false });
  }

  // 3. Generate the body. Failures are persisted as status=failed so admins
  //    have a positive signal instead of a phantom "regenerating" row.
  try {
    const result = await args.generate({ sourceHash });
    const completed = await storage.completeExplanationGeneration(claimed.id, result.body, result.format ?? "text");
    return { explanation: completed, reused: false, regenerated: !!forceRegenerate };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await storage.failExplanationGeneration(claimed.id, message).catch(() => undefined);
    throw err;
  }
}

async function pollForReady(id: number): Promise<Explanation | undefined> {
  const start = Date.now();
  while (Date.now() - start < REGEN_POLL_TIMEOUT_MS) {
    const row = await storage.getExplanationById(id);
    if (!row) return undefined;
    if (row.status === "ready" || row.status === "failed" || row.status === "stale") {
      return row.status === "ready" ? row : undefined;
    }
    await new Promise((r) => setTimeout(r, REGEN_POLL_INTERVAL_MS));
  }
  return undefined;
}
