# RESONANCE Unified Benchmark

This is the only active external product/competitive benchmark runner. The admin Internal Regression Harness remains a separate, non-comparable engineering tool.

It performs one opening inspection, starts and owns the RESONANCE application when `--server-mode managed` is selected, submits every RESONANCE order through `POST /api/public/run`, reads the canonical delivery from `/api/sessions/:id/public-response`, verifies the immutable published bytes through `/api/sessions/:id/output-provenance`, collects comparison-model answers, and then applies the approved blind judge panel.

## Sections

1. **Historical comparison** — the exact seven locked legacy questions, with stable IDs, order, wording, and catalog hash.
2. **Real-life application** — the approved 25-question `naturalistic-v1` set, imported without rewriting prompt bodies.
3. **Judges** — the same dual-judge contract applied to completed answers from both sections. Answer quality and RESONANCE publication status are reported separately.

## Scale

There are no canary, smoke, or pilot execution modes. A smaller run uses the same runner with parameters such as `--fixture`, `--limit`, `--repetitions`, `--concurrency`, and `--early-stop-failures`.

```bash
npm run benchmark -- \
  --sections historical,real-life \
  --models resonance,gpt-5,claude-sonnet-4-5 \
  --repetitions 1 \
  --concurrency 3 \
  --server-mode managed \
  --invite-codes "$BENCHMARK_INVITE_CODES"
```

The runner does not publish or deploy.
