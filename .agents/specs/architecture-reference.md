# RESONANCE Architecture Reference

This is a reference document. It is not an operating constitution and does not override task instructions.

---

## System Purpose

RESONANCE is a governed analytical runtime and post-model enforcement architecture.

It separates:

1. initial model generation;
2. post-generation validation;
3. publication eligibility;
4. delivery state enforcement.

Certification does not assert that a conclusion is correct. Certification asserts that the analysis cleared runtime governance requirements.

RESONANCE is not primarily a decision engine. Decision-classified workflows may invoke specialized enforcement systems that require publication-ready outputs to resolve into a committed decision state.

RESONANCE does not perform the first-pass generation of the primary analytical artifact. Governance-directed recovery, synthesis, and repair mechanisms may generate additional analytical content when required to satisfy enforcement requirements.

---

## High-Level Layers

### Frontend

Technology:
- React;
- TypeScript;
- Vite;
- Wouter;
- TanStack Query;
- Shadcn/ui;
- Tailwind CSS.

Primary responsibilities:
- public session creation;
- intake and upload handling;
- run progress display;
- final output display;
- review form enforcement;
- admin panel display;
- verification page display.

### Backend

Technology:
- Express.js;
- TypeScript;
- PostgreSQL;
- Drizzle ORM.

Primary responsibilities:
- session lifecycle;
- multi-phase execution;
- validation and retry logic;
- final answer synthesis;
- finalization and publication state;
- audit logging;
- benchmark execution support;
- admin APIs;
- billing/API access when enabled.

---

## Core Runtime Responsibilities

The runtime governs whether generated analysis is publishable.

Core concepts:
- phase execution;
- phase validation;
- synthesis;
- decision recovery;
- trust extraction;
- publication state;
- proof chain;
- terminal outcome persistence;
- public-output sanitization.

---

## Publication State Model

Public-facing publication states are:

- `certified`
- `advisory`
- `withheld`

Internal or legacy status names may exist, but public state semantics must remain clear:

- Certified means governance requirements cleared.
- Advisory means useful output exists but certification requirements were degraded or not fully satisfied.
- Withheld means public release is not permitted or no sufficiently safe/substantive output is available.

Certification must never be presented as truth guarantee.

---

## Major Subsystems

### Final Answer Synthesis Engine

Transforms validated phase outputs and recovery content into public-facing answer candidates.

Known architectural risks:
- large file size;
- deep call chains;
- repair logic spread across branches;
- historical console telemetry interception;
- risk of template residue;
- risk of fabricated adversarial content if not grounded.

### Personal Advisory Quality Gate

Validates personal-advisory output quality and structure.

Known architectural risks:
- deterministic fallback can create boilerplate;
- structural compliance can overpower specificity;
- listicle detection must run before canonical shell fast-pass;
- binary career decisions require directional recommendations.

### Final Answer Resolver

Selects or repairs public output after synthesis/gate results.

Known architectural risks:
- boilerplate rejection loops;
- generic fallback replacing specific content;
- raw protocol markers leaking into public output.

### Decision Recovery

Recovers decision-shaped prompts when normal synthesis cannot publish.

Known architectural risks:
- starting from null despite available substantive fragments;
- salvaging corrupted failed synthesis;
- misclassifying evaluative prompts such as "Are they right?";
- replacing specific content with generic templates.

### Finalization Gate

Authoritative publication-state layer.

Known architectural risks:
- trust extraction fail-open;
- stale reads before finalization claim;
- inconsistent substance floors;
- forced withhold using wrong output field;
- status upgrade without revalidation.

### Terminal Outcome Persistence

Persists the final public outcome and invariant state.

Known architectural risks:
- disagreement with finalization gate;
- scoring or publication using the wrong output field;
- null publication state on terminal sessions.

### Benchmark Harness

Collects outputs, scores fixtures, and renders competitive reports.

Known architectural risks:
- stale judge model;
- missing fixture evaluator context;
- raw internal synthesis scored as public output;
- null publication state scored as valid;
- static model/domain lists dropping collected data.

---

## Protected Boundaries

Do not casually cross these boundaries:

- runtime engine vs benchmark scripts;
- public output vs internal protocol output;
- synthesis vs finalization;
- recovery vs quality gate;
- UI copy vs backend publication semantics;
- migration/backfill scripts vs runtime code.

If a task requires crossing a boundary, the task must explicitly authorize it.
