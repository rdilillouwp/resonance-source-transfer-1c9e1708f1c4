> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Invention Timeline — RESONANCE Runtime Engine

*[ATTORNEY FLAG: The following timeline is reconstructed from git commit history and code module annotations. Confirm actual conception dates with inventors. Conception requires a complete and operative mental conception of the specific inventive features — documentation confirms but does not define the conception date.]*

---

## Timeline Reconstruction Methodology

The git commit log contains entries from Task #199 through Task #1477, providing a structured development chronology. Each task represents a discrete engineering decision. Module-level comments in the source code contain additional date context (task numbers, feature descriptions, and architectural notes).

---

## Milestone Chronology

### Phase 1: Core Architecture Conception

**Task #199 — Admin session validation parity**
Evidence of early access control architecture. Confirms a two-tier role system (User/Admin) was in place.

**Tasks #521–#522 — Delivery Gate and Post-Synthesis Step Classification**
Introduction of the `delivery-gate.ts` module with the documented step classification table (blocking vs. async). The delivery gate state machine (`processing → synthesizing → validating_for_delivery → delivered`) and the formal distinction between blocking and advisory post-synthesis steps represent a core architectural decision.

**Tasks #607 — ADES Diagnostic Leak Check**
First evidence of the ADES containment system including diagnostic leak pattern scanning for internal state strings.

### Phase 2: Constraint Selection and Decision State Development

**Task #676 — Engine phases, step labels, and wheel discrepancies**
Confirms the phase-based architecture was operational and the phase count was a known design parameter.

**Task #740 — Four-Layer Contract**
Introduction of `four-layer-contract.ts` with the formal split into PhaseEntryContract and TerminalCertificationContract. This is a key innovation date marker. The module header comment explicitly documents the architecture as of this task.

**Task #754 — Strict Replay Extension (BYOK Sidecar)**
Introduction of the `replayConfig` extension to `runByokBaseline()`. The baseline config recording and replay feature are documented in the module comment as "Task #754 strict-replay extension."

**Task #759 — Execution Governor as Sole Routing Authority**
Task #759 is cited in the `execution-governor.ts` module header: "Task #759: This module is the single Governor." Establishes the concept of a sole routing authority as an explicit architectural principle.

**Task #760 — Session State Transitions**
Introduction of `session-state-transitions.ts` with explicit named functions for every interlayer transition and the canonical terminal combination validation.

### Phase 3: Certification and Proof Chain

