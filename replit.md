# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. Its core purpose is to provide a reliable, certifiable, and reproducible AI content generation platform by ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The platform aims to deliver trustworthy and consistent AI-generated content with high integrity and certifiability.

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
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v4 — Logical Phase)**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder, including a Scan Layer, structural validation, and enforcement repairs.
- **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, accessible via a dedicated `/verify` page.
- **Decision Proof Objects**: Standardized, HMAC-signed objects containing input hashes, decisions, risks, reasoning fingerprints, confidence, execution hashes, and deterministic replay data, stored in `decision_proof_objects` table for tamper resistance.
- **External Verification Layer**: Endpoint (`/v1/verify`) for validating proofs.
- **Enterprise Audit API**: Authenticated endpoints (`/v1/audit`) for structured JSON audit records.
- **Decision Certificate System**: Hash-chain cryptographic certificates auto-generated after valid session completion, stored in `decision_certificates` table.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system with immutable logging for administrative overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
- **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
- **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
- **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset functionalities.
- **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
- **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
- **Benchmark Dataset System**: Curated datasets for automated comparison scoring and regression testing.
- **Benchmark Proving Ground**: Evidence-based benchmark cases system with structured data model (`benchmark_cases` table). Five categories: Failure Prevention (hardlock), Contradiction Detection, Unsupported Certainty Control, Ambiguous Decision Quality, and Hidden Insight/Crux Detection. Each case stores prompt, baseline/protocol outputs, verdict (protocol_win/baseline_win/mixed), confidence (high/medium/low), evaluator rationale, source type, and baseline issues/protocol advantages arrays. Admin tools for create/edit/approve/reject/feature/unfeature/archive/duplicate cases. Public page shows featured case, category groups, aggregated metrics with tooltips, methodology section with glossary, proof wall, and hardlock showcase. Seed data provides 10 curated cases across all 5 categories.
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean V2 public decision output, enforced by validators to prevent private leakage.
- **Global Admin Access Control Hardlock**: Defense-in-depth admin data protection including route inventory, 404 for non-admin endpoints, allowlist-first public serialization, recursive boundary validators, text-pattern kill-switches, synthesis input guards, `Cache-Control: no-store` on admin responses, public error normalization, and exclusion of `monitoringSignal` from public DTOs.
- **Synthesis Correction Layer**: Implements hard enforcement for public output, transforming `DecisionState` into V2 user output with specific formatting and validation rules.
- **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency, non-contradiction, and single-driver reasoning for explanations.
- **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection with source priority enforcement, 3-component candidate validation, semantic normalization, 5-criterion sequential pairwise contract, protected-system auto-rank, collapse-risk protection, stability triple-run verification, semantic hard-discard enforcement, grounding validation, max 2 psych re-selection runs, and 7 blocking validators.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally from phase outputs with authority-tier enforcement during merges.
- **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections, including `Decision Output Completion Truth Lock`.
- **Field-First Generation Layer**: Generates all 6 public output fields directly via a targeted LLM call.
- **Confidence Unification**: Ensures a single confidence value flows from the post-synthesis evaluator to public output.
- **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase, leading to hardlock on unrecoverable issues.
- **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
- **Session Finalization Pipeline**: A consolidated function for comprehensive session completion, including quality gates and scoring.
- **Decision-Route Authority**: Hard gate classifying decision-type inputs and enforcing decision-only routing by stripping forbidden phase families, ensuring `publicDecisionOutput` artifacts.
- **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined, skipping analytical phases for inevitable cases.
- **Execution Governor**: Sole authority for routing decisions, complexity classification, tier assignment, execution budgets, and phase skips.
- **Cost & Speed Dashboard**: Admin page showing per-session cost breakdown (tokens, estimated $ using model-specific pricing), aggregate stats (avg cost/latency by route profile), model usage breakdown, 30-day trend visualization, and route governance savings from phase skipping. API routes at `/api/admin/operations/*`.
- **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution.
- **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows users to select between full calibrated routes and a 2-phase pipeline.
- **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
- **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
- **Live Structure Stream**: Second output channel for invariant structural insights during multi-phase processing.
- **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
- **REST API Spec**: OpenAPI-style specification.
- **Health Endpoint**: GET `/v1/health` for system status.
- **System Manifest**: GET `/v1/system-manifest` for boundary and domain manifests.
- **Integration SDKs**: Node.js and Python SDKs available, wrapping all REST API endpoints.
- **Reward System**: Grants bonus uses on invite codes for qualifying actions (email verification, feedback, referral).

## Database Resilience
- **Pool Configuration** (`server/db.ts`): Production-grade settings with keepalive, connection/idle timeouts, max pool size of 30 (was 20), connectionTimeoutMillis of 5000 (was 10000), statement_timeout of 30s, and a `pool.on('error')` handler that logs without crashing.
- **`retryQuery` Wrapper** (`server/db.ts`): Exported helper that retries transient DB errors (ECONNRESET, connection terminated, auth timeout, etc.) with exponential backoff up to 3 attempts.
- **Pool Health Check** (`server/db.ts`): `startPoolHealthCheck()` runs a `SELECT 1` every 60s, logging `[DB-HEALTH]` warnings on failure as an early breadcrumb before session crashes.
- **Pool Metrics Logging** (`server/db.ts`): `startPoolMetricsLogging()` logs total/idle/waiting connection counts every 5 minutes under `[DB-POOL-METRICS]`.
- **Loop Crash Hardening** (`server/routes.ts`): The `runSequentialLoop` catch block always logs the original error to stdout first, then wraps every DB call in individual try/catch so one failure doesn't prevent the next.
- **Watchdog** (`server/routes.ts`): Single consolidated loop runs every 90s (was two separate loops at 60s and 180s), detects stuck sessions after 2min inactivity, includes stall detection. Uses guard flag to prevent overlapping runs. `detectStuckSessions` uses a single SQL query with NOT EXISTS instead of N+1 pattern.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com