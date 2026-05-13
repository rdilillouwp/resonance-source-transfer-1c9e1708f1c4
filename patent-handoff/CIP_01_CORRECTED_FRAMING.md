> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# CIP Document 01: Corrected Framing — One System, Two Levels of Disclosure
## Urban Wolf Protocol: RESONANCE = RESONANCE Runtime Engine

---

## 1. The Core Fact

**Urban Wolf Protocol: RESONANCE and the RESONANCE Runtime Engine are the same product.**

"Urban Wolf Protocol: RESONANCE" is the full product name. "RESONANCE" is the software. The provisional application 63/804,085 was filed using the RESONANCE protocol specification document — which describes the system from a **behavioral and governance perspective**: what rules it enforces, how phases are sequenced, what the hardlock mechanism does, how output variants are validated, how confidence tiers govern publication.

The technical implementation — the code in the RESONANCE Runtime Engine — is the **same invention described at a deeper technical level**: the cryptographic proof chain, the constraint selection algorithm, the session state machine, the 9-step cognitive pipeline, the SLFL cross-session learning system, and all the other systems documented in this package.

---

## 2. What This Means for the CIP

This is a textbook continuation-in-part scenario:

| Provisional (63/804,085) | CIP |
|---|---|
| Describes RESONANCE **behaviorally** | Describes RESONANCE **technically** |
| What the system enforces | How the system enforces it |
| Phase chain exists and is mandatory | Phase chain implemented with typed contracts, dependency map, commutativity annotations |
| Hardlock terminates sessions | Hardlock has canonical codes, HMAC-signed audit trail, admin override with permission matrix |
| Output is validated before publication | Validation is a four-layer contract with cryptographic proof of each layer's execution |
| Confidence tiers govern output permissions | Confidence computed from 12-dimension credibility scoring, decay-scored memory, adversarial challenge |
| Section 0 governs all AI behavior | Execution Governor + Non-Disclosure Layer injected into every model call |

**The priority date story is clean:** The May 12, 2025 provisional covers the core governance concepts. The CIP's filing date covers the specific technical implementations that were built after the provisional was filed.

---

## 3. Concept-to-Implementation Map

### 3.1 "Execution Chain Enforcement" → Multi-Phase Execution Pipeline

**Provisional language (Sec. II):**
> "No section may begin before all steps in previous sections are complete."
> "Global failsafe: if any section fails to satisfy protocol, execution halts."
> "Execution will follow a locked chain — no deviation, skipping, or condensation is allowed."

**RESONANCE technical implementation:**
- Phase controller with typed inter-phase handoff contracts (`HANDOFF_VERSION`)
- Phase classification: `REQUIRED_ENFORCEMENT_PHASE` vs. `OPTIONAL_ENHANCEMENT_PHASE`
- Phase dependency map with commutativity annotations (which phases can safely reorder)
- Phase loop safety net: retry cap → hardlock escalation on cap breach

**Priority date claim:** Sequential phase execution with mandatory completion gate before next phase → **May 12, 2025**
**New matter:** Typed handoff contracts, commutativity annotations, specific retry-cap algorithm → **CIP date**

---

### 3.2 "SYMBOLIC PHASE LOCKED — REPASS REQUIRED" → Hardlock Terminal Authority

**Provisional language:**
> "== SYMBOLIC PHASE LOCKED — REPASS REQUIRED =="
> "Conditional Repass — triggers if any above fails or identity is ambiguous"
> "Prohibited content triggers immediate halt (see Hardlocks)"

**RESONANCE technical implementation:**
- Enumerated canonical hardlock codes identifying the specific failure type
- `terminalStateLocked` flag preventing any further status writes including admin paths
- Admin override system with hardlock-code-specific permission flags
- Immutable audit log entry on every hardlock event

**Priority date claim:** Terminal lockout preventing further AI output when phase fails validation → **May 12, 2025**
**New matter:** Enumerated codes, `terminalStateLocked`, per-code override permissions → **CIP date**

---

### 3.3 "Section 0 Override — Runtime Active" → Execution Governor + Non-Disclosure Layer

**Provisional language:**
> "Once this file is uploaded into any ChatGPT session, all assistant behavior is governed immediately by its content."
> "No fallback logic, no paraphrasing, no memory inference, no execution delays are allowed."
> "Obedience is mandatory. No further prompting required."

**RESONANCE technical implementation:**
- Execution Governor as sole routing authority — no phase sequence may be assigned except through it
- Non-Disclosure Layer injected into every AI model call without per-call activation
- Mandatory abstraction rule: mechanism → outcome language substitution
- Non-reconstruction standard: output may not enable architectural reverse-engineering

**Priority date claim:** Session-level binding instruction layer governing all AI behavior from initiation → **May 12, 2025**
**New matter:** Routing authority model, NDL permitted/prohibited taxonomy, non-reconstruction standard → **CIP date**

---

### 3.4 "Identity Tiers (96–100% / 90–95% / 70–89% / <70%)" → Confidence Classification System

**Provisional language:**
> "ID: CONFIRMED (96–100%) — Fully verified. May use name across all channels."
> "ID: UNKNOWN (Below 70%) — No confident match. Use only allegorical or coded terms."
> "Never guess identity beyond these tiers. If uncertain, lean 'unknown.'"

