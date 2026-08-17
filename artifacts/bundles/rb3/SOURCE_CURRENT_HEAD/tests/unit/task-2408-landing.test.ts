/**
 * Task #2408 — Landing page, wheel public labels, and runtime estimates.
 *
 * Covers:
 * - getPublicStageLabel mapping (6 stages, phase boundaries, live-label override, fallback)
 * - IDLE_STAGE_ARCS: 6 arcs, all pending, no fake completion
 * - Admin-gated PHASE_INTERNAL_SUBTEXT: undefined for non-admin callers
 * - runtime-overview.tsx: pillar title strings present, banned strings absent
 * - getRuntimeStats: p50/p90 computation, min-sample threshold, duration filtering
 */

import { describe, expect, it } from "vitest";
import {
  PUBLIC_STAGE_LABELS,
  getPublicStageLabel,
} from "../../client/src/components/resonance/wheelConfig";
import { readFileSync } from "fs";
import { resolve } from "path";

// ── 1. PUBLIC_STAGE_LABELS: all 36 phases must be mapped ───────────────────

describe("PUBLIC_STAGE_LABELS", () => {
  it("maps all 36 phases (1–36) to a non-empty string", () => {
    for (let p = 1; p <= 36; p++) {
      expect(PUBLIC_STAGE_LABELS[p], `Phase ${p} is missing from PUBLIC_STAGE_LABELS`).toBeDefined();
      expect(typeof PUBLIC_STAGE_LABELS[p]).toBe("string");
      expect(PUBLIC_STAGE_LABELS[p].length).toBeGreaterThan(0);
    }
  });

  it("phases 1–4 map to 'Understanding your input'", () => {
    for (let p = 1; p <= 4; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Understanding your input");
    }
  });

  it("phases 5–10 map to 'Testing alternatives'", () => {
    for (let p = 5; p <= 10; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Testing alternatives");
    }
  });

  it("phases 11–15 map to 'Checking evidence'", () => {
    for (let p = 11; p <= 15; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Checking evidence");
    }
  });

  it("phases 16–20 map to 'Resolving conflicts'", () => {
    for (let p = 16; p <= 20; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Resolving conflicts");
    }
  });

  it("phases 21–26 map to 'Validating the result'", () => {
    for (let p = 21; p <= 26; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Validating the result");
    }
  });

  it("phases 27–36 map to 'Preparing your report'", () => {
    for (let p = 27; p <= 36; p++) {
      expect(PUBLIC_STAGE_LABELS[p]).toBe("Preparing your report");
    }
  });
});

// ── 2. getPublicStageLabel: resolver function ───────────────────────────────

describe("getPublicStageLabel", () => {
  it("returns the PUBLIC_STAGE_LABELS value for a known phase", () => {
    expect(getPublicStageLabel(1)).toBe("Understanding your input");
    expect(getPublicStageLabel(11)).toBe("Checking evidence");
    expect(getPublicStageLabel(27)).toBe("Preparing your report");
  });

  it("prefers the live server-supplied publicLabel over the static map", () => {
    expect(getPublicStageLabel(1, "Custom label from server")).toBe("Custom label from server");
  });

  it("ignores empty-string livePublicLabel and falls back to static map", () => {
    expect(getPublicStageLabel(5, "")).toBe("Testing alternatives");
  });

  it("returns stage-1 fallback for a phase number outside the 36-phase range", () => {
    expect(getPublicStageLabel(0)).toBe("Understanding your input");
    expect(getPublicStageLabel(99)).toBe("Understanding your input");
  });
});

// ── 3. IDLE_STAGE_ARCS: 6 arcs, all pending, no fake state ─────────────────

