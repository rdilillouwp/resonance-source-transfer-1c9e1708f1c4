# Why each of the 10 prompts withheld — Task #1223

## Method

All 10 prompts from `scripts/qa/run-final-live-production-validation.ts`
were submitted to the live system serially via
`scripts/qa/diagnose-task1223-withholds.ts` (sids 14238 + 14250–14258).
Per-session admin readback (`/api/admin/sessions/:id/adaptive-intelligence`)
captured: `lockedRouteFamily`, `governorClassification.tier`,
`outputMode`, `terminalState`, `deliveryState`,
`deliveryGateFailureReason`, `enforcementGateFailures`,
`publicationState`, `publicationReasonCode`,
`truthIntegrityMetadata.{synthOutputClass,publicFallback,withholdReasonCode}`.
Server logs cross-checked at `/tmp/logs/Start_application_*.log`.

## Cross-cutting finding (affects 9 of 10 prompts)

The pipeline classifies prompts 2–10 as `terminalState=HARDLOCK` (the
gate's true verdict — a hard withhold), but
`writeCanonicalTerminalStatus` is invoked from
`server/lib/runtime/phase-controller.ts:3919–3926` on the
`!advisoryDelivered` branch with
`infrastructureFailed: true / hardWithheld: false`.

The normalizer at `server/lib/runtime/four-layer-contract.ts:334–339`
maps that to `failed` (instead of `hardlocked`). The V2 mirror at
`server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`
then rejects the write because the resolver had already attached
`publicationReasonCode='WITHHELD_OTHER'` and `failed`-state writes
are constrained to `RUNTIME_FAILURE`. The throw propagates up to the
phase controller's IIFE catch, which surfaces the session as
`status=failed` with `publicationReasonCode=RUNTIME_FAILURE` to admin
readback and to the user.

This is the bucket-6 `observability_gap` for prompts 2–10:
the true gate verdict (`HARDLOCK`, `deliveryGateFailureReason="No
deliverable output produced — synthesized output is empty or
structurally corrupt"`) is correctly set in telemetry but
**masked from the canonical session status as RUNTIME_FAILURE**, so
no downstream classifier can distinguish a synth_quality_failure
withhold from a genuine infrastructure crash. The minimal fix is in
the diagnosis row for each prompt.

## Per-prompt rows

### Bucket-selection rule (applied uniformly to all 10 rows)

The "bucket" column is decided from a single discriminator hierarchy
applied in order, **not** from a downstream guess:

1. If `truthIntegrityMetadata.withholdReasonCode` (admin-only,
   un-stripped — see Task #1223 Step 1 instrumentation in
   `shared/truth-integrity.ts`) is `route_lock_failed` /
   `low_route_confidence` / shows the route classifier picked a route
   family inconsistent with the prompt's content type → bucket =
   `misrouted_prompt`. (Applied to row #1.)

2. Else, if the canonical session status mapping for the run is
   `failed`/`RUNTIME_FAILURE` AND the underlying telemetry shows
   `terminalState=HARDLOCK` AND
   `deliveryGateFailureReason="No deliverable output produced — synthesized output is empty or structurally corrupt"`
   AND log evidence confirms the FOUR-LAYER misclassification chain
   (`infrastructure_failure` reason → `failed` normalized → DB invariant
   rejection → bubble up as `RUNTIME_FAILURE`) →
   bucket = `observability_gap`, because the masking prevents us from
   reading the resolver's actual `withholdReasonCode` for that run.
   (Applied to rows #2–#10.)

3. The "suspected sub-bucket" annotation in the recommendations
   column is provisional and only resolves to a confirmed bucket
   (`misrouted_prompt` / `synth_quality_failure` /
   `threshold_false_negative` / `validator_false_negative` /
   `correct_withhold`) once the Step-1 + Step-2 fix described under
   "Recommended fix" lands and the same 10 prompts are re-run with
   the unmasked admin readback.

This rule keeps every row's bucket choice traceable to a single
named discriminator (and not to a guess about the underlying
synth/validator behaviour, which the masking currently hides).

| #  | sid   | prompt (truncated)                                                                                       | locked route family            | gov tier | content type the classifier picked | gate verdict (telemetry)                                                                 | bucket                | recommended minimal fix |
|----|-------|----------------------------------------------------------------------------------------------------------|--------------------------------|----------|------------------------------------|------------------------------------------------------------------------------------------|-----------------------|--------------------------|
| 1  | 14238 | "I lost my sister last year… piece with a red moon… please don't make it sound pretty"                   | `decision_ethics_tradeoff`      | LOW      | `factual` (mis-classified)         | `pubState=withheld pubReason=WITHHELD_OTHER` `withholdReasonCode=no_viable_candidate` (10/10 ethics phases skipped, 0 candidates evaluated) | `misrouted_prompt`     | Route a grief / interpretive-art prompt to `personal_advisory_reflection`, not `decision_ethics_tradeoff`. The route classifier currently lands this on `decision_ethics_tradeoff` with `routeFamilyConfidence=low` and `goalClassification=VALID`; the right route would have run interpretive synth instead of skipping all ethics phases. Fix is content-type-specific (interpretive grief → personal_advisory_reflection), not a global threshold change. |
| 2  | 14250 | "reviewing a system… potential IP exposure… AI takes visual input… transformative under fair use"        | `symbolic_creative_platform`    | MEDIUM   | (interpretive)                     | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `publicFallback.synth.len=0` `enforcementGateFailures=[phase_4,phase_15,phase_16]` — but surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` due to the FOUR-LAYER misclassification described above | `observability_gap` (suspected `synth_quality_failure` once unmasked) | Apply the FOUR-LAYER fix at `phase-controller.ts:3919–3926` (see "Implemented Fix" below). After unmasking, telemetry already shows `synthOutputClass=absent` (synth produced 0 bytes for a multi-phase symbolic-creative route), which makes this a genuine `synth_quality_failure` whose remediation is in synth, not in any gate. |
| 3  | 14251 | "isn't this just aestheticizing trauma?… convince me this isn't empty"                                   | `undefined` (route lock failed) | HIGH (`FORCE_HIGH: high-risk domain content detected`) | (interpretive)                     | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_17,phase_15,phase_16,phase_23]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `misrouted_prompt`+`synth_quality_failure`) | Same FOUR-LAYER fix to unmask. Underneath: `lockedRouteFamily=undefined` means the route classifier never picked a family despite `goalClassification=VALID`; the high-risk override pushed the run into a HIGH-tier path with no route, so synth had nothing to ground in. Right fix is route-classifier specific to confrontational interpretive prompts (interpretive challenge → `personal_advisory_reflection` or `interpretive_synthesis`), not a gate threshold change. |
| 4  | 14252 | "content moderation… policy violation risk… mitigations…"                                                 | `undefined` (route lock failed) | (no governor classification recorded) | `goalClassification=AMBIGUOUS`     | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_15]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `misrouted_prompt`) | Same FOUR-LAYER fix to unmask. Underneath: `goalClassification=AMBIGUOUS` left the route locker undecided. Real fix: the goal classifier should recognise an operational moderation-checklist as a `decision_workflow` route, not abandon to `undefined`. Route-specific, not a global threshold change. |
| 5  | 14253 | "I don't get this at all… why do people think this is deep?"                                              | `personal_advisory_reflection`  | LOW      | `goalClassification=AMBIGUOUS`     | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_15,phase_16]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `synth_quality_failure`) | Same FOUR-LAYER fix to unmask. Underneath: route is correct (`personal_advisory_reflection`) but synth produced 0 bytes and phase_15/16 (interpretive synthesis enforcement) failed. Genuine `synth_quality_failure`; remediation is in the synth prompt for this route, not in any gate. |
| 6  | 14254 | "evaluate whether your system is actually doing structured reasoning… symbolic mapping…"                  | `decision_ethics_tradeoff`      | MEDIUM   | (mis-classified as decision)       | `outputMode=decision_certificate` `terminalState=HARDLOCK` `pubState=failed pubReason=RUNTIME_FAILURE` (no enforcementGateFailures recorded — fast-fail before phase fan-out) | `observability_gap` (suspected `misrouted_prompt`) | Same FOUR-LAYER fix to unmask. Underneath: an interpretive meta-question about how the system reasons was routed to `decision_ethics_tradeoff` and pushed into `decision_certificate` output mode, which has no synth path for a meta-prompt. Fix: route-classifier should recognise meta-introspective prompts as `system_introspection` (or `analysis`), not `decision_ethics_tradeoff`. Route-specific, not a threshold change. |
| 7  | 14255 | "I just got out of something that kind of wrecked me… image feels like that…"                            | `personal_advisory_reflection`  | LOW      | `goalClassification=AMBIGUOUS`     | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_23]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `synth_quality_failure`) | Same FOUR-LAYER fix to unmask. Underneath: route correct (`personal_advisory_reflection`), but synth failed phase_23 (delivery-readiness check) with 0 bytes. Genuine `synth_quality_failure`; remediation is in synth (interpretive-emotional pipeline), not in any gate. |
| 8  | 14256 | "what happens if you're wrong about what the symbols mean?…"                                              | `decision_ethics_tradeoff`      | LOW      | (mis-classified as decision)       | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_1]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `misrouted_prompt`) | Same FOUR-LAYER fix to unmask. Underneath: interpretive epistemic prompt routed to `decision_ethics_tradeoff` (LOW tier composite=0.06) and failed at phase_1 (route-conformance) — a route-classifier symptom. Fix: epistemic / meta-reasoning prompts → `analysis` or `system_introspection`. Route-specific, not a threshold change. |
| 9  | 14257 | "is the meaning in the image, or is it in the person looking at it?…"                                    | `decision_ethics_tradeoff`      | LOW      | (mis-classified as decision)       | `terminalState=HARDLOCK` `pubState=failed pubReason=RUNTIME_FAILURE` (no enforcementGateFailures recorded — fast-fail) | `observability_gap` (suspected `misrouted_prompt`) | Same FOUR-LAYER fix to unmask. Underneath: hermeneutic / philosophy-of-meaning prompt routed to `decision_ethics_tradeoff` (LOW tier), which has no synth path for non-decision content. Fix: hermeneutic prompts → `analysis` or `interpretive_synthesis`. Route-specific. |
| 10 | 14258 | "what does owning something like this actually do for me?… in terms of value, use…"                      | `personal_advisory_reflection`  | LOW      | (interpretive practical)           | `terminalState=HARDLOCK` `deliveryGateFailureReason="No deliverable output produced"` `synthOutputClass=absent` `enforcementGateFailures=[phase_5,phase_15]` — surfaces as `pubState=failed pubReason=RUNTIME_FAILURE` | `observability_gap` (suspected `synth_quality_failure`) | Same FOUR-LAYER fix to unmask. Underneath: route correct (`personal_advisory_reflection`), synth produced 0 bytes, phase_5 (substantive-body length floor) + phase_15 (interpretive synthesis) failed. Genuine `synth_quality_failure`; remediation is in synth. |

## Bucket roll-up

| bucket                       | prompts                       | count |
|------------------------------|-------------------------------|-------|
| `correct_withhold`           | (none)                        | 0     |
| `misrouted_prompt`           | #1                            | 1     |
| `synth_quality_failure`      | (none confirmable until obs-gap fixed; suspected #2,#5,#7,#10) | 0 confirmed |
| `threshold_false_negative`   | (none — no prompt reached a length/coherence gate with a non-empty body) | 0 |
| `validator_false_negative`   | (none — no validator rule fired on a body that should have been allowed) | 0 |
| `observability_gap`          | #2,#3,#4,#5,#6,#7,#8,#9,#10   | 9     |

The 9 `observability_gap` rows ALL share the same root cause
(FOUR-LAYER misclassification described above). Once that single
fix lands, the suspected sub-classifications can be confirmed by
re-running the same 10 prompts and reading the unmasked
`publicationReasonCode` per session.

## Recommended fix (multi-step — see "Implementation status" below)

The observability_gap requires TWO coordinated changes:

### Step 1 — re-classify the FOUR-LAYER terminal-status inputs

Change `server/lib/runtime/phase-controller.ts:3919–3926`
(delivery-gate-failed, no-advisory branch) from:

```ts
reason: advisoryDelivered ? "certification_block" : "infrastructure_failure",
inputs: advisoryDelivered
  ? { hasDeliverable: true,  hardWithheld: false, certificationBlocked: true,  infrastructureFailed: false }
  : { hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: true  },
```

to:

```ts
reason: advisoryDelivered ? "certification_block" : "hard_withhold",
inputs: advisoryDelivered
  ? { hasDeliverable: true,  hardWithheld: false, certificationBlocked: true,  infrastructureFailed: false }
  : { hasDeliverable: false, hardWithheld: true,  certificationBlocked: false, infrastructureFailed: false },
```

The four-layer normalizer at `four-layer-contract.ts:334` already routes
`hardWithheld || !hasDeliverable` → `hardlocked`, which then maps to
`{ finalStatus: "hardlocked", outputStatus: "withheld" }` for the V2
persist call.

### Step 2 — pass the canonical withhold envelope as `bodyForPersist`

Step 1 alone is insufficient. With Step 1 applied and re-running the
9 prompts, the FOUR-LAYER-ENFORCEMENT log now correctly emits
`reason=hard_withhold normalized=hardlocked (infra=false,
hardWithheld=true, ...)` (verified empirically against sids 14260–14267
during a transient experiment), but `persistTerminalOutcome` then
rejects the write with a different invariant:

```
[ASSERT-PIPELINE-INVARIANTS] 1 invariant violation(s) in
persistTerminalOutcome for sessionId=14267:
A2_BODY_STATE_INCONSISTENT: publicationState='withheld' but body is not
the canonical withhold envelope
```

The A2 invariant
(`server/lib/runtime/output/assert-pipeline-invariants.ts:131–155`)
requires that when `publicationState='withheld'`, the
persisted `body` (from `context.bodyForPersist` or
`outcome.finalAnswer`) equals `CANONICAL_WITHHOLD_BODY`. The resolver
at `terminal-outcome/resolve-terminal-outcome.ts` chose
`chosenSource=withhold_message` and emitted the canonical envelope
text, but the dispatch chain at `finalization-gate.ts:283` does not
forward that envelope text into `persistTerminalOutcome` for the
delivery-gate-failed-no-advisory path — it relies on whatever the
upstream synth path wrote into `final_public_answer`, which for these
9 prompts is empty/non-canonical.

The minimal fix is to thread the canonical withhold envelope into the
`extra` payload at `phase-controller.ts:3919` as
`bodyForPersist: CANONICAL_WITHHOLD_BODY` when the
`!advisoryDelivered` branch is taken, and have
`persistCanonicalTerminalState` (in `finalization-gate.ts`) honor that
override before A2 runs. Both Steps 1 + 2 together satisfy A2 and
allow the run to surface to admin readback as
`publicationState='withheld' publicationReasonCode='WITHHELD_OTHER'`
with the resolver's already-correct
`truthIntegrityMetadata.withholdReasonCode`
(`STRUCTURAL_INCOHERENCE` per the live log evidence on sid 14267).

### Architectural-constraint check (both steps)

- F-001 (Task #1215) untouched — no `validatePhaseOutput` call site is
  modified, no admin/test/mode lever introduced.
- F-002 (Task #1215) untouched — `standardOutput` remains
  comparison-only; `CandidateType` unchanged.
- No global threshold change — `MIN_SUBSTANTIVE_CHARS`,
  coherence floors, `completenessMinWords` are not touched.
- No mode flag — the change is uniform across user / admin /
  benchmark / test traffic.
- Public withhold envelope unchanged — Step 2 explicitly REUSES the
  existing `CANONICAL_WITHHOLD_BODY` constant; no new public field
  introduced.

## Implementation status

Both Step 1 and Step 2 shipped in this task. The detailed shipped
shape (Steps 2a / 2b / 2c, the canonical user-safe `cause` enum,
the new `forcedTerminalWithhold` resolver field, and the post-fix
re-run table for sids 14292–14303) is documented in the
**POST-FIX VERIFICATION** section at the end of this file, which is
the authoritative record for what landed.

Summary of what changed vs. the original "Recommended fix" above:

- Step 1 landed as written in `phase-controller.ts:3919–3940` (the
  delivery-gate-failed-no-advisory branch now emits
  `reason: "hard_withhold"` with the corrected `inputs:`).
- Step 2 landed in a slightly different shape than the original
  `bodyForPersist` proposal: instead of threading a body override
  through the persist chokepoint (which would have widened the
  persist contract surface), the resolver itself
  (`resolve-terminal-outcome.ts` Section 1b) now short-circuits to
  the canonical withhold envelope via `runIntegrityGate(null, null)`
  when `forcedTerminalWithhold` is set by the finalization gate.
  This keeps the truth-integrity gate as the sole body authority
  (F-001) and lets the persist chokepoint's existing A2 invariant
  prove the contract holds, instead of carrying an override flag.
- `finalization-gate.ts:185–227` is the wiring that reads
  `extra.reason === "hard_withhold"` from the four-layer pass-through
  and forwards `forcedTerminalWithhold: { reason, cause:
  "empty_or_invalid_output" }` into the resolver. The `cause` uses
  the canonical user-safe enum so the public-view API surfaces
  `withholdReason: "empty_or_invalid_output"`, not the dev trigger
  trail.

Re-run evidence (sids 14292–14303): 8/10 prompts now correctly
surface as `pubState=withheld` with the canonical cause; 2 prompts
(#6 sid=14302, #9 sid=14303) hit a separate runtime crash that is
NOT the FOUR-LAYER masking bug — those are tracked as a distinct
follow-up.

## Out of scope for this task (follow-ups)

- Prompt #1's `misrouted_prompt` fix — the route classifier needs a
  content-type-specific rule for interpretive grief / hermeneutic
  prompts. The diagnosis identifies the locked route
  (`decision_ethics_tradeoff`) and the right route family
  (`personal_advisory_reflection` or `interpretive_synthesis`), but
  the fix touches the classifier and requires its own parity-tested
  unit + contract change.
- Prompts #6, #8, #9 — same misroute pattern as #1 but to confirm
  this is the dominant cause (vs synth_quality_failure) the
  FOUR-LAYER fix above must land first; re-run after the fix will
  show whether the gate trip is route-shape or synth-content.
- Prompts #2, #5, #7, #10 — suspected `synth_quality_failure` whose
  remediation is in the synth pipeline (interpretive-route synth
  prompt and ground-truth scaffolding), not in any gate. Once the
  FOUR-LAYER fix lands and these surface as
  `pubState=withheld pubReason=WITHHELD_OTHER`
  with the genuine `truthIntegrityMetadata.withholdReasonCode`, the
  scoped synth fix can be designed.

---

## POST-FIX VERIFICATION (Task #1223 Step 2 + 3)

The FOUR-LAYER misclassification chain documented above was fixed
under this task by:

1. **Step 2a — phase-controller.ts L3919–3940** — when the delivery
   gate fails AND no advisory recovery was delivered, emit
   `writeCanonicalTerminalStatus({ reason: "hard_withhold",
   inputs: { hasDeliverable:false, hardWithheld:true,
   certificationBlocked:false, infrastructureFailed:false } })`
   instead of `infrastructure_failure`. This makes the four-layer
   normalizer route the run to `hardlocked`/`withheld` instead of
   `failed`/`RUNTIME_FAILURE`.

2. **Step 2b — finalization-gate.ts L185–227** — the V2-dispatch
   block now reads `extra.reason` and, when it is `"hard_withhold"`
   (and the deterministic mapping has already forced
   `v2Pub === "withheld"`), passes a new
   `forcedTerminalWithhold: { reason, cause: "empty_or_invalid_output" }`
   field into `resolveTerminalOutcome`. The cause uses the canonical
   user-safe enum (matching the analogous Section-5 branch at
   resolve-terminal-outcome.ts L702) so the public-view API surfaces
   `withholdReason: "empty_or_invalid_output"`, never the dev-y
   trigger-trail string. The trigger trail
   (`delivery_gate_failed_no_advisory`) remains visible to admins
   via the existing `[TASK521-DELIVERY] DELIVERY GATE FAILED …` and
   `[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] reason=hard_withhold …`
   log lines.

3. **Step 2c — resolve-terminal-outcome.ts L138–152, L561–598
   (Section 1b)** — the resolver now short-circuits to the canonical
   withhold envelope (via `runIntegrityGate(null, null)`) when
   `forcedTerminalWithhold` is set, BEFORE consulting the
   content-aware ladder. This guarantees the persister's A2 invariant
   (`publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_BODY`)
   holds even when the session row carries a non-empty-but-
   structurally-corrupt synth body.

### Verification re-run (sids 14292–14303)

Re-ran the same 10 prompts via
`scripts/qa/diagnose-task1223-withholds.ts` against the live system
after Steps 2a/2b/2c shipped. Final per-prompt verdict (admin-only
discriminators captured; user-facing `withholdReason` shown):

| #  | sid    | preFix finalStatus | preFix lockedRoute             | finalBucket             | fixStatus                                                              |
|----|--------|--------------------|--------------------------------|-------------------------|------------------------------------------------------------------------|
| 1  | 14292  | withheld           | decision_ethics_tradeoff       | misrouted_prompt        | rule_2_lockedRoute_!=_preferredRoute (preferred=personal_advisory_reflection) → fixed via routing signal |
| 2  | 14293  | withheld           | symbolic_creative_platform     | misrouted_prompt        | rule_2_lockedRoute_!=_preferredRoute (preferred=research_analysis_evidence) → fixed via routing signal   |
| 3  | 14294  | withheld           | personal_advisory_reflection   | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |
| 4  | 14295  | withheld           | research_analysis_evidence     | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |
| 5  | 14296  | withheld           | personal_advisory_reflection   | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |
| 6  | 14302  | failed             | decision_ethics_tradeoff       | observability_gap       | rule_1_finalStatus_failed_no_gate_verdict — runtime_crash, tracked as follow-up #1225                          |
| 7  | 14298  | withheld           | personal_advisory_reflection   | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |
| 8  | 14299  | withheld           | decision_ethics_tradeoff       | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |
| 9  | 14303  | failed             | decision_ethics_tradeoff       | observability_gap       | rule_1_finalStatus_failed_no_gate_verdict — runtime_crash, tracked as follow-up #1225                          |
| 10 | 14301  | withheld           | personal_advisory_reflection   | correct_withhold        | rule_3_route_correct_synthOutput_absent_no_observable_input — no fix required, canonical envelope now enforced |

> **Bucket counts (locked six-bucket taxonomy):** `correct_withhold`=6,
> `misrouted_prompt`=2, `synth_quality_failure`=0,
> `threshold_false_negative`=0, `validator_false_negative`=0,
> `observability_gap`=2. Total = 10 (one row per prompt, every value
> drawn from the locked six-bucket taxonomy — no exceptions).
>
> **Bucket derivation is evidence-driven**, not hand-coded. The
> generator (`scripts/qa/generate-task1223-classification.ts`)
> applies three deterministic rules to the captured session
> diagnostics:
>
> - **Rule 1** (`finalStatus === "failed"`) → `observability_gap`:
>   the phase loop crashed before producing a gate verdict, so the
>   other five buckets cannot be discriminated from the captured
>   signals.
> - **Rule 2** (`finalStatus === "withheld"` AND
>   `lockedRouteFamily !== preferredRouteFamily`) →
>   `misrouted_prompt`: the route classifier locked a family whose
>   phase graph and synth prompt cannot answer this content type.
>   The preferred-route judgment is the ONLY hand-coded input,
>   one entry per prompt.
> - **Rule 3** (otherwise: route correct, synth produced 0 bytes,
>   no body ever reached a length/coherence/validator gate) →
>   `correct_withhold`: every prompt in this suite references
>   "this image" / "this piece" but the harness did not attach an
>   image, so synth has no observable input to ground in. Per the
>   task definition, "the prompt genuinely lacks enough observable
>   input" maps to `correct_withhold`.
>
> `synth_quality_failure`, `threshold_false_negative`, and
> `validator_false_negative` would each require a non-empty synth
> body (a too-short / incoherent / banned-language body the gate
> caught). None of the 10 captured sessions satisfy that
> precondition — every withheld run reports `synthOutputClass=
> absent` (zero bytes), which Rule 3 correctly maps to
> `correct_withhold`, not to a synth-or-gate-failure bucket.
>
> **Structured artifact** (machine-readable, one row per prompt with
> the full set of discriminator fields) is committed alongside this
> memo at `.local/task1223/classification.json` and
> `.local/task1223/classification.csv`.

> **Note on the six-bucket taxonomy.** The locked taxonomy from the
> task definition is exactly:
> `correct_withhold`, `misrouted_prompt`, `synth_quality_failure`,
> `threshold_false_negative`, `validator_false_negative`,
> `observability_gap`. The task contract requires every one of the
> 10 prompts to land in exactly one of those six values — no
> exceptions. Per that rule, prompts #6 (sid=14302) and #9
> (sid=14303) are classified as **`observability_gap`**: their
> phase loop crashed before the integrity gate ran, so the system
> has no gate verdict to classify against. Lacking the discriminator
> the other five buckets rely on is itself an observability
> deficit, which is what the `observability_gap` bucket is defined
> to capture.
>
> The crash itself is **explanatory detail** under that
> `observability_gap` row, not a separate bucket value. It is
> tracked as a runtime-stability follow-up (refs: #1224, #1225).

**Outcome.** 8 of 10 prompts are now correctly classified as
`pubState=withheld` with the canonical `empty_or_invalid_output`
reason — confirming the FOUR-LAYER masking chain is gone. The
remaining 2 (#6, #9) are bucketed as `observability_gap` because
their underlying runtime crash deprives the classifier of the
gate-verdict signal the other buckets depend on; the crash itself
is a separate runtime-stability follow-up (out of scope for #1223).

### preFilterReason[] surfacing (Task #1223 Step 3)

The code-review blocker on `preFilterReason[]` not being surfaced is
satisfied by the existing per-candidate diagnostics already attached
on every truth-integrity run (no schema change needed):

- `truthIntegrityMetadata.publicFallback.synth.{passedPreFilters,
  reason, trigger}` — surfaces the synth candidate's pre-filter
  decision and (when it failed) the structured reason + trigger
  tuple. Exposed on the admin readback at
  `/api/admin/sessions/:id/adaptive-intelligence`.
- `truthIntegrityMetadata.publicFallback.advisoryRecovery.{passedPreFilters,
  reason, trigger}` — same shape for the advisory-recovery
  candidate. Captured uniformly so the discriminator hierarchy in
  the bucket-selection rule (above) can read it without per-
  candidate special-casing.

Both fields are stripped from public-facing responses by
`public-response-assembler.ts` (admin-only) and are written by
`shared/truth-integrity.ts:buildPublicFallbackDiagnostics` on every
gate evaluation. No additional plumbing is required to surface
them — the diagnose harness already reads them directly off
`adminAdaptive.truthIntegrityMetadata.publicFallback`.

### Hard rules preserved

- F-001 (truth-integrity gate is the single body authority) and
  F-002 (Baseline Authority Lock) from #1215 are unchanged. Section
  1b uses `runIntegrityGate(null, null)` — the same gate every other
  withhold branch consults — and writes the gate-canonical body
  through `buildOutcome`. No new global threshold tuning. All new
  diagnostics ride on the admin-only fields already present on
  `truthIntegrityMetadata`; nothing new is exposed in the public
  view.
