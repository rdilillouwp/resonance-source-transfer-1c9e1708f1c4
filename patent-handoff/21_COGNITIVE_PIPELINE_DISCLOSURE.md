> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 21: Deterministic Cognition Pipeline & Cognitive Modeling Layer
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. System Overview

The RESONANCE Runtime Engine includes a **Deterministic Cognition Pipeline** — a mandatory, ordered, 9-step pre-phase reasoning layer that executes before any output-generating protocol phases begin. Every step produces a typed, persisted cognitive product that subsequent phases and the synthesis engine consume. The pipeline is designed to enforce that identical inputs yield identical cognitive products (within model non-determinism tolerances), and its outputs are incorporated into the session's Proof Chain.

**Key implementation files:**
- `server/lib/runtime/deterministic-cognition.ts`
- `server/lib/runtime/cognitive-model-builder.ts`
- `server/lib/runtime/hypothesis-generator.ts`
- `server/lib/runtime/adversarial-challenge.ts`
- `server/lib/runtime/uncertainty-map.ts`
- `server/lib/runtime/consequence-simulation.ts`
- `server/lib/runtime/knowledge-confidence.ts`
- `server/lib/runtime/evidence-grounding.ts`
- `server/lib/runtime/inevitability-evaluator.ts`
- `server/lib/runtime/cognitive-router.ts`
- `server/lib/runtime/cognitive-pipeline-config.ts`

---

## 2. The Nine-Step Cognitive Pipeline

### Step 1: Problem Model Construction (`cognitive-model-builder.ts`)

**What it does:** Receives the raw user prompt and extracts a structured `ProblemModel` object via a targeted LLM call. The model is typed, validated, and stored.

**ProblemModel fields:**
- `entities` — named actors, organizations, systems, objects
- `goals` — what the user wants to achieve or resolve
- `constraints` — hard limits, obligations, restrictions
- `knownFacts` — explicitly stated facts or numbers
- `unknowns` — information absent but materially relevant
- `assumptions` — typed (explicit/inferred/implicit) × fragility (solid/moderate/fragile)
- `causalLinks` — directed cause-effect pairs: from, to, strength (strong/moderate/weak), reversible (bool)
- `decisionAxes` — dimensions along which the decision varies
- `failureModes` — ways the situation could go wrong
- `confidenceNotes` — reasons for more or less confidence in the model
- `modelHash` — SHA-256 of the normalized model (determinism anchor)
- `generatedAt` — timestamp
- `_providerReceipts` — cryptographic provider receipts for upstream model calls

**Novelty:** The ProblemModel is a formally typed, hash-anchored structured object — not free-text reasoning. It provides a deterministic causal graph and structured assumption taxonomy that drive all downstream cognitive steps.

### Step 2: Hypothesis Generation (`hypothesis-generator.ts`)

**What it does:** Takes the ProblemModel and generates a ranked set of candidate explanations or decisions, each as a typed `Hypothesis` object.

**Hypothesis fields:**
- `id` — unique identifier
- `summary` — hypothesis statement
- `assumptions` — premises this hypothesis requires
- `supportingEvidence` — evidence from the ProblemModel supporting this hypothesis
- `risk` — primary risk if hypothesis is wrong
- `disconfirmers` — facts that would falsify this hypothesis
- `scores` — multi-axis scoring object:
  - `evidenceSupport` — how well the evidence supports the hypothesis
  - `assumptionFragility` — how fragile the required assumptions are
  - `explanatoryPower` — how much the hypothesis explains
  - `constraintFit` — how well the hypothesis satisfies stated constraints
- `adversarialResult` — output of the adversarial pass (Step 3)
- `compositeScore` — weighted aggregate of the four axis scores

**SelectionMode taxonomy:**
- `single_hypothesis_selected` — clear dominant hypothesis
- `meta_conclusion_selected` — no single hypothesis dominates; a meta-conclusion synthesized
- `multi_outcome_unresolved` — multiple hypotheses remain unresolvable without more info
- `selection_failed` — system could not produce a hypothesis set

