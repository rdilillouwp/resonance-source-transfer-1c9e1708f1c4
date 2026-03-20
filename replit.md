# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application implementing the Urban Wolf/RESONANCE Protocol v1.1. It is a 21-phase AI content analysis and output structuring system designed to deliver "Controlled AI, Certified Output." The system ensures reproducible and integrated AI content generation through strict phase sequencing, deterministic validation, robust retry logic, global Section 0 enforcement, and verifiable execution proofs. Its core purpose is to provide a reliable and certifiable AI content generation platform with significant business and market potential.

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

## System Architecture

The application features distinct Public User Interface and Admin Control Panel layers with a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode aesthetic with a three-zone layout, cyberpunk/luxury color palette (bright cyan, rich crimson, demoted gold), and specific fonts (Orbitron, JetBrains Mono, Inter). It includes an analysis type selector, image upload, comparison panels, telemetry, proof modal, and reproducibility panel. Global content protection and iOS zoom prevention are implemented.
- **Visualization**: A "CircularProtocolEngine" visualizes analysis progress with dynamic category rings. Each category (READING, ANALYSIS, STRUCTURE, REVIEW, QUALITY, PSYCH) gets its own segmented ring with phase-level labels, Roman numeral sub-labels, completion indicators, and a progress arc. Rings are generated dynamically from active phases — no hardcoded indices. A validation ring counter-rotates during retries. Motion is event-driven (idle = near-still, transition = burst, retry = stutter). Data flow particles scale with activity. Wolf sigil core pulses sync to phase transitions. An "InsightFeed" displays contextual messages and micro-stats.
- **Public UX Simplification**: Technical jargon is replaced with plain language labels for public users. Key navigation items and headers are simplified.
- **Admin Navigation**: Sidebar organized in 4 groups (OVERVIEW: Dashboard, OPERATIONS: Sessions, ANALYSIS: Analytics/Intelligence/Downloads, ADMIN: People & Access/Billing/Settings). Hub pages: SessionsHub (All Runs | Activity Log), InsightsHub → Analytics (Analytics | Compare), IntelligenceHub (top-level at /intelligence — emergence, symbols, cross-run, behavioral, trends, evidence, conflicts), DownloadsHub (/downloads — aggregates all report exports), SettingsHub (General | Run Rules | IP Protection). Legacy routes (/audit-logs, /analytics, /forensic-audit, /protocols, /protocol-shield, /explain) redirect to new locations.
- **Admin Session Detail (Guided Flow)**: The session detail view (`session-runner.tsx`) uses a single scrollable narrative layout instead of tabs. Six sections tell the story of a run: Session Summary → What Went In → What the Engine Did → What Came Out → Audit Trail → Deep Dive Diagnostics. Phase sidebar is collapsed by default showing only flagged/problematic phases. Actions (override, purge, re-run, view bundle) are consolidated into a dropdown toolbar. A prominent "Export Full Report" button appears for completed sessions. Advanced diagnostics (telemetry, emergence, runtime layers, intelligence, evidence) are grouped under a collapsible "Deep Dive" section. Session counter badge (Task #245) displays invite code usage (X/Y) in the header metadata. InsightFeed is shown during active processing (matching public experience). Shared result components (`client/src/components/shared/session-result-components.tsx`) provide CertificationSeal, CertificationBadge, PhaseTimelineStrip, and AtAGlanceBar used by both `session-view.tsx` and `session-runner.tsx` for visual parity.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages 24 commercial phases (phase_1–24, including 9b and 15b) and 10 psychological phases (psych_1–10) with validation, retry logic, hardlock management, and audit logging. Enforces global Section 0 and supports various route profiles ("full", "creative", "analysis", "psych").
- **Adaptive Phase Routing**: Content-aware initial phase activation (`detectPhaseRoute`) selects relevant phases from the 36-phase pool based on prompt content keywords and analysis type. Mid-run route adaptation (`evaluateRouteAdaptation`/`applyRouteAdaptation`) reactivates skipped phases or deactivates upcoming phases based on Spine outputs. Both public runs and comparison runs support adaptive routing with full audit trail logging (`route_selection` and `route_adaptation` events). Admin test runs always force full 36-phase execution.
- **Self-Correction & Auto-Recovery Engine** (`server/lib/runtime/self-correction-engine.ts`): Pre-execution pipeline (SC-1 through SC-4) that detects recoverable inputs, infers task type, synthesizes minimum required structure, and routes repaired input through normal execution. Three execution paths: DIRECT_EXECUTION (well-formed input), AUTO_CORRECTED_EXECUTION (recoverable input with scaffold injection), BLOCKED_UNRECOVERABLE (garbage/unsafe input → hardlocked). Auto-corrected runs display "CERTIFIED — AUTO-CORRECTED" in proof and certificates. User mode shows subtle "Input interpreted and structured automatically" note; admin mode shows full Self-Correction Report. All correction events logged in audit trail with structured fields.
- **Integrity Score System**: Calculates a score based on route completion and retry penalties.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Execution Integrity**: Enforces strict sequential dependencies and separates core (1-16) from packaging (17-21) phases.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Forensic Audit Tool**: Admin-only tool for comparing two runs, analyzing divergence, and phase-by-phase execution maps.
- **Full Session Report Export**: Admin-only feature to export a comprehensive, investor-ready HTML report for completed sessions. Accessible via "Export Full Report" button in the Activity Log session detail view. The self-contained HTML document includes cover page, executive summary, user input, phase-by-phase thinking steps, symbol extractions, output bundle, scoring, audit trail, and behavioral signals. Endpoint: `GET /api/admin/sessions/:id/full-export`.
- **Protocol Shield**: Admin-only feature for shielded execution mode to protect proprietary information by sending generic prompts to AI providers and applying the framework server-side.
- **Adaptive Output Compression Layer** (`server/lib/runtime/output-compression-engine.ts`): Display-level rendering layer that separates internal execution depth from user-facing display. Four modes: QUICK (direct answer + 1-3 reasons), STANDARD (structured reasoning + tradeoffs + recommendation), DEEP (full reasoning with assumptions/causal chains/conflicts), ADMIN (everything including execution metadata). Protocol always runs at full internal depth; compression is display-only. Adaptive auto-selection based on executionMode, user preference, and input characteristics. Compression integrity verification ensures rendered output preserves decisive reasoning elements. New schema fields: `displayMode`, `internalExecutionDepth`, `renderedCompressionLevel`, `hasExpandableDeepView`, `decisiveReasoningElements`, `compressionIntegrityPass` on sessions; `displayModePreference` on user_sessions. User-facing mode selector on session view page. Admin dashboard shows compression audit panel with mode, level, integrity status, compressed sections diff, and decisive elements.

**Execution Mode & Permission System:**
- Two-tier role system: User and Admin. Admins can override hardlocks with justification.
- Every override is immutably logged via `hardlock_override` audit action.

**Billing & API Access System:**
- Manages organizations, API keys, protocol tiers, entitlements, and credits with an idempotency-enabled billing engine.
- Supports configurable subscription plans with credit usage, rate limits, and overage billing.

**Domain-Specific Prompt Framing:**
- Uses domain-specific heading maps and system prompt context for different analysis categories.

**Behavioral Feedback Integration Layer (Phase XV-B):**
- Captures user interaction events and queries academic research databases to compute scored dimensions like Symbolic Strength and Emotional Alignment.

**User Intelligence & Risk Profiling:**
- Includes IP geolocation, behavioral aggregation, AI risk scoring, and AI-generated psychological profiles.

**Multi-Perspective Analysis Engine:**
- Normalizes analysis requests, dynamically selects relevant perspectives from a predefined pool, and uses coverage detection for early stopping.

**User Profile Portal:**
- Provides authenticated users with invite code info, session history, and options to request more uses or buy credits via PayPal integration.

**Background Auto-Run with Email Notification:**
- Allows users to start server-side background runs with email notifications on completion or hardlock.

**Session Follow-Up for Returning Users:**
- Enables users to reference and condense prior completed sessions for new analyses.

**Resonance Pattern Registry (RPR):**
- A cross-run predictive learning layer that extracts and matches behavioral and symbolic patterns from completed protocol runs, injecting historical predictions into new sessions.

**Evidence Credibility & Provenance Engine (ECPE):**
- Intercepts and transforms evidence into structured objects, scoring credibility across 12 dimensions to gate influence on model behavior and provide prompt-injection defense.

**Adaptive Intelligence Layer:**
- **Goal Validation Engine (Phase 0)** (`server/lib/runtime/goal-validation-engine.ts`): Runs before Phase 1, classifies user goals (VALID/INCOMPLETE/AMBIGUOUS/CONFLICTED/MISALIGNED/FALSE_PREMISE). Invalid goals generate refined alternatives preserving original intent. Results stored in `goal_validation_results` table and session `adaptive_intelligence` JSON telemetry.
- **Adaptive Memory System** (`server/lib/runtime/adaptive-memory-engine.ts`): Persistent cross-run memory for member users. Stores structured memory entries (corrections, errors, stable paths, recurring structures) after validated runs. Retrieves top relevant entries at run start as "historical signals" injected into execution context. Memory is read-only during execution; writes happen post-validation. Automatic decay, merge, and pruning of low-value entries. Stored in `adaptive_memory_entries` table.
- **Membership Gating**: Memory features gated behind organization subscription status. Free users get full protocol quality with no degradation. Members can view/delete memory entries and disable memory per-run via `disableMemory` flag.
- **Admin Telemetry**: Session detail view shows goal classification, mutation indicators, memory entries used, memory influence score, and integrity pass flags via `AdaptiveIntelligenceTelemetry` component. Session list shows adaptive intelligence fields in detail panel.
- **API Endpoints**: `GET /api/memory/entries`, `DELETE /api/memory/entries/:id`, `GET /api/memory/status` (user), `GET /api/admin/sessions/:id/adaptive-intelligence`, `GET /api/admin/sessions/:id/goal-validation` (admin).

**App Resilience & Quality:**
- Includes React Error Boundaries, route-level code splitting, loading skeletons, persistent rate limiting, and a Vitest test suite.

**Security Architecture:**
- Uses httpOnly, secure, sameSite:strict cookies for tokens. Maintained with zero npm audit vulnerabilities.

**Email Notification Service:**
- Nodemailer-based service for sending completion emails with certificate attachments for successful sessions.

**Membership-Gated Persistent Memory Layer:**
- Cross-run persistent memory for members with active PayPal subscriptions. Memory is gated by checking `paypal_customers` for `status = 'ACTIVE'`.
- Tables: `user_memory_profiles` (keyed by invite_code_id, stores reasoning preferences, pattern history, continuity markers as JSON), `memory_entries` (individual timestamped memory items with category, impact score, active flag).
- `user_sessions.memoryEnabled` boolean controls whether memory is injected into phase assembly for a given user.
- Memory write path: after run completion, structured entries are extracted and stored. Memory read path: historical context injected into `augmentedPriorOutputs["__memory_context"]` in phase-controller.
- Auto-enable: first-time members get memory enabled automatically; subsequent preference changes are respected.
- Frontend: `/memory` page for members to view/manage their memory entries. Profile page includes "My Memory" link. Session view shows memory-assisted insights for memory-enabled runs.
- Admin: Memory Analytics tab in Insights Hub (`/admin/insights#memory`) shows total entries, profiles, avg impact scores, top users, and drill-down into individual user memory.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com