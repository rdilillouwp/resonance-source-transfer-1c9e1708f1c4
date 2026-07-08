---
name: Answer-discard authority scanner scope
description: What the answer-discard-sites structural scanner covers, why new discard authorities keep appearing undetected, and how the ledger is maintained.
---

The codebase has repeatedly grown new, independent places that null/wipe/replace a candidate final-answer field outside the canonical `authorizeAnswerDiscard` contract (`shared/truth-integrity.ts`) — each prior sweep found one, fixed it, and ledgered the rest as reviewed not-applicable, but the next sweep still found a fresh one elsewhere.

`tests/unit/audits/answer-discard-sites.test.ts` + `answer-discard-sites.json` is a structural (not semantic) scanner: it regex-matches assignment expressions against a fixed field list across a fixed set of root paths, then requires every match to be either (a) proven to call `authorizeAnswerDiscard` nearby, or (b) checked into the JSON ledger with a reviewed justification.

**Why:** `authorizeAnswerDiscard` is pure (log + return only, no throw/side effect), so routing a discard through it costs nothing behaviorally — the risk is purely that a new discard site is invisible to the block-reason contract, not that it changes behavior. The scanner's job is to make invisibility structurally impossible, not to validate that any given discard decision is *correct*.

**How to apply:** the scanner's coverage is only as good as its `targetFields` list and root paths (as of the latest expansion: `synthesizedOutput`, `standardOutput`, `finalPublicAnswer`, `publicDecisionOutput`, `protocolOutput`, scanned under `server/lib/runtime/`, `server/routers/`, and `server/routes.ts`). It cannot catch discards expressed as `delete obj.field` (different expression shape than assignment) or fields outside the list — those must be found by manual sweep and ledgered by hand, or the field list broadened. When adding a new answer-carrying field or a new server root, re-run the sweep rather than assuming the existing ledger is exhaustive for the new surface.
