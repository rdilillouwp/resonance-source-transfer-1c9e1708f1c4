# RESONANCE Skills Library Index

Complete index of all 56 executable skills in `.agents/skills/resonance-NNN-name/SKILL.md`. Each skill is loadable by any AI agent working on RESONANCE.

---

## How To Use Skills

Skills are loaded by reading the SKILL.md file at `.agents/skills/resonance-NNN-name/SKILL.md` before working on the relevant subsystem. Each skill provides:
- When to invoke and when NOT to invoke
- Relevant files to inspect
- **File Ownership Classification** — OWNED / SAFE TO MODIFY / READ ONLY / REQUIRES HUMAN APPROVAL
- Core invariants that must never be violated
- **Downstream Consumers** — who depends on what this skill governs
- **Required search procedures** — the mandatory search checklist before any edit
- Implementation rules
- Required documentation updates
- **Verification Hierarchy** — 8-level verification checklist (Compilation → Unit Tests → Integration → Regression → Golden Cases → Benchmarks → Documentation → Completion Report)
- **Common Wrong Fixes** — ❌-marked anti-patterns specific to this subsystem
- Completion checklist
- Completion report requirements

**Loading a skill is not optional** when the task touches its subsystem. Skills encode hard-won knowledge about constraint chains that are not discoverable from reading the code alone.

---

## Skill Schema (v2)

Every skill contains the following sections in this order:

```
## Purpose
## When To Invoke
## When Not To Invoke
## Required Reading Before Action
## Relevant Files To Inspect
## File Ownership Classification    ← NEW: table of OWNED/SAFE/READ ONLY/HUMAN APPROVAL
## Core Invariants
## Downstream Consumers             ← NEW: who depends on this subsystem
## Required Search Procedure        ← NEW: mandatory search checklist
## Implementation Rules
## Verification Hierarchy           ← NEW: 8-level ordered checklist
## Required Documentation Updates
## Common Wrong Fixes               ← NEW: ❌-marked anti-patterns
## Forbidden Shortcuts
## Completion Checklist
## Completion Report Requirements
```

Skills 001–050 were created in Engineering OS v2. Skills 051–056 were added in the June 2026 forensic remediation to cover previously undocumented domains.

---

## Skill Index — All 56 Skills

### Tier 1 — Core Subsystem Skills (001–010)
*Load these for any task touching the core RESONANCE runtime pipeline.*

| ID | Name | Description |
|----|------|-------------|
| 001 | system-overview | Load when starting any task on RESONANCE to get oriented on what the system is, its invariants, and its architectural identity before touching code. |
| 002 | runtime-philosophy | Load when making decisions about runtime behavior, phase logic, or synthesis strategy to ensure changes align with RESONANCE's governing philosophy. |
| 003 | phase-engine | Load when modifying phase dispatch, phase validation, phase results, the phase reuse cache, or anything that touches the multi-phase execution pipeline. |
| 004 | decision-engine | Load when modifying route classification, route family logic, the execution governor, adaptive intelligence, or any decision-route-specific enforcement. |
| 005 | terminal-outcomes | Load when adding a new TerminalState, changing terminal state semantics, or touching the terminal outcome persistence layer. |
| 006 | publication-engine | Load when modifying the finalization gate, publication state computation, canonical publication decision, or anything that determines certified/advisory/withheld. |
| 007 | certification-engine | Load when modifying certification gate logic, the proof chain, certificate generation, or the meaning of the certified badge. |
| 008 | evidence-engine | Load when modifying evidence collection, evidence credibility evaluation, the ECPE pipeline, or the four-layer contract. |
| 009 | proof-chain | Load when modifying proof chain generation, phase hash computation, verification endpoints, or the public verification page. |
| 010 | synthesis-pipeline | Load when modifying the synthesis pipeline, final answer synthesizer, PAR quality gate, final language sharpening, or rescue paths. |

### Tier 2 — Infrastructure & Data Skills (011–020)
*Load these for provider, session, database, flag, API, and benchmark work.*

