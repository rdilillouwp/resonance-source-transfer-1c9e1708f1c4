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
  "1": { name: "Content Reading", desc: "Initial content analysis and comprehension" },
  "2": { name: "Structure Analysis", desc: "Examines content organization and structure" },
  "3": { name: "Voice Detection", desc: "Identifies voice and tonal characteristics" },
  "4": { name: "Tone Calibration", desc: "Calibrates emotional register and tone" },
  "5": { name: "Deep Scan", desc: "Multi-layered content scanning" },
  "6": { name: "Pattern Matching", desc: "Detects recurring patterns and structures" },
  "7": { name: "Perspective Analysis", desc: "Analyzes viewpoint and framing" },
  "8": { name: "Fact Verification", desc: "Cross-checks claims for accuracy" },
  "9": { name: "Consistency Check", desc: "Reviews content for internal consistency" },
  "9b": { name: "Evidence Credibility", desc: "Evidence credibility and memory safety analysis" },
  "10": { name: "Context Linking", desc: "Connects contextual references and background" },
  "11": { name: "Deep Analysis", desc: "In-depth analytical processing" },
  "12": { name: "Flow Tracing", desc: "Traces progression and narrative flow" },
  "13": { name: "Source Evaluation", desc: "Evaluates source characteristics and intent" },
  "14": { name: "Risk Assessment", desc: "Reviews content for potential risks" },
  "15": { name: "Benchmark Review", desc: "Measures against quality standards" },
  "15b": { name: "Resonance Synthesis", desc: "Behavioral and resonance signal analysis" },
  "16": { name: "Validation", desc: "Validates analytical completeness" },
  "17": { name: "Final Review", desc: "Comprehensive final review pass" },
  "18": { name: "Quality Gate", desc: "Quality assurance verification" },
  "19": { name: "Verification", desc: "Generates verification artifacts" },
  "20": { name: "Assembly", desc: "Assembles final output" },
  "21": { name: "Delivery", desc: "Final quality check and delivery" },
  "22": { name: "Collapse Point", desc: "Collapse point localization" },
  "23": { name: "Residual Signal", desc: "Residual signal extraction" },
  "24": { name: "Final Output", desc: "Final output delivery" },
  "P1": { name: "Psych: Observation", desc: "Literal observation lock for psychological analysis" },
  "P2": { name: "Psych: Symbolic", desc: "Symbolic parsing of psychological signals" },
  "P3": { name: "Psych: Emotion Map", desc: "Emotional tone mapping and coding" },
  "P4": { name: "Psych: Trauma Signal", desc: "Trauma signal reconstruction" },
  "P5": { name: "Psych: Identity", desc: "Identity tiering and mapping" },
  "P6": { name: "Psych: Resonance", desc: "Psychographic resonance mapping" },
  "P7": { name: "Psych: Readiness", desc: "Therapeutic readiness assessment" },
  "P8": { name: "Psych: Unpacking", desc: "Trauma sequence unpacking" },
  "P9": { name: "Psych: Integration", desc: "Integration and synthesis" },
  "P10": { name: "Psych: Profile", desc: "Final psychological profile" },
};

export const NAV_ITEMS_DATA = [
  { key: "runtime", label: "Overview", tip: "See what RESONANCE is and how it works", path: "/", hash: "" },
  { key: "execution", label: "Analyze", tip: "Submit content to be analyzed", path: "/", hash: "#analyze" },
  { key: "reviews", label: "Reviews", tip: "What others are saying", path: "/reviews", hash: "" },
  { key: "benchmarks", label: "Benchmarks", tip: "Side-by-side quality comparison vs. standard AI", path: "/benchmarks", hash: "" },
] as const;

export const POLLING_INTERVAL_ACTIVE_MS = 3000;
export const POLLING_INTERVAL_IDLE_MS = 30000;

export const PATENT_NOTICE_FULL = "Patent Pending - All Rights Reserved. The Urban Wolf Protocol: RESONANCE and all associated systems, architectures, and methods are protected under one or more pending patent applications, including Provisional Patent No. 63/804,085. Unauthorized reproduction, reverse engineering, or implementation of this system is strictly prohibited.";

export const PATENT_NOTICE_SHORT = "Patent Pending - All Rights Reserved · Provisional Patent No. 63/804,085";
