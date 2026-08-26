---
name: Replit port mappings and exact benchmark receipts
description: A temporary server on an unmapped port can create an automatic configuration commit that invalidates exact-source release evidence.
---

A detached disposable server that listens on an unmapped port can cause Replit to add a port mapping to `.replit` and create a bookkeeping commit on the primary branch. That changes the branch head and tree, so an exact-head benchmark receipt from the pre-commit source correctly fails release-source identity validation.

**Why:** Release evidence intentionally binds the benchmark commit, Git tree, and source fingerprint to the release target. Treating an automatic configuration commit as equivalent would undermine that guarantee.

**How to apply:** Stop disposable benchmark servers before final validation and avoid publishing automatic port-mapping commits. If one appears after a benchmark, do not rewrite branch history or weaken receipt checks; the release target must be re-established through an authorized, matching evidence run.