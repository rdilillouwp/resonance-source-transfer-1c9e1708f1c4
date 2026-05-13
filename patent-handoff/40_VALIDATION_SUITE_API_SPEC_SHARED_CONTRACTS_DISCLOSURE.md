> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 40: Validation Campaign Suite, REST API Specification & Shared Contract System
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Validation Campaign Suite (`server/lib/validation/`)

**Key implementation files:**
- `server/lib/validation/campaign-runner.ts`
- `server/lib/validation/capability-gate.ts`
- `server/lib/validation/classification.ts`
- `server/lib/validation/registry.ts`
- `server/lib/validation/report-writer.ts`
- `server/lib/validation/suite-loader.ts`
- `server/lib/validation/types.ts`

### 1.1 Overview

The Validation Campaign Suite is a system for executing automated protocol validation runs against a defined set of test prompts, scoring the results, and producing structured reports for protocol quality assurance.

### 1.2 Campaign Runner (`campaign-runner.ts`)

Executes a full validation campaign:

**Authentication flow**: The campaign runner authenticates using a special `PATENT_INVITE_CODE` — a dedicated invite code for validation access that bypasses the normal invite redemption restrictions.

**Session management**: For each test prompt, the runner:
1. Obtains a CSRF token from the health endpoint
2. Redeems the invite code to obtain a session token
3. Submits the prompt via `/api/public/run`
4. Triggers auto-run via `/api/public/sessions/{id}/auto-run`
5. Polls until terminal state with **patient polling** — never times out a still-advancing run

**Patient poller**: Uses a `progressBudget` that resets on every observed advancement (status change, phase index change, or completion count change). Only times out if no advancement is observed for `progressBudgetMs` consecutive milliseconds. Hard budget: 12 minutes. Progress budget: 8 minutes.

**Retry logic**: `fetchWithRetry` — 429 rate-limit responses trigger exponential backoff. `normalizeLoopBound()` guards against NaN/undefined/0 retry counts (safeMin = 1 attempt).

**Artifact collection**: After terminal state, collects:
- Session status, phase execution count, delivery state
- Timing breakdown (phase durations, synthesis duration, total wall time)
- Real-call attestation (provider used, model version)
- Audit tail (last N audit log entries)

### 1.3 Classification Engine (`classification.ts`)

Classifies each prompt run result:

- **Fix ledger**: Documents corrections applied vs. corrections needed
- **Cross-prompt patterns**: Detects patterns appearing across multiple test prompts (systematic issues vs. one-off failures)
- **Missing field detection**: Identifies which output fields were absent
- **Rollup readiness**: Produces a `ready` / `not_ready` / `needs_review` classification for each prompt

### 1.4 Registry (`registry.ts`)

Tracks campaign history:
- `findPriorBaselineForSuite`: finds the last-passing baseline for the suite (for regression comparison)
- `persistCampaignSummary`: stores campaign-level summary (total prompts, pass/fail counts, duration)
- `persistPromptArtifact`: stores per-prompt artifacts
- `setLiveCampaign`: marks the currently running campaign (prevents concurrent runs)
- `suiteCanonicalHash`: deterministic hash of the suite definition (detects suite changes between runs)

### 1.5 Report Writer (`report-writer.ts`)

Produces structured campaign reports:
- Per-prompt markdown artifacts with timing, attestation, and audit tail
- Campaign-level summary with aggregate scores
- `writeFinalReports`: writes final report files to the campaign directory

### 1.6 Capability Gate (`capability-gate.ts`)

Pre-campaign gate that verifies:
- The target environment is reachable
- The PATENT_INVITE_CODE is valid
- Required API endpoints respond correctly

### 1.7 Suite Loader (`suite-loader.ts`)

Loads validation suite definitions:
- Validates suite structure (required fields, prompt count)
- `suiteCanonicalHash`: deterministic hash for detecting suite changes

---

## 2. REST API Specification (`server/api-spec.ts`)

### 2.1 Overview

An OpenAPI-style specification defining the public REST API surface. The spec includes:

**Health endpoints:**
- `GET /healthz/live` — liveness probe
- `GET /healthz/ready` — readiness probe
- `GET /api/system/manifest` — system manifest (version, capabilities, protocol tier info)

**Session endpoints:**
- `POST /api/public/run` — create a new session
- `GET /api/public/sessions/{id}` — get session status
- `POST /api/public/sessions/{id}/auto-run` — trigger auto-run
- `GET /api/public/sessions/{id}/phases` — get phase execution records

**Verification endpoints:**
- `GET /api/public/verify/{verifyId}` — public session evidence layer (no auth required)

**Enterprise API endpoints (authenticated):**
- `POST /api/v1/parse` — enterprise-tier API for programmatic access
- `GET /api/v1/parse/{runId}` — retrieve API-tier session result

**Admin endpoints** (admin auth required):
- `GET /api/admin/sessions` — paginated session list
- `GET /api/admin/sessions/{id}` — full session detail
- `POST /api/admin/sessions/{id}/override-status` — admin status override

### 2.2 Node.js SDK

An integration SDK for Node.js programmatic access:
- `ResonanceClient` class with `run()`, `getSession()`, `waitForResult()` methods
- TypeScript types matching the API specification
- Retry and timeout handling built in

### 2.3 Python SDK

An integration SDK for Python programmatic access:
- `ResonanceClient` class with `run()`, `get_session()`, `wait_for_result()` methods
- Type hints matching the API specification

