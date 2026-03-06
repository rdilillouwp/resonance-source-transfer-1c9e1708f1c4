# RESONANCE Runtime Engine

## Overview
A full-stack enforcement application implementing the Urban Wolf/RESONANCE Protocol v1.1 — a 21-phase AI content analysis and output structuring system. Enforces strict phase sequencing, deterministic validators, retry logic with hardlock, and Section 0 global enforcement.

## Architecture

### Frontend
- React + TypeScript + Vite
- Wouter routing (5 pages: Dashboard, Protocols, Sessions, SessionRunner, AuditLogs)
- TanStack Query for data fetching with auto-refresh
- Shadcn/ui components with Tailwind CSS
- Dark mode professional aesthetic

### Backend
- Express.js + TypeScript
- PostgreSQL via Drizzle ORM
- OpenAI GPT-5.1 via Replit AI Integrations
- Full runtime engine in `server/lib/runtime/`

### Database
- PostgreSQL (via DATABASE_URL)
- Tables: protocols, sessions, phase_executions, audit_logs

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
- `server/lib/runtime/providers/` — OpenAI (ACTIVE), Anthropic/Gemini (STUBBED)

### Section 0 Enforcement
Section 0 is a global enforcement layer that overrides all model defaults. Applied to every phase via:
- Forbidden pattern detection (summarization, compression, protocol violations)
- Required heading validation
- Minimum completeness threshold
- Symbolic contamination detection (Phase I specific)
- Retry limit hardlock (max 3 retries per phase)

## API Routes
- GET/POST /api/protocols — Protocol management
- GET/POST /api/sessions — Session management
- POST /api/sessions/:id/execute — Execute next phase
- GET /api/sessions/:id/phases — Phase execution history
- GET /api/logs?sessionId= — Audit logs
- GET /api/system/status — System status

## AI Provider
- Primary: OpenAI GPT-5.1 via `AI_INTEGRATIONS_OPENAI_API_KEY` and `AI_INTEGRATIONS_OPENAI_BASE_URL`
- Uses `max_completion_tokens` (not `max_tokens`) for GPT-5.x
- No temperature parameter for GPT-5.x

## Key Technical Notes
- Protocol is seeded from `protocol/generated/protocol.phases.json` on first run
- Session status: "in_progress" | "completed" | "hardlocked"
- Phase execution status: "pending" | "executing" | "retrying" | "passed" | "hardlocked" | "failed"
- Hardlock is permanent — manual review required to unblock
- All validator failures with severity "hardlock" immediately terminate session
- Retry failures (severity "repass") trigger corrective instruction injection
