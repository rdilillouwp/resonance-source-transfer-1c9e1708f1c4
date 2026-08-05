// ═══════════════════════════════════════════════════════════════════════════
// Regression tests for Task #1140 — source precedence ladder + naked
// estimate repair + marker stripping. Each test asserts the post-fix
// behaviour with a comment naming the corresponding fixture from the
// 2026-04-27 live battery.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, test, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  isCannedNoUsableAnswerEnvelope,
  isSubstantiveSafeBody,
  isConciseFactualBody,
  pickPublicAnswerSource,
  repairCorruption,
  OUTPUT_FILTER_PIPELINE,
  MIN_SUBSTANTIVE_CHARS,
} from "../../shared/source-precedence";
import { sanitizePublicOutput } from "../../shared/sanitize-public-output";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../../server/lib/runtime/output/banned-language-filter";

const FIXTURE_DIR = join(process.cwd(), "tests/fixtures/live-2026-04-27");
const read = (name: string) => readFileSync(join(FIXTURE_DIR, name), "utf-8");

const repairNaked = (s: string) => repairNakedEstimates(s).text;
const validatorOpts = {
  bannedLanguagePredicate: containsBannedLanguage,
  nakedEstimateRepair: repairNaked,
  nakedEstimatePredicate: containsNakedEstimate,
};

// ─── #1: canned envelope detection ────────────────────────────────────────

describe("isCannedNoUsableAnswerEnvelope (Task #1140)", () => {
  test("matches the verbatim 12939 synth body (Q03 quit_my_job)", () => {
    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
    expect(isCannedNoUsableAnswerEnvelope(synth)).toBe(true);
  });

  test("matches a whitespace-collapsed variant", () => {
    const collapsed =
      "I can't release a reliable answer for this. " +
      "Why: the run did not produce a usable answer body. " +
      "What would be needed: a successful re-run, or additional context that lets the analysis ground its answer.";
    expect(isCannedNoUsableAnswerEnvelope(collapsed)).toBe(true);
  });

  test("does NOT match real prose that merely mentions inability", () => {
    const prose = "The candidate said they can't release the date until Friday. The team is still waiting.";
    expect(isCannedNoUsableAnswerEnvelope(prose)).toBe(false);
  });

  test("rejects null / empty input", () => {
    expect(isCannedNoUsableAnswerEnvelope(null)).toBe(false);
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
    expect(isCannedNoUsableAnswerEnvelope(undefined)).toBe(false);
  });

  test("rejects a baseline body that doesn't lead with the canned phrase", () => {
    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
    expect(isCannedNoUsableAnswerEnvelope(baseline)).toBe(false);
  });
});

// ─── #2: substantive-safe body validator ──────────────────────────────────

