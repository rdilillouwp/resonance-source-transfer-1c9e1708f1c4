> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Claim Priority Matrix — RESONANCE Runtime Engine

*Ranks invention concepts by estimated commercial value, defensive value, breadth of protection potential, and risk of invalidity. Use this to prioritize attorney effort and prosecution budget.*

---

## Scoring Methodology

| Factor | Scale | Description |
|---|---|---|
| Commercial Value | 1–10 | Revenue-generating relevance; would a competitor want this? |
| Defensive Value | 1–10 | Ability to block competitors or create licensing leverage |
| Breadth Potential | 1–10 | How broadly can the concept be claimed without prior art risk? |
| Invalidity Risk | 1–10 | Risk of prior art invalidating the concept (higher = riskier) |
| §101 Risk | 1–10 | Risk of abstract idea rejection (higher = riskier) |

**Priority Score = Commercial × 0.30 + Defensive × 0.25 + Breadth × 0.25 - Invalidity × 0.10 - §101 × 0.10**

---

## Claim Priority Rankings

### Rank 1 — Multi-Phase AI Execution with Adaptive Routing (Claim Block A)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 9 | Every AI platform could benefit from structured routing |
| Defensive Value | 9 | Broad claim covering any multi-phase governance pipeline |
| Breadth Potential | 8 | High — concept is novel in combination |
| Invalidity Risk | 5 | LangChain/LlamaIndex exist but lack required-vs-optional phase distinction |
| §101 Risk | 4 | Technical improvement to how AI systems are structured — strong Alice argument |

**Priority Score: 9×0.30 + 9×0.25 + 8×0.25 - 5×0.10 - 4×0.10 = 2.70 + 2.25 + 2.00 - 0.50 - 0.40 = 6.05**

**Why lead with this:** Broadest commercial scope. Any AI governance platform that sequences AI calls through structured phases with formal phase classification is potentially covered. First independent claim in every application.

**Attorney Action:** Draft the broadest possible independent claim that captures multi-phase execution with a routing authority and required/optional phase distinction without limiting to specific phase counts, provider types, or implementation specifics.

---

### Rank 2 — Hardlock with Atomic Credit Restoration (Claim Block C)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 8 | Highly differentiated; no competitor does credit restoration on governance lockout |
| Defensive Value | 9 | Unique combination — hard to design around |
| Breadth Potential | 8 | The combination of terminal lockout + credit restoration is unique |
| Invalidity Risk | 3 | Very low — no prior art found for credit restoration on governance-triggered lockout |
| §101 Risk | 3 | Clear physical step (state change + database transaction) — not abstract |

**Priority Score: 8×0.30 + 9×0.25 + 8×0.25 - 3×0.10 - 3×0.10 = 2.40 + 2.25 + 2.00 - 0.30 - 0.30 = 6.05**

**Why high priority:** This is the most defensible claim — the combination of (1) governance-triggered terminal state, (2) atomic credit restoration, and (3) breach-type classified audit record is unprecedented in the AI space. No competitor has implemented this pattern.

**Attorney Action:** Ensure the independent claim captures the essential novelty: the credit restoration is triggered by a governance-layer decision, not a billing system action. The atomic nature (credit restoration + state write in a single transaction) is the key differentiator.

---

### Rank 3 — Cryptographic Execution Proof Chain (Claim Block D)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 9 | Extremely valuable in regulated industries (finance, legal, medical) |
| Defensive Value | 8 | Creates a verification ecosystem that competitors must match |
| Breadth Potential | 7 | Hash chains are known; specific input composition is the novel element |
| Invalidity Risk | 6 | Blockchain/hash chain art is voluminous; need to differentiate carefully |
| §101 Risk | 4 | Mathematical operation (hash) + technical effect (verifiable AI proof) |

**Priority Score: 9×0.30 + 8×0.25 + 7×0.25 - 6×0.10 - 4×0.10 = 2.70 + 2.00 + 1.75 - 0.60 - 0.40 = 5.45**

