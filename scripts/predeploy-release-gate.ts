#!/usr/bin/env tsx
/**
 * predeploy-release-gate.ts — Task #1606: Production Parity Recovery & Release Gate Lock
 *
 * Hard-blocks deployment if any release integrity condition is not met.
 * Run this script BEFORE deploying to production.
 *
 * Hard-block conditions (any failure = deploy blocked):
 *   - Git working tree is dirty (uncommitted changes)
 *   - Release candidate SHA not recorded in .local/release/RELEASE_CANDIDATE.md
 *   - `npm run check` fails (TypeScript type errors)
 *   - `npm run build` fails
 *   - Unit tests fail (vitest.unit.config.ts)
 *   - Contract tests fail (test:contracts)
 *   - npm audit --audit-level=high has vulnerabilities
 *   - Required env vars missing
 *   - Migration verification not run (DATABASE_URL must be set to verify)
 *
 * Warn-only (non-zero exit logged but does not block unless BLOCK_ON_BENCHMARK_DIFF=1):
 *   - Benchmark diff failures
 *
 * Usage:
 *   npx tsx scripts/predeploy-release-gate.ts
 *   SKIP_BUILD=1 npx tsx scripts/predeploy-release-gate.ts   # skip build step
 *   SKIP_AUDIT=1 npx tsx scripts/predeploy-release-gate.ts   # skip npm audit
 */

import { execSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";

const blocks: string[] = [];
const warnings: string[] = [];

function pass(label: string, detail?: string) {
  console.log(`${GREEN}[PASS]${RESET} ${label}${detail ? " — " + detail : ""}`);
}
function warn(label: string, detail?: string) {
  warnings.push(label);
  console.warn(`${YELLOW}[WARN]${RESET} ${label}${detail ? " — " + detail : ""}`);
}
function block(label: string, detail?: string) {
  blocks.push(label);
  console.error(`${RED}[BLOCK]${RESET} ${label}${detail ? " — " + detail : ""}`);
}
function info(label: string) {
  console.log(`       ${label}`);
}

function runSync(cmd: string, args: string[], opts: { timeout?: number } = {}): { ok: boolean; output: string } {
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    env: process.env,
    timeout: opts.timeout ?? 300_000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = ((result.stdout ?? "") + (result.stderr ?? "")).trim();
  const ok = result.status === 0 && !result.error;
  return { ok, output };
}

console.log(`\n${BOLD}============================================================${RESET}`);
console.log(`${BOLD} RESONANCE Pre-Deploy Release Gate — Task #1606${RESET}`);
console.log(`${BOLD}============================================================${RESET}\n`);

// ── 1. Git dirty check ────────────────────────────────────────────────────────
console.log(`${BOLD}[1/9] Git working tree state...${RESET}`);
const gitStatus = runSync("git", ["status", "--porcelain"]);
if (!gitStatus.ok || gitStatus.output.length > 0) {
  block("Git working tree is dirty", "Commit or stash all changes before deploying");
  if (gitStatus.output) info(gitStatus.output.slice(0, 200));
} else {
  pass("Git working tree is clean");
}

// ── 2. Release candidate SHA ──────────────────────────────────────────────────
console.log(`\n${BOLD}[2/9] Release candidate recorded...${RESET}`);
const rcPath = join(ROOT, ".local", "release", "RELEASE_CANDIDATE.md");
if (!existsSync(rcPath)) {
  block("RELEASE_CANDIDATE.md not found", "Run Step 1 of task #1606 first");
} else {
  const rcContent = readFileSync(rcPath, "utf8");
  const shaMatch = rcContent.match(/Release SHA[:\s|]+`?([0-9a-f]{40})`?/i);
  if (!shaMatch) {
    block("RELEASE_CANDIDATE.md does not contain a 40-char Release SHA");
  } else {
    const recordedSha = shaMatch[1];
    let headSha = "unknown";
    try { headSha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); } catch {}
    if (recordedSha === headSha) {
      pass("Release SHA matches current HEAD", recordedSha.slice(0, 12));
    } else {
      block(`Release SHA mismatch`, `recorded=${recordedSha.slice(0, 12)} HEAD=${headSha.slice(0, 12)}`);
    }
  }
}

// ── 3. TypeScript check ───────────────────────────────────────────────────────
console.log(`\n${BOLD}[3/9] TypeScript type check (npm run check)...${RESET}`);
const checkResult = runSync("npm", ["run", "check"], { timeout: 120_000 });
if (checkResult.ok) {
  pass("npm run check passed");
} else {
  block("npm run check failed — type errors present");
  if (checkResult.output) info(checkResult.output.slice(0, 500));
}

