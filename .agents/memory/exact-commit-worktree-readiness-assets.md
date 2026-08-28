---
name: Exact-commit worktrees need ignored readiness assets
description: How to keep exact-deployed benchmark source identity clean across readiness and workflow configuration.
---

An exact-commit benchmark checkout can be source-clean and still lack ignored files required by readiness tests. Readiness and workflow configuration can also create or modify tracked `.replit` content; commit that configuration before opening the benchmark, and republish if the benchmark source identity must exactly match production.

**Why:** Some readiness tests depend on ignored live-session fixture bodies and generated publication files, while the unified runner rejects any dirty working tree. A workflow configuration change after publishing creates a clean but newer source identity, which cannot be used as exact-deployed evidence until production is republished.

**How to apply:** Inventory ignored dependencies used by the readiness suite, hydrate them without tracking them, commit any intentional workflow configuration before readiness, confirm the published health commit matches the benchmark HEAD, and only then launch. Preserve any failed pre-order evidence rather than deleting it.