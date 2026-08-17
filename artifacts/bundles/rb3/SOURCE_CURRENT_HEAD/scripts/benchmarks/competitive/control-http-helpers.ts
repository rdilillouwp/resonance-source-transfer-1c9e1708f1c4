/**
 * Task #2495 — Control Effectiveness Benchmark: CSRF / Auth HTTP helpers
 *
 * Exported for unit testing. Injectable HTTP client pattern — tests supply
 * mock GET/POST functions; production uses the real Node http/https clients.
 *
 * Invariants:
 * - Every controlled-arm POST must carry both Cookie: resonance_csrf=<token>
 *   AND x-csrf-token: <token> headers. A lone CSRF cookie is not a valid session.
 * - CSRF is bootstrapped by GET /api/health (which sets resonance_csrf in
 *   Set-Cookie); authentication is then POST /api/auth/redeem-invite with the
 *   CSRF state already in place.
 * - Parallel task contexts must NOT share a single global cookie. Each task
 *   closure creates its own CsrfState + AuthState via bootstrapCsrf() +
 *   authenticate() so concurrent runs are fully isolated.
 */

import * as http from "http";
import * as https from "https";

// ── Shared response type ─────────────────────────────────────────────────────

export interface ControlHttpResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

// ── Exported state types ─────────────────────────────────────────────────────

export interface CsrfState {
  /** Raw CSRF token value (not URL-encoded). */
  token: string;
  /** Ready-to-use cookie header value: "resonance_csrf=<token>" */
  cookieHeader: string;
}

export interface AuthState {
  csrfToken: string;
  /**
   * Combined cookie header including both CSRF and session cookies:
   *   "resonance_csrf=<token>; resonance_session=<session>"
   * Pass as-is to Cookie header on all subsequent authenticated requests.
   */
  cookieHeader: string;
  sessionCookiePresent: boolean;
}

// ── Pure utility functions (zero HTTP, fully testable) ───────────────────────

/**
 * Extracts the resonance_csrf token value from a Set-Cookie header array.
 * Returns null when no CSRF cookie is present.
 */
export function extractCsrfToken(setCookies: string[]): string | null {
  for (const c of setCookies) {
    const m = c.match(/^resonance_csrf=([^;]+)/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Extracts the full "resonance_session=<value>" token (without attributes)
 * from a Set-Cookie header array. Returns null when absent.
 */
export function extractSessionToken(setCookies: string[]): string | null {
  const entry = setCookies.find((c) => c.startsWith("resonance_session="));
  if (!entry) return null;
  return entry.split(";")[0]; // strip Path/HttpOnly/SameSite attributes
}

/**
 * Normalizes a Set-Cookie response header to a string array.
 * Handles the three possible shapes: string[], string, or undefined.
 */
export function normalizeSetCookie(raw: string | string[] | undefined): string[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return [raw];
  return [];
}

// ── Injectable function types ────────────────────────────────────────────────

export type ControlGetFn = (
  url: string,
  timeoutMs?: number,
) => Promise<ControlHttpResponse>;

export type ControlPostFn = (
  url: string,
  payload: unknown,
  cookieHeader?: string,
  csrfToken?: string,
  timeoutMs?: number,
  bypassToken?: string,
) => Promise<ControlHttpResponse>;

// ── Real Node http/https implementations ────────────────────────────────────

/** GET without any Cookie header — used for CSRF bootstrap. */
export function httpGetNoCookie(url: string, timeoutMs = 15_000): Promise<ControlHttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: {},
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers as Record<string, string | string[] | undefined>,
            body: data,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`GET timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.end();
  });
}

/** GET with Cookie header — used for authenticated polling. */
export function httpGetWithCookie(
  url: string,
  cookieHeader: string,
  timeoutMs = 60_000,
): Promise<ControlHttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: { Cookie: cookieHeader },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers as Record<string, string | string[] | undefined>,
            body: data,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`GET timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.end();
  });
}

/**
 * POST with optional Cookie and x-csrf-token headers.
 * When csrfToken is supplied, the header "x-csrf-token: <token>" is always set.
 */
