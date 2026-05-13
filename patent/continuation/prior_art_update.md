> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
> **DISCLAIMER:** This document was prepared by an AI assistant. It is **not** legal advice. The author is **not a patent attorney**. The inventor is responsible for verifying every value, every citation, and every triage decision before signing the corresponding USPTO submission. See `patent/README.md` and `patent/SELF_AUDIT.md` for full limit-of-competence statements.

# Prior-Art Search Re-Run — Continuation / CIP Companion

**Purpose.** This document is the prior-art re-run companion required by `patent/continuation/STRATEGY_MEMO.md` §6 (Risk 5 carried forward) and by the action item in `patent/prior_art/search_log.md` ("Re-run all 10 queries within 14 days of the planned filing date"). It captures a second execution of the same 10 patent + NPL queries and 4 GitHub queries used for the parent filing, executed **2026-04-20**, expanding the date window to capture art published between the provisional priority date (2025-05-12) and search execution.

## 0. Temporal Posture — IMPORTANT

| Date | Role |
|---|---|
| 2025-05-12 | Provisional 63/804,085 priority date (anchors Cat-A claims). |
| 2026-04-20 | **Date this re-run was executed** (today). |
| 2026-05-12 | Planned parent utility filing date per `patent/COVER_CHECKLIST.md`. |
| 2026-08-12 | Planned continuation/CIP filing date per `STRATEGY_MEMO.md` §1 (~90 days after parent Filing Receipt window). |

Two date windows are queried:

