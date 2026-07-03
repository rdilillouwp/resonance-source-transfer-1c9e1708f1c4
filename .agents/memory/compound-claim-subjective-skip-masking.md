---
name: Compound-claim subjective-skip masking bug
description: A subjective half of a compound claim can shield an objective/high-risk half from verification if the skip check runs on the whole text.
---

When a claim-verification skip list (e.g. `SUBJECTIVE_SKIP_PATTERNS` for taste/opinion) is tested
against the full, un-split claim text, a compound statement like "diabetes is good for you and fish
is delicious" gets skipped entirely — the subjective half ("fish is delicious") matches the pattern
and masks the objective, high-risk half ("diabetes is good for you") from ever being checked.

**Why:** Regex/pattern-based subjective-skip logic is written assuming one claim = one topic. Compound
claims (joined by "and"/"but"/etc.) break that assumption silently — there's no error, just a claim
that quietly never gets verified.

**How to apply:** Any subjective/exemption skip check applied to claim text must first split the text
into its conjunctive parts and only skip when *every* part matches the exemption pattern. If any part
is compound-and-objective, it must still be routed to verification (e.g. via a per-part verification
unit builder), even if another part of the same claim is legitimately subjective.
