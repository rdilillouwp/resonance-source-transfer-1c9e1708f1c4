# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application implementing the Urban Wolf/RESONANCE Protocol v1.1. This 21-phase AI content analysis and output structuring system ensures "Controlled AI, Certified Output" through strict phase sequencing, deterministic validation, robust retry logic, global Section 0 enforcement, and verifiable execution proofs. It delivers reproducible and integrated AI content generation with a focus on business vision and market potential.

## User Preferences
- I prefer a premium command-platform visual design with a three-zone layout (left sidebar, center workspace, right telemetry panel).
- I expect an animated neural-grid background with ambient glow blobs.
- I want a clear and concise display of analysis type selection, allowing for easy category and type selection.
- I need to be able to upload both text files and images for analysis.
- I want to see a clear comparison between "Baseline Model" and "Protocol-Validated Model" outputs.
- I require a circular integrity gauge and real-time metrics for monitoring analysis status.
- I need a proof modal displaying `runId`, hashes, and validation results.
- I want a "Reproduce Execution" button to verify output consistency.
- I do not want to be exposed to the protocol schema, validators, phase descriptions, audit logs, or retry logic as a public user.
- I want the system to handle BYOK (Bring Your Own Key) for Anthropic and Gemini, with keys stored only in browser `sessionStorage`.
- I prefer a mandatory structured review form after every completed or hardlocked run, preventing new runs until submitted.
- I expect clear, sanitized hardlock reasons to be displayed with explanations.
- I want the option to override the auto-detected `inputContentType` to "Factual" or "Interpretive".
- I need the system to display a route profile badge, dimmed skipped phases, and a live counter for phases.
- I prefer progressive protocol output, where the last completed phase's output is returned at all times, rather than waiting for all phases to finish.

## System Architecture

The application features distinct Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode aesthetic with an invite-only access model for public users. Includes analysis type selector, image upload, comparison panels, telemetry panel with integrity gauge, proof modal, and reproducibility panel.
- **Visuals**: Features a "Wolf Identity Palette" with a base background of `#060a0f`, burnished gold accents, and amber ember for active states. It includes a wolf mask emblem, Orbitron font headers, and custom CSS utilities for a premium, command-platform feel.
- **Abuse Prevention**: Mandatory terms of use, IP-based rate limiting (3-strike ban), and client/server-side input validation. Admin tokens bypass these.
- **Review System**: Mandatory structured feedback after each run (skipped for admin).
- **Multi-Model Comparison**: Supports up to 3 AI models (OpenAI, Anthropic, Gemini) running in parallel, with side-by-side results and cross-model AI summaries.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, including validators, retry logic, hardlock management, audit logging, and AI provider dispatchers.
- **Protocol System**: 21-phase protocol with validators and breach types. Features `prompt-inspector.ts` for AI model input sanitization, context-aware validation based on `inputContentType`, and global Section 0 enforcement for forbidden patterns and retry limits.
- **API Routes**: Public and admin endpoints for session management, protocol configuration, audit logs, and various functionalities.
- **Integrity Score System**: Calculates a score based on retries and hardlocks.
- **Phase Router**: Dynamically selects a subset of phases based on input.
- **Progressive Output**: Real-time updates of the last completed phase's output.
- **Security**: Redacts sensitive terms from context passed between phases.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors with a dedicated database schema and admin interface.
- **Execution Integrity**: Phases are split into "core" (1-16) and "packaging" (17-21). Packaging phases are blocked if any core phase fails. Strict sequential dependencies ensure all prior phases pass before execution. `phase_completion_signal` audit logs capture detailed status and metrics for each phase.

**Routing Architecture:**
- Uses wouter v3 for nested public and admin routing.

### CircularProtocolEngine (Sacred Cog Protocol Engine)
- A 3-ring concentric UI component (`client/src/components/CircularProtocolEngine.tsx`) with mechanical aesthetics for phase visualization, including a wolf sigil.
- Employs a metal color palette (black iron, gunmetal, dark brass, oxidized bronze, worn gold, amber for active illumination).
- Phase transitions are discrete mechanical snaps; active phases have segment glows, radial tick bursts, and center hub torque pulses.
- Wolf sigil is within the mechanical iris housing.

### Output Bundle System
- Stores structured JSON bundles of completed sessions in the `output_bundles` table, assembled after the final route phase, only including sections for phases that actually ran.

