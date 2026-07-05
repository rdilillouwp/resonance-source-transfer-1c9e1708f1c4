---
name: JSONB "update" setters that merge can't be reused to clear state
description: Why a merge-semantics setter silently fails to reset/clear a JSONB session field, and when a separate overwrite method is needed
---

A storage setter named `updateX(...)` is not automatically a full overwrite — check its merge semantics before assuming it can clear a field. In this codebase, `updateSessionAdaptiveIntelligence` merges the given partial object into the existing JSONB column (so it can only add/change keys), it cannot null out or wipe the column back to empty.

**Why:** A feature that needs to reset session state (e.g. clearing a stale route-family lock and prompt-hash stamp before restarting a session fresh) will silently no-op if it reuses the merge setter — the old locked values keep bleeding through because merge never removes keys.

**How to apply:** Before reusing an existing "update" method to clear/reset a JSONB or object-shaped column, read its implementation to confirm it does a hard overwrite, not a merge. If it merges, add a narrow, purpose-built overwrite method (e.g. `resetSessionAdaptiveIntelligence`) rather than fighting the merge setter — keep the merge setter's contract intact for its existing callers.
