---
name: Check for existing sections before appending to an append-only audit ledger
description: A gitignored append-only ledger can already contain a section for the same task ref from a prior/interrupted run; always grep for the task's own header before writing a new section.
---

Before appending a new `## Task #NNNN` section to an append-only audit ledger (e.g. `.local/audits/runtime-fix-verification-ledger.md`), grep the file for that exact task-ref header first. Isolated task-agent runs on the same task ref can be retried or re-dispatched, and a prior attempt's output may already be present even if the current session's own history shows no memory of writing it.

**Why:** In one run, a full 18-row `## Task #2281` section already existed in the ledger from an earlier (compressed-away) attempt. A fresh pass re-did all the verification work and appended a second, differently-worded `## Task #2281` section rather than checking first — producing two contradictory audits of the same 18 items in one file. Wasted a full session of re-verification and had to be resolved by deleting the duplicate.

**How to apply:** Run `grep -n "^## Task #<ref>"` (or equivalent) against the ledger before starting the verification work, not just before the final append. If a section already exists, read it fully and decide whether to trust it, refine it in place, or note the discrepancy — do not blindly append a second competing section.
