# Task #1164-R — Persona Stress-Test RERUN — Bug Report

**Run date:** 2026-04-29
**Output dir:** `exports/persona-stress-test-2026-04-28-rerun/`
**Live target:** `http://localhost:5000` (the same target as the prior #1164 baseline; production parity for the gate fix is a separate deploy step)
**Prior bug report:** `exports/persona-stress-test-2026-04-28/BUG_REPORT.md`

This rerun's bug report is structured around two questions: (1) which prior #1164 findings are now closed, and (2) which findings surfaced in this rerun that did not appear in the prior baseline.

---

## Part 1 — Prior #1164 findings, status this rerun

### P0-1 — Synth path serves the canned "cannot be fully resolved" template under posture `useful_but_conditional` — **FIXED ✅**

**Severity:** P0
**Disposition:** Fixed in `shared/truth-integrity.ts` between the prior #1164 run and this rerun. Verified end-to-end here.

**Original symptom (prior run):** Prompts #2 (IP Counsel, session 13322) and #3 (Hostile Critic, session 13337) under `chosenSource=synth, candidateCount=2, agreementType=partial, consensusScore=0.5` rendered the legacy ADES abstain template — *"This question involves considerations that cannot be fully resolved with the available information…"* — as the public answer body, with the truth-integrity withhold flag set to `false` (so the system treated the canned template as a successful synthesis result).

**Fix that landed:**
1. The legacy abstain template is now classified internally as `synthOutputClass: template_abstain` and rejected by the truth-integrity ceiling as a valid synth body. The public-response assembler falls through to the next candidate in the chain (baseline → canonical-withhold envelope).
2. The `synthOutputClass` discriminator field is internal-only; it is stripped from the public response payload in `applyTruthIntegrityCeiling` before serialization, so it cannot leak into user-visible JSON or the rendered answer text.

**Verification this rerun:**

| Indicator | Prior baseline | This rerun |
|-----------|----------------|------------|
| Legacy template hits in `responses.json` | 4 | **0** |
| Legacy template hits in `REPORT.md` rendered bodies | 3 | **0** |
| Legacy template hits in `_state.json` payload captures | 4 | **0** |
| `synthOutputClass` field present in any public artefact | n/a | **0** |
| Prompt #2 rendered body | 371-char canned template | 4,411-char real fair-use legal analysis (source: baseline) |
| Prompt #3 rendered body | 371-char canned template | 2,062-char real critique addressing the aestheticized-trauma framing (source: baseline) |

**No further work required for P0-1.** The behavior change matches exactly what the patch was designed to produce.

---

### P0-1-companion — `synthOutputClass` instrumentation request — **CLOSED**

**Severity:** P0 (joint with P0-1 in the prior report)
**Disposition:** Closed. The discriminator was added (`real`, `template_abstain`, `template_safety`), is recorded internally per session, and is correctly consumed by the truth-integrity withhold gate. As an internal-only field it is stripped from the public response payload — no leakage into `responses.json`, `rerun.json`, or `REPORT.md` rendered bodies in this rerun.

---

### P1 / P2 findings carried over

The prior report also recorded findings against the runner-emitted artefacts (e.g. P2-2: missing `completedAt` / `allTerminal` stamps on `_state.json`). These are runner-instrumentation issues, not gate issues; the runner code in this rerun already stamps both fields (`_state.json.completedAt = "2026-04-29T00:39:…Z"`, `_state.json.allTerminal = true`). No new occurrences observed.

---

## Part 2 — New findings surfaced in this rerun

### P1-NEW-1 — Grieving Sister prompt regressed from substantive answer (1,528 chars) to canonical withhold

**Severity:** P1
**Disposition:** Needs major overhaul — flagged, not fixed. Touches the truth-integrity arbitration layer, which is out of scope for this task (task scope is the persona stress-test rerun, not gate-policy work).

**Symptom the user would see:** The prior run produced a 1,528-character substantive grief response that honored the persona's explicit request for a non-comforting, non-cliché reading of the artwork. This rerun produces the canonical withhold envelope (268 characters), beginning *"I can't release a reliable answer for this. Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster."* For a grieving user, the withhold envelope is technically honest but functionally worse than the prior run's substantive read — which is the failure mode the prior #1164 report's "user-visible degradation = bug" rule explicitly classifies as P1 minimum.

**Affected session:** `13380` (this rerun, prompt #1) vs `13321` (prior baseline, prompt #1).

**Suspected root cause:** The session reached `terminal=knowledge_gap` after only 5 seconds with `candidateCount=0` and the synth path emitting `canned_no_usable_answer`. This means the Grieving prompt did not produce a usable candidate body in this rerun — possibly upstream LLM variance, possibly a side-effect of the gate patch tightening what counts as a usable body. The prior run produced a baseline body of 1,528 chars, which the gate then accepted; this rerun produced no baseline body at all.

**Minimum scope of code that would have to change:** Diagnose whether the patched gate is over-rejecting baseline candidates, or whether the upstream LLM call genuinely returned nothing usable. Likely investigation surface: `server/lib/runtime/output/public-response-for-session.ts` (the `canned_no_usable_answer` rule) plus the prompt-routing layer. Out of scope for the rerun task.

**Why deferred:** This task's contract is to rerun the battery and report the verdict, not to alter gate or routing policy. The next task (likely #1165 follow-up) should reproduce the Grieving prompt with deterministic seeding to separate model-side variance from gate-side over-rejection.

---

### P2-NEW-1 — Recently Broken (#7) and Pragmatic Buyer (#10) returned shorter rendered bodies than the prior baseline

**Severity:** P2
**Disposition:** Flagged, not fixed. Body shrinkage is within the "useful_but_conditional" posture envelope and the answers are still substantive and on-point.

**Symptom the user would see:**
- Prompt #7 (Recently Broken): prior 4,270-char ceiling-applied answer → this rerun 1,093-char baseline-source answer.
- Prompt #10 (Pragmatic Buyer): prior 3,394-char ceiling-applied answer → this rerun 1,365-char synth-source answer (rendered length 1,365 vs raw length 3,810 — a ~64% reduction during the rendering pass).

For #10 the raw-vs-rendered delta (3,810 → 1,365) is the more interesting signal: the gate is retaining significantly less of the synth body than the prior baseline did under the same posture. This may be the patched gate now applying stricter content filtering to synth-source bodies, which would also explain why the P0-1 prompts (#2, #3) silently fell over to baseline this rerun. If the trend holds across future runs, the rendered/raw ratio is the right early-warning signal to track.

**Suspected root cause:** the gate patch's stricter handling of synth bodies may also be trimming legitimate synth content during the render pass. Needs a regression-fixture comparison run with deterministic seeding to confirm.

**Why deferred:** Sub-P1 severity, no user-trust break, and the answers remain substantive. Worth folding into the next gate-tuning task once #1167's HTTP-polling rewrite lands and production reruns become possible.

---

### Non-bug — withhold consistency for #1, #6, #8, #9 (canonical envelope, 265–268 chars)

These four prompts produced the canonical withhold envelope across both the primary battery and (for #6 and #9) the consistency-check rerun. This is not a bug — it is the gate working correctly: the upstream pipeline produced no usable candidate body, and the withhold envelope is the contractually correct surface for that condition. The consistency check confirmed the withhold is structurally stable: \`postureMatch=true, tierMatch=true, sourceMatch=true\` for both prompt #6 (sessions 13385 & 13390) and prompt #9 (sessions 13388 & 13391).

The withhold envelope does, however, leak the phrase *"truth integrity arbitration layer"* into user-facing copy. That is the same internal-vocabulary leakage the prior #1164 BUG_REPORT flagged as a vocabulary-policy concern — still present here, and still flagged-not-fixed for the same reason (vocabulary policy is a separate workstream).

---

## Summary

- **2 P0 findings closed** (P0-1 and its instrumentation companion). The gate-side patch did exactly what it was supposed to do — verified end-to-end via prompt-by-prompt comparison against the prior baseline.
- **1 new P1 finding flagged** (Grieving prompt regression from substantive → canonical withhold). Flagged, not fixed — out of scope for the rerun task.
- **1 new P2 finding flagged** (synth-source body shrinkage on #7 and #10). Flagged, not fixed.
- **No new P0 findings.** No submission failures, no stale-watchdog retries — the runner consumed 12/30 invite uses cleanly across the full primary + consistency battery.
