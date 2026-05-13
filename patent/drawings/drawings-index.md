> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Drawings Index — RESONANCE Patent Filing

Ten (10) sheets of formal drawings, US Letter portrait, 37 CFR 1.84 compliant. SVG sources in this directory; rendered PDFs produced by `node patent/drawings/_render_pw.mjs` (Playwright + nix-store chromium binary; see `_DRAWING_NOTES.md`).

| Sheet | FIG | Title | SVG source | Rendered PDF | Reference numerals shown |
|---|---|---|---|---|---|
| 1 of 10 | FIG. 1 | System Architecture Overview | `fig_01.svg` | `fig_01.pdf` | 100 (user input), 110 (route family classifier), 120 (execution governor), 130 (IDM gate, conditional bypass), 140 (phase graph constructor), 150 (phase execution loop: phase_n / validators / retry mgr / hardlock), 160 (hash chain module, SHA-256), 170 (corruption detector overlay), 180 (ADES Non-Bypassable Output Enforcement Layer — artifact taxonomy / contradiction scan), 190 (delivery gate — diagnostic-leak scan), 200 (decision certificate generator — 5-step SHA-256 binding chain), 210 (audit log side channel), 220 (user output) |
| 2 of 10 | FIG. 2 | Locked Phase Chain (Provisional Architecture, May 12, 2025) | `fig_02.svg` | `fig_02.pdf` | 800 (input), 810 (Section 0 enforcement), 820 (phase-family classifier), 830 (validator), 840 (hardlock), 850 (retry), 860 (audit), 870 (dominant-constraint selector) |
| 3 of 10 | FIG. 3 | Validator / Retry / Hardlock State Machine (per analytical phase) | `fig_03.svg` | `fig_03.pdf` | 300 (PHASE_START), 310 (EXECUTE_LLM_CALL), 320 (VALIDATOR_CHAIN: 322 heading, 324 forbidden_pattern, 326 completeness), 330 (all-pass decision), 340 (PHASE_COMMIT), 350 (retry-budget decision), 360 (RETRY_STRATEGY: rehydrate_then_repair, repair_only), 370 (HARDLOCK), 380 (AUDIT_LOG_WRITE) |
| 4 of 10 | FIG. 4 | Identity / Legal Risk Tier Classification & Thresholds | `fig_04.svg` | `fig_04.pdf` | 1000 (input image/text), 1010 (identity tier assignment), 1020 (legal risk tier), 1030 (output gating — downstream phases honour both tiers) |
| 5 of 10 | FIG. 5 | Execution Governor Classification Flow | `fig_05.svg` | `fig_05.pdf` | 300 (user input text string), 310 (hard override) with 312 FORCE_HIGH and 314 FORCE_LOW, 320 (five dim scorers: 322 S2 constr, 324 S3 entity, 326 S4 ambig, 328 S5 domain — in addition to 320 S1 len shown as the 320 group header), 340 (weighted composite = 0.15·S1 + 0.20·S2 + 0.15·S3 + 0.25·S4 + 0.25·S5), 350 (tier assignment) with 352 deployment-bias note, 360 (budget assignment), 370 (synthesis policy), 380 (runtime escalation monitor) |
| 6 of 10 | FIG. 6 | IDM Gate Decision Tree | `fig_06.svg` | `fig_06.pdf` | 400 (user input), 410 (is decision-type) with 412 IDM-inactive exit branch, 450 (inevitability confirmed → inject minimal route — node represents the conjunction of the four-criteria evaluation, override injection, family restriction, and behavioral exemptions activation; criteria sub-tests are detailed in Section 5 of `specification.txt`) |
| 7 of 10 | FIG. 7 | Hash-Chain Step Integrity Structure | `fig_07.svg` | `fig_07.pdf` | 500 (genesis hash H0), 510 (phase n, n = 1 … N — input hash, output hash, protocol_version, execution_version, provider_id, timestamp, prev_hash combined under SHA-256 to produce phase_n_hash), 520 (versioned proof format), 530 (chain verification), 540 (provider divergence note: identical inputs across providers produce distinct chains via emission of provider_id) |
| 8 of 10 | FIG. 8 | Delivery Gate of the Non-Bypassable Output Enforcement Layer | `fig_08.svg` | `fig_08.pdf` | 600 (candidate output artifact), 610 (artifact-class lookup, no text inspection), 620 (deliverable branch) with 622 categorical sub-class and 624 diagnostic sub-class, 630 (decision-space contradiction scan), 640 (pass test), 650 (approve / deliver), 660 (withhold), 670 (internal containment states, runtime only) |
| 9 of 10 | FIG. 9 | Multi-Provider Adapter Layer & Concurrency Throttling | `fig_09.svg` | `fig_09.pdf` | 900 (phase executor), 910 (adapter layer: 912 model_router, 914 prompt_normalizer, 916 schema_validator, 918 retry/backoff, 920 cost_meter), 930 (concurrency throttle: 932 token_bucket, 934 in-flight semaphore, 936 priority queue, 938 budget_check), 940/950/960 (providers A/B/C with 942–969 endpoint/model/provider_id/rate_limit/max_parallel), 970 (response normalizer: 972 unify, 974 emit provider_id, 976 cost update, 978 throttle release), 980 (return path) |
| 10 of 10 | FIG. 10 | Audit-Log Entry Schema (per analytical phase) | `fig_10.svg` | `fig_10.pdf` | 1010 (phase_id), 1020 (phase_family), 1030 (identity_tier), 1040 (legal_risk_tier), 1050 (timestamp), 1060 (validators_executed[]), 1070 (retry_count), 1072 (retry_strategy_used), 1080 (phase_input_hash), 1090 (phase_output_hash), 1100 (phase_output_repr), 1110 (hardlock_state), 1120 (protocol_version), 1130 (execution_version), 1140 (provider_id), 1150 (dominant_constraint_ref), 1160 (prev_entry_hash) |

