> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **Draft claims for attorney review only. All claims require attorney review, reformulation, and final approval before filing.**

# Claims File 09: Session State Machine, Proof Objects, Knowledge Systems, Non-Disclosure & Semantic Verification Claims
## RESONANCE Runtime Engine — Draft Independent & Dependent Claims

*All claim numbers are placeholders. Final claim numbering assigned by prosecuting attorney.*

**Drafting note:** These claims cover systems documented in patent-handoff documents 35–40. Attorney must integrate with Claims 1–56 and verify consistency of defined terms before filing.

---

## Independent Claim 57 — Canonical Session State Machine with Legal Combination Enforcement

A computer-implemented system for session state management in an AI analysis pipeline comprising:
- maintaining three independent session status layers: session-level status, finalization-level status, and output-level status;
- defining a set of legal (session-status, finalization-status, output-status) triples and rejecting at the persistence layer any write that would produce an illegal combination;
- defining a set of protected terminal statuses that may not be overwritten by non-terminal target statuses;
- enforcing the terminal guard at the persistence layer, not application logic, such that no application-level bypass is possible;
- requiring admin override for any terminal status change, with the override recorded in an immutable audit log; and
- maintaining an immutable terminal lock indicator that, once set upon reaching any terminal state, prevents all further status writes to the session record through any code path, including administrative authorization paths.

### Dependent Claims on Claim 57:

**Claim 57a.** The system of Claim 57, further comprising ghost session detection comprising: a completion-ghost predicate that reclassifies completed sessions with no session_input audit record and zero phase executions; and an in-progress ghost predicate classifying sessions as no_input_recorded or execution_pipeline_stalled based on advancement detection.

**Claim 57b.** The system of Claim 57, wherein the terminal guard exposes named transition functions for every interlayer transition, and callers are prohibited from assembling status tuples directly.

**Claim 57c.** The system of Claim 57, further comprising completion invariant enforcement: sessions being saved as completed must carry a non-empty standardOutput field as the baseline contract anchor.

---

## Independent Claim 58 — Background Session Watchdog with Advancement Detection

A computer-implemented method for background session lifecycle management comprising:
- periodically scanning for stalled sessions using an advancement detection algorithm;
- determining a session is still advancing when any of: session status, current phase index, or completed phase count has changed since the last scan;
- resetting a progress budget timer on each observed advancement;
- reclassifying a session as stalled only when no advancement has been observed for the full progress budget duration;
- never reclassifying a session that is still demonstrably advancing; and
- applying separate reclassification predicates for completed ghost sessions versus in-progress stalled sessions.

---

## Independent Claim 59 — Decision Proof Object with HMAC Tamper-Evidence

A computer-implemented system for verifiable AI decision provenance comprising:
- generating a Decision Proof Object for each completed AI decision session comprising: an input hash (SHA-256 of normalized user input), a reasoning fingerprint (SHA-256 of normalized reasoning text), a constraint map recording all constraint identifiers and resolved values, an execution path ordered list, model parameters used, a complete decision state snapshot, and a proof version identifier;
- computing an execution hash as SHA-256 of all proof fields in canonical sorted-key order;
- computing an HMAC-SHA-256 signature over the execution hash using a server-held secret; and
- providing a verification function that recomputes the execution hash and validates the HMAC signature, reporting any field-level tampering as structured mismatches.

### Dependent Claims on Claim 59:

**Claim 59a.** The system of Claim 59, wherein the execution hash computation uses recursive key sorting to ensure hash invariance to key insertion order.

**Claim 59b.** The system of Claim 59, wherein the proof schema has a version identifier that progresses through: legacy, canonical, provider-aware, and logical-phase-aware hash schemes, each adding additional fields to the hash computation.

**Claim 59c.** The system of Claim 59, wherein the verification function validates: execution hash recomputation, HMAC signature, replay input hash consistency with top-level input hash, confidence range validity, and timestamp validity.

---

## Independent Claim 60 — Per-Phase Cryptographic Step Hash Chain

