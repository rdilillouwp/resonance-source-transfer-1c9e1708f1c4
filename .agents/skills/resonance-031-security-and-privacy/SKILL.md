---
name: resonance-031-security-and-privacy
description: Load when modifying any security-critical code path, authentication, authorization, data handling, or privacy-relevant logic.
---

# RESONANCE Security and Privacy

## Purpose
Governs security and privacy requirements across all RESONANCE code paths.

## When To Invoke
- Modifying authentication or authorization
- Adding new data endpoints
- Changing logging behavior
- Handling user-uploaded content
- Modifying payment or webhook handling

## When Not To Invoke
- For pure UI layout changes with no data exposure
- For benchmark scripts with no production reachability

## Required Reading Before Action
- `threat_model.md` — all six threat categories
- `.agents/memory/exhaustive-audit-fixes.md` — known fixed patterns
- `.agents/memory/runtime-bug-review-critical.md` — critical security bugs (XSS, OAuth, PayPal SSRF, TOTP)

## Relevant Files To Inspect
- `server/auth-routes.ts` — authentication and OAuth
- `server/routes.ts` — primary routes
- `server/v1-routes.ts` — enterprise API
- `server/routers/verify.ts` — public verification
- `server/lib/paypal-service.ts` — PayPal webhook
- `server/lib/crypto/` — cryptographic utilities
- `server/lib/output-sanitizer.ts` — output sanitization
- `server/lib/csrf.ts` — CSRF protection

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific auth/security file being modified |
| SAFE TO MODIFY | Rate limit configurations, allowed origins list |
| READ ONLY | `server/lib/csrf.ts` (modify only when CSRF task in scope), `server/lib/crypto/` |
| REQUIRES HUMAN APPROVAL | Any change to OAuth flow; any change to TOTP handling; any new public endpoint; any change to admin authorization; any change to webhook signature verification |

## Core Invariants — Critical Security Rules

### XSS
1. All HTML-generating code must escape user-controlled content — validator names, categories, sources
2. `renderCertificateHtml` must use `escapeHtml` before every interpolation of user-derived content
3. LLM-generated content stored in DB must have HTML stripped + length cap applied

### Authentication / OAuth
4. OAuth account takeover: OAuth email-match auto-link must require explicit re-auth before linking (not just email match)
5. TOTP backup codes must be hashed (bcrypt/argon2) before storage — never store in plain text
6. Admin password fallback must throw (not use hardcoded default) when env var is missing

### Authorization / IDOR
7. Enterprise API `/v1/audit/:sessionId` must verify org ownership — any API key reading any org's session is IDOR
8. All session-returning endpoints must check server-side ownership
9. Admin-only data must never appear in non-admin responses

### Injection
10. Never use `sql.raw()` with string interpolation — use `sql\`WHERE col = ${value}\`` template literals
11. PayPal: `cert_url` header must be validated as `paypal.com` domain before use in verification body (SSRF)

### Data Safety
12. Logs must never contain raw prompts, full model outputs, PII, secrets, API keys
13. Public endpoints must return only sanitized fields
14. Uploads must be validated before processing

### Fail-Closed
15. Safety and quality gates must default to restrictive outcome on error — never fail-open
16. `survivesChallenge` must be `=== true` (not `!== false`) — null/undefined must not pass

## Downstream Consumers
- **User data safety** — every security rule protects user data from exposure
- **Admin data confidentiality** — IDOR prevention protects one org's data from other orgs
- **Session integrity** — CSRF prevention ensures session actions are user-initiated
- **Payment integrity** — cert_url validation prevents SSRF in PayPal webhook processing
- **User trust** — security failures are trust failures

## Required Search Procedure
```bash
# Scan for sql.raw injection
grep -rn "sql\.raw" server/ | head -20

# Scan for fail-open patterns
grep -rn "!== false\|catch.*true\|catch.*pass" server/lib/runtime/ | head -20

# Confirm cert_url validation
grep -n "cert_url\|paypal\.com" server/lib/paypal-service.ts | head -10

# Confirm OAuth re-auth requirement
grep -n "link.*oauth\|oauth.*link\|email.*match" server/auth-routes.ts | head -20

# Confirm escapeHtml in certificate generator
grep -n "escapeHtml" server/lib/runtime/certificate-generator.ts | head -5
```

## Implementation Rules
- Treat all client inputs as adversarial
- Check ownership server-side on every request — never trust client assertions
- Use integer math for currency
- Hash sensitive material (TOTP codes, recovery codes) before storage
- Apply output sanitizer before any public delivery

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Auth/security unit tests → all pass
Level 3 — INTEGRATION TESTS: Ownership check integration test → cross-user access blocked
Level 4 — REGRESSION TESTS: Test admin fields absent from user response; test cert_url validated; test OAuth re-auth required
Level 5 — N/A
Level 6 — N/A
Level 7 — DOCUMENTATION: Update threat_model.md if new trust boundary introduced
Level 8 — COMPLETION REPORT: Document all security-relevant changes
```

## Required Documentation Updates
- Update `threat_model.md` if a new trust boundary or attack surface is introduced

## Common Wrong Fixes

❌ **XSS via unescaped validator names in certificate HTML**
Validator names come from LLM output. They must be escaped before HTML interpolation. `validator.name` → `escapeHtml(validator.name)` in every usage.

❌ **OAuth account takeover via email-match auto-link**
If a user has an email from an OAuth provider, and another OAuth provider returns the same email, automatically linking the accounts without re-auth allows account takeover. Require explicit re-authentication before linking.

❌ **PayPal SSRF via unvalidated cert_url**
The PayPal webhook provides a `cert_url` header that is used to fetch the verification certificate. If this URL is not validated as a paypal.com domain, an attacker can point it to an internal service.

❌ **TOTP backup codes in plain text**
Backup codes are single-use secrets. Storing them in plain text means a DB read gives attackers working codes.

❌ **`!== false` instead of `=== true` for safety checks**
`null !== false` is `true`. A `survivesChallenge` check using `!== false` passes when the value is `null` or `undefined`, which means the check never ran. Use `=== true` to ensure only explicit true passes.

## Forbidden Shortcuts
- Do not skip escaping in HTML generation
- Do not use `!== false` for safety checks — use `=== true`
- Do not skip ownership checks

## Completion Checklist
- [ ] All HTML generation uses `escapeHtml`
- [ ] OAuth linking requires re-auth
- [ ] TOTP codes hashed before storage
- [ ] `cert_url` validated as paypal.com
- [ ] No `sql.raw()` with string interpolation
- [ ] All safety gates fail-closed
- [ ] Logs sanitized (no prompts, outputs, PII)

## Completion Report Requirements
Document all security-relevant changes and their before/after behavior.
