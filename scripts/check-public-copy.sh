#!/usr/bin/env bash
# check-public-copy.sh
# Validates public-facing copy in client/src for forbidden terms and key terminology.
# Run this after any copy change to verify compliance.
# Usage: bash scripts/check-public-copy.sh

set -euo pipefail

CLIENT_DIR="client/src"
FAIL=0
ADMIN_WARN=0

echo "============================================================"
echo "  RESONANCE Public Copy Validator v1.0"
echo "  Scanning: $CLIENT_DIR (full tree)"
echo "============================================================"
echo ""

# ──────────────────────────────────────────────────────────────
# 1. FORBIDDEN TERMS — none of these should appear in non-admin
#    public pages. Admin occurrences are WARN, not FAIL.
# ──────────────────────────────────────────────────────────────
FORBIDDEN_PATTERNS=(
  "factually correct"
  "guaranteed accurate"
  "verified truth"
  "professionally correct"
  "legally.*reliable"
  "medically.*reliable"
  "financially.*reliable"
  "safe to rely on"
  "proven answer"
  "improved accuracy"
  "more accurate"
  "better predictions"
  "higher success rates"
  "fewer mistakes"
  "more reliable decisions"
  "smarter chatbot"
  "advanced AI assistant"
  "AI-powered insights"
  "personalized recommendations"
  "next-generation reasoning"
  "post-model enforcement"
  "reasoning governance"
  "recursive validation"
  "protocol integrity"
  "publication state mechanics"
  "Uncover insights other AI tools miss"
)

# Non-admin public scope — violations here are hard FAIL
PUBLIC_NON_ADMIN_DIRS=(
  "$CLIENT_DIR/pages/public"
  "$CLIENT_DIR/components/home"
  "$CLIENT_DIR/components/shared"
  "$CLIENT_DIR/lib"
  "$CLIENT_DIR/hooks"
)

# Admin scope — violations here are WARN only (admin-only intentional usage)
ADMIN_DIRS=(
  "$CLIENT_DIR/pages/admin"
)

echo "── FORBIDDEN TERMS CHECK (non-admin public scope) ──────────"
FORBIDDEN_FOUND=0
for pattern in "${FORBIDDEN_PATTERNS[@]}"; do
  # Check non-admin public dirs — FAIL
  for dir in "${PUBLIC_NON_ADMIN_DIRS[@]}"; do
    RESULTS=$(grep -rn --include="*.tsx" --include="*.ts" -i "$pattern" \
      "$dir" 2>/dev/null || true)
    if [ -n "$RESULTS" ]; then
      echo "[VIOLATION] Pattern: '$pattern' in public scope"
      echo "$RESULTS" | sed 's/^/  /'
      FORBIDDEN_FOUND=$((FORBIDDEN_FOUND + 1))
      FAIL=1
    fi
  done
done
if [ "$FORBIDDEN_FOUND" -eq 0 ]; then
  echo "[PASS] No forbidden terms found in non-admin public scope."
else
  echo "[FAIL] $FORBIDDEN_FOUND forbidden pattern(s) found in public scope."
fi

echo ""
echo "── FORBIDDEN TERMS CHECK (admin scope, informational) ──────"
ADMIN_FORBIDDEN=0
for pattern in "${FORBIDDEN_PATTERNS[@]}"; do
  for dir in "${ADMIN_DIRS[@]}"; do
    RESULTS=$(grep -rn --include="*.tsx" --include="*.ts" -i "$pattern" \
      "$dir" 2>/dev/null || true)
    if [ -n "$RESULTS" ]; then
      echo "[ADMIN-WARN] Pattern: '$pattern' found in admin pages (non-blocking)"
      ADMIN_FORBIDDEN=$((ADMIN_FORBIDDEN + 1))
      ADMIN_WARN=$((ADMIN_WARN + 1))
    fi
  done
done
if [ "$ADMIN_FORBIDDEN" -eq 0 ]; then
  echo "[OK] No forbidden terms found in admin scope either."
fi
echo ""

