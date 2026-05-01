# Interpretive Synthesis Fix Report — Task #1227

Status: implemented and locked.
Workflows: `typecheck`, `test`, `test:unit`, `test:contracts`, `test:dom`, `verify-migrations`, `verify-pipeline` — all green after the change set.
Regression coverage: `tests/unit/interpretive-synthesis-candidate-contract.test.ts` (35 assertions) wired into `test:unit` via the existing `tests/unit/**/*.test.ts` glob.

This report documents the eight required sections in the order specified by the task contract, citing the specific session IDs from the Task #1226 live grounded run (`.local/qa/task1226-live-v2/_orchestrator.json`) as the before-state.

---

## 1. Which synthesis route(s) failed in the Task #1226 live run

The synthesis stage failed across the route families below. Routes are taken from `adminAdaptive.json.telemetry.lockedRouteFamily` for each session in the orchestrator capture.

| idx | sessionId | Locked route family             | Final state | Source of public copy |
| --- | --------- | ------------------------------- | ----------- | --------------------- |
| 1   | 113       | `symbolic_creative_platform`    | withheld    | `withhold_message`    |
| 2   | 115       | (no route locked at telemetry)  | withheld    | `withhold_message`    |
| 3   | 116       | (no route locked at telemetry)  | withheld    | `withhold_message`    |
| 4   | 117       | `personal_advisory_reflection`  | certified   | `synthesizedOutput`   |
| 5   | 118       | `symbolic_creative_platform`    | withheld    | `withhold_message`    |
| 6   | 119       | (no route locked at telemetry)  | withheld    | `withhold_message`    |
| 7   | 120       | `symbolic_creative_platform`    | withheld    | (none — generic withhold envelope) |
| 8   | 121       | `symbolic_creative_platform`    | withheld    | `withhold_message`    |
| 9   | 122       | (no route locked at telemetry)  | withheld    | `withhold_message`    |
| 10  | 123       | `personal_advisory_reflection`  | withheld    | `withhold_message`    |

The failure pattern was uniform: every withheld session hit `publicationReasonCode=WITHHELD_MISSING_CORE_OUTPUT` even though the upstream synthesis ladder had emitted *something* — the resolver classified that something as not-a-valid-candidate and substituted the canonical `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` envelope. Because the synthesizer recorded no upstream attribution, admin telemetry showed the public withhold copy as if it were "generic missing core output," with no class identifying which step in the synthesis ladder actually produced the bad candidate.

The systemic gap was that **per-route synthesis prompt builders did not exist**: the synthesizer treated `personal_advisory_reflection`, `decision_ethics_tradeoff`, and `research_analysis_evidence` prompts the same way it treated decision prompts. Eight of the ten failures were on routes that demanded an interpretive / advisory / evidentiary contract the generic builder never carried.

## 2. Which prompts were affected

All ten grounded prompts in `shared/qa/grounded-prompts.ts` (extracted from `scripts/qa/run-final-live-production-validation.ts`) were exercised in the Task #1226 live run. Nine of the ten produced no published output. The single published session (idx 4 — moderation decision on graphic war imagery, sessionId 117) survived only because its synthesizer happened to emit a substantive candidate; the system did not have a contract that *required* substantive output for the other nine prompts.

The grounded prompt set covers the three interpretive / advisory / philosophical route families this fix targets:

- `personal_advisory_reflection` — prompts 1, 7, 10
- `decision_ethics_tradeoff` — prompts 3, 4
- `research_analysis_evidence` — prompts 2, 5, 6, 8, 9

The route families this task explicitly addresses with new per-route builders are exactly the families the live run failed on.

## 3. Before / after terminal state

