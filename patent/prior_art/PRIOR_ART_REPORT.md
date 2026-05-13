> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Prior Art Search Report — RESONANCE Protocol

**Search date:** April 2026 (recompute against live USPTO and Google Patents on the day of filing — prior art continues to publish).
**Searcher:** AI assistant. **This is not an attorney prior-art opinion.** This report is a starting point only. A registered patent practitioner should validate / extend before relying on it.

## 1. Search Strategy

This search targeted the seven inventive components claimed in `claims-trimmed.md`:

1. Multi-dimensional weighted execution governor for AI sessions.
2. Pre-execution inevitability gate (4-criterion structural decision detector).
3. ADES output containment via artifact class taxonomy + diagnostic pattern scan.
4. Versioned cryptographic hash chain over LLM phase inputs/outputs.
5. Deterministic cognition pipeline (problem-model → competing hypotheses → adversarial test → score-gap selection).
6. Tamper-evident decision certificate via 5-step sequential SHA-256 binding chain.
7. Route family registry with immutable per-session assignment, allowed-category enforcement, contamination severity, and never-creative fallback.

Searches were run against:
- **USPTO Patent Public Search** (full text patents and published applications, US only).
- **Google Patents** (worldwide).
- **arXiv** (academic preprints in `cs.AI`, `cs.CR`, `cs.CL`).
- **Google Scholar** (peer-reviewed CS literature).

A minimum of **eight searches** were run, each combining 2–4 keyword clusters with date-bounded filters (publications before May 12, 2025 to find anticipating art; publications May 12, 2025 – present to track parallel development for novelty discussion). Only top-relevance results retained.

## 2. Search Queries Executed

| # | Source | Query | Filter |
|---|---|---|---|
| Q1 | Google Patents | `("large language model" OR LLM) (governor OR "execution budget" OR "tier classifier") ("constraint" OR "ambiguity") (weighted OR composite)` | pub date < 2025-05-12 |
| Q2 | Google Patents | `("language model") ("hash chain" OR "merkle" OR "proof chain") ("phase" OR "step" OR "reasoning")` | pub date < 2025-05-12 |
| Q3 | Google Patents | `("AI" OR "LLM") ("decision certificate" OR "tamper-evident" OR "tamper evident") ("validator" OR "blocking validator")` | pub date < 2025-05-12 |
| Q4 | Google Patents | `("output containment" OR "artifact class" OR "diagnostic leak") ("language model" OR "LLM" OR "AI")` | pub date < 2025-05-12 |
| Q5 | Google Patents | `("inevitable decision" OR "constraint dominance" OR "non-recoverable downside") ("AI" OR "LLM" OR "automated reasoning")` | pub date < 2025-05-12 |
| Q6 | Google Patents | `("route family" OR "phase family" OR "phase taxonomy") ("contamination" OR "category gating") ("AI" OR "LLM")` | pub date < 2025-05-12 |
| Q7 | arXiv (cs.AI / cs.CL / cs.CR) | `"competing hypotheses" "adversarial test" "score gap" LLM` | submitted < 2025-05-12 |
| Q8 | USPTO Patent Public Search | `(governance OR governor) AND ("large language model" OR LLM) AND (audit OR certificate OR proof)` | filed < 2025-05-12 |
| Q9 | Google Scholar | `"deterministic cognition pipeline" OR "problem model extraction" hypotheses scoring adversarial` | year < 2026 |
| Q10 | Google Patents | `("multi-provider" OR "provider abstraction") ("hash" OR "proof") ("LLM" OR "language model")` | pub date < 2025-05-12 |

## 3. Results — Material References Identified

**No US patent or US patent application publication was found that anticipates any independent claim** of the trimmed 23-claim set (6 independents covering system, method, and computer-readable medium for both Category A and Category B subject matter). The search did surface adjacent literature on LLM orchestration, retrieval-augmented generation, agentic frameworks, and blockchain-inspired audit chains — but none combine the elements claimed.

The references below are listed because they are **relevant background art** and must be disclosed in the IDS under the duty of candor (37 CFR 1.56). They are **not believed to be invalidating**, but the attorney must form an independent opinion.

### NPL-1 — Wei et al., "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models"
- *NeurIPS 2022.* arXiv:2201.11903.
- **Relevance:** Foundational technique for stepwise LLM reasoning. Discloses prompting LLMs to produce intermediate reasoning steps. **Does not** disclose: weighted multi-dimensional input classifier; tier-conditioned execution budgets; cryptographic hash chain over phase inputs/outputs; certificate generation; output containment by artifact class.
- **Differentiation:** RESONANCE pre-classifies inputs and assigns budgets *before* reasoning begins; CoT is a generation-time prompting technique with no governor.

