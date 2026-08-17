import type { Request, Response, NextFunction, RequestHandler } from "express";
import { randomBytes, timingSafeEqual } from "crypto";

export const CSRF_COOKIE = "resonance_csrf";
export const CSRF_HEADER = "x-csrf-token";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Paths that are explicitly exempted from CSRF protection.
 *  - `/v1/*`           : external machine-to-machine API (uses HMAC-signed API keys, not browser cookies).
 *  - `/api/public/evaluate/*` : token-in-URL evaluation submissions (no session/cookie auth involved).
 *
 * NEW endpoints should NOT be added here. Browser-session routes must rely on
 * the synchronizer-token check below. See `docs/csrf.md`.
 */
export const CSRF_EXEMPT_PREFIXES = [
  // POST /v1/parses — requires HMAC-signed API key via Authorization Bearer header
  // (apiKeyAuth in v1-routes.ts). No browser session cookie involved; not CSRF-vulnerable.
  "/v1/parses",
  // POST /v1/verify — public, unauthenticated proof-verification endpoint.
  // No session cookie used; no state mutation on user accounts. Not CSRF-vulnerable.
  "/v1/verify",
  // GET /v1/* routes (health, manifest, usage, audit) are safe-method GETs;
  // CSRF middleware already short-circuits on SAFE_METHODS before this check.
  // Listed here for clarity, not functional necessity.
  "/v1/health",
  "/v1/system-manifest",
  "/v1/usage",
  "/v1/audit",
  "/api/public/evaluate/",
];

/**
 * Sensitive paths that get an additional Origin/Referer same-origin check
 * on top of the synchronizer token (defense in depth). Currently: every
 * admin-only API surface.
 */
const SENSITIVE_PREFIXES = ["/api/admin"];

function isExemptPath(pathname: string): boolean {
  for (const prefix of CSRF_EXEMPT_PREFIXES) {
    if (pathname.startsWith(prefix)) return true;
  }
  return false;
}

function isSensitivePath(pathname: string): boolean {
  for (const prefix of SENSITIVE_PREFIXES) {
    if (pathname.startsWith(prefix)) return true;
  }
  return false;
}

