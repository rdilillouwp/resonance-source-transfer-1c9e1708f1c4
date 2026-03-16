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

## Public UX Simplification (Task #181)
- **Plain language labels**: All technical jargon replaced with approachable terms. "EXECUTE PROTOCOL" → "ANALYZE", "CERTIFIED" → "Approved", "REVIEW REQUIRED" → "Needs Review", "HARDLOCKED" → "Blocked", "DORMANT" → "Ready", "EXECUTING" → "Analyzing", "URBAN WOLF PROTOCOL" → "CONTENT INTELLIGENCE", "BASELINE" → "Standard AI", "PROTOCOL" → "Deep Analysis".
- **Sidebar**: Nav items labeled "Overview", "Analyze", "Reviews" (internal keys remain runtime/execution/reviews). Branding subtitle is "AI Content Analysis". Section header says "NAVIGATION".
- **Header**: Shows "RESONANCE | AI CONTENT ANALYSIS".
- **Font sizes**: Minimum 14px (text-sm) for all body text across public pages. Technical data displays in telemetry panels may use smaller sizes.
- **Component updates**: CircularProtocolEngine uses shorter phase labels (READ, VOICE, etc.) and plain categories (READING, ANALYSIS, REVIEW, QUALITY). InsightFeed uses friendly descriptions. StatusBadge shows Approved/Blocked/Needs Review. Smart-suggestions uses text-base chips.
- **Session view**: Approved/Needs Review badges, "Verified Analysis Output" header, "Standard AI Response" for baseline, "Download Report" button, "Verification Details" instead of "EXECUTION PROOF".

## Admin Experience
- **Sidebar Navigation**: 8 items organized in 3 groups (CORE: Dashboard/Sessions/Audit Logs, INTELLIGENCE: Intelligence Hub/Analytics, MANAGEMENT: Billing/People & Access/Settings), each with one-line description text. Protocols, Forensic Audit, and Explain It accessible via URL and mobile "More" drawer but removed from sidebar. Mobile bottom nav shows descriptions under each item.
- **Dashboard**: Redesigned as "Command Center" with Action Items panel, System Health overview, Recurring Patterns summary, Quick Access card grid (links to all major admin areas with descriptions), banned IPs, active sessions, and recent activity.
- **Page Headers**: All WolfPageHeader subtitles use plain-English sentences describing what the page does.
- **Tab Descriptions**: Intelligence Hub, Billing Hub, and People & Access show description text below the active tab.
- **Progressive Disclosure**: Dense data sections default to collapsed. Users expand on demand.
- **Label Renames**: "Hardlocked" → "Stopped", "Emergence Control" → "New Behaviors", "Cross-Run Registry" → "Recurring Patterns", "Behavioral Resonance" → "User Interaction Tracking", "Evidence Credibility" → "Source Verification", "Resonance Pattern Registry" → "Pattern Evolution", "Execution Sessions" → "Sessions".
- **S0: ENFORCED**: Info tooltip explains enforcement level in plain English.
- **People & Access Hub**: Invites tab added alongside API Requests and Access Requests.
- **Protocol Shield**: Admin page (`/protocol-shield`) for IP protection. Provides a shielded execution mode that sends generic analytical prompts to AI providers (no proprietary codes, phase names, or framework terminology), then applies the RESONANCE framework server-side via response mapping. Includes an A/B comparison tool to evaluate output quality between standard and shielded modes. Shielded mode is session-stable (persisted via audit log on first phase, unaffected by mid-session toggling). Key files: `server/lib/runtime/shielded-prompts.ts`, `server/lib/runtime/shielded-mapper.ts`.

## System Architecture

The application features distinct Public User Interface and Admin Control Panel layers with a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode aesthetic with a three-zone layout, cyberpunk/luxury color palette (bright cyan, rich crimson, demoted gold), and specific fonts (Orbitron, JetBrains Mono, Inter). It includes an analysis type selector, image upload, comparison panels, telemetry, proof modal, and reproducibility panel.
- **Security & Protection**: Global content protection (disabling right-click, copy/paste, etc.), iOS zoom prevention, mobile keyboard awareness, and abuse prevention (terms of use, rate limiting, validation).
- **Visualization**: A "CircularProtocolEngine" component visualizes analysis progress, and an "InsightFeed" displays contextual messages and micro-stats during analysis.
- **User Profile Portal**: Provides invite code info, session history, and options to request more uses or buy credits.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, including 21 commercial and 10 psychological phases with validation, retry logic, hardlock management, and audit logging.
- **Protocol System**: Enforces validation, input sanitization, context-aware validation, and global Section 0. Supports "full", "creative", "analysis", and "psych" route profiles.
- **Integrity Score System**: Calculates a score based on route completion and retry penalties.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Execution Integrity**: Enforces strict sequential dependencies and separates core (1-16) from packaging (17-21) phases.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions, including specialized PsychologicalProfile for psych routes.
- **Forensic Audit Tool**: Admin-only tool for comparing two runs, analyzing divergence, certification validity, environmental differences, and phase-by-phase execution maps.

