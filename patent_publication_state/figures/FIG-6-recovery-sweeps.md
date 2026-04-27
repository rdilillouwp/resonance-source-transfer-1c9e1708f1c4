# FIG. 6 — Background Recovery Sweeps

ASCII reference layout (matching `fig_06.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
                              +-----------------------------------------+
                              |  600  PROCESS BIND  (server/index.ts)   |
                              +--+----------------+--------------------+++
                                 |                |                     |
                                 v                v                     v
        +-------------------------+   +--------------------------+   +-----------------------------+
        | 610  STUCK-SESSION      |   | 620  FINALIZATION         |   | 630  STARTUP INTEGRITY      |
        |      RECOVERY SWEEP     |   |      WATCHDOG SWEEP       |   |      SCAN SWEEP             |
        |   (initial 60 s,        |   |   (initial 60 s,          |   |   startupIntegrityScanSweep |
        |    then hourly)         |   |    then every 2 min)      |   |                             |
        |                         |   |                           |   |  +-----------------------+ |
        |  +-------------------+  |   |  +---------------------+  |   |  | 632  per-session       | |
        |  | 612 storage.      |  |   |  | 622  finalization_  |  |   |  |      integrity         | |
        |  | detectStuckSess(5)|  |   |  |      stall reason   |  |   |  |      findings          | |
        |  +---------+---------+  |   |  |  (with stall       |  |   |  |      aggregation       | |
        |            |            |   |  |   duration in sec) |  |   |  |  (operator dashboard   | |
        |            v            |   |  +----------+---------+  |   |  |   summary)             | |
        |  +-------------------+  |   |             |            |   |  +-----------------------+ |
        |  | 614 buildFailure  |  |   |             |            |   +-------------+--------------+
        |  | EnvelopeOutcome   |  |   |             |            |                 |
        |  +---------+---------+  |   |             |            |                 |
        +------------+------------+   +-------------+------------+                 |
                     |                              |                              |
                     +-------------+----------------+              (no terminal write —
                                   |                                operator-side aggregation only)
                                   v
                        +--------------------------+
                        |  640  persistTerminal    |
                        |       Outcome             |
                        |  (single chokepoint —     |
                        |   same writer 120 of      |
                        |   FIG. 1)                 |
                        +-------------+------------+
                                      |
                                      v
                        +--------------------------+
                        |  650  PERSISTED ROW       |
                        |       written to `failed` |
                        |       (same row 130 of    |
                        |        FIG. 1)            |
                        +--------------------------+
```
