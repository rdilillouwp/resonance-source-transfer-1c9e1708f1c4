#!/usr/bin/env tsx
/**
 * write-build-info.ts — Task #1606: Production Parity Recovery & Release Gate Lock
 *
 * Generates server/build-info.json (or .local/release/build-info.json) at build time.
 * The server reads this file at startup to expose gitSha, branch, timestamp, and hashes
 * via GET /api/admin/runtime-diagnostics.
 *
 * If any git command fails, gitSha is set to "unknown" so the diagnostics endpoint
 * hard-fails the parity gate rather than silently passing with stale data.
 *
 * Usage:
 *   npx tsx scripts/write-build-info.ts
 *   OUT_PATH=.local/release/build-info.json npx tsx scripts/write-build-info.ts
 */

import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

const ROOT = process.cwd();

function runGit(args: string): string {
  try {
    return execSync(`git ${args}`, { encoding: "utf8", cwd: ROOT }).trim();
  } catch {
    return "unknown";
  }
}

function hashFile(filePath: string): string {
  if (!existsSync(filePath)) return "unknown";
  try {
    const content = readFileSync(filePath);
    return createHash("sha256").update(content).digest("hex");
  } catch {
    return "unknown";
  }
}

function readPackageVersion(): string {
  try {
    const pkgPath = join(ROOT, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

const gitSha = runGit("rev-parse HEAD");
const gitBranch = runGit("rev-parse --abbrev-ref HEAD");
const buildTimestamp = new Date().toISOString();
const packageVersion = readPackageVersion();
const packageLockHash = hashFile(join(ROOT, "package-lock.json"));

const buildInfo = {
  gitSha,
  gitBranch,
  buildTimestamp,
  packageVersion,
  packageLockHash,
};

// Default output: server/build-info.json — the deploy-stable location.
// This file is gitignored so writing it never dirties the committed tree.
// It IS included in deployed artifacts because Replit deployment copies the workspace.
// Override with OUT_PATH env var (e.g. OUT_PATH=.local/release/build-info.json for local gate runs).
const outPath = process.env.OUT_PATH ?? join(ROOT, "server", "build-info.json");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(buildInfo, null, 2) + "\n");

if (gitSha === "unknown") {
  console.warn("[write-build-info] WARNING: gitSha is 'unknown' — diagnostics parity gate will FAIL.");
} else {
  console.log(`[write-build-info] Written: ${outPath}`);
  console.log(`  gitSha:          ${gitSha}`);
  console.log(`  gitBranch:       ${gitBranch}`);
  console.log(`  buildTimestamp:  ${buildTimestamp}`);
  console.log(`  packageVersion:  ${packageVersion}`);
  console.log(`  packageLockHash: ${packageLockHash}`);
}
