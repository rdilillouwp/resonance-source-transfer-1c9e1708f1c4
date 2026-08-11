export interface CollectorRouteProbeResponse {
  statusCode: number;
  body: string;
}

/**
 * Distinguishes an application-level 404 (for example, a missing sentinel
 * session) from an Express route miss. Non-404 responses prove that routing
 * reached middleware or a handler, including expected 401/403 auth failures.
 */
export function isCollectorRouteMissing(response: CollectorRouteProbeResponse): boolean {
  if (response.statusCode !== 404) return false;
  try {
    const parsed = JSON.parse(response.body) as Record<string, unknown>;
    const message = typeof parsed.message === "string" ? parsed.message.trim() : "";
    const error = typeof parsed.error === "string" ? parsed.error.trim() : "";
    if (/^session not found$/i.test(message)) return false;
    if (/^(?:not found|route not found)$/i.test(error) || /^cannot\s+(?:get|post)\b/i.test(message)) {
      return true;
    }
    // A required feature being disabled is operationally equivalent to a
    // missing collector route: collection cannot proceed through that path.
    if (/^not enabled$/i.test(message)) return true;
  } catch {
    return true;
  }
  return true;
}
