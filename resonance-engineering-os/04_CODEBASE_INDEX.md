# RESONANCE Codebase Index

Verified directory tree with one-line purpose for every top-level directory and key files. Generated from actual `ls` output — all paths verified.

---

## Top-Level Directories

| Directory | Purpose |
|-----------|---------|
| `client/` | React/Vite frontend application |
| `server/` | Express.js backend application |
| `shared/` | Types, schemas, contracts shared between frontend and backend |
| `migrations/` | Numbered PostgreSQL migration SQL files (0001–0084+) |
| `scripts/` | Operational scripts: backfills, benchmarks, audits, build tools |
| `benchmarks/` | Benchmark harness, fixtures, competitive outputs, scoring |
| `tests/` | Integration and contract test suites |
| `.local/` | Gitignored local: governance, specs, runbooks, tasks, downloads |
| `.agents/` | Agent memory and skills |
| `patent/` | Patent filing materials |
| `docs/` | Internal docs, architecture notes, forensics, runbooks, output architecture, runtime reports |
| `protocol/` | Protocol reference materials |
| `exports/` | Session export artifacts (gitignored in prod) |

---

## server/

| File / Dir | Purpose |
|------------|---------|
| `server/index.ts` | Application entry point; schema health check; startup |
| `server/routes.ts` | Primary authenticated route handlers; session lifecycle; phase dispatch |
| `server/auth-routes.ts` | Authentication: email/password, OAuth, TOTP, session management |
| `server/v1-routes.ts` | Enterprise API v1: `/v1/audit/:sessionId`, etc. |
| `server/storage.ts` | Database storage interface (IStorage) — all DB CRUD operations |
| `server/db.ts` | Drizzle ORM database connection |
| `server/api-spec.ts` | API type specifications |
| `server/vite.ts` | Vite dev server integration |
| `server/static.ts` | Static file serving |
| `server/objective-scoring.ts` | Objective session scoring logic |

### server/routers/

| File | Purpose |
|------|---------|
| `routers/analytics.ts` | Session analytics and usage data |
| `routers/benchmarks.ts` | Benchmark-related API endpoints |
| `routers/billing.ts` | PayPal billing and payment routes |
| `routers/deploy-hook.ts` | Deployment webhook handler |
| `routers/emergence.ts` | Emergence/pattern detection routes |
| `routers/evidence.ts` | Evidence submission and retrieval |
| `routers/evolution.ts` | System evolution tracking |
| `routers/explain.ts` | Explanation generation routes |
| `routers/index.ts` | Router aggregator |
| `routers/invites.ts` | Invite code management |
| `routers/memory.ts` | Adaptive memory endpoints |
| `routers/operations.ts` | Admin operational routes |
| `routers/patterns.ts` | Pattern analysis routes |
| `routers/runtime-stats.ts` | Runtime statistics |
| `routers/system-health.ts` | System health monitoring |
| `routers/verify.ts` | Public verification page data |
| `routers/webhooks.ts` | Webhook handling (PayPal IPN, etc.) |

### server/lib/

| File / Dir | Purpose |
|------------|---------|
| `lib/schema-health.ts` | Startup schema validation; `REQUIRED_TABLES`, `REQUIRED_COLUMNS` |
| `lib/output-sanitizer.ts` | Strip internal protocol markers from public output |
| `lib/certificate-generator.ts` | Generate governance certificates and proof chains |
| `lib/full-report-generator.ts` | Generate full session reports |
| `lib/email-service.ts` | Email delivery service |
| `lib/paypal-service.ts` | PayPal payment processing |
| `lib/csrf.ts` | CSRF token generation and validation |
| `lib/runtime/` | Core runtime engine (see below) |
| `lib/admin-access-control/` | Admin authorization enforcement |
| `lib/artifact-quality/` | Artifact quality assessment |
| `lib/attachment/` | File upload and document processing |
| `lib/auth/` | Authentication utilities |
| `lib/background/` | Background job management |
| `lib/benchmark/` | Benchmark utilities |
| `lib/boot/` | Startup initialization |
| `lib/calibration/` | Quality calibration |
| `lib/config/` | Configuration management |
| `lib/crypto/` | Cryptographic utilities |
| `lib/evaluation/` | Phase evaluation utilities |
| `lib/falsifiability/` | Falsifiability assessment |
| `lib/http/` | HTTP utilities |
| `lib/intelligence/` | Intelligence and routing |
| `lib/logging/` | Structured logging |
| `lib/nda/` | NDA management |

### server/lib/runtime/ (key files)

