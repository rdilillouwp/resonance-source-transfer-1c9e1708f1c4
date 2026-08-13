import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  managed: vi.fn(),
  direct: vi.fn(),
  constructed: [] as Array<{ apiKey?: string; baseURL?: string }>,
}));

vi.mock("openai", () => ({
  default: class MockOpenAI {
    private readonly handler: ReturnType<typeof vi.fn>;
    readonly chat: {
      completions: {
        create: (body: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
          withResponse: () => Promise<unknown>;
        };
      };
    };

    constructor(options: { apiKey?: string; baseURL?: string }) {
      state.constructed.push(options);
      this.handler = options.baseURL ? state.managed : state.direct;
      this.chat = {
        completions: {
          create: (body, requestOptions) => ({
            withResponse: () => this.handler(body, requestOptions),
          }),
        },
      };
    }
  },
}));

const ORIGINAL_ENV = { ...process.env };

function restoreEnv(): void {
  for (const key of [
    "AI_INTEGRATIONS_OPENAI_API_KEY",
    "AI_INTEGRATIONS_OPENAI_BASE_URL",
    "OPENAI_API_KEY",
    "OpenAI",
    "PROVIDER_CALL_TIMEOUT_MS",
  ]) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

function success(model: string) {
  return {
    data: {
      id: "response-direct",
      model,
      choices: [{
        message: { content: "same strongest model succeeded", refusal: null },
        finish_reason: "stop",
      }],
      usage: { prompt_tokens: 3, completion_tokens: 4 },
    },
    response: {
      headers: {
        get: (name: string) => name === "x-request-id" ? "direct-request-id" : null,
      },
    },
  };
}

describe("OpenAI managed credential same-model fallback", () => {
  beforeEach(() => {
    restoreEnv();
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "managed-key";
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://managed.example/v1";
    process.env.OPENAI_API_KEY = "direct-key";
    process.env.PROVIDER_CALL_TIMEOUT_MS = "5000";
    state.managed.mockReset();
    state.direct.mockReset();
    state.constructed.length = 0;
    vi.resetModules();
  });

  afterEach(() => {
    restoreEnv();
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("retries the exact strongest model through the direct credential when the managed gateway lacks model access", async () => {
    state.managed.mockRejectedValue(
      Object.assign(new Error("You do not have access to model gpt-5"), { status: 403 }),
    );
    state.direct.mockImplementation(async (body: { model?: string }) => success(body.model ?? "unknown"));

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    const result = await callOpenAI(
      [{ role: "user", content: "test" }],
      "gpt-5",
      128,
    );

    expect(state.managed).toHaveBeenCalledTimes(1);
    expect(state.direct).toHaveBeenCalledTimes(1);
    expect(state.managed.mock.calls[0][0].model).toBe("gpt-5");
    expect(state.direct.mock.calls[0][0].model).toBe("gpt-5");
    expect(result.model).toBe("gpt-5");
    expect(result.output).toBe("same strongest model succeeded");
  });

  it("surfaces the direct credential's failure so the outer canonical waterfall can demote only after both credential paths fail", async () => {
    state.managed.mockRejectedValue(
      Object.assign(new Error("model_not_found: gpt-5"), { status: 404 }),
    );
    state.direct.mockRejectedValue(
      Object.assign(new Error("model_not_found: gpt-5"), { status: 404 }),
    );

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    await expect(callOpenAI(
      [{ role: "user", content: "test" }],
      "gpt-5",
      128,
    )).rejects.toThrow(/model_not_found/);

    expect(state.managed).toHaveBeenCalledTimes(1);
    expect(state.direct).toHaveBeenCalledTimes(1);
  });


  it("preserves managed model-unavailable classification when the optional direct credential is invalid", async () => {
    const managedError = Object.assign(new Error("model_not_found: gpt-5"), { status: 404 });
    state.managed.mockRejectedValue(managedError);
    state.direct.mockRejectedValue(
      Object.assign(new Error("invalid direct credential"), { status: 401 }),
    );

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    await expect(callOpenAI(
      [{ role: "user", content: "test" }],
      "gpt-5",
      128,
    )).rejects.toThrow(/model_not_found/);

    expect(state.managed).toHaveBeenCalledTimes(1);
    expect(state.direct).toHaveBeenCalledTimes(1);
  });

  it("preserves managed empty output when the optional direct credential fails so the outer waterfall can demote within OpenAI", async () => {
    state.managed.mockResolvedValue({
      data: {
        id: "managed-empty",
        model: "gpt-5",
        choices: [{ message: { content: "", refusal: null }, finish_reason: "stop" }],
        usage: { prompt_tokens: 3, completion_tokens: 0 },
      },
      response: { headers: { get: () => "managed-request-id" } },
    });
    state.direct.mockRejectedValue(
      Object.assign(new Error("invalid direct credential"), { status: 401 }),
    );

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    const result = await callOpenAI(
      [{ role: "user", content: "test" }],
      "gpt-5",
      128,
    );

    expect(state.managed).toHaveBeenCalledTimes(1);
    expect(state.direct).toHaveBeenCalledTimes(1);
    expect(result.output).toBe("");
    expect(result.model).toBe("gpt-5");
  });

  it("retries the exact strongest model through the direct credential when the managed gateway returns empty output", async () => {
    state.managed.mockResolvedValue({
      data: {
        id: "managed-empty",
        model: "gpt-5",
        choices: [{ message: { content: "", refusal: null }, finish_reason: "stop" }],
        usage: { prompt_tokens: 3, completion_tokens: 0 },
      },
      response: { headers: { get: () => "managed-request-id" } },
    });
    state.direct.mockImplementation(async (body: { model?: string }) => success(body.model ?? "unknown"));

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    const result = await callOpenAI(
      [{ role: "user", content: "test" }],
      "gpt-5",
      128,
    );

    expect(state.managed).toHaveBeenCalledTimes(1);
    expect(state.direct).toHaveBeenCalledTimes(1);
    expect(state.direct.mock.calls[0][0].model).toBe("gpt-5");
    expect(result.output).toBe("same strongest model succeeded");
  });

});
