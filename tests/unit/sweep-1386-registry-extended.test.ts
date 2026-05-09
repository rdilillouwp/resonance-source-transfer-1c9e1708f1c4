// Task #1386 — Duplicate-entry detection for three additional phase registries.
//
// Mirrors the approach used in sweep-1382-registry.test.ts (Suite 1) for
// PHASE_CLASSIFICATION_REGISTRY, extended to cover:
//
//   Suite A — TIER_ASSERTING_PHASE_IDS (Set literal in phase-classification.ts)
//     A JS Set literal deduplicates entries silently at runtime; duplicates in the
//     source text are invisible to TypeScript and mask merge conflicts. We read the
//     raw source and check for repeated quoted strings inside the Set constructor.
//
//   Suite B — ROUTE_PHASE_MAPPINGS (object literal in route-governance.ts)
//     Duplicate top-level route keys (e.g. two "standard" blocks) silently
//     overwrite earlier definitions, changing the phase set for that complexity
//     tier with no TypeScript error. We parse the top-level keys and assert
//     uniqueness, plus assert all four canonical routes are present.
//
//   Suite C — ETHICS_PHASE_GRAPH (array literal in deep-shield.ts)
//     Duplicate phase IDs in the array cause a phase to execute twice in the
//     ethics route, doubling output and inflating integrity scores. We extract
//     the array entries from raw source and assert uniqueness, plus assert the
//     expected 10-slot graph.

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// ─── helpers ─────────────────────────────────────────────────────────────────

function readSrc(relPath: string): string {
  return readFileSync(join(process.cwd(), relPath), "utf-8");
}

function stripLineComments(src: string): string {
  return src.replace(/\/\/.*/g, "");
}

/** Walk src from `from` tracking `openChar`/`closeChar` depth.
 *  Returns the slice from the first openChar to the matching closeChar (inclusive). */
