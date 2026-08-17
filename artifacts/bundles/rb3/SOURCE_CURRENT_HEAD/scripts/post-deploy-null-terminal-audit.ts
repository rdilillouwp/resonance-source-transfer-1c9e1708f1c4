#!/usr/bin/env tsx
// Task #1637 — Post-deploy NULL terminal audit script.
// Task #1661 — Added --all-time flag + scope labels for migration precheck.
//
// Deterministically checks for terminal sessions where publication_state is NULL.
// Run pre-deploy with --baseline to snapshot counts + session IDs; run post-deploy
// without it to verify no new violations were introduced by the release.
//
// Uses the shared helpers from server/lib/publication-invariant-check.ts so the
// script and admin API execute identical SQL against the same terminal status list.
//
// Diff algorithm (release-grade guarantee):
//   - Baseline records the `since` timestamp used and the set of violating session IDs.
//   - Verify reuses the baseline `since` (deterministic window — not "now - 24h").
//   - Any session ID in the post-deploy result that was NOT in the baseline snapshot
//     is definitively a new violation introduced by this release.
//   - Net-neutral count changes (old violations repaired, new ones introduced) are
//     detected because the ID sets differ even when total counts are equal.
//
// Usage:
//   npx tsx scripts/post-deploy-null-terminal-audit.ts
//   npx tsx scripts/post-deploy-null-terminal-audit.ts --since 2026-01-01T00:00:00Z
//   npx tsx scripts/post-deploy-null-terminal-audit.ts --all-time
//   npx tsx scripts/post-deploy-null-terminal-audit.ts --baseline
//
// Exit 0 = clean (no new terminal NULL sessions attributable to this release).
// Exit 1 = new violations detected (printed with detail), or database error.

import {
  runPublicationInvariantCheck,
  getViolatingSessionIds,
  type PublicationInvariantViolationRow,
} from "../server/lib/publication-invariant-check";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join, resolve } from "path";

const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";

const ROOT = resolve(import.meta.dirname, "..");
const LOCAL_DIR = join(ROOT, ".local");
const BASELINE_FILE = join(LOCAL_DIR, "null-terminal-baseline.json");

// Parse CLI flags
const args = process.argv.slice(2);
const isBaseline = args.includes("--baseline");
const isAllTime = args.includes("--all-time");
const sinceIdx = args.indexOf("--since");
const explicitSince = sinceIdx !== -1 && args[sinceIdx + 1] ? args[sinceIdx + 1] : null;

if (explicitSince !== null) {
  const parsed = new Date(explicitSince);
  if (isNaN(parsed.getTime())) {
    console.error(`[ERROR] Invalid --since value: ${explicitSince}`);
    process.exit(1);
  }
}

console.log(`\n${BOLD}============================================================${RESET}`);
console.log(`${BOLD} RESONANCE Post-Deploy NULL Terminal Audit — Task #1637${RESET}`);
console.log(`${BOLD}============================================================${RESET}`);

interface BaselineSnapshot {
  since: string;
  queriedAt: string;
  violationCount: number;
  rows: PublicationInvariantViolationRow[];
  sessionIds: number[];
}

// Derive the effective `since` date (null = all-time).
function effectiveSince(fallback: Date): Date | null {
  if (isAllTime) return null;
  if (explicitSince) return new Date(explicitSince);
  return fallback;
}

// Human-readable scope label printed in the audit header.
function scopeLabel(since: Date | null): string {
  if (since === null) return "[SCOPE: all-time]";
  return `[SCOPE: last 24h]`;
}

