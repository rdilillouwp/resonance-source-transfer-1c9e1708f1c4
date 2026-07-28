#!/usr/bin/env tsx
/**
 * LEGACY SUPPLEMENTAL FIELD COMPARISON — NOT A CONTROL EFFECTIVENESS BENCHMARK
 *
 * Entry point for the legacy Track 1 / T2A field-comparison workflow.
 * Prints the classification label and exits non-zero so it can never be
 * silently invoked as a successful official benchmark run.
 *
 * The legacy workflow consists of:
 *   .local/bench-runner.mjs   — RESONANCE answer collection (Track 1)
 *   score-track1.ts           — comparative prose-quality scoring
 *   .local/t2a-runner.mjs     — T2A adversarial panel collection
 *   score-track2.ts           — T2A scoring
 *   report.ts                 — legacy aggregation report
 *
 * This workflow answers: "Which submitted final answer did the old judges prefer?"
 * It does NOT answer: "Did RESONANCE improve the same underlying model?"
 *
 * Known defects:
 *   - Receipt sidecars are null — strict_same_model classification is impossible
 *   - Provenance is placeholder ("post-XXXX") — not a real Git SHA or model version
 *   - Mixes new RESONANCE outputs with pre-existing competitor outputs
 *   - Judges score prose quality, not claim integrity or control gates
 *
 * To run the official Control Effectiveness benchmark:
 *   npm run benchmark:control:official
 */

process.stderr.write(`
╔══════════════════════════════════════════════════════════════════════════════╗
║  LEGACY SUPPLEMENTAL FIELD COMPARISON                                        ║
║  NOT A CONTROL EFFECTIVENESS BENCHMARK                                        ║
╠══════════════════════════════════════════════════════════════════════════════╣
║                                                                              ║
║  This is the legacy Track 1 / T2A prose-comparison workflow.                 ║
║                                                                              ║
║  It measures:  which submitted final answer the old judges preferred.         ║
║  It does NOT:  measure whether RESONANCE improved the same base model.        ║
║                                                                              ║
║  Known defects of this workflow:                                              ║
║    • Receipt sidecars are null — strict_same_model classification impossible  ║
║    • Provenance is placeholder ("post-XXXX") — not a real Git SHA            ║
║    • Mixes new RESONANCE outputs with pre-existing competitor outputs         ║
║    • Judges score prose quality, not claim integrity or control gates         ║
║                                                                              ║
║  To run the official Control Effectiveness benchmark:                         ║
║    npm run benchmark:control:official                                         ║
║                                                                              ║
║  To run legacy collection manually (development reference only):              ║
║    node .local/bench-runner.mjs create                                        ║
║    node .local/bench-runner.mjs poll                                          ║
║    npm run benchmark:competitive:legacy:score                                 ║
║    npm run benchmark:competitive:legacy:report                                ║
║                                                                              ║
╚══════════════════════════════════════════════════════════════════════════════╝
`);

process.exit(1);
