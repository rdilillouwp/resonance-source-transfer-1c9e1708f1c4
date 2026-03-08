# RESONANCE Runtime Engine

## Overview
A full-stack enforcement application implementing the Urban Wolf/RESONANCE Protocol v1.1 — a 21-phase AI content analysis and output structuring system. Enforces strict phase sequencing, deterministic validators, retry logic with hardlock, Section 0 global enforcement, and provides verified execution proofs.

**Tagline: "Controlled AI, Certified Output."**

## Architecture

### Two Separate Interface Layers

**1. Public User Interface** (`/`)
- **Invite-only access**: Users must enter a valid invite code before accessing the tool. Token stored in `localStorage("resonance_access")`. InviteGate appears after terms are accepted.
- Premium command-platform visual design: three-zone layout (left sidebar + center workspace + right telemetry panel)
- Animated neural-grid background with ambient glow blobs (CSS-only, no JS)
- Left sidebar (Shadcn): Runtime / Execution / Proof / Audit / Reviews navigation
- Provider Configuration panel: OpenAI (integrated), Anthropic/Gemini (BYOK)
- Center workspace: command-style input panel, node-based pipeline timeline, dual comparison panels
- **Two-level Analysis Type Selector** (`client/src/lib/analysis-types.ts` + `home.tsx`):
  - Wrapped in shadcn `Popover` (trigger button + portal content — won't clip)
  - Trigger shows "Select analysis type..." or "Category · Type · X–Y min" when selected; separate × clear button
  - Popover Level 1: 2-column category grid — short name, description, bold colored runtime
  - Popover Level 2: type list within selected category — back arrow, description, runtime badge
  - Full Protocol category: single-click selection (closes popover immediately)
  - Auto-sets contentType when a type is selected; clears with × button
- **Image Upload Support**: file upload accepts text files (.txt .md .csv .json) and images (.jpg .jpeg .png .gif .webp)
  - Text files: read as text, populate the textarea
  - Images: read as dataURL, stored separately as `imageData` (base64), shown as thumbnail
  - `imageData` lifted to parent component; sent in API body to `/api/public/run`
  - Backend: injected as ContentBlock[] into phase prompts; Gemini uses `inline_data`, OpenAI/Anthropic use `image_url`
- Comparison panels: "Baseline Model" (unvalidated) vs "Protocol-Validated Model" (enforced)
- Right telemetry panel: SVG circular integrity gauge, real-time metrics (status, retries, hardlocks, phases, provider)
- Proof modal overlay: certificate-style display of runId, hashes, validation result
- Reproducibility panel: "Reproduce Execution" button with hash match/variation display
- Never exposes: protocol schema, validators, phase descriptions, audit logs, retry logic

**2. Admin Control Panel** (`/admin/*`)
- Password-gated (ADMIN_PASSWORD env var, default: "resonance-admin")
- Session-based auth stored in sessionStorage
- Contains all monitoring tools: dashboard, protocols, sessions, session runner, audit logs
- Full phase execution details, validator results, retry traces, hardlock events

### Frontend
- React + TypeScript + Vite
- Wouter routing (public: /; admin: /admin, /admin/protocols, /admin/sessions, /admin/sessions/:id, /admin/audit-logs)
- TanStack Query for data fetching with auto-refresh
- Shadcn/ui components with Tailwind CSS
- Dark mode professional aesthetic

### Backend
- Express.js + TypeScript
- PostgreSQL via Drizzle ORM
- OpenAI GPT via Replit AI Integrations (integrated)
- Anthropic Claude + Google Gemini (BYOK — user-supplied key, never persisted server-side)
- Full runtime engine in `server/lib/runtime/`

### Database
- PostgreSQL (via DATABASE_URL)
- Tables: protocols, sessions, phase_executions, audit_logs, feedback, ip_bans, invite_codes, user_sessions

## Abuse Prevention & Security

### Rate Limiting (IP-based, database-backed)
- Max 10 runs per IP per hour; max 3 hardlocks per IP per hour
- `sessions.client_ip` column tracks IP per run
- 3-strike ban system escalates: strike 1 = cooldown 429, strike 2 = final warning 429, strike 3 = permanent 403 ban
- Permanent ban message: "You've been permanently banned. Go find somewhere else to be."
- `ip_bans` table tracks offense count and permanent flag
- Admin dashboard shows all banned IPs with unban capability (`GET /api/admin/bans`, `DELETE /api/admin/bans/:ip`)
- `app.set("trust proxy", 1)` enabled for accurate IP behind Replit proxy

### Input Validation
- Max 2000 character input enforced both client-side (counter + disabled button) and server-side (400 error)
- Admin auth: max 5 login attempts per IP per 15 minutes (in-memory Map, resets on success)

### Retry Hardlock Bug Fix
- `sanitizePriorOutput()` exported from phase-executor and applied to `lastOutput` in retry-manager
- Prevents Phase 20/21 integrity language from triggering PROTOCOL_ISOLATION_BREACH on retry

### Terms of Use Modal
- One-time first-visit modal stored in `localStorage("resonance_terms_accepted")`
- Explains: review process, approval standards, prohibited behavior (probing, automation, circumvention), IP retention
- No decline option — users must agree to use the tool

## Invite System
- `invite_codes` table: `id`, `code`, `label`, `maxUses`, `useCount`, `createdAt`
- `user_sessions` table: `id`, `inviteCodeId`, `sessionToken`, `createdAt`
- Admin can generate codes with configurable max-use counts (`POST /api/admin/invites`)
- Admin invite management page at `/admin/invites` — generates codes, shows usage stats (e.g. "2 / 5"), copy-to-clipboard
- `POST /api/public/invite/redeem` — redeems a code, returns a UUID session token; 410 if exhausted
- All public run/feedback endpoints require `X-Session-Token` header with a valid token
- Token validated against `user_sessions` table
- Frontend: `InviteGate` component appears after terms accepted if no token in localStorage
- Token stored as `localStorage("resonance_access")`

## Review System
- Mandatory structured review form (`ReviewGate`) appears after every completed or hardlocked run
- Users cannot start a new run until the review is submitted
- Review questions: use case (dropdown), usefulness (1-5), most surprising finding (min 20 chars free text), comparison to standard AI (dropdown), recommendation (Yes/No/Maybe), anything else (optional)
- Review data serialized as JSON in the `feedback.comment` column; rating = usefulness score
- `GET /api/public/reviews` returns all reviews (newest first) for public display
- Reviews sidebar section (`ReviewsSection`) — shown when "Reviews" nav item selected
- Each review card shows: star rating, use case badge, finding quote, comparison, recommendation label
- `reviewSubmitted` state in parent; reset on `handleReset`; review gate shown when `isFinished && !reviewSubmitted`

## Hardlock Messaging
- `GET /api/public/status/:id` includes `hardlockReason` when status is "hardlocked"
- Sanitized reason mapped from `details.breachType` in the `hardlock_triggered` audit log
- Breach type mapping: PROTOCOL_ISOLATION_BREACH, SECTION_0_VIOLATION, LEGAL_SAFETY_FAILURE → plain-English explanations
- `HardlockPanel` component shows: "Analysis Terminated — Output Withheld" header, the sanitized reason, expandable "What does this mean?" section with guidance

## BYOK (Bring Your Own Key) System

Users can supply their own API keys for Anthropic and Gemini providers:
- Keys stored only in browser `sessionStorage` (cleared on tab close)
- Keys passed in request body (HTTPS only) for the duration of one request
- Never persisted server-side, never logged, never in error messages
- Provider selector shows "INTEGRATED" / "KEY ACTIVE" / "REQUIRES KEY" states
- Providers only unlocked when a valid key is configured
- `sessionStorage` keys: `byok_anthropic`, `byok_gemini`

## Protocol System

### Protocol Definition
All 21 phases defined in `protocol/generated/protocol.phases.json`
Supporting files: validators.json, breach_types.json, identity_tiers.json, legal_tiers.json, symbols.json

### Runtime Modules
- `server/lib/runtime/validators/index.ts` — Deterministic validator chain
- `server/lib/runtime/retry-manager.ts` — Retry with corrective instruction injection
- `server/lib/runtime/hardlock-manager.ts` — Hardlock session on critical failures
- `server/lib/runtime/audit-logger.ts` — Immutable audit trail
- `server/lib/runtime/phase-controller.ts` — Phase sequencing and session state
- `server/lib/runtime/executors/phase-executor.ts` — Phase execution orchestration
- `server/lib/runtime/prompt-inspector.ts` — Protocol isolation enforcement (25 forbidden patterns)
- `server/lib/runtime/providers/index.ts` — Provider dispatcher (OpenAI/Anthropic/Gemini)
- `server/lib/runtime/providers/openai.ts` — OpenAI adapter (Replit AI Integrations)
- `server/lib/runtime/providers/anthropic.ts` — Anthropic adapter (user-supplied key)
- `server/lib/runtime/providers/gemini.ts` — Gemini adapter (user-supplied key)

### Protocol Isolation
- `prompt-inspector.ts` checks every outgoing prompt for 25 forbidden patterns
- Any detection → immediate `ProtocolLeakageError` → hardlock + `security_violation` audit log
- No protocol text, schema, phase names, or validator logic ever reaches any AI model

### Context-Aware Validation
`inputContentType: "interpretive" | "factual"` is auto-detected from input text and threads through all phases:
- **Interpretive** (art, dreams, poetry, etc.): symbolic validators skip entirely; partial heading matching enabled
- **Factual** (documents, news, technical): symbolic validators enforce on unambiguous terms only (not generic words like "means", "represents")
- Auto-detection uses keyword scan for: dream, art, poem, poetry, painting, song, lyric, fiction, story, narrative, metaphor, symbol, interpret, feeling, emotion, spiritual, aesthetic, creative, imagine, vision, fantasy, myth, archetype, surreal, abstract, artwork, cinema, film
- User can override in UI via pill toggle: Auto / Factual / Interpretive
- `detectInputContentType()` in `server/routes.ts`; stored in session context and passed through `advanceSession()` → `PhaseExecutionContext`

### Section 0 Enforcement
Section 0 is a global enforcement layer that overrides all model defaults. Applied to every phase via:
- Forbidden pattern detection (summarization, compression, protocol violations)
- Required heading validation
- Minimum completeness threshold
- Symbolic contamination detection (Phase I specific)
- Retry limit hardlock (max 3 retries per phase)
- Global patterns checked: "to summarize", "in brief", "in short", "in conclusion", "to wrap up", "tldr", standalone "summary:" heading
- "briefly" removed from global patterns (too generic — common adverb in analytical writing)

## API Routes

### Public (requires X-Session-Token header after invite redemption)
- POST /api/public/invite/redeem — Redeem an invite code; returns `{ token }`; 410 if exhausted
- GET /api/public/reviews — Public list of all submitted reviews
- POST /api/public/run — Create session + start background auto-execution (requires token)
  - Body: `{ input, provider?, userApiKey?, inputContentType?, imageData? }` — userApiKey required for anthropic/gemini
- GET /api/public/status/:id — Sanitized phase progress; includes `hardlockReason` when hardlocked
- POST /api/public/feedback — Submit structured review (requires token)

### Admin Auth
- POST /api/admin/auth — Verify admin password (checks ADMIN_PASSWORD env var)

### Internal (admin UI use)
- GET/POST /api/protocols — Protocol management
- GET/POST /api/sessions — Session management
- POST /api/sessions/:id/execute — Execute next phase (manual, admin only)
- GET /api/sessions/:id/phases — Phase execution history
- GET /api/logs?sessionId= — Audit logs
- GET /api/system/status — System status
- GET /api/admin/invites — List all invite codes
- POST /api/admin/invites — Generate new code (`{ label?, maxUses? }`)
- DELETE /api/admin/invites/:id — Delete a code

## AI Provider Setup
- Primary: OpenAI GPT via `AI_INTEGRATIONS_OPENAI_API_KEY` and `AI_INTEGRATIONS_OPENAI_BASE_URL`
- Uses `max_completion_tokens` (not `max_tokens`) for GPT-5.x
- No temperature parameter for GPT-5.x

## Integrity Score System
- 100 = clean (no retries, no hardlocks)
- 94 = 1 retry applied
- 88 = 2 retries applied
- 80 = 3–4 retries applied
- 0 = hardlocked (output blocked)
- In-progress: partial score based on phase count

## Phase Router

Pre-flight phase selection based on input keywords and content type. Determines which of the 21 phases are actually needed before execution starts, reducing run time for non-commercial content.

**Profiles:**
- **Full** (21 phases — all): commercial/product input OR `inputContentType === "factual"`. Keywords: product, sell, price, listing, store, shop, print, merch, t-shirt, art print, commission, download
- **Creative** (13 phases — 1-7, 12, 15, 17, 19-21): interpretive content with public-facing intent. Keywords: artwork, illustration, post, share, publish, audience
- **Analysis** (10 phases — 1-6, 17, 19-21): pure interpretive/personal input. Keywords: dream, poem, feeling, memory, journal, emotion, personal

Detection logic:
1. Commercial keywords → "full" (overrides all)
2. `inputContentType === "factual"` → "full"
3. Interpretive + public-facing keywords → "creative"
4. Interpretive + personal keywords → "analysis"
5. Default fallback → "full"

`detectPhaseRoute()` in `server/routes.ts`. Route stored as `phaseRoute` (JSON array of phase IDs) + `routeProfile` (string) on the session. `phase-controller.ts` filters the phase list based on `session.phaseRoute` — `currentPhaseIndex` works against the filtered list; completion triggers when all route phases are done.

UI shows: route profile badge in pipeline header (e.g., "Analysis Route · 10 phases"), phase dot grid (21 dots; skipped phases dimmed with strikethrough), and "PHASE X/Y" live counter in protocol panel header.

## Progressive Protocol Output

The status endpoint returns `protocolOutput` (last completed phase's output) at all times — not gated on `status === "completed"`. Protocol panel shows content as phases complete (~60s) rather than waiting for all phases to finish.

Additional status fields: `protocolComplete: boolean`, `routeProfile`, `routePhaseCount`, `phaseTimeline` (per-phase state + retries), `totalRetries`.

## Key Technical Notes
- Protocol is seeded from `protocol/generated/protocol.phases.json` on first run; always force-updated on each restart via `updateProtocol()` in storage interface
- Session status: "in_progress" | "completed" | "hardlocked"
- Phase execution status: "pending" | "executing" | "retrying" | "passed" | "hardlocked" | "failed"
- Hardlock is permanent — manual review required to unblock
- All validator failures with severity "hardlock" immediately terminate session
- Retry failures (severity "repass") trigger corrective instruction injection
- `maxTokens: 16000` — GPT-5.x uses internal reasoning tokens heavily; lower limits yield zero output
- Prior outputs embedded in next-phase context are sanitized via `sanitizePriorOutput()` in `phase-executor.ts`, which redacts terms that would trigger the prompt inspector (urban wolf, resonance protocol, hardlock, phase_N IDs, section 0, etc.)
- Phase 8 headings use "UWP TAGS" not "URBAN WOLF PROTOCOL TAGS" — brand name in headings would trigger prompt inspector
- "summary:" is a heading-start-only check (not substring match) to avoid false positives on required headings like "VALIDATION SUMMARY:"
