# RESONANCE Architecture Handbook

Full system architecture, layer diagram, data flows, and trust boundaries. Draws from `.local/specs/architecture-reference.md` and `threat_model.md`.

---

## Stack

### Frontend
- **Framework:** React 18 + TypeScript
- **Build:** Vite
- **Routing:** Wouter
- **Data fetching:** TanStack Query v5
- **UI components:** Shadcn/ui + Tailwind CSS
- **Entry:** `client/src/main.tsx`, `client/src/App.tsx`
- **Pages:** `client/src/pages/`
- **Components:** `client/src/components/`

### Backend
- **Runtime:** Node.js + Express.js + TypeScript
- **ORM:** Drizzle ORM
- **Database:** PostgreSQL
- **Entry:** `server/index.ts`
- **Primary routes:** `server/routes.ts`, `server/auth-routes.ts`, `server/v1-routes.ts`
- **Router modules:** `server/routers/` (analytics, benchmarks, billing, evidence, invites, operations, verify, webhooks, etc.)
- **Library:** `server/lib/` (runtime, auth, certificate-generator, email, logging, nda, etc.)

### Shared
- **Location:** `shared/`
- **Contains:** Types, schemas, contracts, sanitizers, state machines, publication contracts, terminal-state definitions

---

## Layer Architecture

```
┌─────────────────────────────────────────────────────┐
│                   BROWSER                           │
│  React + Vite + TanStack Query + Wouter + Shadcn    │
└─────────────────────┬───────────────────────────────┘
                      │ HTTPS (TLS terminated by Replit)
┌─────────────────────▼───────────────────────────────┐
│               EXPRESS API (server/)                  │
│  routes.ts  auth-routes.ts  v1-routes.ts             │
│  server/routers/ (verify, billing, evidence, etc.)   │
└────────────┬───────────────────────────┬─────────────┘
             │                           │
┌────────────▼────────────┐  ┌──────────▼──────────────┐
│  RUNTIME ENGINE          │  │  EXTERNAL PROVIDERS       │
│  server/lib/runtime/    │  │  OpenAI / Anthropic /     │
│  - Phase Engine          │  │  Gemini / PayPal /        │
│  - Synthesis             │  │  OAuth / Email / IP geo   │
│  - Finalization          │  └──────────────────────────┘
│  - Terminal Outcome      │
│  - Adversarial Firewall  │
│  - Certificate Generator │
└────────────┬────────────┘
             │
┌────────────▼────────────┐
│  POSTGRESQL (Drizzle)   │
│  shared/schema.ts        │
│  migrations/            │
└─────────────────────────┘
```

---

## Runtime Engine File Structure

The runtime engine lives in `server/lib/runtime/`. Most files are flat at that root. The following **subdirectories** exist and must be referenced by their correct paths — no other subdirectory exists inside `server/lib/runtime/` unless it appears in this map.

### `server/lib/runtime/terminal-outcome/` (8 files)
Owns terminal state persistence and resolution:
- `persist-terminal-outcome.ts` — writes final publication state and provenance fields
- `resolve-terminal-outcome.ts` — resolves the terminal outcome from gate outputs
- `finalization-watchdog.ts` — monitors stuck sessions; does NOT sweep `finalizing` status
- `publication-tuple-integrity.ts` — validates publication state tuple integrity
- `index.ts` — module barrel
- `feature-flag.ts` — terminal-outcome-specific feature flag logic
- `legacy-fallback.ts` — backward-compatible fallback for pre-migration sessions
- `view-projector.ts` — projects terminal outcome for API responses

### `server/lib/runtime/ecpe/` (1 file)
Evidence Credibility Pipeline Engine:
- `pipeline-hook.ts` — ECPE hook that runs credibility evaluation against phase outputs; exceptions must surface to `adaptiveIntelligence` via `ecpePipelineError` flag

### `server/lib/runtime/output/` (2 files)
Post-synthesis output enforcement:
- `output-integrity-gate.ts` — validates output integrity before delivery
- `advisory-vocabulary.ts` — enforces advisory-state vocabulary constraints

