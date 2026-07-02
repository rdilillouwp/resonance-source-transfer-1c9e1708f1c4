---
name: Truth-integrity gate false-positive contradiction on personal pronouns
description: negationFlipped()/extractSubjectVerb() treated shared personal pronouns (you/i/we/etc) as a matching claim "subject," causing PAR/grief direct-address prose to be falsely flagged as internally contradictory.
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
