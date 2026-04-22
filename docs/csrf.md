# CSRF & request integrity

## How it works

We use a **double-submit cookie** synchronizer-token pattern, implemented in
`server/lib/csrf.ts` and wired in once from `server/index.ts`.

1. On the first response from any route the server sets a non-`HttpOnly`
   `resonance_csrf` cookie (`SameSite=Lax`, `Secure` in production) holding a
   32-byte hex token.
2. The SPA fetch helpers (`apiRequest` and `adminFetch` in
   `client/src/lib/queryClient.ts`) read that cookie and echo the value back
   on every state-changing request via the `x-csrf-token` header.
3. The middleware rejects any state-changing `/api/*` request whose header is
   missing, malformed, or does not match the cookie (timing-safe compare).
4. As defense-in-depth, the middleware also enforces a same-origin check on
   any `Origin` / `Referer` header and, on `/api/admin/*` routes, requires at
   least one of those headers to be present and same-origin.

State-changing means anything other than `GET` / `HEAD` / `OPTIONS`.

## Exempt paths

The following are exempt from CSRF (declared in `CSRF_EXEMPT_PREFIXES`):

| Prefix                       | Why                                                         |
| ---------------------------- | ----------------------------------------------------------- |
| `/v1/*`                      | External API authenticated by HMAC-signed API keys.         |
| `/api/public/evaluate/:token`| Token-in-URL evaluation submissions, no cookie auth.        |

**Do not extend this list without review.** New browser-session endpoints must
go through the synchronizer token. Non-browser API consumers should live under
`/v1/*`.

## Adding a new endpoint

If your new endpoint is a normal browser-session route (mounted under `/api`,
authenticated via `resonance_session` / `auth_token`), there is nothing to do.
The middleware automatically protects every state-changing `/api/*` route
that is not on the exempt list.

If your route is consumed by a non-browser client, do not add it to the
exempt list — put it under `/v1/*` so it sits behind API-key auth instead.

## Cookie posture

| Cookie              | `HttpOnly` | `SameSite` | Notes                                                    |
| ------------------- | ---------- | ---------- | -------------------------------------------------------- |
| `resonance_csrf`    | false      | Lax        | Must be JS-readable so the SPA can echo it.              |
| `resonance_session` | true       | Strict     | Browser session token; never readable from JS.           |
| `auth_token`        | true       | Lax        | Account auth cookie; Lax allows OAuth top-level returns. |
| `oauth_state`       | true       | Lax        | Short-lived OAuth state.                                 |

## Tests

`tests/unit/csrf-middleware.test.ts` covers:

- valid token round-trip,
- missing token,
- stale / mismatched token,
- cross-origin `Origin` and `Referer` rejection,
- admin route requiring an explicit Origin/Referer,
- safe methods passing through unchanged,
- `/v1/*` and `/api/public/evaluate/*` exemptions.
