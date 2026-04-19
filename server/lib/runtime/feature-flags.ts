// Centralized feature-flag registry for runtime-gated paths.
//
// Flags here are READ-ONLY at runtime: each flag is resolved once from its
// environment variable on first access and cached. To flip a flag in
// production, set the env var and restart the process. This keeps flag
// state predictable across a request lifecycle and avoids mid-run drift.
//
// Default policy: every flag defaults to OFF. A flag is ON only when its
// env var is set to one of: "1", "true", "on", "yes" (case-insensitive).

const TRUTHY = new Set(["1", "true", "on", "yes"]);

function readBoolEnv(name: string, defaultValue = false): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  return TRUTHY.has(raw.trim().toLowerCase());
}

const cache = new Map<string, boolean>();

function flag(name: string, defaultValue = false): boolean {
  if (!cache.has(name)) {
    cache.set(name, readBoolEnv(name, defaultValue));
  }
  return cache.get(name)!;
}

/**
 * PUBLIC_RESPONSE_V2 — gates the new typed `PublicResponse` path
 * (response generators + assembler) defined for task #761 / response
 * generators task. Default OFF. The legacy sanitizer chain remains the
 * source of truth for public output until this flag is flipped on AND
 * the validation program has signed off.
 *
 * Read this through `featureFlags.publicResponseV2` rather than
 * `process.env.PUBLIC_RESPONSE_V2` directly.
 */
export const featureFlags = {
  get publicResponseV2(): boolean {
    return flag("PUBLIC_RESPONSE_V2", false);
  },
  /**
   * ADAPTIVE_ROUTING_V2 — gates the new prompt-complexity-driven adaptive
   * routing path (light / structured / full) that ships with the response
   * generators task. Default OFF so the existing tier classification
   * remains the source of truth until validation signs off.
   */
  get adaptiveRoutingV2(): boolean {
    return flag("ADAPTIVE_ROUTING_V2", false);
  },
};

/** Test-only: reset cached flag values so env changes are re-read. */
export function __resetFeatureFlagCacheForTests(): void {
  cache.clear();
}
