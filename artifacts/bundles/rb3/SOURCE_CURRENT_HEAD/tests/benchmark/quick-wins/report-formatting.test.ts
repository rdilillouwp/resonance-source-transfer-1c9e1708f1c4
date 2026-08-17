/**
 * Regression tests — L-4 (percentage display) and L-5 (dynamic domain list).
 *
 * L-4: Every raw score in the markdown report must be accompanied by its
 *      percentage equivalent: (score / 5) * 100, formatted to one decimal
 *      place. Golden cases: 4.45 → 89.0%, 4.96 → 99.2%.
 *
 * L-5: The domain list in the report is derived from the score file data
 *      rather than a hardcoded constant. A fixture with a domain not present
 *      in the original hardcoded list is automatically included in report
 *      aggregation when scores for that fixture are present.
 *
 * Run: npm test -- --testPathPattern=report-formatting
 */

import { describe, it, expect } from "vitest";
import { pct, deriveDomains, buildReport, buildMarkdown } from "../../../scripts/benchmarks/competitive/report";
import type { CompetitiveFixture, Track1Score } from "../../../scripts/benchmarks/competitive/types";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeScore(
  fixtureId: string,
  model: Track1Score["model"],
  total: number,
): Track1Score {
  const dim = total as 1 | 2 | 3 | 4 | 5;
  return {
    fixture_id: fixtureId,
    model,
    judge_model_a: "gpt-4.1-mini",
    judge_model_b: "claude-haiku",
    scores_a: { usefulness: dim, trustworthiness: dim, specificity: dim, emotional_intelligence: dim, actionability: dim, decisiveness: dim, nuance: dim, after_effect: dim, total },
    scores_b: { usefulness: dim, trustworthiness: dim, specificity: dim, emotional_intelligence: dim, actionability: dim, decisiveness: dim, nuance: dim, after_effect: dim, total },
    consensus: { usefulness: dim, trustworthiness: dim, specificity: dim, emotional_intelligence: dim, actionability: dim, decisiveness: dim, nuance: dim, after_effect: dim, total },
    scored_at_iso: new Date().toISOString(),
    provenance: {
      scoring_protocol_version: "2.0.0", output_hash: `${model}-${fixtureId}`, fixture_hash: fixtureId,
      fixtures_version: "test", rubric_version: "test", rubric_hash: "rubric",
      content_rubric_version: "test", content_rubric_hash: "content-rubric",
      requested_judge_model_a: "gpt-4.1-mini", requested_judge_model_b: "claude-haiku",
      actual_judge_model_a: "gpt-4.1-mini", actual_judge_model_b: "claude-haiku", panel_hash: "test-panel",
    },
    content_quality_panel: {
      judge_model_a: "gpt-4.1-mini", judge_model_b: "claude-haiku", judge_mode: "dual",
      scores_a: { practical_helpfulness: total, reasoning_soundness: total, decision_clarity: total, emotional_appropriateness: total, confidence_expression: total, total },
      scores_b: { practical_helpfulness: total, reasoning_soundness: total, decision_clarity: total, emotional_appropriateness: total, confidence_expression: total, total },
      consensus: { practical_helpfulness: total, reasoning_soundness: total, decision_clarity: total, emotional_appropriateness: total, confidence_expression: total, total },
      rubric_version: "test", rubric_hash: "content-rubric", panel_hash: "content-panel",
    },
  };
}

// ── L-4: pct() helper ─────────────────────────────────────────────────────

describe("L-4 — pct() percentage formatter", () => {
  it("converts 4.45 to 89.0%", () => {
    expect(pct(4.45)).toBe("89.0%");
  });

  it("converts 4.96 to 99.2%", () => {
    expect(pct(4.96)).toBe("99.2%");
  });

  it("converts 5.00 to 100.0%", () => {
    expect(pct(5)).toBe("100.0%");
  });

  it("converts 0 to 0.0%", () => {
    expect(pct(0)).toBe("0.0%");
  });

  it("converts 2.5 to 50.0%", () => {
    expect(pct(2.5)).toBe("50.0%");
  });
});

// ── L-4: Markdown output contains percentages ─────────────────────────────

