import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENAI_DEFAULT_MODEL } from "../../server/lib/runtime/providers/model-defaults";

const state = vi.hoisted(() => ({
  direct: vi.fn(),
  requests: [] as Array<Record<string, unknown>>,
}));

vi.mock("openai", () => ({
  default: class MockOpenAI {
    readonly chat: { completions: { create: (body: Record<string, unknown>, options?: { signal?: AbortSignal }) => unknown } };

    constructor() {
      this.chat = {
        completions: {
          create: (body, options) => {
            state.requests.push(body);
            const response = state.direct(body, options);
            return body.stream ? response : { withResponse: () => response };
          },
        },
      };
    }
  },
}));

const originalKey = process.env.OPENAI_API_KEY;

describe("OpenAI streaming aggregation", () => {
  beforeEach(() => {
    process.env.OPENAI_API_KEY = "operator-key";
    state.direct.mockReset();
    state.requests.length = 0;
    vi.resetModules();
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("aggregates streamed content and reports only non-empty text deltas", async () => {
    state.direct.mockImplementation(async function* () {
      yield {
        id: "stream-response",
        model: OPENAI_DEFAULT_MODEL,
        choices: [{ delta: { content: "{" }, finish_reason: null }],
      };
      yield {
        id: "stream-response",
        model: OPENAI_DEFAULT_MODEL,
        choices: [{ delta: { content: "" }, finish_reason: null }],
      };
      yield {
        id: "stream-response",
        model: OPENAI_DEFAULT_MODEL,
        choices: [{ delta: { content: "}" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 7, completion_tokens: 2 },
      };
    });

    const { callOpenAI } = await import("../../server/lib/runtime/providers/openai");
    const progress: string[] = [];
    const result = await callOpenAI(
      [{ role: "user", content: "verify" }],
      OPENAI_DEFAULT_MODEL,
      128,
      undefined,
      "byok-key",
      {
        type: "json_schema",
        json_schema: {
          name: "semantic_verification",
          schema: { type: "object" },
          strict: true,
        },
      },
      undefined,
      delta => progress.push(delta),
    );

    expect(result.output).toBe("{}");
    expect(result.promptTokens).toBe(7);
    expect(result.completionTokens).toBe(2);
    expect(result.providerRequestId).toContain("stream-response");
    expect(progress).toEqual(["{", "}"]);
    expect(state.requests[0]).toMatchObject({
      model: OPENAI_DEFAULT_MODEL,
      stream: true,
      stream_options: { include_usage: true },
      response_format: {
        type: "json_schema",
        json_schema: { strict: true },
      },
    });
  });
});