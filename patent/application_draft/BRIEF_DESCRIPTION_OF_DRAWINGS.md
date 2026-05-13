> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# BRIEF DESCRIPTION OF THE DRAWINGS

The accompanying drawings are incorporated in and constitute a part of this specification. They illustrate embodiments of the invention and, together with the description, serve to explain the principles of the invention. In the drawings:

**FIG. 1** is a block diagram showing the overall system architecture of the RESONANCE Runtime Engine, including the Client Layer, API Gateway Layer, Core Runtime Engine, Contract Layer, Persistence Layer, AI Provider Tier, Session State machine, Non-Disclosure Layer, and Falsifiability Ledger.

**FIG. 2** is a flowchart showing the adaptive phase execution pipeline, including input receipt, complexity classification, route selection, content-aware skip gate, per-phase validation gates, retry logic, hardlock evaluation, phase hash computation, synthesis, and terminal authority resolution.

**FIG. 3** is a flowchart showing the Constraint Selection Engine (CSE), including atomic constraint parsing, multi-axis scoring, dominant constraint identification, tie-break protocol, conflict checking, and injection into the shared execution state.

**FIG. 4** is a state diagram showing the Hardlock State Machine, including all session states from active through phase execution, validation, retry, hardlock evaluation, hardlock active, synthesizing, and terminal states, with the write-restricted terminal lock indicator.

**FIG. 5** is a block diagram showing the Canonical Proof Chain v4 architecture, including the Session Input Block, Phase Hash Chain, Constraint Evidence Block, Certificate Object with execution hash and HMAC signature, and the Verification Function.

**FIG. 6** is a flowchart showing the Referee Module, including spine integrity checking, cross-phase contradiction detection, AI-powered semantic coherence scoring, the decision-to-evidence alignment gate, emergent function detection, and synthesis authorization.

**FIG. 7** is a flowchart showing Certificate Generation and Terminal Authority, including the four-layer Master Coherence Contract evaluation, publication state resolution to certified, advisory, or withheld, certificate object assembly, bundle store persistence, HTML proof certificate export, public verify endpoint, reproduce execution function, and terminal authority session closure.

**FIG. 8** is a block diagram showing the BYOK (Bring Your Own Key) architecture, including the browser-side sessionStorage vault, per-request key injection via request headers, server-side key format validation, and the design that excludes BYOK keys from persistent server-side storage.

**FIG. 9** is a flowchart showing the Adaptive Routing and Phase Classification system, including input normalization, content type detection, domain frame application, Execution Governor complexity scoring, route assignment between EXPRESS and ANALYZE modes, phase classification into required enforcement phases and optional enhancement phases, and the skip gate.

**FIG. 10** is a block diagram showing the Multi-Perspective Analysis Engine, Cognitive Modeling Layer, and Synthesis Isolation Harness, including parallel perspective threads, perspective normalization, adaptive intensity scoring, evidence grounding, WHY logic correctness enforcement, field-first generation, deterministic adversary pass, decision strength calculation, confidence unification, and the four-component public output layer.

**FIG. 11** is a flowchart showing the nine-step Deterministic Cognitive Pipeline executed before phase execution, including Problem Model construction, Hypothesis Generation, Adversarial Challenge, Uncertainty Map construction, Evidence Grounding, Consequence Simulation, Knowledge Confidence scoring, Cognitive Commit Token generation, and Inevitability Evaluation, followed by route override or normal execution.

**FIG. 12** is a flowchart showing the Tone Classifier with its terminal precedence chain and nine parallel pure detectors, and the Self-Learning Failure Hardening (SLFL) system including failure detection, twelve-code failure classification, severity scoring, behavioral signature computation, recurrence engine, drift guard, reinforcement registry, and pre-run rule injection.

**FIG. 13** is a block diagram showing the Artifact Delivery Enforcement System, including five ADES containment states, the seven-class artifact class taxonomy, the extensible diagnostic leak scanner, and the delivery gate state machine with artifact class check, leak scan, ADES state check, structural check, delivery with payload snapshot freezing, and asynchronous post-delivery processing.

**FIG. 14** is a block diagram showing the Adaptive Memory Engine with its fail-closed four-check membership gate, decay-score filtering, composite retrieval ranking, integrity check, and context block injection; and the ECPE Credibility Engine with twelve-dimension weighted scoring, source-type caps, strength factor scoring, claim-type weight lookup, and composite credibility-and-strength score computation.

