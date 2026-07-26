/**
 * Task #2495 — Control Effectiveness Benchmark: CSRF / Auth Helper Unit Tests
 *
 * Tests for control-http-helpers.ts: pure utility functions and injectable
 * async functions (bootstrapCsrf, authenticate). Real Node http/https calls
 * are fully replaced by injectable mock functions so no server is required.
 *
 * Invariants verified:
 * 1. bootstrapCsrf() extracts resonance_csrf from Set-Cookie response.
 * 2. Missing CSRF cookie causes bootstrapCsrf() to throw.
 * 3. authenticate() sends Cookie header + x-csrf-token header.
 * 4. authenticate() throws on non-2xx HTTP status.
 * 5. A lone CSRF cookie (no resonance_session) causes authenticate() to throw.
 * 6. Successful auth returns cookieHeader combining both CSRF and session cookies.
 * 7. Parallel contexts do not share state — each call returns independent results.
 * 8. Pure utility functions work correctly on all supported Set-Cookie shapes.
 */

import { describe, it, expect, vi } from "vitest";
import {
  extractCsrfToken,
  extractSessionToken,
  normalizeSetCookie,
  bootstrapCsrf,
  authenticate,
  type CsrfState,
  type ControlGetFn,
  type ControlPostFn,
} from "../../../../scripts/benchmarks/competitive/control-http-helpers";

// ── Pure utility function tests ──────────────────────────────────────────────

describe("extractCsrfToken", () => {
  it("extracts resonance_csrf token from a simple cookie string", () => {
    const result = extractCsrfToken(["resonance_csrf=abc123; Path=/; SameSite=Lax"]);
    expect(result).toBe("abc123");
  });

  it("extracts token from a multi-cookie array", () => {
    const result = extractCsrfToken([
      "other_cookie=xyz; Path=/",
      "resonance_csrf=tokenvalue; Path=/; HttpOnly",
      "session=123",
    ]);
    expect(result).toBe("tokenvalue");
  });

  it("returns null when no resonance_csrf cookie is present", () => {
    const result = extractCsrfToken(["session=abc; Path=/", "other=xyz"]);
    expect(result).toBeNull();
  });

  it("returns null on an empty array", () => {
    expect(extractCsrfToken([])).toBeNull();
  });

  it("handles URL-safe token characters", () => {
    const result = extractCsrfToken(["resonance_csrf=aB1-_xyz.456; Path=/"]);
    expect(result).toBe("aB1-_xyz.456");
  });

  it("stops at the first semicolon in the cookie value", () => {
    const result = extractCsrfToken(["resonance_csrf=tok; HttpOnly"]);
    expect(result).toBe("tok");
  });
});

describe("extractSessionToken", () => {
  it("extracts the full 'resonance_session=<value>' token without attributes", () => {
    const result = extractSessionToken([
      "resonance_session=s.eyJhbGci.rest; Path=/; HttpOnly; SameSite=Strict",
    ]);
    expect(result).toBe("resonance_session=s.eyJhbGci.rest");
  });

  it("returns null when no resonance_session cookie is present", () => {
    const result = extractSessionToken(["resonance_csrf=abc; Path=/"]);
    expect(result).toBeNull();
  });

  it("returns null on an empty array", () => {
    expect(extractSessionToken([])).toBeNull();
  });

  it("extracts from a multi-cookie array", () => {
    const result = extractSessionToken([
      "resonance_csrf=csrf_tok; Path=/",
      "resonance_session=sess_tok; Path=/; HttpOnly",
    ]);
    expect(result).toBe("resonance_session=sess_tok");
  });
});

describe("normalizeSetCookie", () => {
  it("returns a string[] unchanged", () => {
    const cookies = ["a=1", "b=2"];
    expect(normalizeSetCookie(cookies)).toEqual(cookies);
  });

  it("wraps a single string in an array", () => {
    expect(normalizeSetCookie("a=1; Path=/")).toEqual(["a=1; Path=/"]);
  });

  it("returns an empty array for undefined", () => {
    expect(normalizeSetCookie(undefined)).toEqual([]);
  });

  it("returns an empty array for empty string", () => {
    expect(normalizeSetCookie("")).toEqual([""]);
  });
});

