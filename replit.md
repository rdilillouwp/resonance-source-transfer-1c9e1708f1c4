# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application that implements the Urban Wolf/RESONANCE Protocol v1.1. This protocol is a 21-phase AI content analysis and output structuring system designed to ensure "Controlled AI, Certified Output." The engine enforces strict phase sequencing, deterministic validation, robust retry logic, global enforcement of Section 0, and provides verifiable execution proofs to deliver reproducible and integrated AI content generation.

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

The application is structured with distinct Public User Interface and Admin Control Panel layers.

### Frontend
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Features a dark mode aesthetic with an invite-only access model for public users.
- **Components**: Includes an analysis type selector, image upload capabilities, comparison panels for AI model outputs, a telemetry panel with integrity gauge, proof modal for execution details, and a reproducibility panel.
- **Abuse Prevention**: Implements mandatory terms of use, IP-based rate limiting with a 3-strike ban system, and client/server-side input validation. Admin tokens bypass all abuse prevention (rate limits, bans, input length caps).
- **Review System**: Enforces mandatory structured feedback after each run (skipped for admin sessions).

### Backend
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, including validators, retry logic, hardlock management, audit logging, and AI provider dispatchers.
- **Protocol System**:
    - **Definition**: Consists of 21 phases with associated validators and breach types.
    - **Protocol Isolation**: `prompt-inspector.ts` prevents forbidden patterns from reaching AI models.
    - **Context-Aware Validation**: `inputContentType` (interpretive/factual) influences validator behavior.
    - **Section 0 Enforcement**: A global layer for forbidden pattern detection, heading validation, and retry limits across all phases.
- **API Routes**: Categorized into public and admin endpoints for various functionalities like session management, protocol configuration, and audit logs.
- **Integrity Score System**: Calculates a score based on retries and hardlocks.
- **Phase Router**: Dynamically selects a subset of phases based on input.
- **Progressive Output**: Provides real-time updates of the last completed phase's output.
- **Security**: Redacts sensitive terms from context passed between phases to prevent prompt inspector triggers.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors (emergent functions) with a dedicated database schema, detection engine, and admin interface for monitoring and control. This includes a stress testing framework and a seed EF registry.

### Routing Architecture
- Uses wouter v3 for nested routing, separating public and admin paths.

