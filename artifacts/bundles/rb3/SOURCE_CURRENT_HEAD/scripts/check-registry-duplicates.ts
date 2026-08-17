#!/usr/bin/env npx tsx
// Task #1382 — Duplicate-key detection for PHASE_CLASSIFICATION_REGISTRY.
// Task #1386 — Extended to cover TIER_ASSERTING_PHASE_IDS, ROUTE_PHASE_MAPPINGS,
//              and ETHICS_PHASE_GRAPH.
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
//   Similar silent-duplicate hazards exist in:
//     • TIER_ASSERTING_PHASE_IDS (Set literal — JS deduplicates silently)
//     • ROUTE_PHASE_MAPPINGS     (object literal — second key wins silently)
//     • ETHICS_PHASE_GRAPH       (array literal — duplicate phases execute twice)
//
// HOW IT WORKS:
//   Reads each source file as raw text, extracts the relevant registry block
//   via brace/bracket depth-tracking, extracts keys/entries via regex, then
//   reports any that appear more than once. Exits 1 if any duplicates are
//   found so `post-merge.sh` (which runs with `set -e`) aborts the merge.
//
// SCOPE: covers four registries across three source files.

import { readFileSync } from "fs";
import { join } from "path";

// ─── helpers ────────────────────────────────────────────────────────────────

function readSource(relPath: string): string {
  const abs = join(process.cwd(), relPath);
  try {
    return readFileSync(abs, "utf-8");
  } catch (e) {
    console.error(`[check-registry-duplicates] Cannot read ${abs}:`, (e as Error).message);
    process.exit(1);
  }
}

/** Extract the text of a block delimited by `openChar`/`closeChar` that
 *  starts at or after `searchFrom` in `src`. Returns null if not found. */
function extractBlock(
  src: string,
  openChar: string,
  closeChar: string,
  searchFrom: number,
): { block: string; start: number; end: number } | null {
  const open = src.indexOf(openChar, searchFrom);
  if (open === -1) return null;

  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === openChar) depth++;
    else if (src[i] === closeChar) {
      depth--;
      if (depth === 0) {
        return { block: src.slice(open, i + 1), start: open, end: i };
      }
    }
  }
  return null;
}

/** Strip single-line comments from a source snippet. */
function stripLineComments(src: string): string {
  return src.replace(/\/\/.*/g, "");
}

