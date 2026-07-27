---
name: resonance-058-task-triage
description: Load before proposing any task — defines five priority tiers, mandatory handling rules per tier, and the prohibition against mixing Tier 1 and Tier 4–5 in the same session.
---

# RESONANCE Task Triage

## Purpose

The planning agent has no written standard for classifying work by urgency. Without one, critical runtime correctness bugs (fail-open gates, crashing code paths, trust integrity violations) sit in the PROPOSED queue alongside cosmetic UI tweaks with no visual or procedural distinction. The result is a recurring failure mode where the user must manually re-examine the queue to discover that something important was never flagged as urgent.

This skill defines five priority tiers, their classification criteria, and mandatory handling rules per tier. It is the canonical authority for how the planning agent orders and presents proposed tasks.

---

## When To Invoke

Load this skill before:
- Proposing any new task via `surfaceProjectTasks` or `proposeFollowUpTasks`
- Deciding whether to surface an existing PROPOSED task again
- Deciding whether to batch tasks together or separate them
- Reviewing whether a session's proposal set is appropriately constrained

**This skill is mandatory before any planning output.** A planning session that does not apply these tiers has not met its triage obligation.

---

## When Not To Invoke

- During implementation of an already-approved task (use the subsystem skill instead)
- During QA review (use resonance-057 instead)
- During benchmark collection (use resonance-020 instead)

---

## Required Reading Before Action

Before applying this skill:
1. `replit.md` Rule #16 — follow-up task bar (must not be contradicted)
2. `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article II (No Opportunistic Cleanup)
3. `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — Task Triage Classification section

---

## Relevant Files To Inspect

This skill governs planning behavior, not source code. No runtime files are modified when applying it. Relevant governance documents:

- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — authoritative tier definitions
- `replit.md` — Rule #16, follow-up bar
- `.agents/skills/resonance-057-post-completion-qa/SKILL.md` — post-completion QA gate
- `.agents/skills/resonance-026-definition-of-done/SKILL.md` — completion criteria

---

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — this skill produces planning decisions, not file edits |
| SAFE TO MODIFY | None |
| READ ONLY | Task list, governance documents, session history |
| REQUIRES HUMAN APPROVAL | Downgrading a Tier 1 task to a lower tier; proposing Tier 4–5 alongside a Tier 1 task |

---

## Core Invariants

1. **A session that surfaces a Tier 1 task must not simultaneously propose new Tier 4–5 tasks.** The user's attention is the scarce resource.
2. **Tier 1 tasks are never batched with lower tiers.** They are surfaced immediately and individually.
3. **Tier 2 coverage follows its Tier 1 fix in the same planning session.** Deferring regression coverage creates an open re-introduction window.
4. **A Tier 1 task that has been in PROPOSED for more than one session without user acknowledgment must be re-surfaced at the top of the next planning response** before any other proposal is made.
5. **replit.md Rule #16 is the floor for all tiers.** If a follow-up does not clear Rule #16's "does something break, degrade, or remain incomplete?" bar, it may not be proposed at any tier.

---

## Five-Tier Classification Table

| Tier | Name | Classification Criteria | Mandatory Handling |
|------|------|------------------------|--------------------|
| 1 | Runtime Correctness Bugs | Crashes, uncaught throws, wrong production output, trust/certification integrity violated, fail-open gate, canned-withhold misclassified as failed, declared type/delivery branch unreachable | Surface immediately; never batch with lower tiers; flag explicitly as critical |
| 2 | Regression Coverage | Test or integration coverage that directly prevents re-emergence of a Tier 1 bug fixed in the same or immediately preceding task | Propose in the same planning session as the Tier 1 fix; do not defer without explicit user acknowledgment |
| 3 | Observability / Validation Runs | Telemetry queries, QA harness runs, governance baseline measurements, production health checks | Batch into 1–2 tasks per session; never propose more than 2 Tier 3 tasks in one session |
| 4 | Infrastructure / Developer Experience | TypeScript strictness flags, admin health panel improvements, provider health surfacing, developer tooling | Propose only when the Tier 1–2 queue for the touched subsystem is empty; never propose alongside a Tier 1 task |
| 5 | UI / Cosmetic / Patent / Non-Runtime | Badges, nav links, button highlighting, patent PDFs, visual polish | Propose only when explicitly requested by the user or when the session is clearly focused on UI/product work rather than runtime correctness |

---

## Tier Definitions

### Tier 1 — Runtime Correctness Bugs

A defect qualifies as Tier 1 if **any one** of the following is true:

**(a) Crashing or wrong-output code path**
- A code path throws uncaught in production (no outer handler)
- A function returns the wrong value that is consumed downstream
- A conditional branch is entered when it should not be (or never entered when it should be)
- A TypeScript type union or delivery-tier branch is declared but never reachable

