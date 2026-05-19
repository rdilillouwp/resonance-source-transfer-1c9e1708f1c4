#!/usr/bin/env tsx
/**
 * Task #1571 — Shim: delegates to run-buyer-persona-safe.ts.
 *
 * The qa-buyer-persona workflow runs this file. This shim exists so the
 * workflow command does not need to change; the canonical runner is the
 * HTTP sequential-submission script (run-buyer-persona-safe.ts) which
 * satisfies Task #1571's acceptance criteria (Cloud Armor-safe, no burst).
 *
 * Environment overrides (all optional):
 *   ADMIN_AUTH_TOKEN       — admin session token (default: temp QA account)
 *   BASE_URL               — server URL (default: http://localhost:5000)
 *   SUBMIT_GAP_MS          — ms between each POST /api/public/run (default: 4000)
 *   PREFAB_INVITE_CODES    — pre-minted codes JSON (skips POST /api/admin/invites)
 *
 * PREFAB_INVITE_CODES: 18 invite codes pre-created directly in the DB on 2026-05-19
 * to bypass POST /api/admin/invites (which hangs in localhost dev due to a middleware
 * interaction with express.json() under watchdog load). The codes are valid for 7 days.
 * DB IDs: 6171–6188. Re-create if expired by running the SQL in task-1571.md.
 */
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);

const ADMIN_AUTH_TOKEN = process.env.ADMIN_AUTH_TOKEN ?? "";
const BASE_URL      = process.env.BASE_URL ?? "http://localhost:5000";
const SUBMIT_GAP_MS = process.env.SUBMIT_GAP_MS ?? "4000";

// Pre-minted invite codes (DB IDs 6171–6188, expires 2026-05-26).
// Injected to skip POST /api/admin/invites which hangs under localhost dev conditions.
const PREFAB_INVITE_CODES =
  process.env.PREFAB_INVITE_CODES ??
  JSON.stringify([
    {"id":"LEGAL-1","code":"BPQPR3LEGAL1","inviteId":6207},
    {"id":"LEGAL-2","code":"BPQPR3LEGAL2","inviteId":6208},
    {"id":"LEGAL-3","code":"BPQPR3LEGAL3","inviteId":6209},
    {"id":"RIA-1","code":"BPQPR3RIA1","inviteId":6210},
    {"id":"RIA-2","code":"BPQPR3RIA2","inviteId":6211},
    {"id":"RIA-3","code":"BPQPR3RIA3","inviteId":6212},
    {"id":"AIGOV-1","code":"BPQPR3AIGOV1","inviteId":6213},
    {"id":"AIGOV-2","code":"BPQPR3AIGOV2","inviteId":6214},
    {"id":"AIGOV-3","code":"BPQPR3AIGOV3","inviteId":6215},
    {"id":"REGTECH-1","code":"BPQPR3REGTECH1","inviteId":6216},
    {"id":"REGTECH-2","code":"BPQPR3REGTECH2","inviteId":6217},
    {"id":"REGTECH-3","code":"BPQPR3REGTECH3","inviteId":6218},
    {"id":"LEGALOPS-1","code":"BPQPR3LEGALOPS1","inviteId":6219},
    {"id":"LEGALOPS-2","code":"BPQPR3LEGALOPS2","inviteId":6220},
    {"id":"LEGALOPS-3","code":"BPQPR3LEGALOPS3","inviteId":6221},
    {"id":"MEDIA-1","code":"BPQPR3MEDIA1","inviteId":6222},
    {"id":"MEDIA-2","code":"BPQPR3MEDIA2","inviteId":6223},
    {"id":"MEDIA-3","code":"BPQPR3MEDIA3","inviteId":6224},
  ]);

const safePath = join(__dirname, "run-buyer-persona-safe.ts");

console.log("[shim] → run-buyer-persona-safe.ts (HTTP sequential submission)");
console.log(`[shim] BASE_URL=${BASE_URL}  SUBMIT_GAP_MS=${SUBMIT_GAP_MS}ms`);
console.log(`[shim] ADMIN_AUTH_TOKEN set: ${ADMIN_AUTH_TOKEN ? "yes" : "NO — will fail"}`);
console.log(`[shim] PREFAB_INVITE_CODES: ${PREFAB_INVITE_CODES ? "yes (18 pre-minted)" : "no — will mint via HTTP"}`);

const result = spawnSync(
  "node_modules/.bin/tsx",
  [safePath],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      ADMIN_AUTH_TOKEN,
      BASE_URL,
      SUBMIT_GAP_MS,
      PREFAB_INVITE_CODES,
    },
  },
);

if (result.error) {
  console.error("[shim] Failed to start safe script:", result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 0);
