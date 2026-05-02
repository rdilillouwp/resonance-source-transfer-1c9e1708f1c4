# RESONANCE Runtime Engine

## Overview
The RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. It ensures trustworthy, auditable, and reproducible AI-generated content through "Controlled AI, Certified Output." This is achieved via strict phase sequencing, deterministic validation, robust retry mechanisms, global constraint enforcement, and verifiable execution proofs. The project addresses the market need for reliable and traceable AI content.

## Interpretive Synthesis Candidate Contract (Task #1227 — ACTIVE)
Wraps the existing 5-rung synthesis ladder with a per-route candidate contract so interpretive / advisory / philosophical prompts either produce a substantive answer or fail with a specific, telemetry-attributed `synthesisFailureClass`. Replaces the silent `WITHHELD_MISSING_CORE_OUTPUT` fall-through observed across 9/10 prompts in the Task #1226 live grounded run (`.local/qa/task1226-live-v2/_orchestrator.json`).
- **Single source of truth** in `shared/synthesis-failure.ts` — the 5-value `SynthesisFailureClass` enum (`missing_core_input`, `route_prompt_mismatch`, `candidate_generation_empty`, `boilerplate_abstain_generated`, `structural_candidate_invalid`), the canonical `SYNTHESIS_BANNED_PHRASES` substrings (drawn from `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` + observed hedge regenerations), the `ROUTE_CANDIDATE_REQUIREMENTS` map per `SynthesisRouteFamily`, the conservative `validateSynthesisCandidate` (precedence: missing_core_input → candidate_generation_empty → boilerplate_abstain_generated → structural_candidate_invalid; structural requires 3 of 4 of prompt grounding / reasoning links / uncertainty boundary / actionable payoff), and the `isSynthesisFailureClass` narrowing helper.
- **Per-route prompt builders** in `server/lib/runtime/final-answer-synthesizer.ts:2404-2528` — `buildPersonalAdvisoryReflectionPrompt`, `buildDecisionEthicsTradeoffPrompt`, `buildResearchAnalysisEvidencePrompt`, dispatched via `selectAndBuildSynthesisPrompt(input)` keyed off `routeProfile`. Sessions without a route family id fall through to the existing generic `buildSynthesisPrompt` unchanged.
- **Wrapper `applySynthesisCandidateContract`** at `final-answer-synthesizer.ts:7472` — the public `synthesizeFinalAnswer` is now a 2-line wrapper over the renamed `_synthesizeFinalAnswerImpl`. On pass: explicitly nulls `synthesisFailureClass`. On `boilerplate_abstain_generated`: blanks `synthesizedOutput`, flips `qualityPass=false`, attaches the class — the existing resolver fall-through to the canonical withhold envelope then runs unchanged but with upstream attribution. Other classes are advisory: body preserved, class attached for telemetry. Downstream gates (truth-integrity, finalization, publication) remain authoritative for publish/withhold.
- **Telemetry plumbing** — `synthesisFailureClass` + `synthesisFailureDetail` added to `SynthesisResult`, mirrored into `adaptiveIntelligence` via `patchAdaptiveIntelligence` and into the `final_synthesis_completed` audit log entry from `server/lib/runtime/phase-controller.ts`. The admin endpoint `/api/admin/sessions/:id/adaptive-intelligence` exposes the entire `adaptiveIntelligence` JSON, so the new fields surface automatically without a serializer change. The non-admin public-serializer allowlist is **not** modified — the failure class is admin-diagnostic only.
- **Shared fixture** `shared/qa/grounded-prompts.ts` — the 10 grounded interpretive / advisory / philosophical prompt bodies (with `expectedRouteFamily`) extracted from the live-validation harness, so the harness and the regression suite cannot drift.
- **Regression suite** `tests/unit/interpretive-synthesis-candidate-contract.test.ts` (35 tests, wired into `test:unit` via existing glob) covers: failure-class precedence per branch, validator pass over all 10 grounded prompts, dispatcher selection per route family with banned-phrase guard embedded, wrapper blank-only-for-boilerplate / preserve-for-other-classes semantics, and a scope-discipline guard rail asserting `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` is never returned, rewritten, or substituted by the validator or wrapper.
- **F-001 / F-002 untouched** — `tests/unit/validator-parity.test.ts`, `tests/contracts/finalization-gate-baseline-lock.test.ts`, `tests/unit/truth-integrity.test.ts`, and `server/lib/runtime/ades-containment.ts` (`PLAIN_LANGUAGE_WITHHOLD_MESSAGE`) all unchanged. `test:unit` count moved 1961 → 1996 (+35); all workflows green. Report at `INTERPRETIVE_SYNTHESIS_FIX_REPORT.md`.

