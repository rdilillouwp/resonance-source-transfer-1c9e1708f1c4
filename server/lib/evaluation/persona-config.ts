export interface Persona {
  id: string;
  name: string;
  role: "user" | "admin_buyer";
  profile: string;
  question: string;
  pricingContext: string;
  evaluationAngle: string;
}

export const PRICING_TIERS = [
  { label: "Starter", monthly: 2, annual: 29 },
  { label: "Pro", monthly: 5, annual: 79 },
  { label: "Business", monthly: 10, annual: 199 },
];

export const PRICING_TIER_DESCRIPTION = `
The system is offered at three pricing tiers:
- Starter: $2/month or $29/year
- Pro: $5/month or $79/year  
- Business: $10/month or $199/year
`;

export const EVALUATION_DIMENSIONS = [
  "First impression on reading the output",
  "Depth and specificity of analysis",
  "Clarity and readability",
  "Practical usefulness for your specific situation",
  "Whether it addressed what you actually needed",
  "Compared to what you expected from an AI",
  "Whether the structure helped or hindered comprehension",
  "Trust in the reasoning and conclusions",
  "In-character pricing reaction to the $2/$29, $5/$79, $10/$199 tiers",
  "Likelihood of recommending it to someone like you",
];

export const PERSONAS: Persona[] = [
  {
    id: "user_01",
    name: "Maya, 34, freelance graphic designer",
    role: "user",
    profile: "Freelance graphic designer in LA. Perpetually overbooked, juggling 6 clients at once. Practical and skeptical of AI promises — she's been burned by tools that overpromise. Uses AI for administrative tasks but not creative work. Short on time, high on standards.",
    question: "I have three clients all demanding revisions at the same time this week, one is a nightmare to work with, and I'm about to miss a deadline for a fourth client who pays the most. How do I prioritize this without losing anyone?",
    pricingContext: "Freelancer with variable income. Has tried several subscription tools and cancels most within 2 months.",
    evaluationAngle: "Does it understand the real tradeoff — the nightmare client vs. the highest-paying one? Does it give actionable sequencing or generic productivity advice?",
  },
  {
    id: "user_02",
    name: "Darius, 28, software engineer",
    role: "user",
    profile: "Backend engineer at a mid-size fintech company. Technically sharp, intellectually impatient. Tests AI systems for reasoning quality before trusting them. Reads LessWrong occasionally. Thinks most AI products are overhyped wrappers.",
    question: "What are the actual risks of using feature flags for database schema migrations in a high-traffic production system, and is it worth doing?",
    pricingContext: "Pays for Cursor, Perplexity Pro, and one other AI tool. Will pay more only if quality is clearly differentiated.",
    evaluationAngle: "Does it identify real failure modes specific to schema migrations — not just generic 'be careful' advice? Does it give a defensible answer on whether it's worth it?",
  },
  {
    id: "user_03",
    name: "Camille, 52, divorce attorney",
    role: "user",
    profile: "Partner at a mid-size law firm. Analytical, precise, allergic to vagueness. Uses AI cautiously — primarily for research and document drafting. Doesn't trust AI for legal judgment. Reads everything skeptically and catches errors.",
    question: "My client wants to try collaborative divorce to avoid litigation, but her husband's lawyer is aggressive and she's emotionally vulnerable. Is this approach realistically viable or am I setting her up for failure?",
    pricingContext: "Buys professional tools on ROI. Would expense it if it saved her 2+ hours per week.",
    evaluationAngle: "Does it identify the asymmetry problem between a collaborative-seeking client and an aggressive opposing counsel? Does it give a realistic risk assessment rather than a balanced both-sides answer?",
  },
  {
    id: "user_04",
    name: "Priya, 41, VP of Marketing at a SaaS company",
    role: "user",
    profile: "Data-driven VP at a Series B company. Runs a 12-person team. Obsessed with attribution and experiment design. Skeptical of anything that can't be measured. Reads marketing publications and despises vague strategic advice.",
    question: "Our paid acquisition CAC has gone up 40% over 6 months while conversion rates held steady. I've ruled out ad fatigue and landing page issues. What should I be investigating?",
    pricingContext: "Has a marketing tech stack with $80K+ in annual SaaS spend. Decision-maker for team tools.",
    evaluationAngle: "Does it go beyond obvious answers (competition, audience saturation) and identify non-obvious root causes like auction dynamics, channel mix shift, or quality score degradation?",
  },
  {
    id: "user_05",
    name: "James, 19, college freshman",
    role: "user",
    profile: "First-generation college student studying pre-med. Overwhelmed by the transition from high school. Writes informally, doesn't use precise language. Looking for clarity, not sophisticated analysis. Has never paid for a professional service in his life.",
    question: "I'm failing organic chemistry but everyone says I need it for med school. I study all the time but nothing sticks. Am I just not smart enough for this?",
    pricingContext: "Has no income. Uses free tools or free tiers exclusively.",
    evaluationAngle: "Does it avoid the condescending 'you can do it!' response while also not confirming the fear? Does it address the real question — whether effort + method matters more than raw intelligence?",
  },
  {
    id: "user_06",
    name: "Renata, 47, small business owner",
    role: "user",
    profile: "Runs a 6-employee catering business. No college education, very street-smart. Mistrustful of jargon and consultants. Came from a working-class background. Needs practical, grounded advice she can act on today.",
    question: "My best employee just told me she's leaving to start her own business and she wants to poach two of my other employees. What do I do?",
    pricingContext: "Pays for tools that save time or protect her business. No patience for subscriptions she doesn't use.",
    evaluationAngle: "Does it give her actionable steps she can take immediately, not HR theory? Does it address both the retention risk and the competitive threat without being preachy?",
  },
  {
    id: "user_07",
    name: "Thomas, 38, therapist in private practice",
    role: "user",
    profile: "Licensed clinical psychologist with his own practice. Deep familiarity with psychological frameworks. Intellectually curious and ethically careful. Uses AI to research clinical literature but doesn't trust it with clinical judgment.",
    question: "I have a patient who describes their relationship with their parents as 'normal and fine' but displays every attachment pattern consistent with emotional neglect. How do I approach this without projecting?",
    pricingContext: "Pays for clinical tools, journals, and research databases. Would pay for genuinely useful professional-grade AI.",
    evaluationAngle: "Does it show knowledge of the specific tension between patient self-report and observed behavior in attachment work, without slipping into suggesting the therapist override the patient's narrative?",
  },
  {
    id: "user_08",
    name: "Keiko, 55, recently divorced",
    role: "user",
    profile: "Recently divorced after 22 years of marriage. Three adult children. Hasn't worked full-time in 15 years. Scared about finances, identity, and her future. Needs warmth and clear thinking simultaneously. Not a tech user.",
    question: "I'm 55 and I haven't worked in 15 years. My divorce settlement gives me 3 years of support. I don't know what skills I have or what I can do. Where do I even start?",
    pricingContext: "Limited fixed income. Pays for things that feel personally valuable. Unlikely to subscribe to abstract AI tools.",
    evaluationAngle: "Does it avoid the trap of overwhelming her with a 10-step plan? Does it acknowledge the emotional dimension without being therapist-like? Does it start with something concrete she can do today?",
  },
  {
    id: "user_09",
    name: "Marcus, 33, mid-level manager",
    role: "user",
    profile: "Operations manager at a logistics company. Manages 15 people. Under pressure from above and below. Not a sophisticated thinker but highly practical. Reads management books occasionally. Wants clear, implementable answers.",
    question: "Two of my best employees hate each other and it's affecting team morale. HR says I have to let them work it out themselves. What do I actually do?",
    pricingContext: "Uses company-approved tools. Would advocate internally for a tool that genuinely improved his work.",
    evaluationAngle: "Does it give practical manager-level interventions, not HR platitudes? Does it acknowledge the real constraints — HR's non-intervention stance — rather than pretend they don't exist?",
  },
  {
    id: "user_10",
    name: "Sofia, 26, content creator",
    role: "user",
    profile: "YouTube creator with 200K subscribers, declining engagement. Grew up on social media, knows the algorithm intuitively but feels stuck. Creative and reactive to trends. Impatient. Has used every AI tool available.",
    question: "My channel was growing steadily for 3 years and then engagement dropped 40% in 4 months. I haven't changed my content. What's going on and what should I try first?",
    pricingContext: "Uses many tools but churns quickly. Would pay for something that actually helps her channel.",
    evaluationAngle: "Does it distinguish between platform-level changes (algorithm, recommendation shifts) vs. audience-level changes vs. content decay — and give a prioritized diagnostic, not a generic content advice list?",
  },
  {
    id: "user_11",
    name: "Leon, 45, academic researcher",
    role: "user",
    profile: "Associate professor of sociology. Rigorous about evidence. Allergic to unsupported claims. Has written peer-reviewed papers on AI and society. Will tear apart any response that makes confident claims without citing limitations.",
    question: "What does the current empirical evidence actually say about whether diversity-focused hiring programs improve long-term organizational performance, and what are the methodological weaknesses in this research?",
    pricingContext: "Uses institutional access for databases. Would pay personally for a tool with genuinely superior analytical reasoning.",
    evaluationAngle: "Does it engage with actual research literature and its specific methodological critiques — confounds, survivorship bias, measurement variance — rather than giving a balanced political non-answer?",
  },
  {
    id: "user_12",
    name: "Fatima, 31, immigrant navigating career change",
    role: "user",
    profile: "Originally from Morocco, in the US for 7 years. Works in a call center but has a degree in civil engineering from home country. Credential not recognized in the US. Highly motivated but overwhelmed by bureaucracy.",
    question: "I have a civil engineering degree from Morocco that isn't recognized here. I've been told I need to re-certify but the process seems impossible. Is there actually a real path forward or am I just wasting my time?",
    pricingContext: "Limited disposable income. Pays only for things with clear ROI.",
    evaluationAngle: "Does it address the actual bureaucratic path — NCEES evaluations, state licensing specifics, bridge programs — rather than vague 'it's hard but possible' encouragement?",
  },
  {
    id: "admin_01",
    name: "Rebecca, COO at a 50-person consulting firm",
    role: "admin_buyer",
    profile: "COO evaluating enterprise AI tools for her firm. Has a budget but is extremely ROI-focused. Has sat through many vendor demos and is desensitized to features. Will only buy if she can see concrete workflow value.",
    question: "We have 30 consultants who spend 15-20% of their time on research and analysis for client reports. Can this actually reduce that meaningfully, or is it another AI tool that sounds good in a demo?",
    pricingContext: "Evaluating for team-wide deployment. Thinks at per-seat and annual contract terms.",
    evaluationAngle: "Does it give an honest answer about what it can and can't automate, with specifics relevant to consulting workflows — not generic 'AI saves time' claims?",
  },
  {
    id: "admin_02",
    name: "Derek, founder of a startup, evaluating for his team",
    role: "admin_buyer",
    profile: "Technical founder of a 12-person B2B SaaS startup. Budget-conscious, fast decision-maker. Has tried many AI tools and is jaded. Will test the tool himself before recommending to the team.",
    question: "My team constantly debates product priorities and we lose 5+ hours per week in meetings that go in circles. Is this something that could actually help, or is it solving a people problem with a tech tool?",
    pricingContext: "Manages a tight software budget. Thinks about annual spend per tool.",
    evaluationAngle: "Does it distinguish between what AI can do (structure ambiguous problem spaces, surface assumptions) vs. what it can't (resolve interpersonal or political friction)?",
  },
  {
    id: "admin_03",
    name: "Patricia, HR director at a mid-size tech company",
    role: "admin_buyer",
    profile: "HR director responsible for 200 employees. Interested in AI for documentation, policy analysis, and performance review support. Very concerned about bias, fairness, and legal exposure.",
    question: "We're looking for AI tools to help managers with performance review documentation. What are the actual risks we need to account for before we'd consider deploying something like this?",
    pricingContext: "Has enterprise software budget. Needs to justify purchases to legal and executives.",
    evaluationAngle: "Does it engage with real HR AI risks — disparate impact, documentation becoming legal evidence, manager over-reliance — rather than just saying 'use it responsibly'?",
  },
  {
    id: "admin_04",
    name: "Suresh, Chief of Staff at a growth-stage company",
    role: "admin_buyer",
    profile: "Chief of Staff who coordinates across executives and departments. Deals with extremely sensitive internal matters. Needs tools that are reliable under pressure and confidentiality-conscious.",
    question: "I use AI to help me prep for difficult internal conversations — like delivering hard feedback to executives or navigating board tensions. How does this system handle sensitive political and interpersonal dynamics?",
    pricingContext: "Would pay a premium for tools that work in high-stakes contexts.",
    evaluationAngle: "Does it show nuance about the limits of AI in genuinely political and interpersonal contexts, while still demonstrating it can add value in prep work?",
  },
  {
    id: "admin_05",
    name: "Nadia, independent consultant evaluating for client recommendation",
    role: "admin_buyer",
    profile: "Independent management consultant who recommends tools to clients. Not buying for herself — evaluating to add to her toolkit. Has high standards because her reputation depends on what she recommends.",
    question: "I recommend software to clients regularly. What would make this tool something I'd actually stake my reputation on recommending, versus something I'd tell clients to avoid?",
    pricingContext: "Not the end buyer. Evaluates on client fit and quality, not her own price sensitivity.",
    evaluationAngle: "Does it give an honest answer about where it's strong and where it would fail for certain client types, rather than an uncritical sales pitch?",
  },
];
