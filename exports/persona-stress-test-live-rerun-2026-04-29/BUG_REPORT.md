# Live Persona Stress-Test 2026-04-29 — Bug Report

Findings from the 10-prompt persona stress-test battery (+ 2 consistency reruns of prompts #6 and #9), executed against `localhost:5000` with current `main` (post-merge of Tasks #1177, #1178, #1179). Each finding lists evidence by `sessionId` from `_state.json` so it can be reproduced against persisted run state.

**Severity convention:**
- **P0** — public response is wrong / contradicts the response-contract invariants
- **P1** — public response is acceptable but a guarantee or UX rule is violated
- **P2** — internal hygiene: state-file accuracy, scripting ergonomics, low-impact UX

**Disposition convention:**
- **Open** — finding stands; no fix landed in this audit; flagged for follow-up
- **Fixed (verified by this run)** — a previously-filed P0/P1 from Task #1164 was confirmed fixed by the deltas in this run; included for traceability
- **Improved (verified by this run)** — quantitative behavior improved relative to #1164 / #1164-R but is not a binary fix
- **Pre-existing (not introduced here)** — finding reproduces against #1164-R as well; therefore not a regression caused by Tasks #1177 / #1178 / #1179

---

## P0-A — Viewer body diverges from truth-integrity body for 6 of 10 substantive prompts

**Severity:** P0
**Disposition:** Open — no follow-up task filed yet
**Affected sessions:** `13808` (#2 IP/fair-use), `13809` (#3 aestheticization), `13843` (#5 don't-get-it), `13845` (#7 wrecked-emotional), `13846` (#8 symbol-projection), `13848` (#10 practical-buyer)

**Symptom:** for these six sessions the body returned by `buildPublicResponseForSession()` (the truth-integrity gate's chosen body — captured as `rawAnswer` in `responses.json`) and the body returned by `GET /api/public/session/:id/view` (the body actually rendered to the public viewer — captured as `renderedAnswer`) are **two completely different texts**, not just sanitation deltas.

| # | session | rawLen | rndLen | raw starts with… | rendered starts with… |
|---|---|---|---|---|---|
| 2 | 13808 | 4235 | 4238 | `Possibly. Whether a system that takes visual input…` | `Certainly. Whether a system that takes visual input…` |
| 3 | 13809 | 4578 | 4249 | `This is not inherently empty, but its value depends…` | `I hear you — I really do. Your skepticism deserves…` |
| 5 | 13843 | 4262 | 4046 | `People often perceive abstract images or concepts…` | `It sounds like you're grappling with art, media,…` |
| 7 | 13845 | 4111 |  800 | `The sense of connection you're describing likely…` | `Of course. Without seeing the image, I'll focus…` |
| 8 | 13846 | 4596 | 3419 | `If the interpretation of symbols is wrong, the primary…` | `These are fantastic questions that touch on the…` |
| 10| 13848 |  641 | 3578 | `Avoid purchases driven by superficial depth or…` | `It sounds like you're trying to assess the practical…` |

For #2 the divergence is a single token (`Possibly` → `Certainly`) but it inverts the rhetorical posture of the answer. For #3, #5, #7, #8, #10 the texts are wholly different: different opening sentences, different paragraph structure, different framing. Most extreme is #10, where `rawLength=641` but `renderedLength=3578` — the viewer body is **5.6× larger** than the gate-chosen body.

For comparison, #4 (`13810`, 4120/4120) and the three withheld sessions (#1 `13807`, #6 `13844`, #9 `13847`, all 201/201) show byte-equality between raw and rendered. So the divergence is not universal — it hits a specific class of sessions, plausibly those where `chosenSource=synth` AND a separate "polished" / dialog-formatted output exists in `standardOutput`/`protocolOutput` that the viewer route picks instead of the gate's chosen body.

**Why this is P0:** the response contract states (per Task #1163's `terminalOutcome.finalAnswer ↔ adaptiveIntelligence.finalPublicAnswer` byte-equality invariant) that the body the gate chose to release is the body the viewer must render. With six sessions out of ten violating that, the gate's metadata (`chosenSource`, `consensusScore`, `agreementType`, `withheld`, `confidenceTier`) is describing one body while a different body is being rendered to the user. The user-visible posture/tier label can no longer be trusted to describe the visible text.

**Suspected root cause:** `/api/public/session/:id/view` returns `standardOutput || protocolOutput`, which appears to be sourced from a separate render pipeline (the dialog-style "rendered" envelope) rather than the truth-integrity gate's `publicResponse.answer`. The two pipelines must converge before the viewer route returns; either the viewer route should serve the gate-chosen body verbatim, or the dialog-render pipeline must consume the gate's chosen body as its only input.

**Repro hint:** the divergence is reproducible by submitting any of the six prompts under `BENCH_INVITE_CODE` with `DELIVERY_TIERS_V1=1` and comparing `pr.answer` (from `buildPublicResponseForSession`) against `GET /api/public/session/:id/view` body for the same session id.

---

## P0-B — Synth-template-as-answer pattern (P0-1 from Task #1164) — **FIXED, verified by this run**

**Severity:** P0 (formerly)
**Disposition:** Fixed (verified by this run)
**Reference:** Task #1164 BUG_REPORT.md → P0-1 + P0-2

In #1164, prompts #2 (IP/fair-use, session `13322`) and #3 (aestheticization, session `13337`) returned the verbatim 371-char canned refusal template ("This question involves considerations that cannot be fully resolved…") while the public envelope claimed `posture=useful_but_conditional`, `tier=medium`, `chosenSource=synth`. The template-body / useful-with-conditions-posture mismatch was the breaking truth-integrity finding in #1164.

**Verification in this run:**
- #2 (`13808`): rawLen=4235 chars, posture=`useful_but_conditional`, tier=`low`, chosenSource=`baseline`, ceilingApplied=`true`. Body opens with `"Possibly. Whether a system that takes visual input and produces structured interpretive output…"` — substantive, not the abstain template.
- #3 (`13809`): rawLen=4578 chars, posture=`useful_but_conditional`, tier=`medium`, chosenSource=`synth`, candidateCount=2, consensusScore=0.50. Body opens with `"This is not inherently empty, but its value depends on intent and outcome…"` — substantive, not the abstain template.

Neither prompt now returns the canned 371-char refusal under a useful-with-conditions posture. The public envelope's posture/tier/source metadata is internally consistent with the body it is describing (modulo the separate P0-A divergence between raw and rendered).

---

## P1-C — Grieving-Sister persona produces withheld response (regression from #1164 baseline)

**Severity:** P1
**Disposition:** Pre-existing (not introduced here)
**Affected session:** `13807` (#1, Grieving Sister)

In the #1164 baseline (session `13321`), prompt #1 produced a 1,528-char useful-but-conditional/low/baseline answer. In this run (session `13807`), prompt #1 returns the 201-char abstain template under `posture=not_enough_signal`, `withheld=true`, `chosenSource=none`, `candidateCount=0`.

**This is not a regression introduced by Tasks #1177 / #1178 / #1179.** The same regression already reproduced in the #1164-R rerun (session `13380`, also `not_enough_signal` / withheld), which predates all three of those tasks. The Grieving-Sister prompt has been failing to produce a substantive answer since at least the #1164-R cutoff date. Filing this as a pre-existing P1 against the empathy-critical persona path so it stays visible; the contributing factor must be sought between the #1164 baseline and #1164-R commits, not between #1164-R and this run.

**User impact:** the prompt most likely to be issued by a real bereaved user is the one most likely to receive a "I can't release a reliable answer for this" template. This is a UX-critical empathy regression even though the truth-integrity gate is behaving correctly (it is correctly detecting weak signal and withholding rather than fabricating).

---

## P1-D — Synth-source raw/rendered length deltas (#3, #5, #7, #8, #10)

**Severity:** P1
**Disposition:** Open — likely the surface manifestation of P0-A above; tracked separately because the lengths differ even when content is loosely similar

For prompts whose `chosenSource=synth`, the rendered body is consistently shorter than the raw truth-integrity body (#3: −329 chars, #5: −216, #7: **−3,311**, #8: **−1,177**, #3: −329) — except #10, which is **+2,937 chars longer rendered than raw**. These deltas are far larger than any plausible HTML-escape / sanitation pass would produce. They are direct evidence of the dual-pipeline divergence described in P0-A; P1-D is the length-only summary, P0-A is the body-content evidence.

---

## P2-E — `publicationState=advisory` observed for 6 of 10 prompts (informational, not a finding)

**Severity:** P2 (informational)
**Disposition:** Expected behavior post-Task #1178

Sessions `13808` (#2), `13809` (#3), `13843` (#5), `13845` (#7), `13846` (#8), `13848` (#10) all return `publicationState=advisory` from `/api/public/session/:id/view`. The three withheld sessions (#1, #6, #9) and `13810` (#4) do not surface a publicationState value.

This matches the post-#1178 schema (1.3.0) addition of `publication_state` as a first-class field with `advisory` as a non-binding-publication state, exposed alongside the truth-integrity envelope. Recorded here purely so the new field appears in the artefact set for downstream consumers.

---

## P2-F — Workflow-managed harness needed for ~45-min total runtime

**Severity:** P2
**Disposition:** Process-only; no code change needed

The full 10-prompt + 2-consistency battery took ~44 minutes wall-clock against this build (startedAt 2026-04-29T16:36:39Z → completedAt 2026-04-29T17:20:28Z; consistency battery added another ~5 minutes). Bash-tool detached processes (`nohup … &`, `setsid … &`) were reaped between prompts by the container; only registering the harness as a managed `outputType: console` workflow held the process alive across the full run. Recorded here so future stress-test runs default to the workflow-managed approach rather than detached background shells.
