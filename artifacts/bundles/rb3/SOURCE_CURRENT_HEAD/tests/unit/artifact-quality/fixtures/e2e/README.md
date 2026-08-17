# Artifact-quality e2e fixtures (Task #963)

Each `*.json` file is a `RunContext` fixture derived from a recorded session
trace under `attached_assets/`. The fixtures are intentionally
hand-curated copies of the public-safe summary that
`server/lib/runtime/output/artifact-for-session.ts` would derive from a
live session — that derivation is not run inside unit tests because it
requires a live database connection.

Each fixture additionally carries a `_source` block (sessionId + the
`attached_assets/...` path it was derived from) so reviewers can trace
every value back to a real run. The `_source` block is stripped before
the context is passed to `buildArtifact`.

Coverage required by the task:

| File                              | publicationState | routeFamily              |
| --------------------------------- | ---------------- | ------------------------ |
| `certified-decision-944.json`     | CERTIFIED        | decision                 |
| `advisory-decision-962.json`      | ADVISORY         | decision                 |
| `withheld-cross-phase-10427.json` | WITHHELD         | decision                 |
| `ethics-withheld-9998.json`       | WITHHELD         | ethics_tradeoff          |
| `structured-uncertainty-942.json` | ADVISORY         | structured_uncertainty   |

Refresh procedure: when a new representative session is captured, dump it
with `scripts/dump-lodge-session.mjs` (or the same DB query pattern),
then translate the resulting `session-view.json` into a `RunContext` here
and update the table above.
