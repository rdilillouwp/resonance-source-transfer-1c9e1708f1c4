> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 29: Benchmark System, Session Replay Engine & Real-Time Streaming
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Benchmark System

**Key implementation files:**
- `server/lib/benchmark/benchmark-service.ts`
- `server/lib/benchmark/case-runner.ts`
- `server/lib/benchmark/scorer.ts`
- `server/lib/benchmark/family-aggregator.ts`
- `server/lib/benchmark/longitudinal-tracker.ts`
- `server/lib/benchmark/patch-impact-reporter.ts`
- `server/lib/benchmark/pre-deploy-gate.ts`
- `server/lib/benchmark/adjacency-runner.ts`

### 1.1 Overview

The Benchmark System executes curated test cases against the RESONANCE protocol engine to measure output quality across structured criteria. It supports manual runs, pre-deployment gates, and scheduled validation.

### 1.2 Benchmark Run Taxonomy

| Trigger Type | Description |
|-------------|-------------|
| `manual` | Admin-initiated run |
| `pre_deploy` | Automatic gate before deployment |
| `scheduled` | Periodic regression detection |

### 1.3 Scoring System (10 Structural Checks)

Each case is evaluated against checks C1–C10:

| Check | Domain |
|-------|--------|
| C1 | Constraint acknowledgment |
| C2 | Sacrifice/trade-off naming |
| C3 | Decision specificity |
| C4 | Reversal condition presence |
| C5 | Multi-layer constraint parity |
| C6 | Causal chain presence |
| C7 | False-finality absence |
| C8 | Hedging language control |
| C9 | Route contamination absence |
| C10 | ADES state cleanliness |

**Scoring outputs per case:**
- `binaryPass` — passed all 10 checks (bool)
- `weightedScore` — decimal aggregate incorporating severity-adjusted penalties
- `failedChecks` — list of check IDs that failed
- `matchedFailureCodes` — SLFL failure codes that correspond to failed checks
- `severityAdjustedPenalty` — penalty weighted by failure severity
- `notes` — human-readable per-failure explanations

### 1.4 Family Aggregation

Cases are organized into **benchmark families** — thematic groups covering related scenarios (e.g., all personal advisory prompts, all ethical dilemma prompts). The `family-aggregator.ts` computes family-level aggregate scores: pass rate, mean weighted score, distribution of failed checks.

### 1.5 Longitudinal Tracking

`longitudinal-tracker.ts` maintains a time-series of benchmark run results per family. Enables:
- Trend detection (is quality improving or degrading?)
- Regression alerts (sudden drop in pass rate)
- Patch impact attribution (which code change caused the regression?)

### 1.6 Patch Impact Reporter

`patch-impact-reporter.ts` compares benchmark results before and after a code change (identified by `patchId`), producing a structured diff showing which families improved, degraded, or were unaffected.

### 1.7 Pre-Deploy Gate

`pre-deploy-gate.ts` blocks deployment if benchmark results fall below configured thresholds. Supports configurable per-family minimum pass rates and a global minimum weighted score.

### 1.8 Phase Result Cache

`server/lib/runtime/phase-reuse-cache.ts` — an in-memory, hash-based cache for benchmark mode. Reuses phase outputs for identical (phase_id, input_hash) pairs across benchmark runs to reduce cost and latency. The cache key includes both the phase ID and the content hash of the input, ensuring correctness.

### 1.9 Schema (DB Tables)

- `benchmark_families` — family definitions with keys and descriptions
- `benchmark_case_items` — individual test cases with expected outputs and check weights
- `benchmark_runs` — run records (trigger, patch ID, model, status)
- `benchmark_case_results` — per-case results (scores, failed checks, notes)

---

## 2. Session Replay Engine

**Key implementation file:** `server/lib/runtime/session-replay-engine.ts`

### 2.1 Overview

The Session Replay Engine enables **regression detection** by re-running the classification logic against stored session data without making any DB writes. It detects when a system update would have produced a different result for a historical session.

### 2.2 Replay Architecture (Zero DB Write Isolation)

Replay execution is **strictly read-only**:
1. Load the stored replay record (DB read only)
2. Reconstruct `TerminalTruthFinalState` from stored snapshot fields
3. Call `buildTerminalTruthSnapshotFromFinalState()` — a pure, exported function that recomputes terminal class, benchmark eligibility, quality gate state, integrity state, certification status, and release status under **current system logic**
4. Diff the recomputed snapshot against the stored original
5. Return `{ newSnapshot, diffFromOriginal, changedFields[], regressionDetected }`

**Zero side effects:** No DB writes during replay. All computation is in-memory. The replay function reads from the stored replay record and the session's AI data only.

### 2.3 Regression Detection