**Why high priority:** The verifiable AI execution proof is a major differentiator for enterprise and regulated use cases. The specific claim is the composition of the hash inputs (session identity + constraint selection snapshot + validated fields + output + validation results + timestamps) — not just "hash the output."

**Attorney Action:** Focus the claim on the specific hash chain inputs and the third-party verifiability property. Distinguish from general blockchain-for-AI-audit art by emphasizing: (1) constraint selection snapshot as hash input, (2) reproduction capability via recorded baseline config, (3) self-contained exportable certificate.

---

### Rank 4 — Deterministic Dominant Constraint Selection Tournament (Claim Block B)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 8 | Unique value prop for decision AI — no competitor does this |
| Defensive Value | 8 | Specific mechanism hard to design around |
| Breadth Potential | 6 | Tournament approach is novel; MCDM art exists |
| Invalidity Risk | 5 | AHP, ELECTRE, and TOPSIS are prior art; distinguish by AI context + specific categories |
| §101 Risk | 5 | Ranking algorithm + AI governance — need strong technical improvement argument |

**Priority Score: 8×0.30 + 8×0.25 + 6×0.25 - 5×0.10 - 5×0.10 = 2.40 + 2.00 + 1.50 - 0.50 - 0.50 = 4.90**

**Why high priority:** The constraint selection system is the most differentiating feature of the decision analysis capability. No competitor offers a structured, auditable constraint selection process. The tournament creates a defense-in-depth argument — even if the MCDM prior art covers the algorithm, the specific combination with AI session context, semantic clustering, proxy expansion, and protected system override is novel.

**Attorney Action:** Differentiate from MCDM prior art by emphasizing: (1) extraction of constraint candidates via AI model call, (2) semantic clustering for normalization, (3) proxy expansion preprocessing, (4) protected system override for preference-type targets, (5) audit trail incorporated into cryptographic certificate.

---

### Rank 5 — Four-Layer Cognitive Contract (Claim Block E)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 7 | Important for enterprise trust but harder to explain to customers |
| Defensive Value | 7 | Formal certification prereqs with named layers |
| Breadth Potential | 7 | Concept of named cognitive layers as certification prereqs is novel |
| Invalidity Risk | 4 | Constitutional AI, RLHF exist but operate at model level, not governance layer |
| §101 Risk | 5 | Layer enforcement as technical step vs. abstract certification criteria |

**Priority Score: 7×0.30 + 7×0.25 + 7×0.25 - 4×0.10 - 5×0.10 = 2.10 + 1.75 + 1.75 - 0.40 - 0.50 = 4.70**

---

### Rank 6 — ADES Artifact Class Delivery Gate (Claim Block G)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 7 | Prevents IP and quality failures — high operational value |
| Defensive Value | 7 | Any AI delivery system with artifact typing could be covered |
| Breadth Potential | 7 | Concept of artifact class + delivery gate is novel in AI context |
| Invalidity Risk | 3 | Minimal prior art for typed artifact delivery gating in AI context |
| §101 Risk | 4 | Concrete physical step (gate admission/rejection) |

**Priority Score: 7×0.30 + 7×0.25 + 7×0.25 - 3×0.10 - 4×0.10 = 2.10 + 1.75 + 1.75 - 0.30 - 0.40 = 4.90**

---

### Rank 7 — Cross-Phase Contradiction Referee (Claim Block F)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 7 | Quality-critical feature; differentiator for multi-phase AI systems |
| Defensive Value | 7 | Named rule + disposition lifecycle is specific |
| Breadth Potential | 6 | Post-analysis consistency checking has some prior art |
| Invalidity Risk | 5 | Logical consistency checking is known; distinguish by AI phase context |
| §101 Risk | 5 | Rule-based checking + repair-and-escalate mechanism |

**Priority Score: 7×0.30 + 7×0.25 + 6×0.25 - 5×0.10 - 5×0.10 = 2.10 + 1.75 + 1.50 - 0.50 - 0.50 = 4.35**

---

