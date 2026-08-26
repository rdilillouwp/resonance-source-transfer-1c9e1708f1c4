# Retained historical benchmark fixtures

Most directories under `benchmarks/competitive/runs/` are generated run
output and remain ignored. The two allowlisted snapshots are retained because
`tests/unit/benchmark/orchestrator.test.ts` uses them as provider-free,
database-free contract fixtures:

- `post-2625/` — legacy provenance and output snapshot used by the placeholder
  detection checks.
- `control-20260802T042751Z-97c6faa2/controlled-outputs/` — the three
  abandoned-session records used by the collector-state contract checks.

These files are historical evidence, not new benchmark inputs. Do not update,
regenerate, or replace them as part of a benchmark run. If the contract test
stops using one of these snapshots, remove its narrow `.gitignore` exception
and delete the obsolete fixture in the same change.