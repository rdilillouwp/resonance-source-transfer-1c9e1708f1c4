# benchmarks/

This directory is the canonical home for the benchmark harness baseline
and contract introduced by Task #912.

- `fixtures/v1/` — frozen fixture suite (3 prompts × 2 modes = 6 runs).
- `baseline/` — the captured reference reports every downstream task
  diffs against.
- `CONTRACT.md` — the rules every downstream speed / correctness task
  must follow. Read this first.

The harness and diff tool live in `scripts/benchmarks/`:

- `tsx scripts/benchmarks/run-suite.ts --output benchmarks/baseline`
  captures (or recaptures) the baseline.
- `tsx scripts/benchmarks/diff-reports.ts benchmarks/baseline <candidate>`
  enforces the contract.

See `CONTRACT.md` for the full lifecycle.
