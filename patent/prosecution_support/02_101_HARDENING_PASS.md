> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: §101 Hardening Pass

## Overview
This document identifies all language in the claims, specification, and abstract that presents §101 risk under Alice/Mayo and recommends technically grounded rewrites. Every rewrite preserves full claim scope while recasting the invention in machine-implemented computational terms.

The RESONANCE system is strongest as a **governed AI runtime architecture** — a machine-implemented orchestration framework with cryptographic verification, adaptive publication control, and structured enforcement pipelines. No claim requires framing it as psychology, therapy, music analysis, or human cognition.

---

## §101 Risk Classification

### Risk Level Definitions
- **HIGH:** Language that directly mirrors "abstract idea," "mental process," or "law of nature" categories under Alice step 1. Needs rewrite before filing.
- **MEDIUM:** Language that an examiner could cite but that has a strong counterargument. Needs supporting argument prepared.
- **LOW:** Language that is borderline but unlikely to be raised given the overall computational framing.

---

## Claim-Level Audit

### Claim 1 — RISK: LOW
**Current:** "governing artificial intelligence output generation"
**Status:** ✓ Well-framed. Governing is a machine-implemented control function. No rewrite needed.
**Strengthen with:** After "user input," add "comprising one or more of: text data, structured query data, file data, or image data" to anchor input to concrete data types.

---

### Claim 4 — RISK: MEDIUM
**At-risk phrase:** "enforcing a mandatory abstraction rule wherein the artificial intelligence is required to substitute outcome-describing language whenever the artificial intelligence is about to produce mechanism-describing language"
**Risk:** An examiner could argue this is directing human mental activity ("describing") rather than machine computation.
**Rewrite:**
> "enforcing an abstraction enforcement rule configured to cause the artificial intelligence model to replace mechanism-identifying token sequences in a generated output with outcome-describing token sequences prior to output delivery"

**At-risk phrase:** "non-reconstruction standard wherein no output produced by the artificial intelligence contains sufficient detail to enable reconstruction"
**Risk:** "Enable reconstruction" sounds like a human mental assessment.
**Rewrite:**
> "a structural opacity standard wherein the governance system applies a trained classifier to each output to detect and suppress token sequences that satisfy a reconstruction-enabling pattern set defined by the governance system"

---

### Claim 5 — RISK: MEDIUM
**At-risk phrase:** "detect a protocol-extraction attempt comprising at least one of a self-referential query about the governance system, an instruction to reveal internal processing steps, or a recursive restart command"
**Risk:** "Self-referential query" and "instruction to reveal" sound like human linguistic interpretation.
**Rewrite:**
> "detect a protocol-extraction attempt by applying a set of pre-compiled extraction-pattern detectors to the user input, the extraction-pattern detectors configured to match at least one of: a self-reference pattern in which the user input contains a token sequence referencing the governance system itself, a disclosure-elicitation pattern in which the user input contains a token sequence requesting description of internal processing steps, or a restart-injection pattern in which the user input contains a token sequence configured to re-initialize or bypass the session state"

**Why this is stronger:** Reframes linguistic interpretation as pattern-detector application — a clearly mechanical computational step. Analogous to email spam filtering (found patent-eligible in multiple CAFC decisions).

---

### Claim 9 — RISK: MEDIUM
**At-risk phrase:** "falsifiability of a claim made in the synthesized output"
**Risk:** "Falsifiability" is a concept from philosophy of science; could be characterized as a mental/abstract judgment.
**Rewrite:**
> "a verification condition associated with a factual assertion in the synthesized output, the verification condition being a machine-evaluable criterion whose truth value can be determined by reference to observable data or a computable function at a specified future time"

**Supporting argument:** Falsifiability evaluation here is fully computational — it evaluates string patterns against date parsers, stores records in a database, and runs evaluation jobs on a schedule. There is no human judgment involved.

---

### Claim 11 — RISK: MEDIUM
**At-risk phrase:** "contradiction severity classification," "conclusion stability classification"
**Risk:** These sound like human assessments of argument quality.
**Rewrite for contradiction severity:**
> "a contradiction severity score computed by applying a cross-phase contradiction referee to pairs of phase outputs and classifying the detected contradiction as one of a set of predetermined severity classes based on the logical relationship between the contradicting outputs"

