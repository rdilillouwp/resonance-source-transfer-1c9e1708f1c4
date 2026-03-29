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
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers, employing a 5-step recovery ladder to ensure output delivery. Includes a Scan Layer for non-factual outputs, structural validation (`enforceScanLayer`), and enforcement repairs. Domain detection supports 4 categories (startup, workplace, compliance, general) for domain-appropriate GPT FAILURE bullets, PRIMARY RISK fallbacks, and self-critique paragraphs. GPT FAILURE bullets are dynamically generated from baseline evidence (not static templates). PRIMARY RISK includes domain-leak detection that blocks startup terms ("viability", "traction", "runway") from appearing in non-startup domains. Quality gate failure forces certification to "provisional" (never "certified" when qualityGatePassed=false).
- **Integrated Decision Stack (Full-Stack Enforcement Rewrite)**: After synthesis + CDL + scan enforcement, Hard Override runs first, then the Integrated Decision Stack (`applyIntegratedDecisionStack`) executes Phases 2-5 with shared `DecisionRuntimeState`. Key features: (a) **Shared State**: `buildDecisionRuntimeState()` extracts decision, dominant constraint (family-mapped), active/resolved constraints, primary risk, and user instruction flags (`noOptions`, `noHedging`, `directOnly`, `noProsCons`) from Phase 1 output + `LockedConstraintContext`; (b) **State Injection**: Each phase prompt receives the immutable shared state block + prior phase results; (c) **Phase Gating**: P2 mandatory if P1 rendered; P3 blocked unless P2 has confidenceScore + stabilityVerdict; P4 blocked unless P3 complete; P5 blocked unless P4 complete — blocked phases emit `PHASE STATUS: BLOCKED / REASON: ...`; (d) **Validators**: `validatePrimaryRiskAlignment` (risk-constraint family match), `validateInstructionCompliance` (no-options/hedging/direct enforcement), `validatePressureFailureTone` (no defensive language on failures), `validateBreakpointSpecificity` (measurable breakpoints), `validateActionFriction` (reject soft/abstract actions), `validateMonitoringSignalSpecificity` (reject abstract signals), `validateDecisionStatusConsistency` (status logic), `validateCrossPhaseConsistency` (cross-phase contradictions); (e) **State Extractors**: `extractPhase2-5State()` parse raw LLM output into typed state objects; (f) **Instruction Repair**: `repairInstructionViolations()` strips violating sentences post-hoc; (g) **Phase Gate Log**: tracks SUCCESS/FAILED/ERROR/BLOCKED per phase. Express route bypasses all post-processing.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, with a dedicated `/verify` page.
- **Decision Proof Objects**: Every completed run generates a standardized Decision Proof Object containing input_hash, decision, primary_risk, reasoning_fingerprint, constraint_map, confidence, execution_hash (SHA-256), HMAC signature, and deterministic replay data (execution_path, model_parameters, decision_state_snapshot). Stored in `decision_proof_objects` table. HMAC-signed for tamper resistance.
- **External Verification Layer**: The `/v1/verify` endpoint accepts both legacy hash chain proofs and Decision Proof Objects. For Decision Proof Objects, it recomputes the execution hash, validates the HMAC signature, and cross-checks against stored proofs, returning VALID/INVALID with detailed mismatch information.
- **Enterprise Audit API**: Authenticated `/v1/audit` and `/v1/audit/:sessionId` endpoints (API key required) provide structured JSON audit records including input, constraints, decision, risk, reasoning fingerprint, confidence, execution path, proof hash, and timestamps. Stored in `enterprise_audit_entries` table.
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
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning from a clean V2 public decision output, enforced by validators to prevent private leakage.
- **Synthesis Correction Layer**: Implements hard enforcement for public output, transforming `DecisionState` into V2 user output (no labeled headers). Internal 6 fields validated (DECISION, PRIMARY RISK, WHY, REVERSAL, ACTION, CONFIDENCE) — each max 1 sentence enforced by sentence count. WHY = dominantConstraint only (all other factors discarded). Risk requires WHO/WHAT/WHEN structure. Reversal grounded in input data. Decisiveness validation bans hedging/qualifiers/conditionals. V2 deterministic code formatter produces: P1 `{decision}, because {why}.`, P2 `{primaryRisk}.`, P3 `This changes if {reversal}.`, P4 `{doThisNext}.`, Final `Confidence: {confidence}` — zero LLM involvement in presentation.
- **WHY Logic Correctness Enforcement Layer**: A hard validation layer that runs after all other enforcement passes, ensuring the single-sentence WHY is logically consistent, non-contradictory, and single-driver (no conjunction lists).
- **Constraint Selection Engine**: Pairwise elimination tournament for dominant constraint selection. Extracts constraints from phase outputs, classifies into 6 categories (survival > dependency > time > irreversibility > structural > opportunity), runs forced-choice pairwise comparisons, cross-validates via reversed presentation order, and stores full audit trail. Psych boundary gate prevents psych phases from overriding selection unless materially new user-grounded constraints surface. Admin API: `GET /api/admin/sessions/:id/constraint-selection`. Types: `ConstraintSelection`, `ConstraintSelectionCandidate`, `ConstraintEliminationRound` in `decision-state.ts`. Engine: `server/lib/runtime/constraint-selection-engine.ts`.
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

## System Boundary & Domain Positioning
- **System Role**: Post-model decision enforcement layer — pipeline: INPUT → MODEL → RESONANCE → OUTPUT
- **System Boundary**: Defined in `server/lib/system-boundary.ts`. The system never replaces the model, never bypasses the model, always post-processes model output, always enforces structure after model generation.
- **Domain Wedge**: Enterprise AI Decision Enforcement — defined in `server/lib/domain-wedge.ts`. Includes constraint templates (audit trail, integrity score, compliance, risk threshold, proof chain, multi-phase minimum) and domain validation rules.
- **REST API Spec**: OpenAPI-style specification in `server/api-spec.ts` covering all v1 endpoints.
- **Health Endpoint**: GET `/v1/health` — returns system status, boundary info, and domain wedge summary.
- **System Manifest**: GET `/v1/system-manifest` — returns full system boundary and domain manifests.

## Integration SDKs
- **Node.js SDK**: `sdk/node/index.ts` — TypeScript client (`ResonanceClient`) wrapping all REST API endpoints with typed methods: `submitDecision`, `getResult`, `pollForResult`, `verifyProof`, `getUsage`, `checkHealth`, `queryAuditLogs`, `getSessionAudit`, `getSystemManifest`.
- **Python SDK**: `sdk/python/resonance_sdk.py` — Python client (`ResonanceClient`) with type hints, supporting `requests` or `httpx` as HTTP backends. Methods: `submit_decision`, `get_result`, `poll_for_result`, `verify_proof`, `get_usage`, `check_health`, `query_audit_logs`, `get_session_audit`, `get_system_manifest`.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com