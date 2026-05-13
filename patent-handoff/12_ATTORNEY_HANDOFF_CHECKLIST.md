> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Attorney Handoff Checklist — RESONANCE Runtime Engine

*Status indicators: ✅ Complete | ⚠️ Attorney action required | ❓ Requires inventor clarification*

---

## Phase 1: Immediate Triage (Day 1)

### Bar Date Risk

- ⚠️ **PUBLIC DISCLOSURE REVIEW:** See `19_PUBLIC_DISCLOSURE_AND_STATUTORY_BAR_REVIEW.md` for a full bar date analysis. The system is deployed as a live SaaS product. Determine whether any public disclosure has started the 12-month bar clock under 35 U.S.C. § 102(b)(1)(A).
- ⚠️ **PROVISIONAL FILING PRIORITY:** If bar risk exists, file a provisional application immediately (can be informal) to establish a priority date before researching or drafting.
- ⚠️ **FOREIGN FILING:** Confirm whether PCT or direct national filing in EU, UK, Canada, Japan, or Korea is desired. Some jurisdictions have absolute novelty bars — pre-filing disclosure may already forfeit foreign rights in those jurisdictions.

### Inventorship

- ❓ **CONFIRM INVENTORS:** The handoff package describes the technical architecture but does not identify legal inventors. Under U.S. law, inventorship is determined by contribution to the conception of the claimed invention. Identify all persons who contributed to the conception of the specific features that will be claimed.
- ❓ **EMPLOYMENT AGREEMENTS:** Confirm whether any inventors are or were employed under agreements that assign invention rights to an employer. If so, confirm who the correct applicant/assignee is.
- ❓ **COLLABORATION AGREEMENTS:** If any portion of the system was developed with external contractors, advisors, or partners, review those agreements for IP ownership provisions.

### Priority Dates

- ❓ **INVENTION DATE DOCUMENTATION:** The git commit log shows task history from Task #199 through Task #1477. Attorney should confirm the earliest conception date for each major claim concept and whether supporting documentation (notebooks, emails, design docs, early commit descriptions) exists.
- ⚠️ **REPLIT PLATFORM IP:** The system is implemented on Replit infrastructure. Confirm that the Replit Terms of Service do not create any IP assignment or license obligation with respect to code developed on their platform.

---

## Phase 2: Application Preparation

### Specification Completeness

- ✅ Executive summary prepared: `00_EXECUTIVE_SUMMARY.md`
- ✅ Invention disclosure prepared: `01_INVENTION_DISCLOSURE.md`
- ✅ Technical architecture documented: `02_TECHNICAL_ARCHITECTURE.md`
- ✅ Novel feature inventory prepared (18 features): `03_NOVEL_FEATURE_INVENTORY.md`
- ✅ Problem/solution map prepared (8 pairs): `04_PROBLEM_SOLUTION_MAP.md`
- ✅ System flow diagrams prepared (8 flows): `05_SYSTEM_AND_METHOD_FLOWS.md`
- ✅ Draft provisional spec prepared: `06_DRAFT_PROVISIONAL_SPEC.md`
- ✅ Draft non-provisional spec prepared: `07_DRAFT_NONPROVISIONAL_SPEC.md`
- ✅ Figure list and descriptions prepared (14 figures): `08_FIGURE_LIST_AND_DESCRIPTIONS.md`
- ✅ Rough claim concepts prepared (10 claim blocks, ~35 concepts): `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md`
- ⚠️ **FORMAL FIGURES NEEDED:** The figure descriptions in `08_FIGURE_LIST_AND_DESCRIPTIONS.md` must be converted to formal USPTO-compliant drawings by a patent draftsperson.
- ⚠️ **ABSTRACT FINALIZATION:** Review and finalize the abstract from `06_DRAFT_PROVISIONAL_SPEC.md`.

### Claims Development

- ⚠️ **CLAIM SCOPE STRATEGY:** Review `17_CLAIM_PRIORITY_MATRIX.md` for recommended claim scope prioritization. Recommend starting with the broadest defensible independent claims around: (1) multi-phase execution governor + certification, (2) pairwise constraint selection tournament, (3) hardlock + credit restoration, (4) cryptographic proof chain.
- ⚠️ **ALICE ANALYSIS:** All claim blocks should be analyzed under Alice/Mayo for §101 eligibility. The key eligibility argument for this system is that it provides a technical improvement to how AI systems are structured (the governance layer is the technical solution), not an abstract idea implemented on a computer. See `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md` Attorney Flag at the bottom of each claim block.
- ⚠️ **35 USC § 112 REVIEW:** Draft claims should be reviewed for proper support in the specification. The provisional specification in `06_DRAFT_PROVISIONAL_SPEC.md` is the primary source of written description support.
- ❓ **CLAIM COUNT:** Confirm desired claim count for cost management. Each independent claim is a separate filing target. Recommend 3–5 independent claims per application with 10–15 dependent claims each.

### Multiple Applications Strategy

- ⚠️ **DIVISIONAL APPLICATIONS:** The 10 claim blocks may support multiple divisional applications. Consider whether to file a single broad application or separate applications for: (1) the routing/orchestration system; (2) the constraint selection method; (3) the certification/proof chain; (4) the delivery gate/publication system.
- ⚠️ **CONTINUATION STRATEGY:** Plan a continuation application timeline for adding claims that cover future commercial development directions.

