import { promises as fs } from "fs";
import path from "path";
import { createHash } from "crypto";
import type { ValidationSuite } from "./types";
import { storage } from "../../storage";

export const SUITES_ROOT = path.resolve(process.cwd(), "validation_suites");

// Process-local first-line-of-defense cache. The authoritative immutability
// store is the validation_suite_hashes DB table; this map only short-circuits
// repeated within-process loads to avoid hammering the DB.
const suiteHashRegistry = new Map<string, string>();

function suiteHashKey(suiteId: string, version: string): string {
  return `${suiteId}@${version}`;
}

// Deep canonical serialization: recursively sorts all object keys so the
// resulting JSON is reproducible regardless of in-memory key ordering.
// (Plain JSON.stringify(value, replacer) would silently filter out keys —
// that is NOT what we want; we want a stable string for hashing every
// nested field. See task #850 hard rule 3.)
function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src).sort()) out[k] = canonicalize(src[k]);
    return out;
  }
  return value;
}

export function suiteCanonicalHash(suite: ValidationSuite): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(suite))).digest("hex");
}

export class SuiteImmutabilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SuiteImmutabilityError";
  }
}

function recordAndVerifyInMemory(suite: ValidationSuite): string {
  const key = suiteHashKey(suite.suite_id, suite.version);
  const hash = suiteCanonicalHash(suite);
  const known = suiteHashRegistry.get(key);
  if (known && known !== hash) {
    throw new SuiteImmutabilityError(
      `suite ${key} content changed since first load (${known} → ${hash}); bump version instead of mutating`,
    );
  }
  if (!known) suiteHashRegistry.set(key, hash);
  return hash;
}

// Durable enforcement. Persists the canonical hash for (suite_id, version)
// to the validation_suite_hashes table on first observation and rejects any
// future load whose computed hash differs from the stored one — across
// process restarts. Falls back to in-memory enforcement if the DB is
// unreachable so that test suites with mocked storage still work.
async function recordAndVerifyDurable(suite: ValidationSuite): Promise<string> {
  const hash = recordAndVerifyInMemory(suite);
  try {
    const existing = await storage.getValidationSuiteHash(suite.suite_id, suite.version);
    if (existing && existing.suiteHash !== hash) {
      throw new SuiteImmutabilityError(
        `suite ${suiteHashKey(suite.suite_id, suite.version)} content changed since first persisted load (db=${existing.suiteHash} → computed=${hash}); bump version instead of mutating`,
      );
    }
    if (!existing) {
      await storage.recordValidationSuiteHash({
        suiteId: suite.suite_id,
        suiteVersion: suite.version,
        suiteHash: hash,
      });
    }
  } catch (err) {
    if (err instanceof SuiteImmutabilityError) throw err;
    // Storage unavailable (e.g. unit tests with no DB) — in-memory check
    // already enforced; do not block the load.
  }
  return hash;
}

export async function listSuites(): Promise<Array<{ suite_id: string; version: string; description: string; promptCount: number; hash: string }>> {
  let entries: string[] = [];
  try {
    entries = await fs.readdir(SUITES_ROOT);
  } catch (err: unknown) {
    console.warn('[VALIDATION-SUITE-LOADER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return [];
  }
  const out = [];
  for (const f of entries) {
    if (!f.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(SUITES_ROOT, f), "utf8");
      const s = JSON.parse(raw) as ValidationSuite;
      const hash = await recordAndVerifyDurable(s);
      out.push({ suite_id: s.suite_id, version: s.version, description: s.description, promptCount: s.prompts.length, hash });
    } catch (err: unknown) {
      console.warn('[VALIDATION-SUITE-LOADER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
      /* skip malformed */
    }
  }
  return out;
}

// Load a suite by id and (optionally) a specific version. If `version` is
// omitted, returns the lexicographically latest version.
export async function loadSuite(suiteId: string, version?: string): Promise<ValidationSuite | null> {
  let entries: string[] = [];
  try {
    entries = await fs.readdir(SUITES_ROOT);
  } catch (err: unknown) {
    console.warn('[VALIDATION-SUITE-LOADER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return null;
  }
  const candidates: ValidationSuite[] = [];
  for (const f of entries) {
    if (!f.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(SUITES_ROOT, f), "utf8");
      const s = JSON.parse(raw) as ValidationSuite;
      if (s.suite_id !== suiteId) continue;
      if (version && s.version !== version) continue;
      await recordAndVerifyDurable(s);
      candidates.push(s);
    } catch (err: unknown) {
      console.warn('[VALIDATION-SUITE-LOADER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
      /* skip */
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.version.localeCompare(a.version));
  return candidates[0];
}

// Test-only helper: clear the immutability registry. Not used in production.
export function __resetSuiteHashRegistryForTests(): void {
  suiteHashRegistry.clear();
}
