> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Mermaid Diagram Source Index — RESONANCE Runtime Engine

*Cross-reference between formal patent figures (FIG. 1–22) and Mermaid diagram sources. All file paths below have been verified to exist in the repository. Mermaid diagrams are for reference and content verification only — they are NOT patent-compliant drawings and cannot be submitted to the USPTO directly.*

---

## Index — Primary Figures (FIG. 1–18)

USPTO-compliant black-and-white SVG drawings are in `patent/diagrams/formal/`. Each has a corresponding Mermaid source for content reference.

| Patent Figure | Formal SVG (USPTO-ready) | Mermaid Source (reference only — verified exists) |
|---|---|---|
| FIG. 1 — System Architecture Overview | `patent/diagrams/formal/FIG_01_System_Architecture_Overview.svg` | `patent/diagrams/FIG_01_system_architecture_overview.mmd` |
| FIG. 2 — Phase Execution Pipeline | `patent/diagrams/formal/FIG_02_Phase_Execution_Pipeline.svg` | `patent/diagrams/FIG_02_phase_execution_pipeline.mmd` |
| FIG. 3 — Constraint Selection Engine | `patent/diagrams/formal/FIG_03_Constraint_Selection_Engine.svg` | `patent/diagrams/FIG_03_constraint_selection_engine.mmd` |
| FIG. 4 — Hardlock State Machine | `patent/diagrams/formal/FIG_04_Hardlock_State_Machine.svg` | `patent/diagrams/FIG_04_hardlock_state_machine.mmd` |
| FIG. 5 — Canonical Proof Chain v4 | `patent/diagrams/formal/FIG_05_Canonical_Proof_Chain_v4.svg` | `patent/diagrams/FIG_05_canonical_proof_chain.mmd` |
| FIG. 6 — Referee Module | `patent/diagrams/formal/FIG_06_Referee_Module.svg` | `patent/diagrams/FIG_06_referee_module.mmd` |
| FIG. 7 — Certificate and Terminal Authority | `patent/diagrams/formal/FIG_07_Certificate_and_Terminal_Authority.svg` | `patent/diagrams/FIG_07_certificate_and_terminal_authority.mmd` |
| FIG. 8 — BYOK Key Management | `patent/diagrams/formal/FIG_08_BYOK_Key_Management.svg` | `patent/diagrams/FIG_08_byok_key_management.mmd` |
| FIG. 9 — Adaptive Routing and Phase Classification | `patent/diagrams/formal/FIG_09_Adaptive_Routing_and_Phase_Classification.svg` | `patent/diagrams/FIG_09_adaptive_routing_and_phase_classification.mmd` |
| FIG. 10 — Multi-Perspective Analysis Engine | `patent/diagrams/formal/FIG_10_Multi-Perspective_Analysis_Engine.svg` | `patent/diagrams/FIG_10_multi_perspective_analysis_engine.mmd` |
| FIG. 11 — Deterministic Cognitive Pipeline | `patent/diagrams/formal/FIG_11_Deterministic_Cognitive_Pipeline.svg` | `patent/diagrams/FIG_11_cognitive_pipeline.mmd` |
| FIG. 12 — Tone Classifier and SLFL | `patent/diagrams/formal/FIG_12_Tone_Classifier_and_SLFL.svg` | `patent/diagrams/FIG_12_tone_classifier_and_slfl.mmd` |
| FIG. 13 — ADES Artifact Delivery | `patent/diagrams/formal/FIG_13_ADES_Artifact_Delivery.svg` | `patent/diagrams/FIG_13_ades_artifact_delivery.mmd` |
| FIG. 14 — Adaptive Memory and ECPE | `patent/diagrams/formal/FIG_14_Adaptive_Memory_and_ECPE.svg` | `patent/diagrams/FIG_14_adaptive_memory_and_ecpe.mmd` |
| FIG. 15 — Falsifiability and Attachment Pipeline | `patent/diagrams/formal/FIG_15_Falsifiability_and_Attachment_Pipeline.svg` | `patent/diagrams/FIG_15_falsifiability_and_attachment_pipeline.mmd` |
| FIG. 16 — Coalescer, Phase Cache, Proof Chain | `patent/diagrams/formal/FIG_16_Coalescer_Phase_Cache_Proof_Chain.svg` | `patent/diagrams/FIG_16_coalescer_phase_cache_proof_chain.mmd` |
| FIG. 17 — Session State Machine | `patent/diagrams/formal/FIG_17_Session_State_Machine.svg` | `patent/diagrams/FIG_17_session_state_machine_four_layer_contract.mmd` |
| FIG. 18 — Non-Disclosure Layer and Semantic Verifier | `patent/diagrams/formal/FIG_18_Non-Disclosure_Layer_Semantic_Verifier.svg` | `patent/diagrams/FIG_18_non_disclosure_layer_semantic_verifier.mmd` |