### Step 3: Adversarial Challenge (`adversarial-challenge.ts`)

**What it does:** Runs a deterministic adversarial pass against each hypothesis. For each hypothesis, evaluates four Boolean flags:
- `contradiction` — does the hypothesis contradict stated facts?
- `unsupportedAssumption` — does it rely on an assumption not grounded in evidence?
- `inferiorExplanation` — is there a simpler competing explanation?
- `scenarioFailure` — does a plausible failure scenario invalidate it?

**Verdict taxonomy:** `pass | partial | fail`

The adversarial pass is mandatory for all hypotheses. No hypothesis reaches the selection step without an adversarial verdict.

### Step 4: Uncertainty Map (`uncertainty-map.ts`)

**What it does:** Produces a structured `UncertaintyMap` documenting what is known, assumed, unknown, and fragile.

**UncertaintyMap fields:**
- `supportedClaims` — claims with direct evidence backing
- `assumptions` — premises the analysis must inherit
- `criticalUnknowns` — missing information that would materially change the answer
- `fragilePoints` — reasoning steps that could break under challenge
- `confidenceLevel` — aggregate: `high | medium | low`

### Step 5: Evidence Grounding (`evidence-grounding.ts`)

**What it does:** An epistemic control layer that tracks which reasoning premises are grounded in evidence provided by the user vs. inferred by the model. Produces an `EvidenceGrounding` record attached to the DecisionState.

**Key function:** Prevents the system from presenting model-inferred assumptions as user-provided facts. Flags premises that lack grounding for downstream disclosure.

### Step 6: Consequence Simulation (`consequence-simulation.ts`)

**What it does:** For each selected hypothesis or meta-conclusion, runs a forward simulation of what happens if the course of action is followed.

**ConsequenceSimulation fields per hypothesis:**
- `primaryOutcome` — most likely direct result (1–2 sentences)
- `secondaryEffects` — 2–4 indirect consequences
- `worstCase` — worst realistic (not absurd) scenario
- `reversibility` — `fully_reversible | partially_reversible | irreversible`
- `timeHorizon` — `immediate | short_term | medium_term | long_term`
- `failureSimulation`:
  - `howFailureManifests` — how failure appears in practice
  - `revealingSignal` — observable signal indicating failure
  - `costOfFailure` — qualitative/quantitative failure cost
  - `failureSeverity` — `catastrophic | severe | moderate | minor`
  - `timeToDetection` — same time horizon taxonomy
- `trustWarning` — flags when the simulation should degrade or warn the user
- `_providerReceipt` — cryptographic provider receipt

**Novelty:** The consequence simulation is a structured, per-hypothesis forward model — not a generic "what could go wrong" paragraph. It produces a machine-readable failure path per option, enabling the system to select the option with the most acceptable failure profile.

### Step 7: Knowledge Confidence (`knowledge-confidence.ts`)

**What it does:** Produces a session-level knowledge confidence score that reflects how much the current analysis is grounded in stated facts vs. model inference. Used by the synthesis engine to calibrate output confidence.

### Step 8: Cognitive Commit Token (`cognitive-commit-token.ts`)

**What it does:** A cryptographic commit token produced at the end of the pre-phase cognitive pipeline. It captures a hash of all cognitive products (ProblemModel, hypotheses, uncertainty map, evidence grounding, consequence simulations, knowledge confidence) and is appended to the session's Proof Chain. This ensures the cognitive layer's outputs are tamper-evident and reproducible.

### Step 9: Inevitability Evaluation (`inevitability-evaluator.ts`)

**What it does:** Evaluates whether the session's decision is **structurally predetermined** — i.e., the constraints and evidence point to exactly one rational conclusion without genuine trade-offs.

**Inevitability criteria (all five must be met):**
1. `dominantConstraintIdentifiable` — a single dominant constraint is clearly identifiable
2. `nonRecoverableDownside` — alternative options carry non-recoverable downsides
3. `timeSensitive` — delay has material cost
4. `noCompetingFactorOutranks` — no competing factor outranks the dominant constraint
5. `isDecisionRequest` — input is classified as a decision-type request