### `server/lib/runtime/providers/` (7 files)
AI provider abstraction layer:
- `model-defaults.ts` — **SSOT for all model name strings** (`OPENAI_DEFAULT_MODEL`, `OPENAI_MINI_MODEL`); never use bare string literals
- `param-normalizer.ts` — single choke-point for per-model parameter adaptation (normalizes `max_tokens` → `max_completion_tokens` for gpt-5-mini, etc.)
- `openai.ts` — OpenAI provider; includes model adoption waterfall (`OPENAI_MODEL_PRIORITY`, `listOpenAIModels`, `probeOpenAISingleModel`)
- `anthropic.ts` — Anthropic provider; emergency/BYOK-only failover
- `gemini.ts` — Gemini provider
- `index.ts` — provider barrel
- `keepalive-transport.ts` — HTTP keepalive transport for provider connections

### Flat files at `server/lib/runtime/` root
The main gate and rescue files are **flat files** (not in subdirectories):
- `finalization-gate.ts` — main finalization gate; `tryClaimFinalization` lives here
- `finalization-rescue.ts` — finalization rescue paths
- `final-answer-synthesizer.ts` — synthesis pipeline entry point; field is `originalUserInput` not `userInput`
- `final-answer-resolver.ts` — synthesis candidate selector and repair
- `final-language-sharpening.ts` — `resolveRouteFamily()` lives here; must be updated for every new route family
- `personal-advisory-quality-gate.ts` — PAR quality gate; listicle detection runs before canonical shell fast-pass

> **There is no `server/lib/runtime/finalization/` subdirectory.** Any skill or document referencing that path is wrong. The correct paths are `finalization-gate.ts` and `finalization-rescue.ts` at the runtime root.

---

## Data Flow: Session Lifecycle

```
1. Client: POST /api/public/run
   → Session created in DB (status: pending)
   → Returns sessionId immediately
   → Session runs async in background

2. Phase Engine: Dispatches phases 1–N
   → Each phase: LLM call → validation → phase_passed/phase_failed
   → Phase results cached (MAX_ENTRIES_PER_SESSION=50, TTL=4h)
   → Phase reuse cache via LRU eviction

3. Adversarial Firewall: Runs at phase boundaries
   → detectAdversarialContent: prompt injection, false authority
   → checkHasFalseAuthority: canonical false_authority gate
   → High-severity input blocks certification at finalization gate

4. Synthesis: Transforms phase outputs
   → synthesizeFinalAnswer (server/lib/runtime/)
   → PAR Quality Gate for personal_advisory_reflection route
   → Final Language Sharpening (resolveRouteFamily must be updated for new route families)
   → Rescue path: triggered on synthesis failure (bypasses some sharpening — known gap)

5. Finalization Gate: Computes publication state
   → tryClaimFinalization: atomic UPDATE (prevents double-finalization)
   → extractTrustInputsFromAI: reads trust signals
   → computeFinalizationGate: determines certified/advisory/withheld
   → Adversarial firewall check at gate

6. Terminal Outcome Persistence:
   → persistTerminalOutcome writes publication_state, terminal_assessment
   → Immutable once written
   → grounded_certified: post-finalization promotion via storage.updateSessionWebGrounding

7. Certificate Generator: Produces proof chain
   → HTML certificate with phase hashes
   → PDF export

8. Public Delivery:
   → Output sanitizer strips internal markers
   → /api/public/session/:id returns sanitized result
   → /verify/:id public verification page
```

---

## Trust Boundaries

### Browser ↔ Express API
All client inputs, cookies, uploads, and session identifiers cross from untrusted client into backend. Every input is treated as adversarial.

Key rules:
- Session ownership checked server-side on every request
- Admin status checked server-side, never client-asserted
- CSRF protection on state-mutating endpoints
- Rate limiting on unauthenticated/auth-adjacent endpoints