async function main() {
  if (isBaseline) {
    // ── Baseline (pre-deploy snapshot) mode ─────────────────────────────────
    const since = effectiveSince(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const label = scopeLabel(since);

    console.log(`  Mode:    BASELINE (pre-deploy snapshot)`);
    console.log(`  ${label}`);
    console.log(`  Since:   ${since ? since.toISOString() : "all-time"}\n`);

    let result, sessionIds: number[];
    try {
      [result, sessionIds] = await Promise.all([
        runPublicationInvariantCheck(since),
        getViolatingSessionIds(since),
      ]);
    } catch (err: any) {
      console.error(`[ERROR] Database query failed: ${err?.message ?? String(err)}`);
      process.exit(1);
    }

    const { violationCount, rows, since: sinceIso, queriedAt } = result;
    const snapshot: BaselineSnapshot = { since: sinceIso, queriedAt, violationCount, rows, sessionIds };

    // Ensure .local/ directory exists before writing
    if (!existsSync(LOCAL_DIR)) {
      try {
        mkdirSync(LOCAL_DIR, { recursive: true });
      } catch (err: any) {
        console.error(`[ERROR] Failed to create .local directory: ${err?.message ?? String(err)}`);
        process.exit(1);
      }
    }

    try {
      writeFileSync(BASELINE_FILE, JSON.stringify(snapshot, null, 2), "utf8");
    } catch (err: any) {
      console.error(`[ERROR] Failed to write baseline file: ${err?.message ?? String(err)}`);
      process.exit(1);
    }

    if (violationCount === 0) {
      console.log(`${GREEN}[BASELINE]${RESET} No terminal NULL sessions since ${sinceIso}.`);
    } else {
      console.log(`${YELLOW}[BASELINE]${RESET} ${violationCount} pre-existing terminal NULL session(s):`);
      for (const r of rows) {
        console.log(`  • status=${r.status}  publication_state=${r.publicationState ?? "NULL"}  count=${r.cnt}`);
      }
      console.log(`  Session IDs recorded: [${sessionIds.slice(0, 10).join(", ")}${sessionIds.length > 10 ? `, …+${sessionIds.length - 10}` : ""}]`);
      console.log(`  These are pre-existing violations. Post-deploy run will diff against this baseline.`);
    }
    console.log(`  Snapshot written: ${BASELINE_FILE}\n`);
    process.exit(0);
  }

  // ── Post-deploy verify mode ──────────────────────────────────────────────
  // Determine the `since` to use: prefer baseline's recorded `since` for a
  // deterministic window, fall back to explicit --since, then to 24h ago.
  let baselineSnapshot: BaselineSnapshot | null = null;
  if (existsSync(BASELINE_FILE)) {
    try {
      const raw = readFileSync(BASELINE_FILE, "utf8");
      baselineSnapshot = JSON.parse(raw) as BaselineSnapshot;
    } catch {
      console.log(`${YELLOW}[WARN]${RESET} Could not read baseline file — running standalone check.\n`);
    }
  }

  let since: Date | null;
  let label: string;

  if (isAllTime) {
    since = null;
    label = "[SCOPE: all-time]";
    console.log(`  Mode:    VERIFY (all-time scope — migration precheck)`);
    console.log(`  ${label}`);
    console.log(`  Since:   all-time (no date filter)\n`);
  } else if (explicitSince) {
    since = new Date(explicitSince);
    label = `[SCOPE: since ${explicitSince}]`;
    console.log(`  Mode:    VERIFY (post-deploy check)`);
    console.log(`  ${label}`);
    console.log(`  Since:   ${since.toISOString()} (explicit --since overrides baseline)\n`);
  } else if (baselineSnapshot?.since && baselineSnapshot.since !== "all-time") {
    since = new Date(baselineSnapshot.since);
    label = "[SCOPE: last 24h]";
    console.log(`  Mode:    VERIFY (post-deploy check)`);
    console.log(`  ${label}`);
    console.log(`  Since:   ${since.toISOString()} (reused from baseline snapshot)\n`);
  } else {
    since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    label = "[SCOPE: last 24h]";
    console.log(`  Mode:    VERIFY (post-deploy check — no baseline)`);
    console.log(`  ${label}`);
    console.log(`  Since:   ${since.toISOString()} (default 24h ago)\n`);
  }

  let result, currentSessionIds: number[];
  try {
    [result, currentSessionIds] = await Promise.all([
      runPublicationInvariantCheck(since),
      getViolatingSessionIds(since),
    ]);
  } catch (err: any) {
    console.error(`[ERROR] Database query failed: ${err?.message ?? String(err)}`);
    process.exit(1);
  }

  const { violationCount, rows } = result;

  if (violationCount === 0) {
    const sinceStr = since ? since.toISOString() : "all-time";
    console.log(`${GREEN}[PASS]${RESET} ${label} No terminal NULL sessions since ${sinceStr}.`);
    console.log();
    process.exit(0);
  }

  // --all-time mode: no baseline diff — report absolute count
  if (isAllTime) {
    console.error(`${RED}[FAIL]${RESET} ${label} ${violationCount} terminal NULL session(s) detected (all-time, no baseline diff):`);
    console.error();
    for (const r of rows) {
      console.error(`  • status=${r.status}  publication_state=${r.publicationState ?? "NULL"}  count=${r.cnt}`);
    }
    console.error();
    console.error(`  Run repair script before applying migration 0057.`);
    console.error(`  Reference: npx tsx scripts/repair-null-publication-state.ts --dry-run --all-time`);
    console.error();
    process.exit(1);
  }

  if (!baselineSnapshot) {
    // No baseline — report all violations as unattributed
    console.error(`${RED}[FAIL]${RESET} ${label} ${violationCount} terminal NULL session(s) detected (no baseline to diff against):`);
    console.error();
    for (const r of rows) {
      console.error(`  • status=${r.status}  publication_state=${r.publicationState ?? "NULL"}  count=${r.cnt}`);
    }
    console.error();
    console.error(`  Fix: ensure all terminal-state writes include publication_state.`);
    console.error(`  Run --baseline before deploying to enable pre/post diffing.`);
    console.error();
    process.exit(1);
  }

  // ── Session-ID set diff: the only release-grade guarantee ──────────────
  // A session is a NEW violation iff its ID appears post-deploy but was not
  // present in the baseline snapshot. This detects net-neutral cases where
  // old violations were repaired while new ones were introduced simultaneously.
  const baselineIdSet = new Set(baselineSnapshot.sessionIds ?? []);
  const newViolatingIds = currentSessionIds.filter(id => !baselineIdSet.has(id));

  if (newViolatingIds.length === 0) {
    console.log(`${GREEN}[PASS]${RESET} ${label} ${violationCount} terminal NULL session(s) found, but all are pre-existing.`);
    console.log(`  ${currentSessionIds.length} session(s) in window; all IDs match baseline — no new violations attributable to this release.`);
    console.log();
    process.exit(0);
  }

  const resolvedCount = baselineSnapshot.sessionIds.filter(id => !new Set(currentSessionIds).has(id)).length;
  console.error(`${RED}[FAIL]${RESET} ${label} ${newViolatingIds.length} new terminal NULL session(s) introduced by this release:`);
  console.error();
  console.error(`  New session IDs: [${newViolatingIds.slice(0, 20).join(", ")}${newViolatingIds.length > 20 ? `, …+${newViolatingIds.length - 20}` : ""}]`);
  if (resolvedCount > 0) {
    console.error(`  (${resolvedCount} pre-existing violation(s) were resolved between baseline and now)`);
  }
  console.error();
  console.error(`  Grouped breakdown (post-deploy):`);
  for (const r of rows) {
    console.error(`  • status=${r.status}  publication_state=${r.publicationState ?? "NULL"}  count=${r.cnt}`);
  }
  console.error();
  console.error(`  Fix: ensure all terminal-state writes include publication_state.`);
  console.error(`  Reference: server/lib/publication-invariant-check.ts`);
  console.error();
  process.exit(1);
}

main().catch(err => {
  console.error(`[ERROR] Unhandled error: ${err?.message ?? String(err)}`);
  process.exit(1);
});