| ID | Name | Description |
|----|------|-------------|
| 011 | provider-normalization | Load when modifying provider calls, model parameter handling, provider failover logic, or model name constants. |
| 012 | session-state-machine | Load when modifying session status transitions, session lifecycle, or session state machine logic. |
| 013 | database-migrations | Load when creating or applying database migrations, adding tables or columns, or touching the Drizzle schema. |
| 014 | feature-flags | Load when adding, modifying, or removing runtime feature flags or benchmark kill switches. |
| 015 | api-contracts | Load when modifying API endpoints, request/response shapes, public API contracts, or the v1 enterprise API. |
| 016 | public-copy | Load when modifying user-visible copy, labels, badge text, or any public-facing language about RESONANCE's capabilities. |
| 017 | public-terminology | Load when reviewing or updating the canonical terminology used in any RESONANCE-facing copy, documentation, or code comments. |
| 018 | patent-boundaries | Load when making changes that may affect patented architectural patterns, or when reviewing whether a proposed change is within or outside patent scope. |
| 019 | ui-result-states | Load when modifying result display states, publication badges, session status display, or any client-side mapping of publication/delivery states. |
| 020 | benchmarking | Load when running, modifying, or interpreting RESONANCE benchmark collection, scoring, or reporting. |

### Tier 3 — Quality & Testing Skills (021–030)
*Load these for testing, benchmarking, regression analysis, and governance.*

| ID | Name | Description |
|----|------|-------------|
| 021 | fixtures | Load when working with benchmark fixtures, test inputs, or any known-prompt data used in benchmark or golden case evaluation. |
| 022 | scoring-and-judges | Load when modifying benchmark scorers, judge models, scoring logic, or benchmark report generation. |
| 023 | testing-standards | Load when writing tests, modifying test infrastructure, or reviewing test coverage adequacy. |
| 024 | regression-analysis | Load when analyzing benchmark regressions, comparing runs across tasks, or evaluating whether a change caused a quality regression. |
| 025 | governance-updates | Load when updating governance documents, engineering standards, or any reference document that agents load before working. |
| 026 | definition-of-done | Load to review whether a task is complete — the full checklist of what "done" means for any RESONANCE engineering task. |
| 027 | code-review | Load when performing code review, evaluating whether a proposed change is safe, or calling the architect subagent for deep analysis. |
| 028 | audit-procedure | Load when conducting a codebase audit, security scan, or systematic bug sweep. |
| 029 | waste-detection | Load when identifying dead code, redundant logic, orphaned files, or unnecessary API calls that can be safely removed. |
| 030 | performance-safety | Load when evaluating performance changes, memory safety, or anything that could affect server resource consumption under load. |

### Tier 4 — Operations & Security Skills (031–040)
*Load these for security, deployment, release, hotfix, and refactoring work.*

| ID | Name | Description |
|----|------|-------------|
| 031 | security-and-privacy | Load when modifying any security-critical code path, authentication, authorization, data handling, or privacy-relevant logic. |
| 032 | deployment-validation | Load when validating a deployment, running post-deploy checks, or confirming production health after a release. |
| 033 | release-process | Load when preparing a release, managing the deployment sequence, or coordinating a production push. |
| 034 | hotfix-process | Load when implementing a hotfix for a production issue requiring immediate resolution. |
| 035 | refactoring-rules | Load when planning or executing a refactor, rename, or structural reorganization of RESONANCE code. |
| 036 | documentation-sync | Load when ensuring that code changes are reflected in documentation, or when documentation is out of sync with implementation. |
| 037 | diagram-sync | Load when updating architectural diagrams, data flow diagrams, or any visual representation of RESONANCE's architecture. |
| 038 | runtime-invariants | Load when verifying or enforcing runtime invariants, or when a change might violate a system-level runtime guarantee. |
| 039 | error-recovery | Load when modifying error handling, fallback logic, crash recovery, or stuck session recovery. |
| 040 | recursion-rules | Load when evaluating whether a task is within its own scope, preventing recursive scope expansion, or enforcing literal task execution. |

### Tier 5 — Engineering Process Skills (041–050)
*Load these for validation gates, schema health, prompts, debugging, observability, and orchestration.*

