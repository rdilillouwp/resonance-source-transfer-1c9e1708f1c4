---
name: Default-ON guarantee flag semantics
description: Canonical semantics for truthful-labels guarantee flags after the WS7 default flip, and what every consumer/gate must honor
---

**Rule:** The four truthful-labels guarantee flags (SYNTHESIS_NORMALIZATION_V1, DELIVERY_TIERS_V1, MASTER_COHERENCE_V1, RUNTIME_ATTRIBUTION_ENABLED) are DEFAULT ON in code: unset or empty env ⇒ active; explicit falsy value (0/false/off/no) is a kill switch. AUTHORITATIVE_SYNTHESIS_STATE_V1 remains opt-in (default OFF) but uses the shared truthy grammar (1/true/on/yes), not strict `=== "true"`. ADDITIVE_CAPABILITY_COMPOSITION_V1 joined the default-ON set after a clean real-traffic trial (Task #2267: ON vs OFF routing/publication outcomes were identical; kill switch preserved).

**Why:** Production runs with no flag env vars set; unset⇒OFF silently disabled shipped guarantees in prod while dev had them on. Absence of configuration must never disable a guarantee — only an explicit, gate-visible kill switch may.

**How to apply:**
- Any new guarantee-affecting flag must default ON with the env var as kill switch, documented in feature-flags.ts.
- Both release gates (predeploy-release-gate.ts, release-gate.ts checkFlagSanity) must PASS on unset and BLOCK on explicit falsy for default-ON flags — never block on unset. Keep the two gates in sync.
- Consumers must read active state via the canonical getters in feature-flags.ts, never re-parse env vars locally (a routes.ts endpoint once re-implemented strict parse and diverged).
- Tests that need a flag OFF must set the env var to "0" — deleting the env var now means ON.
- readBoolEnv treats "" as unset (⇒ default), pinned by tests.
