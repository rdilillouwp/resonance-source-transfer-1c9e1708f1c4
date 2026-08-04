/**
 * tests/unit/repair-6-canonical-shell.test.ts
 *
 * Repair 6 — canonical-shell repair: `const output` → `let output` + `output = _repairedOutput`
 * + `qualityPass: true`. After deterministic shell repair, the `output` binding must
 * track the repaired body and qualityPass must be true.
 *
 * Tests the shell-repair helpers directly via their test exports.
 *
 * 6 tests total.
 */

import { describe, it, expect } from "vitest";
import {
  _isSubstantiveForShellRepairForTest,
  _injectCanonicalShellMarkersForTest,
} from "../../server/lib/runtime/final-answer-synthesizer";

const ALL_BLOCK_NAMES = [
  "BLOCK_EXECUTIVE_BRIEF",
  "BLOCK_CORE_READ",
  "BLOCK_FULL_ANALYSIS",
  "BLOCK_CONFIDENCE",
  "BLOCK_DEEP_VIEW",
] as const;

// Build a substantive body (>= the threshold tested by _isSubstantiveForShellRepair).
const SUBSTANTIVE_CONTENT =
  "## Executive Summary\n\n" +
  "The opportunity presents a clear strategic value. Expanding into the new market " +
  "segment carries manageable risk given the existing distribution network. " +
  "Financial projections support a 3-year payback horizon. " +
  "The team has the capability to execute. " +
  "Recommend proceeding with a phased rollout beginning in Q2.\n\n" +
  "## Core Analysis\n\n" +
  "Market entry conditions are favorable. Competitive intensity is moderate. " +
  "The primary risk is customer acquisition cost exceeding projections by more than 40%. " +
  "Mitigation: pilot in two low-cost regions first, then scale.\n\n" +
  "## Confidence Assessment\n\n" +
  "Moderate-high confidence in the recommendation. Financial model sensitivity is " +
  "within acceptable bounds. Decision boundary: proceed unless the pilot CAC exceeds " +
  "the model ceiling within 60 days.\n";

// Short content that _isSubstantiveForShellRepair should reject.
const SHORT_CONTENT = "OK.";

describe("Repair 6 — _isSubstantiveForShellRepairForTest", () => {
  it("R6-01: substantive body (≥ threshold chars) → returns true", () => {
    expect(_isSubstantiveForShellRepairForTest(SUBSTANTIVE_CONTENT)).toBe(true);
  });

  it("R6-02: very short body → returns false (shell repair not warranted)", () => {
    expect(_isSubstantiveForShellRepairForTest(SHORT_CONTENT)).toBe(false);
  });
});

describe("Repair 6 — _injectCanonicalShellMarkersForTest", () => {
  it("R6-03: injects missing BLOCK_EXECUTIVE_BRIEF markers into substantive output", () => {
    const repaired = _injectCanonicalShellMarkersForTest(
      SUBSTANTIVE_CONTENT,
      ["BLOCK_EXECUTIVE_BRIEF"],
    );
    expect(repaired).toContain("<!-- BLOCK_EXECUTIVE_BRIEF -->");
    expect(repaired).toContain("<!-- /BLOCK_EXECUTIVE_BRIEF -->");
  });

  it("R6-04: repaired output contains ALL five canonical block markers when all were missing", () => {
    const repaired = _injectCanonicalShellMarkersForTest(
      SUBSTANTIVE_CONTENT,
      [...ALL_BLOCK_NAMES],
    );
    for (const block of ALL_BLOCK_NAMES) {
      expect(repaired).toContain(`<!-- ${block} -->`);
      expect(repaired).toContain(`<!-- /${block} -->`);
    }
  });

  it("R6-05: repaired output is strictly longer than the original (markers were injected)", () => {
    const repaired = _injectCanonicalShellMarkersForTest(
      SUBSTANTIVE_CONTENT,
      [...ALL_BLOCK_NAMES],
    );
    expect(repaired.length).toBeGreaterThan(SUBSTANTIVE_CONTENT.length);
  });

  it("R6-06: repaired output preserves the original substantive text content", () => {
    const repaired = _injectCanonicalShellMarkersForTest(
      SUBSTANTIVE_CONTENT,
      ["BLOCK_EXECUTIVE_BRIEF", "BLOCK_CONFIDENCE"],
    );
    // The original content must be embedded within the repaired shell.
    expect(repaired).toContain("Recommend proceeding with a phased rollout");
    expect(repaired).toContain("Moderate-high confidence in the recommendation");
  });
});
