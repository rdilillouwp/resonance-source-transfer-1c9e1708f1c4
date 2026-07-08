---
name: Terminal-writer scanner by-reference payload blind spot
description: check-terminal-writer-uniqueness.ts cannot see terminal-column writes when the payload object is built as a variable and passed by reference to .set()
---

`scripts/check-terminal-writer-uniqueness.ts`'s `TERMINAL_COLUMN_PATTERNS`
detection only recognizes inline object-literal `field: value` syntax
written directly inside a `.set(...)` call's own parens. If a function
builds a payload object earlier (e.g. `const failureFields = {...}`) and
then calls `.set(failureFields)` by reference, the scanner's payload-scope
bracket-tracking never sees the field names, so a real terminal-status /
publicationState write can go completely undetected — no ledger entry
required, no flag raised, even for a brand-new future write of this shape.

**Why:** Found when an independent QA pass on Task #2321 manually located
`markSessionFailedWithRetry` in `server/storage.ts` writing terminal columns
via exactly this by-reference pattern, while the scanner reported a clean
`ALLOWED_PREFIXES`-free pass with that site completely unlisted.

**How to apply:** Any audit or refactor of this scanner (or a similar
static-analysis "no off-path writer" tool) must not treat "unlisted site ⇒
scanner would have caught it" as true. When enumerating write sites by hand,
grep for `.set(` calls where the argument is a bare identifier (not an
inline `{`), not just for inline literals — then trace that identifier back
to its declaration to see what columns it actually sets. This blind spot is
currently accepted and documented in-repo rather than fixed at the
detection-engine level (fixing it is a separate, larger scanner-rewrite
task, not a per-write-site classification task).
