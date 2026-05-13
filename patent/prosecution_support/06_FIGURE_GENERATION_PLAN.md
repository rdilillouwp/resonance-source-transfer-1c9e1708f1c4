> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: Figure Generation Plan

## Purpose
Suggests nine additional patent figures not currently in the package. For each figure, provides: title, components to include, data flow description, patentability rationale, and the claims it supports. These figures are intended for continuation applications and for supplementing the parent CIP's specification.

Existing figures FIG. 1–22 are already in the package. The figures below are designated FIG. 23–31 for planning purposes; numbering is subject to attorney revision.

---

## FIG. 23 — End-to-End Session Lifecycle State Machine

**Title:** Session Lifecycle State Machine with Three-Layer Status Coordination and Governance Checkpoints

**Components:**
- Three concurrent state tracks: session-layer status, finalization-layer status, output-layer status
- All ten canonical session states with directed transition arrows
- Governance checkpoint markers at: phase execution start, first validation gate, retry boundary, hardlock trigger, synthesis start, four-layer contract entry, publication decision, output delivery
- DB-layer enforcement block showing legal-combination enforcement and immutable terminal lock
- Asynchronous post-delivery processing block (certificate generation, anomaly clustering, accuracy ledger update)

**Data Flow:**
Input received → session-layer transitions from `pending` to `running` → phases execute with validation gate evaluation at each → on retry threshold: hardlock trigger → immutable terminal lock set → both finalization-layer and output-layer forced to terminal states → on success: synthesis → four-layer contract → publication decision → output delivery → post-delivery async processing

**Patentability Rationale:**
Illustrates the three-layer status coordination (independent claims 18–20) and the immutable terminal lock (claim 2). The DB-layer legal combination enforcement is a novel technical mechanism not present in conventional AI pipelines. This figure supports §101 arguments by showing that the invention is directed to a concrete machine state management system.

**Claims Supported:** 1, 2, 3, 18

---

## FIG. 24 — Multi-Provider AI Architecture with BYOK Sidecar Execution

**Title:** Multi-Provider AI Architecture with BYOK Credential Isolation and Provider Routing

**Components:**
- Three AI provider modules (OpenAI, Anthropic, Gemini) with provider-specific adapters
- In-flight request coalescer between routing governor and provider layer
- BYOK sidecar module showing: browser-side sessionStorage vault, per-request header injection path, server-side key format validation, zero-persistence guarantee (no log, no DB write)
- Request fingerprint computation and deduplication registry
- Provider timeout/keepalive transport layer
- Phase reuse cache with 10-component formal key structure

**Data Flow:**
Routing governor selects provider → checks request fingerprint against deduplication registry → on duplicate: returns coalesced result from in-flight map → on unique: checks phase reuse cache → on cache miss: constructs provider call with BYOK header injection → provider executes → result returned and stored in reuse cache → coalesced result provided to all waiters

**Patentability Rationale:**
The BYOK zero-persistence guarantee (keys never stored, logged, or persisted — only injected per-request) combined with the in-flight coalescer and phase reuse cache is a novel combination for governed AI systems. The 10-component formal cache key ensures that cached results are only reused when all material execution parameters are identical.

**Claims Supported:** Supports BYOK continuation family; supports phase reuse cache continuation

---

## FIG. 25 — Evidence Aggregation and Conflict Resolution Pipeline

**Title:** End-to-End Evidence Processing Pipeline: Intake, ECPE Credibility Scoring, ECRE Conflict Resolution, and Memory Effect Application

**Components:**
- Evidence intake layer showing evidence object fields (claim body, source type, claim type, population scope, temporal scope)
- ECPE 12-dimension scoring block with dimension weight table and source-type credibility ceiling table
- Composite credibility-and-strength score computation
- ECRE 5-dimension alignment scoring block
- Conflict classification taxonomy (duplicate, mismatch, no conflict, partial, strong, unresolved)
- Source authority hierarchy block
- Winner/loser designation and adjusted weight assignment
- Memory effect application block (quarantine / memory-blocked / allowed paths)
- Evidence pool state after conflict resolution

**Data Flow:**
Evidence objects enter intake → ECPE scores each object → credibility ceiling applied → composite score stored → pairs of evidence objects evaluated by ECRE → alignment scores computed → conflict type assigned → on strong conflict: source authority ranking determines winner → memory effect applied to loser → evidence pool updated with adjusted weights and memory effect flags

**Patentability Rationale:**
The combination of ECPE source-type credibility ceilings (which operate independently of dimension scores) with ECRE memory effect classification (quarantine/block/allow) is a novel evidence management architecture for AI systems. This figure is essential for supporting claims 26–29 and for any continuation directed at AI evidence management.

**Claims Supported:** 26, 27, 28, 29