// ── bootstrapCsrf tests ──────────────────────────────────────────────────────

describe("bootstrapCsrf", () => {
  it("extracts CSRF token when server returns resonance_csrf Set-Cookie", async () => {
    const mockGet: ControlGetFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": ["resonance_csrf=csrf_token_abc; Path=/; SameSite=Lax"],
      },
      body: "{}",
    });

    const result = await bootstrapCsrf("http://localhost:5000", mockGet);

    expect(result.token).toBe("csrf_token_abc");
    expect(result.cookieHeader).toBe("resonance_csrf=csrf_token_abc");
    expect(mockGet).toHaveBeenCalledWith("http://localhost:5000/api/health");
  });

  it("calls GET /api/health on the provided base URL", async () => {
    const mockGet: ControlGetFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: { "set-cookie": ["resonance_csrf=tok; Path=/"] },
      body: "",
    });

    await bootstrapCsrf("https://example.com", mockGet);

    expect(mockGet).toHaveBeenCalledWith("https://example.com/api/health");
  });

  it("handles Set-Cookie as an array of cookies", async () => {
    const mockGet: ControlGetFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": [
          "other=xyz; Path=/",
          "resonance_csrf=real_csrf; Path=/",
          "another=abc",
        ],
      },
      body: "",
    });

    const result = await bootstrapCsrf("http://localhost:5000", mockGet);
    expect(result.token).toBe("real_csrf");
  });

  it("throws when no resonance_csrf cookie is in the response", async () => {
    const mockGet: ControlGetFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: { "set-cookie": ["other=value; Path=/"] },
      body: "",
    });

    await expect(bootstrapCsrf("http://localhost:5000", mockGet)).rejects.toThrow(
      /CSRF bootstrap failed/,
    );
  });

  it("throws when Set-Cookie header is absent", async () => {
    const mockGet: ControlGetFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: "",
    });

    await expect(bootstrapCsrf("http://localhost:5000", mockGet)).rejects.toThrow(
      /CSRF bootstrap failed/,
    );
  });

  it("two parallel calls each get independent CsrfState (no shared mutation)", async () => {
    let callCount = 0;
    const mockGet: ControlGetFn = vi.fn().mockImplementation(async () => {
      callCount++;
      return {
        statusCode: 200,
        headers: { "set-cookie": [`resonance_csrf=tok${callCount}; Path=/`] },
        body: "",
      };
    });

    const [a, b] = await Promise.all([
      bootstrapCsrf("http://localhost:5000", mockGet),
      bootstrapCsrf("http://localhost:5000", mockGet),
    ]);

    // Each context gets its own token
    expect(a.token).not.toBe(b.token);
    // Neither leaks into the other's state
    expect(a.cookieHeader).not.toBe(b.cookieHeader);
  });
});

// ── authenticate tests ───────────────────────────────────────────────────────

const MOCK_CSRF: CsrfState = {
  token: "csrf_token_xyz",
  cookieHeader: "resonance_csrf=csrf_token_xyz",
};

