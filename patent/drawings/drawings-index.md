# Drawings Index — RESONANCE Patent Filing

Ten (10) sheets of formal drawings, US Letter portrait, 37 CFR 1.84 compliant. SVG sources in this directory; rendered PDFs produced by `node patent/drawings/_render_pw.mjs` (Playwright + nix-store chromium binary; see `_DRAWING_NOTES.md`).

| Sheet | FIG | Title | SVG source | Rendered PDF | Reference numerals shown |
|---|---|---|---|---|---|
| 1 of 10 | FIG. 1 | System Architecture Overview | `fig_01.svg` | `fig_01.pdf` | 100 (system), 110 (governor), 120 (IDM gate), 130 (route registry), 140 (adapter layer), 150 (chain layer), 160 (containment), 170 (certificate gen), 180 (provider A), 182 (provider B) |
| 2 of 10 | FIG. 2 | Locked Phase Chain (Provisional Architecture, May 12, 2025) | `fig_02.svg` | `fig_02.pdf` | 800 (input), 810 (Section 0 enforcement), 820 (phase-family classifier), 830 (validator), 840 (hardlock), 850 (retry), 860 (audit), 870 (dominant-constraint selector) |
| 3 of 10 | FIG. 3 | Validator / Retry / Hardlock State Machine (per analytical phase) | `fig_03.svg` | `fig_03.pdf` | 300 (PHASE_START), 310 (EXECUTE_LLM_CALL), 320 (VALIDATOR_CHAIN: 322 heading, 324 forbidden_pattern, 326 completeness), 330 (all-pass decision), 340 (PHASE_COMMIT), 350 (retry-budget decision), 360 (RETRY_STRATEGY: rehydrate_then_repair, repair_only), 370 (HARDLOCK), 380 (AUDIT_LOG_WRITE) |
| 4 of 10 | FIG. 4 | Identity / Legal Risk Tier Classification & Thresholds | `fig_04.svg` | `fig_04.pdf` | 900 (input), 910 (identity tier classifier), 920 (legal risk tier classifier), 930 (route impact) |
| 5 of 10 | FIG. 5 | Execution Governor Classification Flow | `fig_05.svg` | `fig_05.pdf` | 200 (input), 210–214 (five dim scorers), 220 (weight applicator), 230 (composite), 240 (tier selector), 250 (budget assigner) |
| 6 of 10 | FIG. 6 | IDM Gate Decision Tree | `fig_06.svg` | `fig_06.pdf` | 300 (input), 310 (constraint dominance test), 320 (downside test), 330 (time-constraint test), 340 (competing-factor test), 350 (route override), 360 (exemption set) |
| 7 of 10 | FIG. 7 | Hash-Chain Step Integrity Structure | `fig_07.svg` | `fig_07.pdf` | 400 (chain), 410 (prev hash), 420 (phase id), 430 (input hash), 440 (output hash), 450 (protocol ver), 460 (exec ver), 470 (provider id), 480 (timestamp), 490 (combined hash) |
| 8 of 10 | FIG. 8 | ADES Containment Delivery Gate | `fig_08.svg` | `fig_08.pdf` | 500 (artifact in), 510 (class lookup), 520 (deliverable branch), 530 (non-deliverable branch), 540 (categorical block), 550 (pattern scan), 560 (delivery), 570 (rejection) |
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
