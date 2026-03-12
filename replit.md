# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application implementing the Urban Wolf/RESONANCE Protocol v1.1. This 21-phase AI content analysis and output structuring system ensures "Controlled AI, Certified Output" through strict phase sequencing, deterministic validation, robust retry logic, global enforcement of Section 0, and verifiable execution proofs for reproducible AI content generation. It aims to deliver integrated and reliable AI-generated content.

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
- **UI/UX**: Dark mode aesthetic with an invite-only access model for public users. Includes analysis type selector, image upload, comparison panels, telemetry panel, proof modal, and reproducibility panel.
- **Visuals**: Features a "Wolf Identity Palette" with a base background of `#060a0f`, burnished gold accents, and amber ember for active states. It includes a wolf mask emblem, Orbitron font headers, and custom CSS utilities for a premium, command-platform feel.
- **Abuse Prevention**: Mandatory terms of use, IP-based rate limiting (3-strike ban), client/server-side input validation.
- **Review System**: Mandatory structured feedback after each run (skipped for admin).

### Backend
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, validators, retry logic, hardlock management, audit logging, and AI provider dispatchers.
- **Protocol System**: 21-phase protocol with validators and breach types. Features `prompt-inspector.ts` for AI model input sanitization, context-aware validation based on `inputContentType`, and global Section 0 enforcement for forbidden patterns.
- **API Routes**: Public and admin endpoints for various functionalities.
- **Integrity Score System**: Calculates a score based on retries and hardlocks.
- **Phase Router**: Dynamically selects a subset of phases.
- **Progressive Output**: Real-time updates of the last completed phase's output.
- **Security**: Redacts sensitive terms from context passed between phases.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors with a dedicated database schema and admin interface.
- **Execution Integrity**: Phases are split into "core" (1-16) and "packaging" (17-21). Packaging phases are blocked if any core phase fails. Strict sequential dependencies ensure all prior phases pass before execution. `phase_completion_signal` audit logs capture detailed status for each phase.

### CircularProtocolEngine
- A UI component located at `client/src/components/CircularProtocolEngine.tsx` with a 3-ring concentric mechanical design, distinct metal color palette, and discrete snap/click phase transitions. It features a wolf sigil within a mechanical iris.

### Output Bundle System
- Stores structured JSON bundles of completed sessions in the `output_bundles` table, assembled after the final route phase.

### Comparative Analysis
- Generates algorithmic bullet-point insights from word-diff analysis and AI-powered deeper analysis via GPT-5.1.

### User Intelligence & Risk Profiling
- **IP Intelligence**: Automatic IP geolocation lookup via ip-api.com.
- **Behavioral Aggregation**: Aggregates session history, completion/hardlock rates, and token usage per invite-code or IP.
- **AI Risk Scoring**: On-demand AI analysis (GPT) provides a 0-100 risk score with category breakdowns.
- **RESONANCE Psych Profile**: AI-generated psychological/behavioral profile.
- All intelligence data stored in `ip_intelligence` and `user_profiles` tables.

### Admin Features
- Includes named log sessions, API usage tracking, configurable API pricing, enhanced runtime testing tools, orphan session recovery, symbol intelligence, and detailed audit logging. Features a comprehensive dashboard with system health, stat cards, active sessions, and an audit log feed. Custom invite code generation.

### Security Architecture
- **httpOnly cookies**: Session and admin tokens are set as httpOnly, secure, sameSite:strict cookies.
- **Cookie parser**: `cookie-parser` middleware.
- **Token helpers**: Read tokens from cookies first, then header fallback.
- **Vulnerability Management**: 0 npm audit vulnerabilities through patching dependencies.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (primary via Replit AI Integrations; user direct key as fallback)
    - Anthropic Claude (BYOK)
    - Google Gemini (BYOK)