/**
 * build-identity.ts — Single authoritative resolver for the deployed commit SHA.
 *
 * Resolution order (first non-"unknown" / non-null value wins):
 *   1. Production: packaged dist/build-info.json; development: git HEAD
 *   2. COMMIT_SHA env var       — deployment fallback, never allowed to mask
 *                                 a contradictory packaged artifact identity
 *   3. Production: git HEAD fallback; development: packaged build-info fallback
 *   4. legacy build-info paths  — compatibility fallback only
 *   5. "unknown"                — all sources unavailable
 *
 * The environment-sensitive middle rung matters: a production process must
 * identify the bundle it is actually executing, even when the checkout moved
 * after that bundle was created. A source/dev process instead identifies the
 * current checkout and must not be shadowed by a stale dist artifact.
 *
 * Both the public readiness endpoint (/api/health) and the admin diagnostics
 * endpoint (/api/admin/runtime-diagnostics) import from this module so they
 * always expose an identical SHA.
 */

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

export const PACKAGED_BUILD_INFO_PATHS: readonly string[] = [
  join(process.cwd(), "dist", "build-info.json"),
  join(process.cwd(), ".local", "release", "build-info.json"),
];

export const LEGACY_BUILD_INFO_PATHS: readonly string[] = [
  join(process.cwd(), "server", "build-info.json"),
];

/** Ordered compatibility probe list — first valid read wins. */
export const BUILD_INFO_PATHS: readonly string[] = [
  ...PACKAGED_BUILD_INFO_PATHS,
  ...LEGACY_BUILD_INFO_PATHS,
];

/**
 * Reads the first valid build-info file and returns its `gitSha` string, or
 * null when every path is absent, unparseable, or carries "unknown".
 */
export function readBuildInfoSha(
  paths: readonly string[] = BUILD_INFO_PATHS,
): string | null {
  for (const p of paths) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(p, "utf8"));
      if (
        parsed !== null &&
        typeof parsed === "object" &&
        "gitSha" in parsed &&
        typeof (parsed as Record<string, unknown>).gitSha === "string" &&
        (parsed as Record<string, unknown>).gitSha !== "unknown"
      ) {
        return (parsed as Record<string, unknown>).gitSha as string;
      }
    } catch {
      // file missing or unparseable — try next path
    }
  }
  return null;
}

/**
 * Reads the first valid build-info file and returns the full record (used by
 * admin diagnostics to expose gitBranch, buildTimestamp, etc.), or null.
 */
export function readBuildInfo(
  paths: readonly string[] = BUILD_INFO_PATHS,
): Record<string, string> | null {
  for (const p of paths) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(p, "utf8"));
      if (parsed !== null && typeof parsed === "object") {
        return parsed as Record<string, string>;
      }
    } catch {
      // file missing or unparseable — try next path
    }
  }
  return null;
}

/**
 * Runs `git rev-parse HEAD` synchronously and returns the trimmed SHA, or
 * null when git is unavailable or not inside a repository.
 */
export function readGitSha(): string | null {
  try {
    const sha = execSync("git rev-parse HEAD", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return sha.length > 0 ? sha : null;
  } catch {
    return null;
  }
}

/** Resolve the identity of the code this process is actually executing. */
export function resolveDeployedCommit(): string {
  const environmentCommit = process.env.COMMIT_SHA?.trim();
  const explicit = environmentCommit && environmentCommit !== "unknown"
    ? environmentCommit
    : null;
  const packaged = readBuildInfoSha(PACKAGED_BUILD_INFO_PATHS);
  const git = readGitSha();
  const legacy = readBuildInfoSha(LEGACY_BUILD_INFO_PATHS);

  // A packaged production artifact is the strongest evidence of what bytes are
  // actually executing. COMMIT_SHA remains a deployment fallback, but cannot
  // be used to relabel a stale or mismatched bundle as the current checkout.
  return process.env.NODE_ENV === "production"
    ? packaged ?? explicit ?? git ?? legacy ?? "unknown"
    : git ?? explicit ?? packaged ?? legacy ?? "unknown";
}