**(b) Trust or certification integrity violated**
- A gate that should be fail-closed (block on error) is fail-open (pass on error)
- A session receives a `certified` badge when a certification criterion was not checked
- A `withheld` session is recorded as `failed` in telemetry or the DB
- A canned-withhold envelope is misclassified by the terminal writer
- A publication state transition that the governance contract forbids is executed

**(c) Proof-chain or evidence integrity**
- A phase hash is computed over wrong inputs, producing a false proof chain
- An evidence claim is asserted as verified when the ECPE pipeline did not run
- A four-layer contract assertion passes when a required layer is absent

**Mandatory handling:**
- Use `surfaceProjectTasks` immediately upon discovery; do not accumulate Tier 1 items to surface later
- Propose as a standalone task; never bundle with Tier 2–5 in the same proposal item
- Mark the task description with explicit criticality language ("runtime correctness bug", "fail-open gate", "trust integrity violation")
- If a Tier 1 task has been PROPOSED for more than one planning session without user acknowledgment, re-surface it at the top of the next response with a brief explanation of why it remains unaddressed

### Tier 2 — Regression Coverage for Just-Fixed Bugs

A task qualifies as Tier 2 if:
- It adds a test or integration check that would have prevented re-introduction of a specific Tier 1 bug that was fixed in the same or the immediately preceding task
- The bug is known, was real, and was fixed — not a hypothetical future defect

