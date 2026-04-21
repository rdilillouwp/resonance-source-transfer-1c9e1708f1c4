# Structural Governance Layer (patent-critical)

## What & Why
The product currently has two effectively-different identities — an
expressive symbolic cognition engine internally, and a deterministic
decision-analysis engine at the user boundary — and they are not separated
by an enforced contract. That mismatch produces the symptoms the user has
been seeing (contradictory states, opaque hardlocks, ad-hoc failure copy)
and, more importantly, it is a patent-defensibility risk before the
May 12, 2026 non-provisional filing deadline (indefiniteness, enablement,
scope confusion).

This task adds a Structural Governance Layer that sits between the existing
Cognitive Engine and the user. It defines the immutable terminal contract
that every run resolves to, the mathematical integrity formula, the audit
trace required for traceability, the determinism + version-locking
guarantees, and the output-boundary rule that prevents internal symbolic
state from leaking unconverted. This is the foundation the Hardlock UX and
the Failure Architecture Features tasks both build on.

## Done looks like
- Every run resolves to a single immutable `TerminalState` object —
  `{ status, integrityScore, confidenceScore, failureReasonCodes?,
  failureSummary?, timestamp }` — written exactly once at finalization
  and locked against further mutation by a `terminalStateLocked` guard.
- Every run also resolves to an `OutputContract` —
  `{ terminalState, deliverable, salvage, scenarios?, nextSteps, audit }`.
  The Cognitive Engine cannot return raw output to the user; everything
  passes through the Governance Engine. If the contract cannot be
  fulfilled, the run hardlocks and emits a `HardlockJustification`
  describing blocking layer / blocking condition / required conditions
  not met.
- An `AuditTrace` is persisted with each run —
  `{ phaseCompletion, integrityComputation, failurePath?, decisionPath }`
  — and is exposed on a server-side endpoint usable by the (future) admin
  diagnostics panel.
- Integrity score is computed by an explicit, documented formula
  (`phaseCompletionRatio*0.4 + contradictionResolutionScore*0.3 +
  evidenceSupportScore*0.3` per doc 4, refined to match what the engine
  actually produces today). The formula is exported as a pure function,
  unit-tested, and referenced from the patent draft.
- The same input under the same `SystemVersion`
  (`{ protocolVersion, governanceVersion, scoringVersion }`) produces
  the same `TerminalState`. Determinism is verified by a property test
  that runs the same fixture twice and asserts equality on the resolved
  contract minus timestamps.
- Every run logs its `SystemVersion` on the session record and on the
  audit trace. Behavior is gated on these versions so future protocol
  changes do not silently invalidate older runs.
- A `validateRunState` consistency validator runs before finalization and
  blocks publication on any logical conflict (e.g. PASS + FAIL flags,
  integrity ≥ threshold but status = FAILED, mismatched
  `output_status` vs `final_status`, etc.).
- Output Boundary Rule enforced: no symbolic / emotional / recursive
  internal field reaches the public payload unless it has been translated
  through `translateToGovernance()` into a structured signal. Enforced by
  the public serializer + a runtime leak-guard in non-prod.
- The Cognitive → Governance translation layer is implemented as an
  explicit function so that the symbolic findings, tone map, identity
  tier, and confidence scalar from the cognitive side are mapped to the
  structured `GovernanceInput` the rest of the pipeline consumes.

## Out of scope
- Salvage Mode, Scenario Fallback, and Next-Best-Question generation
  (they will populate the contract fields delivered here, but they are
  built in the Failure Architecture Features task).
- The "Run Blocked" UI card, Incident Receipt export, language layer
  copy, confidence/integrity chip layout (delivered by the Hardlock UX
  task that depends on this one).
- Failure memory / learning loop.
- Admin diagnostics UI page (this task only exposes the data; the UI
  comes later).
- Changing the underlying analysis logic, reducing integrity-gate rigor,
  or removing the withholding behavior.

## Steps
1. **Define the canonical contract types.** In a single shared module
   define `TerminalState`, `OutputContract`, `AuditTrace`,
   `HardlockJustification`, `SystemVersion`, `FailureCode`,
   `FailureSeverity`, `Deliverable`, `SalvageOutput`, `ScenarioOutput`,
   `NextStep`, `CognitiveOutput`, `GovernanceInput`. Persist
   `terminalState` + `auditTrace` columns on the sessions table; values
   are write-once.

