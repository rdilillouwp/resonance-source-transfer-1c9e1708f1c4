export const ALL_PHASE_IDS = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
  "phase_8","phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14",
  "phase_15","phase_15b","phase_16","phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
  "psych_1","psych_2","psych_3","psych_4","psych_5",
  "psych_6","psych_7","psych_8","psych_9","psych_10",
];

export const PHASE_NAME_MAP: Record<string, string> = {
  phase_1: "Raw Input Cataloguing", phase_2: "Signal Decomposition", phase_3: "Sentiment Vector Mapping",
  phase_4: "Compliance Risk Tiering", phase_5: "Recursive Validation Layer", phase_6: "Priority Hierarchy Construction",
  phase_7: "Output Construction", phase_8: "Platform Risk Mitigation", phase_9: "Tag Reporting",
  phase_9b: "Evidence Credibility", phase_10: "Affiliate Prompts", phase_11: "Bundle Construction",
  phase_12: "Marketing Voice", phase_13: "Placeholder Handling", phase_14: "SEO Construction",
  phase_15: "Suppression Risk", phase_15b: "Behavioral Signal Synthesis", phase_16: "Use-Case Variants",
  phase_17: "Constraint Boundary Protection", phase_18: "Cross-Platform Mapping", phase_19: "Integrity Pre-Compilation",
  phase_20: "Final Integrity Audit", phase_21: "Decision Binding", phase_22: "Reasoning Boundary Localization",
  phase_23: "Persistent Signal Extraction", phase_24: "Final Output Delivery",
  psych_1: "Deep: Raw Input Cataloguing", psych_2: "Deep: Signal Decomposition",
  psych_3: "Deep: Sentiment Vector Mapping", psych_4: "Deep: Causal Chain Reconstruction",
  psych_5: "Deep: Priority Hierarchy Construction", psych_6: "Deep: Pattern Alignment Mapping",
  psych_7: "Deep: Actionability Assessment", psych_8: "Deep: Causal Sequence Analysis",
  psych_9: "Deep: Compatibility Mapping", psych_10: "Deep: Integration & Synthesis",
};

export const USE_CASE_OPTIONS = [
  "Creative writing / fiction",
  "Research or journalism",
  "Personal exploration",
  "Professional / enterprise content",
  "AI output testing",
  "Other",
];

export const COMPARISON_OPTIONS = [
  "Much better",
  "Somewhat better",
  "About the same",
  "Somewhat worse",
  "Much worse",
  "Not sure",
];

export const RECOMMEND_OPTIONS = ["Absolutely", "Yes", "Maybe", "Probably not", "No"] as const;

export const RATING_CATEGORIES = [
  { key: "accuracy", label: "Accuracy", question: "How accurate or truthful did the analysis feel?", low: "Mostly wrong", high: "Highly accurate" },
  { key: "depth", label: "Depth", question: "How deep or thorough was the analysis?", low: "Surface-level", high: "Exceptionally deep" },
  { key: "usefulness", label: "Usefulness", question: "How useful were the results to you?", low: "Not useful", high: "Extremely useful" },
  { key: "clarity", label: "Clarity", question: "How clear and understandable was the output?", low: "Confusing", high: "Crystal clear" },
  { key: "overall", label: "Overall Experience", question: "How would you rate the overall experience?", low: "Poor", high: "Excellent" },
] as const;

