# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its primary goal is to provide a reliable, certifiable, and reproducible AI content generation platform, ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project aims to deliver trustworthy and consistent AI-generated content through advanced analysis, content synthesis, and proof-of-execution capabilities, ensuring high integrity and certifiability in AI outputs with business vision of providing a reliable, certifiable, and reproducible AI content generation platform.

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

The application features distinct Public User Interface and Admin Control Panel layers with a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode, three-zone layout, cyberpunk/luxury color palette, specific typography, analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, and reproducibility features.
- **Visualization**: CircularProtocolEngine for progress and InsightFeed for contextual messages.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings. Breadcrumbs provide hierarchical navigation on deep admin pages.
- **Public UX Enhancements**: Mobile bottom navigation (persistent across public routes), keyboard shortcuts (Cmd/Ctrl+K, Cmd/Ctrl+E), Recent Sessions popover (account holders + multi-use invite users), system health status bar, and first-run onboarding tooltip tour.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages commercial and psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement, including adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v4 — Logical Phase)**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder, including a Scan Layer for non-factual outputs, structural validation, and enforcement repairs.
- **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` ensuring constraint enforcement and consistency.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and a phase timeline, accessible via a dedicated `/verify` page.
- **Decision Proof Objects**: Standardized, HMAC-signed objects containing input hashes, decisions, risks, reasoning fingerprints, confidence, execution hashes, and deterministic replay data, stored in `decision_proof_objects` table for tamper resistance.
- **External Verification Layer**: Endpoint (`/v1/verify`) for validating both legacy hash chain proofs and Decision Proof Objects.
- **Enterprise Audit API**: Authenticated endpoints (`/v1/audit`) for structured JSON audit records of sessions.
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
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs by human reviewers.
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean V2 public decision output, enforced by validators to prevent private leakage.
- **Global Admin Access Control Hardlock**: Defense-in-depth admin data protection with: (1) Route inventory classifying every endpoint as admin-only/public-serialized/public-open, (2) Admin endpoints return 404 empty body for non-admin users, (3) Allowlist-first public serializer (`PublicDecisionDTO`) with no spread operators, (4) Recursive boundary validator catching nested admin fields, (5) Text-pattern kill-switch (`validateNoAdminLeak`) scanning final JSON before send, (6) Synthesis input guard rejecting admin/audit/validator/trace structures, (7) Cache-Control: no-store on admin responses, (8) Public error normalization (no stack traces/internal codes), (9) `monitoringSignal` excluded from public DTO. Located in `server/lib/admin-access-control/`.
- **Synthesis Correction Layer**: Implements hard enforcement for public output, transforming `DecisionState` into V2 user output with specific formatting and validation rules.
- **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency, non-contradiction, and single-driver reasoning for the "WHY" explanation.
- **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection with: source priority enforcement (explicit user input > decision-state facts > phase outputs > psych interpretations), 3-component candidate validation (affected system + failure mode + consequence path), deterministic-first non-constraint filtering and semantic normalization, 5-criterion sequential pairwise contract (non_recoverability → time_sensitivity → dependency_impact → systemic_cascade → financial_impact), protected-system auto-rank with formal override rules, collapse-risk protection, stability triple-run verification, semantic hard-discard enforcement at pre/post-synthesis checkpoints, grounding validation (always hard-fail), max 2 psych re-selection runs, 7 blocking validators in strict execution order with max 2 recomputations, and admin-only selection trace with serializer boundary enforcement.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally from phase outputs with authority-tier enforcement during merges.
- **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections. Includes the **Decision Output Completion Truth Lock** — a strict serializer (`serializePublicDecisionOutputStrict`) that blocks legacy fallback for public completion paths, a `validateDecisionCompletionTruth()` gate that verifies all 6 required output fields are present/non-placeholder, sharpening succeeded without fallback, and confidence score/label are reconciled. Failed truth checks produce `DECISION_OUTPUT_INVALID` terminal state. Same-output detection in the sharpening loop marks structurally unresolvable violations to conserve budget.
- **Field-First Generation Layer**: Generates all 6 public output fields directly via a targeted LLM call as the primary path.
- **Confidence Unification**: Ensures a single confidence value flows from the post-synthesis evaluator through the state and into public output.
- **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase, leading to hardlock on unrecoverable issues.
- **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
- **Session Finalization Pipeline**: A consolidated function for comprehensive session completion, including quality gates and scoring.
- **Decision-Route Authority**: Hard gate that classifies decision-type inputs (personal tradeoffs, "what should I do") and enforces decision-only routing by stripping forbidden phase families (literal_observation, symbolic_interpretation, media_analysis, content_object), ensuring decision sessions produce `publicDecisionOutput` artifacts. Includes fail-fast forbidden-phase checks in the sequential loop and completion truth enforcement. Located in `server/lib/runtime/decision-route-authority.ts`.
- **Pre-Decision Inevitability Gate**: Runs after DRA classification but before phase execution. Uses an LLM call to evaluate whether a decision is already structurally determined (dominant constraint identifiable, non-recoverable, time-sensitive, no competing factor outranks). When inevitable, skips analytical/decomposition phases and uses a minimal direct-decision route. Enforced by 4 blocking validators (gate ran, no forbidden analysis when inevitable, ambiguity justification if analysis ran, direct path for inevitable cases). Located in `server/lib/runtime/inevitability-evaluator.ts`.
- **Execution Governor**: Sole authority for all routing decisions, including complexity classification, tier assignment, execution budgets, and phase skip decisions.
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

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com