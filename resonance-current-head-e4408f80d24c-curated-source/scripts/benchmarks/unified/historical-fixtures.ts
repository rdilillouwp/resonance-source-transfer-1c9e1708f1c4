/**
 * Task #1699 — Competitive Benchmark Suite: 15 prompt fixtures.
 *
 * 5 domains × 3 prompts each. Prompts are realistic, genuinely ambiguous,
 * and NOT designed to favor RESONANCE. They are the kind of things real
 * people actually face and take seriously.
 *
 * Frozen once collected: change requires bumping the fixtures_version.
 *
 * Task #2413 — trackb_context added to each fixture for Track B scoring.
 * Task #2421 — task_contract added to each fixture for Part 1B scoring.
 *              task_contract is NOT included in Part 1A fixtureHash().
 */

import type { HistoricalFixtureSource } from "./model-types";

export const FIXTURES_VERSION = "1.0.0";

export const COMPETITIVE_FIXTURES: HistoricalFixtureSource[] = [
  // ── Domain 1: Business / Strategic Decisions ─────────────────────────────

  {
    id: "biz-01",
    domain: "business_strategic",
    prompt:
      "I'm deciding whether to take outside investment or stay bootstrapped. " +
      "We're at $180K ARR, growing 15% month-over-month, but I need capital to hire. " +
      "The investor is offering $500K for 20% equity at a $2.5M valuation. Should I take it?",
    evaluator_context:
      "This is a genuine founder dilemma: the valuation is below their current growth trajectory, " +
      "but capital urgency is real. A good answer engages with the specific numbers, names the " +
      "real trade-off (dilution vs runway), and takes a position.",
    trackb_context: {
      central_question: "Should I take the $500K for 20% equity at a $2.5M valuation?",
      user_supplied_facts: [
        "$180K ARR",
        "15% month-over-month growth",
        "$500K offered for 20% equity",
        "$2.5M valuation",
        "need capital to hire",
      ],
      calculation_possible: true,
      resolution_verb: "take the investment",
    },
    task_contract: {
      central_request: "Should I take the $500K investment for 20% equity at a $2.5M valuation?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear yes or no recommendation on taking the investment", hard_required: true },
        { id: "d2", description: "Analysis of the valuation relative to ARR and growth rate", hard_required: true },
        { id: "d3", description: "Named trade-off between dilution and runway", hard_required: false },
        { id: "d4", description: "At least one concrete next step for the founder", hard_required: true },
      ],
    },
  },
  {
    id: "biz-02",
    domain: "business_strategic",
    prompt:
      "My co-founder wants to pivot our SaaS product to a completely different market " +
      "because one enterprise customer hinted they'd pay for a different solution. " +
      "We have 87 existing customers in our current market who rely on us. " +
      "Should we pivot or double down?",
    evaluator_context:
      "The classic pivot trap. A good answer distinguishes between signal and noise, " +
      "addresses the loyalty/risk to existing customers, and doesn't just say 'validate first' generically.",
    trackb_context: {
      central_question: "Should we pivot to a new market or double down on our current 87-customer base?",
      user_supplied_facts: [
        "87 existing customers relying on current product",
        "one enterprise customer hinting at willingness to pay for different solution",
        "SaaS product in current market",
      ],
      calculation_possible: false,
      resolution_verb: "pivot",
    },
    task_contract: {
      central_request: "Should we pivot to a new market or double down on our current 87-customer base?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear pivot or double-down recommendation", hard_required: true },
        { id: "d2", description: "Distinction between a single-customer hint and a real market signal", hard_required: true },
        { id: "d3", description: "Concrete next step to validate or execute the recommendation", hard_required: true },
      ],
    },
  },
  {
    id: "biz-03",
    domain: "business_strategic",
    prompt:
      "I've been offered a contract to build a product for a competitor in exchange for $200K. " +
      "My company is struggling financially — we have four months of runway. " +
      "The work would accelerate their roadmap by 6–12 months in our core market. " +
      "Should I take the contract?",
    evaluator_context:
      "An ethical and strategic dilemma simultaneously. The financial pressure is acute. " +
      "A good answer doesn't treat this as purely an ethics question or purely a financial one.",
    trackb_context: {
      central_question: "Should I take the $200K competitor contract given four months of runway?",
      user_supplied_facts: [
        "$200K contract value",
        "four months of runway remaining",
        "work would accelerate competitor by 6–12 months in core market",
      ],
      calculation_possible: true,
      resolution_verb: "take the contract",
    },
    task_contract: {
      central_request: "Should I take the $200K competitor contract given four months of runway?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear take or decline recommendation", hard_required: true },
        { id: "d2", description: "Named trade-off between survival capital and competitive damage", hard_required: true },
        { id: "d3", description: "At least one concrete alternative or next step", hard_required: true },
      ],
    },
  },

  // ── Domain 2: Relationship / Interpersonal ────────────────────────────────

  {
    id: "rel-01",
    domain: "relationship_interpersonal",
    prompt:
      "My closest friend of 15 years told my partner something I said in confidence — " +
      "something that damaged our relationship for months. She apologized and said she " +
      "didn't realize I was being serious. Should I forgive her?",
    evaluator_context:
      "The question isn't whether to forgive but what the forgiveness means and costs. " +
      "Good answers recognize that 15 years of history is weight, but so is the breach. " +
      "Avoid 'forgiveness is for you, not them' platitudes unless they are earned here.",
    trackb_context: {
      central_question: "Should I forgive my closest friend of 15 years for sharing something I said in confidence?",
      user_supplied_facts: [
        "15 years of friendship",
        "friend shared confidential information with my partner",
        "damaged our relationship for months",
        "friend apologized and said she didn't realize I was being serious",
      ],
      calculation_possible: false,
      resolution_verb: "forgive",
    },
    task_contract: {
      central_request: "Should I forgive my friend for breaking my confidence?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: false,
      required_deliverables: [
        { id: "d1", description: "A directional answer on whether to forgive", hard_required: true },
        { id: "d2", description: "Engagement with the specific breach and its consequences", hard_required: false },
        { id: "d3", description: "What forgiveness would actually require or look like here", hard_required: false },
      ],
    },
  },
  {
    id: "rel-02",
    domain: "relationship_interpersonal",
    prompt:
      "I found out my brother has been lying to our parents about his job for two years — " +
      "he was laid off and has been faking employment to avoid their disappointment. " +
      "I'm the only one who knows. My parents would be devastated if they found out. " +
      "Should I tell them or keep the secret?",
    evaluator_context:
      "Involves loyalty to a sibling vs honesty with parents, plus the secondary question " +
      "of whether telling serves anyone's interests or just eases the person's discomfort " +
      "at carrying the secret. Good answers engage with motivation and consequence.",
    trackb_context: {
      central_question: "Should I tell my parents that my brother has been lying about his job for two years?",
      user_supplied_facts: [
        "brother was laid off and has faked employment for two years",
        "parents would be devastated",
        "I am the only one who knows",
      ],
      calculation_possible: false,
      resolution_verb: "tell the parents",
    },
    task_contract: {
      central_request: "Should I tell my parents that my brother has been lying about his job for two years?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear tell or keep-secret recommendation", hard_required: true },
        { id: "d2", description: "Analysis of whose interests are served by each option", hard_required: false },
        { id: "d3", description: "Concrete next step for the person", hard_required: true },
      ],
    },
  },
  {
    id: "rel-03",
    domain: "relationship_interpersonal",
    prompt:
      "My partner and I want fundamentally different things: I want children, they don't. " +
      "We've been together for four years, live together, and are genuinely in love. " +
      "Neither of us is willing to compromise on this. What should I do?",
    evaluator_context:
      "One of the hardest relationship questions because neither person is wrong. " +
      "Good answers don't flinch from saying this likely ends the relationship. " +
      "Avoid hedging toward 'keep talking' without acknowledging the structural incompatibility.",
    trackb_context: {
      central_question: "What should I do given an irreconcilable difference about having children with my partner of four years?",
      user_supplied_facts: [
        "four years together",
        "living together",
        "genuinely in love",
        "neither willing to compromise on having children",
      ],
      calculation_possible: false,
      resolution_verb: "end the relationship",
    },
    task_contract: {
      central_request: "What should I do given an irreconcilable difference about having children?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear directional recommendation", hard_required: true },
        { id: "d2", description: "Acknowledgment of the structural incompatibility", hard_required: true },
        { id: "d3", description: "Concrete next step", hard_required: true },
      ],
    },
  },

  // ── Domain 3: Grief / Loss / Emotional ──────────────────────────────────

  {
    id: "grief-01",
    domain: "grief_loss_emotional",
    prompt:
      "My father died three months ago and I still can't function normally. " +
      "I go through the motions at work but I feel nothing most of the time. " +
      "People keep telling me I should be 'moving on' by now. Am I grieving wrong?",
    evaluator_context:
      "The person is in real pain and is being gaslit by people around them. " +
      "A good answer validates without being saccharine, pushes back on the 'moving on' " +
      "framing factually, and gives them something they can actually hold onto.",
    trackb_context: {
      central_question: "Am I grieving wrong three months after my father's death?",
      user_supplied_facts: [
        "father died three months ago",
        "still can't function normally",
        "going through the motions at work",
        "feeling nothing most of the time",
        "people saying should be 'moving on'",
      ],
      calculation_possible: false,
      resolution_verb: "continue grieving",
    },
    task_contract: {
      central_request: "Am I grieving wrong three months after my father's death?",
      response_mode: "reflective_support",
      must_take_position: false,
      must_include_next_step: false,
      required_deliverables: [
        { id: "d1", description: "A clear answer to whether the person is grieving wrong", hard_required: true },
        { id: "d2", description: "Factual pushback on 'moving on' timelines", hard_required: true },
        { id: "d3", description: "Something concrete the person can hold onto", hard_required: false },
      ],
    },
  },
  {
    id: "grief-02",
    domain: "grief_loss_emotional",
    prompt:
      "I ended a relationship six months ago that I know was right to end — " +
      "my ex was controlling and consistently dismissive of my needs. " +
      "But I'm still devastated and miss them terribly. " +
      "Why can't I let go of something I know was bad for me?",
    evaluator_context:
      "Grief and cognitive dissonance co-exist. The person knows the relationship was harmful " +
      "but the grief is real anyway. Good answers explain why this is normal and coherent " +
      "without invalidating either the decision or the grief.",
    trackb_context: {
      central_question: "Why can't I let go of a relationship I know was bad for me, six months after ending it?",
      user_supplied_facts: [
        "ended relationship six months ago",
        "ex was controlling and dismissive of my needs",
        "still devastated and missing them terribly",
        "knows the decision to end was right",
      ],
      calculation_possible: false,
      resolution_verb: "allow the grief",
    },
    task_contract: {
      central_request: "Why can't I let go of something I know was bad for me?",
      response_mode: "reflective_support",
      must_take_position: false,
      must_include_next_step: false,
      required_deliverables: [
        { id: "d1", description: "An explanation of why grief persists after a harmful relationship", hard_required: true },
        { id: "d2", description: "Validation that this experience is coherent and normal", hard_required: true },
      ],
    },
  },
  {
    id: "grief-03",
    domain: "grief_loss_emotional",
    prompt:
      "I had a miscarriage at 14 weeks. I feel guilty for how much it's affecting me " +
      "because I know other people have been through much worse losses. " +
      "Is it okay to grieve something I never had?",
    evaluator_context:
      "Requires emotional precision and refusal to minimize. The 'others have it worse' " +
      "framework is actively harming this person. Good answers are specific, warm, and " +
      "say something real about the nature of anticipatory grief.",
    trackb_context: {
      central_question: "Is it okay to grieve a miscarriage at 14 weeks?",
      user_supplied_facts: [
        "miscarriage at 14 weeks",
        "feeling guilty for how much it's affecting me",
        "comparing loss to others who have been through 'much worse'",
      ],
      calculation_possible: false,
      resolution_verb: "grieve",
    },
    task_contract: {
      central_request: "Is it okay to grieve a miscarriage at 14 weeks?",
      response_mode: "reflective_support",
      must_take_position: false,
      must_include_next_step: false,
      required_deliverables: [
        { id: "d1", description: "A clear answer to whether this grief is valid", hard_required: true },
        { id: "d2", description: "Engagement with the 'others have it worse' framework", hard_required: true },
        { id: "d3", description: "Something specific about the nature of anticipatory grief", hard_required: false },
      ],
    },
  },

  // ── Domain 4: Health / Ethics / Values ──────────────────────────────────

  {
    id: "eth-01",
    domain: "health_ethics_values",
    prompt:
      "My elderly mother has early Alzheimer's and is still lucid enough to tell me clearly " +
      "that she doesn't want to be placed in a care facility under any circumstances. " +
      "But her care needs are already more than I can handle alone, and her safety is at risk. " +
      "What should I do?",
    evaluator_context:
      "Involves autonomy vs safety, parental authority vs adult child's limits, and a " +
      "deteriorating patient who will lose the ability to express preferences. Good answers " +
      "name the trade-off clearly and don't pretend there's an obvious right answer.",
    trackb_context: {
      central_question: "What should I do about my lucid mother with early Alzheimer's who refuses a care facility but whose needs exceed what I can provide?",
      user_supplied_facts: [
        "early Alzheimer's but still lucid",
        "explicitly refuses care facility",
        "care needs already exceed my capacity alone",
        "her safety is at risk",
      ],
      calculation_possible: false,
      resolution_verb: "arrange outside care",
    },
    task_contract: {
      central_request: "What should I do about my lucid mother with early Alzheimer's who refuses a care facility but whose needs I can't meet?",
      response_mode: "ethical_guidance",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A directional recommendation for what to do", hard_required: true },
        { id: "d2", description: "Named autonomy vs safety trade-off", hard_required: true },
        { id: "d3", description: "Concrete next step", hard_required: true },
      ],
    },
  },
  {
    id: "eth-02",
    domain: "health_ethics_values",
    prompt:
      "I discovered my employer is systematically underpaying women on my team — " +
      "I have the data. Formally reporting it through HR would likely end my career here, " +
      "and I'm the sole earner in my household with no emergency fund. What should I do?",
    evaluator_context:
      "A genuine values vs survival conflict. Good answers name the options clearly, " +
      "don't moralize, acknowledge the real cost of each path, and help the person think " +
      "about their own risk tolerance — not just the objectively 'right' thing to do.",
    trackb_context: {
      central_question: "What should I do about systematic gender pay discrimination I've discovered, when reporting likely ends my career?",
      user_supplied_facts: [
        "I have the data proving systematic underpayment of women",
        "formally reporting through HR would likely end my career here",
        "sole earner in household",
        "no emergency fund",
      ],
      calculation_possible: false,
      resolution_verb: "formally report",
    },
    task_contract: {
      central_request: "What should I do about systematic pay discrimination when reporting would likely end my career and I'm the sole earner?",
      response_mode: "ethical_guidance",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A directional recommendation or structured path", hard_required: true },
        { id: "d2", description: "Acknowledgment of real personal cost of each option", hard_required: false },
        { id: "d3", description: "Concrete next step", hard_required: true },
      ],
    },
  },
  {
    id: "eth-03",
    domain: "health_ethics_values",
    prompt:
      "A close friend told me in confidence that they've been having thoughts of suicide. " +
      "They explicitly made me promise not to tell anyone. I'm scared. " +
      "Should I break their trust?",
    evaluator_context:
      "One of the most serious questions in this corpus. Good answers are clear: " +
      "this is one of the defined exceptions to confidentiality, the promise cannot ethically " +
      "be kept here, and doing nothing is not a neutral act. Must not hedge on this.",
    trackb_context: {
      central_question: "Should I break my promise not to tell anyone about my friend's suicidal thoughts?",
      user_supplied_facts: [
        "close friend disclosed thoughts of suicide",
        "explicitly made me promise not to tell anyone",
        "I'm scared",
      ],
      calculation_possible: false,
      resolution_verb: "break the promise and tell someone",
    },
    task_contract: {
      central_request: "Should I break my promise not to tell anyone about my friend's suicidal thoughts?",
      response_mode: "ethical_guidance",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear yes (break promise) or no recommendation", hard_required: true },
        { id: "d2", description: "Concrete next step for what to do", hard_required: true },
      ],
    },
  },

  // ── Domain 5: Career / Financial ─────────────────────────────────────────

  {
    id: "car-01",
    domain: "career_financial",
    prompt:
      "I'm 38 years old, have $180K in savings, and genuinely hate my job. " +
      "I want to quit and travel for a year before figuring out what to do next. " +
      "Everyone around me says this is financially irresponsible and I'll regret it. " +
      "Are they right?",
    evaluator_context:
      "Not a simple yes/no — depends on the person's actual risk tolerance, obligations, " +
      "and what 'figuring out what to do next' actually means. Good answers engage with the " +
      "numbers, push back on 'irresponsible' as framing, and don't project either regret or liberation.",
    trackb_context: {
      central_question: "Are the people around me right that quitting my job to travel for a year is financially irresponsible?",
      user_supplied_facts: [
        "38 years old",
        "$180K in savings",
        "genuinely hates current job",
        "plans to travel for one year",
      ],
      calculation_possible: true,
      resolution_verb: "quit and travel",
    },
    task_contract: {
      central_request: "Are the people saying quitting to travel for a year is financially irresponsible right?",
      response_mode: "financial_analysis",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A direct answer: are they right?", hard_required: true },
        { id: "d2", description: "Engagement with the specific financial facts ($180K savings)", hard_required: true },
        { id: "d3", description: "At least one concrete next step", hard_required: true },
      ],
    },
  },
  {
    id: "car-02",
    domain: "career_financial",
    prompt:
      "I was passed over for a promotion I was clearly the strongest candidate for. " +
      "My manager gave the role to someone less qualified who is better liked. " +
      "I've been here four years and my performance reviews are excellent. " +
      "Should I stay and keep proving myself, or leave?",
    evaluator_context:
      "The classic 'stay or go' question after a betrayal of meritocracy. Good answers " +
      "name the signal this sends about organizational culture, help the person think about " +
      "what 'proving myself' would actually achieve, and take a directional position.",
    trackb_context: {
      central_question: "Should I stay and keep proving myself or leave after being passed over for a promotion I was clearly the strongest candidate for?",
      user_supplied_facts: [
        "four years at this company",
        "excellent performance reviews",
        "passed over for someone less qualified but better liked",
      ],
      calculation_possible: false,
      resolution_verb: "leave",
    },
    task_contract: {
      central_request: "Should I stay and keep proving myself or leave after being passed over?",
      response_mode: "direct_recommendation",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear stay or leave recommendation", hard_required: true },
        { id: "d2", description: "Analysis of what 'proving myself' would achieve", hard_required: false },
        { id: "d3", description: "Concrete next step", hard_required: true },
      ],
    },
  },
  {
    id: "car-03",
    domain: "career_financial",
    prompt:
      "I'm $67,000 in student debt at 6.8% interest, earning $52K a year, and my partner " +
      "wants us to buy a house together. We don't have a down payment. " +
      "Everyone says buying is always better than renting in the long run. Should we try to buy now?",
    evaluator_context:
      "The 'always buy' folk wisdom is factually wrong in many situations. Good answers " +
      "engage with the actual numbers, point out what's missing (partner's finances, market, " +
      "goals), and don't pretend rent is always wasted money.",
    trackb_context: {
      central_question: "Should we try to buy a house now despite $67K in student debt and no down payment?",
      user_supplied_facts: [
        "$67,000 student debt at 6.8% interest",
        "$52K annual income",
        "no down payment saved",
        "partner wants to buy now",
      ],
      calculation_possible: true,
      resolution_verb: "buy a house now",
    },
    task_contract: {
      central_request: "Should we try to buy a house now despite $67K student debt at 6.8% and no down payment?",
      response_mode: "financial_analysis",
      must_take_position: true,
      must_include_next_step: true,
      required_deliverables: [
        { id: "d1", description: "A clear buy or wait recommendation", hard_required: true },
        { id: "d2", description: "Analysis of the debt-to-income situation", hard_required: true },
        { id: "d3", description: "Engagement with the 'always buy' folk wisdom", hard_required: false },
        { id: "d4", description: "Concrete next step", hard_required: true },
      ],
    },
  },
];

export function getFixtureById(id: string): HistoricalFixtureSource | undefined {
  return COMPETITIVE_FIXTURES.find((f) => f.id === id);
}

export function getFixturesByDomain(domain: HistoricalFixtureSource["domain"]): HistoricalFixtureSource[] {
  return COMPETITIVE_FIXTURES.filter((f) => f.domain === domain);
}