export const PHASE_INFO: Record<string, { name: string; desc: string }> = {
  "1": { name: "Input Cataloguing", desc: "Raw input analysis and element cataloguing" },
  "2": { name: "Signal Decomposition", desc: "Decomposes content into discrete signal components" },
  "3": { name: "Sentiment Mapping", desc: "Maps sentiment vectors and tonal characteristics" },
  "4": { name: "Compliance Tiering", desc: "Evaluates compliance constraints and risk tiers" },
  "5": { name: "Recursive Validation", desc: "Multi-layered recursive validation scan" },
  "6": { name: "Hierarchy Construction", desc: "Detects patterns and constructs priority hierarchies" },
  "7": { name: "Output Construction", desc: "Constructs output artifacts from analysis" },
  "8": { name: "Platform Verification", desc: "Cross-checks platform-specific requirements" },
  "9": { name: "Consistency Check", desc: "Reviews content for internal consistency" },
  "9b": { name: "Evidence Credibility", desc: "Evidence credibility and memory safety analysis" },
  "10": { name: "Context Linking", desc: "Connects contextual references and background" },
  "11": { name: "Deep Analysis", desc: "In-depth analytical processing" },
  "12": { name: "Flow Tracing", desc: "Traces progression and narrative flow" },
  "13": { name: "Source Evaluation", desc: "Evaluates source characteristics and intent" },
  "14": { name: "Risk Assessment", desc: "Reviews content for potential risks" },
  "15": { name: "Benchmark Review", desc: "Measures against quality standards" },
  "15b": { name: "Signal Synthesis", desc: "Behavioral signal synthesis and analysis" },
  "16": { name: "Variant Validation", desc: "Validates use-case variant completeness" },
  "17": { name: "Constraint Review", desc: "Enforces constraint boundaries and output protection" },
  "18": { name: "Quality Gate", desc: "Quality assurance verification" },
  "19": { name: "Verification", desc: "Generates verification artifacts" },
  "20": { name: "Assembly", desc: "Assembles final output" },
  "21": { name: "Delivery", desc: "Final quality check and delivery" },
  "22": { name: "Boundary Localization", desc: "Reasoning boundary localization" },
  "23": { name: "Persistent Signal", desc: "Persistent signal extraction" },
  "24": { name: "Final Output", desc: "Final output delivery" },
  "P1": { name: "Deep: Cataloguing", desc: "Raw input cataloguing for deep analysis" },
  "P2": { name: "Deep: Decomposition", desc: "Signal decomposition of structural components" },
  "P3": { name: "Deep: Sentiment Map", desc: "Sentiment vector mapping and coding" },
  "P4": { name: "Deep: Causal Chain", desc: "Causal chain reconstruction from signal clusters" },
  "P5": { name: "Deep: Hierarchy", desc: "Priority hierarchy construction and mapping" },
  "P6": { name: "Deep: Alignment", desc: "Pattern alignment mapping" },
  "P7": { name: "Deep: Actionability", desc: "Actionability assessment" },
  "P8": { name: "Deep: Sequence", desc: "Causal sequence analysis" },
  "P9": { name: "Deep: Compatibility", desc: "Compatibility structure mapping" },
  "P10": { name: "Deep: Integration", desc: "Integration and synthesis" },
};

export const NAV_ITEMS_DATA = [
  { key: "runtime", label: "Overview", tip: "See what RESONANCE is and how it works", path: "/", hash: "" },
  { key: "execution", label: "Analyze", tip: "Submit content to be analyzed", path: "/", hash: "#analyze" },
  { key: "reviews", label: "Reviews", tip: "What others are saying", path: "/reviews", hash: "" },
  { key: "benchmarks", label: "Benchmarks", tip: "Side-by-side quality comparison vs. standard AI", path: "/benchmarks", hash: "" },
  { key: "pricing", label: "Pricing", tip: "View plans and pricing", path: "/pricing", hash: "" },
  { key: "faq", label: "FAQ", tip: "Frequently asked questions about RESONANCE", path: "/faq", hash: "" },
] as const;

export const POLLING_INTERVAL_ACTIVE_MS = 3000;
export const POLLING_INTERVAL_IDLE_MS = 30000;

export const PATENT_NOTICE_FULL = "Patent Pending - All Rights Reserved. The Urban Wolf Protocol: RESONANCE and all associated systems, architectures, and methods are protected under one or more pending patent applications, including U.S. Patent Application No. 19/675,458. Unauthorized reproduction, reverse engineering, or implementation of this system is strictly prohibited.";

export const PATENT_NOTICE_SHORT = "Patent Pending - All Rights Reserved · U.S. Patent Application No. 19/675,458";

// Task #2268: Extra credit cost charged for a per-run opt-in into deeper reasoning
// escalation (o3 model substitution for GovernorTier HIGH OpenAI sessions). This is
// a single shared source read by both the server (deduction + persistence) and the
// client (upfront cost display) so the two surfaces can never drift.
export const REASONING_ESCALATION_EXTRA_CREDIT_COST = 1;
