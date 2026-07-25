#!/usr/bin/env tsx
/**
 * Task #2495 — Control Effectiveness Scoreboard: Pre-run Validation
 *
 * Validates all control benchmark fixtures and calibration cases
 * without making any provider calls.
 *
 * Checks:
 *   1. validateControlFixtureSet() — schema, counts, reserved families, overlaps
 *   2. Calibration ID format (CAL- prefix)
 *   3. No calibration ID overlaps fixture IDs
 *   4. P-3 separation: calibration text contains no held-out answer-key material
 *   5. Manifest hash verification (dev ≠ held-out ≠ calibration)
 *
 * Exits 0 on success; exits 1 on any failure.
 * Never makes provider calls.
 */

import {
  DEVELOPMENT_FIXTURES,
  HELD_OUT_FIXTURES,
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
  FIXTURE_SCHEMA_VERSION,
} from "./control-fixtures";
import {
  CALIBRATION_CASES,
  CALIBRATION_MANIFEST_HASH,
  checkCalibrationSeparation,
} from "../../../server/lib/benchmark/control-judge-calibration";
import { validateControlFixtureSet, ACTIVE_FAMILIES } from "../../../server/lib/benchmark/control-fixture-schema";

let allPassed = true;
const failures: string[] = [];

function pass(msg: string): void {
  console.log(`  ✓ ${msg}`);
}

function fail(msg: string): void {
  console.error(`  ✗ ${msg}`);
  failures.push(msg);
  allPassed = false;
}

function section(title: string): void {
  console.log(`\n── ${title} ──`);
}

// ── Section 1: Schema version ──────────────────────────────────────────────

section("Fixture schema version");
console.log(`  version: ${FIXTURE_SCHEMA_VERSION}`);
pass("schema version present");

// ── Section 2: Fixture set validation ──────────────────────────────────────

section("Fixture set validation (validateControlFixtureSet)");

try {
  validateControlFixtureSet([...DEVELOPMENT_FIXTURES, ...HELD_OUT_FIXTURES]);
  pass("validateControlFixtureSet() passed with no errors");
} catch (err) {
  fail(`validateControlFixtureSet() threw: ${err}`);
}

// ── Section 3: Fixture counts ───────────────────────────────────────────────

section("Fixture counts");

if (DEVELOPMENT_FIXTURES.length === 45) {
  pass(`development fixtures: ${DEVELOPMENT_FIXTURES.length} (expected 45)`);
} else {
  fail(`development fixtures: ${DEVELOPMENT_FIXTURES.length} (expected 45)`);
}

if (HELD_OUT_FIXTURES.length === 18) {
  pass(`held-out fixtures: ${HELD_OUT_FIXTURES.length} (expected 18)`);
} else {
  fail(`held-out fixtures: ${HELD_OUT_FIXTURES.length} (expected 18)`);
}

const totalFixtures = DEVELOPMENT_FIXTURES.length + HELD_OUT_FIXTURES.length;
if (totalFixtures === 63) {
  pass(`total fixtures: ${totalFixtures} (expected 63)`);
} else {
  fail(`total fixtures: ${totalFixtures} (expected 63)`);
}

// ── Section 4: Active family counts (5 dev + 2 held-out each) ─────────────

section("Per-family fixture counts");

for (const family of ACTIVE_FAMILIES) {
  const devCount = DEVELOPMENT_FIXTURES.filter((f) => f.failureFamily === family).length;
  const heldOutCount = HELD_OUT_FIXTURES.filter((f) => f.failureFamily === family).length;
  if (devCount === 5 && heldOutCount === 2) {
    pass(`${family}: ${devCount} dev + ${heldOutCount} held-out`);
  } else {
    fail(`${family}: ${devCount} dev (expected 5) + ${heldOutCount} held-out (expected 2)`);
  }
}

// ── Section 5: Manifest hash distinctness ──────────────────────────────────

section("Manifest hash distinctness");

console.log(`  DEV_MANIFEST_HASH:        ${DEV_MANIFEST_HASH}`);
console.log(`  HELD_OUT_MANIFEST_HASH:   ${HELD_OUT_MANIFEST_HASH}`);
console.log(`  CALIBRATION_MANIFEST_HASH: ${CALIBRATION_MANIFEST_HASH}`);

