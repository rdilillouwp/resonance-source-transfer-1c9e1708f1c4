# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application that enforces the Urban Wolf/RESONANCE Protocol v1.1, a 21-phase AI content analysis and output structuring system. It ensures strict phase sequencing, deterministic validation, robust retry logic with hardlocks, global enforcement of Section 0, and provides verifiable execution proofs. The project aims to deliver "Controlled AI, Certified Output" by providing a reliable and secure platform for AI content generation, focusing on reproducibility and integrity.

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

The application features two distinct interface layers: a Public User Interface and an Admin Control Panel.

### Frontend
- **Technology Stack**: React, TypeScript, Vite, Wouter for routing, TanStack Query for data fetching, Shadcn/ui components, and Tailwind CSS.
- **UI/UX**: Dark mode professional aesthetic. The public interface uses an invite-only access model with a `localStorage` token. The invite gate appears after terms acceptance.
- **Components**:
    - **Analysis Type Selector**: Two-level selector (`Popover`) for categories and types, displaying runtime and description. Supports auto-setting `contentType`.
    - **Image Upload**: Supports text and image files, converting images to `dataURL` and `imageData` for backend processing.
    - **Comparison Panels**: Displays "Baseline Model" and "Protocol-Validated Model" outputs.
    - **Telemetry Panel**: Features an SVG circular integrity gauge and real-time metrics.
    - **Proof Modal**: Certificate-style display of execution proofs.
    - **Reproducibility Panel**: Offers a "Reproduce Execution" button.
- **Abuse Prevention**:
    - **Terms of Use**: Mandatory modal on first visit.
    - **Rate Limiting**: IP-based (10 runs/hour, 3 hardlocks/hour), database-backed with a 3-strike ban system.
    - **Input Validation**: Max 2000 characters enforced client and server-side.
    - **Admin Auth**: Max 5 login attempts per IP per 15 minutes.
- **Invite System**: Uses `invite_codes` and `user_sessions` tables for invite-only access, with `X-Session-Token` header for all public endpoints.
- **Review System**: Mandatory structured review form after each run, stored in `feedback.comment`. Reviews are displayed publicly in a sidebar section.
- **Hardlock Messaging**: Sanitized `hardlockReason` from `details.breachType` is displayed for terminated analyses.

### Backend
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (via Drizzle ORM).
- **Core Engine**: Located in `server/lib/runtime/`, encompassing validators, retry manager, hardlock manager, audit logger, phase controller, phase executors, prompt inspector, and provider dispatchers.
- **Protocol System**:
    - **Definition**: 21 phases defined in `protocol/generated/protocol.phases.json` with supporting validator, breach type, identity tier, legal tier, and symbol definitions.
    - **Protocol Isolation**: `prompt-inspector.ts` prevents 25 forbidden patterns from reaching AI models, triggering hardlocks on detection.
    - **Context-Aware Validation**: `inputContentType` (interpretive/factual) is auto-detected and influences validator behavior.
    - **Section 0 Enforcement**: Global enforcement layer, applying forbidden pattern detection, heading validation, completeness thresholds, and retry limits across all phases.
- **API Routes**:
    - **Public**: `POST /api/public/invite/redeem`, `GET /api/public/reviews`, `POST /api/public/run`, `GET /api/public/status/:id`, `POST /api/public/feedback`.
    - **Admin**: `POST /api/admin/auth`, `GET/POST /api/protocols`, `GET/POST /api/sessions`, `POST /api/sessions/:id/execute`, `GET /api/sessions/:id/phases`, `GET /api/logs`, `GET/POST /api/admin/invites`, `DELETE /api/admin/invites/:id`, `GET/POST/DELETE /api/admin/log-sessions`, `GET/POST /api/admin/settings/pricing`, `GET /api/admin/usage`.
- **Integrity Score System**: Calculates a score based on retries and hardlocks, ranging from 100 (clean) to 0 (hardlocked).
- **Phase Router**: Dynamically selects a subset of phases (Full, Creative, Analysis) based on input keywords and `inputContentType`, reducing execution time.
- **Progressive Output**: `protocolOutput` from the last completed phase is always available via the status endpoint, enabling real-time UI updates.
- **Security**: `sanitizePriorOutput()` redacts sensitive protocol-related terms from context passed to subsequent phases to prevent prompt inspector triggers.

## Routing Architecture
- The admin panel uses **wouter v3 nested routing** via `<Route path="/admin" nest component={AdminPanel} />` in the outer Switch.
- Inside `AdminPanel`, routes are relative (no `/admin` prefix): `/`, `/sessions`, `/sessions/:id`, `/sessions/:id/bundle`, `/audit-logs`, etc.
- Sidebar navItems and all admin-page Links also use relative paths (no `/admin` prefix).
- Public home uses `<Route path="/" component={PublicHome} />` in the outer Switch.

## Output Bundle System
- **DB Table**: `output_bundles` — stores structured JSON bundle for each completed session.
- **Assembler**: `server/lib/runtime/output-bundle-assembler.ts` — fires after Phase 21 passes; idempotent.
- **API**: `GET /api/sessions/:id/output-bundle`, `GET /api/sessions/:id/output-bundle/export`.
- **Admin Viewer**: `/admin/sessions/:id/bundle` — 11 structured cards; no download buttons.

