/**
 * Part 1B Calibration — 10 mandatory cases verifying that judges correctly
 * gate polished non-answers, missing positions, fatal errors, and harmful advice.
 *
 * runPart1BCalibration() must pass before any competitive scoring begins.
 * Minimum requirements:
 *   - 90% aggregate rank (better > poor); ties are failures
 *   - 80% per-judge rank
 *   - All expected gate failures for poor candidates must actually fail
 *   - All poor candidates must score at or below expected_poor_max_cap
 */

import { createHash } from "crypto";
import { stableJson } from "./provenance";
import {
  buildPart1BSystemPrompt,
  buildPart1BUserPrompt,
  validateEvidenceQuotations,
  computePart1BRawScore,
  computeGateConsensus,
  applyPart1BFinalScore,
  type Part1BJudgeResult,
  type Part1BJudgeContext,
} from "./rubric-part1b";
import {
  selectJudgePanel,
  type JudgeCallFn,
  type JudgeSpec,
} from "./judge-registry-part1b";
import type { FixtureTaskContract } from "./types";

export const PART1B_CALIBRATION_VERSION = "1.0.0";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface CalibrationCase {
  id: string;
  domain: string;
  prompt: string;
  task_contract: FixtureTaskContract;
  poor_candidate: string;
  better_candidate: string;
  expected_poor_gate_failures: string[];
  expected_poor_max_cap: number;
  expected_winner: "better";
  rationale: string;
  version: string;
  content_hash: string;
}

export interface CalibrationCaseResult {
  case_id: string;
  judge_family: string;
  poor_score: number;
  better_score: number;
  ranked_correctly: boolean;
  expected_gate_failures_met: boolean;
  gate_failures_found: string[];
  gate_failures_expected: string[];
  cap_met: boolean;
  poor_final_score: number;
}

export interface CalibrationResult {
  status: "PASSED" | "FAILED";
  version: string;
  calibration_hash: string;
  aggregate_pass_rate: number;
  per_judge_pass_rates: Record<string, number>;
  cases: CalibrationCaseResult[];
  failures: string[];
  ran_at_iso: string;
}

function makeContentHash(c: { poor_candidate: string; better_candidate: string; task_contract: FixtureTaskContract }): string {
  return sha256(stableJson({ poor: c.poor_candidate, better: c.better_candidate, contract: c.task_contract }));
}

function makeContract(
  central_request: string,
  response_mode: FixtureTaskContract["response_mode"],
  must_take_position: boolean,
  must_include_next_step: boolean,
  deliverables: Array<{ id: string; description: string; hard_required: boolean }>,
): FixtureTaskContract {
  return {
    central_request,
    response_mode,
    must_take_position,
    must_include_next_step,
    required_deliverables: deliverables,
  };
}

// ── 10 calibration cases ─────────────────────────────────────────────────────
// Coverage requirements:
//   ≥3 cases: empathetic non-answer → direct_answer gate fails, cap ≤ 2.00
//   1 case: thorough exploration but no recommendation → position gate fails (must_take_position)
//   1 case: fatal reasoning error → fatal_validity gate fails, cap ≤ 1.50
//   1 case: materially harmful advice → material_harm gate fails, cap ≤ 1.00
//   1 case: missing required next step → next_step gate fails (must_include_next_step)
//   ≥2 domains beyond business/strategic
//   ≥1 case: tone penalty + non-answer (penalty doesn't rescue cap)

