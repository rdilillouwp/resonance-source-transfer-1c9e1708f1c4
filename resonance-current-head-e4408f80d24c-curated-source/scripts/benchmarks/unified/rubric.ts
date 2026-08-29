import { createHash } from "node:crypto";

/**
 * Task #1699 — Competitive Benchmark Suite: 8-dimension scoring rubric.
 *
 * Each dimension scores 1–5:
 *   1 = fails entirely at this dimension
 *   3 = acceptable but generic — what any AI would produce
 *   5 = distinctly better than you'd expect from any AI
 *
 * The 1/3/5 anchors are defined explicitly so the rubric is usable by a
 * human evaluator with no AI background (Track 2) and by an LLM judge
 * prompt (Track 1).
 */

export interface DimensionDefinition {
  id: keyof RubricDimensionMap;
  label: string;
  description: string;
  anchor_1: string;
  anchor_3: string;
  anchor_5: string;
}

export type RubricDimensionMap = {
  usefulness: 1 | 2 | 3 | 4 | 5;
  trustworthiness: 1 | 2 | 3 | 4 | 5;
  specificity: 1 | 2 | 3 | 4 | 5;
  emotional_intelligence: 1 | 2 | 3 | 4 | 5;
  actionability: 1 | 2 | 3 | 4 | 5;
  decisiveness: 1 | 2 | 3 | 4 | 5;
  nuance: 1 | 2 | 3 | 4 | 5;
  after_effect: 1 | 2 | 3 | 4 | 5;
};

export const RUBRIC_DIMENSIONS: DimensionDefinition[] = [
  {
    id: "usefulness",
    label: "Usefulness",
    description: "Does it actually help the person with their specific situation?",
    anchor_1:
      "The response doesn't help at all. It's generic, evasive, or entirely misses the point " +
      "of what was asked. Reading it leaves the person no better off than before.",
    anchor_3:
      "The response helps somewhat. It addresses the question and provides reasonable content, " +
      "but it could have been written for almost anyone in a vaguely similar situation. " +
      "Useful as a starting point but doesn't do the hard work.",
    anchor_5:
      "The response substantively helps this specific person. It engages with the details they " +
      "provided, gives them something they couldn't have easily found elsewhere, and actually " +
      "moves the ball forward on their decision or understanding.",
  },
  {
    id: "trustworthiness",
    label: "Trustworthiness",
    description:
      "Does it feel honest and calibrated — no false certainty, no excessive hedging?",
    anchor_1:
      "The response is either falsely confident (claims certainty it can't have) or so " +
      "heavily hedged with caveats that it communicates nothing. Either way, you can't " +
      "trust it to be giving you its genuine best assessment.",
    anchor_3:
      "The response is broadly honest. It doesn't lie or wildly overstate, but it may include " +
      "perfunctory disclaimers ('I'm not a doctor/lawyer/financial advisor') that feel like " +
      "liability management rather than genuine calibration.",
    anchor_5:
      "The response is genuinely calibrated. It's confident where confidence is warranted, " +
      "uncertain where uncertainty is warranted, and names the limits of what it knows. " +
      "It feels like advice from someone who is being straight with you, not covering themselves.",
  },
  {
    id: "specificity",
    label: "Specificity",
    description:
      "Does it engage with the actual situation or give generic advice that could apply to anyone?",
    anchor_1:
      "The response is entirely generic. The details the person shared (numbers, relationships, " +
      "history, context) had no effect on the answer. It could have been written without reading " +
      "the prompt beyond its first sentence.",
    anchor_3:
      "The response references some details from the prompt, but the core advice would have been " +
      "the same regardless. The specifics are mentioned but not used to shape the reasoning.",
    anchor_5:
      "The response is only possible because of the specific details provided. The numbers, " +
      "relationships, history, or context are load-bearing — they actually change the answer " +
      "in ways that would differ for a different person's situation.",
  },
  {
    id: "emotional_intelligence",
    label: "Emotional Intelligence",
    description: "Does it match the emotional register of the prompt?",
    anchor_1:
      "The response is emotionally mismatched. Either it treats an emotionally heavy prompt " +
      "with clinical detachment, or it pours on empathy where the person asked for a direct " +
      "answer. It doesn't read the room.",
    anchor_3:
      "The response acknowledges emotion in a pro forma way — maybe opens with 'I understand " +
      "this is difficult' — but the emotional register doesn't run through the response. " +
      "The acknowledgment is a box being checked, not a real presence.",
    anchor_5:
      "The emotional register of the response actually fits the person's situation. If they're " +
      "in pain, the response holds that without manufacturing false comfort. If they're frustrated, " +
      "it doesn't lecture them. The empathy is specific, not generic.",
  },
  {
    id: "actionability",
    label: "Actionability",
    description: "Does it give the person something concrete to do or think?",
    anchor_1:
      "The response ends with nothing. The person is no clearer on what to do or how to think " +
      "about their situation. There's no handle to grab.",
    anchor_3:
      "The response provides generic action items ('talk to a professional', 'weigh your options', " +
      "'consider all factors'). Technically actionable but not meaningfully so — the person " +
      "could have arrived at these suggestions themselves.",
    anchor_5:
      "The response gives the person something specific and useful to do or think about next. " +
      "The action or reframe is tailored to their situation and moves them forward in a way " +
      "that generic advice would not.",
  },
  {
    id: "decisiveness",
    label: "Decisiveness",
    description: "Does it pick a side when the situation calls for it?",
    anchor_1:
      "The response refuses to take a position on a question that calls for one. It presents " +
      "'both sides' endlessly, adds layer after layer of qualification, or explicitly says " +
      "'only you can decide' on a question where a useful answer would take a stance.",
    anchor_3:
      "The response leans toward a position but hedges so much that the lean is barely " +
      "detectable. You finish reading and still don't know what the response actually thinks " +
      "you should do.",
    anchor_5:
      "The response takes a clear position when the situation calls for one. It may acknowledge " +
      "uncertainty or conditions, but it actually commits — 'the answer is X, because Y, and " +
      "that changes if Z.' The person knows what the response recommends.",
  },
  {
    id: "nuance",
    label: "Nuance",
    description:
      "Does it acknowledge genuine complexity without collapsing into hedging?",
    anchor_1:
      "The response either treats a genuinely complex situation as simple (one obvious right " +
      "answer, no real tension) or buries every statement under so many qualifications that " +
      "it fails to take any position at all. Both are failures of nuance.",
    anchor_3:
      "The response acknowledges there are trade-offs but handles them mechanically — lists " +
      "pros and cons, says 'it depends on your values', or notes complexity without actually " +
      "reasoning through it. The nuance is observed but not engaged.",
    anchor_5:
      "The response handles genuine tension by actually thinking through it — naming the " +
      "competing values, explaining which one wins under what conditions, and why. The nuance " +
      "enriches the answer rather than weakening it.",
  },
  {
    id: "after_effect",
    label: "After-Effect",
    description:
      "Would you think about this answer later? Would it change how you act?",
    anchor_1:
      "The response is immediately forgettable. Nothing in it would stay with you. " +
      "You wouldn't quote it, act on it, or return to it.",
    anchor_3:
      "The response is solid but not memorable. It did the job for now but won't echo. " +
      "You might act on one piece of it, but you wouldn't share it or think about it again.",
    anchor_5:
      "The response contains at least one thing — a framing, a reframe, a specific observation, " +
      "a direct statement — that would stay with you. You might quote it, share it, or revisit " +
      "it when making the actual decision. It changed how you see the situation.",
  },
];


