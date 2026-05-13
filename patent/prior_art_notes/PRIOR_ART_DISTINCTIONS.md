> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# PRIOR ART DISTINCTIONS

This document identifies the key distinctions between the present invention and the closest known prior art. Use this document to draft responses to 35 U.S.C. § 102 and § 103 rejections.

---

## Category 1: AI Pipeline Systems (Most Relevant Art)

### U.S. Patents Likely to Be Cited

**OpenAI / Anthropic Constitutional AI / RLHF systems:**
- These systems apply a single quality filter pass after generation, not a sequential multi-phase pipeline with per-phase validation gates.
- These systems do not generate a cryptographic hash chain across sequential processing phases.
- These systems do not apply confidence-tiered publication permissions.
- **Key distinction:** The present invention enforces sequential phases where each phase must pass validation before the next begins. This is structurally different from post-hoc output filtering.

**Chain-of-thought prompting (Wei et al., 2022; Google):**
- Chain-of-thought produces sequential reasoning steps within a single LLM call, not separate independently-validated processing phases.
- Chain-of-thought generates no cryptographic proof of the reasoning process.
- Chain-of-thought has no hardlock terminal authority.
- **Key distinction:** The present invention's phases are discrete server-side computations with independent validation — not tokens in a single forward pass.

**LangChain / AutoGPT / Agents:**
- Agent frameworks execute tools and LLM calls in sequence but do not enforce mandatory validation gates at each step.
- Agent frameworks do not generate cryptographic hash chains of execution.
- Agent frameworks have no confidence-tiered publication system.
- Agent frameworks do not enforce a non-disclosure layer preventing mechanism description in outputs.
- **Key distinction:** The present invention's validation gates are mandatory and non-bypassable — agent frameworks are best-effort and have no hardlock mechanism.

---

## Category 2: Cryptographic Integrity Systems

**Blockchain / distributed ledger systems:**
- These systems apply hash chains to transaction records, not to AI inference outputs.
- These systems do not generate HMAC-signed decision proof objects with canonical sorted-key execution hashes.
- These systems do not provide a falsifiability tracking system.
- **Key distinction:** The present invention applies cryptographic provenance to AI inference phases specifically, with a decision-focused proof schema designed for AI output governance.

**Digital signature systems (e.g., FIPS 186):**
- Standard digital signature systems sign a static document, not a computed execution hash derived from a multi-phase AI pipeline.
- **Key distinction:** The execution hash is computed from canonical sorted-key serialization of all proof fields — not a static document hash.

---

## Category 3: AI Safety and Output Quality Systems

**Retrieval-Augmented Generation (RAG) systems:**
- RAG systems retrieve external documents to ground LLM outputs but do not enforce sequential validation gates.
- RAG systems do not apply confidence-tiered publication permissions.
- RAG systems do not maintain a behavioral signature database or inject corrective rules into new sessions.
- **Key distinction:** The present invention grounds outputs through an evidence credibility engine (twelve-dimension ECPE scoring) and enforces publication permissions based on grounding quality — RAG has no publication permission system.

**Constitutional AI / RLHF output filtering:**
- These systems apply learned reward models to filter outputs, not deterministic rule-based validation gates.
- These systems have no cryptographic proof of which filtering was applied.
- **Key distinction:** The present invention's validation gates are deterministic and produce auditable records — RLHF filtering is probabilistic and unauditable.

---

## Category 4: Confidence and Uncertainty Quantification

**Bayesian neural network uncertainty:**
- These systems compute output confidence via posterior distributions, not via discrete evidence signals including grounding coverage, contradiction severity, and evidence availability.
- These systems do not apply publication permissions based on confidence bands.
- **Key distinction:** The present invention's confidence classification is a discrete multi-band system tied to publication permissions, not a continuous probability distribution.

---

## Novel Features Without Close Prior Art

The following features are believed to have no close prior art:

1. **Conservative honesty contract for falsifiability** — resolving conditional predictions to an inconclusive resolution rather than fabricating confirming or refuting resolutions — no known prior art.
2. **Drift guard on injected corrective rules** — prohibiting injected rules from weakening validation gates, broadening scope, or softening commitment — no known prior art.
3. **Immutable route family with independent per-channel validation** — assigning an immutable route family at session initiation and preventing any phase output from changing it, with independent validation per channel — no known prior art.
4. **Database-layer legal-combination enforcement for three-layer session status** — enforcing valid session-status triples at the database persistence layer rather than the application layer — no known prior art in the AI governance context.
5. **Cognitive commit token** — HMAC of all outputs of a nine-step pre-phase cognitive pipeline, appended to the session proof chain — no known prior art.

---

## Attorney Instructions

1. After receiving the prior art search results, map each cited reference against this table.
2. For each cited reference, identify which claim limitations are not taught or suggested.
3. The distinctions in this document provide the starting point for claim amendment arguments.
4. Prioritize maintaining Claims 1, 6, 9, 11, 12, 13, 15, 16, and 18 as independent claims — these cover the broadest novel subject matter.
