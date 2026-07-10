# Threat Model

## Project Overview

RESONANCE Runtime Engine is a public internet-reachable full-stack application for multi-phase AI reasoning and execution, with evidence generation and certificate/report delivery as its assurance layer. The production stack is a React/Vite frontend with an Express/TypeScript backend in `server/` and PostgreSQL via Drizzle. Users can create sessions, upload content, receive analysis artifacts, manage accounts with email/password or OAuth plus optional TOTP 2FA, and view public verification pages; admins have separate operational and audit surfaces.

Production deployment assumptions for this scan:
- The deployed app is publicly reachable at `https://urbanwolfprotocol.com`.
- `NODE_ENV=production` in production.
- Replit terminates TLS for browser-to-server traffic.
- Only production-reachable application code is in scope; scripts, benchmarks, mockups, and local-only tooling are out of scope unless they are wired into the Express app.

## Assets

- **User accounts and auth state** — account emails, password hashes, auth-session tokens, `resonance_session` tokens, OAuth linkage state, TOTP secrets, and recovery codes. Compromise enables account takeover and unauthorized access to user sessions.
- **User-submitted content and generated artifacts** — uploaded documents/images, prompts, synthesized outputs, reports, proof bundles, certificates, audit traces, and session metadata. These may contain confidential personal or business information.
- **Administrative and audit data** — admin-only session detail views, full exports, NDA acceptance exports, cost dashboards, behavioral/risk signals, and internal phase/audit traces. Exposure leaks sensitive internal methodology and private customer data.
- **Application secrets and signing material** — database credentials, provider API keys, HMAC secrets, PayPal webhook configuration, TOTP encryption key, and any server-side integration credentials.
- **Billing / entitlement state** — invite-code balances, account credit balances, subscription and entitlement state, and provider-side billing event handling.

## Trust Boundaries

- **Browser ↔ Express API** — all client inputs, cookies, uploads, and session identifiers cross from an untrusted client into the backend.
- **Public ↔ authenticated ↔ admin surfaces** — the app exposes public verification/share endpoints, user-authenticated session/report endpoints, and admin-only operational endpoints. Server-side separation is mandatory.
- **Express API ↔ PostgreSQL** — route handlers and storage methods can read or mutate all persisted user and administrative data.
- **Express API ↔ external providers** — the backend communicates with AI providers, OAuth providers, email infrastructure, PayPal, and IP geolocation services.
- **Runtime ↔ logs / exports / certificates** — sensitive runtime data is transformed into logs, downloadable artifacts, and public/private reports. Sanitization and least disclosure are required at this boundary.
- **Production ↔ dev-only tooling** — scripts, benchmarks, and QA helpers exist in the repository but should be ignored unless production reachability is demonstrated.

## Scan Anchors

- **Primary production entry points**: `server/index.ts`, `server/routes.ts`, `server/auth-routes.ts`, `server/routers/verify.ts`, `server/v1-routes.ts`.
- **Highest-risk code areas**: auth/session handling, public share/verify/report/certificate delivery, upload/document processing, admin export/audit routes, payment/webhook integrations, and any code that logs or serializes full session artifacts.
- **Surface split**: public endpoints under `/api/public` and `/verify`; authenticated user routes under `/api/auth`, `/api/sessions`, and owned session/report routes; admin routes under `/api/admin`.
- **Usually out of scope unless proven reachable**: `scripts/`, benchmarks, local QA harnesses, mockup/dev assets, and repository-only documents.

## Threat Categories

### Spoofing

Attackers may attempt to impersonate users, admins, OAuth identities, or trusted integrations. The system must require unpredictable server-issued session tokens, validate auth state on every protected route, verify OAuth callback state, and enforce admin authorization exclusively on the server. Webhooks and proof objects must be cryptographically verified before trust is granted.

### Tampering

Users can submit prompts, uploads, evaluation forms, invite codes, and other mutable inputs. The backend must treat all client input as untrusted, enforce server-side authorization and business rules, validate uploads and metadata, and prevent unauthorized modification of session state, artifacts, billing state, or audit records.

### Information Disclosure

This application handles especially sensitive data: prompts, uploaded documents, generated analyses, audit logs, proof artifacts, TOTP material, and account/session tokens. Public-share and verification endpoints must only expose deliberately sanitized fields; authenticated routes must be ownership-checked server-side; admin exports must remain admin-only; secrets, bearer tokens, recovery material, internal phase outputs, and private user content must never leak through logs, errors, certificates, or public reports.

### Denial of Service

Public endpoints can trigger uploads, verification lookups, analysis initiation, and report generation. The system must rate-limit unauthenticated and authentication-adjacent endpoints, constrain upload sizes and expensive operations, and apply timeouts to external calls so attackers cannot cheaply exhaust compute or worker capacity.

### Elevation of Privilege

The sharpest escalation risks are broken ownership checks on session/report/certificate/export routes, misuse of session tokens, unsafe promotion from public to admin capabilities, and injection flaws in database or artifact-generation paths. Every route returning session, audit, billing, or certificate data must enforce the correct owner/public/admin gate on the server, and all database access must remain parameterized.

### Repudiation

Because the product markets auditable and certified output, the integrity of execution records matters. Sensitive state changes, credential changes, billing events, and certificate/proof issuance must be attributable to the acting identity and timestamped in tamper-resistant storage; logs must support investigation without themselves becoming a data-exposure channel.
