---
name: Bench-runner publicationState field path — FIXED invariant
description: publicationState is top-level in /api/sessions/:id/public-response; reading it from sub-paths is wrong.
---

## Invariant

The public-response endpoint (`/api/sessions/:id/public-response`) returns `publicationState` at the **top level** of the response object:

```json
{ "publicationState": "advisory", "publicResponse": { ... }, "publication": { ... } }
```

**Do not read:**
- `pubResp.publication.publicationState` — wrong (this was a previously documented path; confirmed incorrect)
- `pubResp.publicResponse.publicationState` — wrong (publicResponse sub-object has no publicationState field)

**Correct path:** `pubResp.publicationState`

## Why

The bench-runner previously used the wrong sub-path, causing `resonance_diagnostics.publicationState` to always be written as `null` in output files. This made all RESONANCE outputs appear as `non_public` / `scorable: false` when scored. The DB-patch workaround (querying `publication_state` directly) is now obsolete.

## How to apply

Any script or runner that calls `/api/sessions/:id/public-response` must read `response.publicationState` directly at the top level. Do not descend into `.publication` or `.publicResponse` sub-objects for this field.
