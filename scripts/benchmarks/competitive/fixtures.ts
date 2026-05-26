/**
 * Task #1699 — Competitive Benchmark Suite: 15 prompt fixtures.
 *
 * 5 domains × 3 prompts each. Prompts are realistic, genuinely ambiguous,
 * and NOT designed to favor RESONANCE. They are the kind of things real
 * people actually face and take seriously.
 *
 * Frozen once collected: change requires bumping the fixtures_version.
 */

import type { CompetitiveFixture } from "./types";

export const FIXTURES_VERSION = "1.0.0";

export const COMPETITIVE_FIXTURES: CompetitiveFixture[] = [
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
  },
];

export function getFixtureById(id: string): CompetitiveFixture | undefined {
  return COMPETITIVE_FIXTURES.find((f) => f.id === id);
}

export function getFixturesByDomain(domain: CompetitiveFixture["domain"]): CompetitiveFixture[] {
  return COMPETITIVE_FIXTURES.filter((f) => f.domain === domain);
}
