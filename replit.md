# RESONANCE Runtime Engine

## Recent Changes (Modular RESONANCE Wheel Refactor - March 21, 2026)
- **CircularProtocolEngine decomposed into modular multi-file architecture** under `client/src/components/resonance/`.
- `wheelTypes.ts`: TypeScript types for RunState, PhaseState, PhaseTimelineEntry, CircularProtocolEngineProps, CategoryDef, CategoryCompletion, TransferParticle, etc.
- `wheelConfig.ts`: All ring radii, colors, phase labels, category mappings — no hardcoded values in components.
- `wheelMath.ts`: Polar math utilities (arc paths, angle distribution, segment geometry, arrow geometry, Roman numeral conversion).
- `wheelState.ts`: Two hooks — `useWheelState` (derived data) and `useAnimationState` (animation timers, RAF loops, wheel rotation).
- Ring components: `CenterCore.tsx`, `StateHalo.tsx`, `GearRing.tsx`, `CountRing.tsx`, `TickRing.tsx`, `ProtocolRing.tsx`, `OutputRing.tsx`, `AuthorityRing.tsx`.
- Shared primitives: `RingLayer.tsx`, `RadialSegment.tsx`, `RadialTicks.tsx`, `RingLabel.tsx`, `DiamondIndicator.tsx`.
- `WheelDefs.tsx`: All SVG filter/gradient definitions. `WheelTooltip.tsx`: Hover tooltip component.
- `ResonanceWheel.tsx`: Orchestrator composing all rings with exact original SVG z-order.
- `CircularProtocolEngine.tsx` now re-exports from `resonance/ResonanceWheel` for backward compatibility — all existing imports unchanged.
- All animations, interactions, and state transitions preserved identically.

## Previous Changes (Invite Code 5-Day Expiration - March 20, 2026)
- **Invite codes now expire 5 days after creation**. `expiresAt` column added to `invite_codes` table. All existing non-admin codes backfilled with `created_at + 5 days`. The `__ADMIN__` code has null expiration (never expires).
- Backend: `createInviteCode` auto-sets `expiresAt = now + 5 days`. `redeemInviteCode` rejects expired codes with a clear error. `/api/public/token-info` returns `expiresAt` field.
- Admin UI: Invite list shows "Expired" (red), "Exhausted" (amber), or "Active" (green) badges. Expired rows are greyed out. Active count excludes expired codes. Expiration date shown per row.
- Public UI: Invite gate shows specific "code expired" error. Expiry note updated to reference 5-day creation window.
- Templates: Email, SMS, and share graphic all include expiration date.
- Migration `0004_hesitant_black_tom.sql` generated and seeded into `drizzle.__drizzle_migrations`.

## Previous Changes (Migration Tracking Fix - March 20, 2026)
- **Publish blocker fixed**: The project used `drizzle-kit push` throughout development (not `drizzle-kit migrate`), so the `drizzle.__drizzle_migrations` tracking table never existed. Deploy pipeline's `drizzle-kit migrate` would try to replay all 4 migrations from scratch, failing on already-existing tables. Fix: created `drizzle.__drizzle_migrations` and seeded all 4 existing migrations (0000–0003) with correct content hashes and timestamps. Both `drizzle-kit push` and `drizzle-kit migrate` now pass cleanly.

## Previous Changes (Routing Bug Fixes - March 20, 2026)
- Full system audit completed: 24-test routing regression suite, 100% accuracy achieved.
- BUG-001 (MAJOR) fixed: Express routes no longer escalated from 2 to 13+ phases. Self-correction route inflation guard added; `evaluateRouteAdaptation` skips escalation for express tier (except protected content).
- BUG-002 fixed: EXPRESS_SIGNALS widened — `capital of X`, `one sentence definition of X` patterns added.
- BUG-003 fixed: DEEP_SIGNALS widened — `map`, `trace`, `unpack`, `multi-layer` added.
- BUG-004 fixed: `DEPTH_CONTENT_SIGNALS` array added; post-colon/quote content checked for emotional/existential depth before allowing express classification.
- BUG-005 fixed: `\bidentity\b` in PSYCH_CONTENT_SIGNALS now requires companion psych word (crisis, conflict, etc.) to prevent false-positive psych routing on "define identity".
- BUG-006 fixed: Explicit `goal_validation_result` audit log added after goal validation runs.
- BUG-007: WON'T FIX — emotional content routing to deep is by design.
- **IMPORTANT**: The workflow runs `npm run start` (compiled `dist/index.cjs`). Source changes to `server/routes.ts` require `npm run build` before they take effect.

