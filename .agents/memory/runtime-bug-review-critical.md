---
name: Full runtime bug review — critical findings
description: Key bugs found across 7 rounds of 84 parallel behavioral explores of the full RESONANCE runtime
---

## Critical Security Bugs (fix first)

**XSS — decision-certificate-generator.ts `renderCertificateHtml`**: validator names and `c.category`/`c.source` embedded raw into HTML. Escaping via `escapeHtml` required before every interpolation.

**OAuth account takeover — auth-routes.ts OAuth callbacks**: email-match auto-links OAuth identity and logs in without requiring existing account's password or TOTP. Must require explicit re-auth before linking.

**Enterprise API IDOR — v1-routes.ts `/v1/audit/:sessionId`**: no org ownership check. Any API key reads any org's session.

**PayPal SSRF — paypal-service.ts**: `cert_url` header passed unvalidated into PayPal verification body. Validate domain is `paypal.com` before use.

**Hardcoded admin password fallback — scripts/showcase-production-run.ts line 22**: hardcoded default password used when env var missing — must throw instead.

**TOTP backup codes in plain text — accounts.recovery_codes JSONB**: must be hashed (bcrypt/argon2) before storage.

## Critical Correctness Bugs

**Rescue path bypasses sharpening**: RESCUE_PATH_PROMOTED emits output without passing through `applySynthesisCorrectionLayer` or `runFinalLanguageSharpening`. Protocol leak detection and adversarial pass are skipped.

**ECPE errors mark phase passed**: ECPE exception → catch → continue → `phase_passed`. Evidence integrity silently skipped.

**Phase marked passed with null output**: no assertion that `result.output !== null` before emitting `phase_passed`.

**Four-layer contract bypassed on rescue**: rescue path writes publication state directly without going through Master Coherence Contract resolver.

**Phase reuse cache memory leak**: `clearSessionCache()` only called in `finalizeSession`. Hardlocked/failed/interrupted sessions never reach it. Permanent memory growth with no TTL or LRU.

**Session permanently stuck in finalizing after crash**: in-memory dedup guard cleared on restart but DB status stays `finalizing`. Watchdog doesn't sweep `finalizing` status.

## Quality/Routing Bugs

**FORCE_LOW word count only**: ≤12 words starting with "What is" gets 8-call budget regardless of complexity.

**FORCE_HIGH keyword context-blind**: fires on decision-domain keywords even in creative/content-object sessions.

**WHY enforcer rewrites verified certainty to uncertainty**: unverified-assertion detector doesn't check whether the statement is evidence-backed.

**Protocol leak filter gaps**: `BANNED_INTERNAL_TOKENS` missing route family names, internal status codes, and layer names present in `route-shell-labels.ts`.

**Phase IDs on public /verify endpoint**: `phase_1`–`phase_24` and `psych_1`–`psych_10` visible publicly. Must be replaced with generic "Step N" labels.

**`diagnostic_software_architecture` no dedicated synthesis builder**: falls through to generic builder.

## How to apply
When implementing fixes, check rescue path and ECPE path first (highest blast radius). Security fixes (XSS, OAuth, SSRF) MUST be treated as P0 — they are never deferred. Memory leak fix (phase-reuse-cache) prevents server degradation over time.
