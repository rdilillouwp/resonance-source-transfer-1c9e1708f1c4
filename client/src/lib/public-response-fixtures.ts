import type { PublicResponse } from "@shared/canonical-types";

/**
 * Fixture corpus consumed by the preview page (task #775) and the
 * leak-prevention contract test. Covers each of the three answerability
 * bands plus the named edge cases (missing fields, very long fields,
 * multiple challenge findings).
 *
 * NOTE: every string here is public-safe. Do not introduce internal
 * phase, layer, or governor terminology — the leak test will reject it.
 */
export interface PublicResponseFixture {
  id: string;
  title: string;
  category:
    | "band:strong"
    | "band:qualified"
    | "band:low"
    | "edge:missing"
    | "edge:long"
    | "edge:many-challenges"
    | "edge:disagreement"
    | "edge:embedded-signals";
  description: string;
  response: PublicResponse;
}

const LONG_PARAGRAPH = (
  "Stabilizing the next 72 hours is the win condition; choosing a new strategy " +
  "in the same window is not. Spend the time pulling a 13-week cash forecast " +
  "that assumes the lost revenue is permanently gone, freezing every " +
  "non-payroll discretionary outflow until that forecast is in, and having a " +
  "direct conversation with the departing client to learn whether this is a " +
  "pause, a reduction, or a permanent exit. The three have very different " +
  "downstream responses, and committing to one of them on day one — before " +
  "you know which it is — is the single most expensive mistake available to " +
  "you right now. Hold the layoff decision until the cash number is in front " +
  "of you on paper."
);