### Comparative Analysis
- Generates algorithmic bullet-point insights from word-diff analysis (vocabulary overlap, unique terms, structural depth).
- AI-powered deeper analysis via GPT-5.1 produces 5-7 insight bullets.
- Admin users can export comparison results.

### User Intelligence & Risk Profiling
- **IP Intelligence**: Automatic IP geolocation lookup via ip-api.com.
- **Behavioral Aggregation**: Aggregates session history, completion/hardlock rates, and token usage per invite-code or IP.
- **AI Risk Scoring**: On-demand AI analysis (GPT) provides a 0-100 risk score with category breakdowns.
- **RESONANCE Psych Profile**: AI-generated psychological/behavioral profile.
- All intelligence data stored in `ip_intelligence` and `user_profiles` tables.

### Billing & API Access System
- **Database Tables**: `organizations`, `api_keys`, `protocol_tiers`, `entitlements`, `credits_ledger`, `parse_runs`, `parse_phase_events`, `billing_events`, `api_access_requests`.
- **Protocol Tiers**: Lite (phases 1-5), Standard (1-12), Full (1-21), Verification (1-21+verify) with varying credit costs.
- **API Access Request Flow**: Public users submit a form, which admins review and approve, generating an API key and assigning a plan.
- **Parse API**: `POST /v1/parses` (async parse), `GET /v1/parses/:id` (status/results), `GET /v1/usage`.
- **Billing Engine**: Credits reserved on parse creation, finalized on completion, released on failure/cancellation.
- **Idempotency**: Prevents double-billing for repeated requests with the same idempotency key.
- **API Billing Dashboard**: Admin section with 4 sub-pages under `/admin/billing/`:
  - **Organizations** (`/billing/orgs`): CRUD for billing orgs with plan, credit balance, contact info.
  - **API Keys** (`/billing/keys`): Create keys (plaintext shown once with copy), list with last4/scopes/status, revoke.
  - **Usage & Billing** (`/billing/usage`): Per-org credit balances, billing events timeline, credits ledger.
  - **Pricing** (`/billing/pricing`): Real cost breakdown per protocol tier from audit logs, configurable markup slider, override credit cost/dollar price per tier.
  - Database tables: `billing_organizations`, `billing_api_keys`, `protocol_tiers`, `billing_events`, `credits_ledger`.

### Executive Summary Panel
- **Database Table**: `executive_summaries` — caches AI-generated summaries per session (`id`, `session_id` (unique), `risk_level`, `key_findings` (json), `emergent_flags` (json), `execution_time_ms`, `model_used`, `summary_text`, `created_at`).
- **API**: `GET /api/admin/sessions/:id/executive-summary` — generates summary on first call via gpt-4o-mini (with protocol term sanitization to avoid prompt inspector violations), caches result.
- **UI**: Collapsible gold-bordered panel on session detail page showing certification status badge, risk level badge, key findings, emergent flags, recommendations, and overall assessment.

### Public Results Enhancement
- **Shareable Session View**: Public route `/session/:id/view` with API `GET /api/public/session/:id/view` — displays completed/hardlocked session results (protocol output, baseline output, proof hashes, phase breakdown) without requiring authentication.
- **Certification Download**: Client-side .txt file generation with formatted certification document including run ID, protocol version, execution hash, integrity score, phase summary, and validated output.
- **Phase Breakdown Accordion**: Collapsible 21-phase accordion showing pass/skip/retry/block status with phase names and descriptions. Available on both the main public home page and the shareable view page.
- **Certification Seal**: Visual certification badge with gold/red treatment matching command-center aesthetic, displayed after run completion.
- **Copy Share Link**: One-click copy of shareable session URL with visual feedback.
- **Files**: `client/src/pages/public/session-view.tsx`, `client/src/pages/public/home.tsx`

### Admin Features
- Includes named log sessions, API usage tracking, configurable API pricing, enhanced runtime testing tools, orphan session recovery, symbol intelligence, and detailed audit logging. Features a comprehensive dashboard with system health, stat cards, active sessions, and an audit log feed. Custom invite code generation, symbolic visuals, IP protection documents, enhanced DiffPanel, and BYOK guidance.
- **Custom Invite Codes**: Admin-defined or auto-generated codes.
- **Dashboard**: System health, gradient stat cards, active sessions, audit log feed, banned IPs section.
- **Public UI Additions (Admin-enabled)**: Symbolic visuals, IP protection documents, enhanced DiffPanel, BYOK guidance, persistence of standard AI baseline output, user-initiated run stopping, live activity tickers, clickable phase dots.
- **Estimated Run Cost**: Displays approximate API cost post-execution.
- **User Guidance Tooltips**: Contextual tooltips for navigation, buttons, and panels.

