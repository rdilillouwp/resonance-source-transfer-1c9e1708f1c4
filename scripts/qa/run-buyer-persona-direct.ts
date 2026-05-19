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

const ADMIN_AUTH_TOKEN =
  process.env.ADMIN_AUTH_TOKEN ??
  "a9bfbd94afe42f78a0cda092a0560dd41617802175bfd3abb202b2df2bf77356";
const BASE_URL      = process.env.BASE_URL ?? "http://localhost:5000";
const SUBMIT_GAP_MS = process.env.SUBMIT_GAP_MS ?? "4000";

// Pre-minted invite codes (DB IDs 6171–6188, expires 2026-05-26).
// Injected to skip POST /api/admin/invites which hangs under localhost dev conditions.
const PREFAB_INVITE_CODES =
  process.env.PREFAB_INVITE_CODES ??
  JSON.stringify([
    {"id":"LEGAL-1","code":"BPQPRELEGAL1","inviteId":6171},
    {"id":"LEGAL-2","code":"BPQPRELEGAL2","inviteId":6172},
    {"id":"LEGAL-3","code":"BPQPRELEGAL3","inviteId":6173},
    {"id":"RIA-1","code":"BPQPRERIA1","inviteId":6174},
    {"id":"RIA-2","code":"BPQPRERIA2","inviteId":6175},
    {"id":"RIA-3","code":"BPQPRERIA3","inviteId":6176},
    {"id":"AIGOV-1","code":"BPQPREAIGOV1","inviteId":6177},
    {"id":"AIGOV-2","code":"BPQPREAIGOV2","inviteId":6178},
    {"id":"AIGOV-3","code":"BPQPREAIGOV3","inviteId":6179},
    {"id":"REGTECH-1","code":"BPQPREREGTECH1","inviteId":6180},
    {"id":"REGTECH-2","code":"BPQPREREGTECH2","inviteId":6181},
    {"id":"REGTECH-3","code":"BPQPREREGTECH3","inviteId":6182},
    {"id":"LEGALOPS-1","code":"BPQPRELEGALOPS1","inviteId":6183},
    {"id":"LEGALOPS-2","code":"BPQPRELEGALOPS2","inviteId":6184},
    {"id":"LEGALOPS-3","code":"BPQPRELEGALOPS3","inviteId":6185},
    {"id":"MEDIA-1","code":"BPQPREMEDIA1","inviteId":6186},
    {"id":"MEDIA-2","code":"BPQPREMEDIA2","inviteId":6187},
    {"id":"MEDIA-3","code":"BPQPREMEDIA3","inviteId":6188},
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
