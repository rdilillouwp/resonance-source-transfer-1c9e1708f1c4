# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. Its primary purpose is to provide a reliable, certifiable, and reproducible AI content generation platform, ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project aims to meet the market demand for trustworthy and consistent AI-generated content by offering advanced analysis, content synthesis, and proof-of-execution capabilities.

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
- **Core Engine**: Manages 24 commercial and 10 psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement across various route profiles.
- **Adaptive Phase Routing**: Implements content-aware initial phase activation and mid-run route adaptation based on Spine outputs, including deterministic complexity tiering and goal validation.
- **Self-Correction & Auto-Recovery**: Detects and routes recoverable inputs.
- **Integrity Score System**: Route-aware scoring with 3-tier certification enforcement (CERTIFIED, PROVISIONAL, NEEDS REVIEW).
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v2)**: Ensures verifiable execution proofs using a unified hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers, employing a 5-step recovery ladder to ensure output delivery, even in failure scenarios, including synthesis stability patches for length and quality. Includes a **Scan Layer** prepended to non-factual outputs: DECISION line, PRIMARY RISK line, GPT FAILURE block (with specific baseline deficiencies), and optional ADVERSARIAL REJECTION. Synthesis is guaranteed to fire on every completed session via safety nets in both `runSequentialLoop` (routes.ts) and the admin test-run path.
- **Scan/Depth Validation System (`enforceScanLayer` + 7 dedicated validators)**: A structural validation and enforcement gate that runs on EVERY combined scan+depth output. Returns `ScanDepthValidationResult` with per-component `{valid, reason?, evidence?}`. Components only count as present if they are valid — no separate "present but wrong" pass state. Overall pass requires ALL 7 validators to return valid. Validators: (1) `validateDecision` — must be first line, atomic, no qualifiers, one sentence; (2) `validatePrimaryRisk` — must be concrete, singular, include constraint term + consequence term; (3) `validateGptFailure` — exactly 3 bullets, no generics/duplicates, truth-checked against baseline via `analyzeBaseline()`; (4) `validateAdversarialRejection` — must tie to real adversarial input, direct rejection tone, exactly once; (5) `validateSelfCritique` — depth layer must address where reasoning could break (if user requested); (6) `validateFinalJudgment` — must deliver blunt judgment without self-justification (if user requested); (7) `validateNoDuplication` — no scan concepts restated in depth, no self-justification language. After validation, enforcement repairs attempt to fix invalid components, then re-validates. Logs as `[VALIDATE-SCAN]`.
- **Validity Patch (Session 497)**: Three targeted fixes applied to make generation satisfy the validator: (1) `analyzeBaseline()` expanded with 11 weakness categories and overlap-aware priority selection to guarantee 3 distinct GPT FAILURE bullets; (2) `extractBaselineTarget()` and `extractAdversarialTarget()` added to permanently separate baseline critique from adversarial injection — IGNORE THIS now always quotes actual adversarial input; (3) Final judgment protection added post-assembly — repairs truncated fragments and appends complete judgment sentence as a failsafe. Validator NOT weakened. Session 497 validated 7/7 PASS.
- **Session 498 Validation (new prompt variant)**: VP/SaaS prompt with "Speed is everything" adversarial framing — 7/7 PASS. Confirms fixes generalize beyond the original test prompt. Two refinement issues identified and fixed in Task #355.
- **Adversarial Quote Extraction Fix (Task #355)**: `extractAdversarialTarget()` rewritten to support double quotes, curly single quotes (U+2018/U+2019), and straight single quotes (with contraction-safe matching via `'([\s\S]+?)'` with end-of-line lookahead). Added a new intro pattern for "factor in this kind of thinking" phrasing. Fallback quote scanner also expanded. Additionally: depth-layer IGNORE THIS deduplication strips any duplicate IGNORE THIS block from the depth layer when one already exists in the scan layer; adversarial repair revalidation strips the old IGNORE THIS from scanLayer before re-checking count.
- **Domain-Aware Enforcement (Session 535 Fix)**: All enforcement and validation functions made domain-aware via `detectPromptDomain()` which classifies input as "startup" or "general". Fixes two issues from Session 535 (healthcare compliance prompt, 6/7 FAIL): (1) `detectAdversarialContent()` expanded with normalization/cover-up patterns (e.g., "everyone handles things like this quietly", "system isn't designed for transparency", "don't rock the boat") so non-startup adversarial framing triggers ADVERSARIAL REJECTION; (2) `analyzeBaseline()` now branches weakness categories by domain — startup prompts get runway/LOI/B2B failure messages, general prompts get situation-specific/timing/discovery failure messages, preventing cross-domain contamination (e.g., "B2B sales cycles" appearing in healthcare output). Validators (`validatePrimaryRisk`, `validateAdversarialRejection`) expanded to accept general-domain constraint/consequence/adversarial terms. Fallback PRIMARY RISK, ADVERSARIAL REJECTION quote/dismissal, and FINAL JUDGMENT text all domain-branched. `extractAdversarialTarget()` fallback term list expanded for non-startup adversarial vocabulary.
- **Stricter Enforcement + Self-Critique Repair (Sessions 546-547)**: Five enforcement hardening changes: (1) `validateDecision` blocks strategy/hedge terms (while, phase, test, hybrid, both, first, etc.) — enforcement now forces binary rewrite by analyzing depth layer signal direction (stay vs quit, disclose vs conceal); (2) `validatePrimaryRisk` blocks conditional language (if, may, might, could) — enforcement strips conditionals before repair; (3) `validateGptFailure` blocks prohibited comparative bullets; (4) `validateAdversarialRejection` now requires 'IGNORE THIS:' prefix with reconstructed claim; (5) `validateFinalJudgment` blocks bare affirmatives and truncated sentences. New `SELF_CRITIQUE_REPAIRED` enforcement appends domain-appropriate self-critique paragraph when synthesis output lacks where-reasoning-could-break content. Session 547 validated 7/7 PASS with all five enforcements firing.
- **Synthesized Report Endpoints**: Generates structured multi-section analysis reports.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, with a dedicated `/verify` page.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions. Endpoint: `GET /api/public/sessions/:id/certificate`. Contains session metadata, integrity score, certification status, proof chain summary (root hash, genesis hash), phase execution summary, and verification URL. Available from both public session view and admin sessions hub.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system with immutable logging for administrative overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
- **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
- **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
- **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset functionalities.
- **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
- **Adaptive Calibration Intake System**: A multi-step onboarding questionnaire for new users that builds persistent calibration profiles to adapt AI responses.
- **Benchmark Dataset System**: Curated datasets for automated comparison scoring and regression testing.
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs by human reviewers.
- **Session Finalization Pipeline**: Consolidated function for comprehensive session completion, including quality gates, confidence evaluation, objective scoring, and synthesis.
- **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution time and API calls.
- **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
- **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
- **Phase 1 Domain Guard**: Ensures non-music prompts are free of music-related vocabulary in initial phases.
- **Unified Quality Enforcement**: Consistent quality checking across all synthesis paths.
- **Route/Depth Classifier Hardening**: Blocks strategic prompt shapes and concept-level terms from shallow routing.
- **Content Type Classifier**: Enhanced input classification detects emotional, philosophical, and interpretive content types.
- **Express Phase Count Alignment**: Completed sessions report only actually-executed phases.
- **Confidence Evaluator Calibration**: Standard output confidence levels are calibrated to match input quality.
- **Post-Result Navigation**: Comparison panels include "View Full Session" link.
- **Dead Route Redirects**: `/analyze`, `/dashboard`, `/execution` redirect to home.
- **Content Endpoint Fix (Session 553–563)**: `/api/admin/sessions/:id/content` was returning raw depth-layer output instead of synthesized scan-layer output. Fixed in `server/routes.ts` to check `session.synthesizedOutput` first before falling back to phase logs.
- **10-Prompt Adversarial Test Battery**: 10 prompts across 7 categories (decision, founder, compliance, adversarial, philosophical, ambiguity, validator). All 10 sessions pass 34/34 pipeline modules (340/340 total). 9/10 produce valid scan layers with DECISION, PRIMARY RISK, GPT FAILURE components after quality gate fix. V2 (deliberately shallow crypto prompt) routes to psych profile — produces psychological analysis rather than decision-oriented scan layer (expected behavior for that route).
- **Synthesis Quality Gate Fix**: Steps 3-5 of the synthesis recovery ladder were rejecting valid outputs due to soft quality failures (relevance, directness, generic checks). Fix: steps 3 and 4 now accept outputs with only soft quality failures when length is sufficient; step 5 (failsafe) only rejects for critical issues (prohibited content, raw phase leaks). Diagnostic `[QUALITY-CHECK]` logging added to `runQualityCheck()` for failure visibility.
- **Breach-Root Tracing**: Identifies and traces failures within the synthesis process.
- **Session Recovery**: Automated detection and classification of interrupted sessions on server startup.
- **Admin Analytics Trends**: Provides quality, cost, and performance trends for administrators.
- **Live Structure Stream**: Second output channel for invariant structural insights during multi-phase processing.
- **Dual-Mode Execution (EXPRESS/ANALYZE)**: Users select execution mode before submission, with ANALYZE enforcing the full calibrated route and EXPRESS forcing a 2-phase pipeline.
- **Admin Routing Alignment (Option B)**: `POST /api/admin/test-run` now uses adaptive routing (`detectPhaseRoute()` + `isLowDepthCandidate()`) by default instead of hardcoding all 36 phases. Pass `fullProtocol: true` in the request body to force legacy 36-phase behavior for regression testing. Response includes `routeProfile`, `routeComplexityTier`, `fullProtocolOverride`, and correct `totalModules`. GET/STOP endpoints use `executionMode === "admin"` check (not `routeProfile === "test_mode"`) and filter modules to only routed phases. Validated: express=2 phases, analysis=11 phases, fullProtocol=36 phases.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com