**Rewrite for conclusion stability:**
> "a conclusion stability classification assigned based on the variance of intermediate conclusions across phase outputs as measured by a lexical divergence metric"

**Strongest §101 argument for claim 11:** The multi-band confidence classification consumes numerical signals (grounding coverage ratio, verification failure count, etc.) and applies threshold comparisons to produce a machine state (publication band). This is indistinguishable from signal processing classification — consistently patent-eligible under Enfish/McRO.

---

### Claim 13 — RISK: LOW
**Status:** ✓ Well-framed as a multi-layer enforcement pipeline. The layer-by-layer sequential enforcement with recovery procedures is clearly machine-implemented.
**Strengthen with:** Add "wherein each enforcement layer is implemented as a deterministic computational function operating on the synthesized output as a data structure" to anchor each layer as a computation.

---

### Claim 15 — RISK: HIGH (Priority rewrite)
**Current title trigger:** "deterministic pre-phase artificial intelligence cognition"
**Risk:** "Cognition" is the single most dangerous word in the claim set. Examiners will flag this immediately under Alice step 1 as directed to mental processes. The claim itself is entirely computational (HMAC, cryptographic hash, data structure construction), but the title term will trigger a §101 rejection.

**Recommended claim title rewrite:**
> "A computer-implemented method for pre-phase inference preparation in an artificial intelligence processing pipeline"

**At-risk term in claim body:** "constructing a problem model"
**Risk:** "Problem model" sounds like human cognitive framing.
**Rewrite:**
> "constructing an input decomposition record comprising..."
(All fields remain identical — only the label changes.)

**At-risk term:** "generating a ranked set of hypotheses"
**Risk:** Hypothesis generation sounds like human scientific reasoning.
**Rewrite:**
> "generating, by a hypothesis generation module, a ranked set of candidate inference paths, each candidate inference path comprising..."

**At-risk term:** "applying an adversarial challenge"
**Risk:** "Adversarial" sounds like human debate/reasoning.
**Rewrite:**
> "applying, by a systematic invalidation tester, a set of four Boolean falsification tests to each candidate inference path"

**At-risk term:** "consequence simulation"
**Risk:** Simulation of consequences sounds like human forecasting.
**Rewrite:**
> "computing, by a consequence projection module, a structured outcome record for each candidate inference path comprising..."

**At-risk term:** "knowledge confidence score representing a ratio of facts verified by the problem model to inferences made"
**Risk:** "Knowledge" is a mental-process term.
**Rewrite:**
> "computing a verification coverage ratio as a quotient of the count of input-verified facts in the input decomposition record to the total count of inferential steps performed during execution"

**At-risk term:** "cognitive commit token"
**Rewrite:**
> "pre-phase preparation commit token"

**Overall strongest §101 argument for claim 15:** Each of the eight steps produces a concrete data structure (input decomposition record, ranked inference path set, uncertainty map, consequence record) or performs a cryptographic operation (HMAC computation, hash computation). The claim is directed to a specific computational improvement — eliminating unverified inferences from reaching the phase execution layer — analogous to the data integrity improvements found eligible in Visual Memory LLC and Ancora Technologies.

---

### Claim 26 — RISK: LOW
**Status:** ✓ Weighted scoring of evidence dimensions is clearly computational. Analogous to credit scoring (patent-eligible) and recommendation systems.
**Strengthen with:** Add "wherein each credibility dimension score is computed by applying a dimension-specific scoring function to one or more fields of the evidence object" to anchor each dimension as a computation.

---

### Claim 37 — RISK: MEDIUM
**At-risk phrase:** "classifying the in-progress user input into a difficulty tier from a plurality of difficulty tiers ordered by estimated computational depth of reasoning required"
**Risk:** "Depth of reasoning" sounds like human cognitive assessment.
**Rewrite:**
> "classifying the in-progress user input into a computational complexity tier from a plurality of complexity tiers, each complexity tier being associated with a corresponding execution route depth in the multi-phase artificial intelligence processing pipeline"

