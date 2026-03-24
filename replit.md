# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application implementing a multi-phase AI content analysis and output structuring system designed to deliver "Controlled AI, Certified Output." The system ensures reproducible and integrated AI content generation through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. Its core purpose is to provide a reliable and certifiable AI content generation platform with significant business and market potential.

## Build & Deploy
- The workflow runs `npm run start` which executes the **compiled** `dist/index.cjs` bundle
- Source changes require `npm run build` before restarting the workflow
- Development mode (`npm run dev`) uses tsx and picks up changes automatically
- Always run `npm run build` after editing server-side TypeScript before testing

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
- **Visualization**: A "CircularProtocolEngine" visualizes analysis progress with 8 distinct concentric rings (center core/wolf sigil, state halo, gear ring, numeric count ring, calibration tick ring, primary protocol ring with 12 stages, secondary output ring with 8 outputs, outer authority P-layer ring with 11 states). Ring data is config-driven. Hovering primary segments highlights corresponding inner rings; clicking triggers burst animations. An "InsightFeed" displays contextual messages and micro-stats.
- **Admin Navigation**: Organized sidebar with Hub pages for Sessions, Analytics, Intelligence, Downloads, and Settings.
- **Admin Session Detail**: Single scrollable narrative layout for session details with six sections: Session Summary, What Went In, What the Engine Did, What Came Out, Audit Trail, Deep Dive Diagnostics.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages 24 commercial and 10 psychological phases with validation, retry logic (with 180s per-call timeout to prevent API hang deadlocks), hardlock management, audit logging, and global constraint enforcement. Supports various route profiles.
- **Adaptive Phase Routing**: Content-aware initial phase activation and mid-run route adaptation based on Spine outputs. Includes deterministic complexity tiering (express/standard/deep) with protected category floors, goal validation safety gates, and safe escalation.
- **Route Governance Module**: Canonical source for all route governance constants — complexity tiers, protected categories, route-to-phase mappings, public labels, scoring profiles per tier, escalation constants, calibration metric keys, and mutation logging types/helpers.
- **Self-Correction & Auto-Recovery Engine**: Detects recoverable inputs, infers task type, synthesizes minimum required structure, and routes repaired input through normal execution.
- **Integrity Score System**: Route-aware scoring that adjusts retry penalties and certification labels per complexity tier.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Canonical Proof Chain (v2)**: Unified hash formula across all executors using `SHA-256(prevHash|phaseId|phaseInputHash|phaseOutputHash|timestamp)` in `server/lib/runtime/proof/step-hash.ts`. Schema includes `phaseInputHash`, `phaseOutputHash`, `proofVersion` columns. Legacy v1 sessions verified via fallback. Verify endpoint at `POST /v1/verify`.
- **Synthesized Report Endpoints**: `GET /api/public/session/:id/synthesized-report` and `GET /api/admin/sessions/:id/synthesized-report` compile structured multi-section analysis from phase outputs (Final Conclusion, Core Findings, Supporting Reasoning, Contradictions, Residual Uncertainty, Recommendations).
- **Public Session Evidence Layer**: Session view includes inline synthesis, DiffPanel comparative analysis with public-safe AI summary (`POST /api/public/session/:id/ai-summary`), ObjectiveScorecard with public-safe scores (`GET /api/public/session/:id/objective-scores`), execution profile (route/phases/integrity/retries), proof verification button, and phase timeline. Standalone `/verify` page for anonymous third-party proof chain verification via `GET /api/public/session/:id/proof-payload` (no session ownership required) with manual JSON paste support. Protocol version and proof version displayed separately in proof UI.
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
- **App Resilience & Quality**: Includes React Error Boundaries (with sanitized generic error messages — no raw stack traces or internal details exposed), route-level code splitting, loading skeletons, persistent rate limiting, and a Vitest test suite. All public-facing toast error messages use generic safe copy instead of raw `err.message`. UI terminology sanitized: "Forbidden Patterns" → "Restricted Terms", "Hardlock Triggers" → "Blocking Conditions", "Phase Definitions" → "Analysis Steps", "Deep-Shield" → "Shielded Mode", "Repass Triggered" → "Correction Triggered".
- **Front-Door UX (Value-First)**: Landing page shows full content (hero value proposition, engine visualization, feature details, example analysis preview) without any blocking modal. TermsModal removed from initial load. InviteGate is a dismissible modal triggered only when user clicks "START ANALYZING" or navigates to execution. Terms acceptance is merged into the invite gate as a checkbox. Example analysis preview component (`example-preview.tsx`) shows curated output demonstrating depth vs standard AI. Onboarding overlay shows once after successful invite code entry. Logout resets to runtime view.
- **User Account System**: Email/password registration and login with bcrypt hashing, Google/GitHub OAuth with CSRF state protection (cookie-bound), TOTP 2FA with recovery codes, email verification, password reset, set-password for OAuth users, and DB-backed auth sessions (`auth_sessions` table). Admin role assigned via `ADMIN_EMAIL`/`ADMIN_PASSWORD` env vars at startup. All admin authorization uses account-based role checks (`accounts.role = 'admin'`); legacy shared-password admin auth has been fully removed. Auth routes in `server/auth-routes.ts`, frontend auth context in `client/src/lib/auth.tsx`, pages at `/login`, `/register`, `/forgot-password`, `/reset-password`, `/profile`.
- **Security Architecture**: Uses httpOnly, secure, sameSite:lax cookies for auth sessions with DB-backed persistence. OAuth flows include cryptographic state parameter validation.
- **Email Notification Service**: Nodemailer-based service for sending completion emails.
- **Membership-Gated Persistent Memory Layer**: Cross-run persistent memory for members with active subscriptions, storing user reasoning preferences, pattern history, and continuity markers.
- **Benchmark Dataset System**: Curated benchmark inputs across 5 categories (personal, legal, creative, corporate, social) with automated comparison scoring. Runs inputs through single-pass GPT-4 and the RESONANCE pipeline in parallel, scores both using the objective scoring system, and stores results with per-metric granularity. Admin dashboard at `/admin/benchmarks` shows aggregate win rates, per-category breakdowns, per-metric averages, and individual result drill-down with side-by-side output comparison. Results exportable as JSON. DB tables: `benchmarks`, `benchmark_results`. Routes: `POST /api/admin/benchmarks/seed`, `POST /api/admin/benchmarks/:id/run`, `GET /api/admin/benchmarks`, `GET /api/admin/benchmarks/aggregate`, `GET /api/admin/benchmarks/export`. Code: `server/lib/benchmark/runner.ts`, `server/lib/benchmark/scorer.ts`, `server/lib/benchmark/seed-data.ts`.
- **Human Evaluation Tool**: Blind A/B comparison interface where human reviewers rate two outputs (single-pass vs pipeline) without knowing which is which. Admin creates evaluation sets with randomized A/B ordering, shares unique evaluation links (no login required). Evaluators rate outputs on depth, accuracy, specificity, and actionability (1-5 scales) and pick a winner. Admin dashboard shows aggregate win rates, per-metric averages, per-category breakdowns, and evaluator counts. Located at `/evaluate/:token` (public) and in the Insights Hub under the "Evaluations" tab (admin). Tables: `evaluation_sets`, `evaluation_responses`. Rate-limited and duplicate-submission-protected.

## Legal Framework
- **Terms of Use** (`/terms`): Comprehensive terms covering service overview, subscriptions, credits, overage billing, payment, acceptable use, suspension, data & privacy summary, AI-generated output disclosures, IP & output ownership (patent pending), limitation of liability/warranty disclaimers, changes to terms, governing law & dispute resolution, and contact/legal notices.
- **Privacy Policy** (`/privacy`): Full privacy policy covering data collection, storage, usage (including honest disclosure that interaction patterns inform protocol evolution), third-party sharing policy, retention, user rights, cookies/sessions, children's privacy, and policy changes.
- **AI & Data Disclosure** (`/ai-disclosure`): Standalone disclosure page covering AI-generated outputs, structured multi-phase processing, emotionally intense outputs, not-professional-advice disclaimers, user responsibility, data handling transparency, and verification caveats.
- **Legal Footer Links**: Reusable `LegalFooterLinks` component shown on all major public pages linking to Terms, Privacy, and AI Disclosure.
- **Marketing Copy**: All public-facing marketing copy accurately reflects data handling practices — no false claims about data storage, no "tamper-proof" language, honest privacy descriptions.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com