export const PUBLIC_RESPONSE_FIXTURES: PublicResponseFixture[] = [
  {
    id: "strong-basic",
    title: "Strong: focused factual answer",
    category: "band:strong",
    description: "Strongly-supported, short answer with one supporting bullet and a reversal trigger.",
    response: {
      answer:
        "A duck's quack does echo. The myth comes from the soft attack envelope of the sound, which makes the echo difficult to perceive in everyday environments.",
      confidencePosture: "strongly_supported",
      confidenceReason:
        "The acoustic measurement is a single, replicated lab result with no contradicting evidence on file.",
      whyImLeaningThisWay: [
        "University of Salford acoustic measurements (2003) confirmed the echo is present.",
        "The non-perception is explained by the sound's soft attack envelope, not by absence of echo.",
      ],
      whatWouldChangeThisAnswer: [
        "A peer-reviewed measurement that fails to reproduce the echo under controlled conditions.",
      ],
    },
  },
  {
    id: "qualified-business",
    title: "Qualified: business decision under uncertainty",
    category: "band:qualified",
    description: "Useful-but-conditional answer with weakness signals, challenge, and follow-up needs.",
    response: {
      answer:
        "Don't pick a strategy in the first 72 hours. Stabilize cash and information first; the strategic call belongs in week two.",
      confidencePosture: "useful_but_conditional",
      confidenceReason:
        "The sequencing holds across most small-services-business shapes, but the specific cuts depend on the cash number you haven't shared.",
      whyImLeaningThisWay: [
        "A 13-week cash forecast tells you weeks of payroll runway, which is the number that drives every other decision.",
        "Talking to the departing client today distinguishes a pause from a permanent exit; the response is different for each.",
        "Freezing discretionary spend buys optionality cheaply.",
      ],
      whatWeakensThisAnswer: [
        "I don't have your cash on hand or monthly burn — the layoff/no-layoff call is sensitive to both.",
        "If the lost client was already a renewal risk, the right play may be more aggressive than the one suggested here.",
      ],
      whatYouMayBeGettingWrong: [
        "The 72-hour window is for stabilization, not strategy. Treating it as a deadline to pick a new direction is the most common expensive mistake here.",
      ],
      whatWouldChangeThisAnswer: [
        "Cash on hand below four weeks of payroll would push the recommendation toward immediate, conservative cuts.",
        "A confirmed permanent exit (vs. a pause) would change the urgency of replacement-revenue conversations.",
      ],
      whatINeedFromYouNext: [
        "Current cash on hand and monthly burn.",
        "The lost client's stated reason for leaving.",
        "How much of your team is billable vs overhead.",
      ],
    },
  },
  {
    id: "low-honest-failure",
    title: "Honest failure: not enough signal",
    category: "band:low",
    description: "Held-back response — no answer, foregrounds missing inputs and next-best questions.",
    response: {
      confidencePosture: "not_enough_signal",
      confidenceReason:
        "The prompt names a goal but no constraints. Picking a direction here would be guessing dressed up as advice.",
      whatWouldChangeThisAnswer: [
        "A specific budget ceiling, deadline, or non-negotiable constraint.",
        "The decision the answer is meant to feed into.",
      ],
      whatINeedFromYouNext: [
        "What does success look like in one sentence?",
        "What's the hardest constraint — money, time, people, or politics?",
      ],
    },
  },
  {
    id: "edge-missing-fields",
    title: "Edge: posture-only response",
    category: "edge:missing",
    description: "Only the posture and reason are present; every other field is empty.",
    response: {
      confidencePosture: "useful_but_conditional",
      confidenceReason: "Single-sentence posture with no supporting blocks attached.",
    },
  },
  {
    id: "edge-very-long",
    title: "Edge: very long answer paragraph",
    category: "edge:long",
    description: "Stress-tests answer block height and wrapping.",
    response: {
      answer: LONG_PARAGRAPH,
      confidencePosture: "useful_but_conditional",
      confidenceReason: "Posture is moderate because the cash and client-status numbers are unknown.",
      whyImLeaningThisWay: [
        "Stabilization compounds: the forecast you produce in week one is the input to every week-two decision.",
      ],
      whatINeedFromYouNext: ["The cash number."],
    },
  },
  {
    id: "edge-disagreement",
    title: "Edge: internal disagreement surfaced",
    category: "edge:disagreement",
    description:
      "Two viable conclusions remained materially in tension; the internal-disagreement block surfaces with a clear decisive factor.",
    response: {
      answer:
        "Negotiate first; walking is the wrong default. Open a three-day window to renegotiate scope before declaring the engagement over.",
      confidencePosture: "useful_but_conditional",
      confidenceReason:
        "Both paths cleared validation. The renegotiate path wins on reversibility — it preserves the option to walk if the conversation goes nowhere.",
      whyImLeaningThisWay: [
        "Three days is short enough to bound the cost of trying.",
        "An attempted renegotiation creates the paper trail you'll want either way.",
      ],
      whatWeakensThisAnswer: [
        "If the relationship is already past repair, the three days are wasted runway.",
      ],
      disagreement: {
        pathA: {
          decision: "Renegotiate scope and price within three days.",
          reasoning:
            "Preserves the relationship and keeps the walk-away option open. Cheap to attempt; small downside if it fails.",
        },
        pathB: {
          decision: "Walk away from the engagement now.",
          reasoning:
            "Removes the distraction and frees the team to chase replacement revenue immediately.",
        },
        resolution:
          "Choose Path A because it is the more reversible move: a three-day renegotiation window can still collapse into Path B, but Path B cannot be unwalked once the client is told. The decisive factor is reversibility.",
        decisiveFactor: "reversibility",
      },
      whatWouldChangeThisAnswer: [
        "Evidence the client is already in conversation with a competitor would flip the call to Path B.",
      ],
      whatINeedFromYouNext: [
        "Whether the client has already signaled an alternative supplier.",
      ],
    },
  },
  {
    id: "edge-embedded-signals",
    title: "Edge: full embedded-signal surface",
    category: "edge:embedded-signals",
    description:
      "Qualified answer carrying every task-#965 embedded signal: decisive factor, scope boundary, evidence basis, reversibility, and a falsifiability record. Verifies they render inside their parent blocks without introducing new top-level sections.",
    response: {
      answer:
        "Negotiate the contract renewal at the current price first; do not walk yet. Walking now closes a door that hasn't actually shut.",
      confidencePosture: "useful_but_conditional",
      confidenceReason:
        "The sequencing holds across most renewal shapes, but the exact concession depends on the counterparty's stated reason for pushback.",
      decisiveFactor:
        "The renewal opportunity is still open and there is no replacement counterparty queued up.",
      scopeBoundary:
        "This applies to the current renewal cycle; it does not account for a parallel offer landing mid-negotiation.",
      evidenceBasis: ["verified_data", "assumptions"],
      reversibility: "costly_to_reverse",
      falsifiability: {
        condition:
          "the counterparty issues a formal termination notice instead of a counter-offer",
        timeframe: "the next 14 days",
        expectedImpact: "the negotiation path closes and the recommendation flips to exit-planning",
      },
      whyImLeaningThisWay: [
        "No competing bid is in hand yet; walking forfeits optionality cheaply gained.",
        "Pushback so far has been about price, not scope — that's a negotiable signal.",
      ],
      whatWeakensThisAnswer: [
        "If the relationship has already deteriorated outside the price conversation, the answer changes.",
      ],
      whatWouldChangeThisAnswer: [
        "A confirmed alternative counterparty offering equivalent terms.",
      ],
      whatINeedFromYouNext: [
        "The counterparty's stated reason for pushback in their own words.",
      ],
    },
  },
  {
    id: "edge-many-challenges",
    title: "Edge: multiple challenge findings",
    category: "edge:many-challenges",
    description: "Renders three independent challenge bullets in the dedicated block.",
    response: {
      answer:
        "The proposal hits the goal you stated, but two of its assumptions are doing more work than they look like they're doing.",
      confidencePosture: "useful_but_conditional",
      confidenceReason: "The mechanics are sound; the inputs are the part that wobbles.",
      whyImLeaningThisWay: [
        "The headline metric does move in the right direction under the stated assumptions.",
      ],
      whatYouMayBeGettingWrong: [
        "The growth rate you're projecting forward is from a single quarter — it isn't a trend yet.",
        "The assumed churn floor is lower than any cohort in your own data has actually held.",
        "You're treating two of the three customer segments as one — they don't behave the same.",
      ],
      whatWouldChangeThisAnswer: [
        "A second quarter of data showing the growth rate persists.",
        "A segmented churn breakdown by cohort.",
      ],
    },
  },
];