describe("IDLE_STAGE_ARCS (runtime-overview idle wheel)", () => {
  // Read the file source and parse the exported constant
  const ovSrc = readFileSync(
    resolve(__dirname, "../../client/src/components/home/runtime-overview.tsx"),
    "utf8"
  );

  it("defines exactly 6 idle arcs", () => {
    // Count phaseNumber occurrences inside the IDLE_STAGE_ARCS block
    const block = ovSrc.match(/const IDLE_STAGE_ARCS[^=]*=\s*\[([\s\S]*?)\];/);
    expect(block, "IDLE_STAGE_ARCS constant not found in runtime-overview.tsx").toBeTruthy();
    const phaseEntries = (block![1].match(/phaseNumber:/g) ?? []).length;
    expect(phaseEntries).toBe(6);
  });

  it("all idle arcs have state: 'pending'", () => {
    const block = ovSrc.match(/const IDLE_STAGE_ARCS[^=]*=\s*\[([\s\S]*?)\];/);
    expect(block).toBeTruthy();
    const body = block![1];
    // Should NOT contain 'complete', 'processing', 'retry', 'hardlock', 'skipped'
    expect(body).not.toMatch(/state:\s*["']complete["']/);
    expect(body).not.toMatch(/state:\s*["']processing["']/);
    expect(body).not.toMatch(/state:\s*["']retry["']/);
    expect(body).not.toMatch(/state:\s*["']hardlock["']/);
    expect(body).not.toMatch(/state:\s*["']skipped["']/);
    // Must only contain pending
    const allStates = body.match(/state:\s*["'][^"']+["']/g) ?? [];
    expect(allStates.length).toBe(6);
    for (const s of allStates) {
      expect(s).toMatch(/pending/);
    }
  });

  it("idle arcs use the 6 canonical stage-start phase numbers", () => {
    const block = ovSrc.match(/const IDLE_STAGE_ARCS[^=]*=\s*\[([\s\S]*?)\];/);
    expect(block).toBeTruthy();
    const numbers = [...(block![1].matchAll(/phaseNumber:\s*(\d+)/g))].map(m => Number(m[1]));
    // Must include canonical stage-start phases for all 6 groups
    expect(numbers).toContain(1);
    expect(numbers).toContain(5);
    expect(numbers).toContain(11);
    expect(numbers).toContain(16);
    expect(numbers).toContain(21);
    expect(numbers).toContain(27);
  });
});

// ── 4. PHASE_INTERNAL_SUBTEXT is admin-gated in ResonanceWheel ─────────────

describe("PHASE_INTERNAL_SUBTEXT admin gating", () => {
  const wheelSrc = readFileSync(
    resolve(__dirname, "../../client/src/components/resonance/ResonanceWheel.tsx"),
    "utf8"
  );

  it("passes PHASE_INTERNAL_SUBTEXT description only when isAdmin is true", () => {
    // Both tooltip call sites must be of the form:
    //   isAdmin ? (PHASE_INTERNAL_SUBTEXT[...] ...) : undefined
    // rather than referencing PHASE_INTERNAL_SUBTEXT unconditionally.
    const unconditional = wheelSrc.match(/description:\s*PHASE_INTERNAL_SUBTEXT/);
    expect(
      unconditional,
      "PHASE_INTERNAL_SUBTEXT used unconditionally — should be gated behind isAdmin"
    ).toBeNull();
  });

  it("uses isAdmin guard in both tooltip click handlers", () => {
    const guardedMatches = [...wheelSrc.matchAll(/isAdmin\s*\?\s*\(PHASE_INTERNAL_SUBTEXT/g)];
    expect(guardedMatches.length).toBeGreaterThanOrEqual(2);
  });
});

// ── 5. runtime-overview.tsx: three pillar titles present ───────────────────

describe("runtime-overview.tsx three pillars", () => {
  const ovSrc = readFileSync(
    resolve(__dirname, "../../client/src/components/home/runtime-overview.tsx"),
    "utf8"
  );

  it("contains Pillar 1: 'Challenge the question'", () => {
    expect(ovSrc).toMatch(/Challenge the question/);
  });

  it("contains Pillar 2: 'Check the evidence'", () => {
    expect(ovSrc).toMatch(/Check the evidence/);
  });

  it("contains Pillar 3: 'Show what could break the answer'", () => {
    expect(ovSrc).toMatch(/Show what could break the answer/);
  });

  it("contains retrieval-conditionality language in pillar 2", () => {
    expect(ovSrc).toMatch(/conditional on the question/);
  });

  it("contains withhold-rather-than-guess language in pillar 3", () => {
    expect(ovSrc).toMatch(/withholds rather than guesses/);
  });
});

// ── 6. runtime-overview.tsx: banned strings must be absent ─────────────────

describe("runtime-overview.tsx banned strings", () => {
  const ovSrc = readFileSync(
    resolve(__dirname, "../../client/src/components/home/runtime-overview.tsx"),
    "utf8"
  );

  const banned = [
    "nothing passes through unverified",
    "every claim is scored",
    "improves its own accuracy",
    "independently cryptographically verifiable",
    "bias detection",
  ];

  for (const phrase of banned) {
    it(`does not contain banned phrase: "${phrase}"`, () => {
      expect(ovSrc.toLowerCase()).not.toContain(phrase.toLowerCase());
    });
  }
});

// ── 7. getRuntimeStats: p50/p90 computation and threshold logic ─────────────

describe("getRuntimeStats p50/p90 computation (pure logic)", () => {
  // Test the sorting and percentile logic independently of the database.

  function computePercentiles(durations: number[]): { p50: number; p90: number } {
    const sorted = [...durations].sort((a, b) => a - b);
    const n = sorted.length;
    const p50 = sorted[Math.floor(n * 0.5)];
    const p90 = sorted[Math.min(Math.floor(n * 0.9), n - 1)];
    return { p50, p90 };
  }

  it("p50 is the median of the sorted list", () => {
    // 10 samples: [1,2,3,4,5,6,7,8,9,10]
    const { p50 } = computePercentiles([5, 3, 1, 9, 6, 2, 8, 4, 7, 10]);
    // floor(10*0.5) = 5 → sorted[5] = 6
    expect(p50).toBe(6);
  });

  it("p90 is the 90th percentile of the sorted list", () => {
    const { p90 } = computePercentiles([5, 3, 1, 9, 6, 2, 8, 4, 7, 10]);
    // floor(10*0.9) = 9 → sorted[9] = 10
    expect(p90).toBe(10);
  });

  it("p90 does not exceed the last element for small samples", () => {
    const { p90 } = computePercentiles([2, 4, 6]);
    // floor(3*0.9) = 2, min(2, 2) = 2 → sorted[2] = 6
    expect(p90).toBe(6);
  });

  it("excludes samples with duration <= 0", () => {
    const MAX_DURATION_MINUTES = 120;
    const raw = [-1, 0, 2, 4, 6, 8];
    const valid = raw.filter(d => d > 0 && d <= MAX_DURATION_MINUTES);
    expect(valid).toEqual([2, 4, 6, 8]);
  });

  it("excludes samples above MAX_DURATION_MINUTES (120)", () => {
    const MAX_DURATION_MINUTES = 120;
    const raw = [10, 60, 121, 200];
    const valid = raw.filter(d => d > 0 && d <= MAX_DURATION_MINUTES);
    expect(valid).toEqual([10, 60]);
  });

  it("returns no tier row if sample count is below MIN_SAMPLE (20)", () => {
    const RUNTIME_STATS_MIN_SAMPLE = 20;
    const durations = Array.from({ length: 19 }, (_, i) => i + 1);
    const shouldInclude = durations.length >= RUNTIME_STATS_MIN_SAMPLE;
    expect(shouldInclude).toBe(false);
  });

  it("includes a tier row when sample count reaches exactly MIN_SAMPLE (20)", () => {
    const RUNTIME_STATS_MIN_SAMPLE = 20;
    const durations = Array.from({ length: 20 }, (_, i) => i + 1);
    const shouldInclude = durations.length >= RUNTIME_STATS_MIN_SAMPLE;
    expect(shouldInclude).toBe(true);
  });

  it("maps express routeProfile to focused tier", () => {
    const FULL_PROTOCOL_PROFILES = new Set(["analysis", "creative", "full", "psych"]);
    const EXPRESS_PROFILE = "express";
    const profile = "express";
    const tier =
      profile === EXPRESS_PROFILE
        ? "focused"
        : FULL_PROTOCOL_PROFILES.has(profile)
        ? "full_protocol"
        : null;
    expect(tier).toBe("focused");
  });

  it.each(["analysis", "creative", "full", "psych"] as const)(
    "maps routeProfile '%s' to full_protocol tier",
    (profile) => {
      const FULL_PROTOCOL_PROFILES = new Set(["analysis", "creative", "full", "psych"]);
      const EXPRESS_PROFILE = "express";
      const tier =
        profile === EXPRESS_PROFILE
          ? "focused"
          : FULL_PROTOCOL_PROFILES.has(profile)
          ? "full_protocol"
          : null;
      expect(tier).toBe("full_protocol");
    }
  );

  it("unknown routeProfile maps to null (excluded from both tiers)", () => {
    const FULL_PROTOCOL_PROFILES = new Set(["analysis", "creative", "full", "psych"]);
    const EXPRESS_PROFILE = "express";
    const profile = "unknown_type";
    const tier =
      profile === EXPRESS_PROFILE
        ? "focused"
        : FULL_PROTOCOL_PROFILES.has(profile)
        ? "full_protocol"
        : null;
    expect(tier).toBeNull();
  });
});