**Task #779 — Routing Authority Cleanup**
Referenced in `execution-governor.ts` (Tasks #1052 and #1459). Legacy delegate registration pattern removed; Governor routing authority formalized.

**Task #835 — Cross-Phase Contradiction Referee**
Introduction of `cross-phase-contradiction-referee.ts`. The module header confirms Task #835 as the origin of the six-rule referee system with the formal disposition lifecycle.

**Task #887 — Canonical Governance Contract**
Introduction of `shared/governance-contract.ts` — the "single source of truth for the structural-governance layer." The module header explicitly references "pro se non-provisional utility patent (priority to provisional 63/804,085)." This is a critical reference: **confirm whether provisional 63/804,085 has been filed and what its filing date is.**

**Task #910 — Synthesis Normalization**
Introduction of `synthesis-normalization.ts` with the canonical synthesis schema, field label mapping, and confidence normalization.

**Task #933 — Master Coherence Contract**
Introduction of `shared/coherence-contract.ts` as "single source of truth for the system-wide decision-output schema." Advisory reason enum, withhold reason enum, and coherence contract versioning established.

**Task #960 — Artifact Quality Contract**
Introduction of `shared/artifact-contract.ts` defining the `ArtifactDocument` with six fixed sections in order.

### Phase 4: Advanced Governance Features

**Task #993 — Terminal State Collapse to Canonical Lowercase**
`artifact-contract.ts` comment: "collapsed to canonical lowercase TerminalState." Structural governance contract refinement.

**Task #1048 — Terminal Outcome V2 Activation**
Session state transition V2 bypass path introduced. Atomic single-writer pattern for terminal state persistence.

**Task #1052 — Execution Governor Cleanup**
Legacy delegate registration removed; direct imports from `./route-detection`. Documents evolution of the routing architecture.

**Task #1199 — BYOK Sidecar Session Telemetry**
`byok-sidecar.ts` comment: "Task #1358 — optional session id for per-session queue telemetry." Confirms BYOK system was operational and being refined.

**Task #1260 — V1/V2 Terminal Outcome Boundary**
V1-read-allow exception documented in `session-state-transitions.ts` comment. Architectural boundary formalization.

**Task #1358 — BYOK Sidecar Queue Telemetry**
See above; BYOK sidecar extension for per-session telemetry.

**Task #1403 — Parallel Phase Group Dispatch**
Cited in `README/replit.md` architecture overview: "Manages parallel phase group dispatch (Task #1403)." Phase parallelism introduced.

### Phase 5: Recent Development (Deployment and CI)

**Task #1451 — Comparison Mode Step Totals**
UI refinement for step display.

**Task #1452 — Phase Labels with Fewer Phases**
Phase label accuracy fix when route produces fewer phases than ALL_PHASE_IDS.

**Task #1456 — Engine and Integration Test Coverage**
12 test coverage gaps consolidated.

**Task #1457 — Admin UI and Execution Tab Improvements**

**Task #1458 — Backend Reliability Guards** (emails, completion, baseline errors)

**Task #1459 — Server Boot Hygiene and Legacy Routing Cleanup**

**Task #1460 — Route Handler Extraction from routes.ts**
9 route handler groups extracted to `server/routers/` for modularity.

**Task #1461 — Migration-File-Based Deployment**
Switch from `drizzle-kit push` to migration-file-based deployment.

**Task #1470 — Inline Boot Migrations to Versioned SQL Files**

**Task #1471 — Production DB Protection from drizzle-kit push**

**Task #1472 — Schema-Migration Sync CI Check**

**Task #1473 — Auto-Apply Database Migrations During Deployment**

**Task #1477 — Final logged state before current work**

---

## Critical Note: Provisional Reference

The module comment in `shared/governance-contract.ts` references: **"pro se non-provisional utility patent (priority to provisional 63/804,085)"**. This is highly significant.

*[ATTORNEY PRIORITY ACTION: Determine whether provisional application 63/804,085 exists. If it does:*
- *Confirm the filing date*
- *Confirm the scope of the provisional disclosure*
- *Confirm whether the current system is within the scope of that provisional*
- *Confirm whether the 12-month priority window has expired (if filed in early 2024, it may have expired)*

*If the provisional does not exist or the reference is aspirational, the current handoff documents are the operative disclosure record. Treat this as a new filing situation.]*

---

## Conception Evidence Summary

| Invention Concept | Earliest Task Evidence | Key Module Comment |
|---|---|---|
| Multi-phase execution pipeline | Task #199+ | `phase-controller.ts` header |
| Execution Governor as sole routing authority | Task #759 | `execution-governor.ts: "Task #759: This module is the single Governor"` |
| Four-layer cognitive contract | Task #740 | `four-layer-contract.ts: "Task #740"` |
| BYOK strict replay | Task #754 | `byok-sidecar.ts: "Task #754 strict-replay extension"` |
| Session state transitions | Task #760 | `session-state-transitions.ts: "Task #760"` |
| Cross-phase contradiction referee | Task #835 | `cross-phase-contradiction-referee.ts: "Task #835"` |
| Governance contract (patent reference) | Task #887 | `governance-contract.ts: "pro se non-provisional...63/804,085"` |
| Synthesis normalization | Task #910 | `synthesis-normalization.ts: "Task #910"` |
| Coherence contract | Task #933 | `coherence-contract.ts: "Task #933"` |
| Artifact quality contract | Task #960 | `artifact-contract.ts: "Task #960"` |
| Delivery gate + ADES | Tasks #521, #607 | `delivery-gate.ts: "Task #521...Task #607"` |
| Parallel phase groups | Task #1403 | `replit.md: "Task #1403"` |