describe("L-4 — markdown report includes percentage alongside raw scores", () => {
  const fixtures: CompetitiveFixture[] = [
    { id: "biz-01", domain: "business_strategic", prompt: "test" },
  ];
  const scores: Track1Score[] = [
    makeScore("biz-01", "resonance", 4),
    makeScore("biz-01", "gpt-4.1", 3),
  ];

  it("overall scores table shows percentage next to raw score", () => {
    const report = buildReport(scores, fixtures);
    const md = buildMarkdown(report, scores, fixtures);
    // resonance overall = 4.00 → 80.0%
    expect(md).toContain("80.0%");
    // gpt-4.1 overall = 3.00 → 60.0%
    expect(md).toContain("60.0%");
  });

  it("dimension scores table shows percentage next to raw score", () => {
    const report = buildReport(scores, fixtures);
    const md = buildMarkdown(report, scores, fixtures);
    // Every 1–5 raw score in dimension section must have a percentage label
    const dimensionSection = md.split("## Scores by Dimension")[1]?.split("##")[0] ?? "";
    expect(dimensionSection).toMatch(/\d+\.\d{2} \(\d+\.\d%\)/);
  });

  it("domain scores table shows percentage next to raw score", () => {
    const report = buildReport(scores, fixtures);
    const md = buildMarkdown(report, scores, fixtures);
    const domainSection = md.split("## Scores by Domain")[1]?.split("##")[0] ?? "";
    expect(domainSection).toMatch(/\d+\.\d{2} \(\d+\.\d%\)/);
  });

  it("golden case: 4.45 renders as 89.0% in a realistic markdown score", () => {
    // Build scores that average to exactly 4.45 across two fixtures
    const twoFixtures: CompetitiveFixture[] = [
      { id: "f1", domain: "career_financial", prompt: "p1" },
      { id: "f2", domain: "career_financial", prompt: "p2" },
    ];
    // Two resonance scores: 4 and 4.90 → avg = 4.45
    const s1 = makeScore("f1", "resonance", 4);
    const s2 = makeScore("f2", "resonance", 4.9);
    // Patch consensus total precisely
    s1.consensus.total = 4;
    s2.consensus.total = 4.9;
    const twoScores: Track1Score[] = [s1, s2];
    const report = buildReport(twoScores, twoFixtures);
    const md = buildMarkdown(report, twoScores, twoFixtures);
    expect(md).toContain("89.0%");
  });

  it("golden case: 4.96 renders as 99.2% in the markdown", () => {
    const oneFixture: CompetitiveFixture[] = [
      { id: "g1", domain: "grief_loss_emotional", prompt: "p1" },
    ];
    const s = makeScore("g1", "resonance", 5);
    s.consensus.total = 4.96;
    const report = buildReport([s], oneFixture);
    const md = buildMarkdown(report, [s], oneFixture);
    expect(md).toContain("99.2%");
  });
});

// ── L-5: Dynamic domain discovery ─────────────────────────────────────────

describe("L-5 — deriveDomains() derives domain list from score data", () => {
  it("returns domains present in score file fixture lookups", () => {
    const fixtures: CompetitiveFixture[] = [
      { id: "biz-01", domain: "business_strategic", prompt: "p1" },
      { id: "rel-01", domain: "relationship_interpersonal", prompt: "p2" },
    ];
    const scores: Track1Score[] = [
      makeScore("biz-01", "resonance", 4),
      makeScore("rel-01", "resonance", 3),
    ];
    const domains = deriveDomains(scores, fixtures);
    expect(domains).toContain("business_strategic");
    expect(domains).toContain("relationship_interpersonal");
    expect(domains).toHaveLength(2);
  });

  it("includes a new domain not in the original hardcoded list when a fixture with that domain is scored", () => {
    const newDomainFixture: CompetitiveFixture = {
      id: "psych-01",
      domain: "psychology_mental_health" as any,
      prompt: "new domain fixture",
    };
    const scores: Track1Score[] = [makeScore("psych-01", "resonance", 4)];
    const domains = deriveDomains(scores, [newDomainFixture]);
    expect(domains).toContain("psychology_mental_health");
  });

  it("excludes domains where all scores have scoring_error", () => {
    const fixtures: CompetitiveFixture[] = [
      { id: "biz-01", domain: "business_strategic", prompt: "p1" },
      { id: "err-01", domain: "error_domain" as any, prompt: "p2" },
    ];
    const scores: Track1Score[] = [
      makeScore("biz-01", "resonance", 4),
      { ...makeScore("err-01", "resonance", 3), scoring_error: "judge_failure" },
    ];
    const domains = deriveDomains(scores, fixtures);
    expect(domains).toContain("business_strategic");
    expect(domains).not.toContain("error_domain");
  });

  it("returns domains in stable alphabetical order", () => {
    const fixtures: CompetitiveFixture[] = [
      { id: "z-01", domain: "zzz_domain" as any, prompt: "p" },
      { id: "a-01", domain: "aaa_domain" as any, prompt: "p" },
      { id: "m-01", domain: "mmm_domain" as any, prompt: "p" },
    ];
    const scores: Track1Score[] = [
      makeScore("z-01", "resonance", 4),
      makeScore("a-01", "resonance", 4),
      makeScore("m-01", "resonance", 4),
    ];
    const domains = deriveDomains(scores, fixtures);
    expect(domains).toEqual(["aaa_domain", "mmm_domain", "zzz_domain"]);
  });
});