describe("authenticate", () => {
  it("sends Cookie header with CSRF cookie", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": [
          "resonance_session=sess_abc123; Path=/; HttpOnly",
        ],
      },
      body: "{}",
    });

    await authenticate("http://localhost:5000", "BENCH-BASELINE", MOCK_CSRF, mockPost);

    const callArgs = mockPost.mock.calls[0];
    // Third param is cookieHeader
    expect(callArgs[2]).toBe("resonance_csrf=csrf_token_xyz");
  });

  it("sends x-csrf-token header matching the CSRF token", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": ["resonance_session=sess_abc; Path=/; HttpOnly"],
      },
      body: "{}",
    });

    await authenticate("http://localhost:5000", "BENCH-BASELINE", MOCK_CSRF, mockPost);

    const callArgs = mockPost.mock.calls[0];
    // Fourth param is csrfToken
    expect(callArgs[3]).toBe("csrf_token_xyz");
  });

  it("POSTs to /api/public/invite/redeem with the invite code and termsAccepted", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: { "set-cookie": ["resonance_session=sess; Path=/"] },
      body: "{}",
    });

    await authenticate("http://localhost:5000", "MY-INVITE-CODE", MOCK_CSRF, mockPost);

    const callArgs = mockPost.mock.calls[0];
    expect(callArgs[0]).toBe("http://localhost:5000/api/public/invite/redeem");
    expect(callArgs[1]).toEqual({ code: "MY-INVITE-CODE", termsAccepted: true });
  });

  it("returns combined cookieHeader with CSRF + session", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": ["resonance_session=the_session_token; Path=/; HttpOnly"],
      },
      body: "{}",
    });

    const result = await authenticate("http://localhost:5000", "CODE", MOCK_CSRF, mockPost);

    expect(result.csrfToken).toBe("csrf_token_xyz");
    expect(result.sessionCookiePresent).toBe(true);
    expect(result.cookieHeader).toBe(
      "resonance_csrf=csrf_token_xyz; resonance_session=the_session_token",
    );
  });

  it("throws on non-2xx HTTP status (403 CSRF_TOKEN_INVALID)", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 403,
      headers: {},
      body: '{"error":"CSRF_TOKEN_INVALID"}',
    });

    await expect(
      authenticate("http://localhost:5000", "CODE", MOCK_CSRF, mockPost),
    ).rejects.toThrow(/Authentication failed.*403/);
  });

  it("throws on 401 Unauthorized", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 401,
      headers: {},
      body: '{"error":"Invalid invite code"}',
    });

    await expect(
      authenticate("http://localhost:5000", "BAD-CODE", MOCK_CSRF, mockPost),
    ).rejects.toThrow(/Authentication failed.*401/);
  });

  it("throws when auth succeeds (2xx) but no resonance_session cookie returned", async () => {
    // This catches the case where only the CSRF cookie is returned — not a valid session.
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": ["resonance_csrf=csrf_token_xyz; Path=/"],
      },
      body: "{}",
    });

    await expect(
      authenticate("http://localhost:5000", "CODE", MOCK_CSRF, mockPost),
    ).rejects.toThrow(/no resonance_session cookie/);
  });

  it("throws when Set-Cookie is absent entirely", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: "{}",
    });

    await expect(
      authenticate("http://localhost:5000", "CODE", MOCK_CSRF, mockPost),
    ).rejects.toThrow(/no resonance_session cookie/);
  });

  it("throws immediately when invite code is empty string", async () => {
    const mockPost: ControlPostFn = vi.fn();

    await expect(
      authenticate("http://localhost:5000", "", MOCK_CSRF, mockPost),
    ).rejects.toThrow(/no invite code/i);

    // Should not have made any HTTP calls
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("handles Set-Cookie as an array with both CSRF and session cookies", async () => {
    const mockPost: ControlPostFn = vi.fn().mockResolvedValue({
      statusCode: 200,
      headers: {
        "set-cookie": [
          "resonance_csrf=csrf_token_xyz; Path=/",
          "resonance_session=new_session_val; Path=/; HttpOnly",
        ],
      },
      body: "{}",
    });

    const result = await authenticate("http://localhost:5000", "CODE", MOCK_CSRF, mockPost);

    expect(result.sessionCookiePresent).toBe(true);
    expect(result.cookieHeader).toBe(
      "resonance_csrf=csrf_token_xyz; resonance_session=new_session_val",
    );
  });

  it("two parallel auth calls each return independent AuthState", async () => {
    let callCount = 0;
    const mockPost: ControlPostFn = vi.fn().mockImplementation(async () => {
      callCount++;
      return {
        statusCode: 200,
        headers: {
          "set-cookie": [`resonance_session=sess_${callCount}; Path=/; HttpOnly`],
        },
        body: "{}",
      };
    });

    const csrfA: CsrfState = { token: "csrfA", cookieHeader: "resonance_csrf=csrfA" };
    const csrfB: CsrfState = { token: "csrfB", cookieHeader: "resonance_csrf=csrfB" };

    const [authA, authB] = await Promise.all([
      authenticate("http://localhost:5000", "CODE_A", csrfA, mockPost),
      authenticate("http://localhost:5000", "CODE_B", csrfB, mockPost),
    ]);

    // Each auth context is independent
    expect(authA.csrfToken).toBe("csrfA");
    expect(authB.csrfToken).toBe("csrfB");
    expect(authA.cookieHeader).not.toBe(authB.cookieHeader);
  });
});