describe("isSubstantiveSafeBody (Task #1140)", () => {
  test("rejects 12939 synth (canned envelope) with reason canned_no_usable_answer", () => {
    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
    const r = isSubstantiveSafeBody(synth, validatorOpts);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("canned_no_usable_answer");
  });

  test("accepts 12939 standardOutput body", () => {
    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
    const r = isSubstantiveSafeBody(baseline, validatorOpts);
    expect(r.ok).toBe(true);
    expect(r.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
  });

  test("accepts 12937 capital_of_france synth (concise factual exemption)", () => {
    const synth = read("session-12937-Q01_capital_of_france.synth.txt");
    const r = isSubstantiveSafeBody(synth, validatorOpts);
    expect(r.ok).toBe(true);
  });

  test("accepts 12948 self_sabotage synth (the 50% gets repaired in place)", () => {
    const synth = read("session-12948-Q07_self_sabotage.synth.txt");
    const r = isSubstantiveSafeBody(synth, validatorOpts);
    expect(r.ok).toBe(true);
    // The repaired body must carry the labeled estimate, not a naked one.
    expect(/inferred estimate:\s*50\s?%/i.test(r.body)).toBe(true);
    expect(containsNakedEstimate(r.body)).toBeNull();
  });

  test("accepts 12954 market_entry synth (DEPTH_PREVIEW markers stripped)", () => {
    const synth = read("session-12954-Q12_market_entry.synth.txt");
    const r = isSubstantiveSafeBody(synth, validatorOpts);
    expect(r.ok).toBe(true);
    expect(r.body).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
  });

  test("rejects an empty / whitespace-only body", () => {
    expect(isSubstantiveSafeBody("", validatorOpts).reason).toBe("empty_after_sanitization");
    expect(isSubstantiveSafeBody("   \n\n  ", validatorOpts).reason).toBe("empty_after_sanitization");
  });

  test("rejects a too-short non-factual fragment", () => {
    const fragment = "this is just a header";
    const r = isSubstantiveSafeBody(fragment, validatorOpts);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("too_short_for_substantive");
  });
});

// ─── #3: concise factual exemption ────────────────────────────────────────

describe("isConciseFactualBody (Task #1140)", () => {
  test("accepts a single clean factual sentence", () => {
    expect(isConciseFactualBody("Paris is the capital of France.")).toBe(true);
  });
  test("accepts two short sentences without paragraph breaks", () => {
    expect(isConciseFactualBody("There are seven continents. Antarctica is uninhabited year-round.")).toBe(true);
  });
  test("rejects unterminated fragment", () => {
    expect(isConciseFactualBody("Paris is the capital of France")).toBe(false);
  });
  test("rejects multi-paragraph body (use substantive path instead)", () => {
    expect(isConciseFactualBody("Paris is the capital of France.\n\nIt is in Europe.")).toBe(false);
  });
  test("rejects a single all-caps header line", () => {
    expect(isConciseFactualBody("HEADER LINE.")).toBe(false);
  });
});

// ─── #4: naked-estimate repair (banned-language-filter) ───────────────────

describe("repairNakedEstimates (Task #1140)", () => {
  test("rewrites a bare percentage", () => {
    const r = repairNakedEstimates("Reduce incidents by 50% within 3 months.");
    expect(r.repaired).toBe(true);
    expect(r.text).toContain("inferred estimate: 50%");
    expect(containsNakedEstimate(r.text)).toBeNull();
  });

  test("leaves an already-labeled estimate untouched", () => {
    const before = "Evidenced: cohort outcomes show a 70% success rate.";
    const r = repairNakedEstimates(before);
    expect(r.repaired).toBe(false);
    expect(r.text).toBe(before);
  });

  test("is idempotent", () => {
    const once = repairNakedEstimates("Reduce by 50%.").text;
    const twice = repairNakedEstimates(once).text;
    expect(twice).toBe(once);
  });

  test("rewrites naked odds-style", () => {
    const r = repairNakedEstimates("This succeeds 1 in 4 times in our cohort.");
    expect(r.repaired).toBe(true);
    expect(r.text).toContain("inferred estimate: 1 in 4");
  });

  test("flags an unrepairable verb-style estimate via the leftover signal", () => {
    const r = repairNakedEstimates("This is highly likely.");
    expect(r.repaired).toBe(false);
    expect(r.unrepairableNakedRemains).toBe(true);
  });
});

// ─── #5: marker stripping (sanitize broadening) ───────────────────────────

describe("sanitizePublicOutput marker broadening (Task #1140)", () => {
  test("strips paired DEPTH_PREVIEW markers and preserves inner content", () => {
    const dirty = "<!-- DEPTH_PREVIEW -->Inner bullets here<!-- /DEPTH_PREVIEW -->";
    expect(sanitizePublicOutput(dirty)).toBe("Inner bullets here");
  });

  test("strips a future SCREAMING_SNAKE marker", () => {
    expect(sanitizePublicOutput("<!-- FOO_BAR -->x<!-- /FOO_BAR -->")).toBe("x");
  });

  test("preserves lowercase HTML comments (user prose, not internal markers)", () => {
    const userComment = "Text before <!-- a normal user comment --> text after";
    const result = sanitizePublicOutput(userComment);
    expect(result).toContain("a normal user comment");
  });

  test("strips DEPTH_PREVIEW from the live 12954 synth fixture", () => {
    const synth = read("session-12954-Q12_market_entry.synth.txt");
    expect(synth).toMatch(/<!--\s*DEPTH_PREVIEW\s*-->/); // baseline assertion
    expect(sanitizePublicOutput(synth)).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
  });
});

// ─── #6: source-selection ladder integration ─────────────────────────────

describe("pickPublicAnswerSource ladder (Task #1140)", () => {
  test("12939 (Q03 quit_my_job): synth canned → falls through to baseline", () => {
    const synth = read("session-12939-Q03_quit_my_job.synth.txt");
    const baseline = read("session-12939-Q03_quit_my_job.standard.txt");
    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
    expect(sel.source).toBe("standard_output");
    expect(sel.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
    expect(sel.diagnostics.synth.reason).toBe("canned_no_usable_answer");
  });

  test("12937 (Q01 capital_of_france): synth wins under concise-factual exemption", () => {
    const synth = read("session-12937-Q01_capital_of_france.synth.txt");
    const baseline = read("session-12937-Q01_capital_of_france.standard.txt");
    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
    expect(sel.source).toBe("synthesized_output");
  });

  test("12948 (Q07 self_sabotage): synth wins after naked 50% repair", () => {
    const synth = read("session-12948-Q07_self_sabotage.synth.txt");
    const baseline = read("session-12948-Q07_self_sabotage.standard.txt");
    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
    expect(sel.source).toBe("synthesized_output");
    expect(sel.body).toContain("inferred estimate: 50%");
    expect(containsNakedEstimate(sel.body)).toBeNull();
  });

  test("12954 (Q12 market_entry): synth wins after DEPTH_PREVIEW markers stripped", () => {
    const synth = read("session-12954-Q12_market_entry.synth.txt");
    const baseline = read("session-12954-Q12_market_entry.standard.txt");
    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
    expect(sel.source).toBe("synthesized_output");
    expect(sel.body).not.toMatch(/<!--\s*\/?DEPTH_PREVIEW\s*-->/);
  });

  test("when both synth and baseline are unsuitable AND no advisory recovery, source=none", () => {
    const sel = pickPublicAnswerSource({
      synth: "I can't release a reliable answer for this. Why: the run did not produce a usable answer body",
      baseline: "",
      validatorOptions: validatorOpts,
    });
    expect(sel.source).toBe("none");
  });

  test("falls through to advisory_recovery when synth + baseline both unsuitable", () => {
    const longBody = "A".repeat(MIN_SUBSTANTIVE_CHARS) + ". That ends the body.";
    const sel = pickPublicAnswerSource({
      synth: "",
      baseline: "",
      advisoryRecovery: longBody,
      validatorOptions: validatorOpts,
    });
    expect(sel.source).toBe("advisory_recovery");
    expect(sel.body.length).toBeGreaterThanOrEqual(MIN_SUBSTANTIVE_CHARS);
  });
});

// Code-review fix tests for Task #1140 — added in response to architect
// findings on the second review pass.
describe("isSubstantiveSafeBody — unrepairable naked-estimate gating (code-review fix)", () => {
  test("permits a standalone calibrated probability phrase (Repair 4: highly likely is no longer blocked on its own)", () => {
    // Repair 4 deliberately removed NAKED_PROBABILITY_VERB from the solo detection loop in
    // containsNakedEstimate. "highly likely" / "very likely" are calibrated analytical
    // qualifiers that must NOT block publication on their own. They are only flagged when
    // combined with an absolute-certainty assertion AND neither is governed by a nearby label.
    const body = "The conclusion is highly likely to hold under common conditions and is consistent with the evidence base reviewed across the supporting analyses for this question. ".repeat(3);
    const r = isSubstantiveSafeBody(body, validatorOpts);
    expect(r.ok).toBe(true);
    expect(r.reason).toBeNull();
  });

  test("synthesized output with only a standalone probability qualifier is selected (not demoted to baseline)", () => {
    // Post-Repair 4: the synth body passes isSubstantiveSafeBody, so it wins over baseline.
    const synth = "The conclusion is highly likely to hold across all the conditions reviewed in this analysis section without further qualification or caveats embedded in the supporting paragraphs above. ".repeat(3);
    const baseline = "The capital of France is Paris. This is a long-form factual answer that easily clears the substantive length gate without any naked estimates appearing anywhere in the body of the response. ".repeat(3);
    const sel = pickPublicAnswerSource({ synth, baseline, validatorOptions: validatorOpts });
    expect(sel.source).toBe("synthesized_output");
    expect(sel.diagnostics.synth.reason).toBeNull();
  });

  test("rejects a body combining a probability qualifier with absolute certainty language — rejected by at least one gate", () => {
    // Repair 4 replaced solo detection with a compound check: flag only when BOTH a
    // probability verb (highly likely) AND an absolute-certainty phrase co-occur and
    // neither carries a nearby estimation label.
    //
    // "guaranteed to succeed" satisfies ABSOLUTE_CERTAINTY_PATTERNS (/\bguaranteed\s+to\b/i)
    // for the compound naked-estimate check, but "guaranteed" also appears in the
    // banned-language filter (asserting flawless/certain outcomes). The banned-language
    // gate runs before the naked-estimate gate, so this fixture may be rejected with
    // reason "banned_language" rather than "unrepaired_naked_estimate". Both indicate
    // the body is correctly blocked. The invariant being tested is: the body is NOT OK.
    const body = [
      "The outcome is highly likely under the stated assumptions.",
      "It is guaranteed to succeed regardless of changing conditions.",
      "Additional analytical context ".repeat(20),
    ].join(" ");
    const result = isSubstantiveSafeBody(body, validatorOpts);
    // Must be blocked — either by banned_language (guaranteed) or unrepaired_naked_estimate
    expect(result.ok).toBe(false);
    expect(["banned_language", "unrepaired_naked_estimate"]).toContain(result.reason);
  });

  test("body with a labeled `inferred ... highly likely` survives the gate", () => {
    const body = "The conclusion is, as an inferred estimate, highly likely to hold across all the conditions reviewed in this analysis section without further qualification or caveats embedded above. ".repeat(3);
    const r = isSubstantiveSafeBody(body, validatorOpts);
    expect(r.ok).toBe(true);
    expect(r.reason).toBeNull();
  });
});

// Hard-acceptance: explicit 6-stage filter pipeline. Task #1140
// established the original 6-stage contract; Task #1149 split it
// into 7 stages by extracting `source_candidate_collection` from the
// gate. Task #1153 (Truth Integrity Arbitration Layer — Corrected v2)
// re-collapses that step back into the gate so candidate collection
// is the gate's first internal step, not a separately-named pipeline
// stage. The locked sequence is:
//   1. strip_markers                  — sanitizePublicOutput
//   2. repair_corruption              — repairCorruption
//   3. repair_naked_estimates         — repairNakedEstimates
//   4. banned_language_check          — containsBannedLanguage
//   5. truth_integrity_gate           — truthIntegrityGate (collects + arbitrates)
//   6. serialize                      — assembler `finalizeResponse`
// Any other order regresses the failure modes the live battery hit.
describe("public-response 6-stage filter pipeline (Task #1140 + Task #1149 + Task #1153 hard-acceptance)", () => {
  test("OUTPUT_FILTER_PIPELINE constant is the exact contracted sequence", () => {
    expect(OUTPUT_FILTER_PIPELINE).toEqual([
      "strip_markers",
      "repair_corruption",
      "repair_naked_estimates",
      "banned_language_check",
      "truth_integrity_gate",
      "serialize",
    ]);
  });

  test("stage 1 (strip_markers) and stage 2 (repair_corruption) compose: both effects survive", () => {
    // A body with both a SCREAMING_SNAKE marker and a separate
    // control char must come out clean of both after stages 1+2.
    const raw = "intro <!-- DEPTH_PREVIEW --> body\u0007 with control";
    const stage1 = sanitizePublicOutput(raw);
    expect(stage1).not.toMatch(/DEPTH_PREVIEW/);
    expect(stage1).toMatch(/[\u0007]/);
    const stage2 = repairCorruption(stage1);
    expect(stage2).not.toMatch(/DEPTH_PREVIEW/);
    expect(stage2).not.toMatch(/[\u0007]/);
  });

  test("stage 2 (repair_corruption) strips control chars + U+FFFD + orphan opener", () => {
    const dirty = "Hello\u0000World\uFFFD\r\nNext line\n\n\n\nOver-padded.\n<!-- never closed";
    const repaired = repairCorruption(dirty);
    expect(repaired).not.toMatch(/[\u0000\uFFFD]/);
    expect(repaired).not.toMatch(/\r/);
    expect(repaired).not.toMatch(/\n{3,}/);
    expect(repaired).not.toMatch(/<!--/);
  });

  test("stage 2 is idempotent (repair-of-repair === repair)", () => {
    const raw = "Hello\u0000World\uFFFD\r\nNext line\n\n\n\nOver.\n<!-- never closed";
    const once = repairCorruption(raw);
    const twice = repairCorruption(once);
    expect(twice).toBe(once);
  });

  test("stage 2 runs before stage 3 (control-char cannot leak into a labeled rewrite)", () => {
    // A pre-corruption naked estimate would survive the repair step
    // verbatim. Once corruption-repair runs, the same body is
    // rewritten to a labeled form by stage 3.
    const raw = "Cohort\u0000 accuracy is 30% across the validated population. ".repeat(6);
    const stage2 = repairCorruption(sanitizePublicOutput(raw));
    expect(stage2).not.toMatch(/[\u0000]/);
    const repaired = repairNakedEstimates(stage2).text;
    expect(repaired).toMatch(/inferred estimate:\s*30%/i);
    expect(repaired).not.toMatch(/[\u0000]/);
  });

  test("isSubstantiveSafeBody applies stage 1 → stage 2 → stage 3 → stage 4 in order", () => {
    // Body has: SCREAMING_SNAKE marker (stage 1 strips), control char
    // (stage 2 strips), naked 30% (stage 3 rewrites). After all three
    // run the banned-language gate (stage 4) must accept the body.
    const raw = "<!-- BLOCK_X -->\u0007Cohort accuracy is 30% across the validated population. ".repeat(6);
    const r = isSubstantiveSafeBody(raw, validatorOpts);
    expect(r.ok).toBe(true);
    expect(r.body).not.toMatch(/BLOCK_X/);
    expect(r.body).not.toMatch(/[\u0007]/);
    expect(r.body).toMatch(/inferred estimate:\s*30%/i);
  });

  test("sanitize runs before repair (markers don't leak into a labeled rewrite)", () => {
    const raw = "Cohort accuracy is 30% across the validated population. <!-- DEPTH_PREVIEW --> internal note <!-- /DEPTH_PREVIEW --> The estimate is grounded in the underlying observed data.";
    const sanitized = sanitizePublicOutput(raw);
    expect(sanitized).not.toMatch(/DEPTH_PREVIEW/);
    const repaired = repairNakedEstimates(sanitized).text;
    expect(repaired).toMatch(/inferred estimate:\s*30%/i);
    expect(repaired).not.toMatch(/DEPTH_PREVIEW/);
  });

  test("repair runs before naked-estimate gate (labeled rewrite passes the predicate)", () => {
    const raw = "Cohort accuracy is 30% across the validated population. ".repeat(6);
    const repaired = repairNakedEstimates(raw).text;
    expect(containsNakedEstimate(repaired)).toBeNull();
    const r = isSubstantiveSafeBody(repaired, validatorOpts);
    expect(r.ok).toBe(true);
  });

  test("repair runs before banned-language gate (negation lead-in survives)", () => {
    const raw = "The results aren't guaranteed under sparse-evidence regimes, and the conclusion is supported by the underlying analyses reviewed for this question. ".repeat(3);
    expect(containsBannedLanguage(raw)).toBeNull();
    const r = isSubstantiveSafeBody(raw, validatorOpts);
    expect(r.ok).toBe(true);
  });

  test("naked-estimate gate runs after repair, not before (raw 30% wouldn't pass on its own)", () => {
    const naked = "Cohort accuracy is 30% across the validated population. ".repeat(6);
    const optsNoRepair = {
      bannedLanguagePredicate: containsBannedLanguage,
      nakedEstimateRepair: (s: string) => s,
      nakedEstimatePredicate: containsNakedEstimate,
    };
    const r = isSubstantiveSafeBody(naked, optsNoRepair);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("unrepaired_naked_estimate");
  });
});

// Hard-acceptance: null-metadata normalization. The public-response
// path must not crash and must not over-promise when canonical state
// metadata is null / missing on a session row.
describe("public-response null-metadata normalization (Task #1140 hard-acceptance)", () => {
  test("null body returns empty_after_sanitization (no crash)", () => {
    const r = isSubstantiveSafeBody(null as unknown as string, validatorOpts);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("empty_after_sanitization");
  });

  test("undefined body returns empty_after_sanitization (no crash)", () => {
    const r = isSubstantiveSafeBody(undefined as unknown as string, validatorOpts);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("empty_after_sanitization");
  });

  test("ladder picks none when all sources are null/empty (no synthetic body)", () => {
    const sel = pickPublicAnswerSource({
      synth: null as unknown as string,
      baseline: null as unknown as string,
      advisoryRecovery: null as unknown as string,
      validatorOptions: validatorOpts,
    });
    expect(sel.source).toBe("none");
  });

  test("ladder picks baseline when synth is null and baseline substantive (no posture inflation)", () => {
    const baseline = "The capital of France is Paris. This is a long-form factual answer that easily clears the substantive length gate without any naked estimates anywhere in the body. ".repeat(3);
    const sel = pickPublicAnswerSource({
      synth: null as unknown as string,
      baseline,
      validatorOptions: validatorOpts,
    });
    expect(sel.source).toBe("standard_output");
    expect(sel.diagnostics.synth.reason).toBe("empty_after_sanitization");
  });
});
