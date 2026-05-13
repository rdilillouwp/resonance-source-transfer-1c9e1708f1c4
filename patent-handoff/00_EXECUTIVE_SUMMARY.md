> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# RESONANCE Runtime Engine — Executive Summary

## Invention Family Overview

The RESONANCE Runtime Engine is a server-side AI execution and governance platform that enforces deterministic, auditable, and reproducible multi-phase content analysis through a layered system of enforcement contracts, publication gating, and cryptographically verifiable proof chains. The invention is not an AI model — it is the **governance infrastructure that surrounds, constrains, routes, governs, validates, and certifies AI model output** before that output is ever delivered to a user.

The core inventive concept is the architecture of **post-model decision enforcement**: a system that sits between one or more AI model calls and the user, and which enforces a structured, phase-sequenced pipeline with mandatory validation at each stage, hardlock/recovery orchestration, cross-phase contradiction resolution, and a terminal certification gate that produces cryptographically signed proof of execution.

## System Purpose

RESONANCE solves a well-defined and commercially urgent technical problem: raw AI model outputs are non-deterministic, unauditable, and unverifiable. There is currently no standardized infrastructure for enforcing structured reasoning quality, detecting cross-phase contradictions, managing constraint-based decision selection, or certifying that an AI-generated conclusion was produced by a specific, reproducible execution path.

RESONANCE addresses this by treating AI model calls as execution primitives within a larger governance engine — analogous to how an operating system treats CPU instructions as primitives while enforcing memory safety, scheduling, and fault isolation above them.

## Major Runtime Architecture Components

| Component | File Location | Role |
|---|---|---|
| Execution Governor | `server/lib/runtime/execution-governor.ts` | Sole routing authority — classifies inputs, assigns complexity tiers, emits phase routes |
| Phase Controller | `server/lib/runtime/phase-controller.ts` | Orchestrates sequential/parallel phase execution lifecycle |
| Hardlock Manager | `server/lib/runtime/hardlock-manager.ts` | Detects and executes terminal lockout with audit trail |
| Decision State | `server/lib/runtime/decision-state.ts` | Shared runtime state object built progressively across phases |
| Constraint Selection Engine | `server/lib/runtime/constraint-selection-engine.ts` | Deterministic pairwise-tournament dominant-constraint selection |
| Four-Layer Contract | `server/lib/runtime/four-layer-contract.ts` | Phase entry and terminal certification layer enforcement |
| Terminal Authority | `server/lib/runtime/terminal-authority.ts` | Single chokepoint mapping internal verdicts to public publication states |
| Cross-Phase Contradiction Referee | `server/lib/runtime/cross-phase-contradiction-referee.ts` | Post-analysis contradiction detection and gating |
| ADES Containment | `server/lib/runtime/ades-containment.ts` | Artifact class enforcement and diagnostic-state leak prevention |
| Canonical Proof Chain | `server/lib/runtime/proof/` | Deterministic SHA-256 step-hashing for verifiable execution proofs |
| Decision Certificate Generator | `server/lib/runtime/decision-certificate-generator.ts` | HMAC-signed cryptographic certification of completed sessions |
| Output Bundle Assembler | `server/lib/runtime/output-bundle-assembler.ts` | Structured JSON output package construction |
| BYOK Sidecar | `server/lib/runtime/byok-sidecar.ts` | Isolated baseline execution with user-supplied API keys |
| Emergence Detector | `server/lib/runtime/emergence-detector.ts` | Novel AI behavior detection and classification |
| Synthesis Normalization | `server/lib/runtime/synthesis-normalization.ts` | Canonical schema mapping and output normalization |
| Evidence Grounding | `server/lib/runtime/evidence-grounding.ts` | Epistemic claim tracking with grounding classification |
| Adaptive Memory Engine | `server/lib/runtime/adaptive-memory-engine.ts` | Decay-scored cross-session memory for paid-tier users |

## Key Differentiators (Potentially Protectable)

1. **Multi-phase execution engine with adaptive content-aware routing** — no prior art found for AI pipelines that dynamically select and reorder phases based on input signal classification, then enforce required vs. optional phase distinction with degraded-certification semantics.

2. **Deterministic constraint selection tournament** — pairwise elimination using ranked criteria (survival → dependency → time → irreversibility → structural → opportunity) to select a single dominant constraint from extracted candidates.

