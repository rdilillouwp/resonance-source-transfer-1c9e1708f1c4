# RESONANCE Runtime Engine

## ⚠️ PROTECTED SETTINGS — READ BEFORE TOUCHING ANY FILE

These are permanent decisions made by the owner. Any agent that modifies these without an explicit instruction to do so has made an error. There is no task or refactor that justifies changing them.

### `client/src/components/resonance/OutputRing.tsx`
- `ringRotationDeg` MUST be `0`. The outer category rings must NOT rotate. Do not reintroduce `cogRotation * ringSpeed` or any other rotation expression here. The rings must stay fixed.
- `segGap` MUST be `0.008` or smaller. Do not increase this value — larger gaps cause the ring segments to visually separate and break the circle.

### `client/src/components/home/command-input.tsx`
- The email notification input (`data-testid="input-notify-email"`) MUST have an `onKeyDown` handler that triggers `onRun()` when Enter is pressed. Do not remove it.

### General
- The outer category rings in the Resonance Wheel are NOT supposed to rotate independently at different speeds. If you see `ringSpeed`, `ringDirection`, or per-ring differential rotation being introduced anywhere in the resonance component directory — that is a bug, not a feature.
- Do not change any visual behavior of the ResonanceWheel without an explicit instruction. This component has been tuned specifically and changes revert previous work.

---

## Overview
RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its primary purpose is to deliver reliable, certifiable, and reproducible AI content by enforcing "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs, addressing the market need for trustworthy and auditable AI-generated content. The project aims to provide a platform where the integrity and traceability of AI-generated content are paramount.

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

The application features distinct Public User Interface and Admin Control Panel layers, supporting a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX Decisions**: Dark mode, three-zone layout, cyberpunk/luxury color palette, custom typography, analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, reproducibility features, mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding tooltip tour.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Codex v2 UI** (`client/src/codex-v2/`): Rebuilt public-facing and admin UI with permanent left sidebar (CODEX / DECISION ENGINE, "VERITAS OMNIA VINCIT"), `CodexShell` with cone-dominant LEFT ~55% / tier-status RIGHT 248px layout, and gold Orbitron/JetBrains Mono design system. Files: `design-system.tsx`, pages: `CodexHome`, `CodexLogin`, `CodexRegister`, `CodexForgotPassword`, `CodexInvitePreview` (uses wouter `useParams<{code}>`), `CodexSessionHistory` (filter tabs: ALL/COMPLETED/INTERRUPTED/ERROR), `CodexSessionAnalytics` (overview/tier/insights tabs), admin: `CodexDashboard` (no CodexShell — AdminPanel provides layout), `CodexSessionsHub` (no CodexShell). All routes wired in App.tsx; original pages NOT mutated.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Key Features**:
    - **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
    - **Canonical Proof Chain (v4)**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula.
    - **Final Answer Synthesis Engine**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder.
    - **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
    - **Decision Proof Objects**: Standardized, HMAC-signed objects for tamper resistance, supporting an external verification endpoint.
    - **Decision Certificate System**: Hash-chain cryptographic certificates auto-generated after valid session completion.
    - **Output Bundle System**: Stores structured JSON bundles of completed sessions.
    - **Execution Mode & Permission System**: Two-tier role system with immutable logging.
    - **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
    - **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
    - **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset with robust security architecture.
    - **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for complex prompts, building structured problem models, generating hypotheses, and producing uncertainty maps.
    - **Evidence Grounding Layer**: Epistemic control layer tracking reasoning premises grounding, building claim registries, and computing grounding coverage metrics, blocking certification for critical unverified claims.
    - **Deterministic Cognition Enforcement**: 9-step pipeline with mandatory state objects, composite scoring, adversarial evaluation, and deterministic selection.
    - **Execution Governor**: Sole authority for routing decisions, complexity classification, tier assignment, and execution budgets.
    - **Trust-State Alignment**: Finalization gate consuming explicit TrustInputs, enforcing certification rules based on trust signals.
    - **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection.
    - **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases.
    - **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows users to select between full calibrated routes and a 2-phase pipeline.
    - **Pre-Scan & Contradiction Flags**: Detects contradictions/ambiguity/missing context in user input before execution (ANALYZE mode only) and provides clarifying questions.
    - **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
    - **REST API Spec**: OpenAPI-style specification with health and system manifest endpoints.
    - **Integration SDKs**: Node.js and Python SDKs.
    - **Database Resilience**: Configured with production-grade pool settings and health checks.
    - **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, accessible via a dedicated `/verify` page.
    - **Outcome Feedback Loop**: Users can report analysis correctness after a delay, with accuracy metrics on user profiles and aggregate stats for admins.
    - **Enterprise Audit API**: Authenticated endpoints for structured JSON audit records.
    - **Proof Certificate Export**: Downloadable self-contained HTML proof certificates.
    - **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
    - **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
    - **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
    - **Benchmark System**: Curated datasets for automated comparison scoring and regression testing.
    - **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
    - **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean V2 public decision output.
    - **Global Admin Access Control Hardlock**: Defense-in-depth admin data protection.
    - **Synthesis Correction Layer**: Enforces public output transformations.
    - **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency, non-contradiction, and single-driver reasoning for explanations.
    - **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection.
    - **Progressive DecisionState Architecture**: DecisionState built incrementally with authority-tier enforcement.
    - **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections.
    - **Field-First Generation Layer**: Generates all 6 public output fields via targeted LLM calls.
    - **Confidence Unification**: Ensures a single confidence value flows to public output.
    - **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase, leading to hardlock on unrecoverable issues.
    - **Inter-Phase Semantic Verification**: AI-powered coherence checks between phases with fail-open degradation.
    - **Spine Grounding Enforcement**: Entity overlap verification between source output and spine.
    - **Decision-to-Evidence Alignment Gate**: Validates evidence backing for decision sessions with repair attempts.
    - **Finalization Status Model**: Sessions use certified/degraded/failed/hardlocked status taxonomy with automatic status adjustments.
    - **Expanded Protocol Leak Detection**: Covers all internal component names.
    - **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
    - **Session Finalization Pipeline**: Consolidated function for comprehensive session completion.
    - **Decision-Route Authority**: Hard gate classifying decision-type inputs and enforcing decision-only routing.
    - **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined, skipping analytical phases for inevitable cases.
    - **Phase Classification System**: Each phase classified as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`, tracking `enforcement_coverage_ratio`.
    - **Atomic Constraint Parsing**: Merged constraint blobs decomposed into individual atomic constraints.
    - **Cost & Speed Dashboard**: Admin page for cost and aggregate stats.
    - **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
    - **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
    - **Live Structure Stream**: Second output channel for invariant structural insights.
    - **Reward System**: Grants bonus uses on invite codes.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com
    - **Failure-Family Regression Benchmark Harness (Task #583)**: Converts AI reasoning failure patterns into permanent benchmark families. Scores patches against regression suites, blocks deployments on regression, and produces structured patch impact reports. Sits above ADES + SLFL hardening engine. Features: 10 canonical failure families (BF1-BF10), 40+ case items, structural C1-C10 scoring engine, adjacency/holdout runner, pre-deploy gate, failure promotion pipeline with SHA-256 deduplication, longitudinal metrics tracker, patch impact report generator, and 5-tab admin panel at /admin/benchmark-harness.
