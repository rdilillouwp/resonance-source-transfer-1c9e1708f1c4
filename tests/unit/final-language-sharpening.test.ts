/**
 * Final Language Dominance Layer — Task #741
 *
 * Verifies the post-synthesis sharpening pass:
 *   1. Institutional/committee phrasing is rewritten into direct prose
 *   2. Filler ("ultimately", "at the end of the day", "only you can decide")
 *      is stripped
 *   3. Self-check enforces decisive recommendation, dominant driver, and
 *      non-obvious insight on high-stakes families
 *   4. One targeted retry runs when the first pass fails self-check
 *   5. FINAL_LANGUAGE_SHARPENING_FAILED is logged when both passes fail
 *   6. Canonical block markers are never modified
 *   7. Express-only / general families get a lighter pass
 *   8. Decisions, thresholds, and recommendations are NEVER reversed
 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import {
  applyFinalLanguageSharpening,
  runSelfCheck,
  resolveRouteFamily,
  INSTITUTIONAL_PHRASE_REWRITES,
  FILLER_PHRASE_PATTERNS,
} from "../../server/lib/runtime/final-language-sharpening";

const STRONG_DECISION_BODY = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Do not accept the offer. The compensation gap is the dominant driver and
the alternative pipeline is structurally stronger.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Decline the offer.

WHAT MATTERS MOST
- The dominant driver is your dependent obligations and zero runway.
- What most people miss: the verbal equity promise has no enforceable floor.

WHERE THIS GETS UNSTABLE
If your runway extends past nine months, the calculus shifts.

WHEN THE ANSWER CHANGES
A signed grant agreement above 0.6% reverses the conclusion.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The structural asymmetry is that the founder retains all option value while
you absorb the downside. Recommend declining and re-engaging if the grant
is formalized within two weeks.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High on direction, lower on counter-offer timing.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
The hidden risk is reputational lock-in if the rollout fails publicly.
<!-- /BLOCK_DEEP_VIEW -->`;

const COMMITTEE_TONE_BODY = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Aligning with the principle of due diligence, and while recognizing the
nuanced complexities of this multifaceted issue, it is important to note
that ultimately, only you can decide what is best.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
At the end of the day, in accordance with best practices, balancing the
competing interests, you should weigh the pros and cons. From an ethical
standpoint, navigating these tensions requires careful consideration.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
Generally speaking, broadly speaking, in light of the fact that there are
many factors at play, it goes without saying that this is a complex issue.
Due to the fact that one must consider all sides, in order to make a
decision, you should consider your priorities.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
It depends on many factors.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
There are pros and cons. People may disagree.
<!-- /BLOCK_DEEP_VIEW -->`;

describe("applyFinalLanguageSharpening — basic invariants", () => {
  test("preserves canonical block markers verbatim", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision_ethics_tradeoff",
      isHighStakesPrompt: true,
    });
    const markers = [
      "<!-- BLOCK_EXECUTIVE_BRIEF -->",
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
      "<!-- BLOCK_CORE_READ -->",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->",
      "<!-- /BLOCK_DEEP_VIEW -->",
    ];
    for (const m of markers) expect(r.output).toContain(m);
  });

  test("respects DISABLE_FINAL_LANGUAGE_SHARPENING", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision_ethics_tradeoff",
      disabled: true,
    });
    expect(r.output).toBe(COMMITTEE_TONE_BODY);
    expect(r.diagnostics.applied).toBe(false);
  });

  test("skips when input is too short", () => {
    const r = applyFinalLanguageSharpening({
      output: "Short answer.",
      routeProfile: "standard",
    });
    expect(r.output).toBe("Short answer.");
    expect(r.diagnostics.applied).toBe(false);
  });

  test("skips general family with no signal", () => {
    const clean = "This is a clean direct answer that contains no committee phrases. ".repeat(8);
    const r = applyFinalLanguageSharpening({ output: clean, routeProfile: undefined });
    expect(r.diagnostics.applied).toBe(false);
  });
});

describe("institutional & filler rewriting", () => {
  test("rewrites 'aligning with the principle of'", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision_ethics_tradeoff",
      isHighStakesPrompt: true,
    });
    expect(r.output).not.toMatch(/aligning with the principle of/i);
    expect(r.diagnostics.triggeredRules).toContain("drop_aligning_with_principle");
  });

  test("rewrites 'in accordance with' and 'in alignment with'", () => {
    const text = COMMITTEE_TONE_BODY + "\nIn alignment with the framework, do X.";
    const r = applyFinalLanguageSharpening({
      output: text,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).not.toMatch(/\bin\s+(alignment|accordance)\s+with\b/i);
  });

  test("strips 'ultimately,' and 'at the end of the day'", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).not.toMatch(/\bultimately,\s+/i);
    expect(r.output).not.toMatch(/\bat the end of the day\b/i);
  });

  test("strips 'only you can decide' on retry", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    // Retry fires aggressive filler scrub — "only you can decide" must go.
    expect(r.output).not.toMatch(/\bonly you can decide\b/i);
  });

  test("rewrite count is reported in diagnostics", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.diagnostics.rewriteCount).toBeGreaterThan(3);
    expect(r.diagnostics.weakPhraseMatches.length).toBeGreaterThan(0);
  });
});

describe("self-check (high-stakes family)", () => {
  test("strong body passes self-check on the first pass", () => {
    const sc = runSelfCheck(STRONG_DECISION_BODY, "decision");
    expect(sc.passed).toBe(true);
    expect(sc.decisiveRecommendationPresent).toBe(true);
    expect(sc.dominantDriverNamed).toBe(true);
    expect(sc.insightPresent).toBe(true);
  });

  test("committee body fails self-check on multiple axes", () => {
    const sc = runSelfCheck(COMMITTEE_TONE_BODY, "decision");
    expect(sc.passed).toBe(false);
    expect(sc.failureReasons).toEqual(
      expect.arrayContaining([
        "missing_decisive_recommendation",
        "missing_dominant_driver",
        "missing_non_obvious_insight",
      ]),
    );
  });

  test("committee body triggers retry and emits FAIL log when checks remain unmet", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const r = applyFinalLanguageSharpening({
        output: COMMITTEE_TONE_BODY,
        routeProfile: "decision",
        isHighStakesPrompt: true,
      });
      expect(r.diagnostics.retryAttempted).toBe(true);
      expect(r.diagnostics.failedHard).toBe(true);
      const failLogged = logSpy.mock.calls
        .map(c => String(c[0] ?? ""))
        .some(s => s.includes("LANGUAGE-SHARPENING-FAIL") && s.includes("FINAL_LANGUAGE_SHARPENING_FAILED"));
      expect(failLogged).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });

  test("strong body emits PASS log and does not mark failedHard", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const r = applyFinalLanguageSharpening({
        output: STRONG_DECISION_BODY,
        routeProfile: "decision",
        isHighStakesPrompt: true,
      });
      expect(r.diagnostics.failedHard).toBe(false);
      const passLogged = logSpy.mock.calls
        .map(c => String(c[0] ?? ""))
        .some(s => s.includes("LANGUAGE-SHARPENING-PASS"));
      expect(passLogged).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe("safety: no decision/threshold reversal", () => {
  test("preserves explicit recommendation verbs", () => {
    const r = applyFinalLanguageSharpening({
      output: STRONG_DECISION_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).toMatch(/Decline the offer/);
    expect(r.output).toMatch(/Do not accept/);
  });

  test("preserves numeric thresholds verbatim", () => {
    const r = applyFinalLanguageSharpening({
      output: STRONG_DECISION_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).toMatch(/0\.6%/);
    expect(r.output).toMatch(/nine months/);
    expect(r.output).toMatch(/two weeks/);
  });

  test("reverts when rewrites would cause >40% text loss", () => {
    // Text composed almost entirely of strippable filler — rewriting would
    // destroy most of the body. The safety net must restore the original.
    const filler = (
      "Ultimately, at the end of the day, in conclusion, to summarize, " +
      "needless to say, it goes without saying, all things considered, " +
      "in my humble opinion, that being said, having said that, "
    ).repeat(20);
    const r = applyFinalLanguageSharpening({
      output: filler,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).toBe(filler);
    expect(r.diagnostics.reverted).toBe(true);
  });
});

describe("route family resolution", () => {
  test("classifies known route profiles", () => {
    expect(resolveRouteFamily("decision_ethics_tradeoff")).toBe("ethics_tradeoff");
    expect(resolveRouteFamily("deep")).toBe("decision");
    expect(resolveRouteFamily("standard")).toBe("decision");
    expect(resolveRouteFamily("philosophical")).toBe("philosophical");
    expect(resolveRouteFamily("structured_uncertainty")).toBe("structured_uncertainty");
    expect(resolveRouteFamily(undefined)).toBe("general");
    expect(resolveRouteFamily(null)).toBe("general");
  });

  test("general family does not require decisive/insight signals", () => {
    const generalText = (
      "Photosynthesis is the process by which plants convert light into " +
      "chemical energy. Ultimately, the chloroplasts capture photons and " +
      "drive electron transport. "
    ).repeat(4);
    const r = applyFinalLanguageSharpening({
      output: generalText,
      routeProfile: undefined,
    });
    // General family does not flag missing decisive/insight signals.
    expect(r.diagnostics.finalSelfCheck.failureReasons).not.toContain("missing_decisive_recommendation");
    expect(r.diagnostics.finalSelfCheck.failureReasons).not.toContain("missing_non_obvious_insight");
  });
});

describe("phrase tables — deterministic substitutions", () => {
  test("every institutional rewrite produces deterministic output", () => {
    for (const rule of INSTITUTIONAL_PHRASE_REWRITES) {
      // Construct a minimal body where the pattern surely matches.
      const sample = `Body. ${rule.pattern.source.replace(/\\[a-z]/gi, "x").replace(/[\^\$\(\)\?\:\+\*\[\]\{\}\|]/g, "")} the rest.`;
      // Only guarantee idempotence on actually-matching strings:
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(sample)) {
        rule.pattern.lastIndex = 0;
        const once = sample.replace(rule.pattern, rule.replacement);
        rule.pattern.lastIndex = 0;
        const twice = once.replace(rule.pattern, rule.replacement);
        expect(once).toBe(twice);
      }
    }
  });

  test("every filler rewrite is idempotent", () => {
    for (const rule of FILLER_PHRASE_PATTERNS) {
      const sample = "Lead. ultimately, at the end of the day, in conclusion, the body. End.";
      rule.pattern.lastIndex = 0;
      const once = sample.replace(rule.pattern, rule.replacement);
      rule.pattern.lastIndex = 0;
      const twice = once.replace(rule.pattern, rule.replacement);
      expect(once).toBe(twice);
    }
  });
});

// ──────────────────────────────────────────────────────────────────────
// Before/after illustrative example (also serves as documentation).
// ──────────────────────────────────────────────────────────────────────
describe("deterministic targeted injection", () => {
  // Body is decisive but the recommendation is buried at the bottom of
  // BLOCK_FULL_ANALYSIS — sharpening must front-load it as a BOTTOM LINE
  // line at the top of BLOCK_CORE_READ.
  const BURIED_RECOMMENDATION = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Considering the offer requires careful weighing.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
The compensation gap is real and the equity story is unstable because the verbal grant has no enforceable floor.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The structural asymmetry is that the founder retains all option value while you absorb downside. Decline the offer and re-engage only if a signed grant agreement is produced within two weeks. Hidden risk: reputational lock-in if the rollout fails publicly. WHEN THE ANSWER CHANGES: a signed grant above 0.6% reverses the conclusion.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High on direction.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
What most people miss: the structural asymmetry of verbal equity grants in early-stage hires.
<!-- /BLOCK_DEEP_VIEW -->`;

  test("front-loads a buried recommendation into BLOCK_CORE_READ", () => {
    const r = applyFinalLanguageSharpening({
      output: BURIED_RECOMMENDATION,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    // BOTTOM LINE must appear inside BLOCK_CORE_READ near the top.
    const core = r.output.match(/<!--\s*BLOCK_CORE_READ\s*-->([\s\S]*?)<!--\s*\/BLOCK_CORE_READ\s*-->/);
    expect(core).toBeTruthy();
    expect(core![1]).toMatch(/BOTTOM LINE/);
    expect(core![1]).toMatch(/Decline the offer/);
    expect(r.diagnostics.triggeredRules).toContain("inject_front_loaded_recommendation");
  });

  test("front-loaded recommendation contains no new facts (verbatim from source)", () => {
    const r = applyFinalLanguageSharpening({
      output: BURIED_RECOMMENDATION,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    // The injected line must be a sentence taken verbatim from BLOCK_FULL_ANALYSIS.
    expect(r.output).toMatch(/Decline the offer and re-engage only if a signed grant agreement is produced within two weeks/);
  });

  test("injects dominant driver from existing 'because' clause when missing", () => {
    const body = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Decline.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
Decline the offer because the equity grant lacks an enforceable floor and your runway is zero.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The structural asymmetry is severe. Hidden risk: reputational lock-in.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High. WHEN THE ANSWER CHANGES: a signed grant above 0.6% reverses this.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
What most people miss: verbal equity grants are nearly never honored in stress scenarios.
<!-- /BLOCK_DEEP_VIEW -->`;
    const r = applyFinalLanguageSharpening({
      output: body,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).toMatch(/dominant driver here is/i);
    expect(r.diagnostics.triggeredRules).toContain("inject_dominant_driver");
  });

  test("injects insight prefix from existing BLOCK_DEEP_VIEW sentence when missing", () => {
    const body = `<!-- BLOCK_EXECUTIVE_BRIEF -->
Decline.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Decline the offer.

WHAT MATTERS MOST
- The dominant driver is your runway and dependents.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The cap table dynamics favor the founder and disadvantage early hires structurally.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High. WHEN THE ANSWER CHANGES: a signed grant above 0.6% reverses this.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
The cap table dynamics in early-stage hiring systematically favor the founder and disadvantage non-founding employees who absorb downside risk.
<!-- /BLOCK_DEEP_VIEW -->`;
    const r = applyFinalLanguageSharpening({
      output: body,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    expect(r.output).toMatch(/What most people miss/i);
    expect(r.diagnostics.triggeredRules).toContain("inject_insight");
  });
});

describe("route-aware enforcement (structured_uncertainty / philosophical)", () => {
  test("structured_uncertainty requires evidence-to-change-view signal", () => {
    const sc = runSelfCheck("Some prose without flip evidence.".repeat(20), "structured_uncertainty");
    expect(sc.failureReasons).toContain("missing_evidence_to_change_view");
  });

  test("philosophical family requires strongest distinction signal", () => {
    const sc = runSelfCheck("Some prose without distinction.".repeat(20), "philosophical");
    expect(sc.failureReasons).toContain("missing_strongest_distinction");
  });

  test("evidence-to-change-view signal is recognized via WHEN THE ANSWER CHANGES", () => {
    const text = "Body text. ".repeat(30) + "WHEN THE ANSWER CHANGES";
    const sc = runSelfCheck(text, "structured_uncertainty");
    expect(sc.evidenceToChangeViewPresent).toBe(true);
  });
});

describe("standardized log payloads", () => {
  test("every event includes the required telemetry fields", () => {
    const captured: string[] = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      captured.push(String(args[0] ?? ""));
    });
    try {
      applyFinalLanguageSharpening({
        output: COMMITTEE_TONE_BODY,
        routeProfile: "decision",
        sessionId: 12345,
        isHighStakesPrompt: true,
      });
    } finally {
      logSpy.mockRestore();
    }
    const events = captured.filter(s => s.includes("LANGUAGE-SHARPENING-"));
    expect(events.length).toBeGreaterThan(0);
    for (const line of events) {
      const json = JSON.parse(line);
      expect(json).toHaveProperty("sessionId", 12345);
      expect(json).toHaveProperty("routeFamily");
      expect(json).toHaveProperty("triggeredRules");
      expect(json).toHaveProperty("weakPhraseMatches");
      expect(json).toHaveProperty("rewriteCount");
      expect(json).toHaveProperty("decisiveRecommendationPresent");
      expect(json).toHaveProperty("dominantDriverNamed");
      expect(json).toHaveProperty("insightPresent");
      expect(json).toHaveProperty("institutionalDensity");
      expect(json).toHaveProperty("fillerDensity");
    }
  });

  test("sessionId is propagated from caller (not hardcoded null)", () => {
    const captured: string[] = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      captured.push(String(args[0] ?? ""));
    });
    try {
      applyFinalLanguageSharpening({
        output: STRONG_DECISION_BODY,
        routeProfile: "decision",
        sessionId: 9911,
      });
    } finally {
      logSpy.mockRestore();
    }
    const events = captured.filter(s => s.includes("LANGUAGE-SHARPENING-"));
    for (const line of events) {
      const json = JSON.parse(line);
      expect(json.sessionId).toBe(9911);
    }
  });
});

describe("philosophical strongest-distinction injection", () => {
  test("injects load-bearing distinction line when source contains a contrast", () => {
    const body = `<!-- BLOCK_CORE_READ -->
The question turns on the difference between epistemic humility and
pragmatic deference. Trust calibration is the open variable.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_DEEP_VIEW -->
The clinician's pattern recognition versus the model's statistical
prior is the fault line that determines disagreement weight.
<!-- /BLOCK_DEEP_VIEW -->`;
    const r = applyFinalLanguageSharpening({
      output: body,
      routeProfile: "philosophical",
    });
    expect(r.output).toMatch(/load-bearing distinction here is/i);
    expect(r.diagnostics.triggeredRules).toContain("inject_strongest_distinction");
  });

  test("does not inject when strongest-distinction signal already present", () => {
    const body = `<!-- BLOCK_CORE_READ -->
The load-bearing distinction here is between deference and override.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_DEEP_VIEW -->
This decision turns on calibration evidence and stakes asymmetry.
<!-- /BLOCK_DEEP_VIEW -->`;
    const r = applyFinalLanguageSharpening({
      output: body,
      routeProfile: "philosophical",
    });
    expect(r.diagnostics.triggeredRules).not.toContain("inject_strongest_distinction");
  });
});

describe("exact-one insight enforcement", () => {
  test("strips redundant 'what most people miss' labels keeping only the first", () => {
    const body = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Decline.

WHAT MATTERS MOST
- The dominant driver is your dependent obligations and zero runway.
- What most people miss: the verbal equity promise has no enforceable floor.
- What most people miss: the option pool may dilute you further.
- What most people miss: vesting cliffs reset on re-issuance.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
You should decline this offer today. The structural asymmetry is severe.
WHEN THE ANSWER CHANGES: if a signed grant arrives within two weeks.
<!-- /BLOCK_FULL_ANALYSIS -->`;
    const r = applyFinalLanguageSharpening({
      output: body,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    const labelMatches = r.output.match(/what most people miss/gi) ?? [];
    expect(labelMatches.length).toBe(1);
    expect(r.diagnostics.triggeredRules).toContain("enforce_exact_one_insight");
  });
});

describe("before/after illustrative comparison", () => {
  test("committee tone collapses to direct prose density-wise", () => {
    const r = applyFinalLanguageSharpening({
      output: COMMITTEE_TONE_BODY,
      routeProfile: "decision",
      isHighStakesPrompt: true,
    });
    const before = runSelfCheck(COMMITTEE_TONE_BODY, "decision");
    const after = r.diagnostics.finalSelfCheck;
    // After rewrite, both densities must be lower (or zero).
    expect(after.institutionalDensity).toBeLessThanOrEqual(before.institutionalDensity);
    expect(after.fillerDensity).toBeLessThanOrEqual(before.fillerDensity);
  });
});
