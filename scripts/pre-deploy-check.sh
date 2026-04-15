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

# ── Layer 1 & 2: Unit + Corruption Resilience ─────────────────────────────────
echo -e "${BOLD}[Layer 1/2] Unit tests (deterministic correctness + corruption resilience)...${RESET}"
if npx vitest run tests/serializer.test.ts; then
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