| ID | Name | Description |
|----|------|-------------|
| 041 | validation-gates | Load when modifying any quality or safety gate that determines whether output proceeds or is blocked. |
| 042 | schema-health | Load when adding tables or columns that must be registered in schema-health, or when the startup schema check is failing. |
| 043 | prompt-and-agent-behavior | Load when evaluating prompt engineering decisions, system prompt design, or agent behavior calibration inside the runtime. |
| 044 | debugging-procedure | Load when systematically debugging a runtime failure, production issue, or test failure. |
| 045 | observability-and-logs | Load when adding logging, modifying audit events, or reviewing observability of runtime behavior. |
| 046 | quality-control | Load when reviewing output quality requirements, quality gate configuration, or PAR quality enforcement. |
| 047 | engineering-checklists | Load when you need a quick-reference summary of all task-level checklists in the RESONANCE Engineering OS. |
| 048 | completion-reports | Load when writing a task completion report — what to include, how to structure it, and what constitutes a valid report. |
| 049 | ssot-enforcement | Load when identifying or fixing a SSOT violation — duplicate constants, duplicate type definitions, or multiple authoritative sources for the same value. |
| 050 | master-orchestrator | Load when beginning any complex multi-subsystem task requiring coordination across multiple skills and subsystems. |

### Tier 6 — Runtime Support Skills (051–056)
*Load these for behavioral events, BYOK, rate limiting, retrieval, output integrity, and web grounding.*

| ID | Name | Description |
|----|------|-------------|
| 051 | behavioral-events | Load when modifying behavioral event emission, session analytics events, snapshot events, or any audit trail of runtime decisions. |
| 052 | byok | Load when modifying BYOK (Bring Your Own Key) sidecar logic, user-supplied provider key handling, or BYOK-specific session execution paths. |
| 053 | rate-limiting-retry | Load when modifying retry manager behavior, concurrency throttle, 429 handling, or provider rate-limit recovery. |
| 054 | retrieval | Load when modifying retrieval, claim verification, evidence grounding, or web search integration in the runtime. |
| 055 | output-integrity | Load when modifying the output integrity gate, advisory vocabulary enforcement, or any post-synthesis enforcement in server/lib/runtime/output/. |
| 056 | web-grounding | Load when modifying web grounding logic, the grounded_certified post-finalization promotion, or anything that affects the grounded_certified terminal state. |

### Tier 7 — Planning & Task Governance Skills (058)
*Load these for task triage, priority classification, and planning session discipline.*

| ID | Name | Description |
|----|------|-------------|
| 058 | task-triage | Load before proposing any task — defines five priority tiers, mandatory handling rules per tier, and the prohibition against mixing Tier 1 and Tier 4–5 in the same session. |

---

## Quick-Reference: Skill Selection By Task Type

| Task Type | Primary Skills |
|-----------|---------------|
| New terminal state | 005, 006, 019, 023 |
| New route family | 004, 010, 016, 023 |
| New DB migration | 013, 042, 033 |
| Security fix | 031, 027, 034 |
| Benchmark run | 020, 022, 021 |
| New provider model | 011, 014 |
| Publication state change | 006, 007, 005, 019 |
| Adversarial / synthesis | 010, 043, 041 |
| Performance / memory | 030, 023 |
| Release / deploy | 033, 032, 013 |
| Multi-subsystem task | 050 (orchestrator) |
| Code review | 027, 038 |
| Codebase audit | 028, 031 |
| Documentation sync | 036, 025 |
| Completion report | 048, 026 |
| Governance OS update | 025, 036, 048 |
| Behavioral events / analytics | 051 |
| BYOK session execution | 052, 011 |
| Rate limiting / retry | 053, 011 |
| Retrieval / claim verification | 054, 008 |
| Output integrity / vocabulary | 055, 041 |
| Web grounding / grounded_certified | 056, 006, 007 |

---

## NEEDS CODEBASE CONFIRMATION Audit

All markers have been resolved as of the June 2026 forensic remediation. The table below shows each item and its confirmed path.

| Skill / Document | Marker Location | Confirmed Path |
|------------------|-----------------|----------------|
| resonance-003-phase-engine | Relevant Files | `server/lib/runtime/ecpe/pipeline-hook.ts` |
| resonance-004-decision-engine | Relevant Files | `server/lib/runtime/llm-route-classifier.ts` (contains `classifyRouteFamily`) |
| resonance-004-decision-engine | Relevant Files | `server/lib/runtime/execution-governor.ts` |
| resonance-008-evidence-engine | Relevant Files | `server/lib/runtime/ecpe/pipeline-hook.ts` |
| resonance-010-synthesis-pipeline | Relevant Files | `server/lib/runtime/final-answer-synthesizer.ts` |
| resonance-010-synthesis-pipeline | Relevant Files | `server/lib/runtime/final-language-sharpening.ts` |
| resonance-010-synthesis-pipeline | Relevant Files | `server/lib/runtime/personal-advisory-quality-gate.ts` |
| resonance-018-patent-boundaries | Relevant Files | `patent/` — confirmed present with full subdirectory listing in skill |
| resonance-029-waste-detection | Relevant Files | Generated files (not static) — generation commands added to skill |
| resonance-046-quality-control | Relevant Files | `server/lib/runtime/personal-advisory-quality-gate.ts` |
| resonance-046-quality-control | Relevant Files | `server/lib/runtime/final-language-sharpening.ts` |
| 02_CANONICAL_SYSTEM_MANIFEST.md | Core Components table | `server/lib/runtime/personal-advisory-quality-gate.ts` |
| 04_CODEBASE_INDEX.md | Top-Level Directories | `docs/` confirmed present |

