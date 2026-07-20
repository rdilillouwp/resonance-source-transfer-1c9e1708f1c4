---
name: Bench-runner publicationState + provenance bugs
description: Two systematic bugs in .local/bench-runner.mjs that caused all RESONANCE outputs to be scorer-ineligible; fixed post-2427.
---

## Bug 1 — publicationState wrong field path (FIXED)

The public-response endpoint returns `{ publicResponse: {...}, artifactDocument: {...}, publication: {...} }`.
The `publicationState` field lives at `pubResp.publicResponse.publicationState`, NOT at `pubResp.publicationState` (top level).

Old code read `pubResp?.publicationState` which is always `undefined`, so every output file stored `publicationState: null`.

The scorer's `classifyResonanceExecution` requires `publicationState === "advisory" | "certified"` — null causes `non_public` ineligibility.

**Fix applied:** `pubResp?.publicResponse?.publicationState` in the poll phase.

## Bug 2 — missing provenance field (FIXED)

`validateCollectedArtifact` (called after eligibility check) requires `output.provenance` with:
- `collection_protocol_version`
- `fixtures_version`
- `fixture_hash` — sha256 of stableJson({id, domain, prompt, evaluator_context})
- `prompt_hash` — sha256 of fixture.prompt
- `collector_hash` — sha256 of stableJson({protocol, model, baseline_system_prompt: null, response_is_public_only: true})
- `output_hash` — sha256 of canonicalOutput string

The bench-runner never wrote this field. External model outputs (gpt-5, claude) DID have it from a different collector.

**Fix applied:** Inline provenance helpers (`_sha256`, `_stableJson`, `_buildProvenance`) added to bench-runner; `.local/fixtures-for-provenance.json` generated from COMPETITIVE_FIXTURES as slim data source.

**Regenerate fixtures-for-provenance.json** after fixture additions:
```
npx tsx -e "
  import { COMPETITIVE_FIXTURES } from './scripts/benchmarks/competitive/fixtures';
  import * as fs from 'fs';
  const slim = COMPETITIVE_FIXTURES.map(f => ({ id: f.id, domain: f.domain, prompt: f.prompt, evaluator_context: f.evaluator_context ?? null }));
  fs.writeFileSync('.local/fixtures-for-provenance.json', JSON.stringify(slim, null, 2));
"
```

## Recovery procedure when output files lack provenance / pub state

Use `.local/patch-post2427-outputs.ts` as a template:
1. Query DB for actual `publication_state` per session ID (from `resonance_diagnostics.sessionId`)
2. Call `_buildProvenance(fixtureId, canonicalOutput)` using inline provenance helpers
3. Set `resonance_diagnostics.publicationState` and add `provenance` to the output file
4. Re-run scoring with `--overwrite`

**Why:** The scorer checks two independent gates before scoring: `classifyOutputForScoring` (requires valid pub state in `resonance_diagnostics`) and `validateCollectedArtifact` (requires `provenance` block with matching hashes). Both must pass.

## Part 1B calibration failure

`validateEvidenceQuotations` in `rubric-part1b.ts:373` requires EXACT substring match of quoted evidence. claude-haiku-4-5 paraphrases rather than quotes verbatim, so all calibration cases fail with `fabricated_evidence`. Part 1B cannot be scored when Judge B is claude-haiku-4-5.

**Impact:** Part 1B cells are marked `calibration_failed` but Part 1A scores proceed normally. Report still generates with `official_full` scope but is marked non-publishable.
