import { afterEach, describe, expect, it } from "vitest";
import { resolveProviderCallTimeoutMs } from "../../../server/lib/runtime/providers/keepalive-transport";

const ORIGINAL_PROVIDER = process.env.PROVIDER_CALL_TIMEOUT_MS;
const ORIGINAL_GEMINI = process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS;

afterEach(() => {
  if (ORIGINAL_PROVIDER === undefined) delete process.env.PROVIDER_CALL_TIMEOUT_MS;
  else process.env.PROVIDER_CALL_TIMEOUT_MS = ORIGINAL_PROVIDER;
  if (ORIGINAL_GEMINI === undefined) delete process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS;
  else process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS = ORIGINAL_GEMINI;
});

describe("provider-specific call timeout policy", () => {
  it("keeps the shared OpenAI/Anthropic ceiling at 180 seconds", () => {
    delete process.env.PROVIDER_CALL_TIMEOUT_MS;
    delete process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS;
    expect(resolveProviderCallTimeoutMs()).toBe(180_000);
    expect(resolveProviderCallTimeoutMs("openai")).toBe(180_000);
    expect(resolveProviderCallTimeoutMs("anthropic")).toBe(180_000);
  });

  it("does not silently shorten Gemini reasoning by default", () => {
    delete process.env.PROVIDER_CALL_TIMEOUT_MS;
    delete process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS;
    expect(resolveProviderCallTimeoutMs("gemini")).toBe(180_000);
    expect(resolveProviderCallTimeoutMs("openai")).toBe(180_000);
  });

  it("honours explicit provider and Gemini overrides", () => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "120000";
    delete process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS;
    expect(resolveProviderCallTimeoutMs("openai")).toBe(120_000);
    expect(resolveProviderCallTimeoutMs("gemini")).toBe(120_000);

    process.env.GEMINI_PROVIDER_CALL_TIMEOUT_MS = "45000";
    expect(resolveProviderCallTimeoutMs("gemini")).toBe(45_000);
  });
});
