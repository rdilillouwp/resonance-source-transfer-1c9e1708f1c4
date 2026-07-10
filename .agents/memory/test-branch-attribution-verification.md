---
name: Test branch-attribution must be empirically verified, not eyeballed
description: When testing a multi-gate/multi-branch predicate, a test can pass while silently exercising the wrong gate, leaving the intended branch uncovered — verify which branch actually fired.
---

## The problem

When writing a regression test for a function with several sequential rejection
gates (e.g. length floor → contract validity → specificity → length-ratio), it is
easy to construct a fixture that returns the expected boolean for the wrong
reason. The test passes, coverage tools may even show the target branch as
"hit" if the function short-circuits before reaching it, but the intended
invariant (the one named in the test's `it(...)` description) is not actually
exercised.

This happened concretely with a fixture sized just under a downstream helper's
own separate length floor (200 chars) when the test's actual target was a
different function's 0.5x-length-ratio branch — the fixture failed one gate
earlier than intended, and the assertion still passed.

## Why

Sequential/short-circuit gates make "the assertion passed" a weak signal.
Only tracing (or independently calling) the intermediate helper functions
proves which branch actually produced the result.

## How to apply

- For any test whose purpose is "this specific gate rejects X", add an inline
  assertion that independently calls the upstream helper(s) the target
  function depends on (e.g. call the contract-validator directly) and assert
  it passes/fails as expected, *before* asserting on the outer function's
  result. This makes the branch attribution self-proving inside the test
  itself, not just plausible from the fixture's intent.
- When a reviewer (human or architect subagent) flags "this test passes for
  the wrong reason," don't just eyeball a longer/shorter fixture — empirically
  run the intermediate function against the exact fixture text and confirm
  the expected intermediate verdict before re-asserting the outer result.