---

## Phase 3: Prior Art and Patentability

### Prior Art Search Status

- ⚠️ **PROFESSIONAL SEARCH REQUIRED:** No professional prior art search has been conducted. Use `10_PRIOR_ART_RESEARCH_QUESTIONS.md` as search guidance. Critical databases: USPTO PatFT/AppFT, EPO Espacenet, Google Patents, semantic scholar, ACL Anthology.
- ❓ **INTERNAL AWARENESS:** Are the inventors aware of any specific prior art that may be relevant? (Paper, patent, product, conference talk)

### Specific Systems to Examine

- LangChain (GitHub: langchain-ai/langchain) — multi-agent orchestration
- LlamaIndex (GitHub: run-llama/llama_index) — LLM data framework
- Microsoft Semantic Kernel — AI orchestration SDK
- OpenAI Assistants API — tool calling and multi-step execution
- Anthropic Claude Tool Use — function calling framework
- Google Vertex AI Pipelines — ML pipeline orchestration
- IBM Watson Orchestrate — enterprise AI workflows
- AutoGen (Microsoft) — multi-agent conversation framework
- CrewAI — role-based multi-agent system
- Flowise — low-code LLM orchestration

---

## Phase 4: Trade Secret vs. Patent Decision

- ⚠️ **TRADE SECRET ANALYSIS REQUIRED:** See `16_TRADE_SECRET_CANDIDATES.md` for features identified as potentially better protected as trade secrets (particularly the specific constraint category rank weights, the ADES diagnostic leak pattern library, and the emergence detector scoring formulas). Filing a patent application requires public disclosure of these implementation details; confirm whether disclosure is acceptable for each claimed feature.
- ⚠️ **CORE SCORING WEIGHTS:** The Governor's classifier weights (w1=0.15, w2=0.20, w3=0.15, w4=0.25, w5=0.25) are currently in the codebase. If these weights are claimed in the patent, they become public. Consider whether the claimed concept can be described at a level of generality that protects the concept without revealing the specific weights.

---

## Open Issues Requiring Inventor Response

| # | Question | Priority |
|---|---|---|
| 1 | Has any public disclosure occurred (blog post, conference, press release, pitch deck)? | CRITICAL |
| 2 | Who are the legal inventors and what did each person conceive? | CRITICAL |
| 3 | Are there employment or contractor agreements that affect IP ownership? | CRITICAL |
| 4 | What is the earliest documented conception date for the key claim concepts? | HIGH |
| 5 | Is PCT filing desired for foreign protection? | HIGH |
| 6 | Is there any prior art the inventors are aware of that should be disclosed? | HIGH |
| 7 | Are the specific classifier weights (w1–w5) acceptable for public disclosure? | MEDIUM |
| 8 | Should the specific ADES leak patterns be claimed or held as trade secret? | MEDIUM |
| 9 | Is the emergency detector scoring formula (userDependencyScore, generalizationScore) acceptable for disclosure? | MEDIUM |
| 10 | What budget is allocated for prosecution? (Affects claim count and application filing strategy) | MEDIUM |
| 11 | Does the Replit platform agreement affect IP rights? | MEDIUM |
| 12 | Are there any co-development relationships with third parties regarding any features? | MEDIUM |

---

## Document Package Completeness

| Document | Status |
|---|---|
| `00_EXECUTIVE_SUMMARY.md` | ✅ Complete |
| `01_INVENTION_DISCLOSURE.md` | ✅ Complete |
| `02_TECHNICAL_ARCHITECTURE.md` | ✅ Complete |
| `03_NOVEL_FEATURE_INVENTORY.md` | ✅ Complete |
| `04_PROBLEM_SOLUTION_MAP.md` | ✅ Complete |
| `05_SYSTEM_AND_METHOD_FLOWS.md` | ✅ Complete |
| `06_DRAFT_PROVISIONAL_SPEC.md` | ✅ Complete |
| `07_DRAFT_NONPROVISIONAL_SPEC.md` | ✅ Complete |
| `08_FIGURE_LIST_AND_DESCRIPTIONS.md` | ✅ Complete |
| `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md` | ✅ Complete |
| `10_PRIOR_ART_RESEARCH_QUESTIONS.md` | ✅ Complete |
| `11_ENABLEMENT_EXAMPLES.md` | ✅ Complete |
| `12_ATTORNEY_HANDOFF_CHECKLIST.md` | ✅ (this document) |
| `13_INVENTION_TIMELINE.md` | ✅ Complete |
| `14_INVENTORSHIP_MATRIX.md` | ✅ Complete |
| `15_OPEN_SOURCE_AND_DEPENDENCY_REVIEW.md` | ✅ Complete |
| `16_TRADE_SECRET_CANDIDATES.md` | ✅ Complete |
| `17_CLAIM_PRIORITY_MATRIX.md` | ✅ Complete |
| `18_COMPETITOR_AND_PRIOR_SYSTEM_COMPARISON.md` | ✅ Complete |
| `19_PUBLIC_DISCLOSURE_AND_STATUTORY_BAR_REVIEW.md` | ✅ Complete |
| `20_PROTECTION_GOALS.md` | ✅ Complete |
| `MASTER_INDEX.md` | ✅ Complete |
| `/patent/` USPTO-style package | ✅ Complete |
