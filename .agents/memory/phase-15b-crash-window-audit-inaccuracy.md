---
name: Phase-15b crash-window audit inaccuracy
description: An audit claimed a raw pre-arbitration synthesizedOutput write existed in phase-15b-executor.ts; verification found it never wrote that field. Note the resolution pattern used.
---

An earlier audit report claimed `phase-15b-executor.ts` performed a raw
`db.update(sessions).set({ synthesizedOutput: ... })` write before
truth-integrity arbitration, creating a crash-window risk. Direct code
reading showed the raw update there only ever wrote diagnostic/behavioral
fields (symbolStack, toneCode, archetypePrediction, behavioralSignals,
researchCitations, engagementScore, conversionScore, resonanceRating,
updatedAt) — never `synthesizedOutput`/`standardOutput`.

**Why this matters:** audit reports in `.local/reports/` can describe a
past or hypothetical state of the code, not the current one. Always verify
the specific line/claim against current code before treating an audit
finding as ground truth for a fix task.

**How to apply:** when a task is derived from an audit gap and the literal
bug can't be found, don't force a fix onto code that doesn't have the bug.
Instead: (1) document the drift explicitly in the completion report, (2) add
a defense-in-depth guard that makes recurrence impossible (here: a
TypeScript type — `Omit<typeof table.$inferInsert, "field1" | "field2">` —
on the specific raw-write call site) so future edits fail `tsc` instead of
silently reintroducing the risk, and (3) add a regression test that pins
the invariant. This satisfies "done looks like" language even when the
originally-described bug doesn't literally exist.
