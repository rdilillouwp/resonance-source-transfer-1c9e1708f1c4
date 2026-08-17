import { describe, it, expect, beforeEach } from "vitest";
import {
  buildOpenAIJudgeCandidates,
  cascadeOpenAIJudge,
  JudgeProviderDownError,
  isModelUnavailableError,
  isAuthError,
  getAdoptedOpenAIJudge,
  _resetAdoptedOpenAIJudge,
} from "../../scripts/benchmarks/competitive/judge-cascade";
import { OPENAI_JUDGE_MODEL_PRIORITY } from "../../scripts/benchmarks/competitive/benchmark-config";

const P = OPENAI_JUDGE_MODEL_PRIORITY;

describe("benchmark judge cascade", () => {
  beforeEach(() => {
    _resetAdoptedOpenAIJudge();
  });

  describe("isModelUnavailableError", () => {
    it("detects model-not-found signals", () => {
      expect(isModelUnavailableError("The model `gpt-5` does not exist")).toBe(true);
      expect(isModelUnavailableError("model_not_found")).toBe(true);
      expect(isModelUnavailableError("you do not have access to this model")).toBe(true);
      expect(isModelUnavailableError("HTTP 404 Not Found")).toBe(true);
    });
    it("treats 403/forbidden as model-scoped unavailability (advance, do not abort)", () => {
      // 403 is a permission/access result that may be model- or tier-scoped, so
      // it must advance to the next candidate, never early-exit the cascade.
      expect(isModelUnavailableError("403 Forbidden")).toBe(true);
      expect(isModelUnavailableError("Forbidden: project does not have access")).toBe(true);
    });
    it("does not flag generic transient errors", () => {
      expect(isModelUnavailableError("connection reset by peer")).toBe(false);
      expect(isModelUnavailableError("rate limit exceeded")).toBe(false);
    });
  });

  describe("isAuthError", () => {
    it("detects broken-key signals (401 / invalid key only)", () => {
      expect(isAuthError("invalid_api_key")).toBe(true);
      expect(isAuthError("Incorrect API key provided")).toBe(true);
      expect(isAuthError("HTTP 401 Unauthorized")).toBe(true);
    });
    it("does NOT treat 403/forbidden as a key failure", () => {
      // A 403 is forbidden/permission, not an unauthenticated bad key — it must
      // cascade (handled by isModelUnavailableError), not stop the run.
      expect(isAuthError("403 Forbidden")).toBe(false);
    });
    it("does not flag model-unavailable or transient errors", () => {
      expect(isAuthError("model_not_found")).toBe(false);
      expect(isAuthError("connection reset")).toBe(false);
    });
  });

  describe("buildOpenAIJudgeCandidates", () => {
    it("puts the preferred model first and includes the full priority list", () => {
      const c = buildOpenAIJudgeCandidates("custom-judge");
      expect(c[0]).toBe("custom-judge");
      for (const m of P) expect(c).toContain(m);
      // no duplicates
      expect(new Set(c).size).toBe(c.length);
    });

    it("dedupes when the preferred model is already in the priority list", () => {
      const c = buildOpenAIJudgeCandidates(P[0]);
      expect(c[0]).toBe(P[0]);
      expect(new Set(c).size).toBe(c.length);
      expect(c.length).toBe(P.length);
    });

    it("SOFT-excludes (defers, never drops) the model under evaluation", () => {
      const c = buildOpenAIJudgeCandidates(P[0], [P[0]]);
      // excluded model is still present...
      expect(c).toContain(P[0]);
      // ...but pushed to the very end
      expect(c[c.length - 1]).toBe(P[0]);
      // and a different reachable model is now first
      expect(c[0]).toBe(P[1]);
      expect(new Set(c).size).toBe(c.length);
    });

    it("promotes a previously-adopted model to the front", async () => {
      // Adopt the second-priority model by failing the first.
      const adopted = P[1];
      await cascadeOpenAIJudge([P[0], adopted], async (m) => {
        if (m === P[0]) throw new Error("model_not_found");
        return `ok:${m}`;
      });
      expect(getAdoptedOpenAIJudge()).toBe(adopted);

      const c = buildOpenAIJudgeCandidates(P[0]);
      expect(c[0]).toBe(adopted);
      expect(new Set(c).size).toBe(c.length);
    });

    it("does not promote an adopted model that is excluded for bias", async () => {
      const adopted = P[1];
      await cascadeOpenAIJudge([P[0], adopted], async (m) => {
        if (m === P[0]) throw new Error("model_not_found");
        return `ok:${m}`;
      });
      const c = buildOpenAIJudgeCandidates(P[0], [adopted]);
      // adopted is excluded → deferred to the end, not promoted to the front
      expect(c[c.length - 1]).toBe(adopted);
      expect(c[0]).not.toBe(adopted);
    });
  });

  describe("cascadeOpenAIJudge", () => {
    it("returns the first successful candidate and memoizes it", async () => {
      const calls: string[] = [];
      const { result, model } = await cascadeOpenAIJudge([P[0], P[1]], async (m) => {
        calls.push(m);
        return `scored-by-${m}`;
      });
      expect(model).toBe(P[0]);
      expect(result).toBe(`scored-by-${P[0]}`);
      expect(calls).toEqual([P[0]]);
      expect(getAdoptedOpenAIJudge()).toBe(P[0]);
    });

    it("advances past an unavailable model to the next reachable one", async () => {
      const calls: string[] = [];
      const { result, model } = await cascadeOpenAIJudge([P[0], P[1], P[2]], async (m) => {
        calls.push(m);
        if (m === P[0]) throw new Error("The model `x` does not exist");
        return `scored-by-${m}`;
      });
      expect(model).toBe(P[1]);
      expect(result).toBe(`scored-by-${P[1]}`);
      expect(calls).toEqual([P[0], P[1]]);
      expect(getAdoptedOpenAIJudge()).toBe(P[1]);
    });

    it("advances on transient errors as well as model-unavailable errors", async () => {
      const { model } = await cascadeOpenAIJudge([P[0], P[1]], async (m) => {
        if (m === P[0]) throw new Error("ECONNRESET socket hang up");
        return `ok-${m}`;
      });
      expect(model).toBe(P[1]);
    });

    it("advances on a model-scoped 403/forbidden instead of aborting", async () => {
      // A 403 must never early-exit the whole run the way a bad key (401) does.
      const calls: string[] = [];
      const { model } = await cascadeOpenAIJudge([P[0], P[1]], async (m) => {
        calls.push(m);
        if (m === P[0]) throw new Error("403 Forbidden: project does not have access to model");
        return `ok-${m}`;
      });
      expect(model).toBe(P[1]);
      expect(calls).toEqual([P[0], P[1]]);
    });

    it("throws JudgeProviderDownError when every candidate fails (total outage)", async () => {
      const calls: string[] = [];
      await expect(
        cascadeOpenAIJudge([P[0], P[1], P[2]], async (m) => {
          calls.push(m);
          throw new Error("model_not_found");
        }),
      ).rejects.toBeInstanceOf(JudgeProviderDownError);
      // every candidate was attempted before giving up
      expect(calls).toEqual([P[0], P[1], P[2]]);
      // nothing was adopted on a total outage
      expect(getAdoptedOpenAIJudge()).toBeNull();
    });

    it("re-throws an auth error immediately without cascading", async () => {
      const calls: string[] = [];
      let caught: unknown;
      try {
        await cascadeOpenAIJudge([P[0], P[1]], async (m) => {
          calls.push(m);
          throw new Error("invalid_api_key: incorrect key");
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBeInstanceOf(JudgeProviderDownError);
      expect((caught as Error).message).toMatch(/invalid_api_key/);
      // stopped after the first candidate — cascading a broken key is pointless
      expect(calls).toEqual([P[0]]);
    });

    it("throws JudgeProviderDownError when given no candidates", async () => {
      await expect(
        cascadeOpenAIJudge([], async () => "never"),
      ).rejects.toBeInstanceOf(JudgeProviderDownError);
    });
  });
});