### CircularProtocolEngine (Sacred Cog Protocol Engine)
- Located at `client/src/components/CircularProtocolEngine.tsx`
- 3-ring concentric architecture: outer cog halo (trapezoidal gear teeth, black iron/gunmetal), phase index ring (21 Roman numeral segments, dark brass), inner core chamber (mechanical iris, riveted bolts, ratchet teeth)
- Metal color palette: black iron (#1a1a1a–#2d2d2d), gunmetal (#3d3d3d–#4a4a4a), dark brass (#8B7355), oxidized bronze (#CD7F32), worn gold (#B8860B), amber (#FFBF00) for active illumination only
- Phase transitions use discrete mechanical snap/click with cogSnapOffset, not smooth interpolation
- Active phase behavior: segment glow from beneath, nearby etch line illumination, radial tick bursts, center hub torque pulse
- Outer cog has slow continuous rotational drift via requestAnimationFrame
- Wolf sigil sits inside mechanical iris housing with no eye glow overlay
- CSS animations in `client/src/index.css`: cog-active-segment, cog-active-indicator, cog-ignite-flash, cog-radial-tick, cog-active-link, cog-torque-pulse

### Output Bundle System
- Stores structured JSON bundles for completed sessions in `output_bundles` table, assembled after the final route phase.
- Route-aware assembly: only includes sections for phases that actually ran (e.g., analysis route skips phases 7/8).

### Comparative Analysis
- Algorithmic bullet-point insights generated from word-diff analysis (vocabulary overlap, unique terms, structural depth).
- AI-powered deeper analysis via `POST /api/sessions/:id/comparative-analysis` using GPT-5.1 to produce 5-7 insight bullets.
- Admin export: download comparison results as text file.

### Admin Mobile Navigation
- Bottom tab bar on mobile (Home, Sessions, Audit, Usage, Settings) — always visible, no drawer needed.
- Desktop sidebar defaults to expanded.

### Returning User Flow
- Allows users to view previous results in read-only mode using their invite code.

### Admin Features
- Includes named log sessions, API usage tracking, configurable API pricing, enhanced runtime testing tools, orphan session recovery, symbol intelligence page, and detailed audit logging for admin actions.
- **Custom Invite Codes**: Admin can type a custom code (letters, numbers, hyphens, underscores, max 64 chars) or leave blank for auto-generated random hex. Duplicate codes return 409 error.
- **Dashboard**: System Health strip (active/idle, success rate, last hardlock), gradient stat cards with sparkline indicators, active sessions with progress bars, severity-coded audit log feed, collapsible banned IPs section.
- **Public UI Additions**: Features for generating symbolic visuals, creating IP protection documents, an enhanced DiffPanel for vocabulary analysis, BYOK guidance, persistence of standard AI baseline output, user-initiated run stopping, live activity tickers, and clickable phase dots for status and description.
- **Estimated Run Cost**: After protocol execution, the donate panel shows the approximate API cost of the analysis run (based on token usage and configured pricing rates).
- **User Guidance Tooltips**: Contextual tooltips on sidebar nav items, Execute Protocol button, analysis mode cards, provider panel, and command input header. Uses shadcn Tooltip with gold-tinted dark styling.

## Security Architecture
- **httpOnly cookies**: Session tokens (`resonance_session`) and admin tokens (`resonance_admin`) are set as httpOnly, secure, sameSite:strict cookies by the server. The server also accepts `X-Session-Token` / `X-Admin-Token` headers as fallback for backward compatibility.
- **Cookie parser**: `cookie-parser` middleware parses cookies on all requests.
- **Token helpers**: `getSessionToken(req)` and `getAdminTokenFromReq(req)` read from cookie first, then header fallback.
- **0 npm audit vulnerabilities**: minimatch, rollup, lodash, qs all patched via `npm audit fix`.

## Protocol Execution Integrity
- **Core/Packaging Pipeline Split**: Phases 1-16 are "core" (cognition), phases 17-21 are "packaging" (export/formatting). If any core phase fails, all packaging phases are BLOCKED.
- **Strict Sequential Dependencies**: Before executing any phase, all prior phases in the route must have PASS status in audit logs. Violations return `dependencyViolation: true`.
- **Phase Completion Signals**: Every phase emits a structured `phase_completion_signal` audit log with: phase number, phaseId, phaseName, pipeline (core/packaging), status (PASS/SKIPPED/BLOCKED/FAILED/PARTIAL), timestamps, input/output sizes, dependency verification result, and skip/block/failure reasons.
- **Execution Trace**: Admin UI shows a dedicated "Phase Execution Trace" panel with separate core and packaging sections, dependency verification status, execution duration, and a warning if packaging ran on incomplete core data.
- **Status endpoint**: Returns `executionTrace` array (admin only) with all completion signals.

## Data Lockdown (Non-Admin View)
- Non-admin users see: no phaseTimeline, no proof, no cost data, no progressive protocolOutput during execution, no provider info.
- DiffPanel: Non-admin sees AI-generated summary (auto-loaded), plain text comparison without word-count bullets or red/blue highlighting.
- Generate Visual, IP Protection, Export buttons are admin-only.
- AI Summary auto-triggers for non-admin users via `POST /api/sessions/:id/ai-summary` (uses gpt-4o-mini).

## Critical Runtime Notes

### gpt-5.1 — Token Budget
`gpt-5.1` is used as the primary model. Token budgets are set high to accommodate detailed multi-phase output.

**Token settings (in `retry-manager.ts`):**
- `maxTokens: 25000`
- `CONTINUATION_TOKENS: 16000`
- Model set to `"gpt-5.1"` in `openai.ts` default, `retry-manager.ts`, and `routes.ts`

### Sequential Test Runner
- Admin endpoint: `POST /api/admin/sequential-run` — starts 21-phase sequential loop
- Polling: `GET /api/admin/sequential-run/:id` — live phase-by-phase status
- Telemetry: `GET /api/admin/sequential-run/:id/telemetry` — returns structured event stream
- Startup recovery: on server restart, orphaned `sequential_test` sessions auto-resume
- Session 130 (the philosophical riddle) completed all 21 phases in ~34 minutes:
  - M01: passed R:2 | M02-M21: all passed R:0 (20 consecutive first-attempt passes)
  - 3 EFs detected: EF-0007 (E1, score:41, J7), EF-0005 (E1, score:0, J1), EF-0003 (E3, score:0, J3)

### Software-First Orchestration Upgrade (Session 134+)

**Module typing + registry** (`protocol/generated/protocol.phases.json`):
- All 21 phases now carry: `moduleType` (cognition/classification), `moduleOwner: "model"`, `retryPolicy { maxAttempts, strategy }`
- Phase 6 (Identity Tiering) is `moduleType: "classification"`; all others are `"cognition"`
- `retryStrategy` field: `"rehydrate_then_repair"` (phases 1–6), `"repair_only"` (phases 7–21)

**Bounded retry policy** (`protocol.phases.json`, `retry-manager.ts`):
- Phases 1–6: `retryLimit: 3` (was 8) — complex validator set with hardlock risks
- Phases 7–21: `retryLimit: 2` (was 8) — heading-validator-only, low retry need
- Final retry attempt always uses repair-mode prompt: structured `VALIDATION_ERRORS:` list + `PREVIOUS_OUTPUT:` block

**Structured runtime telemetry** (`audit-logger.ts`, `retry-manager.ts`, `routes.ts`):
- `logTelemetryEvent()` emits typed events: `module_started`, `module_completed`, `retry_scheduled`, `retry_exhausted`, `run_completed`
- Events stored in audit_logs as `action: "telemetry_event"` with structured `details` payload
- Token totals (prompt/completion) captured per-module on `module_completed`
- `run_completed` emits phase count, total retries, EF count for the run

**Telemetry Timeline UI** (`session-runner.tsx`):
- New "Telemetry" tab on the session runner page
- Fetches from `/api/admin/sequential-run/:id/telemetry`
- Color-coded event badges: START (gray), DONE (green), RETRY (yellow), EXHAUST (red), RUN END (blue)
- Token usage shown per `module_completed` event; run summary on `run_completed`

## Visual Identity — Urban Wolf Protocol Theme

### Wolf Identity Palette
- Base background: `#060a0f`
- Burnished gold: `rgba(207,164,92,*)` — used for borders, text, dividers
- Amber ember: `#f97316` — running-state glow, scan beam, active indicators
- Wolf mask image: `@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png` (dramatic full-mask, glowing amber eye)

### Global CSS Utilities (`client/src/index.css`)
- `.wolf-panel`: deep dark with amber edge-glow
- `.ornate-divider`: thin horizontal rule with center diamond ornament
- `.amber-ember`: #f97316 glow text for status labels
- `.scrollwork-bg`: subtle diagonal fine-grid SVG overlay
- `.wolf-header`: Orbitron + wide tracking + gold text shadow

### Admin Layout (`client/src/components/layout/app-layout.tsx`)
- Sidebar: wolf mask circular emblem + "URBAN WOLF / PROTOCOL · RESONANCE" header in Orbitron
- Sidebar nav grouped into sections: CORE (Dashboard/Sessions/Audit), INTELLIGENCE (Emergence/Symbol Intel/Protocols), MANAGEMENT (Invites/Usage/Runtime Test/Settings) with gold separator lines
- Top header bar: "S0: ENFORCED" with amber pulse dot + breadcrumb navigation (clickable path)
- Active nav item: gold left border + amber background glow
- Mobile bottom nav: 4 main tabs + "More" drawer for accessing all remaining pages

### Reusable WolfPageHeader (`client/src/components/wolf-page-header.tsx`)
- Props: `title`, `subtitle?`, `icon` (Lucide)
- 2px amber gradient accent bar at top, icon in gold box, Orbitron title, ornate-divider below, wolf mask watermark
- Applied to: dashboard, sessions, protocols, audit-logs, usage, settings, invites, emergence pages

### AI Provider Priority (`server/lib/runtime/providers/openai.ts`)
- `replitClient` (Replit managed integration) is always primary
- `fallbackClient` (user's `process.env.OpenAI`) fires only on 429/401 from Replit client
- Logs: `[AI] Primary: Replit managed integration` / `[AI] Fallback: user direct key available`

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (via Replit AI Integrations — primary; user direct key as fallback)
    - Anthropic Claude (BYOK)
    - Google Gemini (BYOK)