**All previously unconfirmed finalization paths were also corrected:**
- `server/lib/runtime/finalization/` — **does not exist** as a directory; correct paths are:
  - `server/lib/runtime/finalization-gate.ts` (flat file)
  - `server/lib/runtime/finalization-rescue.ts` (flat file)
  - `server/lib/runtime/terminal-outcome/finalization-watchdog.ts` (in terminal-outcome/ subdir)

**Confirmed paths:**
- `server/lib/runtime/providers/param-normalizer.ts` ✓
- `server/lib/runtime/providers/model-defaults.ts` ✓
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` ✓
- `server/lib/schema-health.ts` ✓
- `shared/terminal-state.ts` ✓
- `shared/publication-contract.ts` ✓
- `server/lib/runtime/adversarial-challenge.ts` ✓
- `server/lib/runtime/ades-containment.ts` ✓
- `server/lib/runtime/adaptive-intelligence-guards.ts` ✓
- `server/lib/runtime/cognitive-router.ts` ✓
- `server/lib/runtime/feature-flags.ts` ✓
- `server/lib/runtime/audit-logger.ts` ✓
- `server/lib/runtime/concurrency-throttle.ts` ✓
- `shared/phase-output-schema.ts` ✓
- `server/lib/runtime/certificate-generator.ts` ✓
- `server/lib/output-sanitizer.ts` ✓

---

## Engineering OS File Manifest

### Master Reference Documents (`resonance-engineering-os/`)

| File | Purpose |
|------|---------|
| `01_ENGINEERING_CONSTITUTION.md` | 10 articles of engineering law; the highest authority document |
| `02_CANONICAL_SYSTEM_MANIFEST.md` | What RESONANCE is, non-negotiable invariants, subsystem relationships |
| `03_ARCHITECTURE_HANDBOOK.md` | Full architecture, layer diagram, data flow, trust boundaries |
| `04_CODEBASE_INDEX.md` | Verified directory tree and key file purposes |
| `05_MASTER_AGENT_BOOT_SEQUENCE.md` | Exact ordered sequence every agent follows before any code edit |
| `06_SKILLS_LIBRARY_INDEX.md` | This file — index of all 51 skills + schema description |
| `07_GOVERNANCE_MANUAL.md` | SSOT rules, terminology authority, interface contracts, doc sync |
| `08_TESTING_AND_BENCHMARKING_MANUAL.md` | Testing standards, benchmark collection procedure, scorer config |
| `09_RELEASE_AND_DEPLOYMENT_MANUAL.md` | Deployment sequence, production data rules, migration process |
| `10_COMPLETION_REPORT_TEMPLATE.md` | Required template for every task completion report (includes Confidence Assessment) |
| `11_RUNTIME_REASONING_PROTOCOL.md` | **NEW v2** — 8-step reasoning loop every agent runs before any edit; Confidence Assessment guide |

### Skill Files (`.agents/skills/`)

All 51 SKILL.md files at `.agents/skills/resonance-NNN-name/SKILL.md` — see index above.

All skills updated to **schema v2** (File Ownership Classification + Downstream Consumers + Required Search Procedure + Verification Hierarchy + Common Wrong Fixes ❌).

---

## Maintenance

This index must be updated when:
- A new skill is added (add row to index table)
- A skill is renamed or removed (update or remove row)
- A NEEDS CODEBASE CONFIRMATION item is resolved (update audit table)
- New Quick-Reference entries are needed (add to task type table)
- The skill schema changes (update the schema section above)

The index is maintained by the agent completing the task that changes skills. Document the update in the completion report.
