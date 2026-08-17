// ═══════════════════════════════════════════════════════════════════════════
// PHASE REUSE CACHE — Task #906
//
// Same-session phase result reuse on retry/resume. Stores validated phase
// outputs keyed by a FORMAL cache key (session_id, phase_id, input_hash,
// dependency_hash, prompt_version, validator_version, phase_logic_version,
// provider_key, route_type). On retry/resume, the controller may reuse a
// cached output ONLY when every component of the key matches — otherwise it
// recomputes. Cascade invalidation wipes a phase and every downstream phase
// when an upstream dependency changes.
//
// Scope is intentionally PROCESS-LOCAL and SAME-SESSION. Cross-session reuse
// is explicitly out of scope (see task spec). Entries live in memory only and
// are dropped on session finalization or process restart — on restart the
// natural resume path rehydrates from `phase_executions` + audit logs.
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from "crypto";
import { HANDOFF_VERSION } from "./inter-phase-packer";

/**
 * Centralized version tags. Bumping any of these forces invalidation of
 * every cached entry stamped with the prior value — the cache key includes
 * each tag, so the SHA-256 simply diverges and the entry is treated as a
 * miss. Bump the relevant tag whenever the corresponding contract changes:
 *
 *   PROMPT_VERSION         — prompt template / system instruction edits
 *   VALIDATOR_VERSION      — validator logic / threshold changes
 *   PHASE_LOGIC_VERSION    — phase executor or schema-shape changes
 */
export const PROMPT_VERSION = "v1.2026-04-21";
export const VALIDATOR_VERSION = "v1.2026-04-21";
export const PHASE_LOGIC_VERSION = "v1.2026-04-21";

export interface PhaseCacheKey {
  session_id: string;
  phase_id: string;
  input_hash: string;
  dependency_hash: string;
  prompt_version: string;
  validator_version: string;
  phase_logic_version: string;
  /** Task #908: canonical inter-phase handoff schema version. Bumping
   *  HANDOFF_VERSION cascades-invalidates every cached entry stamped with
   *  the prior schema, so a packer change can never feed mismatched
   *  upstream context to a downstream phase out of the cache. */
  handoff_version: string;
  provider_key: string;
  route_type: string;
  /** Immutable task identity prevents any cache result from crossing task boundaries. */
  task_identity_hash: string;
  /** Temperature override encoded in the key — different temperatures produce
   *  different outputs and must not share a cache entry. "default" when unset. */
  temperature_key: string;
  /** Governor complexity tier (LOW/MEDIUM/HIGH). Different tiers apply
   *  different token budgets and prompt constraints — a cached entry from
   *  a LOW-tier run must not be reused when the session is upgraded to HIGH. */
  governor_tier: string;
}

export interface PhaseCacheEntry {
  key: PhaseCacheKey;
  keyHash: string;
  output: string;
  /** sha256(output) — lets the loader detect tamper / drift before reuse. */
  outputHash: string;
  /** phase_executions row id of the original successful attempt. */
  sourcePhaseAttemptId: number | null;
  validatorPassed: boolean;
  createdAt: number;
  reusedAt: number | null;
  reuseCount: number;
  /** BUG-014: Session and phase provenance stamped at record time.
   *  Validated on every cache hit as defense-in-depth against cross-session
   *  collision — e.g. if ensureSession() ever aliased the wrong store. */
  sessionId: number;
  phaseId: string;
}

/**
 * Maximum number of phase entries retained per session cache. When this
 * limit is exceeded, the oldest entry (by createdAt) is evicted before a
 * new one is inserted. Caps per-session memory to O(MAX_ENTRIES_PER_SESSION)
 * entries regardless of session length or resume frequency, preventing
 * unbounded growth in long-running processes.
 */
const MAX_ENTRIES_PER_SESSION = 50;

/**
 * Maximum number of session caches retained in the process-level store.
 * Each session cache holds up to MAX_ENTRIES_PER_SESSION entries. Without
 * an upper bound the sessionCaches Map grows linearly with throughput —
 * sessions that crash before clearSessionCache() is called accumulate
 * indefinitely. When at capacity, the oldest session entry (by Map insertion
 * order) is evicted before a new one is created.
 */