| File | Purpose |
|------|---------|
| `runtime/feature-flags.ts` | Runtime feature flags; `featureFlags` and `benchKillSwitches` objects |
| `runtime/adaptive-intelligence-guards.ts` | Adaptive intelligence governance and routing |
| `runtime/adversarial-challenge.ts` | Adversarial input detection and challenge |
| `runtime/ades-containment.ts` | ADES delivery gate |
| `runtime/certificate-generator.ts` | Runtime certificate generation |
| `runtime/audit-logger.ts` | Audit event logging |
| `runtime/concurrency-throttle.ts` | Session concurrency limiting |
| `runtime/cognitive-router.ts` | Cognitive route classification |
| `runtime/providers/openai.ts` | OpenAI provider integration |
| `runtime/providers/anthropic.ts` | Anthropic provider integration |
| `runtime/providers/gemini.ts` | Gemini provider integration |
| `runtime/providers/param-normalizer.ts` | Universal provider parameter normalization (SSOT) |
| `runtime/providers/model-defaults.ts` | Authoritative model name constants (SSOT) |
| `runtime/finalization-gate.ts` | Main finalization gate; contains `tryClaimFinalization` (flat file — no finalization/ subdirectory exists) |
| `runtime/finalization-rescue.ts` | Finalization rescue paths (flat file) |
| `runtime/terminal-outcome/persist-terminal-outcome.ts` | Immutable publication state persistence |
| `runtime/terminal-outcome/resolve-terminal-outcome.ts` | Terminal outcome resolution |

---

## shared/

| File | Purpose |
|------|---------|
| `shared/schema.ts` | Drizzle database schema definitions (source of truth for DB shape) |
| `shared/terminal-state.ts` | `TerminalState` union type; `TERMINAL_STATES` array; `TERMINAL_STATE_BANNERS` |
| `shared/terminal-outcome.ts` | Terminal outcome contracts, delivery states, publication state mappings |
| `shared/publication-contract.ts` | Publication state semantics and trust copy |
| `shared/governance-contract.ts` | Run state consistency validation |
| `shared/coherence-contract.ts` | Coherence invariant assertions |
| `shared/output-contract-gate.ts` | Output contract gate types and checks |
| `shared/artifact-contract.ts` | Artifact document contract |
| `shared/delivery-tier.ts` | Delivery tier definitions |
| `shared/sanitize-public-output.ts` | Public output sanitization rules |
| `shared/refusal-patterns.ts` | `REFUSAL_PATTERNS` array (SSOT for refusal detection) |
| `shared/public-mappings.ts` | Public state label mappings |
| `shared/route-shell-labels.ts` | Route family shell labels |
| `shared/canonical-types.ts` | Canonical shared TypeScript types |
| `shared/session-state-machine.ts` | Session status state machine |
| `shared/phase-output-schema.ts` | Phase output validation schema |
| `shared/answerability.ts` | Answerability assessment types |
| `shared/decision-recovery-contract.ts` | Decision recovery contract |
| `shared/hardlock-public-contract.ts` | Hardlock public-facing contract |
| `shared/confidence-resolution.ts` | Confidence resolution logic |
| `shared/constants.ts` | Shared constants |
| `shared/streaming-events.ts` | SSE event type definitions |
| `shared/synthesis-failure.ts` | Synthesis failure type definitions |
| `shared/models/` | Model-specific shared types |

---

## migrations/

Numbered SQL migration files. Latest confirmed: `0084_sensitive_op_challenge.sql`

Key migrations:
- `0066_session_fk_cascade.sql` — NOT YET APPLIED to live DB; adds ON DELETE CASCADE to 7 FKs
- `0076_finalization_claim.sql` — Adds `finalization_claimed_at`, `finalization_claimed_by`; required before multi-process deployment
- `0077_provenance_fields.sql` — Memory-only provenance fields persistence
- `0078_fix_fk_cascade_retry.sql` — FK cascade retry fix

---

## scripts/

| File | Purpose |
|------|---------|
| `scripts/benchmarks/competitive/` | Competitive benchmark collection and scoring |
| `scripts/benchmarks/competitive/score-track1.ts` | Track 1 fixture scorer |
| `scripts/benchmarks/competitive/score-track2.ts` | Track 2 consistency scorer |
| `scripts/benchmarks/competitive/report.ts` | Competitive benchmark report generator |
| `scripts/post-deploy-null-terminal-audit.ts` | Post-deploy publication invariant check |
| `scripts/backfill/` | Data backfill scripts |
| `scripts/audit/` | Audit scripts |
| `scripts/ci/` | CI utilities |

---

## benchmarks/

| Directory | Purpose |
|-----------|---------|
| `benchmarks/fixtures/` | Test fixture inputs for Track 1 and Track 2 |
| `benchmarks/competitive/` | Competitive run outputs and scores |
| `benchmarks/competitive/outputs/` | Collected model outputs (resonance + competitors) |
| `benchmarks/baseline/` | Baseline model outputs |

---

## tests/

Integration tests, contract tests, and golden cases.
- `vitest.config.ts` — main test config
- `vitest.integration.config.ts` — integration test config
- `vitest.golden-cases.config.ts` — golden case test config
- `vitest.unit.config.ts` — unit test config
- `vitest.contracts.config.ts` — contract test config

---

## client/src/

| Directory | Purpose |
|-----------|---------|
| `client/src/pages/` | Page-level React components |
| `client/src/pages/admin/` | Admin panel pages |
| `client/src/pages/public/` | Public-facing pages (session view, verify, share) |
| `client/src/components/` | Shared UI components |
| `client/src/components/resonance/` | RESONANCE-specific UI components |
| `client/src/components/shared/` | Shared result display components |
| `client/src/components/home/` | Home page components |
| `client/src/components/layout/` | Layout components |
| `client/src/components/artifact/` | Artifact display components |
| `client/src/lib/` | Frontend utilities and query client |
| `client/src/hooks/` | React hooks |
