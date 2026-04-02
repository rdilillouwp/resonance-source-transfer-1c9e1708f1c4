# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. It aims to provide a reliable, certifiable, and reproducible AI content generation platform by ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The platform delivers trustworthy and consistent AI-generated content with high integrity, addressing the market demand for auditable AI content.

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

The application has distinct Public User Interface and Admin Control Panel layers with a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode, three-zone layout, cyberpunk/luxury color palette, specific typography, analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, and reproducibility features.
- **Visualization**: CircularProtocolEngine for progress and InsightFeed for contextual messages.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Public UX Enhancements**: Mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding tooltip tour.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Key Features**:
    - **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
    - **Canonical Proof Chain**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula.
    - **Final Answer Synthesis Engine**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder.
    - **Decision Proof Objects**: Standardized, HMAC-signed objects for tamper resistance.
    - **Decision Certificate System**: Hash-chain cryptographic certificates auto-generated after valid session completion.
    - **Output Bundle System**: Stores structured JSON bundles of completed sessions.
    - **Execution Mode & Permission System**: Two-tier role system with immutable logging.
    - **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
    - **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
    - **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset.
    - **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
    - **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for MEDIUM/HIGH complexity prompts, building structured problem models, generating hypotheses, and producing uncertainty maps.
    - **Evidence Grounding Layer**: Epistemic control layer tracking reasoning premises grounding, building claim registries, and computing grounding coverage metrics.
    - **Deterministic Cognition Enforcement**: 9-step pipeline with mandatory state objects, composite scoring, adversarial evaluation, and deterministic selection.
    - **Execution Governor**: Sole authority for routing decisions, complexity classification, tier assignment, and execution budgets.
    - **Trust-State Alignment**: Finalization gate consumes explicit TrustInputs, enforcing certification rules based on trust signals.
    - **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection.
    - **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution.
    - **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows users to select between full calibrated routes and a 2-phase pipeline.
    - **Pre-Scan & Contradiction Flags**: Pre-scan layer detects contradictions/ambiguity/missing context in user input before execution (ANALYZE mode only) and shows up to 3 clarifying questions. Non-blocking contradiction flags are assembled post-execution from phase outputs and surfaced in session results via `trustSignals.contradictionFlags`. Pre-scan service at `server/lib/runtime/pre-scan-service.ts`, API at `POST /api/public/pre-scan`, UI panel in `home.tsx`, result rendering via `ContradictionFlagsPanel` in `session-result-components.tsx`.
    - **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
    - **REST API Spec**: OpenAPI-style specification with `/v1/health` and `/v1/system-manifest` endpoints.
    - **Integration SDKs**: Node.js and Python SDKs.
    - **Database Resilience**: Configured with production-grade pool settings, `retryQuery` helper, pool health checks, and a consolidated watchdog.
    - **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, accessible via a dedicated `/verify` page.
    - **Outcome Feedback Loop**: Users can report whether analyses were correct after a configurable delay (default 7 days). Ratings: Spot On, Partially Right, Missed the Mark, Too Early to Tell. Accuracy metrics appear on user profile pages. Aggregate outcome stats (with recent feedback list) are visible on the admin Operations Dashboard. Outcome data is surfaced in adaptive memory retrieval to calibrate future analysis confidence. Schema: `outcomeFeedback` table with unique constraint per session. Routes: POST/GET `/api/public/outcome-feedback`, GET `/api/public/outcome-accuracy`, GET `/api/admin/outcome-stats`. Configurable via `appSettings` key `outcome_feedback_delay_days`.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com