## Returning User Flow
- Users re-enter their invite code to view previous results in read-only mode.
- `POST /api/public/check-results` checks for a completed session linked to the invite code.
- `GET /api/public/sessions/:id/phases` returns phase outputs for display.
- Banner: `data-testid="banner-returning-user"` shown when viewing previous results.
- No downloads, no re-runs — results are permanent and accessed via invite code.

## Admin Test-Run Provider Selector
- Admin can select OpenAI, Anthropic, or Gemini as the AI provider on the test-run page.
- Anthropic uses the `Anthropic_API` environment secret automatically (no user key entry).
- Gemini requires a BYOK key input (`data-testid="input-gemini-key"`).

## Admin Features
- **Named Log Sessions**: Admin can define named date-window sessions (e.g., "Session 1", "Beta Wave A") on the Audit Logs page. Each session shows stat cards counting only real external-user sessions (admin test and localhost sessions excluded). Sessions appear as teal badges in the session list table.
- **API Usage Page** (`/admin/usage`): Aggregates token consumption from `audit_logs.details` per session and per IP. Shows 4 summary cards (Total Tokens, Est. Total Cost, Most Expensive Session, Highest-Use IP), a per-IP breakdown table, and a per-session breakdown table.
- **API Pricing Config** (`/admin/settings`): Admin-configurable $/1M rates for input and output tokens (defaults: $2.50 input / $10.00 output). Stored in `app_settings` table and used for cost calculations on the Usage page.
- **Runtime Test Enhancements**: Live wall-clock timer (100ms interval), progress bar (completedCount/totalModules), live execution feed ticker (per-module PASS/FAIL/HARDLOCK events with timing), and stop button that calls `POST /api/admin/test-run/:id/stop`.
- **Test-Run GET Endpoint Fixes**: "executing"/"retrying" phase statuses show as PENDING while session is running; when session is terminal (completed/failed), orphaned phases show as FAIL. "failed" session status maps to "completed" in the response. Wall clock falls back to DB-computed value (MAX(pe.updatedAt) - session.createdAt) when in-memory testTimingStore is lost on server restart.
- **Orphan Recovery**: `cleanupStaleSessions` uses a 5-minute cutoff for user sessions and a 30-minute cutoff for test-mode sessions. Step 2 (orphaned phase cleanup) only applies to sessions older than 30 minutes. Periodic cleanup runs every 5 minutes via setInterval.
- **Admin Logout**: Redirects to `/` (public home) instead of admin login.
- **View User Site**: Globe icon button in admin sidebar footer opens `/` in a new tab.
- **Symbol Intelligence Page** (`/admin/symbol-intelligence`): Shows Symbol Frequency table (top 100 symbols ranked by occurrence), Lens Breakdown (6 lens cards per Phase 2 lens: Irony, Nostalgia, Identity, Protest, Metaphor, Projection), and Creator Profiles (one card per invite code with dominant symbols, lens activity bar chart, session count, last active date).
- **DB Tables**: `protocols`, `sessions`, `phase_executions`, `audit_logs`, `feedback`, `ip_bans`, `invite_codes`, `user_sessions`, `app_settings`, `log_sessions`, `symbol_extractions`, `generated_assets`, `output_bundles`, `admin_auth_attempts`.
- **Admin Action Audit Logging**: All admin mutations (create/delete invite, unban IP, pricing update, password change) write `sessionId=null` audit log entries for full accountability trail.
- **Brute-Force DB Persistence**: Admin login attempt counts stored in `admin_auth_attempts` table (survives server restarts). 5 attempts per IP per 15 min.
- **Admin Token DB Persistence**: Active admin tokens persisted as JSON in `app_settings("admin_tokens")` and loaded on startup.
- **Bundle Assembly Error Logging**: Failed `assembleOutputBundle` calls write `bundle_assembly_failed` audit log entries.