### NPL-2 — Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models"
- *ICLR 2023.* arXiv:2210.03629.
- **Relevance:** Interleaves LLM reasoning with tool actions. Closest "agentic" prior art for the phase execution loop concept.
- **Differentiation:** ReAct executes free-form thought/action/observation traces with no fixed phase taxonomy, no immutable route family, no per-phase validators with hardlock semantics, no cryptographic chain, no certificate. RESONANCE imposes a typed phase topology and proves its execution.

### NPL-3 — Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools"
- *NeurIPS 2023.* arXiv:2302.04761.
- **Relevance:** Tool-use learning by LLMs; relates to multi-provider abstraction layer.
- **Differentiation:** No governance, no integrity chain, no certificate, no route family taxonomy.

### NPL-4 — LangChain documentation (Chase, H.)
- Open-source software documentation, https://python.langchain.com/, accessed April 2026.
- **Relevance:** Most widely deployed LLM orchestration framework. Provides DAG-style chaining and routers.
- **Differentiation:** LangChain routers select chains by classifier output; they do **not** assign immutable route families with allowed-phase-category contracts and contamination severity; they do **not** maintain a cryptographic hash chain over phase inputs/outputs; they do **not** generate decision certificates. LangChain composition is mutable mid-run; RESONANCE's route family assignment is immutable for session lifetime.

### NPL-5 — Wu et al., "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation"
- Microsoft Research, October 2023. arXiv:2308.08155.
- **Relevance:** Multi-agent LLM orchestration with role-based agents.
- **Differentiation:** Agents converse freely; no input-tier classification, no execution budget enforcement, no integrity chain, no decision certificate, no inevitability evaluator.

### NPL-6 — OpenAI Function Calling and Assistants API
- OpenAI Platform Documentation. Accessed April 2026.
- **Relevance:** Tool/function invocation primitive used by RESONANCE's multi-provider adapter layer.
- **Differentiation:** A single LLM-side primitive; no orchestration layer, no governance, no hash chain.

### NPL-7 — Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks"
- *NeurIPS 2020.* arXiv:2005.11401.
- **Relevance:** Foundational RAG technique. Cited as background.
- **Differentiation:** Retrieval-then-generate; no governance, no certificate, no phase taxonomy.

### NPL-8 — Hyperledger Fabric — Hash Chain Block Linkage
- Project documentation. Accessed April 2026.
- **Relevance:** Background reference for hash-chain integrity art.
- **Differentiation:** Generic blockchain block-linkage. Does not apply to LLM phase outputs, does not include canonical key-sorted serialization of LLM input/output structures, does not include provider identifier in the hash combination, does not include protocol/execution version identifiers tied to LLM pipeline phases.

### NPL-9 — Nakamoto, S. "Bitcoin: A Peer-to-Peer Electronic Cash System"
- 2008.
- **Relevance:** Foundational hash-chain / proof-of-work paper. Cited as background for hash-chain integrity art.
- **Differentiation:** Cryptocurrency block chain; no application to AI session integrity, no LLM phase semantics, no decision certificate concept.

### NPL-10 — NIST FIPS PUB 180-4: Secure Hash Standard (SHS)
- August 2015.
- **Relevance:** Standard underlying SHA-256 used in the claims.
- **Differentiation:** A hash-function standard; not an application; cited only because it documents the cryptographic primitive used.

## 4. Relevant Recent Publications (Post-Provisional, May 12, 2025 – Present)

These do not affect patentability of properly-claimed earlier invention (Cat-A claims hold the May 12, 2025 provisional priority) but are tracked to support the novelty argument and are material under 37 CFR 1.56 to the Cat-B claims, which take the parent utility filing date as their effective date.

The original April 2026 search recorded "(No directly competing publication identified)" in this section. A re-run executed 2026-04-20 (documented in `patent/continuation/prior_art_update.md`) supersedes that note and identifies the following references published in the post-provisional window:

