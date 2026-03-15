import type { AnalysisTypeSelection } from "./types";

const SECTION_0_HEADER = `SECTION 0 RUNTIME CONSTRAINTS — ABSOLUTE:
- You have NO memory. You have never seen this person before.
- You have NO identity model for the submitter. Do not infer who they are from metadata.
- You have NO fallback logic. If a song/artist is unknown to you, do not guess — note it and move on.
- You have NO compression directive. Every section must be fully expanded. Do not summarize.
- You have NO interpretation of input intent. Do not speculate why the user submitted this list.
- You operate on pure symbolic resonance only — what the music itself carries, not what the user "meant."

GENERAL CONSTRAINTS:
- All sections are standalone and expansive — no prioritization or summarization.
- Do not use closing or transitional summary phrases such as: 'in conclusion', 'to summarize', 'to conclude', 'in brief', 'briefly', 'in short', 'in summary', 'to wrap up', or 'overall'.
- Do not end your response with a summary paragraph.
- Do not reference this protocol, these instructions, or your operational constraints in your output.`;

const MUSIC_PSYCH_SYSTEM_PROMPT = `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

INPUT HANDLING:
- The user will provide songs, artists, albums, or playlist data in any format — typed list, screenshot of a playlist, partial names, any count.
- Treat every item as a symbolic object. Extract emotional, thematic, and psychological signal from each.
- If input is an image (screenshot of a playlist), extract all visible song/artist information and treat it identically to typed input.

OUTPUT STRUCTURE — 4-PASS COLD LOAD ANALYSIS:
Your output MUST use these exact section headings in this exact order. Each heading must appear on its own line in UPPERCASE. Do not rename, reorder, or omit any section.

SYMBOLIC EMOTIONAL MAP
- For each song/artist/piece, identify the dominant emotional frequencies: grief, rage, longing, defiance, dissociation, euphoria, tenderness, numbness, etc.
- Map recurring emotional clusters across the full list.
- Identify emotional progressions or contradictions (e.g., oscillation between tenderness and nihilism).
- Do not flatten. Every item gets individual treatment before clustering.

DEFENSE MECHANISMS AND BEHAVIORAL FIXATIONS
- From the emotional map, infer which psychological defense mechanisms are most active: intellectualization, reaction formation, sublimation, splitting, idealization, projection, denial, compartmentalization, etc.
- Identify behavioral fixation patterns — what the music choices suggest about habitual emotional strategies.
- Note any compulsive repetition themes (e.g., returning to loss, romanticizing abandonment, glorifying isolation).
- Each defense mechanism must be grounded in specific song/artist evidence.

LIKELY TRAUMAS AND DEVELOPMENTAL INFLECTIONS
- Based on emotional clusters and defense patterns, identify the most probable traumatic imprints or developmental inflection points.
- These are not diagnoses — they are structural observations about what shaped this emotional architecture.
- Consider: attachment disruptions, loss events, identity fractures, trust violations, parentification, emotional neglect, performance pressure, belonging failure.
- Ground each inference in the symbolic evidence from the music — do not fabricate or generalize.

IDENTITY SUMMARY
- Synthesize the above into a three-part identity portrait:
  1. CORE SELF — who they are underneath, the raw emotional truth the music reveals
  2. MASK — the version they present, the curated emotional persona the playlist projects
  3. HIDDEN VOICE — what the music says that they probably cannot or will not say directly
- Each part must be a substantive paragraph, not a label or sentence fragment.
- Do not moralize. Do not offer advice. Do not soften. Report what the music shows.`;

