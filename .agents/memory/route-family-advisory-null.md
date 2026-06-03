---
name: routeFamily DB column null for advisory sessions
description: session.routeFamily is only persisted for decision-route sessions; advisory/general sessions carry null there; what to use instead
---

`session.routeFamily` (the DB column) is only written by `updateSessionRouteFamily`, which is called from the route classifier when a session is explicitly classified as a decision-route type. For advisory, general, relationship, and life-advice sessions it is never written — the column stays `null`.

**Why:** The route classifier targets decision-type inputs specifically. General advisory sessions don't trigger the full route-family classification pipeline, so the DB column is never populated.

**How to apply:** When you need the effective route family for any session:
- Check `adaptiveIntelligence.lockedRouteFamily` first — this is set during synthesis for all session types.
- Fall back to `adaptiveIntelligence.routeFamily`.
- Fall back to `session.routeProfile` (the raw profile string — e.g. "standard", "decision", "full").
- `session.routeFamily` is authoritative only when non-null; null means "not explicitly classified."

The sharpening layer uses `routeProfile` (not `routeFamily`), and `resolveRouteFamily("standard") → "decision"` — so standard-route sessions DO get decisiveness enforcement despite having `routeFamily: null` in the DB.

Benchmark diagnostic implication: `resonance_diagnostics.routeFamily` will be `null` for all non-decision advisory sessions. This is expected, not a bug.
