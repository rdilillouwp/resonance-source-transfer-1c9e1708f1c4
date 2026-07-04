---
name: Dual similarly-named endpoint false positive
description: How to avoid mistaking two legitimately-separate same-prefix API endpoints for a broken/mismatched route during an audit.
---

When auditing a client fetch against server routes, a `grep` inside a single router file that comes up empty does NOT mean the route is dead — the same base path (e.g. `/api/admin/access-requests` vs `/api/admin/api-access-requests`) can be legitimately implemented in a *different* router file for a *different* resource. Before concluding a dashboard/API mismatch, grep the exact full path string across the whole `server/` tree (not just the file that seems most relevant) and check both `server/routes.ts`-style inline route registration and any `v1-routes.ts` / versioned router files, which can host near-duplicate-looking paths for unrelated features.

**Why:** An explorer subagent flagged task #229's dashboard fetch to `/api/admin/api-access-requests` as a 404 because it only checked `server/routers/invites.ts`, which defines the similarly-named but distinct `/api/admin/access-requests` (no "api-" infix) for a different request type. The real endpoint existed in `server/v1-routes.ts` and was correctly wired.

**How to apply:** When verifying "endpoint X exists" claims during runtime audits, always grep the literal full path string repo-wide before declaring a route missing or mismatched.