---

## FIG. 26 — Adaptive Publication Control: Confidence Band to Output Pathway

**Title:** Confidence-Tiered Adaptive Publication Control System with Structural Evidence Insufficiency Override

**Components:**
- 8-signal evidence input block (grounding coverage ratio, strong grounding ratio, verification failures, critical unverified claims, contradiction severity, missing inputs, conclusion stability, external evidence flag)
- Three-band classification engine (strong / qualified / low)
- Strong band condition evaluation (5 named criteria)
- Structural evidence insufficiency detection path
- Decision shape classifier (6 named types: binary choice, comparative analysis, prioritization, experiment design, timing decision, remediation planning)
- Safety/content-policy concern check
- Override path: low → qualified with advisory publication
- Publication permission set derivation
- Output delivery tier assignment

**Data Flow:**
Phase execution produces evidence signals → 8 signals evaluated → confidence band assigned → on low band: structural evidence insufficiency check → on insufficiency + decision shape + no safety concern: reclassify to qualified → on qualified band: advisory caveat injection → publication permissions determined → output tier assigned

**Patentability Rationale:**
The structural evidence insufficiency override path (decision shape + no safety concern → reclassify from low to qualified) is a novel rule not present in prior AI systems. This path prevents suppression of genuinely useful advisory output simply because perfect evidence grounding is unavailable — a technical improvement over binary confidence scoring systems.

**Claims Supported:** 11, 13

---

## FIG. 27 — Cross-Session Failure Hardening and Pattern Learning Architecture

**Title:** Session-Level Failure Learning (SLFL) System: Failure Classification, Behavioral Signature Computation, Recurrence Engine, and Pre-Run Rule Injection

**Components:**
- Failure detection module with 12-code enumerated failure taxonomy
- Behavioral signature computation block (session attributes → signature hash)
- Cross-session recurrence engine with similarity scoring
- Drift guard block evaluating whether prior rules are still applicable
- Reinforcement rule registry (database-backed, persistent)
- Pre-run rule injection point at session initiation
- Anomaly clustering engine (terminal snapshot → SHA-256 cluster key → two-table promotion)
- Alert integration path for promoted clusters

**Data Flow:**
Session failure detected → failure code assigned → behavioral signature computed → recurrence engine queries registry for similar prior signatures → on match above threshold: drift guard evaluates rule applicability → applicable rules injected into next session pre-run context → anomaly clustering engine processes terminal snapshot → cluster key computed → staging/promotion path executed → on promotion: alert emitted

**Patentability Rationale:**
The combination of SLFL (cross-session behavioral signature matching) with the anomaly clustering engine's two-table promotion path provides two complementary failure-pattern detection mechanisms operating at different time scales: SLFL acts per-session, while anomaly clustering detects patterns across arbitrary time periods. This dual-mechanism architecture is novel.

**Claims Supported:** 12, 33, 34

---

## FIG. 28 — Non-Disclosure Architecture: System Overview

**Title:** Non-Disclosure Architecture: NDL Injection, Prompt Inspection, Meta-Handling, Abstraction Enforcement, and Synthesis Correction

**Components:**
- Session initiation block with NDL injection (single injection, no per-call reactivation)
- NDL content structure: permitted disclosures set, prohibited disclosures set, abstraction enforcement rule, non-reconstruction standard
- Every-call path: NDL verified in each AI model call context
- Prompt inspector block: self-reference detector, disclosure-elicitation detector, restart-injection detector
- Extraction attempt routing: meta-handling path vs. normal execution path
- Synthesis correction layer: post-synthesis scan for mechanism-describing tokens, protocol-internal language removal, semantic hardening audit
- Prohibited content types: internal phase names, layer names, module names, scoring thresholds, execution route details, session identifiers in output

**Data Flow:**
Session start → NDL injected → for each user input: prompt inspector evaluates → on extraction attempt: meta-handler produces permitted-only response → on normal input: AI call proceeds with NDL active → phase output produced → synthesis correction layer scans and corrects → prohibited content removed or replaced → delivery gate evaluates final output

**Patentability Rationale:**
The NDL architecture solves a concrete technical problem — AI systems revealing their internal implementation details in output. The combination of session-initiation injection with per-output synthesis correction provides defense-in-depth not present in conventional prompt engineering approaches. This figure is essential for any continuation directed at AI system confidentiality or anti-reverse-engineering.

**Claims Supported:** 4, 5, 22

---

## FIG. 29 — Decision Convergence Engine: Multi-Dimensional Scoring and Divergence Detection

**Title:** Decision Class Convergence Engine with Hard Constraint Override, Pre/Post-Normalization Divergence Detection, and Output Integrity Verification