## Performance Sweep Phase 2 (Task #1187 — ACTIVE)
Backend efficiency without semantic change. Three independent steps:
- **Trigger pre-filter for intent coverage** (`server/lib/runtime/final-answer-synthesizer.ts` ~310): each switch case in `evaluateIntentCoverage` first runs a cheap `String.prototype.includes` scan against `INTENT_COVERAGE_TRIGGERS` — a hand-derived superset of literal substrings any positive regex match must contain. When zero triggers fire the regex group is provably non-matching and is skipped. Adversarial handling pre-filters BOTH ack and reject sets. Length pre-conditions for `baseline_critique` (>100) and `final_judgment` (>200) hoisted before the regex. Locked by `tests/unit/intent-coverage-prefilter.test.ts` (17 cases).
- **Atomic JSONB narrow-field updates for `adaptive_intelligence`** (`server/storage.ts` ~5479, `server/lib/runtime/execution-context.ts` ~131). New storage method `updateSessionAdaptiveIntelligenceField(sessionId, field, value)` issues a single `UPDATE sessions SET adaptive_intelligence = jsonb_set(COALESCE(adaptive_intelligence::jsonb, '{}'::jsonb), '{field}', $value::jsonb, true)::json`. Field name is hard-validated against `ADAPTIVE_INTELLIGENCE_NARROW_FIELDS` (`deliveryState`, `toneCodeSelected`, `nonObviousFlavor`) — guarded keys (`publicationState`, `lockedRouteFamily`, `executionCoverage`) still flow through the legacy `updateSessionAdaptiveIntelligence` so their three-way guards fire. `patchAdaptiveIntelligence` auto-routes to the narrow path when the patch contains exactly one allow-listed key; multi-key or guarded patches fall back to the legacy path. Race-safe: two concurrent writes to DIFFERENT narrow keys both persist (`tests/integration/adaptive-intelligence-narrow-update.test.ts`).
- **Indexed admin search** (`migrations/0039_admin_search_tsvector.sql`, `server/routes.ts` ~5535). Adds GENERATED `search_vector tsvector` columns + `GIN` indexes on `sessions` and `audit_logs` (the two highest-traffic tables in the admin-search Promise.all fan-out), plus a `(created_at DESC)` btree on `audit_logs`. Default `/api/admin/search` path uses `search_vector @@ plainto_tsquery('simple', $q)` and adds a 24h `created_at` window to `audit_logs`. `?fullRange=true` falls back to the legacy ILIKE path verbatim for byte-identical results. Migration is idempotent (`IF NOT EXISTS` everywhere); generated columns auto-backfill, no application-side maintenance.

## Synthesis Lease + Baseline Lifecycle (Task #1103 — ACTIVE)
Production run #93 hung silently on Step 7/7 because the synthesis ladder had no real wall-clock kill (the inner Promise.race didn't actually abort the underlying provider call) and the baseline path offered no machine-readable status or manual recourse on transient failure. Task #1103 fixes this end-to-end:

- **Synthesis attempts ledger** (`synthesis_attempts` table + storage methods `acquireSynthesisAttempt` / `heartbeatSynthesisAttempt` / `completeSynthesisAttempt` / `failSynthesisAttempt` / `reapStalledSynthesisAttempts`): each ladder rung in `final-answer-synthesizer.ts` (`runLadderRung` helper, applied to primary / primary_retry / reduced / fallback / failsafe) acquires a row on entry, heartbeats every 15s, and completes on success. Per-rung budgets: primary 180s, retry 180s, reduced 150s, fallback 150s, failsafe 120s.
- **Real abort signal threading**: `callSynthesis` uses `AsyncLocalStorage` (`synthesisAbortStorage`) + `buildSynthesisCallSignal` to thread an `AbortSignal` into `callOpenAI` / `callAnthropic` (both now accept an optional `externalSignal`). When the rung's wall-clock kill fires (or the watchdog reaps a stalled lease), the signal cancels the in-flight provider fetch instead of leaving it wedged.
- **Watchdog lease reap** (`server/routes.ts` ~3358 in the registerWorker tick): every 90s the watchdog calls `reapStalledSynthesisAttempts(60_000)`, which atomically transitions any `running` row whose `last_heartbeat_at` is older than `expected_timeout_ms + 60s` grace to `stalled` via `UPDATE ... RETURNING` (race-safe). Each reaped row writes a `synthesis_stalled_no_heartbeat` audit row and escalates the owning session via `markSessionFailedWithRetry`.
- **Baseline lifecycle helper** (`server/lib/runtime/baseline-runner.ts` — `runBaselineWithLifecycle`): the previously-duplicated baseline IIFEs in the single-run and comparison-run routes both delegate here. Persists explicit `sessions.baseline_*` columns (`baselineStatus` pending|running|retrying|succeeded|failed, `baselineRetryAvailable`, `baselineRetryCount`, `baselineLastError`, `baselineLastAttemptAt`). Auto-retries ONCE on retryable errors. Permanent failures (missing key) set `baselineRetryAvailable=false`.
- **Manual baseline retry endpoint**: `POST /api/sessions/:id/baseline/retry` (server/routes.ts ~4961) — same auth model as `/retry-synthesis` (admin / session owner / invite-code owner). 409 when `baselineStatus !== "failed"`, when `baselineRetryAvailable=false`, or when retry budget hit (hard cap 3). On success returns the new persisted status.
- **Pre-synthesis healing for corrupt progressive constraint state** (`server/lib/runtime/phase-controller.ts` ~2000): when a decision-session reaches the synthesis boundary with `synthProgressiveState.constraintSelection` null/empty or `dominant` missing, seeds a minimal default from the latest `synthPhaseOutputs` and writes a `progressive_constraint_state_healed` audit row instead of letting the four-stage validators NPE.
- **Migration**: `migrations/0037_synthesis_attempts_baseline_lifecycle.sql` (journal idx 40, tag 0037). Adds the new columns + `synthesis_attempts` table with indexes on `(session_id, status)` and `last_heartbeat_at`.
- **Tests**: `tests/unit/baseline-lifecycle.test.ts`, `tests/unit/synthesis-attempts.test.ts`, `tests/contracts/baseline-retry-route.test.ts`.