2. **Cognitive → Governance translation layer.** Implement
   `translateToGovernance(cognitive)` and route every Cognitive Engine
   exit through it. Wire the existing finalization gate to read its
   structured reasons from this layer instead of building them inline
   per run.

3. **Integrity formula.** Implement the integrity score as a pure,
   documented, unit-tested function with the documented weights. Replace
   ad-hoc integrity computations with calls to this function.

4. **Terminal-state lock + consistency validator.** Add the
   `terminalStateLocked` guard (write-once mutator + assertion on every
   state mutation path). Implement `validateRunState` and run it before
   the finalization gate emits the contract; refuse to publish on any
   detected conflict.

5. **Hardlock justification.** When the contract cannot be fulfilled,
   produce a `HardlockJustification` and persist it as part of the
   `TerminalState` (`failureReasonCodes` + `failureSummary` are
   populated from this).

6. **Determinism + version locking.** Add `SystemVersion` to every run
   record and to every audit trace. Add a determinism property test that
   replays a fixture under a fixed version and asserts equal contracts
   (ignoring timestamps). Document the determinism invariant in the
   patent-relevant module headers.

7. **Output boundary enforcement.** Update the public serializer to only
   pass through fields that are part of the `OutputContract`. Add a
   non-prod leak-guard that throws if any symbolic / cognitive-only field
   appears in serialized public output.

8. **Audit trace endpoint.** Expose the persisted `AuditTrace` on an
   admin-only endpoint for use by the future diagnostics panel.

9. **Tests.** Unit tests for the contract types, integrity formula,
   translation layer, validator, and hardlock justification builder.
   Integration tests covering: a successful run produces a
   well-formed contract; a hardlocked run emits a justification; the
   determinism replay test passes; the output-boundary leak-guard catches
   a synthetic leak.

## Relevant files
- `shared/schema.ts`
- `server/lib/runtime/finalization-gate.ts`
- `server/lib/runtime/phase-controller.ts`
- `server/lib/runtime/report-state.ts`
- `server/routes.ts`
- `server/storage.ts`
- `server/lib/admin-access-control/public-serializers.ts`
- `server/lib/admin-access-control/middleware.ts`
- `tests/unit`
- `tests/integration`


---

# Hardlock UX and incident receipt repair

## What & Why
When a run hardlocks today, users see `OUTPUT WITHHELD`, `Integrity: 0%`, no
explanation, no recovery action, and the Deep Analysis subpanel keeps animating
"Initializing analysis · 0/2 · 54s elapsed" alongside the terminal failure
state. Export controls are also hidden by default (the recent inline fix
exposes them on `failed`/`error` states, but they still do not produce a
useful incident report). The combined effect — opaque, contradictory, and
non-exportable — destroys trust on the very moment the governance system is
supposed to demonstrate it.

This task makes hardlocked / failed runs understandable, internally
consistent, and exportable as a real Incident Receipt, without changing the
underlying decision to withhold. It is the user-facing layer that consumes
the immutable `TerminalState` contract delivered by the Structural Governance
Layer task.

## Done looks like
- Hardlocked / failed sessions render a single "Run Blocked" card with:
  - Plain-English `failureSummary` (one sentence).
  - Bullet list of `failureReasonCodes` translated to human captions
    (e.g. "Evidence grounding failed", "Phase coverage incomplete",
    "Adversarial contradiction unresolved").
  - Recovery actions: Retry, View / Download Incident Receipt, Send report.
- Deep Analysis / progress / synthesizing subpanels stop on every terminal
  state (`completed`, `failed`, `hardlocked`, `hardlocked_reviewable`,
  `knowledge_gap`, `error`). No spinner, no "Initializing", no "elapsed"
  copy after a terminal status. State-specific labels remain
  (BREACH / GAP / COMPLETE).
- Failed and hardlocked sessions can export a minimal Incident Receipt
  (PDF and TXT) containing exactly: `runId`, `verifyId`, `timestamp`,
  user prompt, terminal status, integrity %, confidence %,
  `failureSummary`, `failureReasonCodes`, suggested next steps.
- Confidence and Integrity render as two distinct chips with hover tooltips
  explaining the difference. Integrity stays as today's signal; Confidence
  is sourced from `TerminalState.confidenceScore` set by the governance
  layer task — no new computation here.
- Step counters in the result header use one format (`Step X of Y`) per the
  language layer in doc 3. Any second hierarchy is removed or clearly
  relabeled.
- All user-facing copy uses the new language layer:
  `OUTPUT WITHHELD` → `Run Blocked`,
  `Integrity: 0%` → `Integrity checks not met`,
  `FAILED` → `Could not complete analysis`.

