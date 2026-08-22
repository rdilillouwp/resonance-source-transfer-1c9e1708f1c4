---
name: Naturalistic public-delivery provenance
description: Collection and scoring rule for canonical non-deliveries and publication-backed RESONANCE benchmark artifacts.
---

Treat an HTTP 422 from a body-producing public-response endpoint as a typed
canonical non-delivery payload, not automatically as a collection transport
failure. Preserve a terminal `withheld` or `failed` result as visible and
unscored.

For a scoreable RESONANCE result, bind the collected public body to the
owner-authorized output-provenance ledger: publication ID, substantive
publication state, final-body SHA-256, byte length, and seal timestamp must
all cohere before scoring.

**Why:** Public-response intentionally uses HTTP 422 when no authorized body
can be produced. The immutable server ledger is the available authority for
proving that a benchmark body is the sealed public publication rather than raw
synthesis or an alternate candidate.

**How to apply:** Any new benchmark collector must parse the typed 422 response
and retain its terminal classification. Any scorer that accepts RESONANCE
artifacts must reject missing or inconsistent ledger proof. Artifact directories
remain a trusted operator boundary; this check establishes server-ledger
coherence rather than a standalone signed-file system.