**At-risk phrase:** "inevitability determination that is set to true when the in-progress user input is classified as having a structurally pre-determined outcome that no analytical effort could alter"
**Risk:** "Analytical effort" sounds like human judgment.
**Rewrite:**
> "producing a structural predetermination flag that is set to a first value when the in-progress user input satisfies a set of structural predetermination criteria applied by a predetermination classifier, and set to a second value otherwise, wherein the structural predetermination criteria identify inputs whose outputs are computable as a mathematical function of the input without requiring inference"

---

## Specification-Level §101 Risks

### Domain-Specific Prompts (Phase 1–5 in deep-shield.ts)
**Issue:** The DETAILED_DESCRIPTION and example embodiments include descriptions of phases analyzing "emotional makeup," "core contradiction in emotional profile," "developmental disruption," and similar language derived from the music/psychology analysis prompts.
**Risk Level:** HIGH for any continuation directed at the analysis content. LOW for current claims (which don't cover prompt content).
**Recommendation:** The current claims are correctly drafted to avoid this language entirely. However, any continuation application covering the prompt content (domain-specific prompt framing) should reframe:
- "emotional makeup" → "behavioral signal profile"
- "developmental disruption" → "deviation from baseline behavioral pattern"
- "emotional label" → "behavioral classification token"
- "cognitive profile" → "input-derived behavioral signature"
- "psychological interpretation" → "structured behavioral signal classification"

### §14 — "Adaptive Memory Engine" Terminology
**Issue:** "Memory" in a computational context is generally safe, but "adaptive memory" could be misconstrued as directed to human memory.
**Recommendation:** Spec already uses "adaptive memory engine" which is fine. In claims, use "session history retrieval system with decay-weighted ranking" to be explicit.

### §11 — "Cognitive Modeling Layer"
**Issue:** "Cognitive modeling" appears in the spec (§10, §11) and FIG. 10.
**Recommendation:** Before filing, replace "Cognitive Modeling Layer" with "Input Complexity Modeling Layer" or "Inference Depth Modeling Layer" throughout the specification. The underlying system (Adaptive Intensity Scorer, Evidence Grounding Layer, WHY Logic Enforcement) is entirely computational.

---

## §101 Defensive Arguments to Prepare

### Alice Step 1 Defense (for all claims)
Every claim is directed to a specific improvement to computer functionality — specifically, to the problem of unverified, inconsistent, and ungoverned AI output. The claims solve technical problems:
- Unverifiable AI output provenance → cryptographic execution proof (Claims 6–8, 23)
- Inconsistent multi-phase AI reasoning → sequential validation gates (Claims 1–3)
- AI systems revealing their internal architecture → non-disclosure enforcement layer (Claims 4–5)
- AI systems producing undetectable fabrications → entity grounding mode enforcement (Claims 35–36)
- Recurring AI failure patterns going undetected → anomaly clustering engine (Claims 33–34)

### Alice Step 2 Defense (inventive concept)
The claims recite specific technical combinations not found in the prior art:
- HMAC-signed proof objects with recursive sorted-key execution hashing (Claim 6)
- Source-type credibility ceilings independent of dimension scoring (Claim 26)
- Hard constraint override based on dual-threshold (downside risk × control) (Claims 30–31)
- SHA-256 cluster keys with two-table promotion at occurrence threshold (Claims 33–34)
- Phase-grounding-mode taxonomy with concrete fabrication detection (Claims 35–36)

### McRO/Enfish Analogy
The multi-phase sequential enforcement with per-phase validation gates (Claims 1–3) is directly analogous to the animation pipeline found eligible in McRO — a specific multi-step computational pipeline producing a concrete output improvement (verified, trustworthy AI output).

---

## Priority Rewrite Summary

| Claim | Action | Priority |
|-------|--------|----------|
| 15 | Rename from "cognition" to "inference preparation"; rewrite 6 internal terms | URGENT |
| 4 | Rewrite abstraction rule in computational terms | HIGH |
| 5 | Rewrite protocol-extraction detection as pattern-matcher application | HIGH |
| 37 | Rewrite "reasoning depth" and "inevitability" in computational terms | HIGH |
| 9 | Rewrite "falsifiability" as machine-evaluable verification condition | MEDIUM |
| 11 | Rewrite "contradiction severity" and "conclusion stability" computationally | MEDIUM |
| 13 | Add "implemented as a deterministic computational function" language | LOW |
| 26 | Add per-dimension scoring function anchor | LOW |
