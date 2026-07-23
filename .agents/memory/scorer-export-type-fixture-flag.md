---
name: Scorer interface re-export and --fixture flag format
description: Two score-track1.ts usage rules: export type for interface re-exports; --fixture must be comma-separated not repeated.
---

## export type for TypeScript interface re-exports

**Rule:** When re-exporting a TypeScript `interface` or `type` from a module, always use `export type { Name }` not `export { Name }`.

**Why:** TypeScript interfaces are erased at compile time. ESM module resolution in Node.js cannot find the runtime binding for a plain `export { InterfaceName }` and throws `SyntaxError: The requested module './X' does not provide an export named 'InterfaceName'` even though the interface IS present in the source file. `export type { Name }` is stripped by the TypeScript compiler correctly.

**How to apply:** In score-track1.ts line 876 (and any future re-export of `FixtureHashMismatch`), use:
```typescript
export type { FixtureHashMismatch } from "./provenance";
export { verifyFixtureSnapshotsAgainstCurrentHead } from "./provenance";
```
Not a combined `export { FixtureHashMismatch, verifyFixtureSnapshotsAgainstCurrentHead }`.

---

## --fixture flag format

**Rule:** `--fixture` in score-track1.ts uses `getArg()` which takes the **last** occurrence of the flag. Multiple `--fixture a --fixture b --fixture c` only uses `c`.

**How to apply:** Pass all fixture IDs comma-separated in a single flag: `--fixture rel-01,rel-02,rel-03,eth-02,eth-03,car-01,car-02`

---

## Manifest completeness for report generation

**Rule:** The scorer overwrites `track1-run-manifest.json` each run with only the fixtures from that invocation. The report generator reads the manifest to determine the expected fixture set. If the final scorer run only covers 2 fixtures, the report only sees those 2.

**How to apply:** After scoring fixtures in batches (due to timeout), always do a final full-fixture `--fixture all,ids,here` run so all cells REUSE and the manifest includes every fixture. Only then run `report.ts`.

---

## Provenance hash recomputation for manually-written output files

**Rule:** Manually-written RESONANCE output files must have all 5 provenance fields set correctly using the actual functions from provenance.ts:
- `fixture_hash` = `fixtureHash(fixture)` = sha256(stableJson({id, domain, prompt, evaluator_context}))
- `prompt_hash` = `sha256(fixture.prompt)`
- `collector_hash` = `collectionFingerprint("resonance")` = sha256(stableJson({protocol, model, baseline_system_prompt, response_is_public_only}))
- `output_hash` = `outputHash(output)` = sha256(output.deliveredAnswer ?? output.output)
- `collection_protocol_version` = COLLECTION_PROTOCOL_VERSION (currently "2.0.0")
- `fixtures_version` = FIXTURES_VERSION (currently "1.0.0")

Using sha256 of just the fixture ID string is wrong and will cause "fixture provenance mismatch" INELIGIBLE status.

**How to apply:** Write a small `npx tsx` script that imports the real functions from provenance.ts and fixtures.ts, computes hashes, and patches the output files before running the scorer.
