// Task #907 — provider transport optimizations.
//
// Goal: eliminate repeated TLS handshake / TCP setup overhead by reusing
// HTTP connections across provider calls. No prompt content changes; no
// semantics changes.
//
// Notes on Node 20+ runtime:
//   * The OpenAI SDK's modern client uses the platform `fetch`. Node's
//     native fetch is implemented via undici, which already pools and
//     keeps HTTP/1.1 + HTTP/2 connections alive by default. So the
//     practical savings come from (a) using a single shared SDK client
//     instance per credential — already true in `openai.ts` —
//     and (b) avoiding per-call client construction in fan-out paths.
//   * For provider modules that issue raw `fetch()` calls (Anthropic,
//     Gemini), we surface a `keepalive: true` request flag and reuse
//     the global undici dispatcher. The flag is honored by undici and
//     keeps the connection alive past the response body for short bursts.
//
// This module exposes a small `sharedFetchInit` helper so each provider
// adds the same options without duplicating the rationale comment.

let _initialized = false;
let _sharedKeepAlive = true;

function readEnvBool(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  return /^(1|true|on|yes)$/i.test(raw.trim());
}

/**
 * Initialise transport-level optimizations exactly once. Idempotent —
 * safe to invoke from each provider module's top-level scope.
 *
 * Currently a no-op beyond reading the kill switch, because Node's
 * native fetch already pools connections. Reserved for future
 * refinements (custom undici Agent with explicit pool size, HTTP/2
 * sticky sessions, etc.) without forcing every call site to change.
 */
export function initKeepAliveTransport(): void {
  if (_initialized) return;
  _initialized = true;
  _sharedKeepAlive = !readEnvBool("PROVIDER_KEEPALIVE_DISABLED", false);
}

initKeepAliveTransport();

/**
 * Returns the canonical `RequestInit` extension used by every raw-fetch
 * provider module. Centralised so the keep-alive contract has exactly
 * one source of truth.
 */
export function sharedFetchInit(): { keepalive?: boolean } {
  return _sharedKeepAlive ? { keepalive: true } : {};
}

export function isKeepAliveEnabled(): boolean {
  return _sharedKeepAlive;
}
