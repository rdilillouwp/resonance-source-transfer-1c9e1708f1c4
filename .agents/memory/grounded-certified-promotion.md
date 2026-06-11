---
name: grounded_certified post-finalization promotion
description: Architecture of the web grounding promotion from certified → grounded_certified in the finalization gate
---

**Promotion model:**
- `persistTerminalOutcome` writes `publication_state = 'certified'` atomically as usual.
- AFTER that write returns, the finalization gate runs a grounding block that:
  1. Calls `fetchWebEvidence(userInput, byokKeys)` from `web-grounding.ts`
  2. If ≥1 evidence item returned, calls `storage.updateSessionWebGrounding(sessionId, evidence)`
  3. `updateSessionWebGrounding` does a direct targeted UPDATE: `publication_state = 'grounded_certified', web_evidence_snapshot = evidence`
  4. Returns `_finalPublicationState = "grounded_certified"` to caller
- All failures in the grounding block are non-fatal (console.warn + no throw)

**Key design decisions:**
- Bypasses `assertValidPublicationOutcome` intentionally — the promotion is a post-hoc upgrade of an already-valid certified session; running the assertion again would fail because grounded_certified never goes through the full V2 pipeline input validation.
- `publicationStateToDeliveryState("grounded_certified")` → `"delivered_grounded_certified"` (distinct from "delivered_certified") so the UI badge can distinguish it.
- `publicationStateToSessionStatus("grounded_certified")` → `"completed"` (same as certified).
- `publicationStateToFinalStatus("grounded_certified")` → `{ finalStatus: "certified", outputStatus: "delivered" }` (same internal signals).
- Evidence stored as JSONB array: `[{ url, title, snippet, retrievedAt }]`

**Controlled by:** `WEB_GROUNDING_ENABLED` env flag (default OFF). Use `isWebGroundingEnabled()` named export (not `featureFlags.webGroundingEnabled` getter — TS inference gap on large object).

**Why post-finalization:** Web search is IO-bound and non-deterministic. Running it after the core session is already committed means any grounding failure leaves the session as "certified" (not broken). Grounding is strictly additive.
