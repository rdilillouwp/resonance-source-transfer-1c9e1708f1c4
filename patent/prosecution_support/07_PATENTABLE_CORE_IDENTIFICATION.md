> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: Patentable Core Identification

## Purpose
Rank and characterize the strongest patentable cores in the RESONANCE system, prioritized by: (1) technical novelty over prior art, (2) commercial importance, (3) design-around difficulty, (4) §101 defensibility, and (5) claim breadth achievable.

This is the attorney's priority list: what to protect first, what to fight for in prosecution, and what to reserve for continuations.

---

## Tier 1 — Strongest Cores (File and Fight Hard)

### Core A: Tamper-Evident HMAC-Signed Execution Proof Object
**Claims:** 6, 7, 8, 23
**Technical description:** A cryptographic hash chain spanning multi-phase AI execution, anchored by an HMAC-signed Decision Proof Object with canonical sorted-key execution hash computation, embedded replay object for input substitution detection, and a verification function producing field-level mismatch records.

**Novelty basis:**
- Cryptographic provenance for AI model inference output is unaddressed in prior art
- The combination of phase-level chained hashing + HMAC-sealed session-level proof object + sorted-key canonical hash (invariant to key insertion order) is not present in any known patent
- The field-level mismatch reporting by the verification function goes beyond simple hash comparison

**§101 strength:** STRONG. Directly analogous to data integrity verification (consistently patent-eligible). Every step is a concrete cryptographic computation producing a tangible data structure.

**Design-around difficulty:** HIGH. Any system that provides verifiable AI output provenance will need some form of hash chain or digital signature. The specific combination of chained phase hashes + sorted-key execution hash + HMAC is difficult to design around without sacrificing the provenance properties.

**Commercial importance:** CRITICAL. As AI governance regulation increases (EU AI Act, US executive orders), verifiable execution provenance will be required for regulated deployments. This is the most commercially durable core.

**Recommended prosecution posture:** Fight for maximum breadth on claim 6. The independent claim should be defended as broadly as possible — the cryptographic proof architecture is the foundation of all other verification claims.

---

### Core B: Multi-Band Confidence Classification with Structural Insufficiency Override
**Claims:** 11
**Technical description:** An 8-signal multi-band confidence classifier that assigns AI outputs to strong/qualified/low publication bands, with a specific override path that reclassifies low-band outputs to qualified when three conditions are simultaneously satisfied: structural evidence insufficiency (not a safety concern), presence of a decision-shape input, and absence of content-policy concern.

