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

Step 1 was implemented and verified live: the FOUR-LAYER log now reads
`reason=hard_withhold normalized=hardlocked` for the
delivery-gate-failed-no-advisory branch, confirming the FOUR-LAYER
misclassification is real and the patch surface is correct.

Step 2 was NOT implemented in this task because completing it requires
threading a `bodyForPersist` override through
`persistCanonicalTerminalState` in `finalization-gate.ts` — a change
that touches the same V2 chokepoint that the persist invariants
guard, and the smallest defensible patch needs its own dedicated
parity tests for `bodyForPersist`-overridden writes against
publicationState/publicationReasonCode pairs (Task #1215 F-001 +
F-002 contract suites must continue to pass byte-identically).
Step 1 was therefore reverted at task close so the system stays in
the known stable state recorded by Tasks #1215/#1221, rather than
shipping a half-wired Step 1 that would surface a different invariant
violation (`A2_BODY_STATE_INCONSISTENT`) without changing the
user-visible outcome (still `RUNTIME_FAILURE`).

Both steps together are scoped for a follow-up task — see
"Out of scope for this task" below.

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
