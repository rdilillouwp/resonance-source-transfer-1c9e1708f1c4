#!/usr/bin/env npx tsx
// Task #1382 — Duplicate-key detection for PHASE_CLASSIFICATION_REGISTRY.
//
// WHY THIS EXISTS:
//   Tasks #1371 and #1376 both added ethics_phase_1–10 to the registry in
//   separate merges. The duplicate block compiled cleanly (TypeScript object
//   literals allow duplicate keys — the second value silently wins) but
//   caused three distinct bugs:
//     • ethics_phase_4/8 were secretly reclassified from OPTIONAL to REQUIRED
//       because the first (correct) OPTIONAL entry was overwritten.
//     • Route-coverage assertions failed for ethics sessions.
//     • The post-merge test suite still passed because TS types don't check
//       runtime object-literal key uniqueness.
//
// HOW IT WORKS:
//   Reads phase-classification.ts as raw text, extracts every quoted string
//   key inside the PHASE_CLASSIFICATION_REGISTRY object literal via regex,
//   then reports any key that appears more than once. Exits 1 if duplicates
//   are found so `post-merge.sh` (which runs with `set -e`) aborts the merge.
//
// SCOPE: only checks phase-classification.ts. Other registries are out of
//   scope for this script — add separate checks if needed.

import { readFileSync } from "fs";
import { join } from "path";

const TARGET = join(process.cwd(), "server/lib/runtime/phase-classification.ts");

let src: string;
try {
  src = readFileSync(TARGET, "utf-8");
} catch (e) {
  console.error(`[check-registry-duplicates] Cannot read ${TARGET}:`, (e as Error).message);
  process.exit(1);
}

// Locate the PHASE_CLASSIFICATION_REGISTRY block by finding its opening brace
// and scanning until the matching closing brace.
const registryStart = src.indexOf("PHASE_CLASSIFICATION_REGISTRY");
if (registryStart === -1) {
  console.error("[check-registry-duplicates] PHASE_CLASSIFICATION_REGISTRY not found in source.");
  process.exit(1);
}

const braceOpen = src.indexOf("{", registryStart);
if (braceOpen === -1) {
  console.error("[check-registry-duplicates] PHASE_CLASSIFICATION_REGISTRY: opening brace not found.");
  process.exit(1);
}

// Walk forward to find the matching closing brace (depth-tracking).
let depth = 0;
let braceClose = -1;
for (let i = braceOpen; i < src.length; i++) {
  if (src[i] === "{") depth++;
  else if (src[i] === "}") {
    depth--;
    if (depth === 0) {
      braceClose = i;
      break;
    }
  }
}

if (braceClose === -1) {
  console.error("[check-registry-duplicates] PHASE_CLASSIFICATION_REGISTRY: matching closing brace not found.");
  process.exit(1);
}

const registryBlock = src.slice(braceOpen, braceClose + 1);

// Extract all object keys from the registry block.
// Handles three TypeScript/JavaScript key forms:
//   "phase_1":        ← double-quoted
//   'ethics_phase_4': ← single-quoted
//   phase_1:          ← unquoted identifier (no quotes)
//
// Strategy: strip single-line comments (// …) first so comment text containing
// colons cannot be misread as object keys, then apply two patterns in sequence.

const blockNoComments = registryBlock.replace(/\/\/.*/g, "");

const seen = new Map<string, number>();

// Pass 1 — quoted keys (double or single quote).
const quotedPattern = /["']([a-zA-Z0-9_]+)["']\s*:/g;
let match: RegExpExecArray | null;
while ((match = quotedPattern.exec(blockNoComments)) !== null) {
  const key = match[1];
  seen.set(key, (seen.get(key) ?? 0) + 1);
}

// Pass 2 — unquoted identifier keys at the start of a line (after optional
// whitespace).  This catches merge-conflict formatting that drops quotes.
// The value side is always a quoted string ("REQUIRED…" / "OPTIONAL…"), so
// an identifier followed by `: "` is unambiguously a property key, not a
// type annotation or variable name.
const unquotedPattern = /^[ \t]*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*["']/gm;
while ((match = unquotedPattern.exec(blockNoComments)) !== null) {
  const key = match[1];
  // Skip keys already counted by the quoted pattern (they were surrounded by quotes)
  if (!seen.has(key)) {
    seen.set(key, 1);
  } else {
    // Only increment if this unquoted occurrence is genuinely a second occurrence
    // (the quoted pass would have already counted quoted occurrences).
    // We need to count the unquoted key separately; mark it as an additional hit.
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
}

const duplicates = [...seen.entries()].filter(([, count]) => count > 1);

if (duplicates.length === 0) {
  console.log("[check-registry-duplicates] PASS — no duplicate keys in PHASE_CLASSIFICATION_REGISTRY.");
  process.exit(0);
}

console.error(
  `[check-registry-duplicates] FAIL — ${duplicates.length} duplicate key(s) found in PHASE_CLASSIFICATION_REGISTRY:`
);
for (const [key, count] of duplicates) {
  console.error(`  "${key}" appears ${count} times`);
}
console.error(
  "\nA previous merge introduced duplicate entries. " +
  "The second declaration silently overwrites the first, " +
  "changing phase classifications without any TypeScript error.\n" +
  "Remove the duplicate block and verify ethics_phase_4, ethics_phase_8, " +
  "and ethics_phase_10 are OPTIONAL_ENHANCEMENT_PHASE."
);
process.exit(1);