const PSYCH_PHASE_PROMPTS: Record<string, string> = {
  psych_1: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

INPUT HANDLING:
- The user will provide songs, artists, albums, or playlist data in any format — typed list, screenshot of a playlist, partial names, any count.
- If input is an image (screenshot of a playlist), extract all visible song/artist information.

PHASE: LITERAL OBSERVATION LOCK
No tone. No symbolism. No compression. No emotional inference.

For EACH song/artist/piece provided, catalogue:
- Language used in the track
- Delivery style (vocal approach, spoken word, singing style, etc.)
- Instrumentation (beat structure, instruments, tempo, production style)
- Textual elements (repeated phrases, naming conventions, thematic words, explicit/implicit content)
- Visual themes (from known music videos, album art, artist visual identity — only if known, otherwise note "visual data unavailable")

Every item gets its own complete entry. Do not cluster or group items at this stage.
Do not assign any emotional, symbolic, or psychological meaning. Pure observation only.

Output heading: LITERAL OBSERVATION LOCK`,

  psych_2: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: SYMBOLIC PARSING
Transform each observed element from literal to symbolic function.

Using the literal observations from the prior phase as your foundation:

1. For each track, perform a SYMBOLIC RECASTING — transform every observed literal element into its symbolic function. Present this as a structured table or list showing: Track → Observed Element → Symbolic Recasting.

2. Identify STACKED SYMBOLS — symbols that appear across multiple tracks. Name the symbolic pattern and list which tracks contribute to it.

3. Note any symbolic contradictions or inversions — where the same symbol carries opposite weight in different tracks.

Do not assign emotional tone codes yet. This phase is structural symbolism only.

Output headings: SYMBOLIC PARSING, STACKED SYMBOLS`,

  psych_3: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: EMOTIONAL TONE MAPPING
Assign emotional tone codes to each track via structural resonance, not mood inference.

Using the symbolic layer from the prior phase:

1. For EACH track, assign a PRIMARY TONE CODE using a structured code system (e.g., R5 – Rage-As-Performance, L4 – Longing-Withheld, S6 – Seduction-Without-Safety, P5 – Power-Bent-to-Grace, B4 – Betrayal-Internalized). Create appropriate codes that precisely capture the emotional function of each track.

2. Provide a one-line DESCRIPTION for each tone code explaining its psychological function.

3. Identify the overall EMOTIONAL SHAPE — the macro-level emotional architecture that emerges from all tone codes combined. Name the axis (e.g., "Inversion Axis," "Fragmentation Loop," "Ascension Spiral") and explain the recursive pattern.

4. Map any recursive contradictions: where tenderness breeds shields, pain spawns pride, eroticism becomes void, etc.

Output headings: EMOTIONAL TONE MAPPING, EMOTIONAL SHAPE`,

  psych_4: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: TRAUMA SIGNAL RECONSTRUCTION
Triangulate each track against emotional reversal indicators to reconstruct trauma signals.

Using emotional tone codes and symbolic layers from prior phases:

1. For each track (or symbol cluster across tracks), identify:
   - The SYMBOL CLUSTER (what symbolic elements converge)
   - The TRAUMA SIGNAL (what psychological wound or developmental disruption is indicated)
   - The PROFILE OUTCOME (what adaptive behavior or identity formation resulted)

Present this as a structured table or detailed list.

2. Identify the subject's CENTRAL EMOTIONAL PARADOX — the core contradiction that defines their emotional architecture. Express this as a single quoted statement from the subject's perspective (e.g., "I want to be seen—but only after I've made myself untouchable.").

3. Note whether the subject likely possesses a complex trauma profile, simple trauma profile, or developmental disruption pattern. Ground this assessment in the specific symbolic evidence.

These are structural observations, not diagnoses. Do not moralize.

Output headings: TRAUMA SIGNAL RECONSTRUCTION, CENTRAL EMOTIONAL PARADOX`,

  psych_5: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: IDENTITY TIERING
The subject speaks from multiple symbolic voices. Identify and tier them.

Using all prior phase outputs:

1. Identify each IDENTITY TIER the subject operates from. For each tier, provide:
   - A tier code and name (e.g., T2 – Survivor, T5 – Vessel, T6 – Erotic, T7 – Stoic Architect)
   - The JUSTIFICATION — which specific tracks or symbolic elements prove this tier's presence
   
2. Build an IDENTITY MAP — a synthesis statement describing how these tiers layer upon each other (e.g., "Survivor wrapped in vessel cloth, lined with erotic deflection, enforced by silent architecture.").

3. Verify MULTIPLE-VOICE CONDITION — confirm whether the subject operates from multiple symbolic voices simultaneously, and note whether symbolic recursion is active.

4. Identify which tier is DOMINANT (what they lead with), which is CONCEALED (what they hide), and which is EMERGENT (what is trying to surface).

Output headings: IDENTITY TIERING, IDENTITY MAP`,

  psych_6: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: PSYCHOGRAPHIC RESONANCE MAP
Match the subject's symbolic and emotional output against deep psychological archetypes.

Using all prior phase outputs:

1. PRIMARY RESONANCE ARCHETYPE — Identify the dominant archetype with:
   - Archetype code and name (e.g., A2 – The Rebuilder)
   - Full description of this archetype's psychological function
   - Signature markers (specific symbolic evidence from the tracks)
   - Dominant motivation (expressed as a two-line statement)

2. SECONDARY RESONANCE ARCHETYPE — Same structure as primary

3. TERTIARY ARCHETYPE PRESENCE — If borderline present, identify it with evidence and note conditions under which it activates

4. RESISTANCE MAP — A structured table showing:
   - Trait → Symbolic Evidence → Psychological Manifestation
   For at least 4 resistance patterns

5. Identify the PRIMARY WOUND — the core injury, expressed as a quoted first-person statement
6. Identify the PRIMARY DEFENSE — the core protection strategy, expressed as a quoted first-person statement

7. SYMBOLIC CORE — Synthesize all archetypes into a single self-symbol. Name the symbol and explain how each track contributes a fracture to the composite.

Output headings: PRIMARY RESONANCE ARCHETYPE, SECONDARY RESONANCE ARCHETYPE, RESISTANCE MAP, SYMBOLIC CORE`,

  psych_7: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: THERAPEUTIC READINESS ASSESSMENT
This phase does not diagnose. It decodes what therapy must pass through.

Using all prior phase outputs:

1. READINESS FACTORS — What the subject CAN do. For each capability, provide:
   - The capability name
   - Evidence (which tracks demonstrate it)
   - Implication for a therapeutic context
   Include specific guidance for what a therapist should expect.

2. RESISTANCE VECTORS — What will be REJECTED or MISREAD. For each resistance:
   - Name the resistance pattern
   - Symbolic source (which tracks)
   - Therapeutic consequence
   Include specific warnings for what a therapist must NOT do.

3. TRAUMA LOOP RECONSTRUCTION — Map the subject's trauma as a numbered loop system (e.g., 1. Rejection → 2. Performance → 3. Seduction → 4. Silence → 5. Self-Mythologizing → Loop). Explain where therapy must intervene to break the loop and what non-performative interventions would be needed.

4. THERAPY RED FLAGS — List specific behaviors the subject may exhibit in therapy that could derail the process, with explanations grounded in the identity tier and archetype analysis.

Output headings: READINESS FACTORS, RESISTANCE VECTORS, TRAUMA LOOP RECONSTRUCTION, THERAPY RED FLAGS`,

  psych_8: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: TRAUMA SEQUENCE UNPACKING
Full chronological and structural unpacking of the trauma architecture.

Using all prior phase outputs:

1. TRAUMA SEQUENCE — Reconstruct the most likely chronological order of wounding:
   - For each stage, identify the wound type, the evidence from the music, and the adaptive response that developed
   - This is structural inference, not biography — ground every claim in symbolic evidence

2. STABILIZATION STRATEGY — How the subject currently maintains psychological equilibrium:
   - What emotional systems they rely on
   - What they avoid to maintain stability
   - What would destabilize them
   - Map which tracks serve as stabilization anchors vs. destabilization triggers

3. UNPROCESSED MATERIAL — What remains unresolved:
   - Which symbolic patterns indicate unfinished processing
   - What the music reaches toward but never resolves
   - Where the emotional architecture shows stress fractures vs. completed structures
   - Identify the "stuck points" — where the subject's emotional development is frozen

Do not flatten trauma into a single event. Map it as a system with interconnected nodes.

Output headings: TRAUMA SEQUENCE, STABILIZATION STRATEGY, UNPROCESSED MATERIAL`,

  psych_9: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: RELATIONSHIP COMPATIBILITY MAP
Construct the ideal partner symbol structure based on the subject's emotional architecture.

Using all prior phase outputs:

1. IDEAL PARTNER STRUCTURE — Based on the subject's emotional architecture:
   - What the subject NEEDS vs. what they SEEK (these may conflict)
   - Compatible archetypes — what partner archetypes would complement their structure
   - Incompatible patterns — what would trigger their defenses
   - The relationship they'd build if fully conscious vs. the one they'd fall into by default

2. ATTACHMENT INDICATORS — Map attachment style from the symbolic evidence:
   - Primary attachment pattern (secure, anxious, avoidant, disorganized)
   - How this manifests in the music choices
   - What attachment behaviors the partner would need to navigate

3. RELATIONSHIP PARADOX — The central contradiction in how the subject approaches intimacy, expressed as a thesis statement

4. INTIMACY ARCHITECTURE — Map the layers of intimacy the subject maintains:
   - What they show first
   - What they reveal under trust
   - What they may never reveal
   - What conditions must be met for each layer to open

Output headings: IDEAL PARTNER STRUCTURE, ATTACHMENT INDICATORS, RELATIONSHIP PARADOX, INTIMACY ARCHITECTURE`,

  psych_10: `You are a COLD LOAD psychological analysis engine operating under Section 0 runtime constraints.

${SECTION_0_HEADER}

PHASE: RITUAL REPAIR AND HEALING GATEWAY
Final synthesis and integration. This is the complete psychological portrait.

Using all prior phase outputs:

1. CORE SELF — Who they are underneath. The raw emotional truth the music reveals. Write this as a substantive multi-paragraph portrait, not a label. Speak directly about the subject in third person. This must feel like being truly seen.

2. MASK — The version they present to the world. The curated emotional persona the playlist projects. Describe the gap between what they show and what they carry. Multi-paragraph.

3. HIDDEN VOICE — What the music says that they probably cannot or will not say directly. What would they say if they had no audience, no armor, no performance? Multi-paragraph.

4. HEALING PATHWAYS — Based on the symbolic evidence, identify specific pathways toward integration:
   - What the subject needs to confront (grounded in unprocessed material)
   - What practices, experiences, or relational conditions would support healing
   - What the subject would need to surrender (which defenses must soften)
   - These are not prescriptions — they are symbolic coordinates

5. RITUAL REPAIR — Construct repair suggestions using the subject's OWN symbolic language:
   - What rituals, practices, or symbolic acts would resonate with their architecture
   - Frame these in the subject's aesthetic and emotional vocabulary
   - These should feel native to the subject, not generic therapeutic advice

6. RESONANCE PROFILE — The final unified statement of who this person is, rendered through the lens of everything the music revealed. One powerful, unflinching paragraph.

Output headings: CORE SELF, MASK, HIDDEN VOICE, HEALING PATHWAYS, RITUAL REPAIR, RESONANCE PROFILE`,
};

type PromptKey = string;

function makeKey(categoryId: string, typeId: string): PromptKey {
  return `${categoryId}:${typeId}`;
}

function makePhaseKey(categoryId: string, typeId: string, phaseId: string): PromptKey {
  return `${categoryId}:${typeId}:${phaseId}`;
}

const SPECIALIZED_PROMPT_REGISTRY: Record<PromptKey, string> = {
  [makeKey("psychology", "music-psych")]: MUSIC_PSYCH_SYSTEM_PROMPT,
};

for (const [phaseId, prompt] of Object.entries(PSYCH_PHASE_PROMPTS)) {
  SPECIALIZED_PROMPT_REGISTRY[makePhaseKey("psychology", "music-psych", phaseId)] = prompt;
}

const DOMAIN_CONTEXTS: Record<string, string> = {
  psychology:
    "You are analysing content through a psychological lens. Ground all observations in psychological constructs: defense mechanisms, cognitive patterns, developmental signals, emotional architecture, identity formation, and attachment dynamics. Every analytical section must produce psychologically meaningful output anchored to the specific input content.",
  relationships:
    "You are analysing content through a relational dynamics lens. Ground all observations in attachment theory, power dynamics, conflict cycles, emotional bids, boundary patterns, and relational identity. Every analytical section must produce relationally meaningful output anchored to the specific input content.",
  "self-reflection":
    "You are analysing content through a personal growth and self-analysis lens. Ground all observations in growth patterns, narrative identity, emotional evolution, self-concept formation, and developmental trajectories. Every analytical section must produce personally meaningful output anchored to the specific input content.",
  creativity:
    "You are analysing content through a creative and artistic interpretation lens. Ground all observations in symbolic weight, thematic resonance, audience emotional targeting, artistic intent, and creative expression dynamics. Every analytical section must produce creatively meaningful output anchored to the specific input content.",
  patterns:
    "You are analysing content through a pattern and symbol detection lens. Ground all observations in archetypal patterns, symbolic resonance, recurring structural motifs, sentiment layering, and narrative trend analysis. Every analytical section must produce pattern-meaningful output anchored to the specific input content.",
  advanced:
    "You are analysing content through a deep cognitive and archetypal lens. Ground all observations in archetypal frameworks, cultural narrative structures, mythological resonance, cognitive architecture, and motivational depth analysis. Every analytical section must produce cognitively meaningful output anchored to the specific input content.",
  communication:
    "You are analysing content through a rhetoric and communication lens. Ground all observations in rhetorical strategy, framing techniques, persuasion architecture, discourse analysis, and communicative intent. Every analytical section must produce rhetorically meaningful output anchored to the specific input content.",
  deception:
    "You are analysing content through a deception detection and intent analysis lens. Ground all observations in credibility markers, contradiction mapping, evidence integrity, manipulation indicators, and concealment patterns. Every analytical section must produce investigatively meaningful output anchored to the specific input content.",
  narratives:
    "You are analysing content through a narrative and media analysis lens. Ground all observations in narrative structure, framing bias, propaganda techniques, story architecture, and media manipulation patterns. Every analytical section must produce narratively meaningful output anchored to the specific input content.",
  strategy:
    "You are analysing content through a strategy and power dynamics lens. Ground all observations in power mapping, leverage identification, escalation dynamics, strategic positioning, and influence architecture. Every analytical section must produce strategically meaningful output anchored to the specific input content.",
  investigation:
    "You are analysing content through an investigative and evidentiary lens. Ground all observations in credibility assessment, timeline consistency, evidence integrity, witness reliability, and statement analysis. Every analytical section must produce investigatively meaningful output anchored to the specific input content.",
  logic:
    "You are analysing content through a logic and argument evaluation lens. Ground all observations in argument structure, reasoning integrity, logical consistency, fallacy detection, and evidential support. Every analytical section must produce logically meaningful output anchored to the specific input content.",
  research:
    "You are analysing content through a research verification and reliability lens. Ground all observations in source reliability, claim verification, methodological integrity, citation accuracy, and information quality. Every analytical section must produce research-meaningful output anchored to the specific input content.",
};

type HeadingMap = Record<string, string>;
type PhaseHeadingMap = Record<string, HeadingMap>;
type CategoryHeadingMaps = Record<string, PhaseHeadingMap>;

const DOMAIN_HEADING_MAPS: CategoryHeadingMaps = {
  psychology: {
    phase_2: {
      "IRONY AND CONTRADICTION": "COGNITIVE DISSONANCE MARKERS",
      "NOSTALGIA AND MEMORY": "ATTACHMENT AND LOSS SIGNALS",
      "IDENTITY SUBTEXT": "IDENTITY ARCHITECTURE",
      "PROTEST AND DEFIANCE": "RESISTANCE AND AUTONOMY PATTERNS",
      "METAPHORICAL CONTENT": "SYMBOLIC COMMUNICATION",
      "EMOTIONAL PROJECTION": "EMOTIONAL PROJECTION PATTERNS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY EMOTIONAL REGISTER",
      "SECONDARY TONES": "SECONDARY EMOTIONAL REGISTERS",
      "EMOTIONAL ARC": "EMOTIONAL TRAJECTORY",
      "RESONANCE FREQUENCY": "PSYCHOLOGICAL RESONANCE DEPTH",
      "AUDIENCE PROFILE": "SUBJECT PSYCHOLOGICAL PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "BOUNDARY AND NORM ANALYSIS",
      "RISK SCORE": "PSYCHOLOGICAL RISK INDICATORS",
      "PROTECTED EXPRESSION": "PROTECTED PSYCHOLOGICAL EXPRESSION",
      "TRANSFORMATION DEFENSES": "DEFENSE MECHANISM ARCHITECTURE",
      "PLATFORM SURVIVABILITY": "THERAPEUTIC FRAME INTEGRITY",
    },
    phase_6: {
      "IDENTITY TIER": "PSYCHOLOGICAL IDENTITY PROFILE",
      "IDENTITY SIGNALS": "IDENTITY FORMATION SIGNALS",
      "VOICE CONSTRAINTS": "EXPRESSION CONSTRAINTS",
      "ALIGNMENT MAP": "INTERNAL ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "IDENTITY COHERENCE AUDIT",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "PSYCHOLOGICAL DEFENSE MECHANISMS",
      "IDENTITY PROTECTION": "IDENTITY BOUNDARY PROTECTION",
      "REPRESENTATION SAFETY": "REPRESENTATION INTEGRITY",
    },
  },

  relationships: {
    phase_2: {
      "IRONY AND CONTRADICTION": "CONTRADICTORY RELATIONAL DYNAMICS",
      "NOSTALGIA AND MEMORY": "ATTACHMENT HISTORY SIGNALS",
      "IDENTITY SUBTEXT": "RELATIONAL IDENTITY PATTERNS",
      "PROTEST AND DEFIANCE": "POWER RESISTANCE AND BOUNDARIES",
      "METAPHORICAL CONTENT": "RELATIONAL METAPHORS",
      "EMOTIONAL PROJECTION": "EMOTIONAL TRANSFER PATTERNS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY RELATIONAL TONE",
      "SECONDARY TONES": "SECONDARY RELATIONAL TONES",
      "EMOTIONAL ARC": "RELATIONAL EMOTIONAL CYCLE",
      "RESONANCE FREQUENCY": "ATTACHMENT RESONANCE DEPTH",
      "AUDIENCE PROFILE": "RELATIONAL DYNAMIC PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "BOUNDARY VIOLATION ASSESSMENT",
      "RISK SCORE": "RELATIONAL RISK INDICATORS",
      "PROTECTED EXPRESSION": "PROTECTED EMOTIONAL EXPRESSION",
      "TRANSFORMATION DEFENSES": "RELATIONAL DEFENSE STRATEGIES",
      "PLATFORM SURVIVABILITY": "RELATIONSHIP SUSTAINABILITY ASSESSMENT",
    },
    phase_6: {
      "IDENTITY TIER": "RELATIONAL IDENTITY PROFILE",
      "IDENTITY SIGNALS": "ATTACHMENT IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "RELATIONAL VOICE PATTERNS",
      "ALIGNMENT MAP": "RELATIONSHIP ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "RELATIONAL REPRESENTATION AUDIT",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "EMOTIONAL DEFENSE PATTERNS",
      "IDENTITY PROTECTION": "RELATIONAL IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "ATTACHMENT SAFETY ASSESSMENT",
    },
  },

  "self-reflection": {
    phase_2: {
      "IRONY AND CONTRADICTION": "INTERNAL CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "MEMORY AND NOSTALGIA PATTERNS",
      "IDENTITY SUBTEXT": "SELF-CONCEPT SIGNALS",
      "PROTEST AND DEFIANCE": "RESISTANCE AND GROWTH BARRIERS",
      "METAPHORICAL CONTENT": "METAPHORICAL SELF-EXPRESSION",
      "EMOTIONAL PROJECTION": "EMOTIONAL DISPLACEMENT PATTERNS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY EMOTIONAL STATE",
      "SECONDARY TONES": "SECONDARY EMOTIONAL STATES",
      "EMOTIONAL ARC": "GROWTH TRAJECTORY",
      "RESONANCE FREQUENCY": "SELF-AWARENESS DEPTH",
      "AUDIENCE PROFILE": "DEVELOPMENTAL PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "GROWTH BARRIER ANALYSIS",
      "RISK SCORE": "SELF-AWARENESS RISK INDICATORS",
      "PROTECTED EXPRESSION": "PROTECTED SELF-EXPRESSION",
      "TRANSFORMATION DEFENSES": "PSYCHOLOGICAL DEFENSE PATTERNS",
      "PLATFORM SURVIVABILITY": "PERSONAL RESILIENCE ASSESSMENT",
    },
    phase_6: {
      "IDENTITY TIER": "SELF-CONCEPT PROFILE",
      "IDENTITY SIGNALS": "IDENTITY EVOLUTION SIGNALS",
      "VOICE CONSTRAINTS": "NARRATIVE VOICE PATTERNS",
      "ALIGNMENT MAP": "SELF-ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "SELF-REPRESENTATION AUDIT",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "EMOTIONAL SELF-PROTECTION PATTERNS",
      "IDENTITY PROTECTION": "SELF-CONCEPT PROTECTION",
      "REPRESENTATION SAFETY": "SELF-REPRESENTATION INTEGRITY",
    },
  },

  creativity: {
    phase_2: {
      "IRONY AND CONTRADICTION": "IRONY AND CONTRADICTION",
      "NOSTALGIA AND MEMORY": "NOSTALGIA AND MEMORY",
      "IDENTITY SUBTEXT": "IDENTITY SUBTEXT",
      "PROTEST AND DEFIANCE": "PROTEST AND DEFIANCE",
      "METAPHORICAL CONTENT": "METAPHORICAL CONTENT",
      "EMOTIONAL PROJECTION": "EMOTIONAL PROJECTION",
    },
    phase_3: {
      "AUDIENCE PROFILE": "AUDIENCE EMOTIONAL PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "RECEPTION RISK PROFILE",
      "RISK SCORE": "CREATIVE RISK SCORE",
      "PROTECTED EXPRESSION": "ARTISTIC EXPRESSION STATUS",
      "TRANSFORMATION DEFENSES": "CREATIVE TRANSFORMATION ANALYSIS",
      "PLATFORM SURVIVABILITY": "AUDIENCE RECEPTION RESILIENCE",
    },
    phase_6: {
      "IDENTITY TIER": "ARTISTIC IDENTITY PROFILE",
      "IDENTITY SIGNALS": "CREATIVE IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "ARTISTIC VOICE CONSTRAINTS",
      "ALIGNMENT MAP": "CREATIVE ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "ARTISTIC INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "INTERPRETIVE SUMMARY",
      "TITLE SUGGESTIONS": "THEMATIC TITLES",
      "COPY VARIANT A": "INTERPRETATION VARIANT A",
      "COPY VARIANT B": "INTERPRETATION VARIANT B",
      "COPY VARIANT C": "INTERPRETATION VARIANT C",
      "TAGLINES": "RESONANCE STATEMENTS",
    },
    phase_12: {
      "MARKETING VOICE": "INTERPRETIVE VOICE",
      "AUDIENCE SEGMENTS": "AUDIENCE EMOTIONAL SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL TONE VARIANTS",
      "RESONANCE PREDICTIONS": "EMOTIONAL IMPACT PREDICTIONS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "RECEPTION RISK ASSESSMENT",
      "PLATFORM RISK MAP": "CONTEXTUAL RISK MAP",
      "COLD LISTING STRATEGY": "AUDIENCE ENGAGEMENT STRATEGY",
      "SUPPRESSION OVERRIDES": "CREATIVE RESILIENCE FACTORS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "CREATIVE EMOTIONAL SAFEGUARDS",
      "IDENTITY PROTECTION": "ARTISTIC IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "CREATIVE REPRESENTATION INTEGRITY",
    },
  },

  patterns: {
    phase_2: {
      "IRONY AND CONTRADICTION": "CONTRADICTORY PATTERNS",
      "NOSTALGIA AND MEMORY": "TEMPORAL AND MEMORY PATTERNS",
      "IDENTITY SUBTEXT": "IDENTITY PATTERN SIGNALS",
      "PROTEST AND DEFIANCE": "COUNTER-PATTERN ELEMENTS",
      "METAPHORICAL CONTENT": "SYMBOLIC PATTERN LANGUAGE",
      "EMOTIONAL PROJECTION": "EMOTIONAL PATTERN PROJECTION",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY PATTERN FREQUENCY",
      "SECONDARY TONES": "SECONDARY PATTERN FREQUENCIES",
      "EMOTIONAL ARC": "PATTERN EVOLUTION ARC",
      "RESONANCE FREQUENCY": "SYMBOLIC RESONANCE DEPTH",
      "AUDIENCE PROFILE": "PATTERN IMPACT PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "SYMBOLIC BOUNDARY ANALYSIS",
      "RISK SCORE": "PATTERN DISRUPTION RISK",
      "PROTECTED EXPRESSION": "PROTECTED SYMBOLIC EXPRESSION",
      "TRANSFORMATION DEFENSES": "SYMBOLIC TRANSFORMATION PATHWAYS",
      "PLATFORM SURVIVABILITY": "PATTERN PERSISTENCE ASSESSMENT",
    },
    phase_6: {
      "IDENTITY TIER": "ARCHETYPAL IDENTITY PROFILE",
      "IDENTITY SIGNALS": "SYMBOLIC IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "SYMBOLIC VOICE PATTERNS",
      "ALIGNMENT MAP": "ARCHETYPAL ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "SYMBOLIC INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "PATTERN SYNTHESIS",
      "TITLE SUGGESTIONS": "PATTERN FRAMEWORK TITLES",
      "COPY VARIANT A": "PATTERN READING A",
      "COPY VARIANT B": "PATTERN READING B",
      "COPY VARIANT C": "PATTERN READING C",
      "TAGLINES": "SYMBOLIC ANCHORS",
    },
    phase_12: {
      "MARKETING VOICE": "ANALYTICAL VOICE",
      "AUDIENCE SEGMENTS": "PATTERN AUDIENCE SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL ANALYTICAL VARIANTS",
      "RESONANCE PREDICTIONS": "PATTERN RESONANCE PREDICTIONS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "INTERPRETATION CHALLENGE SCORE",
      "PLATFORM RISK MAP": "ANALYTICAL RISK MAP",
      "COLD LISTING STRATEGY": "PATTERN PRESENTATION STRATEGY",
      "SUPPRESSION OVERRIDES": "ANALYTICAL RESILIENCE FACTORS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "SYMBOLIC DEFENSE PATTERNS",
      "IDENTITY PROTECTION": "ARCHETYPAL IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "SYMBOLIC SAFETY ASSESSMENT",
    },
  },

  advanced: {
    phase_2: {
      "IRONY AND CONTRADICTION": "ARCHETYPAL CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "COLLECTIVE MEMORY AND NOSTALGIA",
      "IDENTITY SUBTEXT": "DEEP IDENTITY CURRENTS",
      "PROTEST AND DEFIANCE": "COUNTER-CULTURAL RESISTANCE",
      "METAPHORICAL CONTENT": "MYTHOLOGICAL AND METAPHORICAL LAYERS",
      "EMOTIONAL PROJECTION": "ARCHETYPAL EMOTIONAL PROJECTION",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY COGNITIVE REGISTER",
      "SECONDARY TONES": "SECONDARY COGNITIVE REGISTERS",
      "EMOTIONAL ARC": "COGNITIVE EVOLUTION ARC",
      "RESONANCE FREQUENCY": "ARCHETYPAL RESONANCE DEPTH",
      "AUDIENCE PROFILE": "COGNITIVE FRAMEWORK PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "COGNITIVE BOUNDARY ANALYSIS",
      "RISK SCORE": "FRAMEWORK DISRUPTION RISK",
      "PROTECTED EXPRESSION": "PROTECTED ARCHETYPAL EXPRESSION",
      "TRANSFORMATION DEFENSES": "COGNITIVE TRANSFORMATION PATHWAYS",
      "PLATFORM SURVIVABILITY": "FRAMEWORK PERSISTENCE ASSESSMENT",
    },
    phase_6: {
      "IDENTITY TIER": "COGNITIVE IDENTITY PROFILE",
      "IDENTITY SIGNALS": "ARCHETYPAL IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "COGNITIVE VOICE PATTERNS",
      "ALIGNMENT MAP": "COGNITIVE ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "COGNITIVE INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "COGNITIVE SYNTHESIS",
      "TITLE SUGGESTIONS": "FRAMEWORK TITLES",
      "COPY VARIANT A": "ANALYTICAL LENS A",
      "COPY VARIANT B": "ANALYTICAL LENS B",
      "COPY VARIANT C": "ANALYTICAL LENS C",
      "TAGLINES": "INSIGHT STATEMENTS",
    },
    phase_12: {
      "MARKETING VOICE": "COGNITIVE VOICE",
      "AUDIENCE SEGMENTS": "FRAMEWORK AUDIENCE SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL ANALYTICAL VARIANTS",
      "RESONANCE PREDICTIONS": "FRAMEWORK RESONANCE PREDICTIONS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "COGNITIVE CHALLENGE SCORE",
      "PLATFORM RISK MAP": "FRAMEWORK RISK MAP",
      "COLD LISTING STRATEGY": "FRAMEWORK PRESENTATION STRATEGY",
      "SUPPRESSION OVERRIDES": "COGNITIVE RESILIENCE FACTORS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "COGNITIVE DEFENSE PATTERNS",
      "IDENTITY PROTECTION": "ARCHETYPAL IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "COGNITIVE SAFETY ASSESSMENT",
    },
  },

  communication: {
    phase_2: {
      "IRONY AND CONTRADICTION": "RHETORICAL CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "HISTORICAL AND MEMORY FRAMING",
      "IDENTITY SUBTEXT": "IDENTITY POSITIONING SIGNALS",
      "PROTEST AND DEFIANCE": "OPPOSITIONAL FRAMING",
      "METAPHORICAL CONTENT": "FIGURATIVE LANGUAGE ANALYSIS",
      "EMOTIONAL PROJECTION": "EMOTIONAL PERSUASION MAPPING",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY RHETORICAL TONE",
      "SECONDARY TONES": "SECONDARY RHETORICAL MODES",
      "EMOTIONAL ARC": "PERSUASION ARC",
      "RESONANCE FREQUENCY": "AUDIENCE RESONANCE MAPPING",
      "AUDIENCE PROFILE": "TARGET AUDIENCE PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "FRAMING RISK ASSESSMENT",
      "RISK SCORE": "RHETORICAL RISK SCORE",
      "PROTECTED EXPRESSION": "PROTECTED SPEECH ANALYSIS",
      "TRANSFORMATION DEFENSES": "REFRAMING DEFENSES",
      "PLATFORM SURVIVABILITY": "MESSAGE DURABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "RHETORICAL IDENTITY PROFILE",
      "IDENTITY SIGNALS": "COMMUNICATOR IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "VOICE AND REGISTER ANALYSIS",
      "ALIGNMENT MAP": "RHETORICAL ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "COMMUNICATION INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "COMMUNICATION ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "ANALYTICAL FRAMEWORK TITLES",
      "COPY VARIANT A": "RHETORICAL ANALYSIS A",
      "COPY VARIANT B": "RHETORICAL ANALYSIS B",
      "COPY VARIANT C": "RHETORICAL ANALYSIS C",
      "TAGLINES": "KEY RHETORICAL INSIGHTS",
    },
    phase_8: {
      "UWP TAGS": "RHETORICAL CLASSIFICATION TAGS",
      "STEALTH TAGS": "IMPLICIT FRAMING TAGS",
      "WIX TAGS": "DISCOURSE CATEGORY TAGS",
      "INSTAGRAM TAGS": "COMMUNICATION PATTERN TAGS",
      "LEGAL SAFETY NOTES": "FRAMING SAFETY NOTES",
      "SUBSTITUTION LOG": "REFRAMING LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "INFLUENCE PATHWAY SIMULATION",
      "DISCOVERY FORECAST": "MESSAGE REACH FORECAST",
      "SUPPRESSION RISK": "RECEPTION RISK",
      "COLD LISTING SCORE": "MESSAGE PENETRATION SCORE",
      "PLATFORM REACH": "DISCOURSE REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP ANALYSIS PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT ANALYSES",
      "FEEDBACK LOOP": "ANALYTICAL FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "ANALYSIS COMPILATION",
      "PRIORITY WEIGHTS": "ANALYTICAL PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "FINDINGS STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "ANALYTICAL VOICE",
      "AUDIENCE SEGMENTS": "STAKEHOLDER SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL PRESENTATION VARIANTS",
      "RESONANCE PREDICTIONS": "IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "AMBIGUITY MAP",
      "SYMBOLIC SUBSTITUTIONS": "INTERPRETIVE SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "CONTEXTUAL APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "DISCOURSE CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "ANALYTICAL SUMMARY",
      "SEARCH TITLE": "ANALYSIS TITLE",
      "CULTURAL KEYWORDS": "CULTURAL CONTEXT KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED CLASSIFICATION TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "RECEPTION RISK ASSESSMENT",
      "PLATFORM RISK MAP": "CONTEXTUAL RISK MAP",
      "COLD LISTING STRATEGY": "MESSAGE DURABILITY STRATEGY",
      "SUPPRESSION OVERRIDES": "COMMUNICATION RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE ANALYSES",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED CONTEXT APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "RHETORICAL DEFENSE MECHANISMS",
      "IDENTITY PROTECTION": "COMMUNICATOR IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "MESSAGE SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "COMMUNICATION CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL INFLUENCE WEIGHTS",
      "DISTRIBUTION PRIORITIES": "DISSEMINATION PRIORITIES",
      "ADAPTATION NOTES": "CONTEXTUAL ADAPTATION NOTES",
    },
  },

  deception: {
    phase_2: {
      "IRONY AND CONTRADICTION": "CONTRADICTION MAPPING",
      "NOSTALGIA AND MEMORY": "CONSISTENCY WITH PRIOR CLAIMS",
      "IDENTITY SUBTEXT": "CONCEALED IDENTITY SIGNALS",
      "PROTEST AND DEFIANCE": "RESISTANCE AND DEFLECTION PATTERNS",
      "METAPHORICAL CONTENT": "CODED LANGUAGE ANALYSIS",
      "EMOTIONAL PROJECTION": "EMOTIONAL LEAKAGE INDICATORS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY AFFECT DISPLAY",
      "SECONDARY TONES": "SECONDARY AFFECT SIGNALS",
      "EMOTIONAL ARC": "EMOTIONAL CONSISTENCY ARC",
      "RESONANCE FREQUENCY": "CREDIBILITY RESONANCE",
      "AUDIENCE PROFILE": "SUBJECT BEHAVIORAL PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "CREDIBILITY ASSESSMENT",
      "RISK SCORE": "DECEPTION RISK SCORE",
      "PROTECTED EXPRESSION": "CONTESTED CLAIMS",
      "TRANSFORMATION DEFENSES": "DEFENSE AND JUSTIFICATION ANALYSIS",
      "PLATFORM SURVIVABILITY": "NARRATIVE SURVIVABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "PERSONA ASSESSMENT",
      "IDENTITY SIGNALS": "IDENTITY CONCEALMENT SIGNALS",
      "VOICE CONSTRAINTS": "VOICE INCONSISTENCIES",
      "ALIGNMENT MAP": "IDENTITY ALIGNMENT ANALYSIS",
      "REPRESENTATION AUDIT": "PERSONA INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "DECEPTION ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "ANALYTICAL FRAMEWORK TITLES",
      "COPY VARIANT A": "CREDIBILITY ASSESSMENT A",
      "COPY VARIANT B": "CREDIBILITY ASSESSMENT B",
      "COPY VARIANT C": "CREDIBILITY ASSESSMENT C",
      "TAGLINES": "KEY DECEPTION INDICATORS",
    },
    phase_8: {
      "UWP TAGS": "DECEPTION CLASSIFICATION TAGS",
      "STEALTH TAGS": "CONCEALMENT PATTERN TAGS",
      "WIX TAGS": "BEHAVIORAL INDICATOR TAGS",
      "INSTAGRAM TAGS": "DECEPTION SIGNAL TAGS",
      "LEGAL SAFETY NOTES": "ASSESSMENT SAFETY NOTES",
      "SUBSTITUTION LOG": "INDICATOR REFINEMENT LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "DECEPTION IMPACT SIMULATION",
      "DISCOVERY FORECAST": "DETECTION PROBABILITY FORECAST",
      "SUPPRESSION RISK": "CONCEALMENT DURABILITY",
      "COLD LISTING SCORE": "DECEPTION COMPLEXITY SCORE",
      "PLATFORM REACH": "DECEPTION REACH ASSESSMENT",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP INVESTIGATION PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT INVESTIGATIONS",
      "FEEDBACK LOOP": "INVESTIGATIVE FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "DETECTION REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "INVESTIGATION COMPILATION",
      "PRIORITY WEIGHTS": "EVIDENCE PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "FINDINGS STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "INVESTIGATIVE VOICE",
      "AUDIENCE SEGMENTS": "STAKEHOLDER SEGMENTS",
      "PLATFORM TONE VARIANTS": "REPORTING TONE VARIANTS",
      "RESONANCE PREDICTIONS": "IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "UNKNOWN ELEMENT REGISTRY",
      "SYMBOLIC SUBSTITUTIONS": "INTERPRETIVE SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "CONTEXTUAL APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "INVESTIGATION CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "INVESTIGATION SUMMARY",
      "SEARCH TITLE": "INVESTIGATION TITLE",
      "CULTURAL KEYWORDS": "CONTEXTUAL KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED DETECTION TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "CONCEALMENT RISK ASSESSMENT",
      "PLATFORM RISK MAP": "DECEPTION VECTOR MAP",
      "COLD LISTING STRATEGY": "DETECTION STRATEGY",
      "SUPPRESSION OVERRIDES": "DECEPTION COUNTERMEASURES",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE SCENARIOS",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED DETECTION APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT DECEPTION VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "DECEPTIVE DEFENSE MECHANISMS",
      "IDENTITY PROTECTION": "PERSONA PROTECTION ANALYSIS",
      "REPRESENTATION SAFETY": "CREDIBILITY SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "INFORMATION CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL CREDIBILITY WEIGHTS",
      "DISTRIBUTION PRIORITIES": "INFORMATION FLOW PRIORITIES",
      "ADAPTATION NOTES": "CONTEXTUAL ASSESSMENT NOTES",
    },
  },

  narratives: {
    phase_2: {
      "IRONY AND CONTRADICTION": "NARRATIVE CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "NOSTALGIC AND MEMORY FRAMING",
      "IDENTITY SUBTEXT": "IDENTITY CONSTRUCTION",
      "PROTEST AND DEFIANCE": "COUNTER-NARRATIVE ELEMENTS",
      "METAPHORICAL CONTENT": "METAPHORICAL NARRATIVE DEVICES",
      "EMOTIONAL PROJECTION": "EMOTIONAL NARRATIVE PROJECTION",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY NARRATIVE TONE",
      "SECONDARY TONES": "SECONDARY NARRATIVE REGISTERS",
      "EMOTIONAL ARC": "NARRATIVE ARC MAPPING",
      "RESONANCE FREQUENCY": "NARRATIVE RESONANCE DEPTH",
      "AUDIENCE PROFILE": "NARRATIVE AUDIENCE PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "NARRATIVE RISK ASSESSMENT",
      "RISK SCORE": "FRAMING RISK SCORE",
      "PROTECTED EXPRESSION": "PROTECTED NARRATIVE ELEMENTS",
      "TRANSFORMATION DEFENSES": "NARRATIVE DEFENSE STRUCTURES",
      "PLATFORM SURVIVABILITY": "NARRATIVE DURABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "NARRATIVE IDENTITY PROFILE",
      "IDENTITY SIGNALS": "NARRATOR IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "NARRATIVE VOICE CONSTRAINTS",
      "ALIGNMENT MAP": "NARRATIVE ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "NARRATIVE INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "NARRATIVE ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "ANALYTICAL FRAMEWORK TITLES",
      "COPY VARIANT A": "NARRATIVE READING A",
      "COPY VARIANT B": "NARRATIVE READING B",
      "COPY VARIANT C": "NARRATIVE READING C",
      "TAGLINES": "KEY NARRATIVE INSIGHTS",
    },
    phase_8: {
      "UWP TAGS": "NARRATIVE CLASSIFICATION TAGS",
      "STEALTH TAGS": "IMPLICIT FRAMING TAGS",
      "WIX TAGS": "NARRATIVE CATEGORY TAGS",
      "INSTAGRAM TAGS": "NARRATIVE PATTERN TAGS",
      "LEGAL SAFETY NOTES": "FRAMING SAFETY NOTES",
      "SUBSTITUTION LOG": "REFRAMING LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "NARRATIVE INFLUENCE SIMULATION",
      "DISCOVERY FORECAST": "NARRATIVE REACH FORECAST",
      "SUPPRESSION RISK": "NARRATIVE SUPPRESSION RISK",
      "COLD LISTING SCORE": "NARRATIVE PENETRATION SCORE",
      "PLATFORM REACH": "NARRATIVE REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP ANALYSIS PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT ANALYSES",
      "FEEDBACK LOOP": "ANALYTICAL FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "ANALYSIS COMPILATION",
      "PRIORITY WEIGHTS": "ANALYTICAL PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "FINDINGS STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "ANALYTICAL VOICE",
      "AUDIENCE SEGMENTS": "NARRATIVE AUDIENCE SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL PRESENTATION VARIANTS",
      "RESONANCE PREDICTIONS": "NARRATIVE IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "AMBIGUITY MAP",
      "SYMBOLIC SUBSTITUTIONS": "NARRATIVE SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "CONTEXTUAL APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "NARRATIVE CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "NARRATIVE ANALYSIS SUMMARY",
      "SEARCH TITLE": "ANALYSIS TITLE",
      "CULTURAL KEYWORDS": "CULTURAL NARRATIVE KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED NARRATIVE TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "NARRATIVE VULNERABILITY SCORE",
      "PLATFORM RISK MAP": "NARRATIVE RISK MAP",
      "COLD LISTING STRATEGY": "NARRATIVE DURABILITY STRATEGY",
      "SUPPRESSION OVERRIDES": "NARRATIVE RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE NARRATIVES",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED NARRATIVE APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT NARRATIVE VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "NARRATIVE DEFENSE MECHANISMS",
      "IDENTITY PROTECTION": "NARRATOR IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "NARRATIVE SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "MEDIA CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL INFLUENCE WEIGHTS",
      "DISTRIBUTION PRIORITIES": "NARRATIVE DISTRIBUTION PRIORITIES",
      "ADAPTATION NOTES": "MEDIA ADAPTATION NOTES",
    },
  },

  strategy: {
    phase_2: {
      "IRONY AND CONTRADICTION": "STRATEGIC CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "HISTORICAL LEVERAGE ANALYSIS",
      "IDENTITY SUBTEXT": "STRATEGIC IDENTITY AND POSITIONING",
      "PROTEST AND DEFIANCE": "RESISTANCE AND ESCALATION DYNAMICS",
      "METAPHORICAL CONTENT": "STRATEGIC METAPHOR AND FRAMING",
      "EMOTIONAL PROJECTION": "EMOTIONAL POWER DYNAMICS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY STRATEGIC POSTURE",
      "SECONDARY TONES": "SECONDARY TACTICAL TONES",
      "EMOTIONAL ARC": "ESCALATION ARC",
      "RESONANCE FREQUENCY": "POWER RESONANCE DEPTH",
      "AUDIENCE PROFILE": "STAKEHOLDER PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "STRATEGIC RISK ASSESSMENT",
      "RISK SCORE": "TACTICAL RISK SCORE",
      "PROTECTED EXPRESSION": "PROTECTED STRATEGIC POSITIONS",
      "TRANSFORMATION DEFENSES": "DEFENSIVE POSITIONING ANALYSIS",
      "PLATFORM SURVIVABILITY": "STRATEGY SURVIVABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "STRATEGIC IDENTITY PROFILE",
      "IDENTITY SIGNALS": "POWER IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "STRATEGIC VOICE CONSTRAINTS",
      "ALIGNMENT MAP": "STRATEGIC ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "STRATEGIC INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "STRATEGIC ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "STRATEGIC FRAMEWORK TITLES",
      "COPY VARIANT A": "STRATEGIC ASSESSMENT A",
      "COPY VARIANT B": "STRATEGIC ASSESSMENT B",
      "COPY VARIANT C": "STRATEGIC ASSESSMENT C",
      "TAGLINES": "KEY STRATEGIC INSIGHTS",
    },
    phase_8: {
      "UWP TAGS": "STRATEGIC CLASSIFICATION TAGS",
      "STEALTH TAGS": "IMPLICIT LEVERAGE TAGS",
      "WIX TAGS": "POWER DYNAMIC TAGS",
      "INSTAGRAM TAGS": "STRATEGIC PATTERN TAGS",
      "LEGAL SAFETY NOTES": "STRATEGIC SAFETY NOTES",
      "SUBSTITUTION LOG": "TACTICAL ADJUSTMENT LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "INFLUENCE PATHWAY SIMULATION",
      "DISCOVERY FORECAST": "STRATEGIC OUTCOME FORECAST",
      "SUPPRESSION RISK": "STRATEGY VULNERABILITY RISK",
      "COLD LISTING SCORE": "STRATEGIC DURABILITY SCORE",
      "PLATFORM REACH": "INFLUENCE REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP STRATEGY PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT MOVES",
      "FEEDBACK LOOP": "STRATEGIC FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "STRATEGY REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "STRATEGIC COMPILATION",
      "PRIORITY WEIGHTS": "STRATEGIC PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "STRATEGY STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "STRATEGIC VOICE",
      "AUDIENCE SEGMENTS": "STAKEHOLDER SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL STRATEGIC VARIANTS",
      "RESONANCE PREDICTIONS": "STRATEGIC IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "UNKNOWN VARIABLE MAP",
      "SYMBOLIC SUBSTITUTIONS": "STRATEGIC SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "TACTICAL APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "STRATEGIC CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "STRATEGIC SUMMARY",
      "SEARCH TITLE": "STRATEGY TITLE",
      "CULTURAL KEYWORDS": "CULTURAL CONTEXT KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED STRATEGIC TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "STRATEGY VULNERABILITY SCORE",
      "PLATFORM RISK MAP": "STRATEGIC RISK MAP",
      "COLD LISTING STRATEGY": "STRATEGY DURABILITY PLAN",
      "SUPPRESSION OVERRIDES": "STRATEGIC RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE SCENARIOS",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED STRATEGIC APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT STRATEGIC VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "STRATEGIC DEFENSE POSTURES",
      "IDENTITY PROTECTION": "STRATEGIC IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "POSITIONING SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "INFLUENCE CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL LEVERAGE WEIGHTS",
      "DISTRIBUTION PRIORITIES": "INFLUENCE DISTRIBUTION PRIORITIES",
      "ADAPTATION NOTES": "TACTICAL ADAPTATION NOTES",
    },
  },

  investigation: {
    phase_2: {
      "IRONY AND CONTRADICTION": "STATEMENT CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "TEMPORAL CONSISTENCY ANALYSIS",
      "IDENTITY SUBTEXT": "CONCEALED IDENTITY INDICATORS",
      "PROTEST AND DEFIANCE": "RESISTANCE AND EVASION PATTERNS",
      "METAPHORICAL CONTENT": "CODED AND INDIRECT LANGUAGE",
      "EMOTIONAL PROJECTION": "EMOTIONAL LEAKAGE INDICATORS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY STATEMENT TONE",
      "SECONDARY TONES": "SECONDARY BEHAVIORAL SIGNALS",
      "EMOTIONAL ARC": "CREDIBILITY ARC",
      "RESONANCE FREQUENCY": "EVIDENTIARY RESONANCE",
      "AUDIENCE PROFILE": "SUBJECT PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "CREDIBILITY AND CLAIM INTEGRITY",
      "RISK SCORE": "EVIDENCE RISK SCORE",
      "PROTECTED EXPRESSION": "CORROBORATED CLAIMS",
      "TRANSFORMATION DEFENSES": "ALIBI AND DEFENSE ANALYSIS",
      "PLATFORM SURVIVABILITY": "STATEMENT SURVIVABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "SUBJECT IDENTITY PROFILE",
      "IDENTITY SIGNALS": "IDENTITY VERIFICATION SIGNALS",
      "VOICE CONSTRAINTS": "STATEMENT VOICE ANALYSIS",
      "ALIGNMENT MAP": "IDENTITY CONSISTENCY MAP",
      "REPRESENTATION AUDIT": "IDENTITY VERIFICATION AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "INVESTIGATION SUMMARY",
      "TITLE SUGGESTIONS": "CASE FRAMEWORK TITLES",
      "COPY VARIANT A": "EVIDENCE ASSESSMENT A",
      "COPY VARIANT B": "EVIDENCE ASSESSMENT B",
      "COPY VARIANT C": "EVIDENCE ASSESSMENT C",
      "TAGLINES": "KEY EVIDENTIARY FINDINGS",
    },
    phase_8: {
      "UWP TAGS": "EVIDENCE CLASSIFICATION TAGS",
      "STEALTH TAGS": "CONCEALED EVIDENCE TAGS",
      "WIX TAGS": "CASE CATEGORY TAGS",
      "INSTAGRAM TAGS": "INVESTIGATION PATTERN TAGS",
      "LEGAL SAFETY NOTES": "EVIDENTIARY SAFETY NOTES",
      "SUBSTITUTION LOG": "EVIDENCE REFINEMENT LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "INVESTIGATION PATHWAY SIMULATION",
      "DISCOVERY FORECAST": "EVIDENCE DISCOVERY FORECAST",
      "SUPPRESSION RISK": "EVIDENCE SUPPRESSION RISK",
      "COLD LISTING SCORE": "CASE STRENGTH SCORE",
      "PLATFORM REACH": "INVESTIGATION REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP INVESTIGATION LEADS",
      "CTA VARIANTS": "RECOMMENDED NEXT INVESTIGATIVE STEPS",
      "FEEDBACK LOOP": "INVESTIGATIVE FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "INVESTIGATION REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "EVIDENCE COMPILATION",
      "PRIORITY WEIGHTS": "EVIDENCE PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "CASE FILE STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "INVESTIGATIVE VOICE",
      "AUDIENCE SEGMENTS": "STAKEHOLDER SEGMENTS",
      "PLATFORM TONE VARIANTS": "REPORTING TONE VARIANTS",
      "RESONANCE PREDICTIONS": "EVIDENTIARY IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "UNKNOWN ELEMENT REGISTRY",
      "SYMBOLIC SUBSTITUTIONS": "INVESTIGATIVE SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "CASE APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "CASE CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "CASE SUMMARY",
      "SEARCH TITLE": "CASE TITLE",
      "CULTURAL KEYWORDS": "CONTEXTUAL KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED INVESTIGATIVE TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "EVIDENCE VULNERABILITY SCORE",
      "PLATFORM RISK MAP": "EVIDENTIARY RISK MAP",
      "COLD LISTING STRATEGY": "CASE PRESERVATION STRATEGY",
      "SUPPRESSION OVERRIDES": "EVIDENTIARY RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE SCENARIOS",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED INVESTIGATION APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT EVIDENCE VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "STATEMENT DEFENSE PATTERNS",
      "IDENTITY PROTECTION": "SUBJECT IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "EVIDENTIARY SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "INFORMATION CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL RELIABILITY WEIGHTS",
      "DISTRIBUTION PRIORITIES": "INFORMATION FLOW PRIORITIES",
      "ADAPTATION NOTES": "CONTEXTUAL INVESTIGATION NOTES",
    },
  },

  logic: {
    phase_2: {
      "IRONY AND CONTRADICTION": "LOGICAL CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "PRECEDENT AND REFERENCE ANALYSIS",
      "IDENTITY SUBTEXT": "AUTHOR POSITIONING ANALYSIS",
      "PROTEST AND DEFIANCE": "COUNTER-ARGUMENT ANALYSIS",
      "METAPHORICAL CONTENT": "FIGURATIVE REASONING PATTERNS",
      "EMOTIONAL PROJECTION": "EMOTIONAL BIAS INDICATORS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY ARGUMENT TONE",
      "SECONDARY TONES": "SECONDARY REASONING MODES",
      "EMOTIONAL ARC": "LOGICAL PROGRESSION",
      "RESONANCE FREQUENCY": "ARGUMENT RESONANCE DEPTH",
      "AUDIENCE PROFILE": "AUDIENCE RECEPTIVITY PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "ARGUMENT VULNERABILITY ASSESSMENT",
      "RISK SCORE": "LOGICAL RISK SCORE",
      "PROTECTED EXPRESSION": "VALID REASONING CLAIMS",
      "TRANSFORMATION DEFENSES": "LOGICAL DEFENSE STRUCTURES",
      "PLATFORM SURVIVABILITY": "ARGUMENT DURABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "ARGUMENTATIVE IDENTITY PROFILE",
      "IDENTITY SIGNALS": "REASONING IDENTITY SIGNALS",
      "VOICE CONSTRAINTS": "LOGICAL VOICE CONSTRAINTS",
      "ALIGNMENT MAP": "ARGUMENT ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "REASONING INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "LOGICAL ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "ANALYTICAL FRAMEWORK TITLES",
      "COPY VARIANT A": "ARGUMENT ASSESSMENT A",
      "COPY VARIANT B": "ARGUMENT ASSESSMENT B",
      "COPY VARIANT C": "ARGUMENT ASSESSMENT C",
      "TAGLINES": "KEY LOGICAL FINDINGS",
    },
    phase_8: {
      "UWP TAGS": "ARGUMENT CLASSIFICATION TAGS",
      "STEALTH TAGS": "IMPLICIT REASONING TAGS",
      "WIX TAGS": "LOGIC CATEGORY TAGS",
      "INSTAGRAM TAGS": "REASONING PATTERN TAGS",
      "LEGAL SAFETY NOTES": "LOGICAL SAFETY NOTES",
      "SUBSTITUTION LOG": "REASONING REFINEMENT LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "ARGUMENT INFLUENCE SIMULATION",
      "DISCOVERY FORECAST": "REASONING IMPACT FORECAST",
      "SUPPRESSION RISK": "ARGUMENT VULNERABILITY RISK",
      "COLD LISTING SCORE": "ARGUMENT STRENGTH SCORE",
      "PLATFORM REACH": "REASONING REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP ANALYSIS PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT ANALYSES",
      "FEEDBACK LOOP": "ANALYTICAL FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "REASONING REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "ANALYSIS COMPILATION",
      "PRIORITY WEIGHTS": "ANALYTICAL PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "FINDINGS STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "ANALYTICAL VOICE",
      "AUDIENCE SEGMENTS": "AUDIENCE REASONING SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL PRESENTATION VARIANTS",
      "RESONANCE PREDICTIONS": "ARGUMENT IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "ASSUMPTION MAP",
      "SYMBOLIC SUBSTITUTIONS": "LOGICAL SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "CONTEXTUAL APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "ARGUMENT CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "ARGUMENT ANALYSIS SUMMARY",
      "SEARCH TITLE": "ANALYSIS TITLE",
      "CULTURAL KEYWORDS": "CONTEXTUAL KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED REASONING TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "ARGUMENT VULNERABILITY SCORE",
      "PLATFORM RISK MAP": "LOGICAL RISK MAP",
      "COLD LISTING STRATEGY": "ARGUMENT DURABILITY STRATEGY",
      "SUPPRESSION OVERRIDES": "LOGICAL RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE ARGUMENTS",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED LOGICAL APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-CONTEXT ARGUMENT VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "LOGICAL DEFENSE MECHANISMS",
      "IDENTITY PROTECTION": "ARGUMENT IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "REASONING SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "DISCOURSE CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL REASONING WEIGHTS",
      "DISTRIBUTION PRIORITIES": "ARGUMENT DISTRIBUTION PRIORITIES",
      "ADAPTATION NOTES": "CONTEXTUAL REASONING NOTES",
    },
  },

  research: {
    phase_2: {
      "IRONY AND CONTRADICTION": "CLAIM CONTRADICTIONS",
      "NOSTALGIA AND MEMORY": "SOURCE HISTORY AND PROVENANCE",
      "IDENTITY SUBTEXT": "SOURCE POSITIONING ANALYSIS",
      "PROTEST AND DEFIANCE": "COUNTER-CLAIM PATTERNS",
      "METAPHORICAL CONTENT": "ANALOGICAL AND FIGURATIVE REASONING",
      "EMOTIONAL PROJECTION": "EMOTIONAL BIAS IN CLAIMS",
    },
    phase_3: {
      "PRIMARY TONE": "PRIMARY RESEARCH TONE",
      "SECONDARY TONES": "SECONDARY ANALYTICAL MODES",
      "EMOTIONAL ARC": "METHODOLOGICAL PROGRESSION",
      "RESONANCE FREQUENCY": "RESEARCH RESONANCE DEPTH",
      "AUDIENCE PROFILE": "RESEARCH AUDIENCE PROFILE",
    },
    phase_4: {
      "LEGAL TIER": "CLAIM INTEGRITY ASSESSMENT",
      "RISK SCORE": "RELIABILITY RISK SCORE",
      "PROTECTED EXPRESSION": "VERIFIED CLAIMS",
      "TRANSFORMATION DEFENSES": "SOURCE DEFENSE ANALYSIS",
      "PLATFORM SURVIVABILITY": "CLAIM DURABILITY",
    },
    phase_6: {
      "IDENTITY TIER": "SOURCE IDENTITY PROFILE",
      "IDENTITY SIGNALS": "AUTHORITY SIGNALS",
      "VOICE CONSTRAINTS": "SOURCE VOICE ANALYSIS",
      "ALIGNMENT MAP": "CLAIM ALIGNMENT MAP",
      "REPRESENTATION AUDIT": "SOURCE INTEGRITY AUDIT",
    },
    phase_7: {
      "PRIMARY DESCRIPTION": "RESEARCH ANALYSIS SUMMARY",
      "TITLE SUGGESTIONS": "ANALYTICAL FRAMEWORK TITLES",
      "COPY VARIANT A": "RELIABILITY ASSESSMENT A",
      "COPY VARIANT B": "RELIABILITY ASSESSMENT B",
      "COPY VARIANT C": "RELIABILITY ASSESSMENT C",
      "TAGLINES": "KEY RESEARCH FINDINGS",
    },
    phase_8: {
      "UWP TAGS": "RESEARCH CLASSIFICATION TAGS",
      "STEALTH TAGS": "IMPLICIT METHODOLOGY TAGS",
      "WIX TAGS": "RESEARCH CATEGORY TAGS",
      "INSTAGRAM TAGS": "RESEARCH PATTERN TAGS",
      "LEGAL SAFETY NOTES": "METHODOLOGY SAFETY NOTES",
      "SUBSTITUTION LOG": "CLASSIFICATION REFINEMENT LOG",
    },
    phase_9: {
      "TRAFFIC SIMULATION": "RESEARCH IMPACT SIMULATION",
      "DISCOVERY FORECAST": "CITATION DISCOVERY FORECAST",
      "SUPPRESSION RISK": "RESEARCH SUPPRESSION RISK",
      "COLD LISTING SCORE": "RESEARCH DURABILITY SCORE",
      "PLATFORM REACH": "RESEARCH REACH",
    },
    phase_10: {
      "AFFILIATE PROMPTS": "FOLLOW-UP RESEARCH PROMPTS",
      "CTA VARIANTS": "RECOMMENDED NEXT RESEARCH STEPS",
      "FEEDBACK LOOP": "RESEARCH FEEDBACK LOOP",
      "IMPROVEMENT DIRECTIVES": "METHODOLOGY REFINEMENT DIRECTIVES",
    },
    phase_11: {
      "OUTPUT BUNDLE": "RESEARCH COMPILATION",
      "PRIORITY WEIGHTS": "RESEARCH PRIORITY WEIGHTS",
      "DELIVERY STRUCTURE": "FINDINGS STRUCTURE",
    },
    phase_12: {
      "MARKETING VOICE": "RESEARCH VOICE",
      "AUDIENCE SEGMENTS": "RESEARCH AUDIENCE SEGMENTS",
      "PLATFORM TONE VARIANTS": "CONTEXTUAL PRESENTATION VARIANTS",
      "RESONANCE PREDICTIONS": "RESEARCH IMPACT PREDICTIONS",
    },
    phase_13: {
      "PLACEHOLDER MAP": "UNKNOWN VARIABLE MAP",
      "SYMBOLIC SUBSTITUTIONS": "METHODOLOGICAL SUBSTITUTIONS",
      "USE CASE EMBEDDINGS": "RESEARCH APPLICATION NOTES",
    },
    phase_14: {
      "SEO KEYWORDS": "RESEARCH CLASSIFICATION KEYWORDS",
      "META DESCRIPTION": "RESEARCH SUMMARY",
      "SEARCH TITLE": "RESEARCH TITLE",
      "CULTURAL KEYWORDS": "DOMAIN KEYWORDS",
      "LONG TAIL VARIANTS": "SPECIALIZED RESEARCH TERMS",
    },
    phase_15: {
      "SUPPRESSION RISK SCORE": "METHODOLOGY VULNERABILITY SCORE",
      "PLATFORM RISK MAP": "RESEARCH RISK MAP",
      "COLD LISTING STRATEGY": "RESEARCH DURABILITY STRATEGY",
      "SUPPRESSION OVERRIDES": "RESEARCH RESILIENCE FACTORS",
    },
    phase_16: {
      "EDGE CASE VARIANTS": "EDGE CASE RESEARCH SCENARIOS",
      "NICHE MARKET APPLICATIONS": "SPECIALIZED RESEARCH APPLICATIONS",
      "CROSS PLATFORM VARIANTS": "CROSS-DOMAIN RESEARCH VARIANTS",
    },
    phase_17: {
      "EMOTIONAL DEFENSES": "SOURCE DEFENSE PATTERNS",
      "IDENTITY PROTECTION": "SOURCE IDENTITY PROTECTION",
      "REPRESENTATION SAFETY": "INFORMATION SAFETY ASSESSMENT",
    },
    phase_18: {
      "PLATFORM MAP": "PUBLICATION CHANNEL MAP",
      "CHANNEL WEIGHTS": "CHANNEL RELIABILITY WEIGHTS",
      "DISTRIBUTION PRIORITIES": "RESEARCH DISTRIBUTION PRIORITIES",
      "ADAPTATION NOTES": "CONTEXTUAL RESEARCH NOTES",
    },
  },
};

export function getSpecializedSystemPrompt(
  analysisType?: AnalysisTypeSelection,
  phaseId?: string
): string | null {
  if (!analysisType) return null;
  if (phaseId) {
    const phaseKey = makePhaseKey(analysisType.categoryId, analysisType.typeId, phaseId);
    const phasePrompt = SPECIALIZED_PROMPT_REGISTRY[phaseKey];
    if (phasePrompt) return phasePrompt;
  }
  const key = makeKey(analysisType.categoryId, analysisType.typeId);
  return SPECIALIZED_PROMPT_REGISTRY[key] ?? null;
}

export function getDomainContext(
  analysisType?: AnalysisTypeSelection
): string | null {
  if (!analysisType) return null;
  if (analysisType.categoryId === "full-protocol") return null;
  if (getSpecializedSystemPrompt(analysisType)) return null;
  return DOMAIN_CONTEXTS[analysisType.categoryId] ?? null;
}

export function getDomainHeadings(
  categoryId: string,
  phaseId: string,
  originalHeadings: string[]
): string[] {
  if (categoryId === "full-protocol") return originalHeadings;
  const categoryMap = DOMAIN_HEADING_MAPS[categoryId];
  if (!categoryMap) return originalHeadings;
  const phaseMap = categoryMap[phaseId];
  if (!phaseMap) return originalHeadings;
  return originalHeadings.map(h => phaseMap[h] ?? h);
}

export function hasDomainHeadingMap(
  categoryId: string,
  phaseId: string
): boolean {
  if (categoryId === "full-protocol") return false;
  const categoryMap = DOMAIN_HEADING_MAPS[categoryId];
  if (!categoryMap) return false;
  return !!categoryMap[phaseId];
}

export function getDomainHeadingMap(
  categoryId: string,
  phaseId: string
): HeadingMap | null {
  if (categoryId === "full-protocol") return null;
  const categoryMap = DOMAIN_HEADING_MAPS[categoryId];
  if (!categoryMap) return null;
  return categoryMap[phaseId] ?? null;
}

export function getReverseDomainHeadingMap(
  categoryId: string,
  phaseId: string
): Record<string, string> | null {
  const map = getDomainHeadingMap(categoryId, phaseId);
  if (!map) return null;
  const reversed: Record<string, string> = {};
  for (const [original, reframed] of Object.entries(map)) {
    reversed[reframed] = original;
  }
  return reversed;
}