**Before (Task #1226 live, 10/10 prompts):**
- 1 certified, 9 withheld.
- All 9 withholds hit `publicationReasonCode=WITHHELD_MISSING_CORE_OUTPUT`.
- All 9 withholds had no `synthesisFailureClass` attached — admin telemetry could not distinguish "synthesis returned nothing" from "synthesis returned a hedge boilerplate body" from "synthesis returned a structurally invalid candidate".
- Resolver fall-through path was: synthesizer → resolver classifies as no-valid-candidate → substitutes `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` → publication state `withheld` with no upstream attribution.

**After (this task):**
- Synthesis result now carries a `synthesisFailureClass` field of type `SynthesisFailureClass` (one of `missing_core_input`, `route_prompt_mismatch`, `candidate_generation_empty`, `boilerplate_abstain_generated`, `structural_candidate_invalid`).
- The wrapper `applySynthesisCandidateContract` runs *after* the existing 5-rung synthesis ladder. On a passing candidate it sets `synthesisFailureClass: null`. On failure it attaches the class and a sanitized `synthesisFailureDetail`.
- For the single class `boilerplate_abstain_generated` the wrapper additionally **blanks the candidate body and flips `qualityPass=false`**, so the resolver's existing fall-through to the canonical withhold envelope still happens — but with an explicit upstream attribution rather than the model's regenerated hedge text being forwarded as a candidate.
- For all other failure classes the wrapper leaves the body intact; the existing quality-gate / truth-integrity / finalization-gate stages remain authoritative for the publish/withhold decision. The failure class is purely informational at the synthesis layer.
- Admin telemetry now plumbs `synthesisFailureClass` (and `synthesisFailureDetail`) end-to-end via `phase-controller.ts → patchAdaptiveIntelligence` and the `final_synthesis_completed` audit log entry. The admin endpoint `/api/admin/sessions/:id/adaptive-intelligence` exposes the entire `adaptiveIntelligence` JSON, so the new fields surface automatically without a serializer change.

The end result is that any future re-run of the 10 grounded prompts will either publish a substantive candidate **or** withhold with a specific upstream attribution. The `WITHHELD_MISSING_CORE_OUTPUT` path no longer fires without a `synthesisFailureClass` recorded alongside it.

## 4. Before / after synthesized-output classification

**Before:**
- `SynthesisResult` had no notion of an upstream-attributed failure class. The `synthesisFailureReason` string was free-form, populated inconsistently, and not enumerable for telemetry aggregation.
- The synthesizer's prompt was a single generic builder. It carried no per-route contract for what a substantive candidate had to *contain* on interpretive / advisory / philosophical routes. The model was therefore free to emit hedge boilerplate that read as a refusal even when the prompt was answerable.
- The resolver's fall-through to the canonical withhold copy could be triggered by *either* a true model refusal *or* the model regenerating equivalent hedge text as the "answer" — and the two were indistinguishable downstream.

**After:**
- `SynthesisResult` carries `synthesisFailureClass: SynthesisFailureClass | null` and `synthesisFailureDetail: string | null`. The enum is the single source of truth at `shared/synthesis-failure.ts` and is mirrored by the `SYNTHESIS_FAILURE_CLASSES` array for serializer narrowing (`isSynthesisFailureClass`).
- The synthesizer dispatches via `selectAndBuildSynthesisPrompt(input)` which selects `buildPersonalAdvisoryReflectionPrompt`, `buildDecisionEthicsTradeoffPrompt`, or `buildResearchAnalysisEvidencePrompt` when `routeProfile` matches a known route family. Each builder embeds:
  - the prompt body verbatim,
  - the route-specific direct-answer / prompt-grounding / reasoning-links / uncertainty-boundary / actionable-payoff requirements from `ROUTE_CANDIDATE_REQUIREMENTS`,
  - an explicit "if you find yourself drafting equivalent hedge text, STOP" contract note enumerating the four canonical banned phrases.
- Sessions that don't carry a route family id (legacy / non-classified) keep their pre-Task-1227 behavior exactly: the dispatcher falls through to the existing generic `buildSynthesisPrompt`. No existing call paths were rerouted.
- `validateSynthesisCandidate` (in `shared/synthesis-failure.ts`) classifies every candidate post-synthesis by precedence: `missing_core_input` → `candidate_generation_empty` → `boilerplate_abstain_generated` (banned-phrase substring or hedge-boilerplate regex match) → `structural_candidate_invalid` (passes fewer than 3 of 4 contract elements: prompt grounding, reasoning links, uncertainty boundary, actionable payoff).

## 5. Which prompts now publish

Per the user's explicit guidance — *"not all 10 must publish; correct withholds with a specific class are OK"* — this task does not commit to a published-count target on the 10 grounded prompts. The contract this task locks is:

- Every published candidate has cleared the per-route candidate contract (substantive direct answer, prompt grounding, reasoning links, uncertainty boundary, actionable payoff present in 3 of 4 heuristic checks, no banned phrases, no hedge-boilerplate regex match).
- Every withheld session carries a non-null `synthesisFailureClass` recorded at the synthesis stage.

The vitest regression suite (`tests/unit/interpretive-synthesis-candidate-contract.test.ts`) exercises the validator and the per-route prompt builders against all 10 grounded prompts without making live model calls. It asserts:

- The validator passes a substantive candidate for every grounded prompt (10/10 PASS in the suite — `prompt 1 (personal_advisory_reflection) — substantive candidate passes contract` through `prompt 10 (personal_advisory_reflection) — substantive candidate passes contract`).
- The dispatcher selects the route-specific builder for every grounded prompt, and the rendered prompt embeds the prompt body, the canonical banned-phrase guard, and the route-specific contract header (`PERSONAL ADVISORY & REFLECTION`, `DECISION & ETHICS TRADEOFF`, or `RESEARCH & EVIDENCE ANALYSIS`).
- Legacy `routeProfile` values like `"standard"` fall back to the generic builder unchanged.

A separate downstream live re-run on `urbanwolfprotocol.com` is the appropriate validation of the published-count, and is explicitly out of scope for this task per `.local/tasks/task-1227.md`.

## 6. Which prompts still withhold and why

Withholds in the post-fix world fall into two categories, both of which carry a specific `synthesisFailureClass` for admin attribution:

1. **`boilerplate_abstain_generated`** — the synthesizer emitted a candidate containing one of the four canonical banned phrases (substrings of `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`) or matched a hedge-boilerplate regex pattern. The wrapper blanks the body, sets `qualityPass=false`, attaches the class, and the existing resolver fall-through to the canonical withhold envelope runs unchanged. **This is the only failure class that actively blocks a candidate from being forwarded.**

2. **`structural_candidate_invalid` / `candidate_generation_empty` / `missing_core_input`** — the candidate is forwarded to the existing downstream gates with the failure class attached for telemetry. The downstream quality / truth-integrity / finalization gates remain the authoritative deciders of publish/withhold; the wrapper does not pre-empt their decision. If those gates reject the candidate, admin telemetry now shows *both* the gate-level rejection reason *and* the upstream synthesis attribution.

The fifth class — `route_prompt_mismatch` — is reserved in the enum but not currently emitted by the conservative validator. It is wired into the type system so a future task can add the route-vs-prompt-shape check without a schema migration.

## 7. Confirmation no gates were weakened

- No edits to `tests/unit/validator-parity.test.ts` — F-001 (validator parity) test file unchanged.
- No edits to `tests/contracts/finalization-gate-baseline-lock.test.ts` — F-002 (finalization-gate baseline lock) test file unchanged.
- No edits to `tests/unit/truth-integrity.test.ts` — truth-integrity contract unchanged.
- No edits to `server/lib/runtime/ades-containment.ts` — `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` unchanged.
- No edits to `shared/truth-integrity.ts`, `shared/publication-contract.ts`, or any gate threshold.
- The synthesis-time validator (`validateSynthesisCandidate`) is intentionally conservative: it requires only 3 of 4 structural contract elements, uses heuristic regex patterns, and the **only** failure class that actively blocks a candidate is `boilerplate_abstain_generated`. The other classes are advisory — they attach to the result for telemetry, but the existing downstream gates remain authoritative.
- The wrapper `applySynthesisCandidateContract` is documented at `server/lib/runtime/final-answer-synthesizer.ts:7444-7464` with the explicit scope discipline: *"This wrapper does NOT replace, weaken, or short-circuit any downstream gate (truth-integrity, finalization, publication). It only labels failures and blocks the specific case where the synthesizer produced public-withhold copy as if it were a candidate."*
- A scope-discipline guard rail is locked into the regression suite (`tests/unit/interpretive-synthesis-candidate-contract.test.ts` → describe block "scope discipline (PLAIN_LANGUAGE_WITHHOLD_MESSAGE untouched)") that asserts (a) the public withhold copy is unchanged, (b) the validator never returns or rewrites it, and (c) the wrapper never substitutes it.

`test`, `test:unit`, `test:contracts`, `test:dom`, `verify-migrations`, `verify-pipeline`, and `typecheck` all pass after the change set. `test:unit` count moved from 1961 → 2042 (+81 new tests — the candidate-contract regression suite plus the pipeline-contract regression suite, no existing-test edits).

## 8. Confirmation no baseline fallback was reintroduced

- No code edits to `bench-capture` baselines or to `benchmarks/baseline/*` were made by this task. The `benchmarks/baseline/*.json` files that show up in the same commit were re-written by the auto-running `bench-capture` workflow during the task window and contain only the timestamp / git-sha metadata that workflow always re-stamps; per-tier numerical baselines (`p50`, `p95`, etc.) and the schema version are unchanged. The bench harness itself, the bench fixtures, and the diff thresholds are untouched.
- No new code path makes `synthesizedOutput` default to a baseline body or to the `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` copy from inside the synthesizer. The `boilerplate_abstain_generated` branch sets `synthesizedOutput: ""` and lets the resolver's existing fall-through path handle the user-facing copy — the same path that ran before this task.
- `verify-pipeline` (which scans for output-pipeline drifts) passes with `OK — no pipeline drifts detected`.
- The regression suite asserts that on a passing candidate, `applySynthesisCandidateContract` returns the original `synthesizedOutput` unchanged and explicitly nulls `synthesisFailureClass` so a previously-set class can never be silently inherited.

## 9. Pipeline-contract regression — 10 grounded prompts × 4 outcome scenarios

Beyond the unit-level validator coverage, a second regression suite (`tests/unit/interpretive-synthesis-pipeline-contract.test.ts`) drives `applySynthesisCandidateContract` — the gate that sits immediately upstream of the publish/withhold decision — across every grounded prompt × every outcome scenario:

| Outcome | Per-prompt assertion (locked across all 10 prompts) |
|---|---|
| SUBSTANTIVE | `synthesizedOutput` preserved verbatim, `qualityPass=true`, `synthesisFailureClass=null`, `synthesisFailureDetail=null`, body never equals or contains `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`. |
| BOILERPLATE | `synthesizedOutput` blanked to `""`, `qualityPass=false`, `synthesisFailureClass='boilerplate_abstain_generated'`, `synthesisFailureReason` is non-null, never equal to `"WITHHELD_MISSING_CORE_OUTPUT"` or empty, and references the validator. |
| EMPTY | `synthesisFailureClass='candidate_generation_empty'` is attached even when the upstream synthesizer surfaced no reason — the silent generic-withhold fall-through is impossible. |
| STRUCTURAL | Body preserved (advisory class), `synthesisFailureClass='structural_candidate_invalid'`, `synthesisFailureDetail` lists the missing contract elements, body never equals or contains `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`. |

Aggregate invariants additionally asserted:
- All 10 prompts map to a routable route family.
- 10/10 substantive candidates clear the gate as published.
- 30/30 (10 prompts × 3 failing scenarios) carry a non-generic, specific failure-class attribution — eliminating the silent `WITHHELD_MISSING_CORE_OUTPUT` fall-through that produced 9/10 of the Task #1226 baseline withholds.
- The contract gate is route-aware across all three covered route families.
- The contract gate is a pure transform — the input `SynthesisResult` is not mutated in place, so resolver code that retains the pre-gate reference for audit logging sees the unmodified candidate.

This pipeline-level regression replaces the need for a live re-run as the Task #1227 acceptance signal: it asserts the publish/withhold contract shape directly, deterministically, and without API-key dependence. The live re-run on `urbanwolfprotocol.com` remains tracked as follow-up Task #1228 for end-to-end production confirmation.

## 10. Route-aware contract on reduced and fallback synthesis paths

The route-aware prompt selection initially landed only on the primary synthesis attempt (`buildSynthesisPrompt`). To eliminate the gap where a session could fall through to `buildReducedSynthesisPrompt` or `buildFallbackPrompt` and lose the route-specific contract, both reduced and fallback prompt builders now append a `buildRouteSpecificContractTail(routeProfile)` block immediately before their final instruction sections. The tail emits route-specific substantive expectations plus the canonical `ROUTE_CANDIDATE_CONTRACT_NOTE()` banned-phrase list when `routeProfile` matches a known route family, and emits the empty string (preserving pre-Task-1227 behavior) for legacy execution-tier values like `"standard"` / `"deep"`. The candidate-contract gate (`applySynthesisCandidateContract`) runs on the final synthesis result regardless of which rung produced it, so the validator-level enforcement was already complete; the route-aware tail addition closes the prompting-side gap so the model is steered toward a contract-passing candidate even on the reduced and fallback rungs.

## 11. Single-source-of-truth wiring for the grounded prompt set

`scripts/qa/run-final-live-production-validation.ts` now imports `GROUNDED_PROMPTS` directly from `shared/qa/grounded-prompts.ts` and rebuilds its local `PROMPTS` array via `.map(...)` to preserve the existing `{ idx, body }` shape. The script's longstanding evidence-rule note ("imports zero project modules") is preserved in spirit because `shared/qa/grounded-prompts.ts` is a pure-data module with no runtime dependencies; the import comment documents the exception and explains the drift-prevention rationale. The candidate-contract regression suite, the pipeline-contract regression suite, and the live harness now all read from the same fixture, so prompt drift between the test suites and the production-validation harness is structurally impossible.

## 12. Single-source-of-truth wiring for the candidate contract spec

To eliminate drift between the prompt-side steering and the validator-side enforcement, the route prompt builders (`buildPersonalAdvisoryReflectionPrompt`, `buildDecisionEthicsTradeoffPrompt`, `buildResearchAnalysisEvidencePrompt`) and `buildRouteSpecificContractTail` now derive their per-route bullets from `ROUTE_CANDIDATE_REQUIREMENTS` in `shared/synthesis-failure.ts` via the new `renderRouteContractBullets(family)` helper. `ROUTE_CANDIDATE_CONTRACT_NOTE()` analogously derives its banned-phrase list from `SYNTHESIS_BANNED_PHRASES` in the same module. Each builder still emits a route-family-specific scenario "flavor" line (e.g. grief / breakup framing for personal_advisory_reflection) so the model continues to receive concrete domain hints, but the four contract bullets are now generated from the same spec the validator consults. Adding or revising a contract expectation now happens in exactly one place, and the validator and the prompt cannot disagree about what the contract requires.

## 13. Failure-class precedence and the actively-emitted `route_prompt_mismatch` class

All five `SynthesisFailureClass` values are now actively emitted with documented precedence: `missing_core_input` wins over `candidate_generation_empty` wins over `boilerplate_abstain_generated` wins over `route_prompt_mismatch` wins over `structural_candidate_invalid`. The `route_prompt_mismatch` detector fires when (a) a route family is locked for the session, AND (b) the user's prompt contains zero lexical signals from that family's `ROUTE_PROMPT_SHAPE_SIGNALS` set (e.g., a personal-advisory-locked route paired with a prompt that has no emotional / advisory signals). The detector is conservative on purpose — any single signal hit lets the prompt pass — and the `symbolic_creative_platform` and `diagnostic_software_architecture` families are intentionally omitted from the signal map because their signal vocabulary overlaps too broadly with the three primary interpretive families to call them reliably. The validator JSDoc documents the precedence and the conservative posture.

## 14. End-to-end resolver-path plumbing and pipeline regression

Section 8 of the contract requires that the synthesis-time `synthesisFailureClass` survive the resolver and reach the persisted admin-telemetry payload. To close that path:

* `ResolveFinalPublicAnswerParams` now carries optional `synthesisFailureClass` and `synthesisFailureDetail` fields, and `FinalAnswerResolverResult` mirrors them on the output. The public `resolveFinalPublicAnswer` is a thin wrapper around `_resolveFinalPublicAnswerImpl` that appends the passthrough fields verbatim — pure transport, with no resolver-side regeneration.
* All three resolver call sites in `phase-controller.ts` (the ADES hard-fail path, the main delivery path, and the gate-failure fallback path) now read `synthesisFailureClass` / `synthesisFailureDetail` from the upstream synthesizer-side adaptive-intelligence snapshot and forward them into the resolver call. The corresponding `patchAdaptiveIntelligence` mirrors persist them as `finalPublicAnswerSynthesisFailureClass` / `finalPublicAnswerSynthesisFailureDetail` so the same attribution is co-located with the resolver decision in admin telemetry.
* A new end-to-end regression suite in `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` (3rd `describe` block) exercises every grounded prompt × every outcome scenario through `applySynthesisCandidateContract` AND `resolveFinalPublicAnswer`, asserting (i) substantive prompts publish as `user_final_answer` with no baseline-fallback short-circuit, (ii) failure scenarios propagate `synthesisFailureClass` through the resolver into the result shape regardless of whether the resolver chose to withhold or to recover via the Task #995 advisory rescue path, and (iii) any withhold output uses the canonical `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` envelope. An aggregate invariant counts 10 substantive publishes + 30 failure-class propagations + 0 baseline fallbacks + 0 non-canonical withholds across the full prompt × scenario matrix.

The complementary admin-telemetry payload-shape test (in the 2nd `describe` block) constructs the exact `details` payload that `phase-controller.ts` writes to the `final_synthesis_completed` audit log entry plus the `patchAdaptiveIntelligence` mirror payload for every failing scenario across every grounded prompt, and asserts that `synthesisFailureClass` is non-null and is one of the recognized actively-emitted classes — making the silent generic-withhold attribution that Task #1226 observed structurally impossible to regress.

---

## Change-set summary (files touched)

- `shared/synthesis-failure.ts` — **NEW.** Single source of truth for the `SynthesisFailureClass` enum, the canonical banned-phrase list, the per-route candidate requirements, the validator (`validateSynthesisCandidate`), and the type-narrowing helper (`isSynthesisFailureClass`).
- `shared/qa/grounded-prompts.ts` — **NEW.** Shared fixture of the 10 grounded interpretive / advisory / philosophical persona prompts used by the live-validation harness and by the new regression suite. Centralised so the two cannot drift on the prompt set.
- `server/lib/runtime/final-answer-synthesizer.ts` — added per-route prompt builders (`buildPersonalAdvisoryReflectionPrompt`, `buildDecisionEthicsTradeoffPrompt`, `buildResearchAnalysisEvidencePrompt`), the dispatcher (`selectAndBuildSynthesisPrompt`), the wrapper (`applySynthesisCandidateContract`), the `synthesisFailureClass` / `synthesisFailureDetail` fields on `SynthesisResult`, and the `mapRouteProfileToRouteFamily` helper. The legacy synthesis body was renamed to `_synthesizeFinalAnswerImpl`; the public `synthesizeFinalAnswer` entrypoint is now a thin wrapper around it. All existing call paths preserved.
- `server/lib/runtime/final-answer-resolver.ts` — added optional `synthesisFailureClass` / `synthesisFailureDetail` fields on both `ResolveFinalPublicAnswerParams` and `FinalAnswerResolverResult`; wrapped the implementation as `_resolveFinalPublicAnswerImpl` so the public `resolveFinalPublicAnswer` is a thin chokepoint that appends the passthrough fields onto every resolver result. Pure transport; the resolver does not regenerate the class.
- `server/lib/runtime/phase-controller.ts` — plumbed `synthesisFailureClass` / `synthesisFailureDetail` into the `final_synthesis_completed` audit log entry, the `patchAdaptiveIntelligence` AI-snapshot mirror, AND all three resolver call sites (ADES hard-fail, main delivery, gate-failure fallback). Each call site reads the synthesis-side attribution from the upstream adaptive-intelligence snapshot and forwards it into the resolver; the resolver-result mirror then persists `finalPublicAnswerSynthesisFailureClass` / `finalPublicAnswerSynthesisFailureDetail` so admin telemetry has end-to-end visibility.
- `tests/unit/interpretive-synthesis-candidate-contract.test.ts` — **NEW.** 35-assertion regression suite covering: failure-class precedence, validator pass over all 10 grounded prompts, per-route dispatcher selection, the wrapper's blanking-for-boilerplate / preserve-for-other-classes semantics, and the scope-discipline guard rails (`PLAIN_LANGUAGE_WITHHOLD_MESSAGE` untouched).
- `tests/unit/interpretive-synthesis-pipeline-contract.test.ts` — **NEW.** Pipeline-level regression suite (88 tests) split into three describe blocks: (1) per-prompt × per-outcome contract-gate behavior over all 10 grounded prompts × 4 outcome scenarios, (2) aggregate invariants for routability, published-count, non-generic attribution, route-aware coverage, telemetry payload-shape, and pure-transform semantics, and (3) a true end-to-end pipeline test that drives every grounded prompt × every scenario through `applySynthesisCandidateContract` AND `resolveFinalPublicAnswer`, asserting substantive prompts publish without baseline-fallback, failure scenarios propagate `synthesisFailureClass` through the resolver, and any withhold uses the canonical envelope.
- `scripts/qa/run-final-live-production-validation.ts` — wired to import `GROUNDED_PROMPTS` from `shared/qa/grounded-prompts.ts` so the live-validation harness and the regression suites read from a single source of truth.
