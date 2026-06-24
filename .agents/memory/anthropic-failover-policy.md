---
name: Anthropic failover policy — emergency/BYOK-only
description: Anthropic must only be used for permanent OpenAI failures or BYOK sessions, not transient timeouts
---

## The Rule

Anthropic is emergency/BYOK-only in the failover chain. It must NOT be invoked when OpenAI returns a transient error (timeout, 5xx, network blip, fetch failed). Only invoke Anthropic when:

- **(a) Emergency:** OpenAI has a permanent failure — `isCreditExhaustion` is true (credits exhausted / billing error)
- **(b) BYOK:** The session was created with an explicit user-provided Anthropic API key (`ctx.userApiKey && ctx.provider === "anthropic"`)

**Why:** Transient OpenAI errors mean it is temporarily overloaded. Failing over to Anthropic compounds queue congestion (burns a second slot), rarely succeeds if Anthropic is also under load, and blows through the per-session/daily Anthropic budget. The correct response to a timeout is to let the retry loop handle it on OpenAI, or fail the phase cleanly.

## Two Choke-Points (both must be maintained)

**1. `server/lib/runtime/retry-manager.ts` — phase failover loop**

After the `isSessionAnthropicBudgetExhausted` guard, add:
```typescript
if (fallbackProvider === "anthropic" && !isCreditExhaustion) {
  const hasByokAnthropicSession = !!ctx.userApiKey && ctx.provider === "anthropic";
  if (!hasByokAnthropicSession) {
    console.log(`[FAILOVER] ... Skipping Anthropic — transient error, not emergency/BYOK.`);
    continue;
  }
}
```

**2. `server/lib/runtime/final-answer-synthesizer.ts` — synthesis fallback**

After the rung-abort check, before the Anthropic key lookup:
```typescript
const openaiIsTransient = isRetryableProviderError(openaiErr);
const anthropicKey = resolveServerApiKey("anthropic");
if (!anthropicKey || openaiIsTransient) {
  // log + throw
}
```

`isRetryableProviderError` must be imported from `./providers/index`.

**How to apply:** Any future change to the failover chain must preserve both guards. The guards are identified by the `[SYNTHESIS-FALLBACK] Skipping Anthropic` and `[FAILOVER] ... Skipping Anthropic` log messages.
