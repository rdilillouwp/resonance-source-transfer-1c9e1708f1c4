/**
 * T2-A scope validator — Task #2246.
 *
 * Committed, auditable copy. This file is byte-identical in logic to the
 * working copy at `.local/t2a-scope-validator.mjs` (the actual copy invoked
 * during the live run — `.local/` is excluded by the system-level
 * `/etc/.gitignore` and cannot be committed, per the precedent documented in
 * this repo's own `.gitignore` for the ADES patent project). This tracked
 * copy exists so the scope-validation logic itself is reviewable and
 * reproducible from git history, independent of the untracked working copy.
 *
 * Independently verifies that a T2-A benchmark run actually covers the full
 * required scope (all fixtures from T2_PILOT_FIXTURE_IDS × REQUIRED_RUNS_PER_FIXTURE)
 * BEFORE any "complete" status is reported anywhere (runner poll phase, report
 * generation, or completion claims made by an agent).
 *
 * This intentionally does NOT trust the runner's own in-memory state file —
 * it reads the fixture list fresh from source and independently counts
 * parseable, well-formed output files actually present on disk. A runner bug
 * that thinks it's done is not sufficient evidence; the files have to exist.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/competitive/t2a-scope-validator.mjs [outputBaseDir]
 *   (defaults to benchmarks/competitive/track2/task-2246/t2a)
 *
 * Exit code 0  → scope matches exactly, safe to report completion.
 * Exit code 1  → mismatch — prints exactly what's missing/extra, non-zero exit.
 */

import fs from "fs";
import path from "path";
import { T2_PILOT_FIXTURE_IDS } from "./fixtures-track2.ts";

export const REQUIRED_RUNS_PER_FIXTURE = 3;

const DEFAULT_OUTPUT_BASE = "benchmarks/competitive/track2/task-2246/t2a";

function isWellFormedRecord(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const rec = JSON.parse(raw);
    return (
      typeof rec?.fixture_id === "string" &&
      typeof rec?.run === "number" &&
      typeof rec?.output === "string" &&
      rec.output.length > 0
    );
  } catch {
    return false;
  }
}

/**
 * Runs the scope check and returns { ok, requiredTotal, actualTotal, missing, extra }.
 * Prints a full mismatch report to stderr/stdout when ok is false.
 */
export function runScopeValidator({ outputBase = DEFAULT_OUTPUT_BASE } = {}) {
  const requiredFixtureIds = [...T2_PILOT_FIXTURE_IDS];
  const requiredTotal = requiredFixtureIds.length * REQUIRED_RUNS_PER_FIXTURE;

  console.log(`[SCOPE-VALIDATOR] Required from source: ${requiredFixtureIds.length} fixtures × ${REQUIRED_RUNS_PER_FIXTURE} runs = ${requiredTotal} sessions`);
  console.log(`[SCOPE-VALIDATOR] Fixture IDs: ${requiredFixtureIds.join(", ")}`);
  console.log(`[SCOPE-VALIDATOR] Scanning output dir: ${outputBase}`);

  const presentKeys = new Set();
  const malformedFiles = [];

  if (fs.existsSync(outputBase)) {
    const files = fs.readdirSync(outputBase).filter(f => f.endsWith(".json"));
    for (const file of files) {
      const full = path.join(outputBase, file);
      if (!isWellFormedRecord(full)) {
        malformedFiles.push(file);
        continue;
      }
      const rec = JSON.parse(fs.readFileSync(full, "utf8"));
      presentKeys.add(`${rec.fixture_id}-r${rec.run}`);
    }
  }

  const missing = [];
  for (const fixtureId of requiredFixtureIds) {
    for (let run = 1; run <= REQUIRED_RUNS_PER_FIXTURE; run++) {
      const key = `${fixtureId}-r${run}`;
      if (!presentKeys.has(key)) missing.push(key);
    }
  }

  // Extra = present but not part of the required (fixtureId, run) matrix
  // (e.g. stray files from an old fixture ID, or run > REQUIRED_RUNS_PER_FIXTURE).
  const requiredKeySet = new Set();
  for (const fixtureId of requiredFixtureIds) {
    for (let run = 1; run <= REQUIRED_RUNS_PER_FIXTURE; run++) {
      requiredKeySet.add(`${fixtureId}-r${run}`);
    }
  }
  const extra = [...presentKeys].filter(k => !requiredKeySet.has(k));

  const actualTotal = presentKeys.size;
  const ok = missing.length === 0 && extra.length === 0 && malformedFiles.length === 0 && actualTotal === requiredTotal;

  if (ok) {
    console.log(`[SCOPE-VALIDATOR] ✓ MATCH — ${actualTotal}/${requiredTotal} well-formed sessions on disk, exactly matching the required fixture×run matrix.`);
  } else {
    console.error(`[SCOPE-VALIDATOR] ✗ MISMATCH — required ${requiredTotal}, found ${actualTotal} well-formed sessions.`);
    if (missing.length > 0) {
      console.error(`[SCOPE-VALIDATOR]   Missing (${missing.length}): ${missing.join(", ")}`);
    }
    if (extra.length > 0) {
      console.error(`[SCOPE-VALIDATOR]   Unexpected/extra (${extra.length}): ${extra.join(", ")}`);
    }
    if (malformedFiles.length > 0) {
      console.error(`[SCOPE-VALIDATOR]   Malformed/unparseable files (${malformedFiles.length}): ${malformedFiles.join(", ")}`);
    }
  }

  return { ok, requiredTotal, actualTotal, missing, extra, malformedFiles };
}

// Allow standalone execution: `npx tsx scripts/benchmarks/competitive/t2a-scope-validator.mjs [dir]`
const isMain = process.argv[1] && process.argv[1].endsWith("t2a-scope-validator.mjs");
if (isMain) {
  const outputBase = process.argv[2] ?? DEFAULT_OUTPUT_BASE;
  const result = runScopeValidator({ outputBase });
  process.exit(result.ok ? 0 : 1);
}
