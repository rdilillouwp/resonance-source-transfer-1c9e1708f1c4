# V1 Decision-Logic Read Migration Report — Task #1263

## Objective
Remove all remaining direct V1-mirror reads (`finalPublicAnswer`,
`finalPublicAnswerSource`, `publicationState`) from the four decision-logic
files so that V2 `terminalOutcome.finalAnswer` is the sole runtime authority.
Decision-logic must NOT import the canonical accessor
(`getCanonicalFinalAnswer*`) — instead it reads off the local V2 envelope.

## Files in scope
- `server/lib/runtime/final-answer-resolver.ts`
- `server/lib/runtime/phase-controller.ts`
- `server/lib/runtime/finalization-gate.ts`
- `server/lib/runtime/terminal-authority.ts`

## Audit-flagged sites (5 total) and resolution

All five sites flagged in the 2026-05-03T04:12 audit had already been
migrated by prior tasks in this stream (#1257, #1260, #1262) before this
task started. Current state after task #1263 verification:

| # | File | Line(s) | Prior shape | Current shape |
|---|---|---|---|---|
| 1 | finalization-gate.ts | ~196 | `(ai.finalPublicAnswer as string\|null) \|\| ""` | `_readV2FinalAnswer(ai)` (local helper, bracket-access on `terminalOutcome`) |
| 2 | finalization-gate.ts | 1654 | `(sessionAI.finalPublicAnswerSource as string) ?? undefined` | `_readV2FinalAnswerSource(sessionAI) ?? undefined` |
| 3 | finalization-gate.ts | 1714 | `(sessionAI.finalPublicAnswer as string\|null) ?? session?.synthesizedOutput ?? ""` | `_readV2FinalAnswer(sessionAI) ?? session?.synthesizedOutput ?? ""` |
| 4 | phase-controller.ts | 1433 | `_qgFinalPublicAnswer = _qgAi.finalPublicAnswer as string` | inline `_qgEnv = (...).terminalOutcome; _qgEnv?.finalAnswer` |
| 5 | terminal-authority.ts | 205-206 | `fpa = (ai.finalPublicAnswer as string \| null) \|\| ""` | `env = (...).terminalOutcome; env?.finalAnswer` |

Every site reads strictly off `terminalOutcome.*` (V2 envelope) and never
on the legacy V1 mirror fields. The local `_readV2*` helpers in
finalization-gate.ts use bracket access (`obj[key]`) on `terminalOutcome`,
which intentionally does not match the static guard's
`\.terminalOutcome\??\.finalAnswer\b` dot-access regex (decision-logic
files are not on that allowlist).

## Canonical-helper imports
Verified zero imports of `getCanonicalFinalAnswer`,
`getCanonicalFinalAnswerSource`, `getCanonicalPublicationState`, or
`getCanonicalFinalAnswerTagged` in the four decision-logic files.

## Two `v1-read-allow:` markers retained
`server/lib/runtime/terminal-authority.ts` lines 382-386 and 486-488.
Both annotate the same shape:
```ts
changedFields.push("adaptiveIntelligence.finalPublicAnswer");
```
These are **string-literal audit-log labels**, not reads. They go into the
`details.changedFields` array of the `terminal_authority_applied` audit-
log entry for downstream observability tooling that consumes dotted field
paths. The static guard's `\.adaptiveIntelligence\.finalPublicAnswer\b`
regex matches inside the literal but no member access occurs at runtime.
We keep the dotted label (audit-log consumers depend on the format) and
the explanatory `v1-read-allow:` markers placed by Task #1260.

## Validation matrix

| Workflow | Result |
|---|---|
| `npm run check` (typecheck) | PASS — clean |
| `verify-migrations` | PASS — fingerprint match, 0 failures |
| `verify-output-pipeline` + pipeline-invariants | PASS — 12/12 |
| `test:contracts` | PASS — 15 files / 221 tests |
| `test:dom` | PASS — 1 file / 11 tests |
| `test:unit` | PASS — 143 files / 2366 tests |
| `test` (full) | PASS — 158 files / 2587 tests |

### Targeted guard tests
- `tests/unit/v1-direct-read-static-guard.test.ts` — PASS
- `tests/unit/task-1262-reader-authority-sweep.test.ts` (Stream C ratchet)
  — PASS (decision-logic file lists assert `.toEqual([])` for both direct
  V1 reads and canonical-helper imports; ratchet baseline is now zero for
  the four files in scope)
- `tests/unit/v1-v2-byte-identity-fixtures.test.ts` — PASS (V1↔V2 parity at
  the persist-terminal-outcome chokepoint)
- `tests/unit/terminal-authority.test.ts` — PASS
- `tests/unit/canonical-final-answer.test.ts` — PASS

## Publish matrix — NOT RUN (operator required)
The live 10-prompt prod publish matrix is a runbook step against the prod
environment and is **not executable from this task-agent isolated
environment**. This task does NOT claim a 5/5 PASS result; the matrix
status is pending operator execution before promotion.

The in-repo locks that prove V1 ≡ V2 at the persist chokepoint (and have
all PASSED in this task) are:
- `tests/unit/v1-v2-byte-identity-fixtures.test.ts` (V1↔V2 byte parity at
  the persist-terminal-outcome writer)
- `tests/unit/v1-direct-read-static-guard.test.ts` (no V1 reads outside
  the file allowlist)
- `tests/unit/task-1262-reader-authority-sweep.test.ts` (decision-logic
  ratchet: zero direct V1 reads, zero canonical-helper imports)

The operator should re-run `tools/publish-matrix-runner.ts` against prod
and confirm 5/5 PASS before promoting.

## Out of scope (per task spec, untouched)
- Non-decision-logic V1 reads in `client/src/pages/admin/ip-assessment.tsx`,
  `server/lib/runtime/artifact-for-session.ts`,
  `server/lib/runtime/system-evolution-hook.ts`,
  `server/routes.ts:7187/7208` — owned by other follow-ups.
- Canonical accessor implementation, `FORCE_V1_FALLBACK` flags,
  `persist-terminal-outcome.ts` writer, source-label invariants,
  V1↔V2 parity invariant body.

## Net source change in this task
The bulk of the migration was already in place from #1257/#1260/#1262.
Task #1263's net source change is zero lines: verification confirmed the
contract holds without further code edits. This report is the deliverable.
