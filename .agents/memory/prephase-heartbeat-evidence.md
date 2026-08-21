---
name: Pre-phase heartbeat evidence
description: Durable rule for distinguishing timer-only liveness from started phase work.
---

`session-tracker` activity and a fresh root heartbeat are not proof that a phase worker has started. A phase-0 watchdog may recover a run only after an atomic session-generation claim verifies that no active durable phase attempt exists.

**Why:** Controller setup and preflight can be active while a repeating timer writes liveness. Treating that timer as progress can keep an abandoned analysis visible as running forever; a non-atomic read followed by terminalization can instead kill newly started work.

**How to apply:** Preserve active `executing`, `retrying`, or `running` phase attempts. Make a timer-only recovery claim under the same session-row lock and generation fence used by worker writes, and register any root heartbeat with the abort registry so it stops as soon as the claim succeeds.