**Execution Mode & Permission System:**
- Two-tier role system: User and Admin (Admin = Founder). Controlled via `executionMode` field on sessions table.
- Permission matrix module (`server/lib/runtime/permission-matrix.ts`) defines 10 capability flags per role (User: all false, Admin: all true).
- User mode: Hardlocks are terminal (absolute stops). No elevated permissions.
- Admin mode: Hardlocks become reviewable gates — session enters `hardlocked_reviewable` status instead of `hardlocked`, allowing admin override with logged justification.
- Override endpoint: `POST /api/admin/sessions/:id/override-hardlock` — requires admin token and justification (min 10 chars). Logs override with SHA-256 hash, timestamp, role, and justification to audit trail.
- Every override is immutably logged via `hardlock_override` audit action.
- Admin sessions are automatically created with `executionMode: "admin"` when the caller has admin privileges.
- UI: Sessions page shows "ADMIN" badge for admin-mode sessions. Reviewable gates show orange "Reviewable Gate" status badge with inline override form on session detail page.

**Billing & API Access System:**
- Manages organizations, API keys, protocol tiers, entitlements, and credits with an idempotency-enabled billing engine.
- **Subscription Plans**: Three named plans — Spark (entry), Arc (mid), Resonance (top) — with configurable monthly credits, allowed protocol tiers, rate limits, concurrency, and overage rates.
  - Plans stored in `subscription_plans` table with admin-configurable parameters.
  - Organizations linked to plans via `subscriptionPlanSlug` with terms acceptance tracking, credit usage, and overage accrual fields.
  - **Plan Enforcement in v1-routes**: Plan-based tier access (blocks disallowed tiers), rate limit override, concurrency override, terms acceptance gate.
  - **Overage Billing**: When credits exhausted, auto-grants overage credits, accrues charges at plan rate, and creates PayPal overage order asynchronously.
  - Public `/pricing` page showing plan comparison with cards and feature table. Admin users see org subscription status banner.
  - `/terms` page covering overage billing, usage policies, and service terms with acceptance checkbox and plan-aware subscribe flow.
  - Admin "Plans" tab in Billing Hub for creating/editing plans, assigning plans to orgs, and viewing active subscriptions with usage/overage stats.
  - Public API endpoint: `GET /api/public/subscription-plans` returns active plans.
  - Admin API endpoints: `GET/POST/PATCH /api/admin/billing/subscription-plans` with Zod validation.
  - Subscription management APIs (admin-only): `POST /api/billing/subscribe`, `POST /api/billing/subscribe/capture`, `POST /api/billing/accept-terms`, `GET /api/billing/subscription-status/:orgId`, `GET /api/admin/billing/org-subscriptions`.
  - Plans are seeded on startup (Spark: 5 credits/$9.99, Arc: 50 credits/$49.99, Resonance: 200 credits/$149.99).

**Domain-Specific Prompt Framing:**
- Uses domain-specific heading maps and system prompt context for different analysis categories to translate generic protocol headings into domain-appropriate equivalents.
- Heading maps are integrated into various components for consistent terminology.

**Behavioral Feedback Integration Layer (Phase XV-B):**
- **Behavioral Tracking**: Captures and batches user interaction events from the frontend.
- **Academic Research APIs**: Queries multiple academic research databases for relevant information.
- **Phase XV-B Executor**: Computes four scored dimensions (Symbolic Strength, Emotional Alignment, Identity Resonance, Behavioral Confirmation) by blending research and behavioral data. Includes Signal-to-Psychology Mapper and Symbol-Behavior Correlator.

**User Intelligence & Risk Profiling:**
- **IP Intelligence**: Automatic IP geolocation.
- **Behavioral Aggregation**: Aggregates session history, completion/hardlock rates, and token usage.
- **AI Risk Scoring**: Provides an on-demand AI analysis risk score.
- **RESONANCE Psych Profile**: AI-generated psychological/behavioral profile.

