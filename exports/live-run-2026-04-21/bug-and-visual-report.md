# Bug & Visual Issue Report — Live Run 2026-04-21

Source: real-user end-to-end run of RUN-10266 (engine GPT-5) using the prompt in
`run-result.md`. Findings are tagged by severity:

- **[BLOCKER]** — user cannot complete the core job-to-be-done.
- **[HIGH]** — significant functional or comprehension gap.
- **[MED]** — degrades trust or polish; not blocking.
- **[LOW]** — cosmetic / nit.

Files most likely to be touched are listed under each item.

---

## A. Functional / Behavioral Bugs

### A1. [BLOCKER] Protocol hardlocked at step 0 / 3 with integrity 0 % and gave the user nothing actionable
**Symptom.** The run terminated with `status=hardlocked`, `failure_reason="Session
hardlocked: integrity violation"` after only ~54 s, before the deep-analysis
pipeline ran (`0/2` sub-steps). The user saw `OUTPUT WITHHELD` and `Integrity: 0%`
with no explanation of *what* failed, *why* it failed, or *what to do next*.
**Why it matters.** This is the headline failure: a paying-grade governance
product should never present a 0 % integrity hardlock without (a) telling the
user what tripped, (b) telling them whether they did anything wrong, and (c)
giving them a recovery path. Right now the only options are *"Run another
analysis"* and *"Leave Feedback"*.
**Where to look.**
- `server/routes.ts` (delivery / finalization gate where `hardlocked` is set)
- `server/storage.ts` (`failure_reason` write site)
- `client/src/components/home/comparison-panels.tsx` around line 1067 (result
  view; this is where a structured failure callout should render)

### A2. [HIGH] No export controls in the hardlocked state — user cannot save a record of the failure
The PDF / text export buttons (`button-export-full-report-pdf`,
`button-export-report`) are not rendered when the run hardlocks. Even on a failed
run the user should be able to download a structured incident receipt (run id,
verify id, timestamp, prompt, hardlock reason) — both for their own audit trail
and to send to support.
**Where to look.**
- `client/src/components/home/comparison-panels.tsx` (gating logic that hides
  export buttons when `output_status === 'hardlocked'`)
- `client/src/lib/exportFullRunPdf.ts` / `client/src/lib/buildFullRunReport.ts`
  (need a "minimal incident report" code path)

### A3. [HIGH] Inconsistent in-progress state shown alongside the terminal failure state
After the run was already hardlocked, the *Deep Analysis* panel still read
**"Initializing analysis · 0/2 · 54s elapsed · Deep analysis in progress"** — at
the same time the global banner said `BREACH / SYSTEM BLOCKED / Protocol review
did not complete`. The two states contradict each other. A first-time user is
left wondering whether the run is still going, paused, or finished.
**Where to look.**
- `client/src/components/home/comparison-panels.tsx` (Deep Analysis panel
  state-machine — must subscribe to terminal `hardlocked` and render an
  explicit "Stopped" state, not "Initializing…").

### A4. [HIGH] No structured "what tripped the integrity gate" surfaced to the user
The DB has `failure_reason="Session hardlocked: integrity violation"` but the UI
never shows *which* check failed (e.g. enforcement coverage, adversarial
finding, spine integrity, epistemic grounding). Server-side these reasons are
already computed (see existing `[FINALIZATION-GATE]` logs that enumerate
`enforcement_coverage_ratio`, `adversarial_failure_unrepaired`,
`spine_integrity_failed`, `epistemic_grounding_failed`, etc.). Surface a
human-readable summary on the result panel so users understand *what* the
governance system actually did for them.
**Where to look.**
- `server/routes.ts` finalization-gate block — promote the structured reasons
  into a stable `failureReasonCodes: string[]` on the session record.
- `client/src/components/home/comparison-panels.tsx` — render those codes with
  short plain-English captions.

### A5. [MED] Confidence score is not displayed anywhere on the result view
The user's prompt explicitly asked for "How confident you are in this
recommendation." The result panel shows an `Integrity: 0%` chip but no
confidence/trust score callout, even when the run does deliver. Add a stable
confidence callout next to the integrity chip.

### A6. [MED] Status header reads `STEP 0 OF 1` *and* `STEP 0/3` simultaneously
Two different step counters appear in the same header (`STEP 0 OF 1` from the
Observe section, and `| STEP 0/3 |` from the system bar). Pick one and make it
consistent across both surfaces, or label them so the user understands what
each counter measures (e.g. "Phase 0 of 1 (Observe)" vs "Sub-step 0/3").

---

## B. Visual / UX Issues

### B1. [MED] Result view is dominated by failure chrome rather than answer
On a successful run the user wants the *answer* to be the dominant element. On
this hardlocked run the answer area is replaced by stacked status chips
(`LOCKED`, `Initializing analysis`, `RESONANCE validates…`, `Enforced`,
`Finalizing…`, `OUTPUT WITHHELD`, `Integrity: 0%`, plus the patent-pending
notice). Rework the failure layout into a single clear "Run blocked" card with:
- one-line reason,
- expandable details,
- recovery actions (retry, contact support, download incident receipt).

### B2. [LOW] Landing page feels visually busy on first load
Top and left navigation are dense; a lot of branding and system chrome competes
with the input area for attention. First-time users would benefit from a
cleaner "just put your prompt here" focus on `/?mode=analyze`.
**Where to look.** `client/src/pages/public/home.tsx`, top nav components.

### B3. [LOW] Footer / legal text is hard to read against the dark background
Small light-grey text on dark-grey background fails informal contrast checks in
the footer / legal area.
**Where to look.** `client/src/index.css` color tokens for muted text;
footer/legal components.

### B4. [LOW] In-progress engine panel is visually busy
The phases panel takes up a lot of vertical space and contains many small status
indicators. No flicker or overlap was observed, but the panel is denser than it
needs to be — consider collapsing the phase list behind a "Show details"
disclosure once the run is past the first phase.

### B5. [LOW] Repeated "locked / initializing / withheld" messaging in the result panel
On the failure state the same idea is repeated three or four times in slightly
different wording, which reads as confusing rather than reassuring. Rewrite as
one clear sentence.

---

## C. Things that worked well (not bugs — just for record)

- Invite-gate redemption via the test code worked on the first attempt.
- The prompt textarea (`input-subject`) accepted the full multi-line prompt
  without clipping or counter weirdness; submit (`button-run-protocol`)
  enabled correctly.
- Progress indicator (`text-session-eta`) and engine overlay communicated
  status clearly during the run.
- No browser console errors materially surfaced during the run.
- No layout overflow, off-screen clipping, or major contrast failures in the
  primary result area.

---

## D. Suggested priority order for fixes

1. **A1** — explain hardlocks to users; never present `OUTPUT WITHHELD /
   Integrity 0%` without a reason and a next step.
2. **A2** — let users download an incident receipt for failed runs.
3. **A3** — kill the contradictory "Initializing…" panel on terminal states.
4. **A4** — surface structured failure-reason codes from the finalization gate.
5. **B1** — redesign the failure layout into a single clear card.
6. **A5 / A6** — confidence callout + step-counter consistency.
7. **B2 – B5** — visual polish.
