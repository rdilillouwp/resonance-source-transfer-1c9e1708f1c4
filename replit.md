# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its primary goal is to provide a reliable, certifiable, and reproducible AI content generation platform by ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The platform aims to deliver trustworthy and consistent AI-generated content with high integrity and certifiability, with a business vision to address market demand for trustworthy and auditable AI-generated content.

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
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Public UX Enhancements**: Mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding tooltip tour.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v4 — Logical Phase)**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder.
- **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, accessible via a dedicated `/verify` page.
- **Decision Proof Objects**: Standardized, HMAC-signed objects for tamper resistance.
- **External Verification Layer**: Endpoint (`/v1/verify`) for validating proofs.
- **Enterprise Audit API**: Authenticated endpoints (`/v1/audit`) for structured JSON audit records.
- **Decision Certificate System**: Hash-chain cryptographic certificates auto-generated after valid session completion.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system with immutable logging.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
- **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
- **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
- **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset functionalities.
- **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
- **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
- **Benchmark Dataset System**: Curated datasets for automated comparison scoring and regression testing.
- **Benchmark Proving Ground**: Evidence-based benchmark cases system with structured data model.
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean V2 public decision output, enforced by validators.
- **Global Admin Access Control Hardlock**: Defense-in-depth admin data protection.
- **Synthesis Correction Layer**: Implements hard enforcement for public output, transforming `DecisionState` into V2 user output.
- **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency, non-contradiction, and single-driver reasoning for explanations.
- **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally from phase outputs with authority-tier enforcement during merges.
- **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections.
- **Field-First Generation Layer**: Generates all 6 public output fields directly via a targeted LLM call.
- **Confidence Unification**: Ensures a single confidence value flows from the post-synthesis evaluator to public output.
- **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase, leading to hardlock on unrecoverable issues. Dynamic domain inference replaces static domain lists; corruption triggers at >40% keyword density from zero-overlap domains.
- **Inter-Phase Semantic Verification**: AI-powered coherence checks between phases using gpt-4.1-mini (500 tokens, 15s timeout). Skips for sessions with ≤3 phases. Fail-open to degraded mode, never fail-closed. Stores coherence_score and semantic_verdict on phase_executions.
- **Spine Grounding Enforcement**: Entity overlap verification between source output and spine; falls back to first-sentence-per-section extraction when grounding score < 15%.
- **Decision-to-Evidence Alignment Gate**: Validates Decision/Why/Risk/Action evidence backing for decision sessions. One repair attempt; degrades output status if alignment fails.
- **Finalization Status Model**: Sessions use certified/degraded/failed/hardlocked status taxonomy. All terminal paths (failed, hardlocked, completed) populate output_status, final_status, and failure_reason fields. Quality gate modifications and degraded subsystems automatically set output_status=degraded.
- **Expanded Protocol Leak Detection**: Covers all internal component names (spine-generator, execution-governor, sufficiency-gate, corruption-detector, constraint-selection-engine, synthesis-correction-layer, decision-route-authority, inevitability-evaluator, evidence-credibility, phase-controller, session-tracker, hardlock-manager, quality-gate, finalization-gate, semantic-verifier, runtime spine, governor tier, progressive decision state).
- **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
- **Session Finalization Pipeline**: A consolidated function for comprehensive session completion.
- **Decision-Route Authority**: Hard gate classifying decision-type inputs and enforcing decision-only routing.
- **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined, skipping analytical phases for inevitable cases.
- **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for MEDIUM/HIGH complexity prompts. Builds structured problem models (entities, goals, constraints, causal links), generates 2-4 materially distinct hypotheses, tests the leading hypothesis adversarially, and produces structured uncertainty maps. Results feed into phase context and trust/certification. Bypassed for LOW tier and inevitable decisions with low ambiguity. Trust penalties degrade confidence when cognitive issues are detected. Modules: cognitive-router, cognitive-model-builder, hypothesis-generator, adversarial-challenge, uncertainty-map.
- **Evidence Grounding Layer**: Epistemic control layer that tracks whether reasoning premises are actually grounded. Builds a claim registry for every medium/high cognition run with grounding classes (verified, user_stated, inferred, assumed, unknown). Computes grounding coverage metrics (coverage ratio, strong grounding ratio, critical verified/unverified counts). Detects external evidence requirements for empirical prompts. Evidence grounding gate blocks certification when critical claims are unverified, external evidence is missing, or verification failures exist on critical claims. Output framing guidance ensures confidence is proportional to grounding. The epistemic_grounding_passed flag feeds into the finalization gate as a trust input. Module: evidence-grounding.
- **Deterministic Cognition Enforcement**: 9-step pipeline with 4 mandatory state objects (problem_model, hypotheses[], uncertainty_map, selection_state), exact composite scoring formula, adversarial evaluation with boolean failure conditions, deterministic selection with closed-set SelectionMode enum (single_hypothesis_selected | meta_conclusion_selected | multi_outcome_unresolved | selection_failed), meta-conclusion as first-class outcome, trust state mapping (trusted/tentative/untrusted), anti-rationalization lock, selection record persistence, and LOW-tier bypass. Invalid cognition state hardlocks sessions.
- **Execution Governor**: Sole authority for routing decisions, complexity classification, tier assignment, execution budgets (HIGH tier = 36 phases), and phase skips. No budget trimming — routes are never silently shortened.
- **Phase Classification System**: Each phase classified as REQUIRED_ENFORCEMENT_PHASE or OPTIONAL_ENHANCEMENT_PHASE. Execution coverage tracked (enforcement_coverage_ratio). Required phase skips forbid certification.
- **Trust-State Alignment**: Finalization gate consumes explicit TrustInputs (selection_mode, competing_hypothesis_count, adversarial_failure, fragile_assumption, semantic_validation_passed, spine_integrity_passed, epistemic_grounding_passed). Certification forbidden when disqualifying conditions exist; forced degraded when trust signals warrant it.
- **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection on every spine extraction. Results stored in adaptiveIntelligence and consumed by finalization gate.
- **Atomic Constraint Parsing**: Merged constraint blobs are decomposed into individual atomic constraints with deterministic type/relevance classification before tournament selection.
- **Cost & Speed Dashboard**: Admin page showing per-session cost breakdown and aggregate stats.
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
- **Reward System**: Grants bonus uses on invite codes for qualifying actions.
- **Database Resilience**: Configured with production-grade pool settings, `retryQuery` helper for transient errors, a pool health check, and pool metrics logging. Loop crash hardening and a consolidated watchdog for stuck sessions.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com