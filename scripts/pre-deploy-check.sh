#!/usr/bin/env bash
#
# ============================================================
# MANUAL DEPLOY-TIME GATE — DO NOT RUN AS ROUTINE CI
# ============================================================
# This script is a pre-deployment integrity check only.
# It runs a full live E2E test suite including real AI API
# calls and can take a long time to complete.
#
# Run it ONLY when explicitly preparing to deploy — never as
# part of routine post-implementation validation or automated
# agent checks.
# ============================================================
#
# Protocol Integrity Enforcement — Pre-Deploy Gate
#
# Runs all four test layers in sequence. Fails fast on first failing layer.
# Set E2E_TEST_INVITE_CODE env var to enable Tier 3B session behavior tests.
# Set ENFORCE_BUNDLE_INTEGRITY=true for hard bundle hash enforcement in Layer 4.
#
# Usage:
#   bash scripts/pre-deploy-check.sh
#   E2E_TEST_INVITE_CODE=abc123 bash scripts/pre-deploy-check.sh
#
# ── Benchmark diff gate status (Task #1608) ─────────────────────────────────
# Benchmark diff (scripts/benchmarks/diff-reports.ts and structural-comparator.ts)
# is NON-BLOCKING for deploys. This predeploy gate does NOT invoke benchmark diff.
#
# Confirmed exit-code behaviour (verified 2026-05-21):
#   - All 6 per-run baseline records (benchmarks/baseline/runs/*.json) have
#     capture_status="captured" — no scaffold run records exist.
#   - `tsx scripts/benchmarks/diff-reports.ts benchmarks/baseline benchmarks/baseline`
#     exits 0 with "OK — 0 tolerated/info difference(s), no strict failures".
#   - benchmarks/baseline/aggregate.json has capture_status="scaffold_pending_regeneration"
#     but neither diff tool reads the aggregate file, only the per-run files.
#   - No benchmark command is invoked by this script, so benchmark state cannot
#     block a deploy regardless of aggregate status.
#
# To add benchmark diff as a blocking gate: invoke diff-reports.ts here with two
# distinct captured report directories (baseline vs. a fresh candidate run).
# Do not compare baseline against itself — that is only useful for exit-code
# confirmation. A meaningful diff requires a candidate captured from a live server.
# ─────────────────────────────────────────────────────────────────────────────

set -e

BOLD="\033[1m"
RED="\033[31m"
GREEN="\033[32m"
YELLOW="\033[33m"
RESET="\033[0m"

echo -e "${BOLD}========================================${RESET}"
echo -e "${BOLD} RESONANCE Protocol Integrity Gate${RESET}"
echo -e "${BOLD}========================================${RESET}"
echo ""

# ── Required-file guard ────────────────────────────────────────────────────────
# Explicitly verify that the ethics-route e2e suite has not been deleted.
# Removing or renaming this file is a regression that must block deployment.
ETHICS_SUITE="tests/unit/ethics-route-e2e.test.ts"
echo -e "${BOLD}[Guard] Verifying required test suite is present: ${ETHICS_SUITE}${RESET}"
if [ ! -f "${ETHICS_SUITE}" ]; then
  echo -e "${RED}[FAIL] Required file missing: ${ETHICS_SUITE}${RESET}"
  echo -e "${RED}       The ethics-route e2e suite must not be deleted. Deployment blocked.${RESET}"
  exit 1
fi
echo -e "${GREEN}[OK] ${ETHICS_SUITE} is present.${RESET}"
echo ""

# ── Layer 1 & 2: Unit + Corruption Resilience ─────────────────────────────────
echo -e "${BOLD}[Layer 1/2] Unit tests (deterministic correctness + corruption resilience)...${RESET}"
echo -e "            Runs full unit suite via vitest.unit.config.ts, which includes"
echo -e "            ethics-route-e2e.test.ts as a required passing check."
if npx vitest run --config vitest.unit.config.ts; then
  echo -e "${GREEN}[PASS] Layer 1/2: All unit tests passed.${RESET}"
else
  echo -e "${RED}[FAIL] Layer 1/2: Unit tests failed. Deployment blocked.${RESET}"
  exit 1
fi

echo ""

# ── Layer 3 & 4: E2E Behavioral + Deployment Integrity ────────────────────────
echo -e "${BOLD}[Layer 3/4] E2E tests (behavioral integrity + deployment integrity)...${RESET}"
if [ -n "$E2E_TEST_INVITE_CODE" ]; then
  echo -e "${YELLOW}  Note: E2E_TEST_INVITE_CODE is set — Tier 3B session tests will run.${RESET}"
else
  echo -e "${YELLOW}  Note: E2E_TEST_INVITE_CODE not set — Tier 3B session tests will skip.${RESET}"
fi

if npx playwright test; then
  echo -e "${GREEN}[PASS] Layer 3/4: All E2E tests passed.${RESET}"
else
  echo -e "${RED}[FAIL] Layer 3/4: E2E tests failed. Deployment blocked.${RESET}"
  exit 1
fi

echo ""
echo -e "${GREEN}${BOLD}========================================${RESET}"
echo -e "${GREEN}${BOLD} All protocol integrity layers: PASSED${RESET}"
echo -e "${GREEN}${BOLD} Deployment is authorized to proceed.${RESET}"
echo -e "${GREEN}${BOLD}========================================${RESET}"
