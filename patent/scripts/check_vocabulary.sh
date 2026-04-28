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
# Required phrases. Each entry is "FILE:phrase" — the phrase (case-insensitive,
# fixed-string substring match) MUST appear at least once anywhere in the
# named file. Drift here is FATAL: dropping a required phrase means a locked
# specification anchor was deleted in error. Paths are relative to the
# repository root.
#
# Add new required phrases by appending one "FILE:phrase" line below.
# -----------------------------------------------------------------------------
REQUIRED_PHRASES=(
  # task #1149 — patent anchor sentence for the truth integrity arbitration
  # layer (locked Block H). This is the normative anchor: it asserts (a)
  # that the arbitration layer is a mandatory, non-optional stage in the
  # output pipeline, AND (b) that no output may be externally observable
  # without passing through the layer. Both clauses are required: the lead
  # clause names the mandatoriness invariant; the trailing clause names
  # the externally-observable invariant. Removing either half from the
  # canonical specification (.txt) or the navigation wrapper (.md)
  # silently re-opens the source-ladder bypass that this task closed.
  # Match is whitespace-normalized (case-insensitive) to tolerate 80-
  # column wrapping in .txt.
  "patent/specification/specification.txt:The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer."
  "patent/specification/specification.md:The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer."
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

# -----------------------------------------------------------------------------
# Required-phrase enforcement. Each entry in REQUIRED_PHRASES is a
# "FILE:phrase" tuple. The phrase must appear in the named file at least
# once (case-insensitive, fixed-string substring match). A missing
# required phrase is fatal regardless of forbidden-phrase status.
# -----------------------------------------------------------------------------
required_violations=0
required_checked=0
for entry in "${REQUIRED_PHRASES[@]}"; do
  file_rel="${entry%%:*}"
  phrase="${entry#*:}"
  file_abs="${REPO_ROOT}/${file_rel}"
  if [[ ! -f "${file_abs}" ]]; then
    required_violations=$((required_violations + 1))
    echo "FAIL: required-phrase target file not found: ${file_rel}" >&2
    continue
  fi
  required_checked=$((required_checked + 1))
  # Normalize whitespace so the match tolerates 80-column word-wrapping in
  # the canonical specification: collapse all runs of whitespace (newlines
  # included) to a single space, then do a case-insensitive fixed-string
  # substring match against the equally-normalized phrase.
  normalized_phrase="$(printf '%s' "${phrase}" | tr -s '[:space:]' ' ')"
  if ! tr -s '[:space:]' ' ' < "${file_abs}" | grep -iFq -- "${normalized_phrase}"; then
    required_violations=$((required_violations + 1))
    echo "FAIL: required phrase missing from ${file_rel}:" >&2
    echo "  expected (case-insensitive substring): \"${phrase}\"" >&2
  fi
done
echo "check_vocabulary: verified ${required_checked} required-phrase target(s)"

if [[ ${violations} -gt 0 ]]; then
  echo "check_vocabulary: ${violations} forbidden-phrase violation(s) detected." >&2
  echo "Either update the prose to use the current vocabulary, or — if the file is" >&2
  echo "an intentional historical artifact — add it to ALLOWLIST in" >&2
  echo "patent/scripts/check_vocabulary.sh." >&2
  exit 1
fi

if [[ ${required_violations} -gt 0 ]]; then
  echo "check_vocabulary: ${required_violations} required-phrase violation(s) detected." >&2
  echo "A locked specification anchor is missing. Restore the phrase verbatim, or" >&2
  echo "remove the corresponding REQUIRED_PHRASES entry only after the locked" >&2
  echo "behavior it anchors has been formally retired (see the entry's comment)." >&2
  exit 1
fi

echo "check_vocabulary: OK — no forbidden vocabulary detected and all required phrases present."
