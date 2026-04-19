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
 * generators task. **Default ON** as of task #776 — the validation
 * program (benchmark + hostile + simple + hallucination + challenge
 * suites) signed off in `docs/output-architecture/validation-v1.md`.
 * Set `PUBLIC_RESPONSE_V2=0` to force the legacy sanitizer chain.
 *
 * Read this through `featureFlags.publicResponseV2` rather than
 * `process.env.PUBLIC_RESPONSE_V2` directly.
 */
export const featureFlags = {
  get publicResponseV2(): boolean {
    return flag("PUBLIC_RESPONSE_V2", true);
  },
  /**
   * ADAPTIVE_ROUTING_V2 — gates the new prompt-complexity-driven adaptive
   * routing path (light / structured / full). **Default ON** as of task
   * #776 — the simple-suite routing-trace assertions confirmed the light
   * path skips the heavy enrichment phases on simple-class prompts. Set
   * `ADAPTIVE_ROUTING_V2=0` to fall back to the legacy tier classifier.
   */
  get adaptiveRoutingV2(): boolean {
    return flag("ADAPTIVE_ROUTING_V2", true);
  },
};

/** Test-only: reset cached flag values so env changes are re-read. */
export function __resetFeatureFlagCacheForTests(): void {
  cache.clear();
}