**Suggested figure for publication:** FIG. 1 (per ADS).

## Notes on figure reordering

This 10-figure lineup was reorganised to put the structural-mechanism figures supporting the Category A claims (provisional priority — Claims 1–7) at the front of the drawing set:

- **FIG. 2** (locked phase chain) supports Claims 1(b)–1(g), 2(a)–2(g), 3 (CRM).
- **FIG. 3** (validator/retry/hardlock state machine) is the structural diagram supporting the structural-deviation rule + per-phase retry limit + hardlock + audit log requirements of Claims 1(c)–1(d), 2(c)–2(d), and 3.
- **FIG. 4** (identity / legal-risk tier thresholds) supports Claims 1(e), 2(e), 3.
- **FIG. 10** (audit-log entry schema) supports Claim 7 and the audit-log recitations of Claims 1, 2, 3.

The Category B mechanisms occupy FIG. 5 through FIG. 9, with FIG. 9 dedicated to the multi-provider adapter layer + per-provider concurrency throttling (supporting Claims 9(a) execution-budget enforcement, 14/15 multi-provider hash-chain distinguishability, and 23 dynamic-route-adaptation budget guard). The Decision Certificate Generation pipeline is described in the Detailed Description without a dedicated figure (text-only embodiment is sufficient under 37 CFR 1.81(c) because every step is enumerated in Claim 9(e) and supporting paragraphs).

## Appendix — Figure-number mapping (early planning vs final filed package)

For reviewer/examiner clarity, this table records the historical reordering of figures during preparation. The right column is the canonical filed numbering (the only numbering that matters for the application as filed); the left column records the early planning numbering and the early planning titles as they read at the time of that planning, for archival traceability only. No specification text or claim references the early planning numbering or the early planning titles. The current canonical title for filed FIG. 8 — including in the SVG title band, the canonical row of the table above, the `_DRAWING_NOTES.md` figure index, and `specification.md` / `specification.txt` — is "Delivery Gate of the Non-Bypassable Output Enforcement Layer".

| Early planning FIG # | Title | Final filed FIG # |
|---|---|---|
| FIG. 1 | System Architecture Overview | FIG. 1 (unchanged) |
| FIG. 2 | Execution Governor Classification Flow | FIG. 5 |
| FIG. 3 | IDM Gate Decision Tree | FIG. 6 |
| FIG. 4 | Hash-Chain Step Integrity Structure | FIG. 7 |
| FIG. 5 | ADES Containment Delivery Gate | FIG. 8 |
| FIG. 6 | Decision Certificate Generation Pipeline | (text-only in Detailed Description; no dedicated figure) |
| FIG. 7 | Deterministic Cognition Pipeline | (folded into Detailed Description; no dedicated figure) |
| FIG. 8 | Locked Phase Chain (Cat-A, Provisional Architecture) | FIG. 2 |
| FIG. 9 | Identity / Legal-Risk Tier Classification | FIG. 4 |
| FIG. 10 | Route Family Registry / Multi-Provider Layer | split — multi-provider+throttling content is FIG. 9; route-family registry text is in Detailed Description |
| (added during preparation) | Validator / Retry / Hardlock State Machine | FIG. 3 |
| (added during preparation) | Audit-Log Entry Schema | FIG. 10 |

Reordering rationale: structural-mechanism figures supporting Category-A claims (Claims 1–7, provisional priority) were moved to the front of the drawing set so the figure order parallels the claim order under MPEP 608.01(g).
