---
name: Truth-integrity gate false-positive contradiction on personal pronouns and modal verbs
description: negationFlipped()/extractSubjectVerb() treated shared personal pronouns (you/i/we/etc) and, separately, modal verbs (should/must/will) as a matching claim "subject," causing PAR direct-address advisory prose to be falsely flagged as internally contradictory.
---

`validateClaims`'s core-contradiction check (`negationFlipped` in
`shared/truth-integrity.ts`) fires when two claims differ in negation-token
presence AND share a subject per `extractSubjectVerb`. The subject-skip list
excluded impersonal pronouns ("it"/"this"/"that") but not generic personal
pronouns. Direct-address advisory/reflective prose (grief, PAR route) is
almost entirely "you"-subject sentences, so any hedge sentence with a
negation word alongside a non-hedge "you" sentence triggered a false
`internal_contradiction` withhold.

**Why:** subject-matching for contradiction detection should only fire on
genuine concrete/specific shared subjects, not the near-universal address
pronouns that dominate second/first-person advisory writing.

**How to apply:** if the truth-integrity gate (or any contradiction/claim-
matching logic) is over-flagging first/second/third-person direct-address
text, check whether the subject-extraction skip list needs to include
generic personal pronouns (you/i/we/he/she/they/one/someone/etc.), not just
impersonal ones. This is a narrow fix to subject-extraction only — do not
weaken the negation/contradiction predicate itself, or genuine contradictions
between concrete-noun claims will stop being caught.

Separately: the "synthesis hands the gate a canned/no-usable-answer
candidate" failure mode is already handled correctly and distinctly by
`isSubstantiveSafeBody` inside `collectCandidateSources` (rejects with
`preFilterReason: "canned_no_usable_answer"` before arbitration, gate
withholds via `no_viable_candidate` — never conflated with
`internal_contradiction`). No fix was needed there as of this writing.

**Update — modal verbs are the same bug class, separately fixed:** the skip
list also excluded modal verbs ("should"/"must"/"will") on the theory that
excluding them would break their ability to "still be the verb of a claim" —
but subject extraction runs unconditionally before verb extraction and takes
the first surviving token regardless, so that reasoning never actually
protected anything. In direct-address advisory prose the modal is almost
always the first surviving token right after the (already-skipped) pronoun,
so ANY body containing both a "should X" and a "should not Y" sentence
(ordinary nuanced advice, not a real contradiction) got a fabricated shared
subject and was flagged as `internal_contradiction`. Fixed by adding
"should"/"must"/"will" to `SUBJECT_SKIP_TOKENS` too — their verb role is
unaffected since the verb scan doesn't consult this skip set. Live-verified
on real sessions (not just unit tests): fixtures that previously withheld via
`internal_contradiction` on this exact pattern now produce real delivered
synthesis with zero `internal_contradiction` audit events. **Lesson:** when
auditing `extractSubjectVerb`'s skip list, don't reason about whether a token
"can be a verb" in isolation — trace whether the subject scan can ever reach
it first, since first-token-wins subject selection makes almost any function
word a false-subject risk in second-person prose.
