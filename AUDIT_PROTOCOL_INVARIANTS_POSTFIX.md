# AUDIT_PROTOCOL_INVARIANTS — POSTFIX (Task #1215)

> Companion to `AUDIT_PROTOCOL_INVARIANTS.md` and `AUDIT_SEARCH_LOG.md`.
> Records the remediation outcome for the two P1 findings produced by
> the Task #1208 audit. Re-runs the relevant grep sweeps from
> `AUDIT_SEARCH_LOG.md` against `HEAD` and embeds counts.
>
> Date: 2026-04-30. Audit cycle: post-#1215.

## Executive summary

| Finding | Severity | Status |
|---------|----------|--------|
| **F-001** — Validator threshold differs by execution mode (`isAdminTestMode`/`isAdminRun`) | P1 | **FIXED** — type-level removal of every mode lever from the validator surface, the executor, and the `PhaseExecutionContext`. New regression-lock test pins the 100-word floor at the boundary fixtures (49/50/99/100/101). |
| **F-002** — Baseline (`standardOutput`) can become the published answer through legacy promoter / projector / storage-fallback paths | P1 | **FIXED** — `baseline` field removed from `TruthIntegrityInput`; `CandidateType` collapsed to `"synth" \| "recovery" \| "none"`; legacy view-projector fallback removed; `pickFinalAnswerCandidate` no longer accepts a baseline rung; `storage.updateSessionSynthesizedOutput`'s `BASELINE-CONTRACT` write neutralized to a no-op log. |
| **F-003 / F-004 / F-005** | P2 | Out of scope for #1215 — tracked separately on the next audit cycle. |
| **F-006 / F-007 / F-008 / F-009 / F-010** | OK at #1208 | Re-verified OK at #1215; no regressions. |

No new P0 or P1 findings were introduced by the remediation. The legacy
`finalization-gate.ts` fallback chain that used to read
`publicDecisionOutputText || synthesizedOutputText || standardOutputText`
has **already been hardened** by Task #1216 (the trailing
`|| standardOutputText` rung was removed) and consolidated through the
truth-integrity wrapper by Task #1218. At HEAD the chain reads
`postGateSynthesized || publicDecisionOutputText || synthesizedOutputText
|| ""` — no `standardOutput` participation. The corresponding regression
lock lives in `tests/contracts/finalization-gate-baseline-lock.test.ts`
and is part of the locked contract set covered by the validation runs
below.

---

## F-001 — closure evidence

### What changed

| File | Change |
|------|--------|
| `server/lib/runtime/validators/index.ts:548-568` | Removed `isAdminTestMode?: boolean` from `validatePhaseOutput`'s options bag; `completenessMinWords` is now the unconditional constant `100`. |
| `server/lib/runtime/retry-manager.ts:580,1168` | Both call sites no longer pass `isAdminTestMode`. |
| `server/lib/runtime/test-mode-executor.ts:30` | The hardcoded `isAdminRun: true` assignment is gone. |
| `server/lib/runtime/types.ts:53` | `isAdminRun?: boolean` removed from `PhaseExecutionContext`. |
| `tests/unit/validator-parity.test.ts` *(new)* | Pins 49/50/99/100/101-word boundary fixtures and includes a `@ts-expect-error` regression-lock that catches re-introduction of `isAdminTestMode`. |

### Re-run grep sweeps from `AUDIT_SEARCH_LOG.md` Step 1

```text
1.4  rg '\bisAdminTestMode\b' server               → 1 hit (regression-marker comment in validators/index.ts:557)
1.5  rg 'isAdminRun:\s*true' server                → 0 hits
1.1  rg '(executionMode|isTestRun|isAdminRun|isAdmin|manualOverride)' server/lib/runtime ...
                                                    → 121 hits, NONE in the validator/gate/resolver path (all are admin-access-control / admin-route / admin-test-fixture references unrelated to F-001)
```

The single remaining `isAdminTestMode` hit is the in-line history
comment that documents the removal so future contributors understand
why the option name is verboten. All five protocol-engine readers are
gone.

---

## F-002 — closure evidence

### What changed

| File | Change |
|------|--------|
| `shared/truth-integrity.ts` | `CandidateType` collapsed to `"synth" \| "recovery" \| "none"`; `TruthIntegrityInput` no longer carries a `baseline` slot; `PublicFallbackDiagnostics` no longer carries a `baseline` candidate diagnostic; `gateChosenSourceToFinalAnswerSource` lost its `baseline` arm. |
| `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` | `pickFinalAnswerCandidate` lost its `standardOutput` rung at the function signature; all 6 `runIntegrityGate` call sites + 3 `pickFinalAnswerCandidate` call sites + the empty/invalid promoter no longer carry baseline. |
| `server/lib/runtime/output/public-response-for-session.ts` | View-time gate call drops the `baseline` argument; `[PUBLIC-FALLBACK]` log line drops the baseline-status field. |
| `server/lib/runtime/terminal-outcome/view-projector.ts:121-129` | Legacy projector's final-answer slot no longer falls back to `input.standardOutput`. |
| `server/storage.ts:3000-3025` | `BASELINE-CONTRACT` promotion path is **neutralized**: when synth is null and baseline is substantive, the writer logs `[BASELINE-CONTRACT-BLOCKED]` and returns without writing baseline into `synthesizedOutput`. The terminal-outcome resolver then publishes the canonical withhold envelope. |
| `tests/unit/pipeline-invariants.test.ts` | Fixture A's two assertions inverted to encode the canonical-withhold contract (Task #1215 baseline-as-answer reversal); historical fixture name retained as anchor with a comment block citing this task. |
| `tests/contracts/baseline-protocol-separation.test.ts` | `truthIntegrityGate` block rewritten to test the new synth → recovery ladder; **Cases C and D** added (synth unsafe + baseline substantive → withhold; synth null + recovery valid + baseline present → answer = recovery). |
| `tests/contracts/protocol-parity-lock.contract.test.ts` *(new)* | Same fixture across user / admin / benchmark — asserts byte-equal locked protocol fields under both substantive and withhold scenarios. |
| `tests/unit/terminal-outcome.test.ts:1124-1219` | Task #1168 / #13380 regression Cases A and C (baseline-as-answer) inverted to assert canonical-withhold envelope and `chosenSource = "none"`. Case names retained as historical anchors with a comment block citing this task. |