const MAX_SESSIONS = 500;

/**
 * Maximum age (ms) of a phase cache entry. Entries older than this are
 * treated as stale and evicted on the next access, regardless of whether
 * the formal key components still match. A 4-hour TTL covers the expected
 * maximum duration of any single session while preventing entries from
 * accumulating across process restarts that reuse a previously-seen sessionId.
 */
const CACHE_ENTRY_TTL_MS = 4 * 60 * 60 * 1000;

interface SessionCache {
  entries: Map<string, PhaseCacheEntry>;
  invalidations: Map<string, string>;
  reuseSavedMs: number;
  totalHits: number;
  totalMisses: number;
}

const sessionCaches = new Map<number, SessionCache>();

function ensureSession(sessionId: number): SessionCache {
  let s = sessionCaches.get(sessionId);
  if (!s) {
    if (sessionCaches.size >= MAX_SESSIONS) {
      // Evict the oldest session (Map insertion-order: first entry is oldest).
      const oldestKey = sessionCaches.keys().next().value;
      if (oldestKey !== undefined) sessionCaches.delete(oldestKey);
    }
    s = { entries: new Map(), invalidations: new Map(), reuseSavedMs: 0, totalHits: 0, totalMisses: 0 };
    sessionCaches.set(sessionId, s);
  }
  return s;
}

/**
 * Evict the oldest entry from a session cache when the entry count reaches
 * MAX_ENTRIES_PER_SESSION. Oldest is determined by `createdAt` timestamp.
 * This is an O(n) scan over at most MAX_ENTRIES_PER_SESSION entries and runs
 * only on cache writes — never on reads — so the hot path is unaffected.
 */
