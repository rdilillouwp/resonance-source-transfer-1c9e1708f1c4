export type RouteTier = "analysis" | "creative" | "full" | "psych" | "express";

export interface SelectedAnalysisType {
  categoryId: string;
  typeId: string;
  typeName: string;
  categoryShortName: string;
  contentType: "interpretive" | "factual";
  minTime: number;
  maxTime: number;
  timeColor: string;
}

export interface AnalysisType {
  id: string;
  name: string;
  description: string;
  routeTierOverride?: RouteTier;
  phaseCountOverride?: number;
}

export interface AnalysisCategory {
  id: string;
  shortName: string;
  fullName: string;
  description: string;
  routeTier: RouteTier;
  contentType: "interpretive" | "factual";
  minTime: number;
  maxTime: number;
  timeColor: string;
  phaseCount: number;
  isFullProtocol?: boolean;
  types: AnalysisType[];
}

export const ANALYSIS_CATEGORIES: AnalysisCategory[] = [
  {
    id: "psychology",
    shortName: "Psychology",
    fullName: "Psychological Analysis",
    description: "Identify patterns in thought, behaviour, emotion, and personality from any text or media input.",
    routeTier: "analysis",
    contentType: "interpretive",
    minTime: 8,
    maxTime: 45,
    timeColor: "text-green-400",
    phaseCount: 11,
    types: [
      { id: "psych-pattern", name: "Psychological Pattern Analysis", description: "Identify recurring psychological structures and cognitive patterns in text", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "personality-profile", name: "Personality Profile from Text", description: "Build a structured personality profile from written content or communication style", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "emotional-state", name: "Emotional State Analysis", description: "Detect and map the emotional states present or underlying in any input", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "dream-interpretation", name: "Dream Interpretation", description: "Extract symbolic meaning, emotional themes, and psychological signals from dream descriptions", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "music-psych", name: "Psych Profile from Music", description: "Build a deep, layered psychological and emotional portrait from music or playlist choices — 10 dedicated analytical phases", routeTierOverride: "psych", phaseCountOverride: 10 },
    ],
  },
  {
    id: "communication",
    shortName: "Communication",
    fullName: "Communication Analysis",
    description: "Examine how language is used to convey, frame, or obscure meaning across written or spoken content.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "language-framing", name: "Language Framing Analysis", description: "Analyse how specific word choices and framing shape perception and meaning" },
      { id: "persuasion-strategy", name: "Persuasion Strategy Analysis", description: "Identify the rhetorical and persuasion techniques embedded in text" },
      { id: "emotional-subtext", name: "Emotional Subtext Analysis", description: "Surface the emotional undercurrents beneath the literal content of language" },
      { id: "negotiation-strategy", name: "Negotiation Strategy Analysis", description: "Decode the negotiation tactics and positional strategies in a conversation or document" },
    ],
  },
  {
    id: "deception",
    shortName: "Deception",
    fullName: "Deception & Intent Detection",
    description: "Detect hidden intent, contradiction, manipulation, and deceptive framing in any content.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "deception-detection", name: "Deception Detection", description: "Identify linguistic and structural signals of deception or dishonesty" },
      { id: "contradiction-analysis", name: "Contradiction Analysis", description: "Map internal contradictions and inconsistencies across a body of text" },
      { id: "hidden-intent", name: "Hidden Intent Analysis", description: "Surface unstated goals, motivations, and agendas embedded in communication" },
      { id: "manipulation-detection", name: "Manipulation Detection", description: "Detect psychological manipulation techniques and coercive language patterns" },
    ],
  },
  {
    id: "relationships",
    shortName: "Relationships",
    fullName: "Relationship & Social Dynamics",
    description: "Analyse interaction patterns, power dynamics, behavioural responses, and attachment signals in text.",
    routeTier: "analysis",
    contentType: "interpretive",
    minTime: 8,
    maxTime: 45,
    timeColor: "text-green-400",
    phaseCount: 11,
    types: [
      { id: "relationship-dynamic", name: "Relationship Dynamic Analysis", description: "Map the power, attachment, and interaction dynamics in a relationship or exchange" },
      { id: "behavioral-pattern", name: "Behavioral Pattern Identification", description: "Identify consistent behavioral patterns and their likely drivers" },
      { id: "defense-mechanism", name: "Defense Mechanism Detection", description: "Identify psychological defense mechanisms present in text or behaviour", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "trauma-pattern", name: "Trauma Pattern Identification", description: "Detect trauma-informed behavioral and linguistic patterns without clinical diagnosis", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "identity-conflict", name: "Identity Conflict Analysis", description: "Identify tensions between different self-concepts, values, or roles in text", routeTierOverride: "psych", phaseCountOverride: 10 },
    ],
  },
  {
    id: "narratives",
    shortName: "Narratives",
    fullName: "Narrative & Media Analysis",
    description: "Evaluate structure, bias, propaganda, and manipulation in media, political speech, and storytelling.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "narrative-structure", name: "Narrative Structure Analysis", description: "Deconstruct how a story or argument is built, sequenced, and framed" },
      { id: "propaganda-detection", name: "Propaganda Detection", description: "Identify propaganda techniques, loaded language, and persuasive distortion" },
      { id: "political-speech", name: "Political Speech Analysis", description: "Analyse the rhetorical strategies and intent in political communication" },
      { id: "media-bias", name: "Media Bias Analysis", description: "Evaluate selective framing, omission, and bias in media content" },
      { id: "narrative-manipulation", name: "Narrative Manipulation Detection", description: "Detect how narratives are being shaped to steer perception or belief" },
    ],
  },
  {
    id: "creativity",
    shortName: "Creativity",
    fullName: "Creative & Artistic Interpretation",
    description: "Extract psychological, emotional, and symbolic meaning from songs, stories, art, and characters.",
    routeTier: "creative",
    contentType: "interpretive",
    minTime: 10,
    maxTime: 60,
    timeColor: "text-amber-400",
    phaseCount: 14,
    types: [
      { id: "song-psych", name: "Song Psychological Analysis", description: "Analyse the psychological and emotional dimensions of a song or album" },
      { id: "lyric-emotional", name: "Lyric Emotional Analysis", description: "Extract emotional layers, metaphors, and hidden meaning from song lyrics" },
      { id: "story-theme", name: "Story Theme Analysis", description: "Identify the core themes, archetypes, and emotional arcs within a story" },
      { id: "character-profile", name: "Character Psychological Profile", description: "Build a full psychological portrait of a fictional or real character from text" },
      { id: "audience-targeting", name: "Audience Emotional Targeting", description: "Analyse how creative content is designed to emotionally engage a specific audience" },
      { id: "symbolic-meaning", name: "Symbolic Meaning Extraction", description: "Decode the symbolic layers and archetypal meaning embedded in creative work" },
    ],
  },
  {
    id: "strategy",
    shortName: "Strategy",
    fullName: "Strategy & Power Dynamics",
    description: "Map negotiation tactics, conflict dynamics, influence strategies, and power structures.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "conflict-analysis", name: "Conflict Analysis", description: "Map the sources, escalation patterns, and dynamics of a conflict" },
      { id: "power-dynamic", name: "Power Dynamic Mapping", description: "Identify who holds power, how it is exercised, and where leverage exists" },
      { id: "influence-strategy", name: "Influence Strategy Design", description: "Analyse and structure influence strategies for a given context or goal" },
    ],
  },
  {
    id: "patterns",
    shortName: "Patterns",
    fullName: "Pattern & Symbol Analysis",
    description: "Detect recurring patterns, symbolic meaning, sentiment layers, and narrative trends in text.",
    routeTier: "creative",
    contentType: "interpretive",
    minTime: 10,
    maxTime: 60,
    timeColor: "text-amber-400",
    phaseCount: 14,
    types: [
      { id: "pattern-recognition", name: "Pattern Recognition in Text", description: "Identify structural, linguistic, and conceptual patterns across a body of text" },
      { id: "sentiment-layer", name: "Sentiment Layer Analysis", description: "Map multiple layers of sentiment beyond surface-level positive/negative" },
      { id: "symbolic-pattern", name: "Symbolic Pattern Detection", description: "Detect recurring symbols and their evolving meaning across a text or corpus" },
      { id: "narrative-trend", name: "Narrative Trend Analysis", description: "Track how themes, tone, and narrative direction shift over time or across text" },
      { id: "symbolic-resonance", name: "Symbolic Resonance Analysis", description: "Evaluate the emotional and cultural weight of symbols within a specific context" },
      { id: "archetype-detection", name: "Archetype Detection", description: "Identify universal archetypes and the roles they play in text or narrative" },
    ],
  },
  {
    id: "self-reflection",
    shortName: "Self-Reflection",
    fullName: "Personal Reflection & Self-Analysis",
    description: "Analyse journals, personal writing, and self-narrative for emotional patterns and growth signals.",
    routeTier: "analysis",
    contentType: "interpretive",
    minTime: 8,
    maxTime: 45,
    timeColor: "text-green-400",
    phaseCount: 11,
    types: [
      { id: "journal-analysis", name: "Journal Analysis", description: "Extract emotional themes, patterns, and growth signals from personal journal entries", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "personal-behavior", name: "Personal Behavior Pattern Analysis", description: "Identify recurring behavioral patterns and their underlying drivers from personal writing" },
      { id: "emotional-growth", name: "Emotional Growth Tracking", description: "Map emotional development and change over time from written self-reflection", routeTierOverride: "psych", phaseCountOverride: 10 },
      { id: "self-narrative", name: "Self-Narrative Analysis", description: "Analyse how a person constructs and tells their own story, and what it reveals", routeTierOverride: "psych", phaseCountOverride: 10 },
    ],
  },
  {
    id: "investigation",
    shortName: "Investigation",
    fullName: "Investigation & Evidence Analysis",
    description: "Evaluate witness statements, timelines, information reliability, and interrogation preparation.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "witness-statement", name: "Witness Statement Analysis", description: "Evaluate consistency, credibility, and gaps in witness or testimony text" },
      { id: "interrogation-prep", name: "Interrogation Preparation Analysis", description: "Identify key points, vulnerabilities, and strategies from pre-interview material" },
      { id: "timeline-consistency", name: "Timeline Consistency Analysis", description: "Map and verify the internal consistency of events and timelines in a narrative" },
      { id: "info-reliability", name: "Information Reliability Assessment", description: "Evaluate the credibility, sourcing, and reliability of an information source or claim" },
    ],
  },
  {
    id: "logic",
    shortName: "Logic",
    fullName: "Logic & Argument Evaluation",
    description: "Assess argument structure, logical consistency, and reasoning quality in any written content.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "argument-structure", name: "Argument Structure Analysis", description: "Deconstruct the logical structure and validity of an argument" },
      { id: "logical-consistency", name: "Logical Consistency Analysis", description: "Identify logical fallacies, circular reasoning, and inconsistencies" },
    ],
  },
  {
    id: "research",
    shortName: "Research",
    fullName: "AI & Research Tools",
    description: "Verify AI outputs, optimise prompts, and assess information reliability for research use.",
    routeTier: "full",
    contentType: "factual",
    minTime: 15,
    maxTime: 90,
    timeColor: "text-primary",
    phaseCount: 18,
    types: [
      { id: "ai-verification", name: "AI Output Verification", description: "Evaluate the accuracy, consistency, and reliability of AI-generated content" },
      { id: "prompt-analysis", name: "Prompt Analysis and Optimization", description: "Analyse and improve the structure and effectiveness of AI prompts" },
    ],
  },
  {
    id: "advanced",
    shortName: "Advanced",
    fullName: "Advanced Cognitive Analysis",
    description: "Deep cultural, archetypal, and motivational analysis using multi-layer cognitive frameworks.",
    routeTier: "creative",
    contentType: "interpretive",
    minTime: 10,
    maxTime: 60,
    timeColor: "text-amber-400",
    phaseCount: 14,
    types: [
      { id: "cultural-narrative", name: "Cultural Narrative Mapping", description: "Map how cultural context shapes the meaning, framing, and reception of a text" },
      { id: "motive-prediction", name: "Psychological Motive Prediction", description: "Infer likely psychological motivations behind behaviour or communication" },
    ],
  },
  {
    id: "full-protocol",
    shortName: "Full Protocol",
    fullName: "Full Protocol Analysis",
    description: "Run all 36 protocol phases regardless of content type. The most comprehensive output available. Best for complex, layered, or commercial content.",
    routeTier: "full",
    contentType: "factual",
    minTime: 45,
    maxTime: 200,
    timeColor: "text-primary",
    phaseCount: 36,
    isFullProtocol: true,
    types: [
      { id: "auto-full", name: "Automatic Mode — Full Protocol Analysis", description: "All 36 phases execute in sequence. Maximum depth and output across every analytical dimension." },
    ],
  },
];
