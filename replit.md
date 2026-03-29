# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. Its core purpose is to provide a reliable, certifiable, and reproducible AI content generation platform, enforcing "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project aims to deliver trustworthy and consistent AI-generated content through advanced analysis, content synthesis, and proof-of-execution capabilities, ensuring high integrity and certifiability in AI outputs.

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

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages commercial and psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement, including adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v4 — Logical Phase)**: Ensures verifiable execution proofs using a logical-phase-aware hashing formula (proof version 4). Logical Phase and Execution Unit are distinct concepts: LogicalPhase = accountability unit for proof chain, audit, validation, UI; ExecutionUnit = runtime optimization unit that may contain multiple logical phases. Hash chain operates on logical phases with `phase_id`, `structured_input_hash`, `structured_output_hash`, `previous_phase_hash`, `protocol_version`, `execution_version`. Sessions carry `execution_version` and `protocol_version` fields set at creation. Legacy sessions (pre-Governor, `execution_version=legacy`) use sequential execution with v3 hashing; new sessions (`execution_version=governor-v1`) use logical phase hashing (v4). Phase output parser (`server/lib/runtime/proof/phase-output-parser.ts`) supports combined execution unit outputs with degraded-mode fallback. Decision proof objects and certificates include both version fields.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder. Includes a Scan Layer for non-factual outputs, structural validation, and enforcement repairs. Domain detection supports 4 categories (startup, workplace, compliance, general).
- **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` ensuring constraint enforcement and consistency across phases. It includes shared state management, state injection, phase gating, various validators (e.g., `validatePrimaryRiskAlignment`, `validateInstructionCompliance`), state extractors, and instruction repair mechanisms.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and a phase timeline, accessible via a dedicated `/verify` page.
- **Decision Proof Objects**: Standardized, HMAC-signed objects containing input hashes, decisions, risks, reasoning fingerprints, confidence, execution hashes, and deterministic replay data, stored in `decision_proof_objects` table for tamper resistance.
- **External Verification Layer**: Endpoint (`/v1/verify`) for validating both legacy hash chain proofs and Decision Proof Objects by recomputing hashes and validating HMAC signatures.
- **Enterprise Audit API**: Authenticated endpoints (`/v1/audit`) for structured JSON audit records of sessions.
- **Decision Certificate System**: Hash-chain cryptographic certificates auto-generated after valid session completion. SHA-256 hash chain binds sessionId → inputHash → constraintSelectionSnapshot → validatedFields → v2Output → validationResults → timestampChain into a single `certificateHash`. Stored in `decision_certificates` table (unique per session). Public verification at `GET /api/certificates/verify/:certificateHash` (returns integrity status, no private data). Admin JSON at `GET /api/certificates/:sessionId`, HTML at `GET /api/certificates/:sessionId/html`, list at `GET /api/admin/certificates`. User download via existing certificate button on session-view. Admin Certificates tab in InsightsHub.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions (legacy, used when no decision certificate exists).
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
- **Synthesis Correction Layer**: Implements hard enforcement for public output, transforming `DecisionState` into V2 user output (no labeled headers). Internal 6 fields validated (DECISION, PRIMARY RISK, WHY, REVERSAL, ACTION, CONFIDENCE) — each max 1 sentence enforced by sentence count. WHY = dominantConstraint only (all other factors discarded). Risk requires WHO/WHAT/WHEN structure. Reversal grounded in input data. Decisiveness validation bans hedging/qualifiers/conditionals. V2 deterministic code formatter produces: P1 `{decision}, because {why}.`, P2 `{primaryRisk}.`, P3 `This changes if {reversal}.`, P4 `{doThisNext}.`, Final `Confidence: {confidence}` — zero LLM involvement in presentation.
- **WHY Logic Correctness Enforcement Layer**: A hard validation layer that runs after all other enforcement passes, ensuring the single-sentence WHY is logically consistent, non-contradictory, and single-driver (no conjunction lists).
- **Constraint Selection Engine**: Pairwise elimination tournament for dominant constraint selection. Extracts constraints from phase outputs, classifies into 6 categories (survival > dependency > time > irreversibility > structural > opportunity), runs forced-choice pairwise comparisons, cross-validates via reversed presentation order, and stores full audit trail. Psych boundary gate prevents psych phases from overriding selection unless materially new user-grounded constraints surface. Admin API: `GET /api/admin/sessions/:id/constraint-selection`. Types: `ConstraintSelection`, `ConstraintSelectionCandidate`, `ConstraintEliminationRound` in `decision-state.ts`. Engine: `server/lib/runtime/constraint-selection-engine.ts`.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally from phase outputs, with authority-tier enforcement during merges and reconciliation with synthesis for gap filling.
- **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections and preventing illegal states.
- **Field-First Generation Layer**: Generates all 6 public output fields directly via a targeted LLM call as the primary path, not a fallback, with explicit rubrics for fields like Confidence.
- **Confidence Unification**: Ensures a single confidence value flows from the post-synthesis evaluator through the state and into public output.
- **Corruption Recovery & Hard Fail Enforcement**: Detects and attempts to recover from corruption per phase. Unrecoverable corruption leads to hardlock.
- **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
- **Session Finalization Pipeline**: A consolidated function for comprehensive session completion, including quality gates and scoring.
- **Execution Governor**: Sole authority for all routing decisions, including complexity classification, tier assignment (LOW/MEDIUM/HIGH), execution budgets, synthesis budgets, phase skip decisions, runtime sufficiency hooks, route adaptation authorization, and pre-synthesis decision type classification. Module: `server/lib/runtime/execution-governor.ts`.
- **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution.
- **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows users to select between full calibrated routes (ANALYZE) and a 2-phase pipeline (EXPRESS).
- **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
- **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
- **Live Structure Stream**: Second output channel for invariant structural insights during multi-phase processing.
- **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer, with a clear boundary (`server/lib/system-boundary.ts`) and domain (`server/lib/domain-wedge.ts`).
- **REST API Spec**: OpenAPI-style specification in `server/api-spec.ts`.
- **Health Endpoint**: GET `/v1/health` for system status.
- **System Manifest**: GET `/v1/system-manifest` for boundary and domain manifests.
- **Integration SDKs**: Node.js and Python SDKs available, wrapping all REST API endpoints.

**Integration SDKs**
- **Node.js SDK**: `sdk/node/index.ts` — TypeScript client (`ResonanceClient`) wrapping all REST API endpoints.
- **Python SDK**: `sdk/python/resonance_sdk.py` — Python client (`ResonanceClient`) with type hints.
## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com