**Novelty basis:**
- Prior art confidence systems are binary (publish/don't publish) or use simple threshold scoring
- The triple-condition override (insufficiency + decision shape + no safety concern) is a novel rule that has no prior art analogue
- The 8-signal input combining grounding ratios, verification failure counts, contradiction severity, and external evidence availability is a novel evidence aggregation architecture

**§101 strength:** STRONG. The classification system consumes numerical signals and applies threshold comparisons — directly analogous to credit scoring and medical diagnosis systems found eligible under Alice step 2.

**Design-around difficulty:** HIGH. The triple-condition override path is specific enough that any system omitting one of the three conditions would have different behavior. The 8-signal input space makes the system difficult to replicate without detailed knowledge of the implementation.

**Commercial importance:** HIGH. Confidence-gated publication is the most visible user-facing feature and is central to the "Certified / Advisory / Withheld" output taxonomy.

**Recommended prosecution posture:** Defend the triple-condition override path aggressively. If examiner cites prior art on the broader confidence classification, narrow to the override path as a fallback — it is independently novel.

---

### Core C: Phase Grounding Mode Taxonomy with Concrete Fabrication Detection
**Claims:** 35, 36
**Technical description:** A phase-specific entity overlap enforcement system that assigns each processing phase to one of four grounding modes (strict-evidence, abstract-reasoning, synthesis, mixed), each with a different entity overlap enforcement threshold and failure policy, combined with a concrete claim fabrication detector that specifically identifies monetary amounts, percentages, and quoted citations in phase output that are absent from user input.

**Novelty basis:**
- Phase-grounded entity overlap enforcement in AI pipelines is not addressed in prior art
- The four-mode taxonomy with different failure policies (hard enforcement failure vs. soft quality demotion) based on the reasoning context of each phase is novel
- The fabrication detector specifically targeting concrete numerical and citation-type claims is novel — prior art anti-hallucination systems operate on semantic similarity, not on specific concrete claim types

**§101 strength:** STRONG. Pattern matching on text data to identify specific numeric and citation patterns is classic computational processing. The entity overlap ratio computation is a clearly mechanical process.

**Design-around difficulty:** HIGH. Any system that checks entity consistency will need some form of overlap measurement. The specific grounding-mode taxonomy makes design-around difficult without accepting reduced anti-hallucination effectiveness.

**Commercial importance:** HIGH. As AI hallucination becomes a legal liability in high-stakes domains, this mechanism directly addresses the most harmful form of hallucination (inventing specific facts).

---

### Core D: Cross-Session Anomaly Clustering with Durable Two-Table Promotion
**Claims:** 33, 34
**Technical description:** A cross-session failure pattern registry that computes SHA-256 cluster keys from terminal state snapshots, maintains failure pattern occurrence state in a two-table relational database (staging + permanent), and promotes patterns from staging to permanent upon reaching an occurrence threshold.

**Novelty basis:**
- Cross-session failure pattern detection in AI governance systems is unaddressed in prior art
- The two-table staging/promotion architecture (which requires no in-memory state and survives process restarts) is a novel implementation pattern for failure pattern detection
- The SHA-256 cluster key computed from terminal state snapshot fields is a novel mechanism for identifying structurally equivalent failure patterns across sessions

**§101 strength:** STRONG. Database operations, hash computation, and threshold comparison — all concrete computational steps producing durable database records.

**Design-around difficulty:** MEDIUM. A defendant could use different promotion thresholds or different cluster key computation, but would still need to implement some equivalent cross-session state management.

**Commercial importance:** MEDIUM-HIGH. Valuable for enterprise deployments that need to detect systematic AI failure patterns without analyzing individual sessions.

---

## Tier 2 — Strong Cores (Defend, Consider Continuation)

### Core E: Sequential Multi-Phase Execution with Validation Gates and Terminal Enforcement
**Claims:** 1, 2, 3
**Technical description:** The foundational governance architecture — sequential phase execution where each phase must pass its validation gate before the next begins, with hardlock terminal enforcement on retry threshold exhaustion.

**Novelty basis:**
- Sequential enforcement with per-phase validation gates applied to AI inference is novel — prior art CI/CD pipelines apply gates to build artifacts, not to inference outputs
- The hardlock terminal authority with enumerated canonical failure codes and immutable terminal lock is novel in AI systems

**§101 strength:** STRONG. Sequence enforcement + gate evaluation + state machine transition = concrete machine implementation.

**Design-around difficulty:** MEDIUM. A defendant could implement a parallel phase architecture without per-phase gates. However, the specific combination of sequential enforcement + validation gates + terminal halt is the commercially critical feature.

**Commercial importance:** CRITICAL — this is the core governance claim that makes the system a "governed AI runtime" rather than a simple inference system. Its breadth is essential for the product narrative.

**Recommended prosecution posture:** Broad independent claim at all costs. Expect §103 rejections citing CI/CD pipeline patents; argue that applying sequential gate enforcement to AI inference phase outputs is non-obvious because AI phase outputs are stochastic and non-deterministic, making gate evaluation fundamentally different from build artifact validation.

---

### Core F: Non-Disclosure Instruction Layer with Protocol Extraction Defense
**Claims:** 4, 5
**Technical description:** Session-scoped instruction injection preventing mechanism disclosure, combined with a prompt inspector that detects protocol-extraction attempts and routes them to a meta-handling path.

**Novelty basis:**
- System prompt-based confidentiality enforcement is known (NDA prompting), but the combination of: session-level injection + per-output synthesis correction + prompt inspector + meta-handler response is novel as an integrated anti-extraction architecture
- The prohibited/permitted disclosure taxonomy with mandatory abstraction enforcement is novel

**§101 strength:** MEDIUM-HIGH. The injection and inspection are mechanical. The "abstraction rule" enforcement could be challenged as directing human-like linguistic behavior; prepare the §101 argument described in 02_101_HARDENING_PASS.md.

**Commercial importance:** HIGH. Increasingly important as enterprises deploy AI systems and need to protect proprietary orchestration logic from extraction via prompt injection.

---

### Core G: ECPE 12-Dimension Evidence Credibility Scoring with Source-Type Ceilings
**Claims:** 26, 27
**Technical description:** 12-dimension weighted credibility scoring with source-type credibility ceilings that cap the maximum achievable credibility score based on source type, independent of dimension scores.

**Novelty basis:**
- Multi-dimensional evidence credibility scoring is used in academic research synthesis, but its application as a machine-implemented real-time AI pipeline component is novel
- Source-type credibility ceilings that override dimension scores (regardless of how well the evidence scores on the dimensions themselves) is a novel mechanism preventing lower-reliability source types from being treated as high-credibility simply because their content appears high-quality

**§101 strength:** STRONG. Weighted scoring with table lookups is clearly computational.

**Commercial importance:** HIGH for high-stakes domains (medical, legal, financial) where evidence source quality is legally significant.

---

### Core H: Decision Class Convergence with Hard Constraint Override
**Claims:** 30, 31, 32, 39
**Technical description:** Multi-dimensional decision class scoring with a pre-scoring hard constraint that blocks any decision class meeting dual threshold conditions (downside risk ≥ threshold AND control ≤ threshold), combined with divergence detection between pre-normalization and post-normalization winners.

**Novelty basis:**
- Multi-dimensional decision scoring is known in decision theory, but its implementation as a machine-executed step within an AI output governance pipeline with pre-scoring hard constraint override is novel
- The dual divergence detection (scoring divergence + lexical divergence from AI output text) is novel

**§101 strength:** STRONG. Scoring functions, threshold comparisons, hash computations — all concrete.

**Commercial importance:** HIGH for enterprise decision support applications. The hard constraint override directly addresses the "AI recommends risky actions" problem.

---

## Tier 3 — Valuable Cores (Reserve for Continuation)

### Core I: Live Input Analyzer with Inevitability Detection
**Claims:** 37, 38
**Novelty:** Sub-1s pre-submission analysis + inevitability detection concept
**Priority:** File in parent CIP (already included). Strong continuation opportunity for streaming variant and on-device variant.

### Core J: Pre-Phase Inference Preparation Pipeline (9-Step)
**Claims:** 15
**Novelty:** Mandatory pre-execution cognitive pipeline producing HMAC commit token
**Priority:** HIGH — but §101 risk on "cognitive" terminology requires rewrite before aggressive prosecution. After rewrite, this is a Tier 1 core.

### Core K: Four-Layer Sequential Publication Enforcement
**Claims:** 13, 14, 25
**Novelty:** Strictly ordered enforcement layers with recovery (not bypass) on failure
**Priority:** HIGH. Continuation opportunity for N-layer embodiment without "four" hard-coding.

### Core L: Cross-Session Failure Hardening (SLFL)
**Claims:** 12
**Novelty:** Behavioral signature + drift guard + pre-run rule injection
**Priority:** MEDIUM. Continuation opportunity for distributed/federated variant.

---

## Core Priority Matrix

| Rank | Core | Claims | Novelty | §101 | Design-Around | Commercial |
|------|------|--------|---------|------|---------------|------------|
| 1 | Tamper-Evident Execution Proof | 6–8, 23 | ★★★★★ | ★★★★★ | ★★★★ | ★★★★★ |
| 2 | Multi-Band Confidence + Override | 11 | ★★★★★ | ★★★★★ | ★★★★ | ★★★★★ |
| 3 | Phase Grounding + Fabrication Detection | 35–36 | ★★★★★ | ★★★★★ | ★★★★ | ★★★★ |
| 4 | Anomaly Clustering (two-table) | 33–34 | ★★★★ | ★★★★★ | ★★★ | ★★★★ |
| 5 | Sequential Governance + Terminal Halt | 1–3 | ★★★★ | ★★★★★ | ★★★ | ★★★★★ |
| 6 | NDL + Extraction Defense | 4–5 | ★★★★ | ★★★★ | ★★★★ | ★★★★ |
| 7 | ECPE 12-Dimension Scoring | 26–27 | ★★★★ | ★★★★★ | ★★★ | ★★★★ |
| 8 | Decision Convergence + Hard Constraint | 30–32, 39 | ★★★★ | ★★★★★ | ★★★ | ★★★★ |
| 9 | Pre-Phase Inference Pipeline | 15 | ★★★★ | ★★★ | ★★★★ | ★★★★ |
| 10 | Four-Layer Publication Enforcement | 13–14 | ★★★★ | ★★★★★ | ★★★ | ★★★★ |
