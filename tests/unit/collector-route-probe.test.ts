import { describe, expect, it } from "vitest";
import { isCollectorRouteMissing } from "../../scripts/benchmarks/competitive/collector-route-probe";

describe("isCollectorRouteMissing", () => {
  it("treats auth and validation responses as proof the route exists", () => {
    expect(isCollectorRouteMissing({ statusCode: 401, body: '{"message":"Unauthorized"}' })).toBe(false);
    expect(isCollectorRouteMissing({ statusCode: 403, body: '{"message":"Forbidden"}' })).toBe(false);
    expect(isCollectorRouteMissing({ statusCode: 400, body: '{"message":"input required"}' })).toBe(false);
  });

  it("distinguishes a missing sentinel session from a missing route", () => {
    expect(isCollectorRouteMissing({ statusCode: 404, body: '{"message":"Session not found"}' })).toBe(false);
    expect(isCollectorRouteMissing({ statusCode: 404, body: '{"error":"Not found"}' })).toBe(true);
    expect(isCollectorRouteMissing({ statusCode: 404, body: '<html>Cannot GET /missing</html>' })).toBe(true);
  });

  it("fails closed when a required feature route is disabled", () => {
    expect(isCollectorRouteMissing({ statusCode: 404, body: '{"message":"Not enabled"}' })).toBe(true);
  });
});
