export interface CollectorPollHttpResponseLike {
  statusCode: number;
  body: string;
}

export type CollectorPollHttpDecision =
  | { kind: "success" }
  | {
      kind: "authority_missing";
      publicationState: "certified" | "advisory";
      status: string | null;
      reason: "canonical_publication_unavailable";
    }
  | {
      kind: "retry";
      countFailure: boolean;
      reason: string;
    }
  | {
      kind: "fatal";
      reason: string;
    };

function parseJsonObject(body: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(body) as unknown;
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/**
 * Classify non-200 public-response polls without silently waiting for the full
 * 20-minute collection deadline. A 503 emitted after a certified/advisory tuple
 * is sealed but its immutable publication is absent is an authority failure in
 * progress, not an ordinary "still running" response.
 */
export function classifyCollectorPollHttpResponse(
  response: CollectorPollHttpResponseLike,
): CollectorPollHttpDecision {
  if (response.statusCode === 200) return { kind: "success" };

  const body = parseJsonObject(response.body);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const publicationState = body?.publicationState;
  const status = typeof body?.status === "string" ? body.status : null;

  if (
    response.statusCode === 503 &&
    /^canonical publication unavailable$/i.test(message) &&
    (publicationState === "certified" || publicationState === "advisory")
  ) {
    return {
      kind: "authority_missing",
      publicationState,
      status,
      reason: "canonical_publication_unavailable",
    };
  }

  // During normal execution the response builder may not yet have enough state
  // to assemble a public response. That 503 is transient and should not count as
  // a transport failure.
  if (
    response.statusCode === 503 &&
    /^publicresponse unavailable$/i.test(message)
  ) {
    return {
      kind: "retry",
      countFailure: false,
      reason: "public_response_not_ready",
    };
  }

  if (response.statusCode === 401 || response.statusCode === 403) {
    return { kind: "fatal", reason: `poll_auth_http_${response.statusCode}` };
  }
  if (response.statusCode === 404) {
    return {
      kind: "fatal",
      reason: /^not enabled$/i.test(message)
        ? "public_response_route_disabled"
        : /^session not found$/i.test(message)
          ? "controlled_session_not_found"
          : "public_response_route_not_found",
    };
  }
  if (response.statusCode >= 400 && response.statusCode < 500 && response.statusCode !== 429) {
    return { kind: "fatal", reason: `poll_http_${response.statusCode}` };
  }

  return {
    kind: "retry",
    countFailure: true,
    reason: `poll_http_${response.statusCode || "unknown"}`,
  };
}
