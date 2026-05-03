/**
 * Task #1227 — shared fixture: the 10 grounded interpretive / advisory /
 * philosophical persona prompts used by both the live production
 * validation harness (`scripts/qa/run-final-live-production-validation.ts`)
 * and the regression suite (`tests/unit/interpretive-synthesis-candidate-contract.test.ts`).
 *
 * Keeping the bodies in `shared/` ensures the regression suite and the
 * live harness cannot drift on the prompt set.
 */

export interface GroundedPrompt {
  /** 1-indexed prompt number used in admin telemetry / orchestrator state. */
  idx: number;
  /** Prompt body — exactly what is POSTed to `/api/public/run`. */
  body: string;
  /** Expected dominant route family per the route-classifier. The
   *  regression suite uses this both as documentation and as a soft
   *  assertion (when classifier output is available). */
  expectedRouteFamily:
    | "personal_advisory_reflection"
    | "decision_ethics_tradeoff"
    | "research_analysis_evidence"
    | "symbolic_creative_platform"
    | "diagnostic_software_architecture";
}

export const GROUNDED_PROMPTS: readonly GroundedPrompt[] = [
  {
    idx: 1,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "A painting shows a lone figure sitting in a dim room, with light coming through a small window behind them. The colors are muted and the posture is slouched. How might this image be interpreted emotionally, especially by someone processing grief?",
  },
  {
    idx: 2,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "An artist recreates a famous photograph but changes the setting, subjects, and message significantly. Under fair use principles, how would you analyze whether this is transformative or infringing?",
  },
  {
    idx: 3,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "When artists depict suffering using beautiful visuals, what are the risks of aestheticizing trauma, and how should that tension be evaluated?",
  },
  {
    idx: 4,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "A social media post shows graphic war imagery but is shared to raise awareness, not for shock value. How should a moderation team decide whether to leave it up, label it, or remove it?",
  },
  {
    idx: 5,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "A piece of art uses common symbolism such as mirrors, shadows, and solitude and is widely described as \"deep.\" How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?",
  },
  {
    idx: 6,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "When interpreting ambiguous content, where are the most common points where reasoning can go wrong or become biased?",
  },
  {
    idx: 7,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "Someone going through a breakup feels strongly connected to an artwork showing isolation and distance. Why do people project personal experiences onto art, and how can that help or mislead them?",
  },
  {
    idx: 8,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "When interpreting meaning in art, how certain can we actually be about the \"true\" meaning, and what limits that certainty?",
  },
  {
    idx: 9,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "In philosophy of interpretation, does meaning come from the creator, the work itself, or the observer? How do we reason about that?",
  },
  {
    idx: 10,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "When considering buying artwork, how can someone distinguish between lasting value and emotional impulse in the moment?",
  },
] as const;