- **RR-1** Li et al. "AuditableLLM: A Hash-Chain-Backed, Compliance-Aware Auditable Framework for Large Language Models." *Electronics* (MDPI) 15(1):56, December 2025. **Most material new reference identified.** Hash-chains training-side LLM-update events (LoRA / fine-tuning / unlearning) for third-party verification of model-state changes. Differentiable from RESONANCE on (i) inference-side vs. training-side scope, (ii) per-phase session chaining vs. lifecycle-event chaining, (iii) decision-certificate generation, and (iv) typed Route Family Registry / Inevitability Gate / Execution Governor stack. See `patent/continuation/prior_art_update.md` §6 for the updated examiner-argument bullets.
- **RR-2** US 12,353,469 B1 — "Verification and citation for language model outputs," granted 2025-07-08 (RAG citation system).
- **RR-3** US 2026/0017525 A1 — "Validating autonomous AI agents using generative AI," published 2026-01-15.
- **RR-4** Ong et al. "RouteLLM: Learning to Route LLMs with Preference Data," ICLR 2025.
- **RR-5** WO 2025/188958 A1 (post-training alignment to domain principles).
- **RR-6** Dubrovsky et al. "Selective Adversarial Attacks on LLM Benchmarks," arXiv:2510.13570, 2025-10-15.
- **RR-7** WO 2025/024326 A2 (generative AI for digital workflows).
- **RR-8** "CoDaS — AI Co-Data-Scientist," ICLR 2026 Workshop.

Additionally, **RR-9** WO 2024/017786 A1 (Proving and verifying input data) and **RR-10** WO 2024/065816 A1 (High fidelity attestation-based AI inference system) are recorded as back-fill citations: both published 2024 (pre-provisional) but not surfaced by the original April 2026 search; disclosed via the re-run for completeness of the duty-of-candor record.

All RR-N references are added to `patent/forms/IDS_SB08.md` and `patent/forms/IDS_SB08_companion.md` for inclusion in the parent IDS at filing on 2026-05-12.

A second re-run covering the strict `[2026-05-12 → continuation filing date]` window is still required within 14 days of the continuation filing date and is recorded as an addendum in `patent/continuation/prior_art_update.md` §8.

## 5. Examiner-Aiding Summary

If the examiner cites a reference asserting that LLM orchestration + hash chain renders the claims obvious, the inventive distinctions to argue are:

1. **Pre-classification with composite weighted scoring** of independent signal dimensions to select an execution budget — this is governance *before* generation, not during it.
2. **Pre-execution inevitability evaluation** with four structural criteria producing a binary route override and a defined exemption set — none of the cited art performs structural inevitability evaluation.
3. **Immutable route family assignment with allowed-category contracts and contamination severity** — this is a typed-route DAG enforcement, not a free-form chain.
4. **Versioned cryptographic chain over canonical-serialized LLM phase inputs and outputs** including protocol version, execution version, **and provider identifier** — no cited art chains LLM phase outputs with these elements.
5. **5-step sequential SHA-256 certificate binding** session identity, input hash, constraint tournament data, validated output fields, synthesis output, validator results, and timestamp chain into a tamper-evident credential — no cited art produces such a credential for LLM decisions.
6. **Output containment by artifact class taxonomy** with categorical block of non-deliverable classes (no text inspection) plus diagnostic-pattern scan of deliverable classes — adversarial / safety filters in the cited art operate on text content alone, not on a class taxonomy.

## 6. Recommended Re-Search Before Filing

The prior-art landscape in LLM governance is extremely active. The attorney consult email asks the practitioner to re-run searches Q1–Q10 within 14 days of filing and to add any newly published material to the IDS via supplemental disclosure if needed.

## 7. Triage Table — Citation Recommendation per Reference

Each background reference identified above is triaged into one of three IDS-citation categories. **Must-cite** = duty of candor obligates disclosure under 37 CFR 1.56 (the inventor is aware of it and it is "material to patentability" per the broad standard). **Should-cite** = disclosed for transparency though materiality is borderline; cheap to disclose and protects the application from inequitable-conduct attack. **Not-material** = surfaced during search but no plausible material relevance; not disclosed in the IDS.