## Previous Changes (Launch Hardening - March 20, 2026)
- Schema safety: `server/lib/schema-health.ts` validates required tables/columns at startup, hard-fails on drift. `scripts/post-merge.sh` uses `--force` for drizzle-kit push.
- Admin endpoint `GET /api/admin/schema-health` exposes last schema validation result.
- Public payload sanitization: `shared/public-mappings.ts` provides sanitizeRouteProfile, sanitizeRecoveryReason, sanitizeSelfCorrectionReport, sanitizeSessionForPublic. Applied to public session view endpoint — non-admin viewers get sanitized route profiles and stripped internal fields.
- Shared constants consolidated into `shared/constants.ts` — single canonical source for USE_CASE_OPTIONS, COMPARISON_OPTIONS, RECOMMEND_OPTIONS, RATING_CATEGORIES, PHASE_INFO, POLLING_INTERVAL_ACTIVE_MS (3000), POLLING_INTERVAL_IDLE_MS (30000). All consumers (review-gate.tsx, phase-components.tsx, execution-panels.tsx, comparison-panels.tsx, reviews.tsx, home.tsx) re-export from this canonical source.
- Dead code: `attached_assets/_old_CircularProtocolEngine.tsx` removed.
- Trust surface: Reviews page reframed as "Early-Access Reviews" with honest messaging. Downloads hub verified (correctly filters completed sessions).
- Polling normalized: 3000ms active, 30000ms idle (visibility-change-based throttling). Timer cleanup on unmount/route change/completion/failure/abandonment.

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
- **UI/UX**: Dark mode aesthetic with a three-zone layout, cyberpunk/luxury color palette (bright cyan, rich crimson, demoted gold), specific fonts (Orbitron, JetBrains Mono, Inter), analysis type selector, image upload, comparison panels, telemetry, proof modal, and reproducibility panel. Global content protection and iOS zoom prevention are implemented.
- **Visualization**: A "CircularProtocolEngine" visualizes analysis progress with 8 distinct concentric rings (center core/wolf sigil, state halo, gear ring, numeric count ring, calibration tick ring, primary protocol ring with 12 stages, secondary output ring with 8 outputs, outer authority P-layer ring with 11 states). Ring data is config-driven via `PRIMARY_RING_CONFIG`, `SECONDARY_RING_CONFIG`, and `AUTHORITY_RING_CONFIG` arrays. Hovering primary segments highlights corresponding inner rings; clicking triggers burst animations. An "InsightFeed" displays contextual messages and micro-stats.
- **Admin Navigation**: Organized sidebar with Hub pages for Sessions, Analytics, Intelligence, Downloads, and Settings.
- **Admin Session Detail**: Single scrollable narrative layout for session details with six sections: Session Summary, What Went In, What the Engine Did, What Came Out, Audit Trail, Deep Dive Diagnostics.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages 24 commercial and 10 psychological phases with validation, retry logic, hardlock management, audit logging, and global Section 0 enforcement. Supports various route profiles.
- **Adaptive Phase Routing**: Content-aware initial phase activation and mid-run route adaptation based on Spine outputs. Includes deterministic complexity tiering (express/standard/deep) with protected category floors, goal validation safety gates, and safe escalation.
- **Route Governance Module** (`server/lib/route-governance.ts`): Canonical source for all route governance constants — complexity tiers, protected categories (12 types), route-to-phase mappings, public labels, scoring profiles per tier, escalation constants, calibration metric keys, and mutation logging types/helpers.
- **Self-Correction & Auto-Recovery Engine**: Detects recoverable inputs, infers task type, synthesizes minimum required structure, and routes repaired input through normal execution.
- **Integrity Score System**: Route-aware scoring that adjusts retry penalties and certification labels per complexity tier (express/standard/deep). Admin telemetry endpoint exposes full routing decision chain.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Execution Integrity**: Enforces strict sequential dependencies.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Forensic Audit Tool**: Admin-only tool for comparing two runs and analyzing divergence.
- **Full Session Report Export**: Admin-only feature to export comprehensive HTML reports.
- **Protocol Shield**: Admin-only feature for shielded execution mode to protect proprietary information.
- **Adaptive Output Compression Layer**: Display-level rendering layer separating internal execution depth from user-facing display with multiple compression modes.
- **Execution Mode & Permission System**: Two-tier role system (User/Admin) with immutable logging of hardlock overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits with an idempotency-enabled billing engine.
- **Domain-Specific Prompt Framing**: Uses domain-specific heading maps and system prompt context.
- **Behavioral Feedback Integration Layer (Phase XV-B)**: Captures user interaction events and queries academic research databases to compute scored dimensions.
- **User Intelligence & Risk Profiling**: Includes IP geolocation, behavioral aggregation, AI risk scoring, and AI-generated psychological profiles.
- **Multi-Perspective Analysis Engine**: Normalizes analysis requests, dynamically selects relevant perspectives, and uses coverage detection.
- **User Profile Portal**: Provides authenticated users with invite code info, session history, and options to request more uses or buy credits.
- **Background Auto-Run with Email Notification**: Allows server-side background runs with email notifications.
- **Session Follow-Up for Returning Users**: Enables users to reference and condense prior completed sessions.
- **Resonance Pattern Registry (RPR)**: Cross-run predictive learning layer extracting and matching behavioral and symbolic patterns.
- **Evidence Credibility & Provenance Engine (ECPE)**: Intercepts and transforms evidence into structured objects, scoring credibility across dimensions.
- **Adaptive Intelligence Layer**: Includes a Goal Validation Engine (Phase 0) classifying user goals and an Adaptive Memory System for persistent cross-run memory, gated by membership.
- **App Resilience & Quality**: Includes React Error Boundaries, route-level code splitting, loading skeletons, persistent rate limiting, and a Vitest test suite.
- **Security Architecture**: Uses httpOnly, secure, sameSite:strict cookies for tokens.
- **Email Notification Service**: Nodemailer-based service for sending completion emails.
- **Membership-Gated Persistent Memory Layer**: Cross-run persistent memory for members with active subscriptions, storing user reasoning preferences, pattern history, and continuity markers.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com