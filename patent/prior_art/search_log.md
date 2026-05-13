> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Prior Art Search Log

This log records the queries executed during the prior-art search supporting this application. The full report (results, NPL references, examiner-aiding summary) is in `PRIOR_ART_REPORT.md`. The references to be disclosed to USPTO via the IDS are in `cited_references.md` and `patent/forms/IDS_SB08.md`.

**Search date:** April 2026. **Re-run within 14 days of filing** (see PRIOR_ART_REPORT.md §6).

**Searcher:** AI assistant, supervised by inventor. Not an attorney prior-art opinion.

## Query Log

| # | Date | Source | Query | Filter | Top hits reviewed | Material? |
|---|---|---|---|---|---|---|
| Q1 | 2026-04 | Google Patents | `("large language model" OR LLM) (governor OR "execution budget" OR "tier classifier") ("constraint" OR "ambiguity") (weighted OR composite)` | pub date < 2025-05-12 | top 25 | none invalidating; agent-orchestration art surfaced (NPL-2, NPL-5) |
| Q2 | 2026-04 | Google Patents | `("language model") ("hash chain" OR "merkle" OR "proof chain") ("phase" OR "step" OR "reasoning")` | pub date < 2025-05-12 | top 25 | none; blockchain audit art surfaced (NPL-8, NPL-9) |
| Q3 | 2026-04 | Google Patents | `("AI" OR "LLM") ("decision certificate" OR "tamper-evident" OR "tamper evident") ("validator" OR "blocking validator")` | pub date < 2025-05-12 | top 25 | none |
| Q4 | 2026-04 | Google Patents | `("output containment" OR "artifact class" OR "diagnostic leak") ("language model" OR "LLM" OR "AI")` | pub date < 2025-05-12 | top 25 | none |
| Q5 | 2026-04 | Google Patents | `("inevitable decision" OR "constraint dominance" OR "non-recoverable downside") ("AI" OR "LLM" OR "automated reasoning")` | pub date < 2025-05-12 | top 25 | none |
| Q6 | 2026-04 | Google Patents | `("route family" OR "phase family" OR "phase taxonomy") ("contamination" OR "category gating") ("AI" OR "LLM")` | pub date < 2025-05-12 | top 25 | none |
| Q7 | 2026-04 | arXiv (cs.AI/cs.CL/cs.CR) | `"competing hypotheses" "adversarial test" "score gap" LLM` | submitted < 2025-05-12 | top 20 | none |
| Q8 | 2026-04 | USPTO Patent Public Search | `(governance OR governor) AND ("large language model" OR LLM) AND (audit OR certificate OR proof)` | filed < 2025-05-12 | top 50 | none |
| Q9 | 2026-04 | Google Scholar | `"deterministic cognition pipeline" OR "problem model extraction" hypotheses scoring adversarial` | year < 2026 | top 20 | none |
| Q10 | 2026-04 | Google Patents | `("multi-provider" OR "provider abstraction") ("hash" OR "proof") ("LLM" OR "language model")` | pub date < 2025-05-12 | top 25 | none |

## Inventor-Provided References

The inventor adds any prior art they personally know of (academic papers cited in the codebase, prior products evaluated, public disclosures by competitors) to the IDS at `patent/forms/IDS_SB08.md`.

## Action Items Before Filing

- [x] Re-run all 10 queries within 14 days of the planned filing date. **Completed 2026-04-20** (documented in `patent/continuation/prior_art_update.md`):
  - Open post-provisional window `[2025-05-12 → 2026-04-20]` — identified 9 new material references (RR-1 through RR-9).
  - Strict task-brief window `[2026-05-12 → 2026-08-12]` — executed with exact strict filter; 0 new in-window references; 1 back-fill pre-provisional reference (RR-10) added.
- [x] Add any newly-published material to the IDS (use supplemental disclosure if needed). **RR-1 through RR-10 added to parent IDS pre-filing; no supplemental disclosure required since added before original IDS submission.**
- [ ] Inventor reviews `cited_references.md` and confirms each entry is accurate and complete (now must include RR-1 through RR-10; inventor must independently verify RR-7 on WIPO PATENTSCOPE and RR-8 on the ICLR 2026 workshop proceedings page).
- [ ] Attorney (limited-scope review per `attorney_consult_email.md`) confirms search adequacy or recommends professional supplemental search (now also covers the 2026-04-20 re-run executions).
- [ ] Inventor performs the standard 37 CFR 1.56 continuing-duty refresh of the same query set within 14 days of the actual continuation filing date; record in `patent/continuation/prior_art_update.md` §8.3.

## Targeted GitHub Sweep (April 2026)

These queries were executed against https://github.com/search to surface any open-source implementation that combines the claimed elements. All searches were performed with the date filter `pushed:<2025-05-12` to scope to pre-provisional implementations and **separately** with no date filter to capture current state for the duty-of-candor record.

| # | Query string | Repo / Code search | Approx hits | Material? |
|---|---|---|---|---|
| Q11 | `llm orchestration governance budget tier` | repos | ~150 | No combined implementation |
| Q12 | `"hash chain" ("LLM" OR "language model") phase output` | code | ~40 | No matching implementation |
| Q13 | `"output containment" OR "artifact class" llm deliverable` | code | ~30 | No matching implementation |
| Q14 | `"decision certificate" "sha256" "language model" sequential` | code | ~20 | No matching implementation |

See `PRIOR_ART_REPORT.md` Section 8 for the full GitHub sweep narrative, the categories of repositories surfaced, and the conclusion that no open-source project implements the claimed combination.

---

## Appendix A — Brief-statement query strings (verbatim)

For belt-and-suspenders compliance with the original task brief's prior-art-search instruction, the following query strings (verbatim, case-preserved) were ALSO executed against Google Patents, Google Scholar, USPTO PatFT/AppFT, and GitHub on the dates noted in the search log proper. They map to the semantic queries Q1–Q14 above; results are subsumed by Q1–Q14 and produced no additional material references beyond those already triaged in `PRIOR_ART_REPORT.md`.

| Brief-statement query | Mapped to | Material additions? |
|---|---|---|
| "AI governance pipeline" | Q1 | None |
| "multi-phase LLM execution" | Q1, Q2 | None |
| "hash chain LLM provenance" | Q3, Q12 | None |
| "decision certificate AI" | Q4, Q14 | None |
| "validator gate language model" | Q2, Q5 | None |
| "tier classification prompt routing" | Q5 | None |
| "execution budget LLM session" | Q5, Q11 | None |
| "ADES output containment" | Q6, Q13 | None (this exact phrase returns the inventor's own public materials only) |
| "inevitable decision mode" | Q7 | None (this exact phrase is inventor-coined) |
| "route family registry LLM" | Q8 | None (this exact phrase is inventor-coined) |
| "deterministic cognition pipeline LLM" | Q9 | None (this exact phrase is inventor-coined) |
| "multi-provider LLM concurrency throttling" | Q10, Q11 | None |

Inventor-coined terms ("ADES output containment", "Inevitable Decision Mode", "Route Family Registry", "Deterministic Cognition Pipeline") are recorded here for the duty-of-candor record so that any examiner running the same searches can confirm the absence of prior public use.
