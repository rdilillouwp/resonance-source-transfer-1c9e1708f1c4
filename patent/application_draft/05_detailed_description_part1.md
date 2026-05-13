> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Application Draft Section 5: Detailed Description — Part 1 (Architecture and Routing)

---

## DETAILED DESCRIPTION OF THE PREFERRED EMBODIMENTS

### I. Overview and System Architecture

Referring now to FIG. 1, the RESONANCE Runtime Engine 100 comprises a server-side AI execution governance system organized into five functional zones: Input Classification and Routing Zone 110, Phase Execution Loop Zone 120, State Accumulation and Enforcement Zone 130, Post-Analysis Governance Zone 140, and Certification and Publication Zone 150.

The system operates as a post-model decision enforcement layer — a governance infrastructure that sits between one or more AI language model inference calls and the end user. The AI models (such as, but not limited to, OpenAI GPT models 160, Anthropic Claude models 162, and Google Gemini models 164) are treated as computational primitives. The RESONANCE system 100 structures the calls to those models, enforces constraints on their outputs, accumulates structured state 170 across calls, and gates delivery based on formal governance criteria.

All components of the system 100 are implemented as software modules executing on one or more server-side computing devices (not shown). A relational database 180 (implemented in the illustrated embodiment using PostgreSQL) stores persistent session records 182, phase execution records 184, audit logs 186, decision certificates 188, and output bundles 190. Browser client devices 192 communicate with the server through a REST API layer 194.

### II. Input Classification and Routing Zone

#### A. Execution Governor as Sole Routing Authority

Referring to FIG. 3, the Execution Governor module 200 is the sole routing authority for the system 100. No other module in the system may make routing decisions or modify the phase sequence once assigned.

The Governor 200 receives user input 202 and applies a weighted multi-dimensional scoring function 204 over five input dimensions:

- Input length dimension 206 (weight w1)
- Constraint count dimension 208 (weight w2)
- Entity count dimension 210 (weight w3)
- Ambiguity score dimension 212 (weight w4)
- Domain flag dimension 214 (weight w5)

In the illustrated embodiment, the default weights are: w1=0.15, w2=0.20, w3=0.15, w4=0.25, w5=0.25. These weights are configurable through environment variables in the illustrated embodiment but may be hardcoded or tunable through other mechanisms in alternative embodiments.

The weighted sum is computed at step 216 and compared against tier thresholds 218 to produce a GovernorTier 220 selected from the set {LOW, MEDIUM, HIGH}. The GovernorTier 220 determines the cognitive intensity of the session's processing.

#### B. Protected Category Floor Enforcement

At step 222, the Governor 200 evaluates the user input 202 against a set of protected category signals 224. Protected category signals 224 include regular expressions matching content patterns in the domains of: identity conflict, trauma, symbolic interpretation, emotional contradiction, belief contradiction, legal analysis, medical analysis, financial analysis, psychology, introspection, and multi-voice contradiction.

When user input 202 matches at least one protected category signal 224, the system 100 applies a minimum tier floor 226 at step 228. The minimum tier floor 226 prevents assignment to the express complexity tier and ensures a minimum processing depth appropriate for the identified domain.

In the illustrated embodiment, protected category inputs are assigned a minimum complexity tier of at least "standard," overriding a weighted-score result that would otherwise produce an "express" or "low-depth" tier.

#### C. Route Profile and Phase Sequence Assignment

Based on the assigned GovernorTier 220 and the detection of domain-specific content signals 230, the Governor 200 assigns a RouteProfile 232 at step 234. RouteProfile 232 is selected from the set {full, creative, analysis, psych, express} in the illustrated embodiment, with the "full" profile corresponding to decision-type inputs, the "psych" profile corresponding to psychological/identity analysis inputs, and the "express" profile corresponding to low-complexity factual queries.

The Governor 200 then generates an ordered phase list 236 at step 238 by mapping the assigned complexity tier and route profile to a phase sequence from a route mapping table 240. In the illustrated embodiment, the express tier produces a 2-phase sequence, the low-depth tier produces a 2-phase sequence, the standard tier produces 7–12 phases, and the deep tier produces up to 24 phases.

#### D. Phase Classification

Each phase 242 in the ordered phase list 236 is associated in the phase classification store 244 with a classification 246 of either REQUIRED_ENFORCEMENT_PHASE or OPTIONAL_ENHANCEMENT_PHASE. This classification determines how a failed or skipped phase affects the certification outcome:

- A REQUIRED_ENFORCEMENT_PHASE that fails or is skipped produces a degraded certification outcome 248 regardless of whether other phases pass.
- An OPTIONAL_ENHANCEMENT_PHASE that fails or is skipped does not affect the certification outcome.

The phase classification is determined statically (at system design time) and stored in the phase classification store 244. In the illustrated embodiment, the phase classification store 244 is implemented as a TypeScript constant map in `server/lib/runtime/phase-classification.ts`.

### III. Phase Execution Loop Zone

#### A. Phase Execution Context Construction

Referring to FIG. 2, for each phase 242 in the ordered phase list 236, the Phase Controller module 300 constructs a PhaseExecutionContext 302 at step 304. The PhaseExecutionContext 302 comprises: the current user input 202, prior phase outputs 306 in compressed form (produced by inter-phase packer 308), the current DecisionState 310, the session route profile 232, domain-specific prompt framing 312 (selected by domain classifier 314 from the prompt library 316), and memory context 318 (for paid-tier users, produced by Adaptive Memory Engine 320).

The inter-phase packer 308 compresses prior phase outputs 306 to fit within the token budget allocated to context, prioritizing more recent phase outputs while preserving key structured fields from all phases.

#### B. Phase Execution and Provider Calls

At step 322, the Phase Controller 300 invokes the Phase Executor 324 with the PhaseExecutionContext 302. The Phase Executor 324 selects the appropriate AI provider 160, 162, 164 for the phase type and submits a prompt 326 constructed from the phase's shielded prompt template and the PhaseExecutionContext 302. The AI provider returns a phase output 328.

In the illustrated embodiment, the Anthropic Claude provider is reserved for emergency failover situations (per git commit "Reserve Anthropic for emergency failover only"). The Google Gemini provider and OpenAI GPT providers are used for standard phase execution.

#### C. Per-Session Serialization

The Phase Controller 300 maintains a per-session serialization queue 330 (implemented as a promise chain in the illustrated embodiment) that governs concurrent writes to the DecisionState 310 from parallel phase completions. When multiple phases execute in parallel within a phase group 332, their completion events are serialized through the queue 330 to prevent race conditions in the delta merge at step 334.

### IV. State Accumulation and Enforcement Zone

#### A. DecisionState Accumulation

The DecisionState 310 is the central data structure of the State Accumulation Zone 130. It is built incrementally across executed phases 242 via delta extraction 336 and delta merge 338 with authority-tier enforcement 340.

Authority-tier enforcement 340 governs which phases may write which fields of the DecisionState 310:
- Tier 1 authority (phases in positions 1–16 of the deep route): may write governing fields 342 including the final decision, primary risk, dominant constraint, stability verdict, and commitment verdict
- Tier 2 authority (phases 17–20): may write advisory enrichment fields 344
- Tier 3 authority (closing phases): may write delivery metadata fields 346

Fields 342 written by Tier 1 phases cannot be overwritten by Tier 2 or Tier 3 phases. Override events are recorded in override audit trail 348 with the previous value, new value, source phase identifier, and triggering condition.

#### B. Four-Layer Cognitive Contract Enforcement (Phase Entry)

Before each phase executes, the Four-Layer Contract Enforcer 350 evaluates the PhaseEntryContract 352 at step 354. In the illustrated embodiment, the phase entry contract evaluates:
- Layer 1 (Grounding and Reality Alignment) 356: required now for MEDIUM and HIGH governor tiers
- Layer 2 (Knowledge Confidence Model) 358: required now for MEDIUM and HIGH governor tiers
- Layer 3 (Consequence and Forward Simulation) 360: deferred to terminal certification
- Layer 4 (Adversarial Hard Mode) 362: deferred to terminal certification

For LOW governor tier sessions (bypass cognitive tier), all layers are advisory at phase entry. Blocking failures 364 in Layer 1 or Layer 2 at phase entry are recorded in the cognitive blockers list 366 and produce a degraded phase result 368 rather than terminating the session.

Each cognitive layer 356–362 is produced by a corresponding module: Evidence Grounding Gate 370 (Layer 1), Knowledge Confidence module 372 (Layer 2), Consequence Simulation module 374 (Layer 3), and Adversarial Challenge module 376 (Layer 4).