A computer-implemented method for per-phase tamper detection in a multi-phase AI pipeline comprising:
- for each completed phase execution, computing a step hash as SHA-256 of the phase output text;
- for structured phase data, computing a step hash as SHA-256 of deep-sorted JSON to ensure key-order invariance;
- chaining step hashes sequentially such that the hash of each phase includes the hash of the prior phase;
- maintaining the proof version at the current logical-phase-aware level; and
- providing backward-compatible verification such that proofs generated under earlier proof versions can be verified using the corresponding version's algorithm.

---

## Independent Claim 61 — Multi-Dimensional Knowledge Confidence Model

A computer-implemented method for computing epistemic confidence in an AI analysis comprising:
- aggregating signals from four independent subsystems: (i) a problem model declaring known facts, assumptions, and unknowns; (ii) a hypothesis generation result including competing hypothesis strengths; (iii) an adversarial challenge result including assumption fragility classifications; and (iv) an uncertainty map tracking assumption status;
- computing four orthogonal confidence dimensions: factual certainty level, inference stability, evidence completeness, and contradiction pressure;
- deriving a composite confidence score from the four dimensions;
- computing a trust influence object comprising: should_degrade flag, degradation reasons, forbids_certification flag, and certification blockers; and
- producing a certification_eligible boolean requiring composite_score ≥ threshold AND forbids_certification = false.

### Dependent Claims on Claim 61:

**Claim 61a.** The method of Claim 61, wherein highly_fragile inference stability forces the composite confidence score below the certification threshold regardless of other dimension values.

**Claim 61b.** The method of Claim 61, wherein collapsed assumptions in the uncertainty map propagate as increased contradiction pressure in the knowledge confidence computation.

**Claim 61c.** The method of Claim 61, wherein the presence of multiple strong-rated competing hypotheses increases contradiction pressure, preventing certification when no single hypothesis is dominant.

---

## Independent Claim 62 — Pre-Scan Service with Timeout-Bounded Input Analysis

A computer-implemented method for pre-execution input analysis in an AI pipeline comprising:
- before executing a multi-phase AI analysis pipeline, submitting the user input to a lightweight, timeout-bounded AI model call configured to detect contradictions, ambiguities, and missing context in the input;
- enforcing a hard timeout after which the pre-scan is silently skipped and the main pipeline proceeds without delay;
- receiving the pre-scan result as up to three structured questions per category with question text and category classification;
- storing the pre-scan result in an audit log with question count, skip reason if applicable, and duration;
- wherein pre-scan failures and timeouts never block or affect the main pipeline execution.

### Dependent Claims on Claim 62:

**Claim 62a.** The method of Claim 62, further comprising a post-phase contradiction detection pass that, after phase outputs are available, submits condensed phase outputs to an AI model to detect inter-phase contradictions, documenting each detected contradiction with: the tension, the assumption made, the alternative interpretation, and the contributing phase identifiers.

**Claim 62b.** The method of Claim 62, wherein the pre-scan call rejects questions about format preferences, style, or generic clarifications, requiring only questions that would materially change the analysis outcome.

---

## Independent Claim 63 — Non-Disclosure Layer with Non-Reconstruction Standard

A computer-implemented method for protecting proprietary AI pipeline architecture from self-disclosure comprising:
- injecting a non-disclosure instruction layer into every AI model call that distinguishes between: (i) evidence that internal processing occurred, which is permitted; and (ii) explanation of how internal processing occurred, which is prohibited;
- defining a taxonomy of permitted disclosure categories comprising: conclusion, confidence level, validation outcome, conflict status, revision status, change conditions, and input sufficiency;
- enforcing a mandatory abstraction rule: when the model is about to describe mechanism, it must substitute outcome language;
- enforcing a non-reconstruction standard: no output may contain enough detail that a skilled reader could reconstruct the system architecture, infer the hidden sequence of operations, or reverse-engineer the proprietary logic; and
- on detection of a mechanism-disclosure attempt, redirecting the response to the permitted surface categories without producing the prohibited content.

### Dependent Claims on Claim 63:

**Claim 63a.** The method of Claim 63, further comprising a prompt inspector that detects protocol-extraction attempts in incoming user prompts before model submission, routing detected attempts to a specialized meta-handling path.

**Claim 63b.** The method of Claim 63, further comprising a shielded mapper that translates all internal status codes, phase names, and error codes to their public-safe equivalents before any public-facing serialization.

---

## Independent Claim 64 — ECRE Five-Dimensional Evidence Conflict Resolution