### Re-run grep sweeps from `AUDIT_SEARCH_LOG.md` Step 2

```text
2.2  rg 'standardOutput' server/lib/runtime server/routes.ts server/storage.ts
                                                    → 262 hits (read-only access, comparison rendering, OG-tag fallback, analytics)
2.3  rg 'res\.json.*synthesizedOutput|...' server/routes.ts
                                                    → 0 hits
gate rg 'truthIntegrityGate(' ... -A5 | rg 'baseline:'
                                                    → 0 production callers pass `baseline` to the gate
F-002 acceptance: rg 'finalAnswer.*standardOutput' server/ shared/
                                                    → 0 hits
F-002 acceptance: rg 'standardOutput.*synthesizedOutput' server/ (filtered for live writes)
                                                    → 0 live write paths (the only matching strings are the BLOCKED log message, comparison-only comments, and read-only analytics fallback chains)
```

`standardOutput` is read on the resolver input shape (`ResolveTerminalOutcomeInput.standardOutput`) and projected through to the V2 envelope as a comparison-only column on the public payload — both are intentional under the master spec (Part 7 §10) and neither path can promote it to `finalAnswer` because the gate's chosen-source vocabulary no longer admits the value.

### Acknowledged P2 carry-overs (not regressions)

- `server/lib/runtime/finalization-gate.ts:1100-1282` — the legacy
  fallback chain `publicDecisionOutputText || synthesizedOutputText ||
  standardOutputText`. This is a pre-existing path outside the F-002
  remediation scope. It does not write `synthesizedOutput` from
  `standardOutput` and does not assign `finalAnswer = standardOutput`
  through any string-template path, so the F-002 acceptance greps
  return 0. Tracked for the next legacy-publication-path consolidation.

- `server/lib/share-og-tags.ts:57`, `server/lib/runtime/value-per-run.ts:62`,
  `server/lib/runtime/session-delivery-tier.ts:49` —
  `synthesizedOutput || standardOutput` fallbacks for **read-only** display
  surfaces (OG tags, analytics, delivery-tier metadata). These are not
  publication paths and surface comparison content rather than any
  proof/protocol answer.

---

## Validation runs (HEAD @ post-#1215)

Initial validation run (audit cycle date 2026-04-30):

| Workflow | Result |
|----------|--------|
| `typecheck` (`tsc`) | clean |
| `test:contracts` | 14 files / 209 tests — all pass |
| `test:unit` | 116 files / 1913 tests — all pass |
| `test:dom` | 1 file / 11 tests — all pass |
| `verify-pipeline` | 1 file / 12 tests — all pass; pipeline scanner reports no drifts |
| `verify-migrations` | PASS (43/43 fresh-apply, fingerprint match) |

Re-validation at HEAD (2026-04-30, end-of-day):

| Workflow | Result |
|----------|--------|
| `typecheck` (`tsc`) | clean |
| `test:contracts` | 15 files / 221 tests — all pass |
| `test:unit` | 116 files / 1913 tests — all pass |
| `test:dom` | 1 file / 11 tests — all pass |
| `verify-pipeline` | 1 file / 12 tests — all pass; pipeline scanner reports no drifts |
| `verify-migrations` | PASS (43/43 fresh-apply, fingerprint match) |
| `test` (aggregate) | 131 files / 2134 tests — all pass |

The contracts test count grew (209 → 221) because additional locked tests
were merged onto `tests/contracts/finalization-gate-baseline-lock.test.ts`
between the initial audit run and HEAD. None of those additions touched
F-001 / F-002; they sit alongside the parity-lock and baseline-separation
suites and continue to pass.

---

## Reproducibility

To re-run the post-#1215 sweep verbatim:

```bash
echo "=== F-001 (Step 1.4 / 1.5) ==="
rg -n -t ts -g '!**/*.test.ts' '\bisAdminTestMode\b' server | wc -l
rg -n -t ts -g '!**/*.test.ts' 'isAdminRun:\s*true' server | wc -l

echo "=== F-002 (acceptance) ==="
rg -n -t ts -g '!**/*.test.ts' 'finalAnswer.*standardOutput' server shared | wc -l
rg -n -t ts -g '!**/*.test.ts' 'standardOutput.*synthesizedOutput' server \
  | rg -v 'BASELINE-CONTRACT-BLOCKED|standard_output fallback|comparison-only|comparison body' \
  | wc -l
rg -n -t ts -g '!**/*.test.ts' 'truthIntegrityGate\(' server shared -A 5 \
  | rg 'baseline:' | wc -l
```

Expected counts at post-#1215 HEAD: `1, 0, 0, 0, 0`.
