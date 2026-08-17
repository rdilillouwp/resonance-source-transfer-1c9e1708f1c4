import type { Request, Response } from "express";
import { checkIsAdmin } from "../../auth-routes";

/**
 * Express request shape with the cookie-parser middleware applied, plus the
 * `x-session-token` header we accept for non-browser callers. Strongly typed so
 * route handlers do not need `any` at the request boundary.
 */
export interface AuthedRequest extends Request {
  cookies: Record<string, string | undefined>;
}

/**
 * Extract a session token from cookie or `x-session-token` header.
 * Returns `undefined` when neither is present.
 */
export function getSessionToken(req: AuthedRequest): string | undefined {
  const cookieToken = req.cookies?.resonance_session;
  if (cookieToken) return cookieToken;
  const header = req.headers["x-session-token"];
  if (typeof header === "string") return header;
  return undefined;
}

/**
 * Gate a handler behind admin auth. Responds 404 (intentionally opaque) when the
 * caller is not an admin and returns `false` so the caller can short-circuit.
 */
export async function requireAdminToken(req: Request, res: Response): Promise<boolean> {
  const isAdmin = await checkIsAdmin(req);
  if (isAdmin) return true;
  res.status(404).end();
  return false;
}

/**
 * Gate a handler behind session-token or admin auth.
 * Returns true when the caller is authorized, false (with 401 sent) otherwise.
 */
export async function requireSessionToken(req: Request, res: Response): Promise<boolean> {
  const isAccountAdmin = await checkIsAdmin(req);
  if (isAccountAdmin) return true;

  const token = getSessionToken(req);
  if (!token) {
    res.status(401).json({ message: "Access token required. Please enter your invite code." });
    return false;
  }
  const { storage } = await import("../../storage");
  const valid = await storage.validateSessionToken(token);
  if (!valid) {
    res.status(401).json({ message: "Invalid or expired access token. Please re-enter your invite code." });
    return false;
  }
  return true;
}

/**
 * Structured error logger for API handlers. Keeps a single, grep-able format.
 */
export function logApiError(req: Request, err: unknown, label?: string): void {
  const tag = label ? `[API:${label}]` : "[API]";
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`${tag} ${req.method} ${req.path} — ${msg}`);
}

/**
 * Best-effort client IP extraction (handles `x-forwarded-for` from proxies).
 */
export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string") {
    return forwarded.split(",")[0]?.trim() || req.ip || "unknown";
  }
  return req.ip || "unknown";
}