Tier 2 is NOT:
- Extended test coverage for a subsystem generally (that is Tier 4)
- Additional benchmark fixtures (that is Tier 4 or 5)
- Tests requested by the user for a working feature (context-dependent; apply Rule #16)

**Mandatory handling:**
- Propose Tier 2 coverage in the same planning session as its companion Tier 1 fix, or in the very next session if the fix landed in a prior session
- Do not defer without explicit user acknowledgment: tell the user "regression coverage for this fix is pending" if deferring
- Tier 2 tasks may be batched together if they cover distinct bugs from the same task

### Tier 3 — Observability / Validation Runs

Includes:
- Telemetry queries against production or staging to measure baseline pass rates
- QA harness runs to confirm a fix held under real traffic
- Governance baseline measurements (e.g., route classification pass rates, publication state distributions)
- One-time checks to confirm a production invariant holds

**Mandatory handling:**
- Batch multiple Tier 3 tasks into a single proposal rather than separate tasks when they cover the same subsystem or time window
- Cap at 1–2 Tier 3 tasks per planning session; do not crowd the queue with observation tasks
- Never propose a Tier 3 task alongside a Tier 1 task in the same session — the Tier 1 task must be acknowledged first

### Tier 4 — Infrastructure / Developer Experience

Includes:
- TypeScript strictness flags (noUncheckedIndexedAccess, exactOptionalPropertyTypes, etc.)
- Admin health panel additions or improvements
- Provider health surfacing in the UI
- Developer tooling, linting configuration, build system improvements
- General test infrastructure improvements not tied to a specific Tier 1 fix

**Mandatory handling:**
- Propose only when the Tier 1–2 PROPOSED queue for the touched subsystem is empty
- Never propose a Tier 4 task in the same session as a Tier 1 task
- Apply Rule #16 strictly: if the infrastructure improvement does not leave the system incomplete or degraded for users when absent, it does not qualify

### Tier 5 — UI / Cosmetic / Patent / Non-Runtime

Includes:
- Badge styling, nav link additions, button highlighting behavior
- Patent PDF generation or refresh
- Session list table column additions that are purely cosmetic
- Trust badge visual updates not tied to a correctness fix
- Any change that only affects visual presentation with no runtime logic change

**Mandatory handling:**
- Propose only when the user explicitly requests UI/product work, or when the active session is clearly focused on UI/product rather than runtime correctness
- Never propose Tier 5 work when there are open Tier 1–2 tasks in the queue
- Apply Rule #16: if the UI change would not leave the user without a working feature when absent, consider whether it meets the proposal bar at all

---

## Downstream Consumers

- **Planning agent** — must load this skill before every proposal
- **User** — benefits from a queue ordered by consequence severity, not discovery order
- **Implementing agents** — receive clearly prioritized task lists with critical items explicitly flagged
- **Governance manual** — `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` declares these tiers authoritative

---

## Required Search Procedure

Before classifying any task, verify:

1. **Is there an existing open Tier 1 task touching the same subsystem?** If yes, it must be surfaced before any new proposals in the session.
2. **Does the proposed task close a concrete user-facing gap?** Apply Rule #16. If no, do not propose it.
3. **Does the proposed task require runtime code changes?** If yes, it is at most Tier 4 before assessing correctness risk; it may be Tier 1 or 2 if correctness is at stake.
4. **Is this a follow-up to a just-landed fix?** If yes, classify as Tier 2 if it provides direct regression coverage, or Tier 3 if it only validates the fix held.

---

## Implementation Rules

1. **Classify before proposing.** Never call `surfaceProjectTasks` or `proposeFollowUpTasks` without first applying the five-tier table to every task being proposed.
2. **State the tier explicitly** in the task title or description when it is Tier 1 or Tier 2. Lower tiers need not be labeled.
3. **Surface Tier 1 alone.** A planning message that surfaces a Tier 1 task must not include new Tier 4–5 proposals. If there are Tier 2 tasks to accompany it, they may appear together.
4. **Re-surface rule.** Track whether a Tier 1 task has been previously surfaced. If it appears in PROPOSED without any user acknowledgment and a new planning session begins, re-surface it at the top.
5. **Do not inflate Tier 2.** Regression coverage is Tier 2 only for the bug that was literally just fixed. Coverage for adjacent untested code is Tier 4 at best.
6. **Cap Tier 3.** No more than 2 Tier 3 tasks in any single planning session. Excess Tier 3 tasks are deferred to the next session.

---

## Verification Hierarchy

1. **Classification check** — Every proposed task has a tier assigned per the five-tier table.
2. **Rule #16 check** — Every proposed task passes: "Does something break, degrade, or remain incomplete for users if this follow-up is never done?"
3. **Tier 1 isolation check** — If a Tier 1 task is in the proposal, no Tier 4–5 tasks appear alongside it.
4. **Tier 2 companion check** — If a Tier 1 fix just landed, Tier 2 coverage is proposed in the same session or explicitly deferred with user acknowledgment.
5. **Tier 3 cap check** — No more than 2 Tier 3 tasks per session.
6. **Re-surface check** — Any Tier 1 task that has been PROPOSED for more than one session without user acknowledgment is surfaced at the top of the current response.
7. **Conflict check** — No proposed task contradicts replit.md Rule #16 or Engineering Constitution Article II.
8. **Queue review** — Before proposing new work, the existing PROPOSED queue is scanned for open Tier 1 tasks in the touched subsystem.

---

## Required Documentation Updates

None — this skill governs planning behavior. No documentation outside this skill and the Governance Manual is updated when applying it. When the triage rules themselves change, update:
- This SKILL.md
- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` Task Triage Classification section
- `resonance-engineering-os/06_SKILLS_LIBRARY_INDEX.md` skill row

---

## Common Wrong Fixes

❌ **Proposing Tier 4–5 tasks in the same session as a Tier 1 discovery**
The moment a Tier 1 task is identified, it consumes the session. Adding TypeScript strictness flags or badge polish in the same session fragments the user's attention and signals that the critical issue is one item in a list rather than the priority.

❌ **Classifying a fail-open gate as Tier 4 because "the code still runs"**
A fail-open gate is a Tier 1 trust integrity violation. That the session completes does not mean the guarantee holds. Any gate that passes on error when it should block on error is Tier 1.

❌ **Creating one Tier 3 task per telemetry query**
Tier 3 observability tasks must be batched. One task querying five related metrics is correct; five separate tasks querying one metric each flood the queue.

❌ **Deferring Tier 2 regression coverage without telling the user**
Silently deferring Tier 2 leaves an open re-introduction window. If coverage is being deferred, state it explicitly: "regression coverage for this fix is being deferred — the bug could reappear without it."

❌ **Applying the re-surface rule only once**
The re-surface rule applies on every subsequent planning session until the user explicitly acknowledges the Tier 1 task (accepts, defers, or closes it). One re-surface is not sufficient.

❌ **Using Rule #16's bar only for Tier 5**
Rule #16 applies at every tier. A Tier 3 validation run that would never be acted on regardless of outcome does not clear the bar. Ask at each tier: "does the user need this result to make a decision?"

---

## Forbidden Shortcuts

- Do not propose tasks without applying the five-tier classification table
- Do not propose Tier 4–5 tasks when a Tier 1 task is being surfaced
- Do not label every task as Tier 1 to force urgency — the tier definition is specific and bounded
- Do not skip the Rule #16 bar for any tier
- Do not defer Tier 2 coverage without explicitly stating the deferral and its consequence

---

## Completion Checklist

- [ ] Five-tier classification table applied to every task being proposed
- [ ] Each task passes Rule #16 bar
- [ ] Tier 1 isolation checked: no Tier 4–5 alongside Tier 1
- [ ] Tier 2 companion status documented
- [ ] Tier 3 cap verified (≤2 per session)
- [ ] Re-surface check run against existing PROPOSED queue
- [ ] No contradiction with replit.md Rule #16 or Engineering Constitution

---

## Completion Report Requirements

Not applicable — this skill produces planning decisions, not code changes. No completion report is required for applying it. If this skill file itself is modified, record the change in the task completion report under "Governance Documents Updated."
