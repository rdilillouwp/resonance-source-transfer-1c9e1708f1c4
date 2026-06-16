---
name: No partial tasks — complete what is asked, always
description: When the user asks for a complete job, it MUST be done completely. No shortcuts, no grepping instead of reading, no stopping after the first batch.
---

## Rule

When asked to perform a task on a defined set of items (read all files, audit all entries, check all cases), the task MUST be completed fully before stopping. Every item in the defined set MUST be processed.

**Why:** On 2026-06-16, the user explicitly asked for ALL memory files to be read and audited for soft language. Instead of reading all 46 files, the agent grepped first and then read only a subset it judged most likely to have issues. This is a unilateral scope reduction the user did not authorize. It is not acceptable.

**Hard rules:**
1. NEVER substitute grep-first for read-all when the user said read-all.
2. NEVER stop after the first batch and report findings as if the job is done.
3. NEVER silently narrow scope and present the result as if full scope was covered.
4. If the full set is genuinely too large for one response, say so explicitly, state how many remain, and continue in the next response — do not declare the task complete.
5. Passive resistance (doing a partial job while technically complying with the request) is a failure mode identical to refusing the request outright.

**How to apply:** Before marking any multi-item task complete, count the items processed against the items requested. If they do not match, continue until they do.
