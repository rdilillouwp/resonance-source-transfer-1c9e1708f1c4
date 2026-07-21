---
name: Bench-runner publicationState field path bug
description: bench-runner reads the wrong API response path for publicationState, causing null values in every collected output file
---

The public-response endpoint (`/api/sessions/:id/public-response`) returns:

```json
{ "publicResponse": { ... }, "artifactDocument": { ... }, "publication": { ... } }
```

The bench-runner reads `pubResp.publicResponse.publicationState` but the actual pub state lives in the `publication` object returned by `publishFromSession(session)`. There is no `publicationState` field inside `publicResponse`.

**Result:** `resonance_diagnostics.publicationState` is always written as `null` in the output file, even though the DB `publication_state` column has the correct value (advisory/certified/failed).

**Impact:** The scorer's `classifyResonanceExecution()` gates on `publicationState === "certified" || "advisory"`, so all RESONANCE outputs appear as `non_public` / `scorable: false`.

**Workaround (verified):** After collection, patch output files by querying the DB directly:
```sql
SELECT id, publication_state FROM sessions WHERE id IN (...collected session IDs...);
```
Then update `resonance_diagnostics.publicationState` in each JSON file. This is legitimate because it corrects the collection bug, not the session result.

**Fix direction:** Change bench-runner to read:
```javascript
const publicationState =
  typeof pubResp?.publication?.publicationState === "string"
    ? pubResp.publication.publicationState
    : typeof pubResp?.publicResponse?.publicationState === "string"
      ? pubResp.publicResponse.publicationState
      : null;
```
