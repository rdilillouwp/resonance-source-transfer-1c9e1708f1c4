import type { Request, Response, NextFunction } from "express";
import { getClientIp } from "./helpers";

/**
 * Reusable per-IP rate-limit middleware factory, built on the existing
 * DB-backed `storage.checkAndIncrementRateLimit` primitive (same store used by
 * auth-routes.ts login/2FA limits and the many inline public-route limits in
 * routes.ts). Centralizes the "key + limit + window + 429 response" pattern so
 * new endpoints don't need to hand-roll it.
 *
 * Fails OPEN on store errors: rate limiting is an availability/abuse control,
 * not a safety gate, so a transient DB hiccup must never block legitimate
 * traffic. Errors are logged for visibility.
 */
export interface RateLimitOptions {
  /** Prefix used to namespace this limiter's keys, e.g. "public-run". */
  keyPrefix: string;
  /** Max allowed calls within the window. */
  limit: number;
  /** Window size in milliseconds. */
  windowMs: number;
  /** Optional custom key derivation; defaults to per-client-IP. */
  keyFn?: (req: Request) => string;
  /** Optional custom message for the 429 response. */
  message?: string;
  /**
   * Optional exemption predicate. When provided and returns true for a
   * request, rate limiting is skipped entirely for that request. Intended
   * for internal/loopback callers (e.g. benchmark collection from localhost).
   */
  skipIf?: (req: Request) => boolean;
}

export function createRateLimitMiddleware(options: RateLimitOptions) {
  const { keyPrefix, limit, windowMs, keyFn, message, skipIf } = options;
  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (skipIf?.(req)) {
      next();
      return;
    }
    try {
      const { storage } = await import("../../storage");
      const identity = keyFn ? keyFn(req) : getClientIp(req);
      const key = `${keyPrefix}:${identity}`;
      const result = await storage.checkAndIncrementRateLimit(key, limit, windowMs);
      if (!result.allowed) {
        const retryAfterMs = Math.max(0, result.resetAt.getTime() - Date.now());
        res.status(429).json({
          message: message || "Too many requests. Please wait before trying again.",
          retryAfterMs,
        });
        return;
      }
      next();
    } catch (err) {
      console.error(`[rate-limit:${keyPrefix}] store error, failing open — ${err instanceof Error ? err.message : String(err)}`);
      next();
    }
  };
}