export function httpPostWithHeaders(
  url: string,
  payload: unknown,
  cookieHeader?: string,
  csrfToken?: string,
  timeoutMs = 30_000,
  bypassToken?: string,
): Promise<ControlHttpResponse> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const headers: Record<string, string | number> = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    };
    if (cookieHeader) headers["Cookie"] = cookieHeader;
    if (csrfToken) headers["x-csrf-token"] = csrfToken;
    if (bypassToken) headers["x-validation-bypass"] = bypassToken;

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "POST",
        headers,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers as Record<string, string | string[] | undefined>,
            body: data,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`POST timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Public async helpers (injectable GET/POST for testing) ───────────────────

/**
 * Bootstraps a CSRF state by GETting /api/health and extracting the
 * resonance_csrf cookie from the Set-Cookie response header.
 *
 * Throws when the server does not return a resonance_csrf cookie —
 * this indicates the app is not fully initialized or is returning an
 * unexpected response.
 *
 * The optional `_get` parameter is injectable for unit tests. Production
 * callers omit it (defaults to the real httpGetNoCookie implementation).
 */
export async function bootstrapCsrf(
  baseUrl: string,
  _get: ControlGetFn = httpGetNoCookie,
): Promise<CsrfState> {
  const resp = await _get(`${baseUrl}/api/health`);
  const setCookies = normalizeSetCookie(resp.headers["set-cookie"]);
  const token = extractCsrfToken(setCookies);
  if (!token) {
    throw new Error(
      `CSRF bootstrap failed — no resonance_csrf cookie in Set-Cookie response from ` +
      `GET ${baseUrl}/api/health. ` +
      `HTTP ${resp.statusCode}. Set-Cookie: ${JSON.stringify(setCookies)}`,
    );
  }
  return { token, cookieHeader: `resonance_csrf=${token}` };
}

/**
 * Authenticates via POST /api/public/invite/redeem with the CSRF state
 * already bootstrapped. The POST carries both the CSRF cookie and the
 * x-csrf-token header — omitting either causes CSRF_TOKEN_INVALID.
 *
 * Returns an AuthState with the combined cookie header (CSRF + session).
 * Throws when:
 * - No invite code is provided.
 * - The server returns a non-2xx status (authentication failure).
 * - The response does not include a resonance_session cookie (a lone CSRF
 *   cookie is not a valid session; this indicates auth was rejected despite
 *   a 2xx status, which should not happen but is checked for safety).
 *
 * The optional `_post` parameter is injectable for unit tests.
 */
export async function authenticate(
  baseUrl: string,
  inviteCode: string,
  csrf: CsrfState,
  _post: ControlPostFn = httpPostWithHeaders,
  bypassToken?: string,
): Promise<AuthState> {
  if (!inviteCode) {
    throw new Error(
      "authenticate(): no invite code provided — cannot create authenticated session. " +
      "Pass --invite-codes <code> to the collector.",
    );
  }

  const resp = await _post(
    `${baseUrl}/api/public/invite/redeem`,
    { code: inviteCode, termsAccepted: true },
    csrf.cookieHeader,
    csrf.token,
    15_000,
    bypassToken,
  );

  if (resp.statusCode < 200 || resp.statusCode >= 300) {
    const preview = resp.body.slice(0, 200);
    throw new Error(
      `Authentication failed: HTTP ${resp.statusCode} from POST /api/public/invite/redeem. ` +
      `Body preview: ${preview}`,
    );
  }

  const setCookies = normalizeSetCookie(resp.headers["set-cookie"]);
  const sessionToken = extractSessionToken(setCookies);

  if (!sessionToken) {
    throw new Error(
      `Authentication HTTP ${resp.statusCode} succeeded but no resonance_session cookie was ` +
      `returned. A lone CSRF cookie is not a valid session — this indicates the invite code ` +
      `was accepted but no session was created. Set-Cookie: ${JSON.stringify(setCookies)}`,
    );
  }

  const cookieHeader = `${csrf.cookieHeader}; ${sessionToken}`;
  return { csrfToken: csrf.token, cookieHeader, sessionCookiePresent: true };
}
