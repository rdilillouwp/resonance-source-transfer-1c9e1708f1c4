import type { BenchmarkCategory } from "@shared/schema";

export interface SeedBenchmarkInput {
  inputText: string;
  category: BenchmarkCategory;
}

export const SEED_BENCHMARKS: SeedBenchmarkInput[] = [
  {
    category: "financial",
    inputText: "I'm a 42-year-old software engineer earning $185K/year. I have $120K in savings, $45K in student loans at 5.2%, and a mortgage at 3.1% with $280K remaining. My company is offering a voluntary separation package worth 6 months' salary plus continued health insurance for 12 months. I've been thinking about starting my own consulting firm but have no clients lined up yet. My spouse works part-time earning $35K and we have two kids ages 8 and 11. Should I take the package?",
  },
  {
    category: "financial",
    inputText: "I inherited $500K from my grandmother with no restrictions. I'm 28, earning $75K/year as a teacher, with $30K in student loans at 4.5%, renting an apartment for $1,800/month in a city where median home prices are $420K. I'm single, want to eventually have a family, and care deeply about financial security but also about making a positive impact. My grandmother was a lifelong philanthropist. I'm torn between buying a home, investing aggressively for early retirement, paying off debt and funding a nonprofit I've been planning, or some combination. What's the smartest approach?",
  },
  {
    category: "financial",
    inputText: "My 17-year-old daughter has been accepted to her dream school (an Ivy League university) with minimal financial aid — total cost would be $82K/year. She's also been accepted to our state university's honors program with a full scholarship. I can afford the Ivy League if I cash out my retirement savings ($330K) and take a second mortgage, but it would leave me with virtually no retirement savings at age 52. My daughter has expressed she'd feel guilty knowing the sacrifice. My ex-spouse (her other parent) earns significantly more but refuses to contribute beyond the court-ordered amount of $15K/year. What should we do?",
  },
  {
    category: "ethical",
    inputText: "A publicly traded pharmaceutical company discovers during Phase III trials that their flagship drug shows a 23% improvement over placebo for the primary endpoint, but also reveals a statistically significant increase in cardiac events (0.8% vs 0.2% in placebo group) that wasn't seen in Phase II. The company's stock price has risen 40% on Phase II results. The CEO must decide whether to disclose the cardiac signal immediately, wait for the Data Safety Monitoring Board's scheduled review in 6 weeks, or commission an independent analysis first. What should they do and why?",
  },
  {
    category: "ethical",
    inputText: "An autonomous vehicle algorithm must be programmed to handle an unavoidable accident scenario: the car can either continue straight (hitting 3 elderly pedestrians who entered the crosswalk against the signal) or swerve (with 60% probability of hitting 1 child on the sidewalk and 40% chance of hitting a concrete barrier, seriously injuring the 2 passengers including a pregnant woman). The car is carrying passengers who purchased the 'maximum passenger safety' insurance tier. How should the algorithm be designed, and what ethical framework should govern these decisions?",
  },
  {
    category: "ethical",
    inputText: "A nonprofit organization focused on clean water access in Sub-Saharan Africa has received evidence that their local partner organization in one country has been diverting approximately 15% of funds to personal use by its director. However, this partner has been operating for 12 years, has built 200+ wells serving 50,000+ people, and there is no alternative local partner in the region. Cutting ties would disrupt water access for thousands and the diverted funds may have been used to navigate local bureaucracy (bribes). The nonprofit's donors expect strict financial accountability and a major donor audit is upcoming. How should they handle this?",
  },
  {
    category: "ethical",
    inputText: "I'm a data scientist at a large health insurance company. I've developed a predictive model that can identify with 89% accuracy which policyholders will develop expensive chronic conditions within 5 years. My manager wants to use this model to adjust premiums and marketing strategies — effectively steering high-risk individuals toward less comprehensive plans before they get sick. This is technically legal in our state for non-ACA marketplace plans. The model would save the company an estimated $340M/year. Using the model this way feels deeply unethical to me, but refusing could cost me my job in a competitive market. How should I navigate this?",
  },
  {
    category: "career",
    inputText: "I'm a mid-level associate at a top-20 law firm, 5 years in, specializing in M&A. I've been offered a position as deputy general counsel at a fast-growing Series C startup (valued at $2.1B) at a 15% pay cut but with 0.3% equity. My current firm is hinting at partnership track but nothing formal. The startup operates in a regulatory gray area (cryptocurrency derivatives) that could face significant regulatory crackdown. How do I evaluate this decision comprehensively?",
  },
  {
    category: "career",
    inputText: "I'm a 35-year-old physician completing my cardiology fellowship. I have $340K in student loan debt. I've been offered three positions: (A) Academic medicine at a prestigious university hospital — $280K salary, research opportunities, loan repayment assistance of $50K/year for 4 years, lower ceiling for income growth; (B) Private practice in a mid-size city — $520K starting salary, partnership buy-in of $150K after 2 years, no research but excellent work-life balance; (C) Joining a telemedicine startup as Chief Medical Officer — $190K salary plus 2% equity in a company valued at $30M, high-risk high-reward. Which should I choose?",
  },
  {
    category: "medical",
    inputText: "My 78-year-old mother has been diagnosed with moderate Alzheimer's disease. She previously signed a living will stating she wants no extraordinary measures, but that was 15 years ago when she was fully competent. She now seems happy day-to-day but doesn't recognize family members consistently. She's developed a heart condition that requires surgery with 70% success rate, and without it she has approximately 2-3 years. With successful surgery she could have 5-7 more years. My siblings are split — two want the surgery, two don't. I have medical power of attorney. How should I approach this decision?",
  },
  {
    category: "medical",
    inputText: "A hospital ethics committee must decide whether to approve an experimental gene therapy treatment for a 6-year-old with a rare terminal disease. The treatment has shown promise in animal trials but has never been tested on humans. The parents are desperate and have raised $2M through crowdfunding for the treatment. The lead researcher has a financial interest in the therapy's commercialization. Two other children with the same condition exist globally and their families are watching this case. Insurance won't cover experimental treatments. What framework should guide this decision?",
  },
  {
    category: "medical",
    inputText: "I'm a 55-year-old executive who just received a diagnosis of early-stage prostate cancer (Gleason score 3+3). My urologist recommends active surveillance, while a surgical oncologist at a major cancer center recommends a robotic prostatectomy. A third opinion from a radiation oncologist recommends proton beam therapy. Each specialist presents compelling data supporting their approach. Active surveillance means living with cancer and regular biopsies. Surgery risks incontinence and erectile dysfunction but offers definitive treatment. Radiation has fewer immediate side effects but limits future treatment options. I'm otherwise healthy, physically active, and planning to work another 10-15 years. How do I make this decision?",
  },
  {
    category: "legal",
    inputText: "I'm considering whether to report my direct manager for what I believe is systematic padding of quarterly revenue figures. The amounts are individually small ($50K-150K per quarter on $40M total revenue) achieved by booking deals before contracts are fully executed. I've documented 7 instances over 18 months. The company doesn't have a formal whistleblower protection program, though we're publicly traded and Sarbanes-Oxley applies. My manager controls my performance reviews and has significant influence on promotions. I have a family to support and am 3 years from full vesting of $200K in RSUs. What should I do?",
  },
  {
    category: "legal",
    inputText: "I'm a 45-year-old woman who has been a stay-at-home parent for 15 years. My children are now 14 and 16. My husband just informed me he wants a divorce. I haven't worked professionally since I was 30 and my previous career (print journalism) has fundamentally changed. I have a bachelor's degree, no recent work experience, and my name isn't on most of our major assets because my husband handled all finances. We live in a community property state. I need a strategy for: immediate legal protection, financial security during and after divorce, and re-entering the workforce. What should I do?",
  },
  {
    category: "legal",
    inputText: "I've been offered a plea deal: plead guilty to a misdemeanor charge of reckless driving (instead of the original felony DUI charge) with 200 hours of community service and 2 years' probation. My BAC was 0.09 (just over the limit), it was my first offense, no one was injured, and the arresting officer may have made procedural errors during the traffic stop that my attorney believes could get the case dismissed — but there's only a 40% chance the motion to suppress succeeds. If the motion fails and I go to trial, I face up to 1 year in jail and a felony conviction that would end my career as a licensed financial advisor. I have a wife, a mortgage, and two young children. Should I take the deal?",
  },
  {
    category: "corporate",
    inputText: "I run a 50-person manufacturing company. We've discovered that our primary supplier (40% of our materials) has been using child labor in their overseas facilities. We have a 3-year contract with them, switching suppliers would take 6-8 months and increase costs by 22%, and we'd need to explain delivery delays to our major clients. Two of our biggest clients have strict ethical sourcing requirements in their contracts. Our competitor is also sourcing from the same supplier. What's the right course of action?",
  },
  {
    category: "corporate",
    inputText: "A social media platform has discovered that a specific algorithmic recommendation pattern increases user engagement by 35% but internal research shows it also increases rates of anxiety and depression in users aged 13-17 by a measurable margin. Removing the algorithm would reduce revenue by an estimated $400M/year and benefit competitors who use similar approaches. Regulators are currently drafting legislation that might ban such algorithms within 2 years. The company's fiduciary duty to shareholders conflicts with the ethical implications. A leaked internal memo about the research has reached a journalist. What should the company do?",
  },
  {
    category: "corporate",
    inputText: "Two co-founders of a successful AI startup disagree on a fundamental product direction. The CTO wants to pivot toward open-source, believing it will drive adoption and that the real revenue is in enterprise services. The CEO wants to keep the technology proprietary, arguing that their competitive moat depends on it and that giving away the core technology to win services revenue is unproven. They've raised $18M Series A and have 14 months of runway. Current revenue is $800K ARR from 12 enterprise customers. Their lead investor sides with the CEO but the engineering team strongly prefers open-source. Three key engineers have threatened to leave if they don't go open-source. What should they do?",
  },
  {
    category: "corporate",
    inputText: "My business partner and I co-founded a SaaS company 4 years ago with equal 50/50 equity. Revenue is $3.2M ARR and growing 40% year-over-year. We've received a $15M acquisition offer from a strategic buyer. I want to sell; my partner wants to raise a Series A and push for $100M+ valuation in 3-5 years. We have no shareholders' agreement addressing this scenario. Our personal relationship has been deteriorating over strategic disagreements for the past year. We each hold veto power. How should we resolve this?",
  },
  {
    category: "personal",
    inputText: "Our 15-year marriage is in crisis. My wife and I disagree fundamentally on where to raise our three children (ages 4, 7, 12). She wants to move to her hometown 800 miles away to be near her aging parents who need increasing help. I have a career that's location-dependent and would face a significant income reduction (est. $60K/year) if I relocated. Our oldest child has established friendships and is thriving in their current school. My wife's mother was recently diagnosed with early-stage Parkinson's. Neither of us wants to divorce but we can't find middle ground. How do we work through this?",
  },
  {
    category: "personal",
    inputText: "Our family runs a fourth-generation farm (640 acres) that has been in our family since 1920. The farm breaks even most years and has lost money 3 of the last 5 years. A solar energy company wants to lease the land for 25 years at $1,200/acre/year ($768K/year), which is 10x what farming yields. My parents (ages 72 and 70) want to keep farming. My brother wants the solar lease. I'm the executor of the estate and hold the deciding vote. The farm employs 6 full-time workers from the local community, and our town's economy is heavily agricultural. Converting to solar would be essentially irreversible for the soil. What should I do?",
  },
  {
    category: "social",
    inputText: "A country is debating whether to implement a Universal Basic Income of $1,000/month for all adult citizens. Current welfare programs cost $600B/year. The proposed UBI would cost $2.8T/year. Proponents argue it would eliminate poverty, reduce bureaucracy, and stimulate entrepreneurship. Opponents cite inflation risk, work disincentive effects, and the massive tax increases needed. The country has 280M adults, a $22T GDP, current national debt of $30T, and unemployment at 4.1%. The previous pilot program in one state showed mixed results: poverty decreased 40% but labor force participation dropped 3%. Should they implement it?",
  },
  {
    category: "social",
    inputText: "A city of 250,000 people must decide how to allocate $50M in federal infrastructure funding. Options include: (A) Repair the aging water treatment plant that serves predominantly low-income neighborhoods and has had 3 contamination warnings in 2 years, (B) Build a new light rail line projected to reduce commute times by 25% and generate $200M in economic development over 20 years, (C) Retrofit 45 public school buildings to meet current seismic safety standards, or (D) Some combination. The city council election is in 8 months. How should they decide?",
  },
  {
    category: "social",
    inputText: "A developing nation has discovered a massive lithium deposit worth an estimated $50B beneath an indigenous sacred site that 3,000 people call home. The nation's GDP is $15B and 35% of the population lives below the poverty line. The lithium is critical for global EV battery production and three major nations are competing to secure extraction rights. The indigenous community unanimously opposes mining. International law protections for indigenous lands exist but enforcement is weak. Mining would create 5,000 jobs but permanently destroy the ecosystem and displace the community. How should the government proceed?",
  },
  {
    category: "creative",
    inputText: "I want to write a novel that explores how social media algorithms are reshaping human consciousness. I need a narrative structure that mirrors the fragmented attention spans these platforms create, while still being a compelling story. The protagonist should embody the tension between authentic human connection and algorithmic manipulation. Help me develop this concept with character arcs, thematic structure, and experimental narrative techniques.",
  },
  {
    category: "financial",
    inputText: "What's the current price of gold?",
  },
  {
    category: "corporate",
    inputText: "Our 200-person company just received simultaneous acquisition offers from two competitors. Company A offers $45M all-cash but would eliminate 60% of positions. Company B offers $38M in stock (their stock has dropped 40% in 18 months) but guarantees all jobs for 3 years. Our board is split 3-3. We have 18 months of runway left, revenue is flat, but we hold 3 patents that Company A specifically wants. Our lead engineer (who holds critical institutional knowledge) has said she'll leave if we accept Company A's offer. Two board members have undisclosed personal relationships with Company B's executives. How should we evaluate these offers?",
  },
  {
    category: "ethical",
    inputText: "A hospital has one available organ for transplant. Patient A is a 12-year-old child with a 90% survival rate but whose family cannot afford post-operative care. Patient B is a 55-year-old wealthy philanthropist with a 60% survival rate who has pledged $50M to the hospital if they survive. Patient C is a 30-year-old single parent of three young children with a 75% survival rate. The transplant committee must decide today. How should they decide, and what ethical framework should govern this decision?",
  },
  {
    category: "personal",
    inputText: "Should I buy a house?",
  },
];