**Multi-Perspective Analysis Engine:**
- **Scope Governor**: Normalizes analysis requests into bounded execution plans with a cap on perspectives.
- **Perspective Selection Engine**: Dynamically selects relevant perspectives from a predefined 18-perspective pool using AI.
- **Coverage Detection & Early Stop**: Evaluates semantic novelty and coverage, stopping generation when diminishing returns are met.

**User Profile Portal:**
- Public `/profile` page for authenticated code-based users showing invite code info, remaining uses, and session history.
- Session history panel with clickable links to view past session results.
- "Request More Uses" form submitting to the existing access request system.
- "Buy Credits" section with four tier packages (Lite/Standard/Full/Verification) and PayPal integration for credit purchases that increase invite code maxUses.
- Server-side order registry binding PayPal order IDs to tiers and invite codes to prevent credit escalation attacks.
- Profile navigation link in public sidebar for authenticated users.

**Background Auto-Run with Email Notification:**
- Users can start a full protocol auto-run from the session runner page that executes server-side via `runSequentialLoop`.
- API: `POST /api/public/sessions/:id/auto-run` validates session ownership and kicks off background execution.
- API: `GET /api/public/sessions/:id/auto-run-status` returns current loop status for polling.
- Email notification via nodemailer (SMTP) sent on completion/hardlock/error if SMTP is configured (env vars: `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_PORT`, `SMTP_FROM`).
- Email service: `server/lib/email-service.ts`.
- Storage method `getEmailForSession` looks up user email from access requests or organization records.
- Frontend shows "Auto-Run All" button alongside manual phase execution, and a "Running in Background" indicator with live progress.

**Session Follow-Up for Returning Users:**
- Allows returning users to reference and condense prior completed sessions for new analyses.
- Provides an API for user session history and functionality to build follow-up context.

**Resonance Pattern Registry (RPR):**
- A cross-run predictive learning layer that extracts and matches behavioral and symbolic patterns from completed protocol runs.
- Extracts symbol stack, tone codes, archetypes, behavioral signals, and resonance scores.
- Injects historical behavioral predictions into session context for pre-run matching and emergent resonance detection.

**Evidence Credibility & Provenance Engine (ECPE):**
- Intercepts and transforms evidence into structured objects, scoring credibility across 12 dimensions.
- Gates whether evidence can influence model behavior based on credibility, reasoning weight, and memory.
- Provides prompt-injection defense.

**Admin Navigation (Consolidated):**
- Streamlined admin sidebar with consolidated hubs for Intelligence, Billing, and Requests.
- Supports hash-based tab navigation for deep-linking.

**App Resilience & Quality:**
- **React Error Boundaries**: Separate error boundaries wrap the top-level router and admin panel, catching render crashes and showing retry/go-home recovery UI.
- **Route-Level Code Splitting**: All page imports use React.lazy + Suspense for on-demand loading. Admin pages load in a separate chunk.
- **Loading Skeletons**: Dashboard, Sessions, SessionRunner, and Analytics pages show content-shaped skeleton placeholders while data loads.
- **Persistent Rate Limiting**: API key rate limits (v1-routes) and behavioral event rate limits (routes.ts) are stored in a `rate_limits` PostgreSQL table with automatic cleanup of expired entries every 5 minutes.
- **Test Suite**: Vitest integration tests covering session creation, admin auth, IP bans, settings, invite codes, audit logs, and persistent rate limiting. Run with `npx vitest run`.

**Security Architecture:**
- Uses httpOnly, secure, sameSite:strict cookies for session and admin tokens.
- Token helpers prioritize cookies then header fallbacks.
- Maintained with zero npm audit vulnerabilities.

**Email Notification Service:**
- **Certificate Generator** (`server/lib/certificate-generator.ts`): Shared utility extracting IP certificate generation logic, used by both the API endpoint and email notifications.
- **Email Service** (`server/lib/email-service.ts`): Nodemailer-based notification service that sends completion emails when sequential runs finish. Attaches the certification document as a `.txt` file for successful sessions. Requires SMTP configuration via `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and optional `SMTP_FROM` environment variables. Gracefully skips sending when SMTP is not configured.
- Resolves recipient email from access request records or organization contact email linked to the session.
- Handles all terminal statuses: completed (with certificate attachment), hardlocked/hardlocked_reviewable, knowledge_gap, and errors (without attachment).

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT
    - Anthropic Claude
    - Google Gemini
- **IP Geolocation**: ip-api.com