### Security Architecture
- **httpOnly cookies**: Session and admin tokens (`resonance_session`, `resonance_admin`) are set as httpOnly, secure, sameSite:strict cookies.
- **Token helpers**: `getSessionToken(req)` and `getAdminTokenFromReq(req)` read from cookies first, then header fallback (`X-Session-Token`, `X-Admin-Token`).
- **Vulnerability Management**: 0 npm audit vulnerabilities through patching dependencies.

### Protocol Execution Integrity
- **Core/Packaging Pipeline Split**: Phases 1-16 are "core," 17-21 are "packaging." Packaging phases are blocked if any core phase fails.
- **Strict Sequential Dependencies**: A phase executes only if all prior phases in its route have a PASS status.
- **Phase Completion Signals**: Each phase emits a structured `phase_completion_signal` audit log with details like status, timestamps, input/output sizes, and dependency verification.
- **Execution Trace**: Admin UI shows a "Phase Execution Trace" panel with dependency verification and duration.

### Data Lockdown (Non-Admin View)
- Non-admin users have restricted views: no phaseTimeline, proof, cost data, progressive protocolOutput, or provider info.
- DiffPanel for non-admins shows AI-generated summaries and plain text comparison.
- Generate Visual, IP Protection, Export buttons are admin-only.
- AI Summary auto-triggers for non-admin users.

### Critical Runtime Notes
- **gpt-5.1 Token Budget**: `gpt-5.1` is the primary model with high token budgets (`maxTokens: 25000`, `CONTINUATION_TOKENS: 16000`).
- **Sequential Test Runner**: Admin endpoints for sequential phase execution, polling status, and telemetry. Includes startup recovery for orphaned sessions.
- **Software-First Orchestration Upgrade**: Module typing and registry for phases, bounded retry policies (e.g., phases 1-6 `retryLimit: 3`, phases 7-21 `retryLimit: 2`), and structured runtime telemetry with type events (e.g., `module_started`, `retry_scheduled`, `run_completed`) stored in audit logs.
- **Telemetry Timeline UI**: "Telemetry" tab on the session runner page displays color-coded event badges and token usage.

### Visual Identity – Urban Wolf Protocol Theme
- **Wolf Identity Palette**: Base background (`#060a0f`), burnished gold (`rgba(207,164,92,*)`), amber ember (`#f97316`).
- **Global CSS Utilities**: `.wolf-panel` (deep dark with amber edge-glow), `.ornate-divider`, `.amber-ember` (glow text), `.scrollwork-bg`, `.wolf-header`.
- **Admin Layout**: Sidebar with wolf mask emblem and themed navigation. Navigation grouped into CORE, INTELLIGENCE, MANAGEMENT. Top header with "S0: ENFORCED" and breadcrumbs.
- **WolfPageHeader**: Reusable component with amber gradient, gold icon, Orbitron title, and wolf mask watermark.
- **AI Provider Priority**: `replitClient` is primary; user's `process.env.OpenAI` as fallback for 429/401 errors.

**PayPal Billing Integration:**
- **Tables**: `paypal_customers` (links invite codes to PayPal payer/subscription IDs), `paypal_webhook_events` (deduplication for processed webhook events).
- **Service**: `server/lib/paypal-service.ts` — PayPal REST API wrapper with webhook signature verification, subscription management, and configuration verification.
- **Webhook**: `POST /v1/webhooks/paypal` — Verifies PayPal webhook signatures via API, deduplicates by event ID, handles BILLING.SUBSCRIPTION.ACTIVATED/CANCELLED/SUSPENDED, PAYMENT.SALE.COMPLETED, PAYMENT.SALE.DENIED.
- **Admin Routes**: `GET /api/admin/paypal/customers`, `POST /api/admin/paypal/customers`, `DELETE /api/admin/paypal/customers/:id`, `GET /api/admin/paypal/status`.
- **Graceful Degradation**: System works without PayPal credentials configured — logs a message and uses internal credits only.
- **Environment Secrets**: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` (all optional).

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (primary via Replit AI Integrations; user direct key as fallback)
    - Anthropic Claude (BYOK)
    - Google Gemini (BYOK)
- **PayPal**: Subscription-based billing via PayPal Subscriptions API and webhooks (optional, gracefully degraded when unconfigured)