/**
 * Shared fixture: labeled prompts used by the regression suite and live
 * production validation harness. Keeping bodies in `shared/` ensures the two
 * consumers cannot drift on the prompt set.
 *
 * History:
 *   Task #1227 — original 10 interpretive / advisory / philosophical prompts
 *   Task #1772 — expanded by 25 prompts covering consumer decisions,
 *                health/neuroscience research, music/album analysis,
 *                estate/bereavement, business tradeoffs, and software
 *                architecture diagnostics so all 5 route families have
 *                broad domain coverage and regressions are caught early.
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
  // ─────────────────────────────────────────────────────────────────────────
  // Original 10 prompts (Task #1227)
  // ─────────────────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1772 expansion — personal_advisory_reflection (prompts 11–17)
  // Domains: career, estate/bereavement, consumer electronics, relationships,
  //          personal health, relocation, consumer appliances.
  // ─────────────────────────────────────────────────────────────────────────
  {
    idx: 11,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "My career has been entirely about hands-on technical work, and I've just been offered a promotion into a management role. I'm personally excited about the salary increase, but I'm worried I'll lose what I love about my job. I need advice on how to make the right call for my life.",
  },
  {
    idx: 12,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "My father passed away two months ago and I'm now responsible for settling his estate. There are financial decisions I need to make about the house and his accounts, but I'm still deep in grief and can't think clearly. Should I push through and resolve things now, or wait until I'm in a better place emotionally?",
  },
  {
    idx: 13,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "I'm trying to decide between buying an iPhone 15 and a Samsung Galaxy S24 for everyday personal use. I mainly use my phone for photos, navigation, and messaging. Which one should I get, and what are the main things I should weigh?",
  },
  {
    idx: 14,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "My partner and I have been together for four years and they've asked me to move in with them. I care about them deeply but I value my independence and I'm worried about what happens to our relationship if it doesn't work out. How do I think through this decision?",
  },
  {
    idx: 15,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "I've been told by my doctor that I need to lose weight for my health, but I've tried multiple times and always fall off after a few weeks. I'm not sure if I should try a structured program, hire a personal trainer, or just try to change my habits gradually on my own. What approach actually makes sense for me?",
  },
  {
    idx: 16,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "My life is rooted in this city — my family is nearby, my friendships are here, and my daily routines are grounded here. I recently got a remote job and could move anywhere, and I'm personally drawn to a smaller, quieter city. But I'd be walking away from everything that grounds me. I need advice on whether this is the right move for my situation.",
  },
  {
    idx: 17,
    expectedRouteFamily: "personal_advisory_reflection",
    body:
      "My washing machine stopped working and I need to replace it. Which appliance should I buy — a top-loader or a front-loader? I have a small laundry space and do about five loads per week.",
  },

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1772 expansion — decision_ethics_tradeoff (prompts 18–22)
  // Domains: business tradeoffs, layoff ethics, environmental vs economic,
  //          data privacy ethics, algorithmic hiring bias.
  // ─────────────────────────────────────────────────────────────────────────
  {
    idx: 18,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "Our startup is deciding whether to build our own data pipeline from scratch or license an existing enterprise solution. We have limited engineering bandwidth and 8 months of runway. What are the key tradeoffs we should evaluate, and how should we weigh them given our constraints?",
  },
  {
    idx: 19,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "A tech company needs to cut costs and is considering laying off 15% of its workforce to extend runway by 18 months. Leadership is debating whether it is ethically justified to prioritize the company's survival over the employees who will be affected. How should this decision be evaluated?",
  },
  {
    idx: 20,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "A manufacturing firm can reduce costs significantly by relocating its production to a region with weaker environmental regulations. The decision would benefit shareholders and save jobs domestically, but would increase the company's overall carbon footprint. How should decision-makers weigh these competing obligations?",
  },
  {
    idx: 21,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "Our product team must decide whether to implement behavioral tracking to improve personalization. The business benefit is real, but users have not explicitly consented to this level of data collection, and there is a genuine fairness question about who bears the privacy cost. How should we evaluate the ethics of this decision?",
  },
  {
    idx: 22,
    expectedRouteFamily: "decision_ethics_tradeoff",
    body:
      "Our company is evaluating whether to use an automated candidate ranking system that would reduce recruiter workload but systematically scores down applicants from less prestigious universities in ways that cannot be fully explained. Is it ethically justifiable to rely on a system with known fairness gaps, even with human reviewers in place? How should this ethical decision be made?",
  },

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1772 expansion — research_analysis_evidence (prompts 23–28)
  // Domains: gut microbiome, climate science, sleep/melatonin, exercise and
  //          mental health, economic inequality, vaccine efficacy.
  // ─────────────────────────────────────────────────────────────────────────
  {
    idx: 23,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "What does the current scientific literature say about the relationship between gut microbiome composition and mental health? I'm interested in the evidence linking gut bacteria to mood regulation and anxiety disorders, and how strong that evidence actually is.",
  },
  {
    idx: 24,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "How do climate scientists assess the relative contributions of human activity versus natural variation to observed global temperature increases over the past century? What does the current consensus look like and what are the remaining areas of legitimate scientific uncertainty?",
  },
  {
    idx: 25,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "What does the research say about melatonin supplementation for sleep disorders? I want to understand the evidence on dosing, timing, efficacy for different sleep conditions, and any known risks from long-term use.",
  },
  {
    idx: 26,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "What does the research on exercise and mental health actually show? I'm interested in the neuroscientific mechanisms behind exercise's effects on depression and anxiety, and how robust the evidence base is compared to pharmacological treatments.",
  },
  {
    idx: 27,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "How do economists measure and analyze income inequality, and what does the empirical research say about the causal relationship between rising inequality and outcomes like social mobility, health, and political polarization?",
  },
  {
    idx: 28,
    expectedRouteFamily: "research_analysis_evidence",
    body:
      "What does the epidemiological evidence say about mRNA vaccine efficacy and safety profiles across different age groups? How do researchers evaluate real-world effectiveness data compared to clinical trial results, and what methodological limitations apply?",
  },

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1772 expansion — symbolic_creative_platform (prompts 29–32)
  // Domains: album symbolism, literary themes, film symbolism, poetry.
  // ─────────────────────────────────────────────────────────────────────────
  {
    idx: 29,
    expectedRouteFamily: "symbolic_creative_platform",
    body:
      "What does Pink Floyd's 'The Dark Side of the Moon' symbolize about the human experience, and how do the recurring musical motifs, the heartbeat, clocks, and prism imagery reinforce the album's central themes about madness, time, and mortality?",
  },
  {
    idx: 30,
    expectedRouteFamily: "symbolic_creative_platform",
    body:
      "In Cormac McCarthy's novel 'The Road,' the fire that the father keeps talking about is clearly symbolic. What does it represent in the context of the novel's themes, and how does McCarthy use that symbol to give meaning to the father-son relationship?",
  },
  {
    idx: 31,
    expectedRouteFamily: "symbolic_creative_platform",
    body:
      "In Stanley Kubrick's '2001: A Space Odyssey,' what does the black monolith symbolize, and how does Kubrick use its appearances throughout the film to reinforce the central themes about human evolution, consciousness, and the unknown?",
  },
  {
    idx: 32,
    expectedRouteFamily: "symbolic_creative_platform",
    body:
      "In T.S. Eliot's 'The Waste Land,' what does the recurring imagery of water — both its presence and its absence — symbolize, and how does that symbolism function across the poem's five sections to develop its themes of spiritual aridity and renewal?",
  },

  // ─────────────────────────────────────────────────────────────────────────
  // Task #1772 expansion — diagnostic_software_architecture (prompts 33–35)
  // Domains: database performance, distributed system latency, memory leaks.
  // ─────────────────────────────────────────────────────────────────────────
  {
    idx: 33,
    expectedRouteFamily: "diagnostic_software_architecture",
    body:
      "Our PostgreSQL database is running slow queries at peak load. Execution plans show sequential scans on a 50-million-row orders table even though we have indexes. Query times have jumped from 20ms to 4 seconds since last week's data migration. How should we diagnose and resolve this performance regression?",
  },
  {
    idx: 34,
    expectedRouteFamily: "diagnostic_software_architecture",
    body:
      "We have a microservices setup where our API gateway is showing P99 latency spikes of 8 seconds every few minutes, but individual service health checks look normal. The spikes correlate loosely with traffic bursts but not perfectly. What are the most likely architectural causes and how should we systematically debug this?",
  },
  {
    idx: 35,
    expectedRouteFamily: "diagnostic_software_architecture",
    body:
      "Our Node.js backend service memory usage grows from 200MB to 2GB over 6 hours before it crashes. We've added heap snapshots and can see retained objects accumulating but the allocation traces point to third-party library code. What's the right approach for diagnosing and fixing this memory leak?",
  },
] as const;