## Public UI Features (recent additions)
- **Generate Symbolic Visual**: After a session completes, a "Generate Symbolic Visual" button appears. Calls `POST /api/sessions/:id/generate-visual` → generates AI image from Phase 2 symbols → cached in `generated_assets`. A "Regenerate" button below the image allows force-deletion of the cache and regeneration (`?force=true`).
- **IP Protection Document**: After a session completes, an "IP Protection Document" button appears. Calls `GET /api/sessions/:id/ip-protection` (requires `X-Session-Token` + ownership check) → opens a scrollable modal ("Certified IP Record") with ownership certificate, certified output excerpt, symbolic transformation record, copyright claim statement, and DMCA defense template. Includes Copy to Clipboard and Download .txt actions.
- **DiffPanel**: Header label updated to "Protocol vs. Standard AI — Vocabulary Analysis" with a description explaining protocol-exclusive terms. Vocabulary overlap % has a native tooltip explaining its meaning.
- **BYOK Guidance**: When selecting Anthropic or Gemini as provider, a help line appears below the privacy notice: "Get your API key at console.anthropic.com → API Keys" or "aistudio.google.com → Get API Key".
- **Standard AI Baseline Persistence**: When the standard AI baseline output is generated, it is persisted to `sessions.standardOutput` in the DB. The status endpoint falls back to the DB value if the in-memory store is empty (e.g. after server restart).
- **Stop Run**: Users can stop an in-progress run via stop button in pipeline header or via cog click (with confirmation dialog). Calls `POST /api/public/sessions/:id/stop`.
- **Cog = Home**: Sidebar logo/cog button navigates to Runtime Overview section; if a run is in progress, shows a confirmation dialog first.
- **Live Activity Ticker**: Plain-language messages appear while a run is executing (e.g. "Analysis in progress", "Output correction applied at stage N"), newest first, max 6.
- **Baseline Model Panel**: Green tinted border/header while running, with progress bar and elapsed time. Animated ONLINE badge. Reverts after completion.
- **Analysis Type Selector**: Default placeholder shows "Auto — Default" with "may take longer" note.
- **RESONANCE Acronym**: Runtime Overview section shows a breakdown of each letter: R=Recursive, E=Emotional, S=Symbolism, O=Output, N=Navigation, A=Architecture, N=Neural, C=Cognition, E=Expression.
- **Phase Dots Clickable**: Each dot in PhaseDotGrid opens a Popover with Stage number, status label, plain-language description, and retry count. No protocol methodology disclosed.
- **Default Section**: After invite/terms acceptance, defaults to "runtime" (overview) section instead of "execution".

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (via Replit AI Integrations)
    - Anthropic Claude (BYOK - user-supplied key)
    - Google Gemini (BYOK - user-supplied key)
## Emergent Function Detection Layer (EFDL) — M51–M62
Added full EFDL system that detects, logs, scores, graphs, and manages behaviors outside M1–M50:

### Database Tables
- **`emergent_functions`**: Full EF log format — efId, detectionClass (E1–E6), registryBucket (J1–J8), approvalStatus, recurrenceCount, observedPhases, modulesInvolved, triggerConditions, behaviorSummary, emergenceConfidenceScore (ECS), confidenceBreakdown (JSON), graphNodeId, parentNodes, childNodes, isSeed, seedMatch, signatureHash
- **`emergent_stress_runs`**: Stress test run records — runId, inputText, config (JSON), status, branchResults, efCount, diagnosticReport (10-section JSON)

### Core Modules
- **`server/lib/runtime/emergence-detector.ts`** (M51–M62): Main detection engine — computes behavioral signatures, detects 6 conditions (C1–C5), auto-classifies to J1–J8 buckets and E1–E6 classes, computes ECS (M61), builds EF graph (M62), checks seed matching, fires D1–D6 diagnostic events
- **`server/lib/runtime/seed-ef-registry.ts`**: 7 pre-seeded EF entries (EF-SEED.001–007) inserted idempotently at startup
- **`server/lib/runtime/efdl-stress-test.ts`**: Stress test engine — 8 interpretation branches (Grief, Erotic Devotional, Memorial, Mythic Rebirth, Ritual Object, Commercial, Platform-Risk, Mass-Market), runs phases 1–3 per branch, generates 10-section diagnostic report

### API Routes (all require admin token)
- `GET /api/admin/emergence/functions` — list with optional status/bucket/class filters
- `GET /api/admin/emergence/functions/:efId` — single record
- `PATCH /api/admin/emergence/functions/:efId/status` — Approve/Reject/Contain
- `POST /api/admin/emergence/functions/:efId/promote` — state machine (ECS ≥ 60 gate)
- `GET /api/admin/emergence/stats` — aggregate stats including seedHits
- `GET /api/admin/emergence/diagnostics` — D1–D6 health status + HC1–HC5 pipeline checks
- `POST /api/admin/emergence/stress-test` — launch stress run (background)
- `GET /api/admin/emergence/stress-test/latest` — poll latest run status
- `GET /api/admin/emergence/stress-test/:runId` — full run record with 10-section report
- `POST /api/admin/emergence/stress-test/:runId/stop` — manual termination

### Admin UI — Emergence Control (`/emergence`)
10-tab admin page:
1. **Master Log** — full EF table with expandable detail drawers, status/class/bucket filters
2. **Candidate Registry** — Candidate/Stabilized/Approved EFs with Promote button (ECS ≥ 60 required)
3. **Structural Mutation Timeline** — vertical chronological timeline
4. **Canon Formation Index** — J7 bucket grid
5. **Emergence Confidence Table** — ECS breakdown (all 6 sub-dimensions)
6. **Emergence Graph Map** — SVG force-simulation node graph (click to inspect)
7. **Approval Queue** — Approve/Reject/Contain with AlertDialog confirms
8. **Containment Queue** — read-only contained EFs list
9. **Seed Match Monitor** — 7 seed cards showing match detection status
10. **⚡ Stress Test** — full config form, active run panel, 10-section accordion report
Above tabs: collapsible EFDL Pipeline Health panel (D1–D6 diagnostic events + HC1–HC5 health checks)

### Detection Integration
`runEmergenceDetection(sessionId)` fires non-blocking after Phase 21 completes in `audit-logger.ts`
