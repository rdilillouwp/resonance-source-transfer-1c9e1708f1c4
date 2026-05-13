> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 32: Multi-Provider AI Architecture, Request Coalescer & Provider Infrastructure
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Multi-Provider Abstraction Layer

**Key implementation files:**
- `server/lib/runtime/providers/openai.ts`
- `server/lib/runtime/providers/anthropic.ts`
- `server/lib/runtime/providers/gemini.ts`
- `server/lib/runtime/providers/index.ts`
- `server/lib/runtime/providers/keepalive-transport.ts`
- `server/lib/runtime/providers/request-fingerprint.ts`
- `server/lib/runtime/providers/coalescer.ts`
- `server/lib/provider-health.ts`

### 1.1 Overview

The system abstracts three distinct AI provider backends (OpenAI, Anthropic, Google Gemini) behind a unified `callModel()` interface. Each provider can be selected independently per phase execution, enabling heterogeneous multi-provider analysis pipelines.

### 1.2 Request Fingerprinting (`request-fingerprint.ts`)

Before any provider call, a deterministic `ProviderRequestFingerprint` is computed:

- `hash`: SHA-256 of (provider_key, model_key, system_prompt, user_messages, max_tokens, temperature) — canonical fingerprint of the full request
- `provider_key`: Which AI provider will serve the call
- `model_key`: Specific model version
- `phase_id`: Which protocol phase originated the call
- `subcall_type`: Sub-classification within a phase
- `attempt`: Retry attempt number

The fingerprint is used by the coalescer (below) to identify duplicate in-flight requests.

### 1.3 In-Flight Request Coalescer (`coalescer.ts`)

A transport-layer deduplication layer that prevents duplicate upstream AI calls during concurrent phase execution:

**Core mechanism:**
- When two identical requests (by fingerprint hash) are concurrently in flight, the second caller joins the first as a **waiter** — receiving the same resolved value or rejection without launching a duplicate upstream call
- "Combine transport, not truth" — coalescing is purely a transport optimization; it never alters AI outputs
- The in-flight map entry is **removed immediately on settlement** — coalescing never spans logically distinct calls that happen to share a fingerprint at different times

**Failure transparency contract:**
- Waiters receive the **same rejection** as the originator — failure transparency is non-negotiable
- Coalescing never masks failures by substituting a fallback

**Kill switches:**
- `BENCH_DISABLE_COALESCING=1` — disables coalescing for benchmark isolation
- `COALESCING_DISABLED=1` — operator runtime override

**Structured telemetry:**
- Counters: `totalCalls`, `originatorCalls`, `coalescedWaiters`, `coalescedExecutions`, `maxWaitersForOneExecution`, `killSwitchBypassed`, `unfingerprintedBypassed`
- Optional per-call JSON telemetry log (enabled by `PROVIDER_COALESCER_LOG=1`)
- `getCoalescerMetrics()` returns live snapshot without mutating state

**Unfingerprinted bypass**: Calls without a fingerprint bypass coalescing entirely and launch independently.

### 1.4 Keepalive Transport (`keepalive-transport.ts`)

An HTTP transport layer that maintains persistent connections to AI provider endpoints, reducing per-request connection overhead and improving latency for sequential phase execution.

### 1.5 Provider Health Monitor (`provider-health.ts`)

Monitors AI provider availability in real-time:
- Per-provider health status (healthy/degraded/unavailable)
- Response latency tracking
- Error rate monitoring
- Admin-visible health status displayed in the system status bar

### 1.6 Phase Reuse Cache (`phase-reuse-cache.ts`)

Same-session phase result reuse on retry/resume with formal cache key semantics:

**Formal cache key components:**
- `session_id`, `phase_id`, `input_hash`, `dependency_hash`
- `prompt_version`, `validator_version`, `phase_logic_version`
- `handoff_version` (inter-phase schema version)
- `provider_key`, `route_type`

