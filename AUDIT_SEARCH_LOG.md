# AUDIT_SEARCH_LOG — Task #1208

Reproducible search-term log for the protocol-invariant audit. Every search below is a `ripgrep` invocation that can be re-run from the repo root. The audit was conducted on 2026-04-30 against `HEAD`.

All searches were run with `-t ts` (TypeScript only), `-g '!node_modules'`, and `-g '!dist'`. Test fixtures were excluded with `-g '!**/*.test.ts'` for the runtime-divergence sweeps and INCLUDED for the negative-evidence sweep on contract tests.

> Two sweeps were narrowed to specific directories rather than repo-wide because the call-graph for those invariants is local: the protocol engine lives under `server/lib/runtime/`, the publication path under `server/lib/runtime/output/`, the access policy under `server/lib/admin-access-control/`, and the validation harness under `scripts/audit/` and `scripts/qa/`. Those directories are listed explicitly in each command.

---

## Step 1 — Mode-divergence sweep

Goal: prove (or disprove) that no module forks on `executionMode | isAdminRun | isTestRun | manualOverride` inside the protocol path.

```bash
# 1.1 — explicit mode flags
rg -n -t ts -g '!**/*.test.ts' \
  '\b(executionMode|isTestRun|isAdminRun|isAdmin|manualOverride)\b' \
  server/lib/runtime server/routes.ts server/lib/admin-access-control

# 1.2 — benchmark-mode signals
rg -n -t ts -g '!**/*.test.ts' \
  '\b(benchmark|isBench|isAdmin)\b' \
  server/lib/runtime server/lib/admin-access-control

# 1.3 — generic force / bypass terms
rg -n -t ts -g '!**/*.test.ts' \
  '\b(force|bypass|VALIDATION_BYPASS)\w*\b' \
  server/lib/runtime server/routes.ts server/lib/admin-access-control

# 1.4 — confirm validator does take an admin-test-mode lever
rg -n -t ts -g '!**/*.test.ts' '\bisAdminTestMode\b' server

# 1.5 — confirm test-mode executor is the only writer of isAdminRun:true
rg -n -t ts -g '!**/*.test.ts' 'isAdminRun:\s*true' server
```

**Findings produced:** F-001 (P1), F-006 (OK), F-009 (OK).

---

## Step 2 — Answer-source-drift sweep

Goal: locate every site that touches the candidate fields for the published answer body and confirm the gate is the sole arbiter.

```bash
# 2.1 — count all candidate-field hits (sanity bound)
rg -n -t ts -g '!**/*.test.ts' \
  '\b(standardOutput|protocolOutput|synthesizedOutput|finalAnswer|finalPublicAnswer|publicResponse\.answer|terminalOutcome|getProtocolAnswer|extractProtocolAnswer)\b' \
  server/lib/runtime server/routes.ts server/storage.ts server/lib/admin-access-control \
  | wc -l
# → 844 (informational)

# 2.2 — every standardOutput touchpoint
rg -n -t ts -g '!**/*.test.ts' 'standardOutput' \
  server/lib/runtime server/routes.ts server/storage.ts server/lib/admin-access-control

# 2.3 — verify nothing in routes.ts surfaces synthesizedOutput directly to a response
rg -n -t ts 'res\.json.*synthesizedOutput|synthesizedOutput.*res\.json' server/routes.ts
# → 0 hits
```

**Findings produced:** F-002 (P1), F-007 (OK), F-010 (OK).

---

## Step 3 — Gate-bypass sweep

Goal: confirm `truthIntegrityGate`, `assemblePublicResponse`, `buildPublicResponseForSession`, and `buildWithheldFinalAnswer` are reached by every public answer path.

```bash
# 3.1 — call sites of the canonical builders
rg -n -t ts -g '!**/*.test.ts' \
  '\b(truthIntegrityGate|buildWithheldFinalAnswer|assemblePublicResponse|buildPublicResponseForSession)\b' \
  server/lib/runtime server/routes.ts shared

# 3.2 — count of publication-state references
rg -n -t ts -g '!**/*.test.ts' \
  '(buildPublicResponseForSession|assemblePublicResponse|buildWithheldFinalAnswer|truthIntegrityGate|publication_state|publicationState|chosenSource)' \
  server/lib/runtime server/routes.ts server/storage.ts server/lib/admin-access-control shared \
  | wc -l
# → 465 (informational)

# 3.3 — direct check that the gate / finalization files have no mode forks
rg -n -t ts \
  '(executionMode|isAdmin|isTest|admin|benchmark)' \
  server/lib/runtime/finalization-gate.ts
# → 0 hits

rg -n -t ts \
  '(executionMode|isAdmin|isTest|admin|benchmark|forceDe)' \
  server/lib/runtime/output/public-response-for-session.ts
# → 0 hits

# 3.4 — assert-pipeline-invariants legacy bypass
rg -n -t ts \
  '(executionMode|isAdmin|isTest|hasBypass)' \
  server/lib/runtime/output/assert-pipeline-invariants.ts
```