### Public ↔ Authenticated ↔ Admin surfaces
- **Public:** `/api/public/`, `/verify/` — sanitized output only, no internal detail
- **Authenticated user:** `/api/auth/`, `/api/sessions/`, owned session/report routes — ownership-checked
- **Admin:** `/api/admin/` — admin guard enforced; full internal detail exposed

### Express API ↔ PostgreSQL
All database access via Drizzle parameterized queries. Never use `sql.raw()` with string interpolation — use `sql\`WHERE col = ${value}\`` template literals.

### Express API ↔ External Providers
- AI providers: OpenAI (primary), Anthropic (emergency/BYOK only), Gemini
- OAuth: provider state verification required before link
- PayPal: `cert_url` must be validated as `paypal.com` domain before use
- Email: timeout-wrapped; SMTP failure is non-fatal

### Runtime ↔ Logs/Exports/Certificates
- Logs must never contain raw prompts, full outputs, or PII
- Certificates must never expose internal phase names; use generic "Step N" labels
- Admin exports may expose internal detail; non-admin exports must not

---

## Major Subsystems — Known Architectural Risks

### Final Answer Synthesis Engine
- Large file with deep call chains
- Repair logic spread across branches
- Risk of template residue in output
- Risk of fabricated content if adversarial input not grounded
- Rescue path does not run through full sharpening stack (known gap)

### Personal Advisory Quality Gate (PAR)
- Deterministic fallback can create boilerplate
- Structural compliance can overpower specificity
- Listicle detection must run before canonical shell fast-pass
- Binary career decisions require directional recommendation
- PAR grief sessions require settlement barrier before `collectPhasePassedCandidates`

### Final Language Sharpening
- `resolveRouteFamily()` must be updated for every new route family
- Missing route family silently falls through to "general" with all quality enforcement disabled

### Finalization Gate
- Trust extraction fail-open historically caused false certifications (now fixed)
- Stale reads before finalization claim
- `extractTrustInputsFromAI` and `computeFinalizationGate` are separate functions — variables declared in one are not in scope of the other
- `session.userInput` requires `Record<string,unknown>` cast (runtime-enriched field not in TS type)

### Adversarial Firewall
- `detectAdversarialContent` is overloaded — it drives 5 downstream behaviors
- `validation_demand` must NOT be added to `detectAdversarialContent`; use `_classifyAdversarialCategories` unconditionally
- Pattern 11 in `REFUSAL_PATTERNS` must be scoped to cop-out verbs only
- `adversarialFirewallEnabled` is now ON by default (previously OFF)

### Phase Reuse Cache
- `MAX_ENTRIES_PER_SESSION=50` per-session cap
- `CACHE_ENTRY_TTL_MS=4h` TTL rejects stale entries on read
- `clearSessionCache()` only called in `finalizeSession` — hardlocked/failed sessions leak memory

### Terminal Outcome Persistence
- Six memory-only provenance fields: `synthesisRoute`, `recommendationDirection`, `recommendationStrength`, `recommendationPosition`, `advisoryRecoveryTriggered`, `publicationRecoveryTriggered`
- These fields are RECOLLECTION_REQUIRED and permanently lost post-session if not persisted in `persist-terminal-outcome.ts`

---

## Protected Boundaries

Do not casually cross these boundaries:

| Boundary | Why |
|----------|-----|
| Runtime engine vs benchmark scripts | Benchmark scripts must not affect runtime behavior |
| Public output vs internal protocol output | Users must never see internal protocol machinery |
| Synthesis vs finalization | Synthesis produces candidates; finalization gates them |
| Recovery vs quality gate | Recovery produces content; gate validates it |
| UI copy vs backend publication semantics | Copy is display-only; semantics are enforced server-side |
| Migration/backfill scripts vs runtime code | Production data ops are operator-only |

---

## Deployment Architecture

- Production URL: `https://urbanwolfprotocol.com`
- TLS: terminated by Replit
- `NODE_ENV=production` in production
- Single-process mode required until migration 0076 confirmed applied (cross-process finalization guard depends on it)
- Post-deploy: always run `npx tsx scripts/post-deploy-null-terminal-audit.ts` to verify no null publication_state on terminal sessions
