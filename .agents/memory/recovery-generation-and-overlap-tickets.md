---
name: Recovery generation fencing and overlap tickets
description: Rules for safe interrupted recovery ownership and optional parallel dispatch.
---

Recovery workers must own an immutable, newly claimed execution generation for their complete lifecycle. Every recovery-context persistence operation is generation-conditional; a rejected write is ownership loss and must stop the worker.

**Why:** A read-then-write check lets a superseded recovery worker mutate the replacement execution. Interrupted recovery needs a parked-row atomic claim, not independent status updates.

**How to apply:** Preserve trusted checkpoint evidence to select resume versus restart, but launch only after the storage claim commits. New optional overlap must persist and revalidate a generation-and-attempt-scoped dependency ticket with complete immutable artifact/prerequisite evidence; any ambiguity takes the serial path.