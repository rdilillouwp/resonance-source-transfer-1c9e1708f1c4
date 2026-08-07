#!/usr/bin/env bash
# install-audit-pre-commit-hook.sh
#
# Installs a git pre-commit hook that automatically re-anchors
# tests/unit/audits/answer-discard-sites.json after large code insertions.
#
# Usage (run once from the repo root):
#   bash scripts/audits/install-audit-pre-commit-hook.sh
#
# What the hook does on every `git commit`:
#   1. Checks whether any staged file is a scanned source file or the
#      baseline JSON itself.
#   2. If so, runs `npm run audit:sync` (which calls
#      answer-discard-sites-update-contexts.ts --fix-lines).
#   3. If the baseline drifted, the commit is aborted and the operator is
#      told to stage the updated JSON and retry.
#
# To uninstall, delete .git/hooks/pre-commit or restore the sample:
#   rm .git/hooks/pre-commit

set -euo pipefail

HOOK_PATH=".git/hooks/pre-commit"

if [ ! -d ".git" ]; then
  echo "ERROR: must be run from the repository root (no .git directory found)." >&2
  exit 1
fi

cat > "$HOOK_PATH" << 'EOF'
#!/usr/bin/env bash
# Auto-installed by scripts/audits/install-audit-pre-commit-hook.sh
#
# Re-anchors answer-discard-sites.json lines[] after code insertions.

set -euo pipefail

SITES_JSON="tests/unit/audits/answer-discard-sites.json"

# Scanned source roots (mirrors the paths watched by the audit test).
SCANNED_ROOTS=(
  "server/lib/runtime/"
  "server/routers/"
  "server/routes.ts"
  "shared/truth-integrity.ts"
)

# Check whether any staged file is in a scanned root or IS the baseline.
needs_sync=0
for staged in $(git diff --cached --name-only 2>/dev/null); do
  if [ "$staged" = "$SITES_JSON" ]; then
    needs_sync=1
    break
  fi
  for root in "${SCANNED_ROOTS[@]}"; do
    if [[ "$staged" == ${root}* ]]; then
      needs_sync=1
      break 2
    fi
  done
done

if [ "$needs_sync" -eq 0 ]; then
  exit 0
fi

echo "pre-commit: scanned source file changed — running audit:sync …"

# Guard: abort if ANY scanned source file has unstaged working-tree changes —
# not only paths that are already staged.  audit:sync anchors the JSON against
# the full working tree; if even one scanned file that is NOT part of this
# commit has unstaged edits, the committed baseline records positions for code
# absent from the commit, breaking idempotence on a clean checkout.
# Use NUL-delimited output (-z) so filenames with spaces/special chars are safe.
unstaged_scanned=""
while IFS= read -r -d '' unstaged_file; do
  for root in "${SCANNED_ROOTS[@]}"; do
    if [[ "$unstaged_file" == ${root}* ]]; then
      unstaged_scanned="${unstaged_scanned}"$'\n'"  ${unstaged_file}"
      break
    fi
  done
done < <(git diff --name-only -z 2>/dev/null)
if [ -n "$unstaged_scanned" ]; then
  echo "pre-commit ABORT: the following scanned source files have unstaged"
  echo "working-tree edits. Stage or stash them before committing so the"
  echo "audit baseline anchors to the committed code, not the working tree:"
  printf '%s\n' "$unstaged_scanned"
  exit 1
fi

# audit:sync exit codes:
#   0 → baseline is in sync with HEAD; nothing to do
#   1 → unresolvable context strings; must be fixed manually before committing
#   2 → drift was repaired; JSON updated on disk, auto-stage and continue
SYNC_EXIT=0
npm run audit:sync --silent || SYNC_EXIT=$?

if [ "$SYNC_EXIT" -eq 0 ]; then
  # Baseline was already clean — nothing to stage.
  exit 0
fi

if [ "$SYNC_EXIT" -eq 2 ]; then
  # Normal drift: update-contexts re-anchored lines[] successfully.
  # Auto-stage the repaired baseline so the commit includes the updated JSON.
  git add "$SITES_JSON"
  echo "pre-commit: auto-staged repaired baseline ($SITES_JSON) — commit will include it."
  exit 0
fi

# SYNC_EXIT=1: unresolvable context strings that cannot be fixed automatically.
echo ""
echo "pre-commit ABORT: answer-discard-sites.json has unresolvable context strings."
echo "Fix the entries reported above manually, then:"
echo "  npm run audit:sync"
echo "  git add $SITES_JSON"
echo "  git commit"
exit 1
EOF

chmod +x "$HOOK_PATH"
echo "Installed pre-commit hook at $HOOK_PATH"
echo "To uninstall: rm $HOOK_PATH"
