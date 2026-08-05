import { describe, it, expect } from "vitest";

/**
 * Verifies that every synthesisStatus:"skipped_with_reason" patch in the runtime
 * also includes synthesisMs:0. Missing synthesisMs causes the terminalization guard
 * to fail-close the session unnecessarily (treating it as a "synthesis never ran"
 * session rather than a legitimately-skipped one).
 *
 * This test is a structural proof: it scans the source files for the pattern and
 * verifies the invariant holds across all occurrences.
 */

import fs from "node:fs";
import path from "node:path";

const PC_PATH = path.resolve(
  __dirname,
  "../../server/lib/runtime/phase-controller.ts",
);

function extractSynthesisStatusPatches(src: string): Array<{
  lineNo: number;
  hasSynthesisMs: boolean;
  snippet: string;
}> {
  const lines = src.split("\n");
  const results: Array<{ lineNo: number; hasSynthesisMs: boolean; snippet: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    if (
      lines[i].includes('synthesisStatus: "skipped_with_reason"') ||
      lines[i].includes("synthesisStatus: 'skipped_with_reason'")
    ) {
      // Look within ±15 lines for synthesisMs
      const window = lines.slice(Math.max(0, i - 15), Math.min(lines.length, i + 15)).join("\n");
      const hasSynthesisMs = window.includes("synthesisMs:");
      results.push({
        lineNo: i + 1,
        hasSynthesisMs,
        snippet: lines[i].trim().slice(0, 80),
      });
    }
  }
  return results;
}

describe("synthesis-skip contract: every skipped_with_reason site must include synthesisMs", () => {
  it("all synthesisStatus:skipped_with_reason patches in phase-controller.ts include synthesisMs", () => {
    const src = fs.readFileSync(PC_PATH, "utf8");
    const patches = extractSynthesisStatusPatches(src);

    expect(patches.length).toBeGreaterThan(0);

    const missing = patches.filter((p) => !p.hasSynthesisMs);
    const report = missing
      .map((p) => `  Line ${p.lineNo}: ${p.snippet}`)
      .join("\n");

    expect(
      missing.length,
      `synthesisStatus:"skipped_with_reason" sites missing synthesisMs:0 — ` +
        `terminalization guard will fail-close these sessions:\n${report}`,
    ).toBe(0);
  });
});
