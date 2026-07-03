---
name: Compositional routing is a redesign, not a surgical refactor
description: Why restoring multi-domain reasoning in RESONANCE requires shadow-mode + redesign, not phase-activation tweaks; includes the full recoverable-vs-lost record of the original spike
---

# Exclusive routing is end-to-end; compositional reasoning is a redesign

RESONANCE has **no multi-label activation anywhere**. Every classifier emits exactly
one label (regex `classifyRouteFamily`, regex `classifyDomainRoute`, `classifyRouteFamilyWithLLM`),
the winner is sealed into a single immutable `lockedRouteFamily`, and three stages
hard-block other families' phases (governor detect, governor adapt, dispatch).

**Why a surgical "just stop hard-blocking phases" refactor is wrong:**
- `phase_15` and `phase_15b` both write the same shared keys (`decision.execution`,
  `decision.governing`) — running both = conflicting terminal-state writes.
- Each family has a *different* `requiredOutputContract` + `qualityGateProfile`; there
  is no compositional contract, and the synthesizer dispatches to exactly one builder.
  Quality gates are route-global.
- Contamination is **certification-coupled**: cross-family phase markers (Referee R4)
  force withhold; non-decision-advisory contamination forces certified→degraded. Every
  compositional session would degrade/withhold unless contamination is re-homed to
  synthesis/validation time.
- PAR delivery gates are route-global (keyed on `lockedRouteFamily===PAR`), not
  layer-local — they would mis-fire if PAR became one active layer.

**Why suppression magnitude is unmeasurable today:** offline classification of the 15
competitive fixtures shows all are below the LLM threshold, 5/15 fall back to PAR, the
domain classifier abstains on 7/15, and only ~2/15 surface a (weak) hard-blocked
secondary domain. The instrument that picks the route cannot surface the secondary
layers needed to measure suppression. Dominant measurable failure is **misroute**, not
suppression; synthesis flattening is second.

**Decision (carry forward):** restoring compositional reasoning = SHADOW-MODE
instrumentation FIRST (reuse existing per-family scores, log would-be-activated layers,
no behavior change), THEN routing-model redesign. Do **not** validate a compositional
fix with the same exclusive benchmark instrument that caused the drift — ethics
`contaminationSeverity: "critical"` implies the rubric rewards single-domain focus, so
compositional outputs are non-comparable to historical single-route baselines.

**Why:** Task #2205 spike, gated by a 9-condition guardrail; 6 conditions fail on the
current code, so a surgical refactor is prohibited.

---

## Full recoverability record (Task #2253 reconstruction, 2026-07-03)

Task #2205's actual report (`.local/reports/compositional-routing-spike.md`) was a
gitignored deliverable and no longer exists on disk or in git history. Everything below
is reconstructed strictly from two surviving sources — the completion commit message
(`9e887c65`, "Task #2205: Compositional Routing Architecture Spike (read-only)") and this
memory file's own prior content — with no fabrication of detail beyond what those two
sources state or what follows by direct arithmetic from them.

**What the original task required (17 deliverables, from `.local/tasks/compositional-routing-spike.md`):**
1. Document the exclusive-routing chain with file/line citations.
2. Full phase inventory tagged coexist-safe / coexist-with-care / conflicting.
3. Classify every hard-exclusion by reason (correctness vs. benchmark-era over-constraint).
4. Audit every singular-route assumption site.
5. Locate the synthesis/merge point.
6. Assess performance/cost of capability-based activation.
7. Produce verdict and recommendation.
8. Output contract and quality-gate compatibility audit.
9. Contamination-to-certification coupling audit.
10. Relevance/activation gate design fork (4 strategies compared).
11. Budget-governor and rate-limit impact audit.
12. Compositional synthesis quality-risk audit.
13. Interaction with PAR delivery work.
14. Benchmark comparability and regression-fingerprint impact.
15. Classifier surface reconciliation (all classifier-like components, not just the two primary ones).
16. Shadow-mode recommendation.
17. Surgical Verdict Guardrail — a 9-condition gate; "surgical refactor" may only be
    recommended if all 9 pass.

**What is recoverable (confirmed, not inferred) — the commit message states directly:**
- Overall verdict: **shadow-mode instrumentation first, then routing-model redesign; not
  a surgical refactor** (guardrail prohibits it).
- All 17 deliverables plus four-way attribution (a–d) plus the offline empirical
  suppression measurement plus the Behavior Preservation Proof were reportedly completed
  and included in the (now-lost) report.
- Exclusive-routing chain (deliverable 1) finding: 2 regex argmax classifiers + 1 LLM
  single-label classifier → immutable one-shot lock → 3-stage hard-block (governor
  detect, governor adapt, dispatch). No multi-label activation exists anywhere.
- Offline fixture measurement (supports deliverables 1 and the primary hypothesis test):
  all 15 competitive fixtures scored below the 0.65 LLM threshold; 5/15 fell back to
  PAR; the domain classifier abstained on 7/15; only ~2/15 showed a detectable
  hard-blocked secondary domain.