---

## 3. Shared Contract System (`shared/`)

The shared contracts define the authoritative types and enforcement rules shared between frontend and backend.

### 3.1 Governance Contract (`shared/governance-contract.ts`)

The system-wide publication outcome resolver (`certified | advisory | withheld`). The governance contract is a pure module — no I/O, no side effects. References provisional application 63/804,085.

### 3.2 Coherence Contract (`shared/coherence-contract.ts`)

The Master Coherence Contract — single choke point for publication outcome resolution. Defines the three terminal publication states and the resolution algorithm.

### 3.3 Truth Integrity Contract (`shared/truth-integrity.ts`)

Shared type definitions and enforcement rules for the Truth Integrity Arbitration Layer (documented in Doc 27). Consumed by both frontend (for display) and backend (for enforcement).

### 3.4 Terminal State Contract (`shared/terminal-state.ts`)

Canonical enumeration of all terminal states with their public-safe display equivalents.

### 3.5 Terminal Outcome Contract (`shared/terminal-outcome.ts`)

`publicationStateToStatus()` and `publicationStateToValidationResult()` — maps publication states to session status and validation result values. Used by session state transitions.

### 3.6 Session State Machine (`shared/session-state-machine.ts`)

Documented in Doc 35 — the canonical three-layer session status taxonomy.

### 3.7 Answerability Contract (`shared/answerability.ts`)

Documented in Doc 33 — the hard refusal-prohibition for answerable prompts.

### 3.8 Source Precedence Contract (`shared/source-precedence.ts`)

Defines the source type authority ordering used by the ECRE and evidence grounding systems. Maps source types to precedence ranks.

### 3.9 Output Contract Gate (`shared/output-contract-gate.ts`)

The enforcement gate that validates output structure before publication. Checks all six ArtifactDocument fields are present and substantive.

### 3.10 V2 Output Authority (`shared/v2-output-authority.ts`)

Defines the authority rules for the V2 terminal outcome system. Specifies which system components are authorized to write terminal outcomes.

### 3.11 Publication Contract (`shared/publication-contract.ts`)

Defines the publication lifecycle: draft → under_review → published → withheld. Maps each state to its public-safe display.

### 3.12 Streaming Events (`shared/streaming-events.ts`)

Typed event definitions for the Server-Sent Events (SSE) streaming channel:
- `phase_started`, `phase_completed`, `phase_failed`
- `synthesis_started`, `synthesis_completed`
- `session_completed`, `session_failed`, `session_hardlocked`
- `progress_update` (ring-buffered, for the structure stream)

### 3.13 Canonical Types (`shared/canonical-types.ts`)

Central type registry for types shared across the system:
- `AnswerabilityBand`: `low` / `qualified` / `strong`
- `PromptComplexity`: `simple` / `moderate` / `heavy`
- `NarrationEntry`: typed narration timeline entry
- `PhaseDegradation`: mandatory per-phase degradation marker
- `InternalAssessment`: unified signal set for publication decision

### 3.14 Delivery Tier Contract (`shared/delivery-tier.ts`)

Defines the session delivery tier taxonomy:
- `standard`: normal user session
- `enterprise`: API-tier session
- `benchmark`: benchmark mode session (phase reuse cache enabled)
- `evaluation`: human evaluation framework session

### 3.15 Synthesis Failure Contract (`shared/synthesis-failure.ts`)

Typed enumeration of all recognized synthesis failure modes with their public-safe descriptions and recovery recommendations.

### 3.16 Decision Recovery Contract (`shared/decision-recovery-contract.ts`)

Implements the mandatory advisory recovery mechanism for safe decision-shaped prompts. Prevents hardlocks as `INSUFFICIENT` except for specific canonical codes.

### 3.17 Public Mappings (`shared/public-mappings.ts`)

`sanitizeRecoveryReason(reason)` — maps internal recovery reason codes to public-safe strings. Used by the narration builder and public serializers.

---

## 4. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Campaign runner | Patent invite code; patient poller (advancement-detecting, never times out active runs) |
| Classification engine | Cross-prompt systematic pattern detection across validation suite |
| Governance contract | Pure-module single choke point for publication outcome resolution |
| Answerability contract | Hard refusal-prohibition; canonical forbidden-refusal-string list |
| Streaming events typed | Typed SSE event taxonomy for real-time AI pipeline monitoring |
| Decision recovery contract | Mandatory advisory recovery preventing hardlock for safe decision-shaped prompts |
| Source precedence | Authority ranking for evidence conflict resolution |

---

## 5. Attorney Notes

- The **validation campaign suite** (automated end-to-end protocol quality assurance with patient polling) is novel in the AI governance context — it treats the AI decision protocol as a deterministic system under test.
- The **`suiteCanonicalHash`** (detecting when the test suite itself has changed between runs) is a novel element for maintaining baseline validity in automated AI validation.
- The **decision recovery contract** (mandatory advisory recovery for safe prompts) is worth a specific claim — it prevents the system from inappropriately withholding output from prompts that are safe to answer.
- The **shared contract system** as a whole — the use of typed, pure modules as formal contracts shared between frontend and backend — is worth describing in the detailed description as an architectural enablement element.
- The **streaming events typed taxonomy** (for real-time AI pipeline monitoring via SSE) may support claims in the progressive output disclosure area.