/** Collect all string literals (single- or double-quoted) in `text`. */
function extractQuotedStrings(text: string): string[] {
  const out: string[] = [];
  const rx = /["']([a-zA-Z0-9_]+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) out.push(m[1]);
  return out;
}

/** Report duplicates; returns true if any found. */
function reportDuplicates(label: string, entries: string[]): boolean {
  const seen = new Map<string, number>();
  for (const e of entries) seen.set(e, (seen.get(e) ?? 0) + 1);
  const dups = [...seen.entries()].filter(([, c]) => c > 1);
  if (dups.length === 0) {
    console.log(`[check-registry-duplicates] PASS — no duplicates in ${label}.`);
    return false;
  }
  console.error(`[check-registry-duplicates] FAIL — ${dups.length} duplicate(s) in ${label}:`);
  for (const [key, count] of dups) {
    console.error(`  "${key}" appears ${count} times`);
  }
  return true;
}

let anyFailure = false;

// ─── Check 1: PHASE_CLASSIFICATION_REGISTRY ─────────────────────────────────
// Object literal — duplicate keys silently overwrite earlier values.

{
  const src = readSource("server/lib/runtime/phase-classification.ts");
  const anchor = src.indexOf("PHASE_CLASSIFICATION_REGISTRY");
  if (anchor === -1) {
    console.error("[check-registry-duplicates] PHASE_CLASSIFICATION_REGISTRY not found.");
    process.exit(1);
  }

  const result = extractBlock(src, "{", "}", anchor);
  if (!result) {
    console.error("[check-registry-duplicates] PHASE_CLASSIFICATION_REGISTRY: opening brace not found.");
    process.exit(1);
  }

  const blockNoComments = stripLineComments(result.block);

  const seen = new Map<string, number>();

  // Pass 1 — quoted keys
  const quotedPattern = /["']([a-zA-Z0-9_]+)["']\s*:/g;
  let match: RegExpExecArray | null;
  while ((match = quotedPattern.exec(blockNoComments)) !== null) {
    const key = match[1];
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }

  // Pass 2 — unquoted identifier keys followed by a quoted string value
  const unquotedPattern = /^[ \t]*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*["']/gm;
  while ((match = unquotedPattern.exec(blockNoComments)) !== null) {
    const key = match[1];
    if (!seen.has(key)) {
      seen.set(key, 1);
    } else {
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }

  const duplicates = [...seen.entries()].filter(([, count]) => count > 1);
  if (duplicates.length === 0) {
    console.log("[check-registry-duplicates] PASS — no duplicate keys in PHASE_CLASSIFICATION_REGISTRY.");
  } else {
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
    anyFailure = true;
  }
}

// ─── Check 2: TIER_ASSERTING_PHASE_IDS ──────────────────────────────────────
// Set literal — JS deduplicates silently at runtime; we catch it at source.

{
  const src = readSource("server/lib/runtime/phase-classification.ts");
  const anchor = src.indexOf("TIER_ASSERTING_PHASE_IDS");
  if (anchor === -1) {
    console.error("[check-registry-duplicates] TIER_ASSERTING_PHASE_IDS not found.");
    process.exit(1);
  }

  // Find `new Set([` after the declaration
  const setStart = src.indexOf("new Set([", anchor);
  if (setStart === -1) {
    console.error("[check-registry-duplicates] TIER_ASSERTING_PHASE_IDS: 'new Set([' not found.");
    process.exit(1);
  }

  const result = extractBlock(src, "[", "]", setStart + "new Set(".length);
  if (!result) {
    console.error("[check-registry-duplicates] TIER_ASSERTING_PHASE_IDS: array bracket not found.");
    process.exit(1);
  }

  const entries = extractQuotedStrings(stripLineComments(result.block));
  if (reportDuplicates("TIER_ASSERTING_PHASE_IDS", entries)) {
    console.error(
      "\nDuplicate entries in a Set literal are silently deduplicated at runtime, " +
      "making the source misleading and masking merge conflicts.\n" +
      "Remove the duplicate phase IDs from the TIER_ASSERTING_PHASE_IDS Set literal."
    );
    anyFailure = true;
  }
}

// ─── Check 3: ROUTE_PHASE_MAPPINGS ──────────────────────────────────────────
// Object literal — duplicate top-level route keys silently overwrite earlier entries.

{
  const src = readSource("server/lib/route-governance.ts");
  const anchor = src.indexOf("ROUTE_PHASE_MAPPINGS");
  if (anchor === -1) {
    console.error("[check-registry-duplicates] ROUTE_PHASE_MAPPINGS not found.");
    process.exit(1);
  }

  const result = extractBlock(src, "{", "}", anchor);
  if (!result) {
    console.error("[check-registry-duplicates] ROUTE_PHASE_MAPPINGS: opening brace not found.");
    process.exit(1);
  }

  // Extract only top-level keys (depth=1 from the outer brace) by walking
  // the block character-by-character and collecting keys only when depth==1.
  const block = stripLineComments(result.block);
  const topLevelKeys: string[] = [];
  let depth = 0;

  let i = 0;
  while (i < block.length) {
    const ch = block[i];
    if (ch === "{") {
      depth++;
      i++;
      continue;
    }
    if (ch === "}") {
      depth--;
      i++;
      continue;
    }
    if (ch === "[") {
      // skip inner array content
      let ad = 0;
      while (i < block.length) {
        if (block[i] === "[") ad++;
        else if (block[i] === "]") { ad--; if (ad === 0) { i++; break; } }
        i++;
      }
      continue;
    }
    // At depth=1 we are inside the outer ROUTE_PHASE_MAPPINGS object and can see top-level keys.
    if (depth === 1) {
      // Try to match a quoted key at this position
      const quotedMatch = /^["']([a-zA-Z0-9_-]+)["']\s*:/.exec(block.slice(i));
      if (quotedMatch) {
        topLevelKeys.push(quotedMatch[1]);
        i += quotedMatch[0].length;
        continue;
      }
      // Try to match an unquoted identifier key followed by `: {`
      const unquotedMatch = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*\{/.exec(block.slice(i));
      if (unquotedMatch) {
        topLevelKeys.push(unquotedMatch[1]);
        i += unquotedMatch[0].length - 1; // leave the `{` to be counted
        continue;
      }
    }
    i++;
  }

  if (reportDuplicates("ROUTE_PHASE_MAPPINGS", topLevelKeys)) {
    console.error(
      "\nDuplicate route keys in ROUTE_PHASE_MAPPINGS silently overwrite earlier route " +
      "definitions, changing the phase set for that complexity tier without any TypeScript error.\n" +
      "Remove the duplicate route key block from server/lib/route-governance.ts."
    );
    anyFailure = true;
  }
}

// ─── Check 4: ETHICS_PHASE_GRAPH ─────────────────────────────────────────────
// Array literal — duplicate phase IDs cause the phase to execute twice.

{
  const src = readSource("server/lib/runtime/deep-shield.ts");
  // Use "export const ETHICS_PHASE_GRAPH" to skip the JSDoc mention that comes first.
  const anchor = src.indexOf("export const ETHICS_PHASE_GRAPH");
  if (anchor === -1) {
    console.error("[check-registry-duplicates] ETHICS_PHASE_GRAPH export declaration not found.");
    process.exit(1);
  }

  // The type annotation contains `readonly string[]` — the `[]` there would trip
  // a naïve bracket search. Seek the assignment `= [` explicitly instead.
  const assignStart = src.indexOf("= [", anchor);
  if (assignStart === -1) {
    console.error("[check-registry-duplicates] ETHICS_PHASE_GRAPH: '= [' assignment not found.");
    process.exit(1);
  }

  const result = extractBlock(src, "[", "]", assignStart + 2);
  if (!result) {
    console.error("[check-registry-duplicates] ETHICS_PHASE_GRAPH: array bracket not found.");
    process.exit(1);
  }

  const entries = extractQuotedStrings(stripLineComments(result.block));
  if (reportDuplicates("ETHICS_PHASE_GRAPH", entries)) {
    console.error(
      "\nDuplicate entries in ETHICS_PHASE_GRAPH cause a phase to execute twice in the " +
      "ethics route, producing doubled output and inflated integrity scores.\n" +
      "Remove the duplicate phase ID from the ETHICS_PHASE_GRAPH array in server/lib/runtime/deep-shield.ts."
    );
    anyFailure = true;
  }
}

// ─── Final exit ──────────────────────────────────────────────────────────────

if (anyFailure) {
  process.exit(1);
}
process.exit(0);
