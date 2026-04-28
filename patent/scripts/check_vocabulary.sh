#!/usr/bin/env bash
#
# Vocabulary drift guard for the patent specification.
#
# Scans every file under patent/specification/ for a configured list of
# forbidden / superseded phrases and exits non-zero if any are found
# outside an allow-listed file (e.g. legacy artifacts kept verbatim,
# redline diffs that intentionally show the old text on `-` lines).
#
# Add new vocabulary upgrades by appending one line to FORBIDDEN_PHRASES
# below. Keep entries lowercase; matching is case-insensitive.
#
# Run:  bash patent/scripts/check_vocabulary.sh
# Override the scan root with: SPEC_DIR=path/to/spec bash patent/scripts/check_vocabulary.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

SPEC_DIR="${SPEC_DIR:-${REPO_ROOT}/patent/specification}"

# -----------------------------------------------------------------------------
# Forbidden phrases. Add a new line for each vocabulary upgrade.
# Matching is case-insensitive, fixed-string (substring) by default.
# -----------------------------------------------------------------------------
FORBIDDEN_PHRASES=(
  # task #1147 — superseded by "non-bypassable output enforcement layer"
  "output containment system"
  "output containment"
)

# -----------------------------------------------------------------------------
# Allow-listed files (paths relative to the repository root). These files may
# legitimately retain superseded vocabulary — for example, the legacy
# specification.txt artifact frozen for historical reference, or redline diff
# files whose deletion lines intentionally quote the old text.
# -----------------------------------------------------------------------------
ALLOWLIST=(
  "patent/specification/specification.txt"
  "patent/specification/claims-redline.diff"
)

# -----------------------------------------------------------------------------
# Implementation
# -----------------------------------------------------------------------------

if [[ ! -d "${SPEC_DIR}" ]]; then
  echo "check_vocabulary: spec directory not found: ${SPEC_DIR}" >&2
  exit 2
fi

# Build a sorted, newline-delimited allowlist of absolute paths for fast lookup.
ALLOWLIST_ABS=()
for rel in "${ALLOWLIST[@]}"; do
  ALLOWLIST_ABS+=("${REPO_ROOT}/${rel}")
done

is_allowlisted() {
  local candidate="$1"
  for allowed in "${ALLOWLIST_ABS[@]}"; do
    if [[ "${candidate}" == "${allowed}" ]]; then
      return 0
    fi
  done
  return 1
}

# Collect candidate files: every regular file under SPEC_DIR.
mapfile -d '' CANDIDATES < <(find "${SPEC_DIR}" -type f -print0)

violations=0
scanned=0
skipped=0

for file in "${CANDIDATES[@]}"; do
  if is_allowlisted "${file}"; then
    skipped=$((skipped + 1))
    continue
  fi
  scanned=$((scanned + 1))
  for phrase in "${FORBIDDEN_PHRASES[@]}"; do
    # -i: case-insensitive, -F: fixed-string, -n: line numbers, -H: filename
    if matches="$(grep -inFH -- "${phrase}" "${file}" || true)"; [[ -n "${matches}" ]]; then
      violations=$((violations + 1))
      echo "FAIL: forbidden phrase \"${phrase}\" found in ${file#${REPO_ROOT}/}:" >&2
      while IFS= read -r line; do
        echo "  ${line}" >&2
      done <<< "${matches}"
    fi
  done
done

echo "check_vocabulary: scanned ${scanned} file(s), skipped ${skipped} allow-listed file(s) under ${SPEC_DIR#${REPO_ROOT}/}"

if [[ ${violations} -gt 0 ]]; then
  echo "check_vocabulary: ${violations} violation(s) detected." >&2
  echo "Either update the prose to use the current vocabulary, or — if the file is" >&2
  echo "an intentional historical artifact — add it to ALLOWLIST in" >&2
  echo "patent/scripts/check_vocabulary.sh." >&2
  exit 1
fi

echo "check_vocabulary: OK — no forbidden vocabulary detected."