Regression is detected when any of six semantic fields differ:
1. `terminalClass` — the terminal verdict class
2. `benchmarkEligible` — whether the session qualifies for benchmark inclusion
3. `qualityGateState` — the quality gate verdict
4. `integrityState` — the integrity check state
5. `certificationStatus` — the certification status
6. `releaseStatus` — whether the output was released

### 2.4 Snapshot Capture

At session finalization, `captureSessionReplayData()` writes to `session_replays`:
- `input` — the raw user prompt (capped at 10,000 chars)
- `routeType` — the route type assigned
- `phaseOutputs` — per-phase execution summary (phase ID, status, retries, provider, step hash)
- `finalState` — final status triple
- `terminalTruthSnapshot` — the full terminal truth snapshot at finalization

### 2.5 Snapshot Diff (`snapshot-diff.ts`)

A pure function that produces a `SnapshotDiffResult` — a structured record of which fields changed, what the old value was, what the new value is, and whether the change constitutes a regression.

---

## 3. Live Structure Stream

**Key implementation file:** `server/lib/runtime/structure-stream.ts`

### 3.1 Overview

A **second output channel** — parallel to the main session output — that emits invariant structural insights from the session as they are produced. Structure blocks are emitted as phases complete, providing real-time visibility into the session's analytical structure.

### 3.2 Structure Block

```typescript
interface StructureBlock {
  id: string;
  title: string;      // the structural element title
  content: string;    // the structural insight content
  status: "active" | "locked";
  timestamp: number;
}
```

Blocks progress from `active` (being built) to `locked` (finalized) as the session advances. All blocks for a session are locked when synthesis completes.

### 3.3 In-Memory Architecture

Structure blocks are stored in a `Map<sessionId, {blocks, lastAccess}>` with:
- 5-minute TTL per session after finalization
- Automatic cleanup every 5 minutes
- No DB persistence — structure stream is ephemeral

---

## 4. Progress Stream (Server-Sent Events)

**Key implementation file:** `server/lib/runtime/progress-stream.ts`

### 4.1 Overview

A real-time event bus that streams session progress to the client via Server-Sent Events (SSE). Reflects **real backend state only** — no fake percentages, no simulated progress.

### 4.2 Ring Buffer Architecture

Per-session state:
- `events: ProgressEvent[]` — ring buffer (200 events max)
- `startedAt` — session start timestamp
- `lastAccess` — last access timestamp (TTL management)
- `timings: StreamingTimings` — per-phase entry/exit timestamps
- `terminalReached: boolean` — whether a terminal event has been emitted
- `phaseEntryAt: Map<phaseId, timestamp>` — for computing phase duration

**Session TTL:** 1 hour since last access. Cleanup runs every 5 minutes.

### 4.3 Terminal Event Types

Terminal event types (`TERMINAL_PROGRESS_EVENT_TYPES`) lock the stream — no further events are emitted after a terminal:
- `delivery_ready`
- `withheld`
- `failed`
- `certified`
- `provisional`

### 4.4 Eight Delivery State Labels

The progress stream's `deliveryState` field uses 8 human-readable labels that track the Delivery Gate's state machine:
`processing | synthesizing | validating_for_delivery | delivered | post_processing | complete | complete_with_warnings | failed_structural`

---

## 5. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| Structured AI benchmark with 10 checks | LLM evaluation benchmarks (MMLU, etc.) | Domain-specific governance checks (constraint enforcement, trade-off naming) |
| Severity-adjusted penalty scoring | Binary pass/fail | Weighted penalty scaled by failure severity (1–5) |
| Patch impact attribution | A/B testing | Deterministic benchmark diff tied to a specific code change patchId |
| Pre-deploy gate on AI quality | Code test gates | AI output quality gate blocking deployment |
| Zero-DB-write session replay | Unit test replay | In-memory classification recomputation with regression detection |
| Six-field regression surface | Binary pass/fail | Structured diff across 6 semantic classification fields |
| Dual output channel (structure stream) | None | Parallel invariant-structure stream separate from main output |
| Progress stream ring buffer | WebSocket streams | SSE ring buffer with terminal lock and delivery state machine |
| In-memory phase result cache | DB caching | Hash-keyed in-memory cache for benchmark reuse across runs |

---

## 6. Attorney Notes

- The Benchmark System's governance-specific checks (C1–C10) are an independently patentable contribution — no existing AI benchmark evaluates constraint enforcement, trade-off naming, or false-finality absence. Attorney should draft claims broadly enough to cover AI output quality benchmarking with governance-specific criteria.
- The Session Replay Engine's zero-DB-write isolation is analogous to a "read-only transaction" but for AI classification logic — attorney should research whether transaction isolation concepts could be applied here.
- The dual output channel (main output + structure stream) is a novel architectural pattern for AI systems. Attorney should verify whether streaming AI systems patents cover parallel output channels.
- The pre-deploy gate is a quality assurance mechanism with no direct prior art in AI systems — it should be claimed as a method for preventing deployment of AI governance systems that fail structured quality criteria.