3. **Hardlock orchestration with token-restore recovery** — terminal lockout state machine that atomically reverts consumed usage credits and emits cryptographically identified audit records.

4. **Canonical Proof Chain v4** — logical-phase-aware SHA-256 step hashing that allows any third party to recompute the execution hash from input + route + phase outputs, verifying the run was not tampered with.

5. **Four-Layer Cognitive Contract** — structured gate enforcing grounding, knowledge confidence, consequence simulation, and adversarial stress-testing as required layers for full certification.

6. **Cross-phase contradiction referee with repair-and-escalate logic** — six-rule contradiction detection system with defined disposition lifecycle (detected → repaired → escalated → blocked → superseded).

7. **BYOK baseline isolation** — user-supplied API keys execute in an isolated sidecar path that never touches the core protocol runtime, producing a reproducible "standard AI" comparison baseline.

8. **Publication state translation layer** — a single chokepoint mapping four internal terminal states to three user-facing publication states, with no direct user exposure to internal state machine labels.

9. **Artifact class delivery gate** — every output candidate carries an artifact class tag; only `user_final_answer` and `withhold_message` classes may be committed to delivery.

10. **ADES (Adaptive Decision Enforcement System) containment** — pattern-based scan preventing any internal diagnostic state string from appearing in user-facing output.

## Package Contents

| Document | Content |
|---|---|
| `01_INVENTION_DISCLOSURE.md` | Inventor notes, technical field, problem statement |
| `02_TECHNICAL_ARCHITECTURE.md` | Full system architecture with Mermaid diagrams |
| `03_NOVEL_FEATURE_INVENTORY.md` | Feature-by-feature protectability analysis |
| `04_PROBLEM_SOLUTION_MAP.md` | Problem/solution framing per invention concept |
| `05_SYSTEM_AND_METHOD_FLOWS.md` | Process flows with Mermaid diagrams |
| `06_DRAFT_PROVISIONAL_SPEC.md` | Provisional-style patent specification |
| `07_DRAFT_NONPROVISIONAL_SPEC.md` | Non-provisional patent specification |
| `08_FIGURE_LIST_AND_DESCRIPTIONS.md` | Numbered figure list with descriptions |
| `09_ROUGH_CLAIM_CONCEPTS_FOR_ATTORNEY.md` | Draft claim concepts (attorney review only) |
| `10_PRIOR_ART_RESEARCH_QUESTIONS.md` | Prior art search guidance |
| `11_ENABLEMENT_EXAMPLES.md` | Concrete implementation examples |
| `12_ATTORNEY_HANDOFF_CHECKLIST.md` | Status, gaps, and next steps |
| `13_INVENTION_TIMELINE.md` | Milestone chronology |
| `14_INVENTORSHIP_MATRIX.md` | Contributor/contribution mapping |
| `15_OPEN_SOURCE_AND_DEPENDENCY_REVIEW.md` | License and dependency audit |
| `16_TRADE_SECRET_CANDIDATES.md` | Disclose vs. hold-secret analysis |
| `17_CLAIM_PRIORITY_MATRIX.md` | Ranked invention claims by commercial value |
| `18_COMPETITOR_AND_PRIOR_SYSTEM_COMPARISON.md` | Technical differentiation |
| `19_PUBLIC_DISCLOSURE_AND_STATUTORY_BAR_REVIEW.md` | Bar risk assessment |
| `20_PROTECTION_GOALS.md` | Business-weapon framing |
| `MASTER_INDEX.md` | Reading order, dependency map, sprint guide |

## Attorney Quick-Start Notes

- **File immediately if public disclosure has occurred** — see `19_PUBLIC_DISCLOSURE_AND_STATUTORY_BAR_REVIEW.md`.
- **Start with documents 01, 03, 09, 17** for the one-day sprint.
- **All claim concepts in document 09 are draft only** — labeled explicitly throughout.
- **No confidential internal runtime labels appear in outward-facing claim language** — all claims use abstracted functional terminology.
- The invention is implemented in TypeScript on Node.js/Express with PostgreSQL. Deployment on Replit cloud infrastructure.
- **Priority filing recommendation:** broad system claims around the multi-phase enforcement governor + certification proof chain are the highest-value targets; see `17_CLAIM_PRIORITY_MATRIX.md`.