function extractBlock(
  src: string,
  openChar: string,
  closeChar: string,
  from: number,
): string | null {
  const start = src.indexOf(openChar, from);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === openChar) depth++;
    else if (src[i] === closeChar) {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

/** Extract all single/double-quoted identifier strings from text. */
function quotedStrings(text: string): string[] {
  const out: string[] = [];
  const rx = /["']([a-zA-Z0-9_-]+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) out.push(m[1]);
  return out;
}

function duplicatesOf(items: string[]): string[] {
  const seen = new Map<string, number>();
  for (const x of items) seen.set(x, (seen.get(x) ?? 0) + 1);
  return [...seen.entries()].filter(([, c]) => c > 1).map(([k]) => k);
}

// ─── Suite A: TIER_ASSERTING_PHASE_IDS ───────────────────────────────────────

describe("Suite A (Task #1386): TIER_ASSERTING_PHASE_IDS Set literal has no duplicate entries", () => {
  function extractSetEntries(): string[] {
    const src = readSrc("server/lib/runtime/phase-classification.ts");
    const anchor = src.indexOf("TIER_ASSERTING_PHASE_IDS");
    expect(anchor).toBeGreaterThan(-1);

    // Locate `new Set([`
    const setStart = src.indexOf("new Set([", anchor);
    expect(setStart).toBeGreaterThan(-1);

    // Find the `[` bracket
    const bracketStart = src.indexOf("[", setStart);
    expect(bracketStart).toBeGreaterThan(-1);

    const block = extractBlock(src, "[", "]", setStart);
    expect(block).not.toBeNull();

    return quotedStrings(stripLineComments(block!));
  }

  it("Set literal contains no duplicate phase IDs in source text", () => {
    const entries = extractSetEntries();
    expect(entries.length).toBeGreaterThan(0);
    const dups = duplicatesOf(entries);
    expect(dups).toEqual([]);
  });

  it("Set literal is non-empty (sanity: registry was not accidentally emptied)", () => {
    const entries = extractSetEntries();
    expect(entries.length).toBeGreaterThanOrEqual(5);
  });

  it("known spine phases are present in TIER_ASSERTING_PHASE_IDS", () => {
    const entries = new Set(extractSetEntries());
    // These are the phases that must classify or affirm the decision tier.
    expect(entries.has("phase_1")).toBe(true);
    expect(entries.has("phase_24")).toBe(true);
    expect(entries.has("synthesis")).toBe(true);
  });
});

// ─── Suite B: ROUTE_PHASE_MAPPINGS ───────────────────────────────────────────

describe("Suite B (Task #1386): ROUTE_PHASE_MAPPINGS object literal has no duplicate route keys", () => {
  function extractTopLevelKeys(): string[] {
    const src = readSrc("server/lib/route-governance.ts");
    const anchor = src.indexOf("ROUTE_PHASE_MAPPINGS");
    expect(anchor).toBeGreaterThan(-1);

    const block = extractBlock(src, "{", "}", anchor);
    expect(block).not.toBeNull();

    const cleaned = stripLineComments(block!);
    const topLevelKeys: string[] = [];
    let depth = 0;
    let i = 0;

    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (ch === "{") { depth++; i++; continue; }
      if (ch === "}") { depth--; i++; continue; }
      if (ch === "[") {
        // skip inner array content
        let ad = 0;
        while (i < cleaned.length) {
          if (cleaned[i] === "[") ad++;
          else if (cleaned[i] === "]") { ad--; if (ad === 0) { i++; break; } }
          i++;
        }
        continue;
      }
      if (depth === 1) {
        const rest = cleaned.slice(i);
        // quoted key
        const qm = /^["']([a-zA-Z0-9_-]+)["']\s*:/.exec(rest);
        if (qm) { topLevelKeys.push(qm[1]); i += qm[0].length; continue; }
        // unquoted key followed by `: {`
        const um = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*\{/.exec(rest);
        if (um) { topLevelKeys.push(um[1]); i += um[0].length - 1; continue; }
      }
      i++;
    }

    return topLevelKeys;
  }

  it("ROUTE_PHASE_MAPPINGS has no duplicate route keys", () => {
    const keys = extractTopLevelKeys();
    expect(keys.length).toBeGreaterThan(0);
    const dups = duplicatesOf(keys);
    expect(dups).toEqual([]);
  });

  it("all four canonical complexity tiers are present as route keys", () => {
    const keys = new Set(extractTopLevelKeys());
    expect(keys.has("express")).toBe(true);
    expect(keys.has("low-depth")).toBe(true);
    expect(keys.has("standard")).toBe(true);
    expect(keys.has("deep")).toBe(true);
  });

  it("ROUTE_PHASE_MAPPINGS has exactly the four canonical route keys (no stray additions)", () => {
    const keys = extractTopLevelKeys();
    expect(keys).toHaveLength(4);
  });
});

// ─── Suite C: ETHICS_PHASE_GRAPH ─────────────────────────────────────────────

describe("Suite C (Task #1386): ETHICS_PHASE_GRAPH array has no duplicate phase entries", () => {
  function extractGraphEntries(): string[] {
    const src = readSrc("server/lib/runtime/deep-shield.ts");

    // The JSDoc also contains "ETHICS_PHASE_GRAPH", so we need the `export const`
    // declaration specifically, not the first mention in a comment.
    const anchor = src.indexOf("export const ETHICS_PHASE_GRAPH");
    expect(anchor).toBeGreaterThan(-1);

    // After the declaration we have `readonly string[] = [`.
    // The type annotation contains `[]` which would trip a naïve bracket search,
    // so we look for the assignment `= [` explicitly.
    const assignStart = src.indexOf("= [", anchor);
    expect(assignStart).toBeGreaterThan(-1);

    // extractBlock from the `[` that follows `= `
    const bracketPos = assignStart + 2; // skip `= `
    const block = extractBlock(src, "[", "]", bracketPos);
    expect(block).not.toBeNull();

    return quotedStrings(stripLineComments(block!));
  }

  it("ETHICS_PHASE_GRAPH contains no duplicate phase IDs", () => {
    const entries = extractGraphEntries();
    expect(entries.length).toBeGreaterThan(0);
    const dups = duplicatesOf(entries);
    expect(dups).toEqual([]);
  });

  it("ETHICS_PHASE_GRAPH has exactly 10 slots (locked graph size must not silently grow)", () => {
    const entries = extractGraphEntries();
    expect(entries).toHaveLength(10);
  });

  it("ETHICS_PHASE_GRAPH contains the expected 10 canonical phase IDs", () => {
    const entries = new Set(extractGraphEntries());
    const expected = [
      "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
      "phase_6", "phase_9", "phase_9b", "phase_23", "phase_24",
    ];
    for (const p of expected) {
      expect(entries.has(p)).toBe(true);
    }
  });

  it("ETHICS_PHASE_GRAPH ordering: phase_1 is first, phase_24 is last", () => {
    const entries = extractGraphEntries();
    expect(entries[0]).toBe("phase_1");
    expect(entries[entries.length - 1]).toBe("phase_24");
  });
});
