# resonance-v2

Experimental UI layer built during the v2 design exploration phase.

## Status

On hold — not currently imported or rendered by the main app.

## Contents

- `AppV2.tsx` — root shell with its own provider/routing context
- `AuthV2.tsx`, `LoginV2.tsx`, `RegisterV2.tsx`, `InviteV2.tsx`, `ForgotV2.tsx` — standalone auth screens
- `SessionHistoryV2.tsx`, `AdminDashboardV2.tsx`, `AdminSessionsHubV2.tsx`, `AnalyticsV2.tsx` — data views
- `components/` — shared UI atoms for this shell only
- `theme.ts` — colour/spacing tokens

## Decision record

Do not delete this directory without a deliberate integration or deprecation decision.
If integration is chosen, begin from `AppV2.tsx` and wire it into `client/src/App.tsx`.
If deprecated, remove the entire directory and update this note.
