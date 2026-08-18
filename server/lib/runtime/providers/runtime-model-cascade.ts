import {
  OPENAI_DEFAULT_MODEL,
  OPENAI_FLAGSHIP_FALLBACK_MODEL,
  OPENAI_MINI_MODEL,
  OPENAI_4O_MODEL,
  OPENAI_4O_MINI_MODEL,
  OPENAI_REASONING_ESCALATION_MODEL,
  ANTHROPIC_DEFAULT_MODEL,
  ANTHROPIC_STANDARD_FALLBACK_MODEL,
  ANTHROPIC_FALLBACK_MODEL,
  GEMINI_DEFAULT_MODEL,
  GEMINI_STANDARD_FALLBACK_MODEL,
  GEMINI_FLASH_LITE_MODEL,
  GEMINI_2_FLASH_MODEL,
  GEMINI_15_FLASH_MODEL,
} from "./model-defaults";

/**
 * Canonical production model-selection contract.
 *
 * There is exactly one runtime waterfall. Production call sites declare a
 * semantic role and a preferred provider; they do not own model ordering.
 * Every provider begins with its configured strongest approved model, then
 * walks weaker approved models. Only after that provider is exhausted does the
 * runtime move to the next configured provider and restart at that provider's
 * strongest model.
 *
 * Benchmark controls, judges, health probes and replay tools are instruments,
 * not RESONANCE runtime cognition. They use exact-model mode in providers/index
 * and therefore do not pass through this runtime selection policy.
 */
export type RuntimeProviderName = "openai" | "gemini" | "anthropic";

export type RuntimeModelFailureKind =
  | "empty_output"
  | "model_unavailable"
  | "capability_unsupported"
  | "rate_limited"
  | "transient"
  | "provider_transient"
  | "auth_failure"
  | "credits_exhausted"
  | "request_invalid"
  | "cancelled"
  | "unknown";

/**
 * Health state is credential-isolated. `healthScope` is a non-secret stable
 * token such as `operator` or `byok:openai:<sha256>`. Raw credential material
 * must never be placed in this field.
 */
export interface RuntimeModelHealthRecord {
  provider: RuntimeProviderName;
  healthScope: string;
  model: string;
  role: string;
  kind: RuntimeModelFailureKind;
  consecutiveFailures: number;
  lastFailureAt: number;
  unhealthyUntil: number;
  lastError: string | null;
}

export interface RuntimeModelAttemptTrace {
  provider: RuntimeProviderName;
  model: string;
  role: string;
  attemptNumber?: number;
  startedAt?: string;
  finishedAt?: string;
  /** Non-secret credential health scope used for this attempt. */
  healthScope?: string;
  outcome: "success" | "skipped_unhealthy" | "empty_output" | "error";
  failureKind?: RuntimeModelFailureKind;
  error?: string;
  durationMs?: number;
  finishReason?: string | null;
  visibleOutputLength?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  providerRequestId?: string | null;
}

export interface RuntimeModelCandidate {
  provider: RuntimeProviderName;
  model: string;
}

const GLOBAL_ROLE = "*";
const DEFAULT_ROLE = "runtime";
export const DEFAULT_RUNTIME_HEALTH_SCOPE = "operator";
const ALL_PROVIDERS: readonly RuntimeProviderName[] = ["openai", "gemini", "anthropic"];

const softHealth = new Map<string, RuntimeModelHealthRecord>();
const hardHealth = new Map<string, RuntimeModelHealthRecord>();
const providerHealth = new Map<string, RuntimeModelHealthRecord>();
const emptyOutputFailures = new Map<string, number[]>();