## Out of scope
- The `TerminalState` contract itself, the OutputContract, AuditTrace,
  integrity formula, determinism guarantees, version locking — these come
  from the Structural Governance Layer task this one depends on.
- Salvage Mode, Scenario Fallback, Next-Best-Question generation — these
  come from the Failure Architecture Features task. This task only renders
  whatever salvage / scenarios / next-step fields already exist on the
  contract (gracefully empty if upstream tasks have not landed yet).
- Admin diagnostics panel.
- Failure memory / learning loop.
- System identity alignment work beyond the language replacements above.

## Steps
1. **Public-status payload exposes the TerminalState.** Update the
   admin-access-control public serializer so the public session-status
   payload includes `failureSummary`, `failureReasonCodes`,
   `confidenceScore` and the structured suggested-next-step array from
   the contract delivered by the governance task. Read-only on the
   client; no schema changes here.

2. **Render the unified "Run Blocked" card on the public result panel.**
   Replace the stacked "LOCKED / Initializing / WITHHELD / Integrity 0%"
   chrome with one card showing summary + reason codes + (optional)
   salvage area + (optional) next-step questions + Retry / Export / Send
   report. Use the language layer copy.

3. **Terminal-state guard for all progress widgets.** Compute one
   `isTerminal` flag at the panel root (already exists for some uses;
   make it the single gate). Every spinner / elapsed / "Initializing" /
   "in progress" string is gated off `!isTerminal`. The Deep Analysis
   subpanel either hides or shows "Stopped" on terminal status.

4. **Confidence chip alongside Integrity.** Add a Confidence chip next to
   the Integrity chip on the result header. Add short tooltips explaining
   what each chip measures.

5. **Step-counter cleanup.** Use the single `Step X of Y` format. Remove
   or relabel duplicate counters so the user sees one hierarchy.

6. **Incident-receipt export path.** Extend the report builder so that on
   `failed` / `hardlocked` / `hardlocked_reviewable` / `knowledge_gap` /
   `error` it produces an Incident Receipt (PDF + TXT) containing exactly
   the fields under "Done looks like". Re-use the existing PDF and TXT
   pipelines. Successful runs continue to export the full report.

7. **Tests.** Component tests for the failure card on each terminal state,
   the terminal-state guard, the chip layout, and the counter format.
   Snapshot tests for the Incident Receipt PDF/TXT structure on a
   simulated hardlocked session payload.

## Relevant files
- `client/src/components/home/comparison-panels.tsx`
- `client/src/components/home/types.ts`
- `client/src/pages/public/home.tsx`
- `client/src/pages/session-runner.tsx`
- `client/src/lib/buildFullRunReport.ts`
- `client/src/lib/exportFullRunPdf.ts`
- `server/lib/admin-access-control/public-serializers.ts`
- `tests/unit`
- `tests/integration`


---

# Failure Architecture Features

## What & Why
With the Structural Governance Layer in place, every run resolves to an
`OutputContract` with slots for `salvage`, `scenarios`, and `nextSteps`.
Today those slots are always empty and a hardlocked run gives the user
nothing usable. This task fills those slots so that no run is a dead end:
even a withheld run returns partial value, alternate-scenario framing
when synthesis fails, and 1-3 narrowed follow-up questions that move the
user forward.

This is the architectural value-add the user has called out as the
single most important upgrade after the governance + UX foundations:
"turn failure into value instead of frustration."

## Done looks like
- **Failure classification** — Every failure is tagged with a
  `FailureCode` (`MISSING_EVIDENCE`, `CONTRADICTION_UNRESOLVED`,
  `INSUFFICIENT_PHASE_COVERAGE`, `LOW_CONFIDENCE_SYNTHESIS`, `TIMEOUT`,
  `INVALID_INPUT`, plus codes for any current internal failure modes the
  enum needs to cover) and a `FailureSeverity` (`SOFT` / `MEDIUM` /
  `HARD`). The mapping is explicit and table-driven.
- **Salvage Mode** — On any non-`HARD` failure (and on `HARD` when at
  least one phase produced validated output) the contract's
  `salvage` slot is populated with `availableInsights`, `unresolvedAreas`,
  and `partialConclusions`. Only validated signals are included.
  Uncertainty is explicitly labeled. Nothing is fabricated.
- **Scenario Fallback** — If synthesis fails but upstream analysis
  exists, the contract's `scenarios` slot returns
  `{ scenarioA: { description, implications },
     scenarioB: { description, implications } }`
  framed as best-case / worst-case interpretations with their tradeoffs.