**Components:**
- Pre-scoring SHA-256 hash computation on synthesized output
- Decision state object field resolution for 5 dimensions (reversibility, downside risk, control, feasibility, upside)
- Hard constraint evaluation block (downside risk ≥ 0.85 AND control ≤ 0.30 → hard-blocked set)
- Hard-blocked set and eligible set separation
- Multi-dimensional scoring function applied to eligible set
- Pre-normalization winner (ignoring hard-blocked set)
- Post-normalization winner (from eligible set only)
- Divergence flag A (pre ≠ post)
- Lexical pattern matching: synthesized output → decision class
- Divergence flag B (lexical class ≠ post-normalization winner)
- Post-scoring SHA-256 hash re-computation and equality assertion
- Convergence result record persistence

**Data Flow:**
See §21 of DETAILED_DESCRIPTION. This figure makes the dual-divergence detection mechanism visually explicit: divergence flag A detects constraint-system divergence; divergence flag B detects model-output divergence from the scoring result.

**Patentability Rationale:**
The dual-divergence detection (A and B) is novel. No prior AI decision system cross-validates the scoring layer's winner against the lexical content of the AI's own output and records a divergence when they differ. This cross-validation is a concrete technical improvement.

**Claims Supported:** 30, 31, 32, 39

---

## FIG. 30 — Live Input Analyzer: Real-Time Pre-Submission Pipeline

**Title:** Live Input Analyzer: Sub-Second Pre-Submission Analysis with Inevitability Detection and Pattern-Based Fallback

**Components:**
- Input event trigger (keystroke / composition event)
- Hard time budget timer (< 900ms)
- AI-assisted rapid analysis pass: four concurrent sub-tasks (contradiction, assumption, missing context, difficulty tier)
- Inevitability classifier (structural predetermination evaluation)
- Time budget gate: budget expired?
- Pattern-based fallback path: pre-compiled regex detectors, inevitability = false
- Result merge block
- Pre-submission feedback delivery to user interface
- Integration with main session execution pipeline: difficulty tier influences route selection

**Data Flow:**
See §24 of DETAILED_DESCRIPTION. Key visual elements: the parallel execution of four sub-tasks within the budget, the hard cutoff at 900ms forcing fallback, and the feedback delivery path to the UI before session execution begins.

**Patentability Rationale:**
The sub-1s time budget with graceful degradation to a no-AI-call fallback (while maintaining all output structure fields) is a novel engineering approach. The inevitability classifier — detecting structurally pre-determined outcomes before any AI call is made — is a genuine innovation: it prevents wasted AI computation on tautologies and known-outcome inputs.

**Claims Supported:** 37, 38

---

## FIG. 31 — Continuation Family Overview: System Boundary and Extension Points

**Title:** RESONANCE Governance System: Boundaries, Extension Points, and Continuation Application Coverage Map

**Components:**
- Central governance system boundary box containing all existing claims
- External boundary interfaces:
  - AI provider interface (multi-provider, BYOK) → continuation family A
  - Evidence intake interface → continuation family B (evidence management)
  - User input interface (live analyzer, pre-scan) → continuation family C
  - Output delivery interface (multi-channel, streaming) → continuation family D
  - External verification interface (falsifiability evaluation) → continuation family E
  - Administrative interface (override matrix, cost dashboard) → continuation family F
- Annotation of which claims attach to which boundary interface
- Dotted-line boxes showing proposed continuation application scope for each family

**Patentability Rationale:**
This planning figure serves as a roadmap for prosecution strategy and continuation application filing. It is not a typical USPTO figure but is valuable for attorney internal use during claim development. It makes explicit which system interfaces remain unclaimed in the parent and are reserved for continuation protection.

**Claims Supported:** All claims (cross-reference map)

---

## Figure Production Priority

| Figure | Priority | Supporting Claims | Status |
|--------|----------|------------------|--------|
| FIG. 23 — Session Lifecycle State Machine | HIGH | 1, 2, 3, 18 | To be drafted |
| FIG. 25 — Evidence Pipeline | HIGH | 26–29 | To be drafted |
| FIG. 26 — Adaptive Publication Control | HIGH | 11, 13 | To be drafted |
| FIG. 28 — Non-Disclosure Architecture | HIGH | 4, 5, 22 | To be drafted |
| FIG. 27 — Cross-Session Failure Hardening | MEDIUM | 12, 33, 34 | To be drafted |
| FIG. 29 — Decision Convergence | MEDIUM | 30–32, 39 | See FIG. 19 (exists) |
| FIG. 30 — Live Input Analyzer | MEDIUM | 37, 38 | See FIG. 22 (exists) |
| FIG. 24 — BYOK + Coalescer | LOW (continuation) | BYOK family | To be drafted |
| FIG. 31 — Continuation Map | LOW (internal use) | All | To be drafted |