**FIG. 15** is a flowchart showing the Falsifiability Evaluation Layer including falsifiability capture and validation, falsifiability record enrollment, background evaluation, conservative honesty resolution, calibration profile updating, and accuracy ledger snapshot; and the Attachment Processing Pipeline including deterministic chunking, byte range tracking, BM25 retrieval scoring, token budget gate, chunk injection, and retrieval-failure audit event emission.

**FIG. 16** is a block diagram showing the In-Flight Request Coalescer with fingerprint computation, in-flight map lookup, originator and waiter paths, and identical outcome propagation; the Phase Reuse Cache with ten-component formal key computation, cache hit and miss evaluation, output hash verification, cache reuse, and cascade invalidation; and the Decision Proof Object with input hash, reasoning fingerprint, proof core assembly, recursive key sorting, execution hash computation, HMAC signature computation, and verification function.

**FIG. 17** is a combined state diagram and block diagram showing the ten-state canonical session state machine with three-layer status (session-layer, finalization-layer, output-layer), database-layer legal-combination enforcement, and write-restricted terminal lock enforcement.

**FIG. 18** is a block diagram showing the Non-Disclosure Layer including NDL instruction injection, mandatory abstraction rule, non-reconstruction standard, prompt inspector, and meta-handler; the AI-powered Semantic Verifier including entity continuity, contradiction detection, tone shift detection, composite scoring, and LLM coherence judge; and the ECRE Conflict Engine including five-dimension alignment check, conflict classification, source authority hierarchy lookup, adjusted evidence weighting, and memory effect determination.

**FIG. 19** is a flowchart showing the Decision Class Convergence Engine, including pre-scoring integrity hash computation, multi-dimensional scoring of decision classes across reversibility, downside risk, control, feasibility, and upside dimensions, the hard constraint rule that places any decision class exceeding a predetermined downside risk threshold or falling below a predetermined control threshold in the hard-blocked set, selection of the post-normalization winner from non-blocked classes, pre-normalization winner computation, divergence flag generation, lexical output-text classification, post-scoring integrity hash re-computation and equality assertion, and convergence result persistence.

**FIG. 20** is a flowchart showing the Cross-Session Anomaly Clustering Engine, including terminal state snapshot assembly from terminal class, advisory warning set, quality gate state, and integrity state fields; anomaly criterion evaluation; SHA-256 cluster key computation from canonical concatenation of snapshot fields; durable relational database query; the three-occurrence promotion path across first staging table and second permanent table with promotion at occurrence count three; and canonical audit log emission upon each cluster update.

**FIG. 21** is a block diagram and flowchart showing the Phase Grounding Mode Taxonomy and Fabrication Detection system, including the four-mode grounding mode taxonomy (strict-evidence, abstract-reasoning, synthesis, and mixed modes) with per-mode entity overlap enforcement thresholds and failure policies; named entity extraction from phase output; entity overlap ratio computation against user input and prior phase outputs; threshold enforcement with hard failure for strict-evidence mode and soft quality demotion for other modes; and the Concrete Claim Fabrication Detector applying pattern matching for monetary amounts, percentage figures, and quoted citations, with cross-checking against the user input and fabrication signal flagging.

**FIG. 22** is a flowchart showing the Live Input Analyzer and Inevitability Detection system, including input event triggering while the user is composing a prompt, the sub-900-millisecond hard time budget, the AI-assisted rapid analysis pass comprising contradiction detection, assumption detection, missing-context detection, and difficulty classification into trivial, express, analyze, or deep tiers; the inevitability determination that is set to true only when the prompt's outcome is structurally pre-determined; the pattern-based fallback that activates upon time budget expiration and produces partial signals without an AI model call with inevitability always false; and the combined pre-submission result returned to the user interface before input submission.

---

## Attorney Note on Drawings

- All 22 formal patent drawings are provided as SVG files in `patent/diagrams/formal/` (FIG. 1–18) and as Mermaid source in `patent/figures/` (FIG. 19–22). FIG. 19–22 require rendering to SVG before filing.
- USPTO requires drawings in black and white, 300 DPI minimum, for electronic filing. Convert SVG to PDF or high-resolution TIFF before filing via Patent Center.
- Each drawing carries a FIG. N label and reference numerals matching those used in the Detailed Description.
- This Brief Description of Drawings section is placed in the specification after the Summary of the Invention and before the Detailed Description, per 37 C.F.R. § 1.77(b)(8).
