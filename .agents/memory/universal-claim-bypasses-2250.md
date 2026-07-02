---
name: Universal-intent audit — confirmed chokepoint bypasses
description: Specific undocumented bypasses found in code that claims to be "the only place"/"single chokepoint" for terminal status, the publication matrix, and body arbitration. Full report at .local/reports/universal-intent-vs-applied-audit.md.
---

## Rule
Comments claiming "single chokepoint" / "the only place X is enforced" / "every call site" in this codebase have repeatedly turned out to be true for the *intended* call sites but false in the literal sense — a narrow, easy-to-miss write path exists outside the claim. Treat these claims as a hypothesis to re-verify with a call-graph search, not as fact, whenever behavior near that subsystem changes.

**Why:** A dedicated mechanism-agnostic sweep (2026-07-02) found 6 confirmed instances of this pattern in one pass, in addition to the two already known (vanilla-baseline system prompt, lockedRouteFamily authority — see their own topic files). The pattern recurs because "single chokepoint" claims get validated once against the sites known at the time, then new write paths get added elsewhere without anyone re-checking the original claim.

## Confirmed open bypasses (not yet fixed, as of 2026-07-02)

- **`writeCanonicalTerminalStatus`** (`four-layer-contract.ts:396`) claims to be the single chokepoint for "every terminal [status]" path. Bypassed by: `server/routers/benchmarks.ts` (multiple `updateBenchmarkRun`/status writes), `server/routes.ts:4251` (raw SQL `UPDATE phase_executions`), `server/index.ts:810` (`updateSessionStatus("interrupted")` on boot crash-recovery). `legacy-fallback.ts` is a documented/flagged legacy path, not a hidden one.
- **`assertCanonicalCombination`** (`storage.ts:201`, "the only place the matrix is enforced") — `storage.ts:226` documents 3 known side-door writers, but `updateSessionArtifactDocument` (`storage.ts:7266`) is a 4th, undocumented raw `db.update(sessions)` that skips the check entirely.
- **Truth-integrity body arbitration** (`ades-containment.ts:516`, "the only place" the publish body is decided) — `phase-15b-executor.ts:142` writes `synthesizedOutput` directly to the sessions row *before* arbitration runs; a crash between that write and finalization leaves an unarbitrated body on record.

## How to apply
Before trusting a "single chokepoint"/"only place" comment for a write path you're about to add or modify, grep the whole repo (not just the file's own module) for other writers of the same field/table, the way this audit did — the claim's own file often does *not* list every exception.
