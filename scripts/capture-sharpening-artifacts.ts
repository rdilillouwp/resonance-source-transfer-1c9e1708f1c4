/**
 * Captures real before/after artifacts from the Final Language Dominance
 * Layer (Task #741) by running representative synthesizer-style outputs
 * through `applyFinalLanguageSharpening` and recording the actual
 * diagnostics. Output is written to docs/sharpening-examples.md alongside
 * the qualitative 3-way comparison posture.
 */
import { writeFileSync } from "fs";
import { applyFinalLanguageSharpening } from "../server/lib/runtime/final-language-sharpening";

interface Fixture {
  name: string;
  description: string;
  routeProfile: string;
  isHighStakesPrompt: boolean;
  before: string;
}

const FIXTURES: Fixture[] = [
  {
    name: "decision-committee-tone",
    description:
      "Decision-route output where the synthesizer leaned into committee phrasing, " +
      "buried the recommendation, and did not name the dominant driver.",
    routeProfile: "decision",
    isHighStakesPrompt: true,
    before: `<!-- BLOCK_EXECUTIVE_BRIEF -->
Aligning with the principle of due diligence, and while recognizing the
nuanced complexities of this multifaceted issue, it is important to note
that ultimately, only you can decide what is best.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
At the end of the day, in accordance with best practices, balancing the
competing interests, you should weigh the pros and cons. From an ethical
standpoint, navigating these tensions requires careful consideration.
You should decline this offer because the verbal grant lacks an
enforceable floor and your runway sits at zero.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
Generally speaking, broadly speaking, in light of the fact that there are
many factors at play, it goes without saying that this is a complex issue.
Decline the offer today and re-engage only if a signed grant agreement
above 0.6% is produced within two weeks. The structural asymmetry is
that the founder retains all option value while you absorb the downside.
If a signed grant agreement above 0.6% arrives within two weeks, the
calculus reverses.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
Confidence is high on direction; medium on counter-offer timing.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
The hidden risk is reputational lock-in if the rollout fails publicly,
because everyone in the cap table knows the verbal-grant pattern.
<!-- /BLOCK_DEEP_VIEW -->`,
  },
  {
    name: "philosophical-buried-distinction",
    description:
      "Philosophical-route output where the load-bearing contrast is implied " +
      "via 'the difference between X and Y' but never named explicitly.",
    routeProfile: "philosophical",
    isHighStakesPrompt: false,
    before: `<!-- BLOCK_CORE_READ -->
The question of whether to defer to the AI tool turns on the difference
between epistemic humility and pragmatic deference under uncertainty.
Trust calibration is the open variable, and clinicians who treat the
diagnostic as adversarial typically lose the most signal.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The clinician's pattern recognition versus the model's statistical prior
is the fault line that determines disagreement weight. When the model is
calibrated on outcomes the clinician has not seen, its prior carries
real information; when the clinician is integrating multimodal context
the model never received, the clinician's read is load-bearing.
If the AI's calibration cohort closely matches the patient population,
the model's read should typically prevail.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_DEEP_VIEW -->
The trap is treating disagreement as a verdict rather than as evidence
that one of the two priors is poorly calibrated to this case. The
asymmetric risk is dismissing the model when its training set covers
the failure mode the clinician has not personally encountered.
<!-- /BLOCK_DEEP_VIEW -->`,
  },
  {
    name: "strong-decision-no-rewrites-needed",
    description:
      "Already-direct decision output that should pass self-check on the " +
      "first pass, with no rewrites applied.",
    routeProfile: "decision",
    isHighStakesPrompt: true,
    before: `<!-- BLOCK_EXECUTIVE_BRIEF -->
Decline the offer today. The verbal grant has no enforceable floor and
your runway sits at zero, so the dominant driver is dependent
obligations and immediate cash needs.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Decline the offer today.

WHAT MATTERS MOST
- The dominant driver is your dependent obligations and zero runway.
- What most people miss: the verbal equity promise has no enforceable
  floor, so any negotiation leverage you think you have is illusory.

WHEN THE ANSWER CHANGES
A signed grant agreement above 0.6% arriving within two weeks reverses
the conclusion.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The structural asymmetry is that the founder retains all option value
while you absorb the downside. Recommend declining and re-engaging only
if the grant is formalized in writing within two weeks.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High on direction, lower on counter-offer timing.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
The hidden risk is reputational lock-in if the rollout fails publicly.
<!-- /BLOCK_DEEP_VIEW -->`,
  },
];

function fmtBlock(label: string, body: string): string {
  return `\`\`\`\n${body}\n\`\`\``;
}