---

## Supplementary Narrative Mermaid Sources — patent/figures/

These eight files provide attorney-readable claim-level narrative flowcharts. All eight verified to exist:

| File | Coverage |
|---|---|
| `patent/figures/RUNTIME_PIPELINE.mmd` | Phase execution pipeline end-to-end — input through synthesis (FIG. 2 / FIG. 9 narrative) |
| `patent/figures/CERTIFICATION_FLOW.mmd` | Canonical Proof Chain v4 — hash chain, Certificate Object, HMAC signature, Verification Function (FIG. 5 / FIG. 7 narrative) |
| `patent/figures/HARDLOCK_RECOVERY.mmd` | Hardlock State Machine — all states, retries, advisory recovery, immutable terminal lock (FIG. 4 narrative) |
| `patent/figures/PUBLICATION_PIPELINE.mmd` | Four-layer publication enforcement — Layer 1–4, session status, DB enforcement, terminal lock (FIG. 7 / FIG. 17 narrative) |
| `patent/figures/DECISION_CONVERGENCE_ENGINE.mmd` | Decision Class Convergence Engine — multi-dimensional scoring, hard constraint rule (0.85/0.30), pre/post-normalization divergence, integrity hash (FIG. 19) |
| `patent/figures/ANOMALY_CLUSTERING_ENGINE.mmd` | Cross-Session Anomaly Clustering Engine — terminal snapshot, SHA-256 cluster key, two-table staging/promotion path (FIG. 20) |
| `patent/figures/SPINE_GROUNDING_MODE_TAXONOMY.mmd` | Phase Grounding Mode Taxonomy — four grounding modes, entity overlap enforcement, concrete fabrication detector (FIG. 21) |
| `patent/figures/LIVE_INPUT_ANALYZER.mmd` | Live Input Analyzer — sub-900ms analysis, inevitability detection, pattern-based fallback (FIG. 22) |

---

## New Figure Coverage — Claims 26–39

| Figure | Patent Figure | Claims Supported |
|--------|--------------|-----------------|
| DECISION_CONVERGENCE_ENGINE.mmd | FIG. 19 | Claims 30, 31, 32, 39 |
| ANOMALY_CLUSTERING_ENGINE.mmd | FIG. 20 | Claims 33, 34 |
| SPINE_GROUNDING_MODE_TAXONOMY.mmd | FIG. 21 | Claims 35, 36 |
| LIVE_INPUT_ANALYZER.mmd | FIG. 22 | Claims 37, 38 |

*ECPE (Claims 26–27) is described in § 14 and illustrated in FIG. 14 (existing formal drawing). ECRE (Claims 28–29) is described in § 18 and illustrated in FIG. 18 (existing formal drawing). No new figures required for claims 26–29.*

---

## Note on Mermaid-to-Patent-Drawing Conversion

Mermaid diagrams use a declarative text-based syntax that renders as visual flowcharts. The Mermaid diagrams in this package correctly represent the logical content of each figure but require conversion to patent-compliant drawings.

The conversion process:
1. Render the Mermaid source to PNG/SVG using the Mermaid CLI or the Mermaid Live Editor (mermaid.live)
2. Use the rendered output as a reference for the draftsperson
3. Redraw in patent-compliant format using Adobe Illustrator, Visio, or PatentDraw
4. Apply reference numerals from `patent/application_draft/11_sequence_of_reference_numerals.md`
5. Verify against the figure preparation instructions in `patent/figures/01_figure_preparation_instructions.md`
6. Verify against the figure-to-claim mapping in `patent/figures/03_figure_to_claim_mapping.md`

The draftsperson should NEVER submit a Mermaid rendering directly to the USPTO — the line weights, fonts, and margins will not comply with 37 C.F.R. § 1.84.
