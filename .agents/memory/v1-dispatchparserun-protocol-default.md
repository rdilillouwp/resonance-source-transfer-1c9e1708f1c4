---
name: v1-routes dispatchParseRun ignores requested protocolId
description: Known gap in the v1 enterprise API session-dispatch path where the protocol used for a run is not resolved from the caller's request.
---

`dispatchParseRun` in `server/v1-routes.ts` (~line 1228) always resolves the protocol to run via `const protocols = await storage.getProtocols(); const protocol = protocols[0];` — it never looks up the protocol by a `protocolId` supplied in the v1 API request. This means the phaseRoute/phaseIds ARE correctly read from the resolved protocol and passed through to `runSessionToCompletion` (that half of the original claim is true), but which protocol gets used is not caller-controlled.

**Why this matters:** if more than one protocol is ever registered (e.g. during a protocol migration/rollout), v1 API callers cannot select a non-default protocol version, and there is no validation that a requested `protocolId` actually exists before dispatch.

**How to apply:** not yet fixed — the fix would need to accept and validate a `protocolId` from the v1 request body/params and use `storage.getProtocol(protocolId)` instead of `protocols[0]`, which touches the public v1 API contract and needs its own scoped task rather than an opportunistic fix.