**Cache invariants:**
- Reuse ONLY when every component of the key matches — no partial matching
- **Cascade invalidation**: changing an upstream phase wipes that phase and all downstream phases
- **Output integrity check**: `outputHash = sha256(output)` verified before reuse to detect tamper/drift
- **Process-local, same-session scope**: no cross-session reuse; entries dropped on finalization or restart

**Version tags** (exported constants):
- `PROMPT_VERSION`, `VALIDATOR_VERSION`, `PHASE_LOGIC_VERSION` — bumping any tag forces invalidation of all entries stamped with prior value

**Metrics tracked per session**: `reuseSavedMs`, `totalHits`, `totalMisses`

### 1.7 BYOK Sidecar (`byok-sidecar.ts`)

Bring-Your-Own-Key support for Anthropic and Gemini:
- Keys stored exclusively in browser `sessionStorage` — never persisted server-side
- Injected into provider calls via a sidecar mechanism that does not enter the audit log
- BYOK sessions clearly labeled; key material isolated from the canonical proof chain

---

## 2. Permission Matrix (Runtime) (`server/lib/runtime/permission-matrix.ts`)

### 2.1 Two-Tier Execution Mode System

The runtime permission matrix defines capabilities that differ between `user` and `admin` execution modes:

**User permissions (all false):**
- `can_bypass_protocol_isolation`: false
- `can_run_recursive_restart_tests`: false
- `can_override_phase1_hardlock`: false
- `can_override_symbolic_contamination`: false
- `can_override_section0_violation`: false
- `can_override_legal_safety_failure`: false
- `can_view_founder_layers`: false
- `can_run_stress_tests`: false
- `can_access_diagnostics`: false
- `can_override_any_hardlock`: false

**Admin permissions**: All flags `true`.

### 2.2 Hardlock Breach Classification

`classifyHardlockBreachType(breachType)` maps breach codes to the specific permission flag required to override:
- `SYMBOLIC_CONTAMINATION` → `can_override_symbolic_contamination`
- `SECTION_0_VIOLATION` → `can_override_section0_violation`
- `LEGAL_SAFETY_FAILURE` → `can_override_legal_safety_failure`
- Any other → `can_override_any_hardlock`

### 2.3 Novelty

The runtime permission matrix with **hardlock-code-specific override permissions** is novel — most AI systems have binary admin/non-admin access; this system maps specific hardlock breach types to specific required override flags.

---

## 3. Provider Telemetry Integration

Every provider call emits structured telemetry covering:
- Provider, model, phase_id, attempt number
- Whether the call was coalesced or originated fresh
- Waiter count at resolution time
- Latency in milliseconds
- Success/failure outcome

This creates a complete observability record for every AI call in the pipeline, enabling per-phase cost attribution and provider performance analysis.

---

## 4. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Request coalescer | In-flight deduplication with failure transparency; kill switch for benchmark isolation |
| Request fingerprint | Deterministic fingerprint of full provider request for transport-layer deduplication |
| Phase reuse cache | Formal 10-component cache key; cascade invalidation; output integrity check before reuse |
| Runtime permission matrix | Hardlock-code-specific override permission flags (not binary admin) |
| Provider health monitor | Per-provider real-time health with admin-visible status |

---

## 5. Attorney Notes

- The request coalescer's **failure transparency contract** (waiters receive the same rejection as the originator) is novel in the context of AI governance — prior art in web caching typically substitutes a fallback on failure, which could mask provider errors.
- The phase reuse cache's **cascade invalidation** (changing upstream output wipes downstream cache entries) is structurally similar to build system dependency tracking applied to AI phase execution — attorney should assess prior art in build cache systems.
- The runtime permission matrix with per-breach-type override flags is worth a dependent claim within the broader execution mode system.
- Trade secret: specific provider routing heuristics and per-phase provider assignment logic should not be disclosed verbatim.