## Terminal Outcome V2 (Task #1048 — ACTIVE)
The TERMINAL_OUTCOME_V2 layer is the canonical chokepoint for every terminal write. It is composed of: `resolveTerminalOutcome` (decides publicationState/status/reasonCode/validationResult from inputs), `persistTerminalOutcome` (writes columns + AI mirror including `synthValidationState`, `terminalState`, `terminalStateLocked`, `governanceContractStampedAt`), and the V2 view-projector that the result page reads via `publicationState`. The feature flag `TERMINAL_OUTCOME_V2` defaults ON in `dev`, `test`, and unset `NODE_ENV`. Three runtime paths now route through V2 first with fail-closed legacy fallback wrapped in try/catch:
1. `persistCanonicalTerminalState` (server/lib/runtime/finalization-gate.ts) — V2 dispatch overrides outcome.publicationState to the legacy-derived value, sets `publicationReasonCode` and `validationResult` from `defaultColumnFieldsFor(publicationState)` to preserve the column↔mirror parity contract (Task #1034), and writes `terminalState`/`terminalStateLocked`/`governanceContractStampedAt` to the AI mirror after a successful V2 write. Defers to legacy when the input maps to no canonical terminal state OR the session is already terminalStateLocked.
2. `v2RouteTerminal` in session-state-transitions.ts — aligns reasonCode/status/validationResult via the same `defaultReasonCodeFor` + `publicationStateToStatus` + `publicationStateToValidationResult` pattern when callers pass forced publicationState.
3. `persist-terminal-outcome.ts` mappings: advisory→(degraded,degraded), withheld→(knowledge_gap,withheld), certified→(certified,delivered) — corrected to match the canonical state machine combinations in `shared/session-state-machine.ts`.

## Terminal Authority Layer (server/lib/runtime/terminal-authority.ts)
A single-source-of-truth post-processor that runs at the very end of `applyFinalizationGate` (server/lib/runtime/finalization-gate.ts). It guarantees that exactly one verdict (`certified` | `advisory` | `withheld` | `failed`) governs every user-facing field on a session: `finalStatus`, `outputStatus`, `terminalAssessment.delivery_tier`, `terminalAssessment.certification_passed`, `synthesizedOutput` body, `adaptiveIntelligence.confidenceLevel`, and the mirrored `adaptiveIntelligence.finalPublicAnswer`. When a session has any disqualifying signal (non-passing tuple, non-certified publication state, integrityScore<70, certification_passed=false, blocking_failures, ades_failed, structuralIntegrity=degraded, certification_forbidden, forced_degraded), it forces advisory mode: rewrites the body via `rewriteToAdvisory` (strips "recommended/should/best option/high confidence", replaces canonical BLOCK_EXECUTIVE_BRIEF and BLOCK_CONFIDENCE blocks), downgrades `finalStatus` via `updateSessionFinalizationStatus` to `(degraded, delivered)`, and forces `confidenceLevel="Low"`. STEP 10 invariant `assertAdvisoryInvariant` throws if an advisory body still contains recommendation language. The protected vanilla-AI baseline `standardOutput` is intentionally never overwritten (per schema contract). Quality gate input source (phase-controller.ts:~997) was also fixed to evaluate `synthesizedOutput || finalPublicAnswer || standardOutput` instead of the often-empty baseline. See tests at `tests/unit/terminal-authority.test.ts`.

## User Preferences
- I prefer a premium command-platform visual design with a three-zone layout (left sidebar, center workspace, right telemetry panel).
- I expect an animated neural-grid background with ambient glow blobs.
- I want a clear and concise display of analysis type selection, allowing for easy category and type selection.
- I need to be able to upload both text files and images for analysis.
- I want to see a clear comparison between "Standard AI" and "Deep Analysis" outputs.
- I require a circular quality gauge and real-time metrics for monitoring analysis status.
- I need a proof modal displaying `runId`, hashes, and validation results.
- I want a "Reproduce Execution" button to verify output consistency.
- I do not want to be exposed to the protocol schema, validators, phase descriptions, audit logs, retry logic, phase names, step counts, or pipeline architecture as a public user. Phase breakdown is admin-only. Public certification documents use generic "Step N" labels. InsightFeed uses generic progress descriptions without methodology details.
- I want the system to handle BYOK (Bring Your Own Key) for Anthropic and Gemini, with keys stored only in browser `sessionStorage`.
- I prefer a mandatory structured review form after every completed or hardlocked run, preventing new runs until submitted. The review form includes three additional optional feedback fields: bug reports, content/system feedback, and feature requests.
- I want device info (browser, OS, screen size, device type) captured automatically when sessions are created and visible in admin session details.
- I expect clear, sanitized hardlock reasons to be displayed with explanations.
- I want the option to override the auto-detected `inputContentType` to "Factual" or "Interpretive".
- I need the system to display a route profile badge, dimmed skipped phases, and a live counter for phases.
- I prefer progressive protocol output, where the last completed phase's output is returned at all times, rather than waiting for all phases to finish.
- During synthesis (finalizing state), non-admin users see a controlled synthesis placeholder (checklist of reasoning/integrity/synthesis steps) instead of raw phase output. Raw phase output is null for non-admin users during synthesis.
- The baseline panel is labeled "Standard AI First-Pass" with a "BASELINE" badge and explanatory subtitle. The protocol panel is labeled "Deep Analysis" during runs and "Validated Analysis" when complete.
- Time estimates are shown during analysis (e.g., "~3–8 minutes"), with stage labels (Analyzing, Validating, etc.) and long-wait reassurance after 3 minutes.
- Completed analysis shows a "Final analysis ready" completion banner and the synthesized result is visually promoted as the hero output.
- **Deliverable presentation**: ALWAYS present every output file (reports, JSON exports, bundles, audit results, COMBINED.md, tarballs, etc.) as a downloadable item directly in the chat using the asset-presentation tool. Never leave a deliverable referenced only by file path. When a task produces multiple files, present all of them; when it produces both individual files and a consolidated/bundled file, present both.

## System Architecture

The application features a two-tier role system (User and Admin) and comprises Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX Decisions**: Dark mode, three-zone layout, cyberpunk/luxury color palette, custom typography, mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Codex v2 UI**: Features a permanent left sidebar, `CodexShell` layout, and a gold Orbitron/JetBrains Mono design system.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Key Features**:
    - **Emergent Function Detection Layer (EFDL)**: Monitors novel AI behaviors.
    - **Canonical Proof Chain (v4)**: Ensures verifiable execution proofs using logical-phase-aware hashing.
    - **Final Answer Synthesis Engine**: Transforms multi-phase protocol output into human-readable answers.
    - **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
    - **Decision Proof Objects**: Standardized, HMAC-signed for tamper resistance.
    - **Decision Certificate System**: Auto-generates hash-chain cryptographic certificates.
    - **Output Bundle System**: Stores structured JSON bundles of completed sessions.
    - **Execution Mode & Permission System**: Two-tier role system with immutable logging.
    - **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
    - **Domain-Specific Prompt Framing**: Uses domain-specific heading maps and system prompt contexts.
    - **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA.
    - **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for complex prompts.
    - **Evidence Grounding Layer**: Epistemic control layer tracking reasoning premises grounding.
    - **Deterministic Cognition Enforcement**: 9-step pipeline with mandatory state objects.
    - **Execution Governor**: Sole authority for routing decisions, complexity classification, and budget.
    - **Trust-State Alignment**: Finalization gate consuming explicit TrustInputs.
    - **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection.
    - **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases.
    - **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows selection between full calibrated routes and a 2-phase pipeline.
    - **Pre-Scan & Contradiction Flags**: Detects contradictions/ambiguity in user input (ANALYZE mode only).
    - **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
    - **REST API Spec**: OpenAPI-style specification with health and system manifest endpoints.
    - **Integration SDKs**: Node.js and Python SDKs.
    - **Public Session Evidence Layer**: Provides public-facing session details via a dedicated `/verify` page.
    - **Outcome Feedback Loop**: Users can report analysis correctness, with metrics visible to admins.
    - **Enterprise Audit API**: Authenticated endpoints for structured JSON audit records.
    - **Proof Certificate Export**: Downloadable self-contained HTML proof certificates.
    - **User Intelligence & Risk Profiling**: Incorporates IP geolocation and behavioral aggregation.
    - **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
    - **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
    - **Benchmark System**: Curated datasets for automated comparison scoring.
    - **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
    - **Synthesis Correction Layer**: Enforces public output transformations.
    - **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency and non-contradiction for explanations.
    - **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection.
    - **Progressive DecisionState Architecture**: DecisionState built incrementally with authority-tier enforcement.
    - **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state.
    - **Field-First Generation Layer**: Generates all 6 public output fields via targeted LLM calls.
    - **Confidence Unification**: Ensures a single confidence value flows to public output.
    - **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase.
    - **Inter-Phase Semantic Verification**: AI-powered coherence checks between phases.
    - **Spine Grounding Enforcement**: Entity overlap verification between source output and spine.
    - **Decision-to-Evidence Alignment Gate**: Validates evidence backing for decision sessions.
    - **Finalization Status Model**: Sessions use certified/degraded/failed/hardlocked status taxonomy.
    - **Expanded Protocol Leak Detection**: Covers all internal component names.
    - **Alignment Calibration Layer**: Classifies decision modes and input types.
    - **Session Finalization Pipeline**: Consolidated function for comprehensive session completion.
    - **Decision-Route Authority**: Hard gate classifying decision-type inputs.
    - **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined.
    - **Phase Classification System**: Classifies phases as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`.
    - **Atomic Constraint Parsing**: Merged constraint blobs decomposed.
    - **Cost & Speed Dashboard**: Admin page for cost and aggregate stats.
    - **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
    - **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
    - **Live Structure Stream**: Second output channel for invariant structural insights.
    - **Reward System**: Grants bonus uses on invite codes.
    - **Live Input Telemetry Aggregation**: Admin Insights → "Live Input" tab aggregates `live_input_telemetry` rows in `audit_logs`.
- **Core Contracts & Resolvers**:
    - **Artifact Quality Contract**: Defines the public-facing result structure (`ArtifactDocument`) with six fixed sections, built deterministically and validated. Includes a deterministic adversary pass and calculates Decision Strength.
    - **Master Coherence Contract**: A system-wide single choke point for publication outcome, resolving to `certified | advisory | withheld` states.
    - **Internal Terminal-State Vocabulary**: Standardizes internal terminal states (`certified | advisory | withheld`).
    - **Decision Recovery**: Implements mandatory advisory recovery for safe decision-shaped prompts, preventing hardlocks as `INSUFFICIENT` except for specific canonical codes.
    - **Verified-phase Rescue (Task #1244)**: A defense-in-depth rescue rung in
      `server/lib/runtime/final-answer-resolver.ts` sits between Candidate 2
      (`validated_public_decision_output`) and the Task #910 normalization
      block. When `synthesizedOutput` is empty/whitespace, the rung promotes
      the last `phase_passed` audit-log body — gated by ≥200-char length,
      `containsNonDeliverableArtifact` null, `validateSynthesisCandidate` not
      returning `boilerplate_abstain_generated`, no safety / structural /
      strict-withhold blocker, and the route not being
      `decision_ethics_tradeoff`. The chosen `finalPublicAnswerSource` is the
      literal `"verified_phase_output"`; the corresponding publication reason
      is `ADVISORY_VERIFIED_PHASE_RESCUE`. The rung NEVER reads
      `standardOutput` (F-002 baseline-authority lock preserved). The MAIN
      delivery path in `phase-controller.ts` cost-guards the audit-log
      lookup, fetching only when `synthesizedOutput` is empty. Admin
      `/api/admin/sessions/:id/content` exposes `auditLogReconstruction` and
      `runtimeCandidate` booleans so viewers can distinguish a persisted
      runtime candidate from a viewing-time reconstruction.

## Test Environments (Task #1086)
The vitest suites are split by execution environment so render/interaction
tests do not slow down the pure-logic suites and so a test cannot
accidentally run in the wrong environment:
- **Unit suite** — `vitest.unit.config.ts`. `environment: "node"`. Includes
  `tests/unit/**/*.test.ts` only (`*.test.tsx` is explicitly excluded).
  Setup file: `tests/setup-unit.ts`. Run via the `test:unit` workflow or
  `npx vitest run --config vitest.unit.config.ts`.
- **DOM suite** — `vitest.dom.config.ts`. `environment: "jsdom"`. Includes
  `tests/unit/**/*.test.tsx` and uses `tests/setup-dom.ts` to wire up
  `@testing-library/jest-dom` matchers. Use this suite for any test that
  needs to mount React with `@testing-library/react`, query the DOM via
  `screen.getByTestId`, or drive interactions with
  `@testing-library/user-event`. Run via the `test:dom` workflow or
  `npx vitest run --config vitest.dom.config.ts`.
- **Contracts suite** — `vitest.contracts.config.ts`. Schema and
  state-machine invariants. Pure node, no DB.
- **Pre-deploy gate** — `vitest.config.ts`. Runs unit (`*.test.ts`) +
  contracts. Does not currently include the DOM suite; CI runs `test:dom`
  as a separate workflow alongside the pre-deploy gate.
- All four configs extend `vitest.shared.ts`. When adding a shared option
  (esbuild JSX, resolve aliases, common excludes), change it there — do
  not duplicate it across configs.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com