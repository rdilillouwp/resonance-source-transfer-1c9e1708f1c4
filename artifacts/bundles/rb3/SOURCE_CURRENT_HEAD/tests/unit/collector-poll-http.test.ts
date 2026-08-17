import { describe, expect, it } from "vitest";
import { classifyCollectorPollHttpResponse } from "../../scripts/benchmarks/competitive/collector-poll-http";

describe("controlled collector public-response HTTP classification", () => {
  it("accepts a successful poll", () => {
    expect(classifyCollectorPollHttpResponse({ statusCode: 200, body: "{}" })).toEqual({ kind: "success" });
  });

  it("counts a sealed substantive tuple without a publication as an authority failure", () => {
    expect(classifyCollectorPollHttpResponse({
      statusCode: 503,
      body: JSON.stringify({
        message: "Canonical publication unavailable",
        publicationState: "certified",
        status: "completed",
      }),
    })).toEqual({
      kind: "authority_missing",
      publicationState: "certified",
      status: "completed",
      reason: "canonical_publication_unavailable",
    });
  });

  it("retries a pre-terminal PublicResponse-unavailable response without treating it as transport damage", () => {
    expect(classifyCollectorPollHttpResponse({
      statusCode: 503,
      body: '{"message":"PublicResponse unavailable"}',
    })).toEqual({
      kind: "retry",
      countFailure: false,
      reason: "public_response_not_ready",
    });
  });

  it("fails immediately on auth, missing session, disabled route, and other permanent 4xx errors", () => {
    expect(classifyCollectorPollHttpResponse({ statusCode: 401, body: "{}" })).toMatchObject({ kind: "fatal", reason: "poll_auth_http_401" });
    expect(classifyCollectorPollHttpResponse({ statusCode: 404, body: '{"message":"Session not found"}' })).toMatchObject({ kind: "fatal", reason: "controlled_session_not_found" });
    expect(classifyCollectorPollHttpResponse({ statusCode: 404, body: '{"message":"Not enabled"}' })).toMatchObject({ kind: "fatal", reason: "public_response_route_disabled" });
    expect(classifyCollectorPollHttpResponse({ statusCode: 422, body: "{}" })).toMatchObject({ kind: "fatal", reason: "poll_http_422" });
  });

  it("bounds repeated server/transport-class HTTP failures instead of silently waiting 20 minutes", () => {
    expect(classifyCollectorPollHttpResponse({ statusCode: 500, body: "{}" })).toEqual({
      kind: "retry",
      countFailure: true,
      reason: "poll_http_500",
    });
    expect(classifyCollectorPollHttpResponse({ statusCode: 429, body: "{}" })).toEqual({
      kind: "retry",
      countFailure: true,
      reason: "poll_http_429",
    });
  });
});