**Findings produced:** F-002 (P1), F-007 (OK), F-008 (OK).

---

## Step 4 — Test-contamination & live-validation sweep

Goal: verify that production validation harnesses use public HTTP and identify any harness that reads DB / internal helpers instead.

```bash
# 4.1 — known token / base-URL identifiers
rg -n -t ts \
  '\b(LIVE_BASE_URL|QA_BASE_URL|VALIDATION_BYPASS_SECRET|VALIDATION_BYPASS_TOKEN|X-Validation-Bypass)\b' \
  server scripts shared

# 4.2 — any localhost URL in the validation surface
rg -n -t ts -g '!**/*.test.ts' \
  '(localhost|127\.0\.0\.1|replit\.dev)' scripts

# 4.3 — direct DB reads from the QA / audit scripts
rg -n -t ts -g '!**/*.test.ts' \
  '(storage\.getSession|executeSql|db\.select)' scripts

# 4.4 — ip_bans / rate-limit surface
rg -n -t ts -g '!**/*.test.ts' \
  '(ip_bans|ipBans|rate.?limit|Retry-After)' server
```

**Findings produced:** F-004 (P2), F-005 (P2), F-009 (OK).

---

## Step 5 — Admin-access-control & visibility sweep

Goal: confirm every admin-only route is registered in the inventory and confirm the public serializer's allowlist is correct.

```bash
# 5.1 — admin force-* endpoints registered
rg -n 'api/(admin/)?sessions/:id/(force-resume|force-fail|override-hardlock|unstick)' \
  server/lib/admin-access-control/route-inventory.ts

# 5.2 — public serializer allowlist surface
rg -n 'SESSION_VIEW_ALLOWED_KEYS|REPORT_METADATA_ALLOWED_KEYS|validateNoAdminLeak' \
  server/lib/admin-access-control/public-serializers.ts \
  server/lib/admin-access-control/validators.ts

# 5.3 — forcePublicView lane
rg -n 'forcePublicView|forcePublic' server/routes.ts
```

**Findings produced:** F-003 (P2), F-009 (OK), F-010 (OK).

---

## Step 6 — Negative-evidence searches (proof of absence)

```bash
# 6.1 — isTestRun is referenced nowhere
rg -n -t ts -g '!**/*.test.ts' '\bisTestRun\b' server shared
# → 0 hits

# 6.2 — manualOverride is referenced nowhere
rg -n -t ts '\bmanualOverride\b' server shared scripts
# → 0 hits

# 6.3 — no execution-mode forking inside the gate
rg -n -t ts 'executionMode' \
  server/lib/runtime/output/public-response-for-session.ts \
  server/lib/runtime/finalization-gate.ts \
  server/lib/runtime/output/assert-pipeline-invariants.ts
# → 0 hits across all three files
```

---

## Reproducibility

To re-run the entire audit verbatim, execute:

```bash
# from the repo root
bash <<'BATCH'
set -euo pipefail
echo "=== STEP 1 ==="
rg -n -t ts -g '!**/*.test.ts' '\b(executionMode|isTestRun|isAdminRun|isAdmin|manualOverride)\b' server/lib/runtime server/routes.ts server/lib/admin-access-control
echo "=== STEP 2 ==="
rg -n -t ts -g '!**/*.test.ts' 'standardOutput' server/lib/runtime server/routes.ts server/storage.ts server/lib/admin-access-control
echo "=== STEP 3 ==="
rg -n -t ts -g '!**/*.test.ts' '\b(truthIntegrityGate|buildWithheldFinalAnswer|assemblePublicResponse|buildPublicResponseForSession)\b' server/lib/runtime server/routes.ts shared
echo "=== STEP 4 ==="
rg -n -t ts '\b(LIVE_BASE_URL|QA_BASE_URL|VALIDATION_BYPASS_SECRET|VALIDATION_BYPASS_TOKEN|X-Validation-Bypass)\b' server scripts shared
echo "=== STEP 5 ==="
rg -n 'forcePublicView|forcePublic' server/routes.ts
echo "=== STEP 6 (negative evidence) ==="
rg -n -t ts -g '!**/*.test.ts' '\bisTestRun\b' server shared || true
rg -n -t ts '\bmanualOverride\b' server shared scripts || true
BATCH
```

Output deltas between this audit and a future re-run indicate either a new finding to triage or remediation of an existing one.