// ── 4a. Write build fingerprint ───────────────────────────────────────────────
// Write build fingerprint to server/build-info.json (gitignored, deploy-stable).
// Since the file is gitignored, writing it cannot dirty the working tree — the dirty-tree check
// that runs before this step is unaffected regardless of order.
// script/build.ts also calls write-build-info.ts (via OUT_PATH=server/build-info.json) so that
// npm run build always produces a fresh fingerprint for the deployed artifact.
console.log(`\n${BOLD}[4a/9] Writing build fingerprint (scripts/write-build-info.ts)...${RESET}`);
const buildInfoResult = runSync("npx", ["tsx", "scripts/write-build-info.ts"], { timeout: 30_000 });
if (buildInfoResult.ok) {
  pass("Build fingerprint written to server/build-info.json");
} else {
  block("write-build-info.ts failed — deploy would produce gitSha=unknown in diagnostics");
  if (buildInfoResult.output) info(buildInfoResult.output.slice(0, 500));
}

// ── 4. Build ──────────────────────────────────────────────────────────────────
if (process.env.SKIP_BUILD === "1") {
  warn("[4/9] Build step skipped (SKIP_BUILD=1)");
} else {
  console.log(`\n${BOLD}[4/9] Production build (npm run build)...${RESET}`);
  const buildResult = runSync("npm", ["run", "build"], { timeout: 180_000 });
  if (buildResult.ok) {
    pass("npm run build passed");
  } else {
    block("npm run build failed");
    if (buildResult.output) info(buildResult.output.slice(0, 500));
  }
}

// ── 5. Unit tests ─────────────────────────────────────────────────────────────
console.log(`\n${BOLD}[5/9] Unit tests (vitest.unit.config.ts)...${RESET}`);
const unitResult = runSync("npx", ["vitest", "run", "--config", "vitest.unit.config.ts"], { timeout: 180_000 });
if (unitResult.ok) {
  pass("Unit tests passed");
} else {
  block("Unit tests failed");
  if (unitResult.output) info(unitResult.output.slice(0, 500));
}

// ── 6. Contract tests ─────────────────────────────────────────────────────────
// package.json has no "test:contracts" script — invoke vitest directly via the contracts config.
console.log(`\n${BOLD}[6/9] Contract tests (vitest.contracts.config.ts)...${RESET}`);
const contractResult = runSync("npx", ["vitest", "run", "--config", "vitest.contracts.config.ts"], { timeout: 180_000 });
if (contractResult.ok) {
  pass("Contract tests passed");
} else {
  block("Contract tests failed");
  if (contractResult.output) info(contractResult.output.slice(0, 500));
}

// ── 7. npm audit ──────────────────────────────────────────────────────────────
if (process.env.SKIP_AUDIT === "1") {
  warn("[7/9] npm audit skipped (SKIP_AUDIT=1)");
} else {
  console.log(`\n${BOLD}[7/9] Security audit (npm audit --audit-level=high)...${RESET}`);
  const auditResult = runSync("npm", ["audit", "--audit-level=high"], { timeout: 60_000 });
  if (auditResult.ok) {
    pass("npm audit: no high/critical vulnerabilities");
  } else {
    block("npm audit found high/critical vulnerabilities", "Resolve before deploying");
    if (auditResult.output) info(auditResult.output.slice(0, 500));
  }
}

// ── 8. Required env vars and feature flags ────────────────────────────────────
console.log(`\n${BOLD}[8/9] Required env vars and feature flags...${RESET}`);
const REQUIRED_ENV_VARS: Array<{ name: string }> = [
  { name: "DATABASE_URL" },
  { name: "OPENAI_API_KEY" },
];
// Feature-flag policy (Task #2235, WS7 flag triage):
// - The four guarantee flags below are DEFAULT ON in code (feature-flags.ts).
//   Unset ⇒ active. The gate therefore passes when the var is unset or truthy
//   and BLOCKS only when an explicit falsy value (kill switch) is present —
//   deploying with a kill switch engaged must be a deliberate, visible act.
// - AUTHORITATIVE_SYNTHESIS_STATE_V1 is opt-in (default OFF, experimental).
//   Its parser now accepts 1/true/on/yes like every other flag (the old
//   strict === "true" rule is gone). Unset/falsy is WARN, not a block:
//   dev opts in via the workflow env; production intentionally does not.
const TRUTHY_FLAG_VALUES = new Set(["1", "true", "on", "yes"]);
const DEFAULT_ON_FLAGS: Array<{ name: string }> = [
  { name: "DELIVERY_TIERS_V1" },
  { name: "SYNTHESIS_NORMALIZATION_V1" },
  { name: "MASTER_COHERENCE_V1" },
  { name: "RUNTIME_ATTRIBUTION_ENABLED" },
];
const OPT_IN_FLAGS: Array<{ name: string }> = [
  { name: "AUTHORITATIVE_SYNTHESIS_STATE_V1" },
];

