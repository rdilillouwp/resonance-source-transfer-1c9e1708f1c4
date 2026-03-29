# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its primary purpose is to deliver a reliable, certifiable, and reproducible AI content generation platform, ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project aims to provide trustworthy and consistent AI-generated content through advanced analysis, content synthesis, and proof-of-execution capabilities.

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
- **UI/UX**: Dark mode, three-zone layout, cyberpunk/luxury color palette, specific typography (Orbitron, JetBrains Mono, Inter), analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, and reproducibility features.
- **Visualization**: CircularProtocolEngine for progress visualization and InsightFeed for contextual messages.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages commercial and psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement. It implements adaptive phase routing, self-correction, auto-recovery, and an integrity score system with 3-tier certification.
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v2)**: Ensures verifiable execution proofs using a unified hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers, employing a 5-step recovery ladder. Includes a Scan Layer for non-factual outputs and structural validation.
- **Integrated Decision Stack**: Executes Phases 2-5 with shared `DecisionRuntimeState` derived from Phase 1 output and `LockedConstraintContext`. Features state injection, phase gating, validators for alignment and compliance, state extractors, and instruction repair.
- **Public Session Evidence Layer**: Provides public-facing session details, including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system with immutable logging for administrative overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
- **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
- **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
- **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset functionalities.
- **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
- **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users building persistent calibration profiles.
- **Benchmark Dataset System**: Curated datasets for automated comparison scoring and regression testing.
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs by human reviewers.
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean 6-section public decision output, enforced by validators to prevent private leakage.
- **Synthesis Correction Layer**: Implements a 24-section hard enforcement specification for public output, transforming `DecisionState` into user output through multiple passes and specific validation rules for each section (e.g., Decision, Primary Risk, WHY, Reversal, Action, Confidence).
- **WHY Logic Correctness Enforcement Layer**: A hard validation layer that runs after all other enforcement passes, ensuring logical consistency and causality within the 'WHY' section, including conflict resolution and strict causal chain validation.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally from phase outputs, with authority-tier enforcement during merges and reconciliation with synthesis for gap filling.
- **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections and preventing illegal states.
- **Field-First Generation Layer**: Generates all 6 public output fields directly via a targeted LLM call as the primary path, not a fallback, with explicit rubrics for fields like Confidence.
- **Confidence Unification**: Ensures a single confidence value flows from the post-synthesis evaluator through the state and into public output.
- **Corruption Recovery & Hard Fail Enforcement**: Detects and attempts to recover from corruption per phase through domain, task, topical, and decision relevance checks. Unrecoverable corruption in core phases leads to hardlock.
- **Alignment Calibration Layer**: Classifies decision modes and input types, and recomputes Value Per Run (VPR) and confidence post-synthesis.
- **Session Finalization Pipeline**: A consolidated function for comprehensive session completion, including quality gates and scoring.
- **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution.
- **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
- **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
- **Live Structure Stream**: Second output channel for invariant structural insights during multi-phase processing.
- **Dual-Mode Execution (EXPRESS/ANALYZE)**: Users select between full calibrated routes (ANALYZE) and a 2-phase pipeline (EXPRESS).

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com