---
name: H10 canonical-withhold + finalization live-lock + provider bootstrap fix
description: Commit c330fe4a4 applied from external package onto b479072f9. 28 paths changed. Key new modules and invariants to preserve.
---

# H10 Fix — commit c330fe4a4

**Why:** H10 zero-viable-candidate path had no dedicated canonical terminalizer; sessions could livelock in finalization; provider bootstrap had duplicate probes and wrong quarantine TTL; terminal-writer scanner was scanning artifacts/ trees and failing.

## New modules (must not be deleted or bypassed)
- `server/lib/runtime/no-viable-candidate-terminalizer.ts` — THE canonical H10 terminalizer; used by H10, canonical finalization re-entry, and watchdog branch F
- `server/lib/runtime/no-viable-candidate.ts` — H10 zero-inventory detection
- `server/lib/runtime/read-time-diagnostic-dedupe.ts` — per-state-fingerprint dedup for synthesis_arbitration_trace and publication_deferred_unsealed

## Key invariants introduced
- H10 zero-candidate ALWAYS routes through no-viable-candidate-terminalizer; no raw sessions-table fallback
- Terminalizer writes: status=knowledge_gap, publicationState=withheld, publicationReasonCode=WITHHELD_EMPTY_OR_INVALID, withholdReason=NO_VIABLE_PHASE_CANDIDATES
- Watchdog branch F and canonical finalization re-entry share the SAME terminalizer — any new finalization path that handles no-viable must use it too
- Durable no-viable evidence recovered BEFORE generic liveness skip
- Provider startup probe is shared (one probe, not two); settled snapshot prevents duplicate delayed probe
- Rate-limit quarantine default: 90s (covers 60–90s backoff range)
- Default long-reasoning timeout: 180s; Gemini accepts GEMINI_PROVIDER_CALL_TIMEOUT_MS override without silently reducing default
- terminal-writer scanner excludes artifacts/bundles trees; exits 0 on clean HEAD

## Verification passed
- 47/47 static contracts
- tsc --noEmit clean
- Production build: 3396 modules complete
- 36 unit files / 327 tests
- 1 contract file / 7 tests
- 4 integration files / 12 tests
- Collective routing contract PASS
- Terminal-writer scanner: OK (exit 0)

**How to apply:** If needed, rollback script is in the original ZIP at attached_assets/. ROLLBACK_FIX.sh restores exact b479072f9 preimages.