for (const { name } of REQUIRED_ENV_VARS) {
  const val = process.env[name];
  if (!val) {
    block(`Required env var missing: ${name}`);
  } else {
    pass(`Env var present: ${name}`);
  }
}

for (const { name } of DEFAULT_ON_FLAGS) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") {
    pass(`Feature flag active by default: ${name} (unset ⇒ ON per Task #2235)`);
  } else if (TRUTHY_FLAG_VALUES.has(raw.trim().toLowerCase())) {
    pass(`Feature flag explicitly enabled: ${name}=${raw}`);
  } else {
    block(
      `${name}=${JSON.stringify(raw)} — kill switch engaged for a default-ON guarantee flag. Unset it (or set a truthy value) before deploying, or record an explicit sign-off for shipping with this guarantee disabled.`,
    );
  }
}

for (const { name } of OPT_IN_FLAGS) {
  const raw = process.env[name];
  const active = raw !== undefined && TRUTHY_FLAG_VALUES.has(raw.trim().toLowerCase());
  if (active) {
    pass(`Opt-in feature flag enabled: ${name}=${raw}`);
  } else {
    warn(
      `Opt-in feature flag not enabled: ${name}=${raw === undefined ? "(unset)" : JSON.stringify(raw)} — default OFF. Dev workflow opts in; production intentionally does not (Task #2235). Enable deliberately if the experimental path should ship.`,
    );
  }
}

// ── 9. Migration verification ─────────────────────────────────────────────────
console.log(`\n${BOLD}[9/9] Migration verification...${RESET}`);
if (!process.env.DATABASE_URL) {
  block("DATABASE_URL not set — cannot verify migrations");
} else {
  console.log("  Running verify-migrations.ts (may take a moment)...");
  const migrResult = runSync("npx", ["tsx", "scripts/verify-migrations.ts"], { timeout: 120_000 });
  if (migrResult.ok) {
    pass("Migration verification passed");
  } else {
    block("Migration verification failed — schema drift or apply errors detected");
    if (migrResult.output) info(migrResult.output.slice(0, 500));
  }
}

// ── Benchmark diff — blocks on non-zero exit per task #1606 gate spec ────────
// Spec: "if non-zero, gate blocks and #1608 must run first; if zero (warnings only), log WARN"
// A zero exit with printed warnings is the only non-blocking case.
if (existsSync(join(ROOT, "scripts", "benchmarks", "run-suite.ts"))) {
  console.log(`\n${BOLD}[Optional] Benchmark diff check...${RESET}`);
  const benchResult = runSync("npx", ["tsx", "scripts/benchmarks/run-suite.ts", "--diff-only"], { timeout: 300_000 });
  if (benchResult.ok) {
    // Exit 0 — either clean pass or warnings-only. Log any output as WARN for visibility.
    if (benchResult.output && benchResult.output.trim().length > 0) {
      warn("Benchmark diff: exit 0 with output (warnings only — not blocking)");
      info(benchResult.output.slice(0, 500));
    } else {
      pass("Benchmark diff: no regressions");
    }
  } else {
    // Non-zero exit → hard block. Run task #1608 to regenerate baseline before retrying.
    block("Benchmark diff non-zero exit — run task #1608 to regenerate baseline before deploying");
    if (benchResult.output) info(benchResult.output.slice(0, 500));
  }
}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\n${BOLD}============================================================${RESET}`);
console.log(`${BOLD} Gate Summary${RESET}`);
console.log(`${BOLD}============================================================${RESET}`);
console.log(`  Hard blocks: ${blocks.length}`);
console.log(`  Warnings:    ${warnings.length}`);

if (blocks.length > 0) {
  console.error(`\n${RED}${BOLD}VERDICT: DEPLOY BLOCKED${RESET}`);
  for (const b of blocks) console.error(`  ${RED}✗${RESET} ${b}`);
  process.exit(1);
}

if (warnings.length > 0) {
  console.warn(`\n${YELLOW}VERDICT: DEPLOY AUTHORIZED WITH WARNINGS${RESET}`);
  for (const w of warnings) console.warn(`  ${YELLOW}⚠${RESET} ${w}`);
} else {
  console.log(`\n${GREEN}${BOLD}VERDICT: DEPLOY AUTHORIZED${RESET}`);
}
console.log(`\nNext: follow DEPLOYMENT_CHECKLIST.md — deploy exact SHA via Replit console.\n`);