# ──────────────────────────────────────────────────────────────
# 2. KEY TERMINOLOGY OCCURRENCES (Certified / Advisory / Withheld)
#    Report all occurrences in public pages for review.
# ──────────────────────────────────────────────────────────────
echo "── KEY TERMINOLOGY OCCURRENCES (full client tree) ──────────"
for term in "Certified" "Advisory" "Withheld" "Decision Support" "Validation" "Process Label"; do
  COUNT=$(set +o pipefail; grep -rn --include="*.tsx" --include="*.ts" "\b${term}\b" \
    "$CLIENT_DIR" 2>/dev/null | grep -v "node_modules" | wc -l | tr -d ' ')
  echo "  '$term': ${COUNT:-0} occurrence(s) (full tree)"
done
echo ""

# ──────────────────────────────────────────────────────────────
# 3. COPY-CONSTANTS SINGLE-SOURCE-OF-TRUTH CHECK
#    Public pages that use Certified/Advisory/Withheld should
#    import from copy-constants or use an OutcomeLabel component.
# ──────────────────────────────────────────────────────────────
echo "── COPY-CONSTANTS IMPORT CHECK (public pages) ──────────────"
PAGES_WITH_TERMS=$(grep -rln --include="*.tsx" "\bCertified\b\|\bAdvisory\b\|\bWithheld\b" \
  "$CLIENT_DIR/pages/public" 2>/dev/null || true)
IMPORT_WARN=0
for page in $PAGES_WITH_TERMS; do
  if grep -q "copy-constants\|OutcomeLabel" "$page" 2>/dev/null; then
    echo "  [OK] $page (imports copy-constants or OutcomeLabel)"
  else
    echo "  [WARN] $page uses Certified/Advisory/Withheld but does not import copy-constants"
    IMPORT_WARN=$((IMPORT_WARN + 1))
    ADMIN_WARN=$((ADMIN_WARN + 1))
  fi
done
if [ "$IMPORT_WARN" -gt 0 ]; then
  echo "  → $IMPORT_WARN page(s) outside copy-constants enforcement boundary (tracked in Task #2012)"
fi
echo ""

# ──────────────────────────────────────────────────────────────
# 4. BENCHMARK CLAIM CHECK
#    These phrases require a documented benchmark to use.
# ──────────────────────────────────────────────────────────────
echo "── BENCHMARK CLAIM CHECK (public scope) ────────────────────"
BENCHMARK_PATTERNS=(
  "more accurate"
  "higher accuracy"
  "better decisions"
  "more reliable outcomes"
  "fewer mistakes"
  "superior predictions"
  "outperform"
)
BENCH_FOUND=0
for pattern in "${BENCHMARK_PATTERNS[@]}"; do
  for dir in "${PUBLIC_NON_ADMIN_DIRS[@]}"; do
    RESULTS=$(grep -rn --include="*.tsx" --include="*.ts" -i "$pattern" \
      "$dir" 2>/dev/null || true)
    if [ -n "$RESULTS" ]; then
      echo "[VIOLATION] Benchmark claim without citation: '$pattern'"
      echo "$RESULTS" | sed 's/^/  /'
      BENCH_FOUND=$((BENCH_FOUND + 1))
      FAIL=1
    fi
  done
done
if [ "$BENCH_FOUND" -eq 0 ]; then
  echo "[PASS] No unsupported benchmark claims found."
fi
echo ""

# ──────────────────────────────────────────────────────────────
# 5. SUMMARY
# ──────────────────────────────────────────────────────────────
echo "============================================================"
if [ "$FAIL" -eq 0 ]; then
  echo "  RESULT: [PASS] — No violations found."
  if [ "$ADMIN_WARN" -gt 0 ]; then
    echo "  WARNINGS: $ADMIN_WARN non-blocking warning(s) (see above)"
  fi
else
  echo "  RESULT: [FAIL] — $((FORBIDDEN_FOUND + BENCH_FOUND)) violation(s) must be resolved."
  exit 1
fi
echo "============================================================"