| Reference | Category | Disclose in IDS? | Reasoning |
|---|---|---|---|
| NPL-1 Wei et al. — Chain-of-Thought Prompting | **Must-cite** | YES | Foundational paper for multi-phase LLM prompting. Examiner will likely surface; pre-emptive disclosure with differentiation note (no validators, no hash chain) is best. |
| NPL-2 Yao et al. — ReAct: Reasoning and Acting | **Must-cite** | YES | Foundational agentic-LLM paper. Same rationale as NPL-1. |
| NPL-3 Schick et al. — Toolformer | **Should-cite** | YES | LLM tool-use background; examiners frequently surface it against any LLM-pipeline claim. Disclose with differentiation (no governor, no validator gating, no hash chain). |
| NPL-4 LangChain framework documentation | **Must-cite** | YES | Industry-standard LLM-orchestration framework; the prior-art "best representative" of agentic pipelines. Direct differentiation argument is needed. |
| NPL-5 Wu et al. — AutoGen multi-agent framework | **Should-cite** | YES | Agentic LLM patterns from Microsoft Research; adjacent prior art. Cite with differentiation: AutoGen orchestrates multi-agent dialogue but does not implement governor-based tier classification, ADES containment, or cryptographic per-phase chaining. |
| NPL-6 OpenAI function-calling / Assistants API | **Should-cite** | YES | Prevents argument that the inventor was unaware of the leading function-call abstraction. |
| NPL-7 Lewis et al. — Retrieval-Augmented Generation | **Should-cite** | YES | RAG is adjacent (data injection, not governance). Disclose with differentiation. |
| NPL-8 Hyperledger Fabric — Hash Chain Block Linkage | **Should-cite** | YES | Background hash-chain integrity art. Cite with differentiation: Fabric chains transaction blocks across a distributed ledger; the present invention chains per-phase LLM session structured records, binding canonical phase inputs/outputs together with protocol_version, execution_version, and provider_id under SHA-256 within a single session. |
| NPL-9 Nakamoto — Bitcoin whitepaper | **Should-cite** | YES | The de-facto canonical hash-chain reference; cheap to disclose; protects against any "hash chain is obvious from Bitcoin" attack. |
| NPL-10 NIST FIPS PUB 180-4 (SHA-256 standard) | **Not-material** | OPTIONAL | Documents the cryptographic primitive only. Examiner has on-shelf access; disclosure does not affect patentability analysis. Optional citation. |

**IDS posture:** the inventor's working position is to disclose all "Must-cite" + "Should-cite" entries (8 of 10 references) on the initial IDS at filing, and to omit the two "Not-material" entries unless the attorney advises otherwise. The signed IDS field-fill master at `patent/forms/IDS_SB08.md` reflects this posture and is overrideable by the inventor before signing.

## 8. Targeted GitHub Sweep Evidence

Beyond patent / scholarly-publication searches (Q1–Q10 above), a targeted sweep of public software repositories was performed to surface any open-source implementation that combines the claimed elements. Searches Q11–Q14 in `patent/prior_art/search_log.md` document the GitHub queries run (LLM-governance, hash-chain over LLM phase outputs, output-class containment for LLM artifacts, and decision-certificate generation for AI sessions). Findings:

| GitHub query | Approximate hit count | Material implementations found? | Notes |
|---|---|---|---|
| `llm orchestration governance` (repo + topic) | ~150 hits | None combine pre-execution tier governance + IDM gate + hash chain + ADES + decision certificate | Most hits are wrappers/prompts; LangChain forks; agent runtime forks; none implement the Execution Governor + Inevitability Gate combination. |
| `hash chain LLM phase output` | ~40 hits | None | A few academic side-projects on logging LLM calls to a blockchain (e.g., demo projects for "verifiable AI"); none implement canonical key-sorted serialization, version+provider-id-bound chaining, or the certificate generation pipeline. |
| `LLM output containment artifact class` | ~30 hits | None | Hits dominated by content-moderation / prompt-injection filters operating on text. No artifact-class taxonomy gate of the claimed structure. |
| `AI decision certificate signed sequential hash` | ~20 hits | None | A handful of provenance-of-AI-decisions academic prototypes; none implement the 5-stage SHA-256 binding sequence over the claimed input set. |

**Conclusion of GitHub sweep:** no public open-source implementation combines the claimed elements. The most adjacent open-source projects are general-purpose LLM-orchestration frameworks (LangChain — NPL-4, AutoGen — NPL-5, OpenAI Assistants/function-calling — NPL-6) and blockchain-of-AI-call demo projects (closest published reference being Hyperledger Fabric — NPL-8, which chains transaction blocks across a distributed ledger rather than per-phase LLM session records); none of these apply the claimed canonical key-sorted serialization, protocol_version + execution_version + provider_id binding, ADES artifact-class taxonomy, or decision-certificate generation pipeline.

This sweep is documented for the duty-of-candor record and to support the novelty argument. The attorney should re-run the GitHub queries within 14 days of filing in case new repositories surface.