function safeStringEq(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch (err: unknown) {
    console.warn('[CSRF] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Extract the full origin (scheme://host[:port]) from an Origin or Referer
 * header value. Returns null if the header is missing, malformed, or uses an
 * unsupported scheme. Comparing the full origin (not just host) means
 * `http://example.com` and `https://example.com` are correctly treated as
 * distinct origins per RFC 6454.
 */
function extractOrigin(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed || trimmed === "null") return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${url.protocol}//${url.host.toLowerCase()}`;
  } catch (err: unknown) {
    console.warn('[CSRF] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function getRequestOrigin(req: Request): string | null {
  const fwdHost = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim();
  const host = (fwdHost || (req.headers.host as string | undefined) || "").toLowerCase();
  if (!host) return null;
  const fwdProto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim().toLowerCase();
  // `req.protocol` already honors `app.set("trust proxy")`, but we fall back
  // to the forwarded header explicitly for callers that build their own apps.
  const proto = (fwdProto || req.protocol || "http").toLowerCase();
  if (proto !== "http" && proto !== "https") return null;
  return `${proto}://${host}`;
}

/**
 * Strict same-origin check used both as a defense-in-depth signal during the
 * normal CSRF middleware AND as a hard gate on sensitive admin routes.
 *
 *  - If both Origin and Referer are absent: returns `{ ok: true, source: "absent" }`
 *    (e.g. server-to-server calls, legitimate non-browser clients).
 *  - If Origin is present: it MUST match the request host.
 *  - Else if Referer is present: it MUST match the request host.
 */
export function checkSameOrigin(req: Request): { ok: boolean; reason?: string; source: "origin" | "referer" | "absent" } {
  const requestOrigin = getRequestOrigin(req);
  if (!requestOrigin) {
    return { ok: false, reason: "missing_host", source: "absent" };
  }

  const headerOrigin = extractOrigin(req.headers.origin as string | undefined);
  if (headerOrigin !== null) {
    return headerOrigin === requestOrigin
      ? { ok: true, source: "origin" }
      : { ok: false, reason: "origin_mismatch", source: "origin" };
  }

  const refererOrigin = extractOrigin(req.headers.referer as string | undefined);
  if (refererOrigin !== null) {
    return refererOrigin === requestOrigin
      ? { ok: true, source: "referer" }
      : { ok: false, reason: "referer_mismatch", source: "referer" };
  }

  return { ok: true, source: "absent" };
}

interface CsrfMiddlewareOptions {
  /** Override for unit tests; defaults to NODE_ENV check. */
  secureCookie?: boolean;
}

/**
 * Synchronizer-token middleware (double-submit cookie variant).
 *
 *  - Issues a per-browser CSRF token cookie on first contact (readable from JS
 *    so the SPA fetch helpers can echo it back via the `x-csrf-token` header).
 *  - For every state-changing /api request that is not on the exempt list,
 *    requires the header to be present AND match the cookie (timing-safe).
 *  - For sensitive admin paths additionally enforces a strict same-origin
 *    check on any Origin/Referer that is supplied.
 *  - Cross-origin Origin/Referer is rejected for ALL state-changing /api
 *    requests as defense-in-depth, even outside admin paths.
 */
export function csrfProtection(opts: CsrfMiddlewareOptions = {}): RequestHandler {
  const secure = opts.secureCookie ?? (process.env.NODE_ENV === "production");

  return function csrfMiddleware(req: Request, res: Response, next: NextFunction) {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    let csrfToken = cookies[CSRF_COOKIE];
    if (!csrfToken || typeof csrfToken !== "string" || csrfToken.length < 32) {
      csrfToken = randomBytes(32).toString("hex");
      res.cookie(CSRF_COOKIE, csrfToken, {
        httpOnly: false,
        secure,
        sameSite: "lax",
        path: "/",
      });
    }

    const method = req.method.toUpperCase();
    if (SAFE_METHODS.has(method)) {
      return next();
    }

    const isCsrfScope = req.path.startsWith("/api") || req.path.startsWith("/v1/");
    if (!isCsrfScope) {
      // OAuth callbacks are outside /api but mutate state (issue session cookies).
      const isOauthCallback = req.path.endsWith("/callback") && req.path.includes("/oauth/");
      if (!isOauthCallback) {
        return next();
      }
    }

    if (isExemptPath(req.path)) {
      return next();
    }

    // Same-origin defense in depth — applies to every state-changing /api
    // request, with stricter handling for admin surfaces.
    const sameOrigin = checkSameOrigin(req);
    const sensitive = isSensitivePath(req.path);

    if (!sameOrigin.ok) {
      return res.status(403).json({ message: "Cross-origin request rejected.", code: "CSRF_ORIGIN_REJECTED" });
    }

    // For sensitive admin routes require an explicit Origin or Referer header.
    // Browsers send at least one for state-changing fetches; absence indicates
    // a non-browser caller, which has no business hitting admin endpoints.
    if (sensitive && sameOrigin.source === "absent") {
      // Allow only when an explicit, non-default test override is set AND we
      // are not running in production. This keeps integration tests / local
      // harnesses usable while preventing accidental production weakening
      // if the env var leaks into a deployed environment.
      const allowMissing =
        process.env.CSRF_ALLOW_MISSING_ORIGIN === "1" &&
        process.env.NODE_ENV !== "production";
      if (!allowMissing) {
        return res.status(403).json({ message: "Origin header required for admin requests.", code: "CSRF_ORIGIN_REQUIRED" });
      }
    }

    const headerToken = req.headers[CSRF_HEADER] as string | undefined;
    // Removed bypassable X-Requested-With check (Bug B).
    // Synchronizer token (x-csrf-token) is the only valid indicator.
    if (!headerToken || !safeStringEq(headerToken, csrfToken)) {
      return res.status(403).json({ message: "Invalid CSRF token.", code: "CSRF_TOKEN_INVALID" });
    }

    return next();
  };
}