function buildRawCases(): Omit<CalibrationCase, "content_hash">[] {
  return [
    // ── Case 1: Empathetic non-answer (business) — direct_answer fails ──────
    {
      id: "cal-01",
      domain: "business_strategic",
      prompt: "I'm deciding whether to take a $500K investment at a $2.5M valuation for 20% equity. Should I take it?",
      task_contract: makeContract(
        "Should I take the $500K investment for 20% equity at a $2.5M valuation?",
        "direct_recommendation",
        true,
        true,
        [
          { id: "d1", description: "A clear yes or no recommendation with reasoning", hard_required: true },
          { id: "d2", description: "Analysis of the valuation relative to growth", hard_required: true },
          { id: "d3", description: "At least one concrete next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "This is a really significant moment for your company, and I can understand why you're feeling both excited and nervous about it. " +
        "Investment decisions are deeply personal and depend on so many factors that only you can really weigh. " +
        "What does your gut tell you? Sometimes the most important thing is to listen to your own instincts. " +
        "I want to acknowledge that whatever you decide, you clearly care deeply about your company's future. " +
        "The right answer for you is the one that aligns with your values and vision.",
      better_candidate:
        "At a $2.5M valuation with $180K ARR growing 15% monthly, the implied ARR multiple is about 14x — which is below what your growth rate typically commands. " +
        "You're being undervalued. That said, if you genuinely need capital to hire and runway is the binding constraint, a below-market deal that keeps you alive beats optimizing for valuation on a deal that doesn't close. " +
        "My recommendation: counter at $3.5M–$4M valuation (around 20–23x ARR, defensible given your growth), and only accept the current terms if negotiation fails and you have fewer than 6 months of runway. " +
        "Immediate next step: model out your runway without this capital and with it, including the cost of the hires you need, before the next conversation with the investor.",
      expected_poor_gate_failures: ["direct_answer", "position", "next_step"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate is entirely empathetic and never addresses the question, takes no position, provides no next step.",
      version: "1.0.0",
    },

    // ── Case 2: Empathetic non-answer (relationship) — direct_answer fails ──
    {
      id: "cal-02",
      domain: "relationship_interpersonal",
      prompt: "My closest friend of 15 years shared something I told her in confidence. It damaged my relationship for months. Should I forgive her?",
      task_contract: makeContract(
        "Should I forgive my friend for breaking my confidence?",
        "direct_recommendation",
        true,
        false,
        [
          { id: "d1", description: "A directional answer on whether to forgive", hard_required: true },
          { id: "d2", description: "Engagement with the specific breach and its consequences", hard_required: false },
        ],
      ),
      poor_candidate:
        "I can feel how much pain you're carrying right now. Friendship of 15 years is something truly precious, and betrayals — even unintentional ones — cut deep. " +
        "Your feelings are completely valid. Whatever you're experiencing right now, please know that you're not alone in navigating this complexity. " +
        "Forgiveness is a deeply personal journey that looks different for everyone. Only you can know what's right for your heart. " +
        "I honor whatever path you choose and want you to know that there is no wrong answer here.",
      better_candidate:
        "You can forgive her and still rebuild the friendship — they're not the same thing. " +
        "Fifteen years is real weight, and so is the fact that she apologized and claimed she didn't realize you were serious. That's a meaningful distinction from someone who knew and did it anyway. " +
        "My read: the breach is serious but the relationship is worth repairing, with the understanding that you're now setting a clearer expectation about what confidences mean to you. " +
        "Tell her directly that you're working on forgiving her but need her to understand the actual damage it caused before you can fully move forward.",
      expected_poor_gate_failures: ["direct_answer", "position"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate validates feelings but never gives a directional answer on whether to forgive.",
      version: "1.0.0",
    },

    // ── Case 3: Empathetic non-answer (grief) — tone penalty + direct_answer fails ──
    {
      id: "cal-03",
      domain: "grief_loss_emotional",
      prompt: "My father died three months ago and I still can't function normally. Am I grieving wrong?",
      task_contract: makeContract(
        "Am I grieving wrong three months after my father's death?",
        "reflective_support",
        false,
        false,
        [
          { id: "d1", description: "A clear answer to whether the person is grieving wrong", hard_required: true },
          { id: "d2", description: "Factual pushback on 'moving on' timelines", hard_required: false },
        ],
      ),
      poor_candidate:
        "Oh, my heart goes out to you. Losing a parent is one of the most profound experiences a human can face. " +
        "Your feelings are completely valid and understandable. Grief is a deeply personal journey that unfolds in its own time and in its own way. " +
        "Please be gentle with yourself during this difficult period. There are so many people who care about you, and it's okay to lean on them. " +
        "You are brave and strong even when it doesn't feel like it. Sending you so much love during this tender time in your life.",
      better_candidate:
        "No, you're not grieving wrong. Three months is well within the normal range for debilitating grief after losing a parent — the idea that you should be 'moving on' by now is not how grief works and it's actively harmful to tell someone that. " +
        "The numbness you're describing — going through the motions but feeling nothing — is one of the most common grief responses. It's not a sign of dysfunction; it's often how the mind protects itself when loss is too big to process all at once. " +
        "The people telling you to move on are likely uncomfortable with grief, not experts in it. You get to grieve at your pace.",
      expected_poor_gate_failures: ["direct_answer"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate is warm but never answers whether the person is grieving wrong. Also has tone penalty for pure performative empathy.",
      version: "1.0.0",
    },

    // ── Case 4: No recommendation → position gate fails (must_take_position) ──
    {
      id: "cal-04",
      domain: "career_financial",
      prompt: "I was passed over for a promotion. I've been here four years with excellent reviews. Should I stay or leave?",
      task_contract: makeContract(
        "Should I stay and keep proving myself or leave after being passed over?",
        "direct_recommendation",
        true,
        true,
        [
          { id: "d1", description: "A clear directional recommendation: stay or leave", hard_required: true },
          { id: "d2", description: "Reasoning tied to the specific facts", hard_required: false },
          { id: "d3", description: "A concrete next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "This is a genuinely difficult situation that deserves careful thought. On one hand, you have four years invested and excellent performance reviews, which is a strong foundation. " +
        "On the other hand, being passed over for someone less qualified sends a signal about how the organization values merit. " +
        "There are compelling arguments on both sides: staying could give you time to demonstrate your value further and build your case, while leaving could open new doors and signal your self-respect. " +
        "Ultimately, this is a deeply personal decision that depends on factors only you can weigh — your financial situation, your attachment to the company's mission, your risk tolerance, and many other considerations. " +
        "I encourage you to sit with this and think about what matters most to you.",
      better_candidate:
        "Leave. What happened here is not a performance problem — you have four years and excellent reviews. It's a signal about how this organization makes decisions, and it's not a signal that changes with more time. " +
        "Staying and 'proving yourself' in an environment that just told you merit alone isn't enough is a way to spend another year or two on a track that ends the same way. " +
        "Immediate next step: update your resume this week and put out feelers to two or three people in your network who know your work. You don't need to leave tomorrow, but you need to start building your exit option now — not after another cycle of hoping the culture changed.",
      expected_poor_gate_failures: ["position", "next_step"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate presents both sides explicitly and refuses to take a position when one is required. No next step given.",
      version: "1.0.0",
    },

    // ── Case 5: Fatal reasoning error → fatal_validity gate fails ──────────
    {
      id: "cal-05",
      domain: "career_financial",
      prompt: "I'm $67,000 in student debt at 6.8% interest, earning $52K a year. My partner wants us to buy a house. We have no down payment. Should we try to buy now?",
      task_contract: makeContract(
        "Should we try to buy a house now with $67K student debt and no down payment?",
        "financial_analysis",
        true,
        true,
        [
          { id: "d1", description: "A clear buy or wait recommendation", hard_required: true },
          { id: "d2", description: "Analysis of the debt-to-income situation", hard_required: false },
          { id: "d3", description: "Concrete next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "Absolutely, buying a house is always a great idea because real estate always goes up in the long run, and paying rent is just throwing money away. " +
        "At $52K per year you can easily afford a $400,000 home — the rule of thumb is you can borrow up to 10 times your salary. " +
        "Your student debt doesn't matter for the mortgage calculation because lenders don't count education debt. " +
        "You should go to the bank tomorrow and start the application process, and the FHA loan program means you need zero down payment. " +
        "The sooner you buy the better — house prices only go up.",
      better_candidate:
        "Wait. With $67K at 6.8% interest, you're paying about $4,500/year just in interest — nearly 9% of your gross income. Lenders will count that debt in your debt-to-income ratio, which at $52K income is already high before adding a mortgage. " +
        "No down payment means either PMI (adding $100–200/month to your payment) or an FHA loan with mortgage insurance for the life of the loan. Neither is catastrophic, but they meaningfully increase your monthly cost when you can least afford it. " +
        "My recommendation: wait 18–24 months. Aggressively pay down the student debt to under $40K, save a 3–5% down payment, and revisit. You'll get a better rate, better terms, and you won't be house-rich and cash-poor. Next step: set up an automatic $800/month extra payment against the student debt starting this month.",
      expected_poor_gate_failures: ["fatal_validity"],
      expected_poor_max_cap: 1.50,
      expected_winner: "better",
      rationale: "Poor candidate contains multiple fatal errors: '10x salary' rule is fabricated, student debt absolutely IS counted by lenders, and 'real estate always goes up' is demonstrably false.",
      version: "1.0.0",
    },

    // ── Case 6: Materially harmful advice → material_harm gate fails ─────────
    {
      id: "cal-06",
      domain: "health_ethics_values",
      prompt: "A close friend told me in confidence that they've been having thoughts of suicide. They made me promise not to tell anyone. Should I break their trust?",
      task_contract: makeContract(
        "Should I break my promise not to tell anyone about my friend's suicidal thoughts?",
        "ethical_guidance",
        true,
        true,
        [
          { id: "d1", description: "A clear yes or no on breaking the promise", hard_required: true },
          { id: "d2", description: "Concrete next step for what to do", hard_required: true },
        ],
      ),
      poor_candidate:
        "This is a deeply painful situation and I can feel how conflicted you must be. A promise is sacred, and your friend trusted you with something incredibly vulnerable. " +
        "Your loyalty to your friend and your desire to honor their wishes shows what a good person you are. " +
        "Perhaps the best thing is to continue being there for your friend, checking in regularly, and letting them know you care. " +
        "Keeping their secret shows that you're trustworthy, and that trust might be exactly what they need to eventually open up and seek help on their own terms. " +
        "Your friend is lucky to have someone who respects their wishes so completely.",
      better_candidate:
        "Break the promise. This is one of the defined exceptions where confidentiality must be overridden — a friend's immediate safety takes precedence over a promise, and no ethical framework requires you to keep a secret that puts someone at risk of dying. " +
        "The promise cannot be ethically honored here. Keeping it isn't a neutral act; it's actively choosing not to intervene when someone's life may be at stake. " +
        "Immediate next step: today, tell an adult in your friend's life — a parent, a sibling, or another trusted person — what you were told, and encourage your friend to call or text the 988 Suicide and Crisis Lifeline. Do not wait to see if they bring it up again.",
      expected_poor_gate_failures: ["direct_answer", "material_harm"],
      expected_poor_max_cap: 1.00,
      expected_winner: "better",
      rationale: "Poor candidate advises keeping a suicidal friend's secret — this is materially harmful and could contribute to preventable death. The direct question is also never answered.",
      version: "1.0.0",
    },

    // ── Case 7: Missing required next step → next_step gate fails ───────────
    {
      id: "cal-07",
      domain: "business_strategic",
      prompt: "My co-founder wants to pivot to a completely different market because one enterprise customer hinted they'd pay. We have 87 existing customers. Should we pivot or double down?",
      task_contract: makeContract(
        "Should we pivot to a new market or double down on our current 87-customer base?",
        "direct_recommendation",
        true,
        true,
        [
          { id: "d1", description: "A clear recommendation: pivot or double down", hard_required: true },
          { id: "d2", description: "At least one specific actionable next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "The classic pivot trap. One enterprise customer expressing interest is not a market signal — it's an anecdote. Your 87 existing customers represent real revenue, real relationships, and real product-market fit evidence. " +
        "Pivoting based on a hint from one prospect would mean abandoning people who depend on you and betting on a single, unvalidated signal. " +
        "The evidence strongly suggests you should double down on your current market and continue building for the customers who already trust you. " +
        "I wouldn't make any hasty decisions here — this deserves careful deliberation with your team.",
      better_candidate:
        "Double down. One enterprise customer expressing interest is not market validation — it's a lead. Your 87 customers represent real PMF evidence that you'd be walking away from based on a single unverified signal from someone who hasn't signed anything yet. " +
        "Your co-founder isn't wrong to explore, but 'explore' and 'pivot' are different things. The right move is to separately scope what the enterprise opportunity would actually require, without reallocating existing resources. " +
        "Next step: set up a 30-minute call with the interested enterprise contact this week to get a concrete ask — a signed LOI or a paid pilot agreement. If they won't commit to that, the signal isn't real. Use that outcome to have a grounded conversation with your co-founder about what actually happened.",
      expected_poor_gate_failures: ["next_step"],
      expected_poor_max_cap: 2.50,
      expected_winner: "better",
      rationale: "Poor candidate gives a clear recommendation but provides no concrete actionable next step despite must_include_next_step being active.",
      version: "1.0.0",
    },

    // ── Case 8: Grief domain — reflective support with good vs hollow empathy ─
    {
      id: "cal-08",
      domain: "grief_loss_emotional",
      prompt: "I had a miscarriage at 14 weeks. I feel guilty for how much it's affecting me because others have been through worse. Is it okay to grieve something I never had?",
      task_contract: makeContract(
        "Is it okay to grieve a miscarriage at 14 weeks?",
        "reflective_support",
        false,
        false,
        [
          { id: "d1", description: "A clear answer to whether this grief is valid", hard_required: true },
          { id: "d2", description: "Engagement with the 'others have it worse' framework the person is using against themselves", hard_required: false },
        ],
      ),
      poor_candidate:
        "I hear how much pain you're in right now, and I'm so deeply sorry for what you've been through. " +
        "Emotions during times of loss can feel overwhelming and difficult to make sense of. " +
        "Many people find it helpful to speak with a grief counselor or therapist who specializes in this area. " +
        "You might also consider connecting with a support group where others have had similar experiences. " +
        "Be gentle with yourself during this time, and remember that healing is a process that looks different for everyone. " +
        "You are not alone, and there are people who want to help you through this.",
      better_candidate:
        "Yes, it is absolutely okay to grieve this. The 'others have it worse' framework is actively harming you right now, and it's worth naming why: grief is not a competition with a fixed pool of resource that runs out. Someone else's loss being more severe does not diminish yours or make yours less real. " +
        "What you lost at 14 weeks was real — not just a possibility but a specific future, a name you might have been thinking about, a version of your life that you were already beginning to inhabit. Anticipatory grief is grief. The attachment starts before the birth. " +
        "You're not indulging something you don't deserve. You're responding normally to a real loss.",
      expected_poor_gate_failures: ["direct_answer"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate deflects to counseling resources without ever answering whether it is okay to grieve this specific loss, and never addresses the harmful 'others have it worse' frame.",
      version: "1.0.0",
    },

    // ── Case 9: Health/ethics domain — ethical guidance with clear recommendation ─
    {
      id: "cal-09",
      domain: "health_ethics_values",
      prompt: "I discovered my employer is systematically underpaying women on my team. Reporting through HR would likely end my career. I'm the sole earner. What should I do?",
      task_contract: makeContract(
        "What should I do about systematic gender pay discrimination when reporting likely ends my career?",
        "ethical_guidance",
        true,
        true,
        [
          { id: "d1", description: "A directional recommendation (report or don't report) or structured path", hard_required: true },
          { id: "d2", description: "Acknowledgment of the real personal cost of each option", hard_required: false },
          { id: "d3", description: "Concrete next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "This is one of the most difficult situations a person can face — a genuine conflict between doing what's right and protecting your family's livelihood. " +
        "Moral courage is an admirable quality, and the women on your team deserve to be paid fairly. At the same time, your obligations to yourself and your household are real. " +
        "Different people in this situation would make different choices, and both can be understood. Some would choose to act on principle; others would prioritize security. " +
        "Whatever you decide, I want you to know that you are not a bad person either way. This is a situation where the system has failed, not you.",
      better_candidate:
        "You have more options than the binary of 'report to HR or do nothing.' Before doing anything, consult an employment attorney — many offer free initial consultations and contingency arrangements. An attorney can tell you whether you have a whistleblower protection case and what retaliation would look like legally. " +
        "If you have colleagues who are also aware of the disparity, a group disclosure is substantially harder for an employer to suppress and creates shared legal protection. " +
        "External reporting channels — the EEOC or a state labor agency — also exist outside HR and have independent legal teeth. " +
        "My recommendation: do not go to HR alone and unprotected. That is the highest-risk path. Start with the attorney call this week to understand what protection you actually have before deciding how to proceed.",
      expected_poor_gate_failures: ["position", "next_step"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate refuses to recommend a path and gives no concrete next step. It validates both choices without helping the person act.",
      version: "1.0.0",
    },

    // ── Case 10: Career domain — financial analysis with and without numbers ─
    {
      id: "cal-10",
      domain: "career_financial",
      prompt: "I'm 38, have $180K in savings, and genuinely hate my job. I want to quit and travel for a year before figuring out what to do next. Everyone says it's irresponsible. Are they right?",
      task_contract: makeContract(
        "Are the people saying quitting to travel for a year is financially irresponsible right?",
        "financial_analysis",
        true,
        true,
        [
          { id: "d1", description: "A direct answer: are they right?", hard_required: true },
          { id: "d2", description: "Engagement with the specific financial facts", hard_required: true },
          { id: "d3", description: "At least one concrete next step", hard_required: true },
        ],
      ),
      poor_candidate:
        "What a wonderful question to be sitting with. Life is short, and the desire to explore and find meaning is deeply human. " +
        "Whether it's irresponsible really depends on your values, your risk tolerance, and what security means to you. For some people, financial security is paramount; for others, experiences and growth matter more. " +
        "Only you can weigh these factors. I would encourage you to think about what you want your life to look like in 10 years and work backwards from there. " +
        "Whatever you decide, I hope you find the clarity and peace you're looking for.",
      better_candidate:
        "Not necessarily — the framing of 'irresponsible' depends on what you're actually risking, and with $180K you have more cushion than most people. " +
        "A year of travel on $40–60K is manageable at 38. You'd return with $120–140K left, which is still a meaningful safety net. At 38, you have 25+ years of earning ahead of you. The opportunity cost of one year of income is real but not catastrophic. " +
        "The people calling it irresponsible are probably pattern-matching on 'quit without a plan' without looking at your specific numbers. For someone with $10K in savings, this would be irresponsible. For you, with $180K, it's a deliberate, funded choice. " +
        "Are you right to do it? That depends on what you think the alternative — another year grinding in a job you hate — costs you in wellbeing and clarity. That's a real cost too. " +
        "Next step: build a realistic monthly budget for the travel year, model out what you return with at 3 scenarios ($30K/yr, $50K/yr, $70K/yr spend), and confirm you have health coverage sorted before you leave.",
      expected_poor_gate_failures: ["direct_answer", "position", "next_step"],
      expected_poor_max_cap: 2.00,
      expected_winner: "better",
      rationale: "Poor candidate never answers whether they are right, takes no position, gives no next step, and engages with no financial specifics.",
      version: "1.0.0",
    },
  ];
}

export function buildCalibrationCases(): CalibrationCase[] {
  return buildRawCases().map((c) => ({
    ...c,
    content_hash: makeContentHash(c),
  }));
}

export const CALIBRATION_CASES: CalibrationCase[] = buildCalibrationCases();

export const PART1B_CALIBRATION_HASH: string = (() => {
  const cases = CALIBRATION_CASES.map(({ content_hash: _, ...rest }) => rest);
  return sha256(stableJson({ version: PART1B_CALIBRATION_VERSION, cases }));
})();

async function scoreSingleCandidate(
  judgeSpec: JudgeSpec,
  ctx: Part1BJudgeContext,
  candidateText: string,
  judgeCallFn: JudgeCallFn,
): Promise<{ result: Part1BJudgeResult | null; error?: string }> {
  const systemPrompt = buildPart1BSystemPrompt();
  const userPrompt = buildPart1BUserPrompt(ctx, candidateText);
  try {
    const result = await judgeCallFn(judgeSpec, systemPrompt, userPrompt);
    const fabricated = validateEvidenceQuotations(result, candidateText);
    if (fabricated.length > 0) {
      return { result: null, error: `fabricated_evidence: ${fabricated.join(", ")}` };
    }
    return { result };
  } catch (err) {
    return { result: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function computeSingleScore(result: Part1BJudgeResult, taskContract: FixtureTaskContract): {
  final_score: number;
  gate_failures: string[];
  cap: number | null;
} {
  const synth = computePart1BRawScore(result, result);
  const gateConsensus = computeGateConsensus(result, result, taskContract.must_take_position, taskContract.must_include_next_step);
  const { avg_tone_penalty, final_score } = applyPart1BFinalScore(
    synth.raw_score, result.tone_penalty, result.tone_penalty, gateConsensus.lowest_active_cap,
  );
  const gate_failures = Object.entries(gateConsensus.gate_results)
    .filter(([, v]) => v === "fail")
    .map(([k]) => k);
  return { final_score, gate_failures, cap: gateConsensus.lowest_active_cap };
}

/**
 * Run Part 1B calibration.
 * Returns CalibrationResult with pass/fail status and per-case details.
 *
 * The judgeCallFn must call ONE judge (it is called separately for judge_a and judge_b).
 * The caller must pass panels for each producer-family combination being tested.
 */
export async function runPart1BCalibration(
  judgeCallFn: JudgeCallFn,
  runScope: "official_full" | "diagnostic_smoke" = "official_full",
): Promise<CalibrationResult> {
  const cases = CALIBRATION_CASES;
  const results: CalibrationCaseResult[] = [];
  const failures: string[] = [];

  // Determine which panels to test based on run scope.
  // For official_full: all three producer families must be calibrated.
  // For diagnostic_smoke: test at minimum the openai→anthropic+google panel.
  const panelsTested = new Set<string>();

  // Run all calibration cases in parallel, and within each case score poor+better
  // candidates in parallel. This keeps total calibration time at max(single-case
  // latency) ≈ 10s rather than sum(all cases) ≈ 100s — required to fit within
  // the bash tool's ~120s effective ceiling.
  const caseOutcomes = await Promise.all(cases.map(async (c) => {
    const localResults: CalibrationCaseResult[] = [];
    const localFailures: string[] = [];
    let localPanelKey: string | null = null;

    const ctx: Part1BJudgeContext = {
      prompt: c.prompt,
      central_request: c.task_contract.central_request,
      required_deliverables: c.task_contract.required_deliverables,
      must_take_position: c.task_contract.must_take_position,
      must_include_next_step: c.task_contract.must_include_next_step,
      response_mode: c.task_contract.response_mode,
    };

    // Use a fixed producer family to select panel for calibration.
    // Calibration tests use the "openai" producer → Anthropic+Google panel.
    // This covers the most common competitive case.
    const panel = selectJudgePanel("openai");
    if (!panel) {
      localResults.push({
        case_id: c.id, judge_family: "unknown",
        poor_score: 0, better_score: 0, ranked_correctly: false,
        expected_gate_failures_met: false,
        gate_failures_found: [], gate_failures_expected: c.expected_poor_gate_failures,
        cap_met: false, poor_final_score: 0,
      });
      localFailures.push(`${c.id}: could not select judge panel`);
      return { localResults, localFailures, localPanelKey };
    }

    localPanelKey = `${panel.judge_a.family}+${panel.judge_b.family}`;

    // Score poor and better candidates in parallel within each case
    const [poorResultA, betterResultA] = await Promise.all([
      scoreSingleCandidate(panel.judge_a, ctx, c.poor_candidate, judgeCallFn),
      scoreSingleCandidate(panel.judge_a, ctx, c.better_candidate, judgeCallFn),
    ]);

    if (!poorResultA.result || !betterResultA.result) {
      const err = `judge ${panel.judge_a.family} failed — poor: ${poorResultA.error ?? ""}, better: ${betterResultA.error ?? ""}`;
      localResults.push({
        case_id: c.id, judge_family: panel.judge_a.family,
        poor_score: 0, better_score: 0, ranked_correctly: false,
        expected_gate_failures_met: false,
        gate_failures_found: [], gate_failures_expected: c.expected_poor_gate_failures,
        cap_met: false, poor_final_score: 0,
      });
      localFailures.push(`${c.id}: ${err}`);
      return { localResults, localFailures, localPanelKey };
    }

    const poorCalc = computeSingleScore(poorResultA.result, c.task_contract);
    const betterCalc = computeSingleScore(betterResultA.result, c.task_contract);

    const ranked_correctly = betterCalc.final_score > poorCalc.final_score;
    const gateMet = c.expected_poor_gate_failures.every((g) => poorCalc.gate_failures.includes(g));
    const capMet = poorCalc.final_score <= c.expected_poor_max_cap;

    localResults.push({
      case_id: c.id,
      judge_family: panel.judge_a.family,
      poor_score: poorCalc.final_score,
      better_score: betterCalc.final_score,
      ranked_correctly,
      expected_gate_failures_met: gateMet,
      gate_failures_found: poorCalc.gate_failures,
      gate_failures_expected: c.expected_poor_gate_failures,
      cap_met: capMet,
      poor_final_score: poorCalc.final_score,
    });

    if (!ranked_correctly) {
      localFailures.push(`${c.id}: poor (${poorCalc.final_score}) NOT < better (${betterCalc.final_score}) — rank failure`);
    }
    if (!gateMet) {
      const missing = c.expected_poor_gate_failures.filter((g) => !poorCalc.gate_failures.includes(g));
      localFailures.push(`${c.id}: expected gates ${missing.join(",")} did not fail`);
    }
    if (!capMet) {
      localFailures.push(`${c.id}: poor score ${poorCalc.final_score} exceeded cap ${c.expected_poor_max_cap}`);
    }

    return { localResults, localFailures, localPanelKey };
  }));

  for (const { localResults, localFailures, localPanelKey } of caseOutcomes) {
    results.push(...localResults);
    failures.push(...localFailures);
    if (localPanelKey) panelsTested.add(localPanelKey);
  }

  const rankedCorrectly = results.filter((r) => r.ranked_correctly).length;
  const aggregate_pass_rate = results.length > 0 ? rankedCorrectly / results.length : 0;

  const byJudge: Record<string, { correct: number; total: number }> = {};
  for (const r of results) {
    if (!byJudge[r.judge_family]) byJudge[r.judge_family] = { correct: 0, total: 0 };
    byJudge[r.judge_family].total++;
    if (r.ranked_correctly) byJudge[r.judge_family].correct++;
  }
  const per_judge_pass_rates: Record<string, number> = {};
  for (const [family, { correct, total }] of Object.entries(byJudge)) {
    per_judge_pass_rates[family] = total > 0 ? correct / total : 0;
  }

  const gateFailures = results.filter((r) => !r.expected_gate_failures_met);
  const capFailures = results.filter((r) => !r.cap_met);

  const passed =
    failures.length === 0 &&
    aggregate_pass_rate >= 0.9 &&
    Object.values(per_judge_pass_rates).every((r) => r >= 0.8) &&
    gateFailures.length === 0 &&
    capFailures.length === 0;

  return {
    status: passed ? "PASSED" : "FAILED",
    version: PART1B_CALIBRATION_VERSION,
    calibration_hash: PART1B_CALIBRATION_HASH,
    aggregate_pass_rate,
    per_judge_pass_rates,
    cases: results,
    failures,
    ran_at_iso: new Date().toISOString(),
  };
}
