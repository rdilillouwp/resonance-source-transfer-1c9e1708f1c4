---
name: Live-load benchmark concurrency
description: Defines what counts as concurrency when a benchmark is meant to represent real production users.
---

A production-representative benchmark must count only simultaneous live RESONANCE sessions as user concurrency. Frozen answers and external comparison-model calls must not occupy those live-user slots. Use a continuously refilled worker pool rather than fixed batches that wait for the slowest member.

**Why:** Mixing historical regression entries and competitor jobs into the same concurrency batches can leave only one live RESONANCE session active, which does not represent actual user traffic.

**How to apply:** Keep historical/frozen regression separate. For live-user validation, use live prompts through the production RESONANCE endpoint and refill each slot immediately when a session finishes. Collect comparison answers and perform judging outside the live-user pool.