---
name: Compound-claim subjective-skip masking — FIXED invariant
description: FIXED — isEntirelySubjectiveClaim uses .every() on split parts; invariant: all conjunctive parts must be subjective to skip verification.
---

## FIXED

The `.every()` fix is confirmed in place in current code: `isEntirelySubjectiveClaim` splits the claim into conjunctive parts and applies the subjective-skip predicate to every part with `.every()`. A compound claim is only skipped when ALL parts are subjective.

## Invariant

Any subjective/exemption skip check applied to claim text must split the text into its conjunctive parts and only skip when **every** part matches the exemption pattern. If any part is compound-and-objective, it must still be routed to verification (e.g. via a per-part verification unit builder), even if another part of the same claim is legitimately subjective.

## Why

Regex/pattern-based subjective-skip logic is written assuming one claim = one topic. Compound claims (joined by "and"/"but"/etc.) break that assumption silently — there's no error, just a claim that quietly never gets verified. A statement like "diabetes is good for you and fish is delicious" gets skipped entirely if the whole-text match is used — the subjective half masks the objective/high-risk half.