### Rank 8 — Terminal Authority / Publication State Translation (Claim Block H)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 6 | Governance architecture — important but less visible to customers |
| Defensive Value | 7 | Chokepoint architecture is a structural patent |
| Breadth Potential | 6 | Architectural pattern claims have broad scope potential |
| Invalidity Risk | 3 | No prior art for AI state translation chokepoint pattern |
| §101 Risk | 6 | Pure architectural claim — Alice risk moderate |

**Priority Score: 6×0.30 + 7×0.25 + 6×0.25 - 3×0.10 - 6×0.10 = 1.80 + 1.75 + 1.50 - 0.30 - 0.60 = 4.15**

---

### Rank 9 — BYOK Baseline Isolation (Claim Block I)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 7 | Unique comparison feature; addresses enterprise key control concern |
| Defensive Value | 6 | Specific combination of isolation + reproducibility config |
| Breadth Potential | 6 | BYOK is known; the reproducibility config + comparison is the novel element |
| Invalidity Risk | 5 | BYOK patterns exist in general; distinguish by governance context + replay |
| §101 Risk | 4 | Technical security architecture claim |

**Priority Score: 7×0.30 + 6×0.25 + 6×0.25 - 5×0.10 - 4×0.10 = 2.10 + 1.50 + 1.50 - 0.50 - 0.40 = 4.20**

---

### Rank 10 — Emergent Function Detection (Claim Block J)

| Factor | Score | Notes |
|---|---|---|
| Commercial Value | 5 | Admin feature; important for platform health but not user-facing |
| Defensive Value | 6 | Behavioral fingerprinting of AI sessions is novel |
| Breadth Potential | 5 | Anomaly detection for AI systems has some prior art |
| Invalidity Risk | 6 | AI behavior monitoring / RLHF monitoring has some prior art |
| §101 Risk | 6 | Pattern detection / classification — Alice risk elevated |

**Priority Score: 5×0.30 + 6×0.25 + 5×0.25 - 6×0.10 - 6×0.10 = 1.50 + 1.50 + 1.25 - 0.60 - 0.60 = 3.05**

---

## Recommended Filing Strategy

### Application 1 (File First — Broadest Claims)
**Focus:** Multi-phase execution governor + certification (Claim Block A) + hardlock with credit restoration (Claim Block C) + cryptographic proof chain (Claim Block D)

**Rationale:** These three concepts together describe the core of the system and have the strongest commercial and defensive value. They can be claimed in a single application with a unifying narrative: "a system for governed AI execution that routes inputs adaptively, enforces terminal lockout with credit restoration, and produces verifiable execution proof."

### Application 2 (File Within 6 Months)
**Focus:** Constraint selection tournament (Claim Block B) + four-layer cognitive contract (Claim Block E)

**Rationale:** Decision-specific features that differentiate RESONANCE from general AI orchestration. These are specific enough to avoid prior art in general MCDM while being broad enough to cover competitive entries into the AI decision space.

### Application 3 (File Within 12 Months)
**Focus:** Artifact class delivery gate (Claim Block G) + contradiction referee (Claim Block F) + publication state translation (Claim Block H)

**Rationale:** These are important defensive claims for the governance architecture but are less commercially urgent than Applications 1 and 2.

### Continuation Applications
File continuations from Application 1 to add:
- BYOK baseline isolation (Claim Block I)
- Emergent function detection (Claim Block J)
- Adaptive memory (non-drafted concept)
- Synthesis normalization (non-drafted concept)

---

## Budget Guidance

*[ATTORNEY FLAG: These are rough estimates for planning purposes only. Actual costs vary by attorney, prosecution complexity, and office action history.]*

| Phase | Estimated Cost (USD) |
|---|---|
| Provisional application (single) | $3,000–$8,000 |
| Prior art search (professional) | $3,000–$5,000 per search area |
| Non-provisional application (per app) | $15,000–$30,000 |
| Office action response (per OA) | $5,000–$15,000 |
| PCT filing (if foreign protection desired) | $5,000–$10,000 + national phase costs |
| Total for 3 applications through allowance | $60,000–$150,000+ |