// ── L-5: New domain flows through buildReport and buildMarkdown ────────────

describe("L-5 — new domain flows through full report pipeline", () => {
  it("buildReport includes new domain in track1_by_model_domain", () => {
    const fixtures: CompetitiveFixture[] = [
      { id: "new-01", domain: "philosophy_ethics" as any, prompt: "p" },
    ];
    const scores: Track1Score[] = [makeScore("new-01", "resonance", 4)];
    const report = buildReport(scores, fixtures);
    expect(report.track1_by_model_domain["resonance"]).toHaveProperty("philosophy_ethics");
    expect(report.track1_by_model_domain["resonance"]["philosophy_ethics"]).toBeGreaterThan(0);
  });

  it("buildMarkdown includes new domain row in Scores by Domain section", () => {
    const fixtures: CompetitiveFixture[] = [
      { id: "new-02", domain: "philosophy_ethics" as any, prompt: "p" },
    ];
    const scores: Track1Score[] = [makeScore("new-02", "resonance", 4)];
    const report = buildReport(scores, fixtures);
    const md = buildMarkdown(report, scores, fixtures);
    expect(md).toContain("philosophy_ethics");
  });
});

// ── Judge provenance surfaces in the machine-readable JSON report ──────────
// Regression guard: the authoritative competitive-report.json must carry the
// single-judge / fallback degradation flag, not only the Markdown. A consumer
// reading the JSON must be able to detect that the numbers are NOT dual-judge
// comparable.

describe("judge provenance is exposed in buildReport() JSON output", () => {
  const fixtures: CompetitiveFixture[] = [
    { id: "biz-01", domain: "business_strategic", prompt: "p" },
  ];

  it("marks degraded=true with a notice when a score used a single-judge fallback", () => {
    const single = makeScore("biz-01", "resonance", 4);
    single.judge_mode = "single_a_only";
    single.judge_model_b = "gpt-5-mini(judge-B unavailable: ANTHROPIC_API_KEY not set)";
    const report = buildReport([single], fixtures);

    expect(report.judges).toBeDefined();
    expect(report.judges?.degraded).toBe(true);
    expect(report.judges?.notice).toBeTruthy();
    expect(report.judges?.single_count).toBe(1);
    expect(report.judges?.dual_count).toBe(0);
    expect(report.judges?.total_scored).toBe(1);
    expect(report.judges?.modes).toContain("single_a_only");
  });

  it("marks degraded=false with no notice when every score is dual-judge", () => {
    const dual = makeScore("biz-01", "resonance", 4);
    dual.judge_mode = "dual";
    const report = buildReport([dual], fixtures);

    expect(report.judges).toBeDefined();
    expect(report.judges?.degraded).toBe(false);
    expect(report.judges?.notice).toBeNull();
    expect(report.judges?.dual_count).toBe(1);
    expect(report.judges?.single_count).toBe(0);
  });

  it("treats a score with no recorded judge_mode as degraded (unknown provenance), not assumed dual", () => {
    const noMode = makeScore("biz-01", "resonance", 4);
    // Intentionally do NOT set judge_mode — legacy / absent provenance.
    expect(noMode.judge_mode).toBeUndefined();
    const report = buildReport([noMode], fixtures);

    expect(report.judges?.degraded).toBe(true);
    expect(report.judges?.notice).toBeTruthy();
    expect(report.judges?.modes).toContain("unknown");
    expect(report.judges?.dual_count).toBe(0);
  });
});
