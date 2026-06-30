---
name: Benchmark provider-timeout vs quota (two distinct outage modes)
description: How to tell a timeout-degraded provider from quota exhaustion, and why a light probe is not enough to declare the provider healthy before benchmark collection.
---

# Two distinct provider-outage modes during benchmark collection

There are at least two separate ways the OpenAI proxy can be unusable for a
benchmark run, and they look different in logs and outputs:

1. **Quota exhaustion (429)** — logs show repeated `exceeded your current quota`
   / HTTP 429. Calls are rejected fast. This is the mode that a trivial curl
   probe to the proxy WILL detect (probe returns 429).

2. **Timeout degradation (no 429)** — the proxy accepts connections and returns
   HTTP 200 on a *trivial* request, but every *heavy* synthesis/phase call hits
   `Request timed out`. Sessions burn ~15 min each in failover-skip → retry-OpenAI
   loops, accumulate 10–20 content retries, hit `MERGE_SKIPPED` / coherence
   `major_failure` on required phases, and synthesis ends up producing **no body**.

## Symptom of timeout degradation: the empty-synthesis envelope

When synthesis produces no usable body, the collected output is this exact
infrastructure-failure envelope (NOT a genuine epistemic withhold):

> "I can't release a reliable answer for this.
> Why: the run did not produce a usable answer body
> What would be needed: a successful re-run, or additional context that lets the analysis ground its answer"

Tells that it is infra-failure, not a genuine withhold:
- wording is about **the run** ("did not produce a usable answer body",
  "a successful re-run"), not about the **question**/grounding;
- every provenance field is null (`blockerCode`, `publicationState`,
  `routeFamily`, `coherenceResult`, recovery flags);
- `duration_ms` is enormous (~850k–1030k ms = 14–17 min) — time spent in retries;
- logs for the session show many `Request timed out` and zero 429.

Contrast: a GENUINE withhold (e.g. Track 1 truth-integrity-gate withholds)
reasons about the question/evidence and carries real provenance.

**Why this matters:** 100% of a T2-A batch came back as this envelope while the
proxy was returning 200 on a light probe. Scoring it would have fabricated a
quality signal out of a pure infrastructure outage.

## How to apply
- Before resuming collection after any outage, a trivial curl probe (200 = ok) is
  **necessary but not sufficient**. Verify a REAL session completes with a real
  body, OR check the live log timeout rate, before trusting the provider.
- If collected outputs are the "did not produce a usable answer body" envelope,
  treat them as FAILED (infra), not as knowledge_gap/withhold. Do not score.
- This trips the hard-stop rules (>50% failed → do not score; providers down →
  abort, report, do not wipe/retry without the user).
- Keep the contaminated output files until the user decides — do not auto-delete;
  but they MUST be discarded before any valid re-run (they would poison scoring).
