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
- **Abuse Prevention**: Implements mandatory terms of use, IP-based rate limiting with a 3-strike ban system, and client/server-side input validation.
- **Review System**: Enforces mandatory structured feedback after each run.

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

### Output Bundle System
- Stores structured JSON bundles for completed sessions in `output_bundles` table, assembled after Phase 21.

### Returning User Flow
- Allows users to view previous results in read-only mode using their invite code.

### Admin Features
- Includes named log sessions, API usage tracking, configurable API pricing, enhanced runtime testing tools, orphan session recovery, symbol intelligence page, and detailed audit logging for admin actions.
- **Public UI Additions**: Features for generating symbolic visuals, creating IP protection documents, an enhanced DiffPanel for vocabulary analysis, BYOK guidance, persistence of standard AI baseline output, user-initiated run stopping, live activity tickers, and clickable phase dots for status and description.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (via Replit AI Integrations)
    - Anthropic Claude (BYOK)
    - Google Gemini (BYOK)