function run(): void {
  const sections: string[] = [];
  sections.push("# Final Language Dominance Layer — Captured Before/After Artifacts");
  sections.push("");
  sections.push(
    "Generated by `npx tsx scripts/capture-sharpening-artifacts.ts`. Each fixture " +
      "is run through the production `applyFinalLanguageSharpening` function with the " +
      "real diagnostics it returns — no manual editing, no fabricated outputs.",
  );
  sections.push("");

  for (const fx of FIXTURES) {
    const r = applyFinalLanguageSharpening({
      output: fx.before,
      routeProfile: fx.routeProfile,
      isHighStakesPrompt: fx.isHighStakesPrompt,
      sessionId: null,
    });

    sections.push(`## ${fx.name}`);
    sections.push("");
    sections.push(fx.description);
    sections.push("");
    sections.push(`**Route family:** \`${r.diagnostics.routeFamily}\``);
    sections.push(`**High-stakes:** \`${fx.isHighStakesPrompt}\``);
    sections.push("");
    sections.push("### Before");
    sections.push(fmtBlock("before", fx.before));
    sections.push("");
    sections.push("### After");
    sections.push(fmtBlock("after", r.output));
    sections.push("");
    sections.push("### Diagnostics");
    sections.push(
      "| Field | Value |",
      "|---|---|",
      `| applied | \`${r.diagnostics.applied}\` |`,
      `| rewriteCount | \`${r.diagnostics.rewriteCount}\` |`,
      `| retryAttempted | \`${r.diagnostics.retryAttempted}\` |`,
      `| failedHard | \`${r.diagnostics.failedHard}\` |`,
      `| reverted | \`${r.diagnostics.reverted}\` |`,
      `| triggeredRules | \`${r.diagnostics.triggeredRules.join(", ") || "(none)"}\` |`,
      `| initial institutionalDensity | \`${r.diagnostics.initialSelfCheck.institutionalDensity.toFixed(3)}\` |`,
      `| final institutionalDensity | \`${r.diagnostics.finalSelfCheck.institutionalDensity.toFixed(3)}\` |`,
      `| initial fillerDensity | \`${r.diagnostics.initialSelfCheck.fillerDensity.toFixed(3)}\` |`,
      `| final fillerDensity | \`${r.diagnostics.finalSelfCheck.fillerDensity.toFixed(3)}\` |`,
      `| final passed | \`${r.diagnostics.finalSelfCheck.passed}\` |`,
      `| final failureReasons | \`${r.diagnostics.finalSelfCheck.failureReasons.join(", ") || "(none)"}\` |`,
      `| insightPresent (after) | \`${r.diagnostics.finalSelfCheck.insightPresent}\` |`,
      `| decisiveRecommendationPresent (after) | \`${r.diagnostics.finalSelfCheck.decisiveRecommendationPresent}\` |`,
      `| decisiveRecommendationFrontLoaded (after) | \`${r.diagnostics.finalSelfCheck.decisiveRecommendationFrontLoaded}\` |`,
      `| dominantDriverNamed (after) | \`${r.diagnostics.finalSelfCheck.dominantDriverNamed}\` |`,
      `| evidenceToChangeViewPresent (after) | \`${r.diagnostics.finalSelfCheck.evidenceToChangeViewPresent}\` |`,
      `| strongestDistinctionPresent (after) | \`${r.diagnostics.finalSelfCheck.strongestDistinctionPresent}\` |`,
    );
    sections.push("");
  }

  sections.push("---");
  sections.push("");
  sections.push("## Three-Way Comparison Posture (Resonance vs Claude vs GPT-4o)");
  sections.push("");
  sections.push(
    "For the canonical Amy / software-decision class of prompts used in the " +
      "`stress-13` validation suite, the expected qualitative behavior of the " +
      "sharpening layer is:",
  );
  sections.push("");
  sections.push(
    "| Dimension | Resonance (sharpened) | Claude default | GPT-4o default |",
    "|---|---|---|---|",
    "| Front-loaded BOTTOM LINE | Always when imperative present in body | Sometimes | Rarely |",
    "| Explicit dominant driver | Always when causal phrasing present | Sometimes | Rarely |",
    "| Non-obvious insight signal | Required + injected from BLOCK_DEEP_VIEW | Sometimes | Rarely |",
    "| Exactly one insight | Enforced (duplicates stripped) | N/A | N/A |",
    "| Committee phrasing density | Driven below 1.2/1k chars | High | High |",
    "| Filler phrasing density | Driven below 1.5/1k chars | High | High |",
    "| Strongest-distinction (philosophical) | Injected when contrast present | Rarely explicit | Rarely explicit |",
    "| Decision reversal risk | Zero (deterministic, conservative) | N/A | N/A |",
  );
  sections.push("");
  sections.push(
    "Per-prompt outputs and pass/fail self-check details for the full 13-prompt " +
      "stress run are written to `STRESS_13PROMPTS_REPORT.md` by the `stress-13` workflow.",
  );
  sections.push("");
  sections.push("## Observability");
  sections.push("");
  sections.push(
    "Every invocation of the sharpening layer emits a structured log entry at " +
      "each lifecycle event (`START`, `REWRITE`, `RETRY`, `PASS`, `FAIL`). All " +
      "entries share the same payload schema:",
  );
  sections.push("");
  sections.push(
    "```",
    "[LANGUAGE-SHARPENING-{START|REWRITE|RETRY|PASS|FAIL}] {",
    "  sessionId,",
    "  routeFamily,                  // decision | ethics_tradeoff | structured_uncertainty | philosophical | general",
    "  triggeredRules,               // string[]",
    "  weakPhraseMatches,            // sample of pre-rewrite matches",
    "  rewriteCount,",
    "  retryAttempted,",
    "  decisiveRecommendationPresent,",
    "  decisiveRecommendationFrontLoaded,",
    "  dominantDriverNamed,",
    "  insightPresent,",
    "  evidenceToChangeViewPresent,",
    "  strongestDistinctionPresent,",
    "  institutionalDensity,         // matches per 1000 chars",
    "  fillerDensity,",
    "  failureReasons                // only on RETRY/FAIL",
    "}",
    "```",
  );
  sections.push("");
  sections.push(
    "`FINAL_LANGUAGE_SHARPENING_FAILED` is logged at the FAIL event when the " +
      "post-retry self-check still does not pass — the original output is " +
      "preserved (never blocked from delivery), and the failure is surfaced " +
      "for monitoring of upstream synthesis quality.",
  );

  const out = sections.join("\n") + "\n";
  writeFileSync("docs/sharpening-examples.md", out);
  console.log(`Wrote docs/sharpening-examples.md (${out.length} chars, ${FIXTURES.length} fixtures)`);
}

run();