- Four-way attribution conclusion (deliverable 7, the primary diagnostic question):
  suppression magnitude is low/unmeasurable on the current instrument; the dominant
  measurable cause is **(b) misroute**, then **(d) synthesis flattening**; **(c)
  capability gap** is unmeasured and would require live runs to assess.
- Surgical Verdict Guardrail (deliverable 17) result: **6 of 9 conditions FAIL**, named
  explicitly as: conflicting `phase_15`/`phase_15b` terminal writes (condition 1);
  per-family output contracts with no compositional contract (condition 2); route-global
  quality gates (condition 3); contamination certification-coupled (condition 4); no
  compositional merge layer (condition 6); 8 classifiers with no multi-label
  reconciliation (condition 9).
- Guardrail compliance: `git diff --name-only main...HEAD` and `git diff --stat
  main...HEAD` were both empty against source; `npx tsc --noEmit` exited 0. No
  source/test/config file was touched — confirmed by the same emptiness now
  independently re-verified (see Task #2252's investigation).

**Inferred, not directly sourced (stated here explicitly as inference, per the "do not
fabricate" instruction):** by elimination, since 6 of the 9 guardrail conditions are
named as failing and the total is 9, the *remaining 3* — condition 5 (budget-governor
stays bounded/rate-limit-safe), condition 7 (PAR fixes have a layer-local adaptation
path), and condition 8 (benchmark comparability risks are documented) — were not named
as failures. This is an arithmetic inference from the commit message, **not a confirmed
finding**; the original report may have hedged or partially-passed these three, and that
nuance is lost.

**Not recoverable at all (the underlying supporting detail behind the conclusions
above is gone; only the conclusions survived):**
- The full phase inventory (deliverable 2) — no per-phase coexist-safe /
  coexist-with-care / conflicting table survives beyond the single `phase_15`/`phase_15b`
  example cited above.
- Exact file/line citations for the exclusive-routing chain (deliverable 1).
- The per-fixture breakdown (which of the 15 fixtures fell into which bucket, and which
  ~2 showed a hard-blocked secondary domain).
- The full output-contract inventory across all route families (deliverable 8) beyond
  "no compositional contract exists, synthesizer dispatches to exactly one builder."
- The 4-strategy relevance/activation gate comparison (deliverable 10) — no detail
  survives on regex-multi-label vs. LLM-objective-extraction vs. hybrid vs.
  static-capability-activation beyond the shadow-mode recommendation itself.
- Detailed budget/rate-limit audit numbers (deliverable 11) beyond the pass/fail
  inference above.
- The classifier surface reconciliation table (deliverable 15) beyond the count "8
  classifiers, no multi-label reconciliation."
- The PAR-gate-by-gate reconciliation (deliverable 13) beyond "PAR delivery gates are
  route-global, not layer-local, and would mis-fire if PAR became one active layer."
- The full benchmark-comparability statement (deliverable 14) beyond the single
  non-comparability caveat about `contaminationSeverity: "critical"` rewarding
  single-domain focus.
- The shadow-mode implementation plan detail (deliverable 16) beyond "reuse existing
  per-family scores, log would-be-activated layers, no behavior change."

**Net assessment:** the spike's top-level verdict, its primary attribution conclusion,
and the guardrail pass/fail outcome are durably preserved and safe to build on. The
evidentiary detail beneath those conclusions (full citations, per-phase and per-fixture
tables, the four rejected/compared design alternatives) is permanently lost and would
need to be re-derived if a future task needs that granularity — it should not be assumed
to still exist anywhere.

## Provenance of the "core design constraint" (confirmed recovered, 2026-07-03)

During a later clarification, the user recalled giving an instruction along the lines of
"make sure capability isn't toggled off by default — every run should be treated the same
until the prompt itself gives a reason to skip something." This is **not lost** — it is
the pre-task-authoring instruction, still present verbatim on disk in
`attached_assets/Pasted-I-think-your-concern-is-actually-deeper-than-multiple-f_1782692694694.txt`
(part of session `5fe06e70`, the task-authoring session, before #2205 was created or
executed):

> "The runtime should only skip a route when it can explicitly justify why that route is
> not relevant to any objective extracted from the prompt... I would not ask Replit to
> 'always run every pipeline'... Instead: 1. Detect all materially relevant reasoning
> domains in the prompt. 2. Execute each relevant domain exactly once. 3. Merge the
> results through a synthesis layer..."

This was carried directly into `.local/tasks/compositional-routing-spike.md`'s "Core
design constraint" (required to be quoted verbatim in the report): identify all
materially relevant layers, activate only what applies (not blind run-everything), don't
suppress before synthesis, and treat route classification as metadata, not execution
authority. It is the design constraint the spike's Surgical Verdict Guardrail (17) tested
against — and found the current codebase cannot honor it without a redesign (6 of 9
conditions fail).

This is distinct from the separate mid-task "broaden scope to cover every instance of
capability declared universal but only partially applied" instruction investigated under
Task #2252, which remains genuinely unrecoverable (no matching text in any of the 18
locally stored session transcripts, and no git history for the task file). The two should
not be conflated: the pre-task design constraint above is fully recovered; the mid-task
scope-broadening instruction is not.