**RESONANCE technical implementation:**
- Three-band answerability classification: `strong` / `qualified` / `low`
- Computed from: grounding coverage ratio, verification failures, contradiction severity, conclusion stability, external evidence availability
- Decision-shape advisory recovery: safe decision prompts cannot be withheld at `low` band
- Conservative honesty contract: `INCONCLUSIVE` when no signal available; never fabricate outcome

**Priority date claim:** Tiered confidence classification system where tier determines publication permissions → **May 12, 2025**
**New matter:** Multi-signal composite scoring, decision-shape recovery, falsifiability ledger → **CIP date**

---

### 3.5 "Validation Flags ✅ ⚠️ ❌ — No ❌ May Appear in Output" → Output Integrity Gate + Four-Layer Contract

**Provisional language:**
> "Each tag will be marked internally: ✅ High-traffic / ⚠️ Symbolic / ❌ Invalid"
> "No ❌ tag may appear in final output. All must be filtered or substituted."
> "Final Validation, Correction, or Abort (Step 7)"

**RESONANCE technical implementation:**
- Output integrity gate: BREACH_OUTPUT_COLLAPSE and BREACH_PLACEHOLDER_STUB detection
- Banned language filter with INSIGHT_PRESERVED_PATTERNS whitelist (never strip genuine insight)
- Synthesis recovery ladder: cascade of recovery levels when primary synthesis fails
- Four-layer publication enforcement contract (ADES → Correction → Integrity Gate → Publication Decision)
- Answerability contract: canonical forbidden-refusal-string list; system cannot refuse answerable prompts

**Priority date claim:** Pre-publication filter blocking internally-flagged invalid content from public output → **May 12, 2025**
**New matter:** BREACH_PLACEHOLDER_STUB semantic detection, four-layer contract, synthesis recovery ladder → **CIP date**

---

### 3.6 "Multi-Platform Output (Etsy / Stealth / Wix / Instagram)" → Route Families + Artifact Class System

**Provisional language:**
> "Tag blocks are executed across 4 separate platform needs"
> "Different content permitted on different platforms (name safe on Wix, not on Etsy)"
> "Tagging is not cosmetic. It is cultural, legal, and strategic."

**RESONANCE technical implementation:**
- Route family system: 5 locked families; immutable after assignment
- Artifact class system: 7 artifact classes with deliverability taxonomy per class
- ADES containment: 5 states governing what may be released per artifact class
- Route contamination check: per-phase compliance with assigned route family

**Priority date claim:** Single-input system producing platform/channel-specific outputs with different permission rules per channel → **May 12, 2025**
**New matter:** Specific route families, ADES containment states, artifact class taxonomy → **CIP date**

---

### 3.7 "Literal Observation Before Symbolic Interpretation" → Evidence Grounding Layer

**Provisional language:**
> "No symbolism is assumed — only derived."
> "Every interpreted symbol must tie back to a visual element noted in Sec. I."
> "Mandatory: always mark uncertainty where needed."

**RESONANCE technical implementation:**
- Evidence grounding layer: epistemic control tracking reasoning premises
- Grounding coverage ratio: share of decision-relevant claims with verified grounding
- Strong grounding ratio: share with verified/user-stated grounding
- Knowledge confidence model: factual certainty from verified facts vs. speculative claims

**Priority date claim:** Mandatory empirical grounding step that must complete before interpretive processing → **May 12, 2025**
**New matter:** Grounding ratios, knowledge confidence four-signal composite, uncertainty map → **CIP date**

---

## 4. New Matter Summary (CIP Date Only)

These systems have no behavioral counterpart in the provisional and carry only the CIP filing date:

- Cryptographic proof chain (HMAC-signed step hashes + decision proof object)
- Constraint Selection Engine (pairwise tournament)
- Cross-Phase Contradiction Referee (R1–R7 rules)
- Deterministic Cognition Pipeline (9-step pre-phase)
- SLFL Self-Learning Failure Hardening (M-SLF1–10)
- Adaptive Memory Engine (decay-scored cross-session)
- Truth Integrity Arbitration Layer (6-stage non-bypassable)
- ECPE Credibility Engine (12-dimension)
- Benchmark System with patch impact attribution
- Session Replay Engine (zero-DB-write)
- Falsifiability Ledger (forward-looking epistemic accountability)
- In-Flight Request Coalescer (failure transparency)
- Semantic Coherence Checker (three-dimension inter-phase scoring)
- ECRE Conflict Engine (five-dimensional alignment)
- Emergence Detector (EFDL)

---

## 5. Attorney Filing Narrative

Recommended narrative for the CIP specification:

> "The present application is a continuation-in-part of provisional application 63/804,085, which disclosed the RESONANCE system as an AI execution governance protocol — specifying the behavioral rules, phase enforcement chain, hardlock mechanisms, confidence-tiered output permissions, and validation gates that the system enforces. The present application discloses the complete technical implementation architecture of the same RESONANCE system, adding novel mechanisms for cryptographic proof of computational provenance, algorithmic constraint selection, deterministic pre-phase cognition, cross-session self-learning failure hardening, decay-scored memory retrieval, and forward-looking epistemic accountability."

This framing establishes:
1. Same invention — not a different product
2. Provisional covered the behavioral/governance layer
3. CIP adds the technical implementation layer
4. Priority date is clean for the core governance concepts
