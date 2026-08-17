# RESONANCE Current-HEAD Readiness

- Generated: 2026-08-17T07:56:46.057Z
- HEAD: 6917d748717391928133e58eba044885c3d1b343
- Tree: 9ddec6db6b4c0b97bcca04d406cfc8a184a5c7c8
- Source fingerprint: e99abce6abc1dcc980c9776d8b5a5899bf15b1fc4ee7cd1c601084ba425b5f97
- Repository clean: **YES**
- Overall: **NOT_READY**
- Runtime canary: **FAILED**
- Three-fixture pilot: **NOT_RUN**
- Full benchmark: **NOT RUN BY DESIGN**

## Blocking gates

- unit_tests
- contract_tests
- integration_tests
- runtime_canary:FAILED
- benchmark_pilot:NOT_RUN

## Static gates

- typecheck: PASS (exit 0)
- build: PASS (exit 0)
- unit_tests: FAIL (exit 1)
- contract_tests: FAIL (exit 1)
- integration_tests: FAIL (exit 1)
- quality_gate_persistence: PASS (exit 0)
- scoring_authority_smoke: PASS (exit 0)
- terminal_writer_uniqueness: PASS (exit 0)
- watchdog_path_verification: PASS (exit 0)
- watchdog_raw_write_audit: PASS (exit 0)

## Runtime evidence

Session: 44885; publication: advisory; distinct completed phases: 8/33; raw phase-pass receipts: 11; semantic reruns: 3; collective status: partial_phase_failure.

## Pilot evidence

No valid fresh pilot manifest.
