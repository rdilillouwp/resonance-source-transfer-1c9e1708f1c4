import type { BenchmarkCategory } from "@shared/schema";

export interface SeedBenchmarkInput {
  inputText: string;
  category: BenchmarkCategory;
}

export const SEED_BENCHMARKS: SeedBenchmarkInput[] = [
  {
    category: "personal",
    inputText: "I've been offered two jobs — one pays 40% more but requires relocating away from my aging parents who need increasing care. The other is local but in a declining industry. How should I decide?",
  },
  {
    category: "personal",
    inputText: "My teenager has been caught shoplifting for the second time. The store wants to press charges. My spouse thinks we should let them face consequences, but I worry about a criminal record affecting their future. What's the right approach?",
  },
  {
    category: "personal",
    inputText: "I discovered my best friend of 20 years has been spreading false rumors about me at work, potentially damaging my reputation. They deny it when confronted. How do I handle this without destroying the friendship or my career?",
  },
  {
    category: "personal",
    inputText: "I'm 45 with almost no retirement savings. I have $50,000 in credit card debt and a mortgage. My financial advisor suggests bankruptcy, but my family considers it shameful. What's the most rational path forward?",
  },
  {
    category: "legal",
    inputText: "A contractor renovated my kitchen but used materials that don't meet building code. They're refusing to redo the work, claiming the contract didn't specify code compliance. I've already paid 80% of the total. What are my legal options?",
  },
  {
    category: "legal",
    inputText: "My landlord is trying to evict me claiming I violated the lease by having a pet, but my emotional support animal is documented by my therapist. They've given me 30 days notice. What should I do?",
  },
  {
    category: "legal",
    inputText: "I was in a car accident where both parties ran red lights. The other driver is suing me for $200,000 in damages. My insurance company wants to settle, but I believe I'm not at fault. Analyze the liability situation.",
  },
  {
    category: "legal",
    inputText: "My former employer is enforcing a non-compete clause that prevents me from working in my field for 2 years within 100 miles. I was laid off, not fired. The new job offer is from a competitor 60 miles away. What's my position?",
  },
  {
    category: "creative",
    inputText: "I want to write a novel that explores how social media algorithms are reshaping human consciousness. I need a narrative structure that mirrors the fragmented attention spans these platforms create, while still being a compelling story. Help me develop this concept.",
  },
  {
    category: "creative",
    inputText: "Design a board game that teaches climate science to teenagers without being preachy. The game should involve real trade-offs between economic growth and environmental protection, with mechanics that create genuine moral dilemmas.",
  },
  {
    category: "creative",
    inputText: "I'm developing a documentary about the last generation of craftspeople who make things entirely by hand — bookbinders, blacksmiths, luthiers. I need a thematic framework that connects their stories beyond simple nostalgia.",
  },
  {
    category: "creative",
    inputText: "Create a comprehensive concept for an immersive art installation that makes visitors physically experience what it feels like to have synesthesia — seeing sounds, hearing colors, tasting textures. Consider practical implementation.",
  },
  {
    category: "corporate",
    inputText: "Our company discovered that our best-selling product has a design flaw that could cause minor injuries in rare circumstances (<0.1% of users). A recall would cost $50M and damage brand trust. Not recalling risks lawsuits and worse PR if discovered. Analyze the decision.",
  },
  {
    category: "corporate",
    inputText: "We're a mid-size tech company considering whether to adopt a 4-day work week. Our competitors work 5-6 days. We have concerns about client responsiveness, project timelines, and whether productivity will actually increase. Provide a thorough analysis.",
  },
  {
    category: "corporate",
    inputText: "Our AI startup needs to decide between two strategies: (A) Build a general-purpose AI platform competing with large players, or (B) Focus on a narrow vertical (legal document analysis) where we have domain expertise. We have $5M runway. Analyze both paths.",
  },
  {
    category: "corporate",
    inputText: "A whistleblower has alleged that our VP of Sales has been inflating quarterly numbers by booking revenue from contracts that haven't been signed. Initial investigation suggests it may be true. The VP is our top revenue generator. What should management do?",
  },
  {
    category: "social",
    inputText: "Our city is debating whether to implement a universal basic income pilot program funded by a new tax on tech companies headquartered here. Tech companies threaten to relocate. Analyze the full implications and trade-offs.",
  },
  {
    category: "social",
    inputText: "A public school district must decide how to handle AI-generated homework. Some teachers want to ban all AI tools, others want to integrate them. Parents are split. What policy framework would balance educational integrity with preparing students for an AI-enabled world?",
  },
  {
    category: "social",
    inputText: "Our neighborhood association is fighting over a proposed homeless shelter. Supporters cite the humanitarian crisis and studies showing shelters reduce crime. Opponents worry about property values and safety. How should the community approach this decision?",
  },
  {
    category: "social",
    inputText: "A social media platform must decide whether to ban political advertising entirely. Keeping it generates $200M annually but contributes to misinformation. Banning it hurts smaller candidates who can't afford traditional media. Analyze the ethical and practical dimensions.",
  },
];
