# RESONANCE Runtime Engine

## Overview
The RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its primary goal is to provide trustworthy, auditable, and reproducible AI-generated content through "Controlled AI, Certified Output." This is achieved by enforcing strict phase sequencing, deterministic validation, robust retry mechanisms, global constraint enforcement, and verifiable execution proofs. The project aims to meet the market demand for reliable and traceable AI content.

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

## System Architecture

The application implements a two-tier role system (User and Admin) and comprises distinct Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX Decisions**: Dark mode, three-zone layout, cyberpunk/luxury color palette, custom typography, analysis type selection, image upload, comparative analysis, telemetry display, proof modal, reproducibility features, mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Codex v2 UI**: Features a permanent left sidebar, `CodexShell` layout (cone-dominant LEFT ~55% / tier-status RIGHT 248px), and a gold Orbitron/JetBrains Mono design system.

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

## Artifact Quality Contract (Task #960)

The public-facing result of every completed run is rendered from a typed
`ArtifactDocument` (see `shared/artifact-contract.ts`). Six fixed sections in
this exact order: Executive Verdict → Confidence & Trust → Core Answer →
Decision/Action Guidance → Supporting Proof → Export. The document is built
deterministically from run state by `server/lib/artifact-quality/build-artifact.ts`
and validated by a fail-closed gate that downgrades CERTIFIED to ADVISORY (or
WITHHELD) rather than fabricate. A deterministic adversary pass attaches a
strongest counter-argument and rebuttal to Supporting Proof; if the attack
lands, the run cannot publish as CERTIFIED. Decision Strength
(STRONG/MODERATE/WEAK/INSUFFICIENT) is independent of publication state and
is computed from confidence + missing inputs + contradictions + adversary
outcome. Falsifiability statements are persisted with discrete condition,
timeframe, and conclusion-id fields.

UI is rendered by `client/src/components/artifact/ArtifactView.tsx`.
Local PDF + plain-text exports come from `server/lib/artifact-quality/export-pdf.ts`
and `export-text.ts` and mirror the on-screen sections exactly.

Local verification:

    npx tsx scripts/artifact-quality-verify.ts

Runs the artifact-quality test suite and writes inspectable PDF/text/json
fixtures into `test-output/artifact-quality/`.

## Master Coherence Contract (Task #933)

System-wide single chokepoint for the publication outcome. Every finalized
session resolves through `server/lib/runtime/coherence-resolver.ts` to exactly
one `publication_state` (`certified | advisory | withheld`) with mutually
exclusive `advisory_reason` / `withhold_reason` enums. Shared contract lives
in `shared/coherence-contract.ts`. Gated behind `MASTER_COHERENCE_V1` (default
OFF — set the env var to flip on at runtime, no restart needed). The 30-day
backfill `scripts/backfill-coherence-states.ts --apply` is idempotent via the
`coherenceContractVersion` stamp. Public viewer endpoints (`/api/public/session/:id/view`
and `/api/verify/:verificationId`) return 403 with plain-language copy from
`PUBLICATION_TRUST_COPY.withheld` when state is withheld.

## Internal Terminal-State Vocabulary (Task #993)

Single canonical lowercase enum lives in `shared/terminal-state.ts`:
`certified | advisory | withheld`. Both `PublicationState`
(`shared/artifact-contract.ts`, `shared/publication-contract.ts`) and
`DeliveryTier` (`shared/delivery-tier.ts`) are now type aliases that re-export
`TerminalState`. The legacy `PROVISIONAL` value collapses into `advisory`;
`FAILED` is demoted to a non-terminal `technical_failure_code` diagnostic
attached to a `withheld` terminal state by `assessDeliveryTier`. Display
labels (uppercase "CERTIFIED" / "ADVISORY" / "WITHHELD") still come from
`PUBLICATION_STATE_LABEL` for PDF/text exports — the wire/internal value
is always lowercase. The #992 cross-surface contract stays byte-identical.
Guard test: `tests/unit/terminal-state-vocabulary.test.ts`.

## Decision Recovery (Task #995)

Production runtime no longer hardlocks safe decision-shaped prompts as
`INSUFFICIENT`. Advisory recovery is **mandatory** before any withhold on a
prompt that `detectDecisionShape` recognises (binary / comparative /
prioritization / experiment / timing / remediation). Only four canonical
codes bypass recovery and ship the canned withhold message:

`NO_DECISION_OBJECT | STRUCTURAL_INCOHERENCE | SUBJECT_MATTER_MISSING_BEYOND_RECOVERY | SAFETY_BLOCKED`

Strict whitelist + decision-shape detector + 9-field `AdvisoryArtifact`
schema (`bottomLine`, `decisionDrivers`, `assumptions`, `reversalConditions`,
`nextAction`, `confidencePosture`, `recommendedAction`, `verifyBeforeActing`,
`state`) live in `shared/decision-recovery-contract.ts`. The single shared
runtime helper `recoverDecisionUnderUncertainty` lives in
`server/lib/runtime/decision-recovery.ts` and is enforced single-definition
by a guard test.

Wiring sites:
- `server/lib/runtime/output/answerability-evaluator.ts` — downgrades
  `band: "low"` to `"qualified"` when shape is detected and not safety-
  blocked / structurally incoherent / unstable.
- `server/lib/runtime/final-answer-resolver.ts` — both withhold sites
  (hard-withhold gate and end-of-resolver fallback) call
  `tryAdvisoryRecovery` first; on success the artifact is rendered as the
  user-facing answer with `finalPublicAnswerSource = "advisory_recovery"`
  and `finalPublicAnswerClass = "user_final_answer"`. Validator failure
  collapses to `STRUCTURAL_INCOHERENCE` (or `NO_DECISION_OBJECT` when
  shape is absent) — never silent fallback.

`ArtifactSource` (`server/lib/runtime/route-families.ts`) carries
`"advisory_recovery"` so `tagArtifact` accepts the new path. Regression
lock: `tests/unit/decision-recovery-wiring.test.ts` (32 cases — hardlock
fixtures route to advisory, every strict bypass code still fires, schema
validator rejects/accepts, detector taxonomy covered, single-definition
guard).

`server/lib/runtime/publication-state.ts` carries an upstream advisory
escape: when `decidePublicationState` would otherwise resolve to
`WITHHELD_CROSS_PHASE_CONTRADICTION` and the call site supplies a
decision-shaped `promptText` with `safetyBlocked === false` and no
structural failure beyond R6, the decision is rerouted to advisory
(`ADVISORY_R6_FIELD_PROJECTION_GAP`) so the resolver downstream can
synthesize the artifact. Both `phase-controller.ts` call sites
(direct `decidePublicationState` and `resolveCoherenceDecision`) thread
`userInput` and the live `safetyBlocked` flag. Stress-13 acceptance:
`STRESS_13PROMPTS_REPORT.md` (sessions 10806–10818, zero withholds).

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com