function dedupe<T extends string>(values: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const raw of values) {
    const value = raw.trim() as T;
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function parsePriorityEnv(name: string): string[] {
  const raw = process.env[name];
  if (!raw) return [];
  return raw.split(",").map(value => value.trim()).filter(Boolean);
}

function normalizeHealthScope(scope: string | undefined): string {
  const normalized = scope?.trim();
  return normalized || DEFAULT_RUNTIME_HEALTH_SCOPE;
}

/**
 * Configured provider order with the caller's selected provider first.
 *
 * FAILOVER_PROVIDER_PRIORITY controls only the order of the remaining
 * providers. It cannot remove the selected provider and invalid names are
 * ignored. The default is OpenAI -> Gemini -> Anthropic.
 */
export function getRuntimeProviderPriority(
  primaryProvider: RuntimeProviderName,
): RuntimeProviderName[] {
  const configured = parsePriorityEnv("FAILOVER_PROVIDER_PRIORITY")
    .map(value => value.toLowerCase())
    .filter((value): value is RuntimeProviderName =>
      ALL_PROVIDERS.includes(value as RuntimeProviderName),
    );

  const fallbackOrder = configured.length > 0
    ? configured
    : [...ALL_PROVIDERS];

  return dedupe([primaryProvider, ...fallbackOrder]);
}

/**
 * Fixed strongest-first model order for one provider.
 *
 * Environment priority lists may append approved fallback candidates, but they
 * cannot reorder or outrank the built-in strongest-first sequence. To advance
 * the strongest model, operators set that provider's *_DEFAULT_MODEL value.
 */
export function getProviderModelPriority(provider: RuntimeProviderName): string[] {
  if (provider === "openai") {
    return dedupe([
      OPENAI_DEFAULT_MODEL,
      OPENAI_FLAGSHIP_FALLBACK_MODEL,
      OPENAI_MINI_MODEL,
      OPENAI_4O_MODEL,
      OPENAI_4O_MINI_MODEL,
      ...parsePriorityEnv("OPENAI_MODEL_PRIORITY"),
    ]);
  }

  if (provider === "anthropic") {
    return dedupe([
      ANTHROPIC_DEFAULT_MODEL,
      ANTHROPIC_STANDARD_FALLBACK_MODEL,
      ANTHROPIC_FALLBACK_MODEL,
      ...parsePriorityEnv("ANTHROPIC_MODEL_PRIORITY"),
    ]);
  }

  return dedupe([
    GEMINI_DEFAULT_MODEL,
    GEMINI_STANDARD_FALLBACK_MODEL,
    GEMINI_FLASH_LITE_MODEL,
    GEMINI_2_FLASH_MODEL,
    GEMINI_15_FLASH_MODEL,
    ...parsePriorityEnv("GEMINI_MODEL_PRIORITY"),
  ]);
}

/**
 * Build one provider's runtime attempt list.
 *
 * requestedModel is only a compatibility hint in runtime mode. If it already
 * belongs to the approved list it keeps its canonical position; it never
 * outranks the strongest configured model. An unlisted hint is ignored unless
 * an operator explicitly enables the exception, in which case it is appended
 * as the final fallback candidate.
 */
export function buildProviderAttemptModels(
  provider: RuntimeProviderName,
  requestedModel?: string,
  options?: { reasoningEscalation?: boolean },
): string[] {
  const base = getProviderModelPriority(provider);
  const requested = requestedModel?.trim();
  const allowUnlistedHint = process.env.RUNTIME_ALLOW_UNLISTED_MODEL_HINTS === "1" ||
    process.env.RUNTIME_ALLOW_UNLISTED_MODEL_HINTS === "true";
  const withRequested = requested && !base.includes(requested) && allowUnlistedHint
    ? dedupe([...base, requested])
    : base;

  // Explicit paid/high-complexity reasoning escalation is a capability-level
  // strongest model, not a cheap-first exception. The normal OpenAI waterfall
  // remains immediately behind it.
  if (provider === "openai" && options?.reasoningEscalation) {
    return dedupe([OPENAI_REASONING_ESCALATION_MODEL, ...withRequested]);
  }

  return withRequested;
}

/** Pure plan builder for tests and observability. */
export function buildRuntimeAttemptPlan(input: {
  primaryProvider: RuntimeProviderName;
  requestedModel?: string;
  providers?: readonly RuntimeProviderName[];
  reasoningEscalation?: boolean;
}): RuntimeModelCandidate[] {
  const providers = input.providers ?? getRuntimeProviderPriority(input.primaryProvider);
  const out: RuntimeModelCandidate[] = [];
  for (const provider of providers) {
    for (const model of buildProviderAttemptModels(
      provider,
      provider === input.primaryProvider ? input.requestedModel : undefined,
      { reasoningEscalation: provider === "openai" && input.reasoningEscalation === true },
    )) {
      out.push({ provider, model });
    }
  }
  return out;
}

export interface RuntimeWaterfallValidation {
  ok: boolean;
  failureKind?: RuntimeModelFailureKind;
  error?: unknown;
}

export interface RuntimeWaterfallResult<T> {
  value: T;
  provider: RuntimeProviderName;
  model: string;
  attempts: RuntimeModelAttemptTrace[];
}

export interface RuntimeWaterfallOptions<T> {
  primaryProvider: RuntimeProviderName;
  role: string;
  providers?: readonly RuntimeProviderName[];
  requestedModel?: string;
  reasoningEscalation?: boolean;
  signal?: AbortSignal;
  /**
   * Credential-isolated health scope. A callback is required when the primary
   * attempt can use BYOK while fallback providers use operator credentials.
   * The callback must return a non-secret token, never raw key material.
   */
  healthScope?: string | ((candidate: RuntimeModelCandidate) => string);
  execute: (candidate: RuntimeModelCandidate) => Promise<T>;
  classifyError: (
    error: unknown,
    candidate: RuntimeModelCandidate,
  ) => RuntimeModelFailureKind;
  validateResult?: (
    value: T,
    candidate: RuntimeModelCandidate,
  ) => RuntimeWaterfallValidation;
  summarizeResult?: (
    value: T,
    candidate: RuntimeModelCandidate,
  ) => Partial<Pick<RuntimeModelAttemptTrace,
    "finishReason" | "visibleOutputLength" | "promptTokens" | "completionTokens" | "providerRequestId">>;
  onFailure?: (
    candidate: RuntimeModelCandidate,
    kind: RuntimeModelFailureKind,
    error: unknown,
  ) => void;
}

function resolveCandidateHealthScope<T>(
  options: RuntimeWaterfallOptions<T>,
  candidate: RuntimeModelCandidate,
): string {
  return normalizeHealthScope(
    typeof options.healthScope === "function"
      ? options.healthScope(candidate)
      : options.healthScope,
  );
}

function abortReason(signal: AbortSignal | undefined): unknown {
  if (!signal?.aborted) return null;
  return signal.reason ?? new Error("Runtime model cascade cancelled by caller");
}

function shouldAdvanceProvider(kind: RuntimeModelFailureKind): boolean {
  return kind === "auth_failure" ||
    kind === "credits_exhausted" ||
    kind === "provider_transient";
}

/**
 * Execute the canonical runtime waterfall for any production LLM capability.
 *
 * Provider adapters may differ (chat completion, web search, etc.), but model
 * ordering, provider ordering, health quarantine, failure semantics and
 * provenance are centralized here. Production features must use this helper or
 * callModel(); they must not own a second fallback loop.
 */
export async function executeRuntimeModelWaterfall<T>(
  options: RuntimeWaterfallOptions<T>,
): Promise<RuntimeWaterfallResult<T>> {
  const role = options.role.trim();
  if (!role) throw new Error("Runtime model waterfall requires a stable semantic role");

  const providers = options.providers?.length
    ? dedupe(options.providers)
    : getRuntimeProviderPriority(options.primaryProvider);
  const attempts: RuntimeModelAttemptTrace[] = [];
  let lastError: unknown = null;
  let attemptNumber = 0;

  for (const provider of providers) {
    const models = buildProviderAttemptModels(
      provider,
      provider === options.primaryProvider ? options.requestedModel : undefined,
      {
        reasoningEscalation:
          provider === "openai" && options.reasoningEscalation === true,
      },
    );

    for (const model of models) {
      const cancelled = abortReason(options.signal);
      if (cancelled) throw cancelled;

      const candidate = { provider, model } satisfies RuntimeModelCandidate;
      const healthScope = resolveCandidateHealthScope(options, candidate);
      const unhealthy = getRuntimeModelSkipReason(provider, model, role, healthScope);
      if (unhealthy) {
        attemptNumber += 1;
        const skippedAt = new Date().toISOString();
        attempts.push({
          provider,
          model,
          role,
          attemptNumber,
          startedAt: skippedAt,
          finishedAt: skippedAt,
          healthScope,
          outcome: "skipped_unhealthy",
          failureKind: unhealthy.kind,
          error: unhealthy.lastError ?? undefined,
        });
        continue;
      }

      attemptNumber += 1;
      const startedAt = Date.now();
      const startedAtIso = new Date(startedAt).toISOString();
      try {
        const value = await options.execute(candidate);
        const summary = options.summarizeResult?.(value, candidate) ?? {};
        const validation = options.validateResult?.(value, candidate) ?? { ok: true };
        if (!validation.ok) {
          const kind = validation.failureKind ?? "unknown";
          const error = validation.error ?? new Error(
            `${provider}/${model} failed runtime result validation`,
          );
          lastError = error;
          markRuntimeModelFailure(provider, model, role, kind, error, healthScope);
          attempts.push({
            provider,
            model,
            role,
            attemptNumber,
            startedAt: startedAtIso,
            finishedAt: new Date().toISOString(),
            healthScope,
            outcome: kind === "empty_output" ? "empty_output" : "error",
            failureKind: kind,
            error: error instanceof Error
              ? error.message.slice(0, 500)
              : String(error).slice(0, 500),
            durationMs: Date.now() - startedAt,
            ...summary,
          });
          options.onFailure?.(candidate, kind, error);
          if (shouldAdvanceProvider(kind)) break;
          continue;
        }

        markRuntimeModelSuccess(provider, model, role, healthScope);
        attempts.push({
          provider,
          model,
          role,
          attemptNumber,
          startedAt: startedAtIso,
          finishedAt: new Date().toISOString(),
          healthScope,
          outcome: "success",
          durationMs: Date.now() - startedAt,
          ...summary,
        });
        return { value, provider, model, attempts };
      } catch (error: unknown) {
        lastError = error;
        const cancelled = abortReason(options.signal);
        const kind = cancelled
          ? "cancelled"
          : options.classifyError(error, candidate);
        if (kind === "cancelled") throw cancelled ?? error;
        if (kind === "request_invalid") throw error;

        markRuntimeModelFailure(provider, model, role, kind, error, healthScope);
        attempts.push({
          provider,
          model,
          role,
          attemptNumber,
          startedAt: startedAtIso,
          finishedAt: new Date().toISOString(),
          healthScope,
          outcome: "error",
          failureKind: kind,
          error: error instanceof Error
            ? error.message.slice(0, 500)
            : String(error).slice(0, 500),
          durationMs: Date.now() - startedAt,
        });
        options.onFailure?.(candidate, kind, error);
        if (shouldAdvanceProvider(kind)) break;
      }
    }
  }

  const path = attempts
    .map(attempt =>
      `${attempt.provider}/${attempt.model}:${attempt.outcome}` +
      (attempt.failureKind ? `(${attempt.failureKind})` : ""),
    )
    .join(" -> ");
  throw new RuntimeModelCascadeExhaustedError(
    `[MODEL-CASCADE] Exhausted runtime cascade for role=${role}: ${path}`,
    attempts,
    lastError,
  );
}

function healthKey(
  provider: RuntimeProviderName,
  model: string,
  role: string,
  healthScope: string,
): string {
  return `${provider}\u0000${model}\u0000${role}\u0000${normalizeHealthScope(healthScope)}`;
}

function providerHealthKey(provider: RuntimeProviderName, healthScope: string): string {
  return `${provider}\u0000${normalizeHealthScope(healthScope)}`;
}

function readNonNegativeInt(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function ttlFor(kind: RuntimeModelFailureKind): number {
  switch (kind) {
    case "model_unavailable":
      return readNonNegativeInt("MODEL_HEALTH_MODEL_UNAVAILABLE_MS", 15 * 60_000);
    case "capability_unsupported":
      return readNonNegativeInt("MODEL_HEALTH_CAPABILITY_UNSUPPORTED_MS", 15 * 60_000);
    case "auth_failure":
      return readNonNegativeInt("MODEL_HEALTH_AUTH_FAILURE_MS", 15 * 60_000);
    case "credits_exhausted":
      return readNonNegativeInt("MODEL_HEALTH_CREDITS_EXHAUSTED_MS", 15 * 60_000);
    case "empty_output":
      return readNonNegativeInt("MODEL_HEALTH_EMPTY_OUTPUT_MS", 90_000);
    case "rate_limited":
      // Keep the quarantine at least as long as the 60-90s 429 backoff window.
      // A 30s quarantine expired while peers were still backing off, causing
      // concurrent phases to re-enter the same provider throttle window.
      return readNonNegativeInt("MODEL_HEALTH_RATE_LIMITED_MS", 90_000);
    case "provider_transient":
    case "unknown":
      return readNonNegativeInt("MODEL_HEALTH_TRANSIENT_MS", 30_000);
    case "transient":
      // 90s matches the phase LLM timeout. With global promotion (see
      // isGlobalModelFailure) the multiplier accumulates across phases:
      // 1st timeout → 90s quarantine, 2nd → 180s, 3rd → 270s, 4th → 360s.
      // A model that times out on every call is progressively excluded for
      // longer windows rather than being retried on every phase.
      return readNonNegativeInt("MODEL_HEALTH_TRANSIENT_MS", 90_000);
    case "request_invalid":
    case "cancelled":
      return 0;
  }
}

function emptyOutputFailureKey(
  provider: RuntimeProviderName,
  model: string,
  healthScope: string,
): string {
  return `${provider}\u0000${model}\u0000${normalizeHealthScope(healthScope)}`;
}

function shouldPromoteEmptyOutputGlobally(
  provider: RuntimeProviderName,
  model: string,
  healthScope: string,
  now: number,
): boolean {
  const windowMs = readNonNegativeInt(
    "MODEL_HEALTH_SYSTEMIC_EMPTY_WINDOW_MS",
    5 * 60_000,
  );
  const threshold = Math.max(
    2,
    readNonNegativeInt("MODEL_HEALTH_SYSTEMIC_EMPTY_THRESHOLD", 3),
  );
  const key = emptyOutputFailureKey(provider, model, healthScope);
  const recent = (emptyOutputFailures.get(key) ?? [])
    .filter(timestamp => now - timestamp <= windowMs);
  recent.push(now);
  emptyOutputFailures.set(key, recent);
  return recent.length >= threshold;
}

function isGlobalModelFailure(kind: RuntimeModelFailureKind): boolean {
  // Model access and model-specific throttling apply across roles, but only
  // within the same credential scope.
  // `transient` (e.g. phase timeout) is also promoted globally so consecutive
  // failures accumulate across phases and the TTL multiplier actually kicks in.
  // Without this, every phase has a distinct role key and the per-phase failure
  // count never advances, so a model that times out on every call stays healthy
  // by the time the next phase starts.
  return kind === "model_unavailable" || kind === "rate_limited" || kind === "transient";
}

type AutomaticProviderFailureKind = Extract<
  RuntimeModelFailureKind,
  "auth_failure" | "credits_exhausted" | "provider_transient"
>;

export type RuntimeProviderFailureKind =
  | AutomaticProviderFailureKind
  | "model_unavailable";

function isGlobalProviderFailure(
  kind: RuntimeModelFailureKind,
): kind is AutomaticProviderFailureKind {
  return kind === "auth_failure" ||
    kind === "credits_exhausted" ||
    kind === "provider_transient";
}

export function markRuntimeProviderFailure(
  provider: RuntimeProviderName,
  kind: RuntimeProviderFailureKind,
  error?: unknown,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): void {
  const scope = normalizeHealthScope(healthScope);
  const mapKey = providerHealthKey(provider, scope);
  const now = Date.now();
  const prior = providerHealth.get(mapKey);
  const ttl = ttlFor(kind);
  const multiplier = Math.min(4, Math.max(1, (prior?.consecutiveFailures ?? 0) + 1));
  providerHealth.set(mapKey, {
    provider,
    healthScope: scope,
    model: "*",
    role: GLOBAL_ROLE,
    kind,
    consecutiveFailures: (prior?.consecutiveFailures ?? 0) + 1,
    lastFailureAt: now,
    unhealthyUntil: now + ttl * multiplier,
    lastError: error == null
      ? null
      : (error instanceof Error ? error.message : String(error)).slice(0, 500),
  });
}

export function markRuntimeModelFailure(
  provider: RuntimeProviderName,
  model: string,
  role: string | undefined,
  kind: RuntimeModelFailureKind,
  error?: unknown,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): void {
  if (kind === "cancelled" || kind === "request_invalid") return;

  const normalizedRole = role?.trim() || DEFAULT_ROLE;
  const scope = normalizeHealthScope(healthScope);
  const now = Date.now();
  const systemicEmpty = kind === "empty_output" &&
    shouldPromoteEmptyOutputGlobally(provider, model, scope, now);
  const global = isGlobalModelFailure(kind) || isGlobalProviderFailure(kind) || systemicEmpty;
  const targetRole = global ? GLOBAL_ROLE : normalizedRole;
  const map = global ? hardHealth : softHealth;
  const key = healthKey(provider, model, targetRole, scope);
  const prior = map.get(key);
  const ttl = ttlFor(kind);
  const multiplier = Math.min(4, Math.max(1, (prior?.consecutiveFailures ?? 0) + 1));

  map.set(key, {
    provider,
    healthScope: scope,
    model,
    role: targetRole,
    kind,
    consecutiveFailures: (prior?.consecutiveFailures ?? 0) + 1,
    lastFailureAt: now,
    unhealthyUntil: now + ttl * multiplier,
    lastError: error == null
      ? null
      : (error instanceof Error ? error.message : String(error)).slice(0, 500),
  });

  if (isGlobalProviderFailure(kind)) {
    markRuntimeProviderFailure(provider, kind, error, scope);
  }
}

export function markRuntimeModelSuccess(
  provider: RuntimeProviderName,
  model: string,
  role?: string,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): void {
  const scope = normalizeHealthScope(healthScope);
  hardHealth.delete(healthKey(provider, model, GLOBAL_ROLE, scope));
  softHealth.delete(healthKey(provider, model, GLOBAL_ROLE, scope));
  softHealth.delete(healthKey(provider, model, role?.trim() || DEFAULT_ROLE, scope));
  emptyOutputFailures.delete(emptyOutputFailureKey(provider, model, scope));
  // A successful real call proves the provider credential works in this scope.
  providerHealth.delete(providerHealthKey(provider, scope));
}

export function clearRuntimeProviderFailure(
  provider: RuntimeProviderName,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): void {
  providerHealth.delete(providerHealthKey(provider, healthScope));
}

export function clearRuntimeModelHealth(
  provider?: RuntimeProviderName,
  model?: string,
  healthScope?: string,
): void {
  const scopeFilter = healthScope ? normalizeHealthScope(healthScope) : undefined;
  for (const map of [hardHealth, softHealth]) {
    for (const [key, record] of map) {
      if (provider && record.provider !== provider) continue;
      if (model && record.model !== model) continue;
      if (scopeFilter && record.healthScope !== scopeFilter) continue;
      map.delete(key);
    }
  }

  for (const key of [...emptyOutputFailures.keys()]) {
    const [entryProvider, entryModel, entryScope] = key.split("\u0000");
    if (provider && entryProvider !== provider) continue;
    if (model && entryModel !== model) continue;
    if (scopeFilter && entryScope !== scopeFilter) continue;
    emptyOutputFailures.delete(key);
  }

  for (const [key, record] of providerHealth) {
    if (provider && record.provider !== provider) continue;
    if (scopeFilter && record.healthScope !== scopeFilter) continue;
    providerHealth.delete(key);
  }
}

function activeRecord(record: RuntimeModelHealthRecord | undefined): RuntimeModelHealthRecord | null {
  if (!record) return null;
  if (record.unhealthyUntil <= Date.now()) return null;
  return record;
}

export function getRuntimeProviderSkipReason(
  provider: RuntimeProviderName,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): RuntimeModelHealthRecord | null {
  return activeRecord(providerHealth.get(providerHealthKey(provider, healthScope)));
}

export function getRuntimeModelSkipReason(
  provider: RuntimeProviderName,
  model: string,
  role?: string,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): RuntimeModelHealthRecord | null {
  const scope = normalizeHealthScope(healthScope);
  const providerRecord = getRuntimeProviderSkipReason(provider, scope);
  if (providerRecord) return providerRecord;

  const hard = activeRecord(
    hardHealth.get(healthKey(provider, model, GLOBAL_ROLE, scope)),
  );
  if (hard) return hard;

  const globalSoft = activeRecord(
    softHealth.get(healthKey(provider, model, GLOBAL_ROLE, scope)),
  );
  if (globalSoft) return globalSoft;

  return activeRecord(
    softHealth.get(healthKey(provider, model, role?.trim() || DEFAULT_ROLE, scope)),
  );
}

export function getRuntimeModelHealthSnapshot(): RuntimeModelHealthRecord[] {
  const now = Date.now();
  return [...providerHealth.values(), ...hardHealth.values(), ...softHealth.values()]
    .filter(record => record.unhealthyUntil > now)
    .sort((a, b) =>
      a.provider.localeCompare(b.provider) ||
      a.healthScope.localeCompare(b.healthScope) ||
      a.model.localeCompare(b.model) ||
      a.role.localeCompare(b.role),
    );
}

/** Health probes publish global model state inside the operator scope. */
export function applyProbeModelResult(
  provider: RuntimeProviderName,
  model: string,
  ok: boolean,
  kind: RuntimeModelFailureKind = "model_unavailable",
  error?: unknown,
  healthScope: string = DEFAULT_RUNTIME_HEALTH_SCOPE,
): void {
  const scope = normalizeHealthScope(healthScope);
  if (ok) {
    clearRuntimeModelHealth(provider, model, scope);
    providerHealth.delete(providerHealthKey(provider, scope));
    return;
  }

  const key = healthKey(provider, model, GLOBAL_ROLE, scope);
  const map = isGlobalModelFailure(kind) || isGlobalProviderFailure(kind)
    ? hardHealth
    : softHealth;
  const prior = map.get(key);
  const now = Date.now();
  const ttl = ttlFor(kind);
  const multiplier = Math.min(4, Math.max(1, (prior?.consecutiveFailures ?? 0) + 1));
  map.set(key, {
    provider,
    healthScope: scope,
    model,
    role: GLOBAL_ROLE,
    kind,
    consecutiveFailures: (prior?.consecutiveFailures ?? 0) + 1,
    lastFailureAt: now,
    unhealthyUntil: now + ttl * multiplier,
    lastError: error == null
      ? null
      : (error instanceof Error ? error.message : String(error)).slice(0, 500),
  });
  if (isGlobalProviderFailure(kind)) {
    markRuntimeProviderFailure(provider, kind, error, scope);
  }
}

export class RuntimeModelCascadeExhaustedError extends Error {
  readonly attempts: RuntimeModelAttemptTrace[];
  readonly lastError: unknown;

  constructor(message: string, attempts: RuntimeModelAttemptTrace[], lastError?: unknown) {
    super(message);
    this.name = "RuntimeModelCascadeExhaustedError";
    this.attempts = attempts;
    this.lastError = lastError;
    if (lastError instanceof Error) {
      (this as Error & { cause?: unknown }).cause = lastError;
    }
  }
}

export function isRuntimeModelCascadeExhaustedError(
  error: unknown,
): error is RuntimeModelCascadeExhaustedError {
  return error instanceof RuntimeModelCascadeExhaustedError ||
    (!!error &&
      typeof error === "object" &&
      (error as { name?: unknown }).name === "RuntimeModelCascadeExhaustedError");
}

export function unwrapRuntimeCascadeError(error: unknown): unknown {
  if (isRuntimeModelCascadeExhaustedError(error)) {
    return error.lastError ?? (error as Error & { cause?: unknown }).cause ?? error;
  }
  return error;
}