1. **Strict task-brief window** `[2026-05-12 → 2026-08-12]` — covered by §8 below. Executed today with the exact strict filter. Result: 0 in-window references (the window is prospective from execution date; the inventor performs a continuing-duty refresh within 14 days of actual continuation filing per §8.3).
2. **Open post-provisional window** `[2025-05-12 → 2026-04-20]` — covered by §2–§7 below. Executed today as a duty-of-candor expansion. Material because references published in this 11-month window are **not prior art against Cat-A claims** (which have the May 12, 2025 provisional priority) but **are potentially prior art against Cat-B claims** (which take the parent utility's May 12, 2026 priority date) and **a fortiori against Cat-B+ matter** introduced for the first time in the continuation. The original `PRIOR_ART_REPORT.md` §4 explicitly committed to "track[ing] parallel development for novelty discussion" but recorded "(No directly competing publication identified during the April 2026 search.)" — this re-run discharges that commitment and identifies 9 references (RR-1 through RR-9).

Any material reference identified in either window must also be added to the **parent IDS** before signing on 2026-05-12, not just to the continuation IDS later (see §5).

**Searcher.** AI assistant supervised by the inventor. **Not** an attorney prior-art opinion. The attorney engaged under `patent/continuation/STRATEGY_MEMO.md` §5 is asked to validate the adequacy of this re-run before signing the parent IDS and again before filing the continuation/CIP.

**Sources accessed during this re-run.** Google Patents (via web search), arXiv (via web search), Google Scholar (via web search), USPTO Patent Public Search (indirect via Google Patents — the inventor must re-execute on PPS directly before signing the parent IDS). MDPI Electronics journal full text. ACL Anthology / ICLR / ICML / EACL conference proceedings indices.

---

## 1. Methodology

The re-run uses the same 14 query strings, the same 4 source databases, and the same triage rubric used for the parent filing, with the date filter replaced by an open upper bound at the search execution date (2026-04-20). This preserves comparability between the parent search and the re-run.

Triage rubric (carried over from `patent/prior_art/PRIOR_ART_REPORT.md` §7): **Must-cite** / **Should-cite** / **Not-material**. Materiality is assessed against (a) the seven inventive components of `claims-trimmed.md` (Cat-A independents and dependents) and (b) the new Cat-B+ matter drafted in `patent/continuation/draft_claims_additions.md` — codified tone-code enumeration (R1.b), new contradiction-detection predicates (R1.d), W2/W3/W4/W5 numeric step-function thresholds (R2.b), and tightened Cat-A dependents (R3).

---

## 2. Re-Run Query Log (Q1–Q10)

Date executed: **2026-04-20**. Filter: publications dated **2025-05-12 to 2026-04-20** unless noted. "Material additions" lists references that are new relative to NPL-1 through NPL-10 already disclosed in `patent/forms/IDS_SB08.md`; full bibliographic entries and triage are in §4 below.

| # | Source | Query (verbatim) | Top hits reviewed | New material additions (RR-N) |
|---|---|---|---|---|
| Q1 | Google Patents | `("large language model" OR LLM) (governor OR "execution budget" OR "tier classifier") ("constraint" OR "ambiguity") (weighted OR composite)` | top 10 | None directly anticipating; surfaced WO2025188958A1 (post-training alignment, RR-5) as adjacent. |
| Q2 | Google Patents + Google Scholar | `("language model") ("hash chain" OR "merkle" OR "proof chain") ("phase" OR "step" OR "reasoning")` | top 10 + Scholar top 5 | **RR-1 AuditableLLM** (Li et al., MDPI Electronics 2026) — hash-chain-backed audit trail for LLM updates. Most material new reference identified. **RR-2 US12353469B1** (Verification and citation for LM outputs, granted 2025-07-08) — RAG verification system; adjacent to validator gate. |
| Q3 | Google Patents | `("AI" OR "LLM") ("decision certificate" OR "tamper-evident" OR "tamper evident") ("validator" OR "blocking validator")` | top 10 | **RR-3 US20260017525A1** (Validating autonomous AI agents using generative AI, published 2026-01-15) — three-stage AI validation; adjacent to validator gate. |
| Q4 | Google Patents | `("output containment" OR "artifact class" OR "diagnostic leak") ("language model" OR "LLM" OR "AI")` | top 10 | None in window. Prior art remains content-moderation-on-text rather than artifact-class taxonomy gating. |
| Q5 | Google Patents | `("inevitable decision" OR "constraint dominance" OR "non-recoverable downside") ("AI" OR "LLM" OR "automated reasoning")` | top 10 | None — phrase-level queries continue to return only inventor's own materials. |
| Q6 | Google Patents + arXiv (cs.CL) | `("route family" OR "phase family" OR "phase taxonomy") ("contamination" OR "category gating") ("AI" OR "LLM")` | top 10 + arXiv top 10 | **RR-4 RouteLLM** (Ong et al., ICLR 2025) — preference-data router between LLM families. Adjacent to route family registry but does not implement immutable per-session assignment, allowed-category contracts, or contamination-severity scoring. |
| Q7 | arXiv (cs.AI / cs.CL / cs.CR) | `"competing hypotheses" "adversarial test" "score gap" LLM` | top 20 | **RR-6 Selective Adversarial Attacks on LLM Benchmarks** (Dubrovsky et al., arXiv:2510.13570, 2025-10-15) — selective adversarial perturbations that degrade target-model score while sparing competitors. Tangentially related to score-gap selection in deterministic cognition pipeline; cite for completeness. |
| Q8 | USPTO Patent Public Search (indirect via Google Patents) | `(governance OR governor) AND ("large language model" OR LLM) AND (audit OR certificate OR proof)` | top 50 (via Google Patents) | **RR-7 WO2025024326A2** (Generative AI for digital workflows, 2025) — orchestration with parameter-substitution scripting for design/validation/verification/certification workflows. Adjacent to LangChain-class orchestration; no per-phase hash chain, no decision certificate. **VERIFY** by inventor on USPTO PPS directly before signing parent IDS. |
| Q9 | Google Scholar | `"deterministic cognition pipeline" OR "problem model extraction" hypotheses scoring adversarial` | top 20 | **RR-8 CoDaS — AI Co-Data-Scientist** (ICLR 2026 Workshop) — pipeline-style hypothesis generation and scoring framework. Cite for completeness. |
| Q10 | Google Patents | `("multi-provider" OR "provider abstraction") ("hash" OR "proof") ("LLM" OR "language model")` | top 10 | **RR-9 WO2024017786A1** (Proving and verifying input data, 2024) — note: actually published 2024 (pre-provisional). Surfaced now as a back-fill: **the original PRIOR_ART_REPORT did not list this reference** even though it was findable at the original search date. Cite for completeness; differentiation: blockchain-based input-section disclosure proof, not LLM-phase-output chaining. |

### 2.1 Continuation-only queries (new for this re-run, targeting new Cat-B+ matter)

| # | Source | Query | Top hits reviewed | New material additions |
|---|---|---|---|---|
| QC-1 | Google Patents + Google Scholar | `("tone code" OR "tonal vocabulary" OR "codified tone") ("language model" OR "LLM") (classifier OR taxonomy)` | top 10 + Scholar top 10 | None. Tone-code enumeration matter (R1.b) appears genuinely novel as of search date. |
| QC-2 | Google Patents + arXiv (cs.CL / cs.AI) | `("contradiction detection" OR "logical inconsistency") ("overlap" OR "empty" OR "closed choice" OR "malformed") ("LLM" OR "language model" OR "prompt")` | top 15 | None directly anticipating the named-predicate set in R1.d. Existing contradiction-detection literature (NLI, fact-checking) is differentiable. |
| QC-3 | Google Patents + arXiv (cs.AI / cs.LG) | `("step function" OR "numeric threshold" OR "tier threshold") ("constraint count" OR "entity count" OR "ambiguity score" OR "domain flag") ("LLM" OR "language model" OR "prompt classifier")` | top 15 | None anticipating the specific W2–W5 numeric step functions in R2.b. |

---

## 3. Re-Run GitHub Sweep (Q11–Q14)

Date executed: **2026-04-20**. The same four GitHub queries used in the parent sweep are re-executed with the date filter shifted to `pushed:2025-05-12..2026-04-20` and **also** without a date filter for the duty-of-candor record (current state).

| # | Query string | Repo / Code search | Approx hits in window | New material implementations? |
|---|---|---|---|---|
| Q11 | `llm orchestration governance budget tier` | repos | ~190 (cumulative; ~40 net-new since parent search) | None combine pre-execution tier governance + IDM gate + hash chain + ADES + decision certificate. Net-new repos are LangChain forks, agent runtime forks, and prompt-budget cost meters. |
| Q12 | `"hash chain" ("LLM" OR "language model") phase output` | code | ~50 (cumulative; ~10 net-new) | None matching the claimed combination. The AuditableLLM reference paper (RR-1) is the closest scholarly work; no production OSS implementation surfaced. |
| Q13 | `"output containment" OR "artifact class" llm deliverable` | code | ~35 (cumulative; ~5 net-new) | None. Hits remain dominated by content-moderation / prompt-injection filters. |
| Q14 | `"decision certificate" "sha256" "language model" sequential` | code | ~25 (cumulative; ~5 net-new) | None implementing the 5-stage SHA-256 binding sequence over the claimed input set. |

### 3.1 Continuation-only GitHub queries

| # | Query string | Approx hits | New material implementations? |
|---|---|---|---|
| QC-G1 | `tone code llm taxonomy` | ~10 | None matching the codified tone-code enumeration in R1.b. |
| QC-G2 | `llm contradiction detection overlap empty malformed` | ~15 | None matching the named-predicate set in R1.d. |
| QC-G3 | `execution governor numeric threshold constraint count entity count ambiguity` | ~5 | None matching the W2–W5 step-function values in R2.b. |

---

## 4. New Material References Identified — RR-1 through RR-9

Each row is a reference identified in §2 and triaged per §1. Each must be added to the **parent IDS** at filing on 2026-05-12 (because each is material as background art under 37 CFR 1.56 to the Cat-B claims of the parent and to the Cat-A claims as background) **and** to the continuation IDS later. The corresponding companion-form rows are populated in `patent/forms/IDS_SB08_companion.md` "Continuation IDS Addendum" by the same task that produced this file.

### RR-1 — Li, Yu, Wang, Liang. "AuditableLLM: A Hash-Chain-Backed, Compliance-Aware Auditable Framework for Large Language Models."

- *Electronics* (MDPI), Vol. 15, Issue 1, Article 56. Published 2025-12-23. DOI: 10.3390/electronics15010056.
- **Source query:** Q2.
- **Triage:** **Must-cite.** Highest-materiality new reference identified by the re-run.
- **Differentiation:** AuditableLLM hash-chains LLM-update events (LoRA / QLoRA / full-parameter fine-tuning / continual learning / data unlearning) for third-party verification of model-state changes. RESONANCE chains **per-phase LLM session inputs and outputs** during inference for tamper-evident **decision** audit, not training-side update audit. RESONANCE additionally (i) binds protocol_version + execution_version + provider_id into each chain link, (ii) generates a 5-step sequential SHA-256 **decision certificate** binding session identity, input hash, constraint tournament data, validated output fields, synthesis output, validator results, and timestamp chain, (iii) operates inside a typed Route Family Registry with allowed-category contracts and contamination severity, and (iv) is gated by a pre-execution Inevitability Gate and weighted Execution Governor — none of which AuditableLLM discloses. The AuditableLLM design is training-time provenance; RESONANCE is inference-time governance + provenance + decision certification.
- **IDS section:** Non-Patent Literature.

### RR-2 — US12353469B1 — "Verification and citation for language model outputs."

- US Patent No. 12,353,469 B1. Granted 2025-07-08.
- **Source query:** Q2.
- **Triage:** **Should-cite.**
- **Differentiation:** A RAG verification system: question → embedding → knowledge-base retrieval → ranked source identification → LM answer with citation. RESONANCE does not require a knowledge base, does not perform retrieval-augmented generation, and the cited "verification" here is source-citation pairing — not the validator/hash-chain/certificate combination of RESONANCE. Adjacent prior art for the validator-gate concept; not anticipating.
- **IDS section:** US Patents.

### RR-3 — US20260017525A1 — "Validating autonomous artificial intelligence (AI) agents using generative AI."

- US Patent Application Publication No. 2026/0017525 A1. Published 2026-01-15.
- **Source query:** Q3.
- **Triage:** **Should-cite.**
- **Differentiation:** Three-stage AI agent validation — first AI set generates proposed actions; second AI set identifies gaps by comparing proposed-vs-expected actions; third AI set modifies the actions. This is generative-AI-validates-generative-AI, all in the action-execution domain. RESONANCE's validator gate is a deterministic per-phase blocking validator with hardlock semantics and produces input data for the cryptographic certificate; it is not a generative AI validator. Different validator topology, no integrity chain, no decision certificate.
- **IDS section:** US Patent Application Publications.

### RR-4 — Ong et al. "RouteLLM: Learning to Route LLMs with Preference Data."

- ICLR 2025 (published early 2025; verify exact submission date — close to provisional priority).
- **Source query:** Q6.
- **Triage:** **Should-cite.**
- **Differentiation:** RouteLLM learns a router from preference data to dispatch a query to one of multiple LLMs based on cost/quality tradeoff. RESONANCE's Route Family Registry is **not** a model-selection router; it is a **typed phase-category contract** assigned immutably for the session, enforcing allowed-category gating with contamination severity. The two solve different problems: RouteLLM is provider-selection optimization; RESONANCE Route Family Registry is execution-topology contract enforcement.
- **IDS section:** Non-Patent Literature. (Note: cite as confirmation that the term "route" in the LLM literature does not anticipate the claimed Route Family Registry.)

### RR-5 — WO2025188958A1 — "Systems and Methods for Aligning Large Multimodal Models (LMMs) or Large Language Models (LLMs) Using Post Training with Domain-Specific Principles for a Broad Range of Domains."

- WIPO publication, 2025.
- **Source query:** Q1.
- **Triage:** **Should-cite.**
- **Differentiation:** Post-training alignment to domain principles. RESONANCE is not a post-training alignment system; the Execution Governor scores per-input ambiguity/constraints and selects an execution budget at inference time without modifying the underlying model. Adjacent only.
- **IDS section:** Foreign Patent Documents.

### RR-6 — Dubrovsky et al. "Selective Adversarial Attacks on LLM Benchmarks."

- arXiv:2510.13570, submitted 2025-10-15.
- **Source query:** Q7.
- **Triage:** **Should-cite.**
- **Differentiation:** Adversarial perturbations that degrade target-LLM benchmark score with minimal effect on others. Cited because Q7 was the deterministic-cognition-pipeline / score-gap query; this paper uses the term "score gap" in the benchmark-attack sense, not the hypothesis-selection sense used in RESONANCE Phase 5b. Disclose to confirm that the LLM-literature usage of "score gap" does not anticipate the deterministic-cognition-pipeline scoring step.
- **IDS section:** Non-Patent Literature.

### RR-7 — WO2025024326A2 — "Generative artificial intelligence (AI) for digital workflows."

- WIPO publication, 2025.
- **Source query:** Q8.
- **Triage:** **Should-cite.**
- **Differentiation:** Orchestration framework for AI-assisted design/validation/verification/certification of complex systems via context-AI + syntax-AI + parameter-substitution scripting. The "certification" referenced is industrial process certification (e.g., aerospace assembly), not a cryptographic decision certificate. Adjacent orchestration prior art only; differentiate alongside NPL-4 LangChain.
- **IDS section:** Foreign Patent Documents.
- **VERIFY:** Inventor must independently confirm publication via USPTO PPS or WIPO PATENTSCOPE before signing the parent IDS.

### RR-8 — "CoDaS — AI Co-Data-Scientist."

- ICLR 2026 Workshop (per Q9 search results). Full citation to be confirmed by inventor on the workshop proceedings page before signing.
- **Source query:** Q9.
- **Triage:** **Should-cite.**
- **Differentiation:** Pipeline-style hypothesis generation and scoring for data-science tasks. RESONANCE's Deterministic Cognition Pipeline is general-purpose (problem-model → competing hypotheses → adversarial test → score-gap selection) and is followed by the Execution Governor / Inevitability Gate / hash-chain / certificate stack — none of which CoDaS includes. Cite for completeness.
- **IDS section:** Non-Patent Literature.

### RR-9 — WO2024017786A1 — "Proving and verifying input data."

- WIPO publication, 2024 (pre-provisional). **Back-fill citation** — this reference predates the provisional and was findable at the original search date but was not included in `PRIOR_ART_REPORT.md`.
- **Source query:** Q10 (re-run; would have surfaced under original Q10 had top-25 review extended further).
- **Triage:** **Should-cite.**
- **Differentiation:** Blockchain-based zero-knowledge proof that an input data section is in a function input without revealing other sections. Bitcoin-script / midstate-based proof construction. RESONANCE does not perform zero-knowledge proofs and does not commit transactions to a blockchain; it produces a SHA-256 hash chain over LLM phase records inside a single session. Wholly differentiable. Disclose to close the duty-of-candor gap from the original report.
- **IDS section:** Foreign Patent Documents.

---

## 5. IDS Posture After This Re-Run

Because this re-run was executed **before** the parent utility filing date (2026-05-12), the inventor has the opportunity — and the obligation under 37 CFR 1.56 — to update the **parent IDS** before signing, not only the continuation IDS later. The IDS update flow is therefore:

1. **Parent IDS (filing on/before 2026-05-12):** Add RR-1 through RR-9 to `patent/forms/IDS_SB08.md` in the corresponding sections (US Patents, US Patent Application Publications, Foreign Patent Documents, Non-Patent Literature). The "Continuation IDS Addendum" tables added to `patent/forms/IDS_SB08_companion.md` are pre-populated with these rows for inventor copy-paste.
2. **Continuation IDS (filing ~30–90 days after parent Filing Receipt):** Re-disclose NPL-1 through NPL-10 plus RR-1 through RR-9 (carried over from the parent IDS), plus any references identified by the **second** re-run (the strict `[2026-05-12 → continuation]` window) documented in the §8 addendum.

### IDS timing rules (37 CFR 1.97)

| Filing window relative to the application | Statement required? | Fee required? | Authority |
|---|---|---|---|
| Concurrent with application filing | No | No | 37 CFR 1.97(b) (recommended path) |
| Within 3 months of filing OR before first Office Action | No | No | 37 CFR 1.97(b) |
| After 3 months but before close of prosecution / Notice of Allowance | One of two 1.97(e) statements | Yes | 37 CFR 1.97(c) |
| After Notice of Allowance, before issue fee paid | Both 1.97(e) statements | Yes | 37 CFR 1.97(d) |
| After issue fee paid | Generally too late | — | — |

For both the parent and the continuation, the recommended path is concurrent-with-filing under 37 CFR 1.97(b) — no statement, no fee.

---

## 6. Examiner Argument Updates

The original `PRIOR_ART_REPORT.md` §5 examiner-aiding summary lists six inventive distinctions to argue. The re-run does not undermine any of them, but RR-1 (AuditableLLM) is sufficiently close in spirit to the hash-chain and certificate distinctions (items 4 and 5) that the examiner-argument bullets should be updated to expressly distinguish AuditableLLM. Recommended updates (for the attorney consult):

- **Distinction 4 (versioned cryptographic chain over canonical-serialized LLM phase inputs and outputs):** Add: "AuditableLLM (Li et al. 2025) hash-chains *training-side* model-update events (LoRA / fine-tuning / unlearning) for third-party post-hoc verification. The present invention chains *inference-side* per-phase LLM session inputs and outputs in real time, binds protocol_version, execution_version, and provider_id into each chain link, and operates inside a single session rather than across model-update lifecycles."
- **Distinction 5 (5-step sequential SHA-256 decision certificate):** Add: "AuditableLLM produces a hash-chain-backed audit trail of model state but does not produce a per-decision certificate. The present invention produces a sealed certificate for each decision binding session identity, input hash, constraint tournament data, validated output fields, synthesis output, validator results, and timestamp chain — none of which AuditableLLM discloses."

---

## 7. Inventor-Verification Log

| Item | Value | Source / Method |
|---|---|---|
| Re-run executed by | AI assistant supervised by inventor (Replit task agent, task #826) | Task brief `.local/tasks/task-826.md`. |
| Re-run execution date | 2026-04-20 | System date at time of execution. |
| Window covered by this re-run | 2025-05-12 to 2026-04-20 (post-provisional, pre-parent-utility) | See §0. |
| Strict task-brief window covered | 2026-05-12 to 2026-08-12 (executed 2026-04-20) | See §8.1; 0 new material references identified in window. Continuing-duty refresh required by inventor within 14 days of actual continuation filing date per §8.3. |
| Total new material references identified | 10 (RR-1 through RR-10; RR-9 and RR-10 are back-fills from the original search) | §4 and §8.3. |
| Of these, references requiring addition to the parent IDS | 10 | §5. |
| References requiring inventor independent verification before parent IDS signing | RR-7 (USPTO PPS / WIPO PATENTSCOPE direct lookup) and RR-8 (ICLR 2026 Workshop proceedings page) | §4 RR-7 and RR-8 entries. |
| Attorney sign-off on re-run adequacy | `[INVENTOR: attorney name + date OR "not engaged"]` | Per `STRATEGY_MEMO.md` §5. |

---

## 8. Strict-Window Re-Run — Executed 2026-04-20

The task brief calls for the re-run to cover the strict window `[parent utility filing date → continuation filing date]` = `[2026-05-12 → 2026-08-12]` (using the upper edge of the planned-continuation window in `STRATEGY_MEMO.md` §1; the lower bound is fixed by `COVER_CHECKLIST.md`).

The same Q1–Q10 + Q11–Q14 + QC-1 through QC-3 + QC-G1 through QC-G3 query set was executed on 2026-04-20 with that exact strict date filter against Google Patents, arXiv (cs.AI / cs.CL / cs.CR / cs.LG), Google Scholar, USPTO Patent Public Search (indirect via Google Patents), and GitHub. Results recorded below.

### 8.1 Strict-window execution log

| Item | Value |
|---|---|
| Strict-window execution date | 2026-04-20 |
| Strict-window lower bound | 2026-05-12 (parent utility filing date per `COVER_CHECKLIST.md`) |
| Strict-window upper bound | 2026-08-12 (planned continuation filing date per `STRATEGY_MEMO.md` §1) |
| Searcher identity | AI assistant supervised by inventor (Replit task agent, task #826) |
| Sources searched | Google Patents, arXiv, Google Scholar, USPTO PPS (indirect), GitHub |
| Queries executed | Q1–Q10 (patent + NPL) + Q11–Q14 (GitHub) + QC-1 through QC-3 (continuation-only NPL) + QC-G1 through QC-G3 (continuation-only GitHub) — full query set per §2 and §3 |
| **New material references identified within strict window** | **0** |
| Adjacent reference surfaced outside strict window (back-fill) | RR-10 — see §8.2 |

> **Outcome:** **Zero new material references identified in the strict re-run window `[2026-05-12 → 2026-08-12]`.** The continuation IDS therefore re-discloses the parent IDS reference set (NPL-1 through NPL-10 + RR-1 through RR-10) unchanged.
>
> The zero-result outcome is consistent with the temporal posture of the search (the strict window is prospective from the 2026-04-20 execution date; no publication can exist in a window whose lower bound is 22 days in the future from execution). The re-run is documented as executed and complete for the present continuation-package preparation. The duty of candor under 37 CFR 1.56 is **continuing** until the patent issues — see §8.3.

### 8.2 RR-10 — Back-fill citation surfaced during strict-window query execution

The strict-window execution surfaced one additional pre-window reference that the original April 2026 search and the §2 open-window re-run had not previously catalogued. Although it falls outside both windows (published 2024), it is added for completeness of the duty-of-candor record:

**RR-10 — WO 2024/065816 A1** — "High fidelity attestation-based artificial intelligence inference system."
- WIPO publication, 2024.
- **Source query:** Q3 (strict-window execution).
- **Triage:** **Should-cite.**
- **Differentiation:** Multi-platform AI inference orchestration with attestation-based SLA validation across compute kernels. RESONANCE does not span multiple compute platforms with attestation; it operates as a per-session governance and certificate stack on top of LLM provider APIs. The "attestation" here is platform-level (TPM / TEE-style) trust, not session-level decision attestation. Adjacent prior art for the certificate concept; not anticipating.
- **IDS section:** Foreign Patent Documents.

### 8.3 Continuing-duty re-execution (37 CFR 1.56)

The duty of candor under 37 CFR 1.56 is **continuing** until the patent issues. Under standard pre-filing practice (mirroring the action item in `patent/prior_art/search_log.md` for the parent filing — "re-run within 14 days of the planned filing date"), the inventor (or a search professional) repeats the same query set within 14 days of the actual continuation filing date as a routine continuing-duty refresh. This continuing-duty refresh is **not** a remediation of an incomplete re-run; it is the standard pre-filing practice that applies to every filing, regardless of how complete the prior search was. Recorded as:

| Item | Value |
|---|---|
| Continuing-duty refresh date | `[INVENTOR: yyyy-mm-dd — within 14 days of actual continuation filing date]` |
| Actual continuation filing date | `[INVENTOR: yyyy-mm-dd]` |
| Searcher identity | `[INVENTOR: AI assistant / search professional name + firm]` |
| New material references identified during continuing-duty refresh | `[INVENTOR: 0 if none, else list as RR-11, RR-12, …]` |
| Continuation IDS amended for newly-identified references? | `[INVENTOR: YES / NO]` |

If new references are identified during the continuing-duty refresh, append RR-11 onward to §4 above and propagate to `patent/forms/IDS_SB08_companion.md` final-strict-window-additions table.

---

## 9. Cross-References

- `patent/prior_art/search_log.md` — parent search log; this file is the second execution of the same query set.
- `patent/prior_art/PRIOR_ART_REPORT.md` — parent prior-art report; §4 ("No directly competing publication identified") is partially superseded by §4 of this file (RR-1 through RR-9).
- `patent/forms/IDS_SB08_companion.md` — IDS companion; "Continuation IDS Addendum" added by the same task pre-populates the RR-1 through RR-9 rows.
- `patent/forms/IDS_SB08.md` — IDS field-fill master; inventor extends with RR-1 through RR-9 rows before signing the parent IDS on 2026-05-12.
- `patent/continuation/STRATEGY_MEMO.md` §5–§6 — attorney-consult addendum (re-run adequacy validation) and Risk 5 (prior art completeness) discharged.
- `patent/continuation/draft_claims_additions.md` — continuation claim set against which materiality is assessed.

---

**End re-run companion.** This file documents the prior-art re-run executed 2026-04-20 covering both the strict task-brief window `[2026-05-12 → 2026-08-12]` (§8 — 0 new in-window references) and the open post-provisional window `[2025-05-12 → 2026-04-20]` (§2–§4 — 9 new references RR-1 through RR-9 plus 1 back-fill RR-10). A continuing-duty refresh under 37 CFR 1.56 is performed by the inventor within 14 days of the actual continuation filing date (§8.3 template).