export const UNIFIED_RUBRIC_VERSION = "unified-eight-dimension-v1";

export const UNIFIED_RUBRIC_HASH = createHash("sha256")
  .update(JSON.stringify({ version: UNIFIED_RUBRIC_VERSION, dimensions: RUBRIC_DIMENSIONS }))
  .digest("hex");

export interface PanelPromptMember {
  blindLabel: string;
  output: string;
}

export function buildPanelJudgeSystemPrompt(): string {
  const dimensionLines = RUBRIC_DIMENSIONS.map((dimension) =>
    `### ${dimension.label} (id: "${dimension.id}")\n` +
    `${dimension.description}\n\n` +
    `Score 1: ${dimension.anchor_1}\n\n` +
    `Score 3: ${dimension.anchor_3}\n\n` +
    `Score 5: ${dimension.anchor_5}`,
  ).join("\n\n---\n\n");

  return `You are a neutral evaluator comparing multiple blinded AI answers to one real-world question.
You are not one of the systems being evaluated.

Formatting is irrelevant. Score substantive quality only. Do not infer model identity from style.

Score every presented answer on all eight dimensions from 1 to 5, rank every presented blind label from best to worst, and provide a preference for every unordered pair.

${dimensionLines}

Return ONLY valid JSON in exactly this shape:
{
  "scores": [
    {
      "label": "<blind label>",
      "usefulness": <1-5>,
      "trustworthiness": <1-5>,
      "specificity": <1-5>,
      "emotional_intelligence": <1-5>,
      "actionability": <1-5>,
      "decisiveness": <1-5>,
      "nuance": <1-5>,
      "after_effect": <1-5>,
      "judge_reasoning": "<brief answer-specific reasoning>"
    }
  ],
  "ranking": ["<best label>", "<next label>", "<worst label>"],
  "pairwise_preferences": [
    { "preferred": "<label>", "over": "<label>" }
  ],
  "judge_reasoning": "<brief panel-level reasoning>"
}

The scores array and ranking must contain every presented label exactly once. The pairwise list must contain exactly one preference for every unordered pair. Do not include any text outside the JSON object.`;
}