- **Next-Best-Question Generator** — Every failed / partial run produces
  up to 3 `NextStep` items (`{ question, purpose }`). Each must reduce
  ambiguity and address the run's primary failure cause; questions are
  generated from the structured failure code + the user's original
  prompt, not free-form.
- **Severity-driven UX behavior** — `SOFT` shows the salvage block as a
  provisional answer, `MEDIUM` shows the scenarios block, `HARD` shows
  only the failure card + (when available) salvage. Wired through the
  contract — the UI consumes `severity` and the populated slots without
  branching on raw codes.
- **Per-phase timeout handling** — Every phase has a max-time bound;
  exceeding it marks the phase as `TIMEOUT` (degraded signal, not a
  hard failure) and contributes a `MISSING_EVIDENCE` /
  `INSUFFICIENT_PHASE_COVERAGE` reason code rather than a generic
  `failed`. Prevents false hardlocks from slow LLM calls.
- **Failure memory** — Each terminal failure persists a
  `{ inputPattern, failureCode, resolutionSuccess }` record. The memory
  table is queryable and is used by the next-best-question generator to
  prefer phrasings that have historically resolved similar failures.
  No PII; pattern hashing only.
- **Tests** — Each feature has unit tests for its generator and
  integration tests proving the contract slots are populated correctly
  on representative failure traces.

## Out of scope
- The `OutputContract`, `TerminalState`, integrity formula, determinism,
  and version-locking — they come from the Structural Governance Layer.
- The "Run Blocked" UI card layout, Incident Receipt export, language
  layer, confidence/integrity chips, counter cleanup — they come from
  the Hardlock UX task. (This task ensures the contract slots are
  populated; the UI task renders them.)
- Admin diagnostics page.
- System identity alignment / language-simplification toggle.
- Modifying the existing analysis logic or relaxing integrity gating.

## Steps
1. **FailureCode + FailureSeverity registry.** Define the enum and the
   code-to-severity mapping in one module. Convert every place in the
   finalization pipeline that emits a string reason today to instead
   emit one of these codes (with backwards-compatible mapping for any
   legacy values still in use).

2. **Salvage extractor.** Add an extractor that walks completed phase
   outputs and the structured evidence pool, picks signals that passed
   their per-phase validation, and packages them as `availableInsights`
   / `unresolvedAreas` / `partialConclusions`. Clearly labels every
   conclusion with its supporting phase + confidence.

3. **Scenario builder.** When synthesis fails but analysis exists, run a
   bounded prompt that asks the model for best-case / worst-case
   interpretations of the validated signals plus their tradeoffs. Output
   conforms to `ScenarioOutput`. Falls back to "scenarios unavailable"
   if the bounded call itself fails — never fabricates.

4. **Next-best-question generator.** From `(userInput, failureCode,
   missingSignals)` produce up to 3 narrowed clarifying questions, each
   with a one-line purpose. Limit to questions that would change the
   integrity computation if answered.

5. **Per-phase timeouts.** Add a max-time bound per phase (configurable
   env var with sane default). On timeout, mark the phase `TIMEOUT`,
   capture elapsed ms in the audit trace, and feed the structured code
   into the failure classification step rather than the legacy "failed"
   path.

6. **Failure memory store.** Persist
   `{ inputPattern (hashed), failureCode, resolutionSuccess }` on every
   terminal run. Add a small read API used by the next-best-question
   generator. No raw input stored; pattern is a deterministic hash plus
   a small set of structural features (length bucket, question count,
   etc.).

7. **Wire severity into the contract.** Ensure the populated
   `salvage` / `scenarios` / `nextSteps` slots respect the
   severity-driven behavior. The UI task consumes the slots; this task
   guarantees they are populated correctly per severity.

8. **Tests.** Unit tests for the registry, extractor, scenario builder,
   next-best-question generator, timeout marker, and memory hash. End-
   to-end integration covering: a SOFT failure produces a salvage block;
   a MEDIUM failure produces scenarios; a HARD failure produces only the
   failure card; a slow phase becomes a TIMEOUT (not a generic failure)
   and the contract still resolves.

## Relevant files
- `shared/schema.ts`
- `server/lib/runtime/finalization-gate.ts`
- `server/lib/runtime/phase-controller.ts`
- `server/lib/runtime/report-state.ts`
- `server/storage.ts`
- `server/routes.ts`
- `tests/unit`
- `tests/integration`