**If inevitability is detected:** Triggers `Inevitable Decision Mode` — a 6-phase minimal execution route (`DECISION_OVERRIDE_MINIMAL_ROUTE`) that bypasses optional enhancement phases and routes directly to the decision-packaging phases.

**Forbidden families for inevitability override:** `literal_observation`, `symbolic_interpretation`, `media_analysis`, `content_object` — these route families are never considered inevitable.

---

## 3. Cognitive Router (`cognitive-router.ts`)

Maps the Execution Governor's complexity tier (`LOW | MEDIUM | HIGH`) to a cognitive intensity configuration that controls:
- Whether the full 9-step pipeline runs or a fast-path subset
- The token budget allocated to each cognitive step
- Whether parallel hypothesis generation is permitted

---

## 4. Phase Dependency Map (`phase-dependency-map.ts`)

A formal declaration of which protocol phases **read** and **write** which DecisionState sub-trees. This enables:
- **Parallel execution groups:** phases that share no read-after-write or write-write dependencies can execute concurrently
- **Psych sub-tree isolation:** psychological analysis phases (psych_1–psych_10) each write to isolated sub-tree nodes, making all 10 eligible for parallelization
- **Commutativity annotations:** phases annotated `commutativeWith` can be reordered without changing semantics

**DecisionState sub-tree vocabulary:**
- `decision.governing` — finalDecision, primaryRisk, dominantConstraint, stability.reversalThreshold
- `decision.constraints` — activeConstraints, resolvedConstraints, constraintSelection
- `decision.assumptions`, `decision.stability`, `decision.pressure`, `decision.execution`, `decision.monitoring`
- `cognitive.problemModel`, `cognitive.hypotheses`, `cognitive.adversarial`
- `cognitive.uncertaintyMap`, `cognitive.knowledgeConfidence`
- `cognitive.evidenceGrounding`, `cognitive.consequenceSimulation`
- `psych.intake` through `psych.healing` (10 isolated psych sub-tree nodes)
- `user.input` — always available, never written

**Psych sub-tree phases:** psych_1 through psych_10 correspond to: track_catalogue, symbolic parsing, emotional tone, trauma signal reconstruction, identity tiers, archetypes/resistance, readiness/trauma loop, trauma sequence, ideal partner structure, final portrait/healing pathways.

---

## 5. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| Pre-phase cognitive pipeline | None in LLM orchestration literature | Mandatory 9-step typed pipeline with cryptographic commit token |
| Structured ProblemModel | CoT produces free-text reasoning | Typed object: causal graph, assumption taxonomy, hash anchor |
| Per-hypothesis adversarial pass | Research-only (Perez et al.) | Mandatory per-run, 4-flag Boolean, affects SelectionMode |
| Consequence simulation | None in AI governance literature | Typed per-hypothesis forward simulation with failure path and reversibility |
| Inevitability evaluation | None | 5-criterion gate triggering execution route override |
| Phase dependency map | Static DAG in workflow tools | Runtime read/write dependency with commutativity annotations for AI phases |
| Parallel psych sub-tree | None | 10 isolated nodes enabling concurrent AI calls without state conflict |
| Cognitive commit token | None | Hash of all pre-phase cognitive products appended to Proof Chain |

---

## 6. Attorney Notes

- The cognitive pipeline is an independent patentable invention from the phase pipeline. Attorney should draft claims covering the ProblemModel construction, the per-hypothesis adversarial pass, the consequence simulation's reversibility/failure-path structure, and the inevitability evaluation separately from the main pipeline claims.
- The phase dependency map with commutativity annotations is a novel contribution to AI pipeline parallelization and may support a separate method claim.
- `_providerReceipts` on cognitive products are cryptographic receipts of upstream model calls — this supports the reproducibility and audit claims.