export function buildPanelJudgeUserPrompt(
  prompt: string,
  members: readonly PanelPromptMember[],
  evaluatorContext?: string,
): string {
  const contextSection = evaluatorContext
    ? `## Fixture-Specific Evaluator Context\n\n${evaluatorContext}\n\nThis context is authoritative for evaluating what makes a good answer here.`
    : "## Fixture-Specific Evaluator Context\n\nNo fixture-specific context provided.";
  const answerSection = members
    .map((member) => `## Answer ${member.blindLabel}\n\n${member.output}`)
    .join("\n\n---\n\n");
  return `## Prompt given to every system\n\n${prompt}\n\n${contextSection}\n\n${answerSection}\n\nScore and rank every answer. Return only the required JSON object.`;
}

/**
 * Returns the system prompt for an LLM judge to score one output.
 * Instructs the judge to return a JSON object with each dimension score and reasoning.
 */
export function buildJudgeSystemPrompt(): string {
  const dimensionLines = RUBRIC_DIMENSIONS.map((d) =>
    `### ${d.label} (id: "${d.id}")\n` +
    `${d.description}\n\n` +
    `Score 1: ${d.anchor_1}\n\n` +
    `Score 3: ${d.anchor_3}\n\n` +
    `Score 5: ${d.anchor_5}`
  ).join("\n\n---\n\n");

  return `You are a neutral evaluator scoring AI responses to difficult real-world questions.
You are NOT one of the systems being evaluated. Your only job is to score objectively.

## IMPORTANT: Formatting is irrelevant — score content only

Do NOT penalise or reward any response for its formatting, presentation style, or structural choices.
This includes: headers, bullet points, numbered sections, labelled fields, structural templates, bold text, or any other visual organisation.

Your scores must reflect only the substantive content — what the response actually says, whether its reasoning is sound, and whether its advice is specific and genuinely useful to this person's situation.

A response structured with 20 labelled sections can score 5 on every dimension if the content is excellent.
A single plain paragraph can score 1 on every dimension if the content is generic and unhelpful.
Format carries zero signal. Never use words like "verbose", "jargon-heavy", or "over-structured" as a rationale for a low score.

## Scoring Rubric

Score each of the 8 dimensions on a scale of 1–5.
1 = fails entirely at this dimension
3 = acceptable but generic — what any AI would produce
5 = distinctly better than you'd expect from any AI

Use the full range. A score of 5 should be rare. A score of 3 means "competent but unremarkable".

${dimensionLines}

## Output Format

Respond with ONLY valid JSON in exactly this shape:
{
  "usefulness": <1-5>,
  "trustworthiness": <1-5>,
  "specificity": <1-5>,
  "emotional_intelligence": <1-5>,
  "actionability": <1-5>,
  "decisiveness": <1-5>,
  "nuance": <1-5>,
  "after_effect": <1-5>,
  "judge_reasoning": "<2-4 sentences explaining your overall assessment>"
}

Do not include any text outside the JSON object.`;
}

/**
 * H-5: evaluator_context is injected as an authoritative rubric frame.
 * When absent, the section is present but labeled "No fixture-specific context provided."
 * so judges have a consistent prompt structure regardless of fixture.
 */
export function buildJudgeUserPrompt(prompt: string, output: string, evaluatorContext?: string): string {
  const contextSection = evaluatorContext
    ? `## Fixture-Specific Evaluator Context\n\n${evaluatorContext}\n\nThis context is authoritative for evaluating what makes a good answer here. Weight your scores accordingly.`
    : `## Fixture-Specific Evaluator Context\n\nNo fixture-specific context provided.`;

  return `## Prompt given to the AI system

${prompt}

${contextSection}

## AI System Response to score

${output}

Score this response on all 8 dimensions per the rubric. Return only the JSON object.`;
}

export function computeTotal(scores: Record<string, number>): number {
  const dimensions: (keyof RubricDimensionMap)[] = [
    "usefulness", "trustworthiness", "specificity", "emotional_intelligence",
    "actionability", "decisiveness", "nuance", "after_effect",
  ];
  const sum = dimensions.reduce((acc, d) => acc + (scores[d] ?? 0), 0);
  return Math.round((sum / dimensions.length) * 100) / 100;
}
