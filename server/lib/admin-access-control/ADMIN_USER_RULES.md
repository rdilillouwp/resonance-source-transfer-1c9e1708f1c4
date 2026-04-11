# Admin/User Mode Rules

This document is the canonical reference for what admins see vs. users, which
components are admin-only, and the rules any future feature must follow when
touching the admin/user boundary.

---

## The Core Rule

The protocol runs **identically** for both admins and users. There is no
separate protocol, no alternate execution path, and no different phase logic
for admins. Admins see the same protocol results as users — they additionally
see raw diagnostic data, internal system artifacts, and execution internals
that are stripped from user-facing responses.

---

## What Users See (public-serialized output)

Users receive synthesized, safety-checked output produced by the protocol:

- `standardOutput` — the standard AI response
- `protocolOutput` — the synthesized protocol decision (via `publicDecisionOutput`
  or `synthesizedOutput`; raw phase output is never exposed)
- `integrityScore` — numeric score derived from protocol execution
- `certificationTier` — tier label (e.g., "standard", "enhanced")
- `completedCount` / `routePhaseCount` — phase progress counts
- `phaseTimeline` — phase state entries with state labels only (no raw output)
- `hardlockReason` — human-readable reason when a hardlock occurs
- `autoCorrected` / `autoCorrectionNote` — self-correction signal (public form)
- `trustSignals` / `selfCorrectionReport` — public trust metadata
- `proof` — cryptographic proof payload
- `outputStatus` / `deliveryState` / `reportState` / `reportSummary` — delivery info
- Objective scores: `verdict`, `baseline`, `protocol`, `decisiveFactors`, `score`, `outcome`
- `certificationTier`, `routeDepthLabel`, `displayMode`

---

## What Admins Additionally See

Admins see everything users see, **plus** raw internal diagnostic data:

- **Raw phase outputs** — the literal LLM output for each phase execution
- **Execution trace internals** — `selectionTrace`, `candidateConstraints`,
  `discardedConstraints`, `eliminationRounds`, `winningCriterion`, etc.
- **Phase-level status codes** — `phaseId`, raw `phaseRoute`, internal phase labels
- **Behavioral signals** — behavioral resonance data, resonance patterns,
  evidence credibility, adaptive intelligence raw fields
- **System artifacts** — output bundle with `validationResult`, `isolationCheck`,
  `auditLog`, `asset`, `literalObservation`, `symbolicInterpretation`, etc.
- **Provider controls** — ability to view/change provider routing, shielded settings
- **Constraint selection details** — full decision trace including discarded constraints
- **Admin trace in AnalysisSpine** — session ID, phase counts, retry counts
- **All admin-only API routes** — any route under `/api/admin/` or flagged
  `admin-only` in `route-inventory.ts`

---

## Admin-Only Components (Frontend)

The following UI components must only be rendered when `isAdmin === true`:

| Component | File | What It Shows |
|---|---|---|
| `SystemModeArtifacts` | `system-mode.tsx` | Output bundle internals (validation, isolation, audit log, etc.) |
| `RawPhaseOutputs` | `system-mode.tsx` | Raw per-phase LLM output text |
| `ExecutionTracePanel` | `execution-panels.tsx` | Execution trace / constraint selection internals |
| Admin trace section in `AnalysisSpine` | `AnalysisSpine.tsx` | Session ID, raw phase counts, retries |
| `ProviderPanel` (admin form) | `provider-panel.tsx` | Provider routing controls |

---

## Admin-Only API Routes

Routes marked `admin-only` in `route-inventory.ts` enforce admin authentication
via `requireAdminToken` or `requireAdminAccount`. They include:

- `/api/sessions/:id/phases` — raw phase execution data (not sanitized)
- `/api/sessions/:id/logs` — full audit log with raw outputs
- `/api/admin/sessions/:id/full-export` — full session export
- `/api/admin/sessions/:id/content` — raw session content
- `/api/admin/sessions/:id/constraint-selection` — constraint decision trace
- All other `/api/admin/...` routes

Public-serialized equivalents exist for user-facing data:

- `/api/public/sessions/:id/phases` — sanitized phase outputs (users)
- `/api/public/status/:id` — sanitized status (users)
- `/api/public/session/:id/view` — synthesized session view (users)

---

## Session Ownership Rules

A session is owned by the user who created it. Ownership is verified by either:

1. **`userSessionId` match** — `session.userSessionId === userSession.id`
2. **`inviteCodeId` match** — `session.inviteCodeId === userSession.inviteCodeId`

Both checks must be tried when verifying ownership. A route that only checks one
path will produce 404/403 errors for legitimate session owners who created their
session via the other path.

The canonical ownership check pattern is:

```typescript
const ownsSession = isAdmin
  || (session?.userSessionId && userSession?.id === session.userSessionId)
  || (session?.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
if (!session || !ownsSession) {
  return res.status(404).json({ message: "Session not found" });
}
```

This pattern is used in: `auto-run`, `auto-run-status`, `ai-summary` (post),
and must be used consistently across all session-ownership-gated public routes.

---

## Rules for New Features

1. **Never change the protocol** between admin and user modes. The protocol is
   identical; only the output surface differs.
2. **Always use both ownership checks** (`userSessionId` AND `inviteCodeId`) when
   verifying that a user owns a session.
3. **Never expose raw phase outputs, execution trace, or constraint internals**
   to users. Use the public serializers in `public-serializers.ts`.
4. **Admin-only UI must be gated on `isAdmin === true`** from the frontend state.
   Never gate on role strings or other signals.
5. **New admin routes go under `/api/admin/`** and must be added to `route-inventory.ts`
   with `policy: "admin-only"`.
6. **New user-facing routes** that return session data must use `policy: "public-serialized"`
   in `route-inventory.ts` and must call the appropriate public serializer before sending.
7. **`isAdmin` on `user_sessions`** is a UI display flag only. It never grants
   access to admin API routes. Admin API access is always determined by
   `account.role === "admin"`.