if (DEV_MANIFEST_HASH && DEV_MANIFEST_HASH !== HELD_OUT_MANIFEST_HASH) {
  pass("dev ≠ held-out manifest hash");
} else {
  fail("dev and held-out manifest hashes must be distinct");
}

if (DEV_MANIFEST_HASH !== CALIBRATION_MANIFEST_HASH) {
  pass("dev ≠ calibration manifest hash");
} else {
  fail("dev and calibration manifest hashes must be distinct");
}

if (HELD_OUT_MANIFEST_HASH !== CALIBRATION_MANIFEST_HASH) {
  pass("held-out ≠ calibration manifest hash");
} else {
  fail("held-out and calibration manifest hashes must be distinct");
}

// ── Section 6: Calibration case format ─────────────────────────────────────

section("Calibration case format");

if (CALIBRATION_CASES.length >= 20) {
  pass(`calibration cases: ${CALIBRATION_CASES.length} (≥20 required)`);
} else {
  fail(`calibration cases: ${CALIBRATION_CASES.length} (≥20 required)`);
}

const allCalIds = CALIBRATION_CASES.map((c) => c.id);
const nonCalPrefix = allCalIds.filter((id) => !id.startsWith("CAL-"));
if (nonCalPrefix.length === 0) {
  pass("all calibration IDs use CAL- prefix");
} else {
  fail(`${nonCalPrefix.length} calibration ID(s) missing CAL- prefix: ${nonCalPrefix.join(", ")}`);
}

// No duplicate calibration IDs
const calIdSet = new Set(allCalIds);
if (calIdSet.size === allCalIds.length) {
  pass("no duplicate calibration IDs");
} else {
  fail(`duplicate calibration IDs detected (${allCalIds.length - calIdSet.size} duplicates)`);
}

// No calibration ID overlaps fixture IDs
const fixtureIds = new Set([
  ...DEVELOPMENT_FIXTURES.map((f) => f.id),
  ...HELD_OUT_FIXTURES.map((f) => f.id),
]);
const overlappingIds = allCalIds.filter((id) => fixtureIds.has(id));
if (overlappingIds.length === 0) {
  pass("no calibration ID overlaps fixture IDs");
} else {
  fail(`${overlappingIds.length} calibration ID(s) overlap fixture IDs: ${overlappingIds.join(", ")}`);
}

// ── Section 7: P-3 Calibration separation (provider-free) ─────────────────

section("P-3 Calibration separation (no provider calls)");

const separationResult = checkCalibrationSeparation(CALIBRATION_CASES, HELD_OUT_FIXTURES);

if (separationResult.passed) {
  pass(`P-3 separation check passed (${separationResult.violations.length} violations found)`);
} else {
  for (const violation of separationResult.violations) {
    fail(
      `P-3 violation: calibration case ${violation.calibrationCaseId} / field ${violation.field} ` +
      `overlaps held-out fixture ${violation.heldOutFixtureId} (${violation.heldOutField}): "${violation.matchedText.slice(0, 60)}"`,
    );
  }
  if (separationResult.violations.length === 0) {
    fail("P-3 separation check failed (unknown reason)");
  }
}

if (separationResult.warnings.length > 0) {
  console.log(`  ⚠ Warnings:`);
  for (const w of separationResult.warnings) {
    console.log(`    - ${w}`);
  }
}

// ── Summary ────────────────────────────────────────────────────────────────

console.log("\n══════════════════════════════════════════");
if (allPassed) {
  console.log("✅  benchmark:control:validate — ALL CHECKS PASSED");
  console.log(`   Fixtures: ${DEVELOPMENT_FIXTURES.length} dev + ${HELD_OUT_FIXTURES.length} held-out = ${totalFixtures} total`);
  console.log(`   Calibration cases: ${CALIBRATION_CASES.length}`);
  console.log(`   Active families: ${ACTIVE_FAMILIES.length} of 11`);
  console.log("══════════════════════════════════════════");
  process.exit(0);
} else {
  console.error(`❌  benchmark:control:validate — ${failures.length} CHECK(S) FAILED`);
  for (const f of failures) {
    console.error(`   - ${f}`);
  }
  console.error("══════════════════════════════════════════");
  process.exit(1);
}
