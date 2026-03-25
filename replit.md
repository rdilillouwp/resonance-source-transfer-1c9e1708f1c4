# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and output structuring. Its primary purpose is to provide a reliable, certifiable, and reproducible AI content generation platform, ensuring "Controlled AI, Certified Output." The system achieves this through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. This project aims to address the market need for trustworthy and consistent AI-generated content.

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
- **UI/UX**: Dark mode, three-zone layout, cyberpunk/luxury color palette (bright cyan, rich crimson, demoted gold), specific fonts (Orbitron, JetBrains Mono, Inter), analysis type selector, image upload, comparison panels, telemetry, proof modal, and reproducibility panel. Global content protection and iOS zoom prevention.
- **Visualization**: A "CircularProtocolEngine" visualizes analysis progress with 8 concentric rings. An "InsightFeed" displays contextual messages and micro-stats.
- **Admin Navigation**: Sidebar with Hub pages for Sessions, Analytics, Intelligence, Downloads, and Settings.
- **Admin Session Detail**: Single scrollable narrative layout across six sections: Session Summary, What Went In, What the Engine Did, What Came Out, Audit Trail, Deep Dive Diagnostics.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages 24 commercial and 10 psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement. Supports various route profiles.
- **Adaptive Phase Routing**: Content-aware initial phase activation and mid-run route adaptation based on Spine outputs, with deterministic complexity tiering and goal validation safety gates. Express question classification expanded to ≤15 words (from ≤8). Depth calibration requires ≥2 independent flags to override (from ≥1). Self-correction route inflation blocked for non-deep tiers. Model-output phase injection (phase_15b) restricted to deep-tier only. Route trace logging added: `route_selection` includes `routeTrace` field, `route_trace_self_correction` logs escalation blocking, `route_trace_summary` logs timing breakdown.
- **Route Governance Module**: Canonical source for all route governance constants including complexity tiers, protected categories, and route-to-phase mappings.
- **Self-Correction & Auto-Recovery Engine**: Detects recoverable inputs, infers task type, and routes repaired input. Route inflation guard prevents self-correction from adding phases to express/standard-tier sessions.
- **Integrity Score System**: Route-aware scoring adjusting retry penalties and certification labels.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Canonical Proof Chain (v2)**: Unified hash formula across all executors using `SHA-256(prevHash|phaseId|phaseInputHash|phaseOutputHash|timestamp)`.
- **Final Answer Synthesis Engine with Recovery Ladder**: Post-completion pipeline that transforms raw multi-phase protocol output into clean, human-readable answers. Uses a 5-step recovery ladder to guarantee every session gets a user-facing final answer: (1) Primary synthesis with gpt-4o full context, (2) Retry with same path, (3) Reduced synthesis with shorter context/top-5 phase outputs, (4) Fallback synthesis from best phase outputs with minimal prompt, (5) Absolute failsafe — direct answer from user question + standard output. If all 5 steps fail, a completion contract enforces emergency output from last phase or standard output. Each step logs `synthesisModeUsed` and `synthesisAttemptCount` in audit. Module: `server/lib/runtime/final-answer-synthesizer.ts`. **Synthesis Stability Patch** (3 fixes): (1) Controlled completion — borderline-short outputs (110–149 chars, only for 150-char threshold) get a single `completeToClosure()` call that adds one sentence without changing meaning, with overexpansion guard (2.2x max) and full quality recheck; (2) Length stabilization — completion targets ~160+ chars (minLen+10 soft buffer), rejects overexpanded or quality-degraded completions; (3) Length volatility tracking — each attempt records output length, computes `volatilityRatio` and `lengthSpread`, flags `unstableOutput` when ratio>=1.25 AND spread>=40 (diagnostic only, does not change output). `runQualityCheck()` returns structured `QualityCheckResult` with per-reason breakdown (`tooShort`, `notRelevant`, `generic`, `indirect`, `prohibited`, `rawPhaseLeak`).
- **Synthesized Report Endpoints**: Compile structured multi-section analysis from synthesized output (when available) or raw phase outputs (fallback).
- **Public Session Evidence Layer**: Session view includes inline synthesis, comparative analysis with public-safe AI summary, objective scorecard, execution profile, proof verification, and phase timeline. Standalone `/verify` page for anonymous third-party proof chain verification.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system (User/Admin) with immutable logging of hardlock overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Uses domain-specific heading maps and system prompt context.
- **User Intelligence & Risk Profiling**: Includes IP geolocation, behavioral aggregation, AI risk scoring, and AI-generated psychological profiles.
- **Multi-Perspective Analysis Engine**: Normalizes analysis requests, dynamically selects relevant perspectives, and uses coverage detection.
- **User Profile Portal**: Provides authenticated users with invite code info, session history, and options for more uses or credits.
- **User Account System**: Email/password registration and login with bcrypt, Google/GitHub OAuth, TOTP 2FA, email verification, password reset, and DB-backed auth sessions.
- **Security Architecture**: Uses httpOnly, secure, sameSite:lax cookies for auth sessions with DB-backed persistence. OAuth flows include cryptographic state parameter validation.
- **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users (tone selection, context mapping, adaptive questions, silent scoring). Builds persistent `calibration_profiles` record keyed by invite code. Profile injects into AI prompt context via memory-gate for response adaptation. Admin toggle "Requires Intake" (default: on) per invite code. Personalized landing page generated by AI after intake. Components: `client/src/components/home/calibration-intake.tsx`, `server/lib/memory-gate.ts` (calibration context injection), `shared/schema.ts` (calibrationProfiles table).
- **Benchmark Dataset System**: Curated benchmark inputs across 5 categories with automated comparison scoring against single-pass GPT-4 and RESONANCE pipeline outputs. Batch run endpoint (`/api/admin/benchmarks/run-batch`) for automated regression testing.
- **Human Evaluation Tool**: Blind A/B comparison interface for human reviewers to rate outputs for depth, accuracy, specificity, and actionability.
- **Session Finalization Pipeline**: Consolidated `finalizeSession()` function handles ECPE summary, quality gate, confidence evaluation, objective scoring, value-per-run, and synthesis in a single codepath. Session transitions through "finalizing" status during synthesis, then "completed". Includes graceful synthesis fallback (extracts last phase output if OpenAI call fails).
- **Content-Aware Phase Skipping**: Runtime check skips irrelevant phases (music/media classification, platform risk) when input signals don't match, reducing unnecessary API calls and execution time.
- **Phase Result Cache**: In-memory hash-based cache for benchmark mode reduces cost on repeated/identical inputs. TTL-based eviction with 200-entry max.
- **Synthesis Isolation Harness**: Test harness at `scripts/audit/synthesis-isolation-harness.ts` and `scripts/audit/harness-batch.ts` for running the synthesis engine independently with controlled phase packets (clean, realisticContaminated, hostilePoison, mixed, questionOnly). Live runtime test at `scripts/audit/live-batch.ts`. Reports at `.local/synthesis-fault-isolation-report.md`.
- **Phase 1 Domain Guard**: `phase-executor.ts` includes music-signal detection and vocabulary stripping. Non-music prompts are guaranteed zero music vocabulary (song, lyric, beat, melody, instrumentation, sonic, chorus, verse, artist, discography) in Phase 1 prompts via `hasExplicitMusicSignals()` and `stripMusicVocabularyFromPrompt()`.
- **Unified Quality Enforcement**: All 5 synthesis paths (primary, retry1, reduced, fallback, failsafe) use `runQualityCheck()` with identical structured `QualityCheckResult`. No boolean-only quality paths remain. `runMinimalQualityCheck()` is deprecated (dead code).
- **Route/Depth Classifier Hardening**: `low-depth-classifier.ts` blocks strategic prompt shapes (`what makes`, `should I`, `what is the best approach`, `what causes`, `what is the role of`, `what is the difference between`, `is X a real indicator`), and concept-level terms (trust, leadership, strategy, relationships, morality, reality, power, authority, freedom, love, personality) from shallow/express routing.
- **Breach-Root Tracing**: `SynthesisResult` includes `breachTrace: { firstCorruptedLayer, cascade[], finalState }` identifying the first failed synthesis layer and downstream cascade. `completionTriggered`, `completionAccepted`, `overexpansionTriggered` are now first-class fields on `SynthesisResult` (no longer log-scraped).
- **Session Recovery**: On server startup, detects interrupted sessions (in_progress/finalizing for >5min) and classifies them as recoverable, failed, or auto-completed. Audit-logged for admin visibility.
- **Admin Analytics Trends**: `/api/admin/analytics/trends` endpoint provides quality trends over time, cost trends, phase timing breakdowns, failure mode analysis, and route profile statistics.
- **Live Structure Stream**: Second output channel that surfaces invariant structural insights (problem framing, tradeoffs, constraints, dependencies, critical variables) during multi-phase processing. Module: `server/lib/runtime/structure-stream.ts`. Extracts structure blocks from each phase output using pattern-based invariant detection with content safety filtering (rejects internal markers, conclusions, speculative language). Blocks appear in the "Deep Analysis" panel's in-progress state via `StructureStreamPanel` component (`client/src/components/home/live-structure-stream.tsx`). In-memory store with TTL-based cleanup (30min expiry, 5min scheduled cleanup after terminal state). Hooked into public run loop and comparison run loop.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com