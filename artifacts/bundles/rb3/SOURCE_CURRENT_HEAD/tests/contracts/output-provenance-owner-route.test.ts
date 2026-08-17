import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = readFileSync("server/routes.ts", "utf8");
const start = routes.indexOf('app.get("/api/sessions/:id/output-provenance"');
const end = routes.indexOf('app.get("/api/sessions/:id/phase-models"', start);
const route = start >= 0 && end > start ? routes.slice(start, end) : "";

describe("owner output-provenance route wiring", () => {
  it("is registered and requires a session token", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain("requireSessionToken(req, res)");
  });

  it("loads the token owner and fail-closes non-ownership as not found", () => {
    expect(route).toContain("getSessionToken(req)");
    expect(route).toContain("getUserSessionByToken(token)");
    expect(route).toContain("isSessionOwnedByUserSession(session, userSession)");
    expect(route).toContain('status(404).json({ message: "Session not found" })');
  });

  it("returns the allowlisted projection rather than the raw ledger", () => {
    expect(route).toContain("buildOwnerOutputProvenanceResponse");
    expect(route).not.toMatch(/res\.json\(\{[\s\S]*output_finalization_ledger:\s*ledger/);
  });
});
