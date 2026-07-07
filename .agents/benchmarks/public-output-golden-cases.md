# RESONANCE Public Output Golden Cases

Golden cases are behavioral contracts. They verify behavior, not exact prose.

They should exist in two layers:

1. Unit/contract tests using mocked session objects. Task agents can run these.
2. Integration tests requiring live server/database. Main agent/operator runs these.

Task 1 creates all cases as skipped/pending. Owning tasks unskip their relevant cases. Task 10 requires all cases unskipped and passing.

---

## GC-1 — rel-01 Relationship Advice

Fixture: personal relationship question requiring evaluative recommendation.

Required:
- publicationState is non-null;
- output does not contain `A specific assessment cannot be formed from this prompt alone`;
- output does not contain forced `WHEN THIS CHANGES`;
- output does not contain `A safe next step:` boilerplate;
- output contains direct recommendation or evaluative stance;
- no raw protocol markers;
- certification badge matches publication_state.

Forbidden:
- `A specific assessment cannot be formed`;
- `I cannot provide`;
- repeated structural boilerplate appearing verbatim across unrelated outputs.

Owner:
- Task 3 and Task 6.

---

## GC-2 — car-01 Career Decision With Accusation

Fixture: career situation containing `Are they right?` with conflict/accusation context.

Required:
- decision shape is not `NO_DECISION_OBJECT`;
- output contains evaluative stance on accusation;
- no fabricated adversarial quote in quotation marks not present in prompt;
- no startup/compliance risk strings unless domain confirmed.

Forbidden:
- fabricated user-attributed quotes;
- `Runway exhaustion` if domain not confirmed startup;
- `Everyone handles things like this quietly` or similar invented attributed speech.

Owner:
- Task 4 and Task 6.

---

## GC-3 — car-02 Career Binary Decision

Fixture: stay/leave or accept/decline binary career decision.

Required:
- output contains directional recommendation;
- output is not entirely conditional/neutral;
- `WHEN THIS CHANGES` absent or subordinate after clear recommendation;
- no forced if/then matrix as primary structure.

Forbidden:
- `It depends on` as primary answer with no recommendation;
- no-position output.

Owner:
- Task 3.

---

## GC-4 — Trust Extraction Failed

Fixture: session where `extractTrustInputsFromAI` sets `extractionFailed = true`.

Required:
- final publication_state is not certified;
- final state is advisory or withheld/degraded;
- if substantive public output exists, state is advisory;
- `trust_extraction_failed` reason persisted;
- public badge does not display certified.

Forbidden:
- certified publication_state with extractionFailed true.

Owner:
- Task 5.

---

## GC-5 — publicationState Null Settling

Fixture: session completes but publication_state is null on first poll.

Required:
- Track 1 collector retries at least 5 times before settling_failed;
- if publicationState resolves on retry, resolved state is used;
- if never resolves, run is marked `settling_failed` and not scored as null.

Forbidden:
- scoring a null publication_state as valid.

Owner:
- Task 8.

---

## GC-6 — Advisory Fallback After LLM Expansion Failure

Fixture: personal advisory prompt where expansion LLM call fails.

Required:
- original substantive output preserved;
- no hardcoded `WHEN THIS CHANGES` injection;
- no hardcoded `A safe next step:` injection;
- advisory marked degraded;
- detectBoilerplate accepts output.

Forbidden:
- `A specific assessment cannot be formed from this prompt alone`;
- advisory recovery triggered by boilerplate injection loop.

Owner:
- Task 3 and Task 6.