function evictOldestIfAtCapacity(s: SessionCache): void {
  if (s.entries.size < MAX_ENTRIES_PER_SESSION) return;
  let oldestKey: string | null = null;
  let oldestTs = Infinity;
  for (const [k, e] of s.entries) {
    if (e.createdAt < oldestTs) {
      oldestTs = e.createdAt;
      oldestKey = k;
    }
  }
  if (oldestKey !== null) {
    s.entries.delete(oldestKey);
    s.invalidations.set(oldestKey, "lru_eviction");
  }
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * Canonical input fingerprint for a phase. Hashes the post-adapter user
 * input together with attached document content. Whitespace is normalized
 * (collapsed runs of whitespace) so trivial reformatting of the same
 * semantic input does not invalidate the cache, but any substantive change
 * does.
 */
export function computeInputHash(processedInput: string, attachedContent?: string): string {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return sha256(`${norm(processedInput)}\u241e${norm(attachedContent ?? "")}`).slice(0, 32);
}

/**
 * Canonical dependency fingerprint. Hashes the sorted (phaseId, output)
 * pairs of every prerequisite phase output present in `priorOutputs`. The
 * sort makes the hash invariant to map iteration order; the value hash uses
 * the canonical phase output string the executor actually consumed, so any
 * upstream truth drift surfaces as a hash miss on the next dependent phase.
 */
export function computeDependencyHash(priorOutputs: Record<string, string>): string {
  const keys = Object.keys(priorOutputs).sort();
  if (keys.length === 0) return sha256("∅").slice(0, 32);
  const parts: string[] = [];
  for (const k of keys) {
    const v = priorOutputs[k] ?? "";
    parts.push(`${k}=${sha256(v).slice(0, 16)}`);
  }
  return sha256(parts.join("\u241f")).slice(0, 32);
}

export interface ComputeKeyParams {
  sessionId: number;
  phaseId: string;
  processedInput: string;
  priorOutputs: Record<string, string>;
  provider: string;
  model?: string;
  temperature?: number;
  routeProfile?: string;
  attachedContent?: string;
  /** Governor complexity tier for this session. Different tiers use different
   *  token budgets and prompt constraints — a cached result from a LOW tier
   *  must not be reused when the session is later classified as HIGH. */
  governorTier?: string;
  /** Sealed task identity hash for this session/plan/input. */
  taskIdentityHash?: string;
}

export function computePhaseCacheKey(p: ComputeKeyParams): PhaseCacheKey {
  return {
    session_id: String(p.sessionId),
    phase_id: p.phaseId,
    input_hash: computeInputHash(p.processedInput, p.attachedContent),
    dependency_hash: computeDependencyHash(p.priorOutputs),
    prompt_version: PROMPT_VERSION,
    validator_version: VALIDATOR_VERSION,
    phase_logic_version: PHASE_LOGIC_VERSION,
    handoff_version: HANDOFF_VERSION,
    provider_key: `${p.provider}/${p.model ?? "default"}`,
    route_type: p.routeProfile || "standard",
    task_identity_hash: p.taskIdentityHash ?? "legacy-unsealed-task",
    temperature_key: p.temperature !== undefined ? String(p.temperature) : "default",
    governor_tier: p.governorTier ?? "MEDIUM",
  };
}

export function hashCacheKey(k: PhaseCacheKey): string {
  // Stable serialization: sorted keys.
  const rec = k as unknown as Record<string, string>;
  const ordered = Object.keys(rec).sort().map(name => `${name}=${rec[name]}`).join("|");
  return sha256(ordered).slice(0, 32);
}

export interface LoadResult {
  hit: boolean;
  entry?: PhaseCacheEntry;
  /** When a stored entry exists but the key disagrees, this names which
   *  component diverged. Surfaced as `invalidation_reason`. */
  invalidationReason?: string;
}

/**
 * Look up a cached, validated phase output for this session+phase. Returns
 * a hit ONLY when every formal-key component matches the supplied key.
 * Otherwise reports a miss with a structured `invalidationReason` naming the
 * field that diverged — used both for instrumentation and for the cascade
 * invalidator (e.g. dependency_hash mismatch ⇒ wipe downstream).
 */
export function tryLoadFromCache(sessionId: number, phaseId: string, key: PhaseCacheKey): LoadResult {
  const s = ensureSession(sessionId);
  const existing = s.entries.get(phaseId);
  if (!existing) {
    s.totalMisses++;
    return { hit: false, invalidationReason: "no_entry" };
  }
  // BUG-014: temperature_key must be included in the formal-key comparison.
  // A phase cached at temperature=0.0 must NOT be returned for a call at temperature=0.7
  // — different temperatures produce different distributions and must not share an entry.
  const fields: (keyof PhaseCacheKey)[] = [
    "input_hash", "dependency_hash", "prompt_version",
    "validator_version", "phase_logic_version", "handoff_version",
    "provider_key", "route_type", "task_identity_hash", "temperature_key", "governor_tier",
  ];
  for (const f of fields) {
    if (existing.key[f] !== key[f]) {
      s.entries.delete(phaseId);
      s.invalidations.set(phaseId, f);
      s.totalMisses++;
      return { hit: false, invalidationReason: f };
    }
  }
  // TTL: reject entries that are older than CACHE_ENTRY_TTL_MS.
  if (Date.now() - existing.createdAt > CACHE_ENTRY_TTL_MS) {
    s.entries.delete(phaseId);
    s.invalidations.set(phaseId, "ttl_expired");
    s.totalMisses++;
    return { hit: false, invalidationReason: "ttl_expired" };
  }
  // Sanity: detect output corruption between store and read.
  if (sha256(existing.output) !== existing.outputHash) {
    s.entries.delete(phaseId);
    s.invalidations.set(phaseId, "output_hash_drift");
    s.totalMisses++;
    return { hit: false, invalidationReason: "output_hash_drift" };
  }
  // BUG-014: Metadata validation on hit — defend against cross-session
  // collision. The session store is already keyed by sessionId via ensureSession(),
  // but we stamp and re-validate sessionId + phaseId at the entry level so any
  // aliasing bug in the store index is caught before the caller reuses the entry.
  if (existing.sessionId !== sessionId) {
    s.entries.delete(phaseId);
    s.invalidations.set(phaseId, "session_id_mismatch");
    s.totalMisses++;
    return { hit: false, invalidationReason: "session_id_mismatch" };
  }
  if (existing.phaseId !== phaseId) {
    s.entries.delete(phaseId);
    s.invalidations.set(phaseId, "phase_id_mismatch");
    s.totalMisses++;
    return { hit: false, invalidationReason: "phase_id_mismatch" };
  }
  s.totalHits++;
  return { hit: true, entry: existing };
}

export interface RecordParams {
  sessionId: number;
  phaseId: string;
  key: PhaseCacheKey;
  output: string;
  sourcePhaseAttemptId: number | null;
  validatorPassed: boolean;
}

/**
 * Record a phase output as reuse-eligible. Per task spec §1, callers MUST
 * only invoke this for phases that completed cleanly, passed their
 * validator, and produced a canonical-shape output. This function does not
 * re-check those preconditions — it is the caller's contract.
 */
export function recordPhaseResult(p: RecordParams): PhaseCacheEntry {
  const s = ensureSession(p.sessionId);
  evictOldestIfAtCapacity(s);
  const entry: PhaseCacheEntry = {
    key: p.key,
    keyHash: hashCacheKey(p.key),
    output: p.output,
    outputHash: sha256(p.output),
    sourcePhaseAttemptId: p.sourcePhaseAttemptId,
    validatorPassed: p.validatorPassed,
    createdAt: Date.now(),
    reusedAt: null,
    sessionId: p.sessionId,
    phaseId: p.phaseId,
    reuseCount: 0,
  };
  s.entries.set(p.phaseId, entry);
  s.invalidations.delete(p.phaseId);
  return entry;
}

/** Stamp a hit with reuse metadata + accumulate the saved-time estimate. */
export function markReused(sessionId: number, phaseId: string, savedMs: number): void {
  const s = ensureSession(sessionId);
  const e = s.entries.get(phaseId);
  if (!e) return;
  e.reusedAt = Date.now();
  e.reuseCount++;
  s.reuseSavedMs += Math.max(0, savedMs);
}

/**
 * Cascade invalidation. When `fromPhaseId` is invalidated, every phase that
 * appears at or after it in `phaseRoute` is dropped from the cache too —
 * downstream truth is, by definition, no longer reusable once an upstream
 * dependency changes. Returns the list of phaseIds that were wiped (for
 * instrumentation).
 */
export function invalidateCascade(
  sessionId: number,
  fromPhaseId: string,
  phaseRoute: string[],
  reason: string,
): string[] {
  const s = ensureSession(sessionId);
  const startIdx = phaseRoute.indexOf(fromPhaseId);
  if (startIdx < 0) {
    if (s.entries.has(fromPhaseId)) {
      s.entries.delete(fromPhaseId);
      s.invalidations.set(fromPhaseId, reason);
      return [fromPhaseId];
    }
    return [];
  }
  const wiped: string[] = [];
  for (let i = startIdx; i < phaseRoute.length; i++) {
    const pid = phaseRoute[i];
    if (s.entries.has(pid)) {
      s.entries.delete(pid);
      s.invalidations.set(pid, reason);
      wiped.push(pid);
    }
  }
  return wiped;
}

export interface SessionReuseStats {
  totalHits: number;
  totalMisses: number;
  reuseSavedMs: number;
  cachedPhaseIds: string[];
  invalidations: Record<string, string>;
}

export function getSessionReuseStats(sessionId: number): SessionReuseStats {
  const s = sessionCaches.get(sessionId);
  if (!s) return { totalHits: 0, totalMisses: 0, reuseSavedMs: 0, cachedPhaseIds: [], invalidations: {} };
  return {
    totalHits: s.totalHits,
    totalMisses: s.totalMisses,
    reuseSavedMs: s.reuseSavedMs,
    cachedPhaseIds: [...s.entries.keys()],
    invalidations: Object.fromEntries(s.invalidations),
  };
}

/** Drop every cached entry for a session — call after finalization. */
export function clearSessionCache(sessionId: number): void {
  sessionCaches.delete(sessionId);
}

/** Test-only: wipe the entire process-wide cache. */
export function __resetPhaseReuseCacheForTests(): void {
  sessionCaches.clear();
}