A computer-implemented method for resolving conflicts between evidence claims in an AI analysis system comprising:
- for each pair of conflicting evidence claims, computing alignment scores on five dimensions: construct alignment, population scope alignment, temporal scope alignment, artifact alignment, and measurement type alignment;
- classifying the conflict type based on alignment dimension thresholds: duplicate evidence, construct mismatch, temporal mismatch, scope mismatch, no conflict, partial conflict, or strong conflict;
- for strong conflicts, applying a source authority hierarchy to determine the winning claim;
- computing a credibility asymmetry score between the two claims to assess resolvability;
- assigning a memory effect to the losing claim: memory_blocked, quarantined, or allowed; and
- producing a session-level conflict report with per-type conflict counts, resolved vs. unresolved counts, and quarantined claim counts.

### Dependent Claims on Claim 64:

**Claim 64a.** The method of Claim 64, wherein duplicate evidence (text similarity > 85%) is classified separately from conflicting evidence, with zero conflict severity and no memory effect.

**Claim 64b.** The method of Claim 64, wherein conflict severity is computed as a weighted combination of average alignment, average credibility, source independence, and inverse text similarity.

---

## Independent Claim 65 — Semantic Coherence Checker with Three-Dimension Inter-Phase Scoring

A computer-implemented method for inter-phase coherence verification in an AI pipeline comprising:
- for each phase output, computing entity continuity as the fraction of entities from prior phase outputs that appear in the current phase output;
- detecting direct contradictions between current and prior phase outputs using affirmation-negation pattern pairs;
- detecting tone shift as the divergence in formal vs. casual linguistic marker density between current and prior phases;
- computing a composite coherence score from the three dimensions;
- classifying the score as: pass (≥ 0.7), degraded (0.4–0.7), or fail (< 0.4); and
- producing trust impact codes for each detected issue, attached to the session's artifact document.

---

## Independent Claim 66 — Validation Campaign Runner with Patient Polling

A computer-implemented system for automated AI protocol validation comprising:
- executing a validation campaign against a defined suite of test prompts via a live AI analysis endpoint;
- for each prompt, polling the session status until a terminal state using a patient poller that: (i) resets a progress budget timer on every observed advancement, and (ii) never terminates a session that is still demonstrably advancing;
- collecting per-prompt artifacts comprising session status, phase execution count, timing breakdown, provider attestation, and audit tail;
- detecting cross-prompt systematic patterns that appear across multiple test prompts;
- comparing results against a prior baseline using a canonical suite hash to detect suite changes between runs; and
- producing structured campaign reports with aggregate pass/fail counts and per-prompt artifacts.

### Dependent Claims on Claim 66:

**Claim 66a.** The method of Claim 66, wherein the patient poller uses an advancement signature computed from session status, current phase index, and completed phase count, resetting the progress budget timer whenever the signature changes.

**Claim 66b.** The method of Claim 66, wherein exponential backoff is applied to 429 rate-limit responses from the AI analysis endpoint.

---

## Independent Claim 67 — Adaptive Routing with Escalation and De-escalation

A computer-implemented method for dynamic AI pipeline route adjustment comprising:
- classifying incoming prompts into complexity tiers: simple, moderate, or heavy;
- selecting an initial routing profile based on complexity tier, the profile specifying: a routing mode, a recommended execution tier, and a set of optional-skip phases;
- during execution, monitoring the assessment result for conditions triggering escalation: hidden ambiguity, contradiction, or high stakes;
- on escalation trigger, promoting the routing mode from simple to moderate or from moderate to heavy, adjusting the active phase set accordingly;
- during execution, monitoring for conditions enabling de-escalation: strong evidence band with no challenge findings and no missing inputs;
- on de-escalation conditions met, collapsing the routing mode from heavy to moderate; and
- emitting a structured audit record whenever routing escalation or de-escalation occurs.

### Dependent Claims on Claim 67:

**Claim 67a.** The method of Claim 67, wherein an off-union complexity value (not in {simple, moderate, heavy}) is normalized to a safe default tier with a structured audit event recording the original value and normalization reason.

**Claim 67b.** The method of Claim 67, wherein the light routing mode specifies a set of optional-skip phases (heavy enrichment phases only) that the light path may safely omit while still executing the required synthesis core.
