---
name: resonance-015-api-contracts
description: Load when modifying API endpoints, request/response shapes, public API contracts, or the v1 enterprise API.
---

# RESONANCE API Contracts

## Purpose
Governs all changes to API endpoints, request/response shapes, and public-facing API contracts.

## When To Invoke
- Adding or modifying API endpoints
- Changing request or response schemas
- Modifying public API DTOs
- Changing v1 enterprise API behavior

## When Not To Invoke
- For backend-only logic changes with no API surface change
- For pure DB query changes with no endpoint impact

## Required Reading Before Action
- `threat_model.md` — trust boundaries and IDOR risks
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article IV (interface contracts)
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/routes.ts` — primary API routes
- `server/auth-routes.ts` — auth API
- `server/v1-routes.ts` — enterprise API v1
- `server/api-spec.ts` — API type specifications
- `server/routers/` — router modules

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific route file containing the endpoint being changed |
| SAFE TO MODIFY | New route handlers, Zod validation schemas |
| READ ONLY | `server/api-spec.ts` (update when endpoints change, but this is a coordination file) |
| REQUIRES HUMAN APPROVAL | Any breaking change to v1 enterprise API; any new endpoint that returns session data without ownership check; any change to authentication flow |

## Core Invariants
1. Enterprise API `/v1/audit/:sessionId` must verify org ownership — IDOR if any API key reads any org's session
2. All state-mutating endpoints require CSRF protection
3. Public endpoints (`/api/public/`) return only sanitized fields
4. Admin-only data must never appear in non-admin endpoint responses
5. Session ownership checked server-side on every authenticated route
6. Rate limiting required on unauthenticated and auth-adjacent endpoints

## Downstream Consumers
- **Frontend TanStack Query caches** — response shapes are cached by query key; shape change breaks cache
- **v1 enterprise API consumers** — breaking shape change is a contract violation
- **Client TypeScript types** — imported from `server/api-spec.ts`; type changes require client updates
- **Documentation** — public API docs depend on stable endpoint shapes
- **Mobile / third-party integrations** — may depend on specific response field presence
- **Benchmark collection** — benchmark runner calls API endpoints to create sessions

## Required Search Procedure
```bash
# Confirm ownership check on any new session-returning endpoint
grep -n "ownership\|userId\|sessionOwner\|checkOwnership" server/routes.ts | head -20

# Confirm CSRF protection on state-mutating endpoints
grep -n "csrf\|CSRF\|csrfToken" server/routes.ts | head -20

# Confirm admin check on admin-only data
grep -n "isAdmin\|adminOnly\|requireAdmin" server/routes.ts | head -20

# Confirm sanitization on public endpoints
grep -n "sanitize\|publicOutput\|stripped" server/routes.ts | head -20
```

## Implementation Rules
- Every new endpoint returning session data must verify ownership server-side
- Admin-only fields must never appear in non-admin response paths
- New public endpoints must go through output sanitizer
- Validate request body with Zod before storage operations

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Route handler unit tests → all pass
Level 3 — INTEGRATION TESTS: Full endpoint integration test with ownership verification
Level 4 — REGRESSION TESTS: Test session A not accessible by user B; test admin fields absent from user response
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Note if benchmark collection endpoint changed
Level 7 — DOCUMENTATION: Update server/api-spec.ts with new endpoint types
Level 8 — COMPLETION REPORT: Document any breaking API changes in Interface Contract Review
```

## Required Documentation Updates
- Update `server/api-spec.ts` with new endpoint types
- Document any breaking API changes in completion report Interface Contract Review

## Common Wrong Fixes

❌ **Skipping the ownership check because the session ID is hard to guess**
Security through obscurity is not security. Session IDs are UUIDs and are hard to guess, but IDOR vulnerabilities are not about guessing — they are about authenticated users accessing other users' data.

❌ **Adding admin-only fields to a shared response shape "for convenience"**
The moment an admin field appears in a non-admin endpoint, it becomes a data exposure vulnerability. Create separate admin vs. user response shapes.

❌ **Missing CSRF protection on a new state-mutating endpoint**
Every POST/PUT/PATCH/DELETE endpoint must have CSRF protection. A new endpoint that creates or modifies data without CSRF is a CSRF vulnerability.

❌ **Returning unsanitized synthesis output from a public endpoint**
Public endpoints must run through the output sanitizer. Synthesis output may contain internal protocol markers that must be stripped before public delivery.

❌ **Not validating the request body with Zod before storage**
Unvalidated input can contain unexpected types, missing fields, or injection vectors. Always validate with the appropriate Zod schema before calling storage.

## Forbidden Shortcuts
- Do not skip ownership checks on session-returning endpoints
- Do not bypass output sanitizer for public endpoints

## Completion Checklist
- [ ] Ownership check on all session-returning endpoints
- [ ] CSRF protection on state-mutating endpoints
- [ ] Output sanitizer on public endpoints
- [ ] Request body validated with Zod
- [ ] No admin-only fields in non-admin responses

## Completion Report Requirements
Document any new endpoints, their auth level, and what sanitization they apply.
