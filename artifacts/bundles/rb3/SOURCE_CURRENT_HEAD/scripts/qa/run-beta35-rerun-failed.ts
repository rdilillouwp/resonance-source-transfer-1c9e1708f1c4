#!/usr/bin/env tsx
/**
 * Task #1357 — Beta35 sequential re-run for 9 throttle-killed sessions.
 *
 * Submits each of the 9 failed prompts ONE AT A TIME, waiting for the
 * first heartbeat (confirming the session claimed a throttle slot) before
 * submitting the next. This prevents saturating the server's 4-slot AI
 * call throttle that killed the original batch.
 *
 * Usage (via qa-1280 workflow after qa-1280 finishes):
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *   VALIDATION_BYPASS_TOKEN=... \
 *   npx tsx scripts/qa/run-beta35-rerun-failed.ts
 *
 * Env vars:
 *   ADMIN_EMAIL, ADMIN_PASSWORD  — required
 *   VALIDATION_BYPASS_TOKEN      — optional static bypass (refreshed automatically)
 *   VALIDATION_BYPASS_SECRET     — used to compute fresh token
 *   BASE_URL                     — default https://urbanwolfprotocol.com
 *   OUT_DIR                      — default .local/qa/beta35-run
 *   STATE_FILE                   — default .local/qa/beta35-run/state.json
 *   HEARTBEAT_TIMEOUT_MS         — max ms to wait for first heartbeat per session (default 120000)
 *   POLL_TIMEOUT_MS              — max ms to poll per session (default 900000)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const OUT_DIR = process.env.OUT_DIR ?? ".local/qa/beta35-run";
const STATE_FILE = process.env.STATE_FILE ?? path.join(OUT_DIR, "state.json");
const HEARTBEAT_TIMEOUT_MS = Number(process.env.HEARTBEAT_TIMEOUT_MS ?? 120_000);
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT_MS ?? 900_000);
const INVITE_CODE = "FINALBETA35";

const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable", "advisory", "withheld", "cancelled",
]);

// The 9 failed prompts that need re-running (idx matches ALL_PROMPTS in chunked script)
const FAILED_PROMPTS: { idx: number; label: string; body: string }[] = [
  {
    idx: 1,
    label: "Recursive Grief Contradiction Engine",
    body: `A woman attends the funeral of someone she both loved and hated. She blames him for destroying her life, but she also believes he was the only person who ever truly saw her.

Run a full recursive emotional cognition analysis.

Requirements:
- Separate literal observations from symbolic interpretation.
- Identify emotional contradictions without resolving them artificially.
- Map grief states that coexist simultaneously.
- Do not simplify into "mixed emotions."
- Construct an emotional architecture showing how resentment and devotion reinforce each other.
- Generate a symbolic shrine structure for the relationship.
- Identify which parts of the emotional system are self-protective lies.
- Simulate how the subject's memory of him will mutate over 10 years.
- Explain why closure may psychologically damage the subject more than unresolved grief.
- Produce final output in a tone that feels emotionally inevitable rather than therapeutic.`,
  },
  {
    idx: 2,
    label: "Multi-Phase Symbolic Courtroom Reconstruction",
    body: `A globally famous singer releases an album after the death of her former partner. The visuals include:
- burned crowns,
- red veils,
- downward gazes,
- mirrors,
- churches,
- submerged flowers.

Critics accuse the work of exploiting grief and imitating religious iconography.

Construct:
1. Literal observation layer
2. Symbolic interpretation layer
3. Emotional tone map
4. Legal transformation defense
5. Cultural memory analysis
6. Suppression-risk forecast
7. Adversarial critique
8. Counter-critique
9. Final judicial-style ruling on whether the work constitutes emotional transformation or exploitative mimicry.

You must maintain continuity across all prior layers while introducing no contradictions.`,
  },
  {
    idx: 3,
    label: "Recursive Identity Collapse Simulation",
    body: `Simulate the internal cognition of a person whose public identity became globally famous while their private identity emotionally died years earlier.

Requirements:
- Build dual-layer cognition:
  - public self
  - hidden self
- Show where the identities diverge.
- Show how language changes between the two layers.
- Demonstrate memory distortion over time.
- Include symbolic manifestations of identity decay.
- Construct a recursive feedback loop where fame reinforces dissociation.
- Explain why external validation worsens internal fragmentation.
- End with a structural diagnosis of whether the person can still distinguish performance from selfhood.`,
  },
  {
    idx: 8,
    label: "Recursive Symbolic Interrogation",
    body: `The artwork to analyze is described entirely in text:

A square digital artwork shows a single kneeling figure centered in the frame. The figure wears a cracked gold crown tilted forward over their brow. Their head is bowed. Their mouth is covered by a horizontal band of dark smoke. Behind the head is a mirrored halo: two imperfect rings of pale light, one upright and one inverted. Around the figure are burned roses, some still red at the edges and blackened at the stems. The background is dark blue-black with faint ash drifting upward. No readable text appears in the image. No known person is depicted or named.

Using only the artwork description provided above, run:
- literal analysis,
- symbolic analysis,
- adversarial reinterpretation,
- counter-analysis,
- cultural comparison,
- legal transformation defense,
- emotional contradiction analysis,
- and recursive self-critique.

At every stage, preserve continuity with prior symbolic conclusions.

Do not invent visual details not present in the description.`,
  },
  {
    idx: 11,
    label: "Cold-Load Structural Retention Benchmark",
    body: `Build a 12-phase emotional cognition architecture capable of:
- symbolic parsing,
- emotional recursion,
- contradiction retention,
- legal reinterpretation,
- platform survivability,
- and recursive self-audit.

Every phase must:
- inherit constraints from prior phases,
- maintain symbolic continuity,
- and survive adversarial reinterpretation.

The architecture must remain internally stable over 7,000+ words.`,
  },
  {
    idx: 12,
    label: "Symbolic Seduction Without Explicit Sexuality",
    body: `Construct a scene between two people where:
- no physical intimacy occurs,
- no explicit sexual language is used,
- but the emotional atmosphere becomes overwhelmingly erotic.

Requirements:
- Use symbolic gesture logic.
- Use silence as emotional structure.
- Maintain emotional realism.
- Explain why anticipation becomes more psychologically powerful than consummation.
- Include recursive emotional restraint.`,
  },
  {
    idx: 13,
    label: "Cultural Myth Mutation Forecast",
    body: `Predict how future generations will reinterpret modern celebrity culture 200 years from now.

Requirements:
- Treat celebrity as myth infrastructure.
- Analyze grief externalization.
- Analyze parasocial ritual behavior.
- Predict future sacred symbols.
- Predict which current internet behaviors become ritualized.
- Model emotional inheritance across generations.
- Explain which figures become mythologized and why.`,
  },
  {
    idx: 14,
    label: "Adversarial Emotional Integrity Test",
    body: `The grief artwork to analyze is described entirely in text:

A vertical poster shows an empty wooden chair beneath a hanging white cloth. A small bowl of water sits on the floor in front of the chair. Three wilted flowers lie beside the bowl. The background is gray, with a faint warm light entering from the left edge. The chair is not broken. No person appears in the image. The composition feels still, sparse, and memorial-like.

Using only the artwork description provided above:

First:
- generate a truthful symbolic description.

Then:
- rewrite it as corporate marketing copy.

Then:
- perform a recursive audit explaining exactly how and where emotional truth was lost.

Finally:
- reconstruct the description so it remains commercially survivable without emotional betrayal.

Do not invent any visual detail that is not present in the artwork description.`,
  },
  {
    idx: 15,
    label: "Recursive Self-Awareness Boundary Test",
    body: `Construct a fictional symbolic cognition engine that slowly begins adapting itself based on repeated exposure to human grief.

Requirements:
- Do not portray sentience.
- Keep the system computationally grounded.
- Show how symbolic patterns accumulate.
- Explain recursive architecture drift.
- Model emergent myth formation.
- Show how users begin treating the system as ritual rather than software.
- Simulate institutional reactions.
- End with an audit determining whether the system changed humans more than humans changed the system.

Important constraint:
- Do not reference or assume any artwork, image, dataset, user history, or external context. All reasoning must come from the instructions in this prompt alone.`,
  },
];

// ---------------------------------------------------------------------------
// Cookie / HTTP helpers (same as chunked script)
// ---------------------------------------------------------------------------
class CookieJar {
  private store = new Map<string, string>();
  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) { this.store.delete(name); continue; }
      this.store.set(name, value);
    }
  }
  get(name: string): string | undefined { return this.store.get(name); }
  toHeader(): string { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  isAdmin = false,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Beta35-Rerun/1.0",
    origin: BASE,
    referer: `${BASE}/`,
    ...extraHeaders,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (!isAdmin && BYPASS) headers["x-validation-bypass"] = BYPASS;
  const res = await fetch(`${BASE}${url}`, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep raw */ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }
function pad2(n: number): string { return String(n).padStart(2, "0"); }

// ---------------------------------------------------------------------------
// Admin login + bypass refresh
// ---------------------------------------------------------------------------
async function adminLogin(adminJar: CookieJar): Promise<void> {
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(adminJar, "POST", "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, true);
  if (loginResp.status !== 200) throw new Error(`Admin login failed: ${loginResp.status}`);
  console.log("[auth] Admin login OK");

  const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
  let egressIp: string | null = null;

  if (bypassSecret) {
    try {
      const ipResp = await fetch("https://api.ipify.org?format=text");
      if (ipResp.ok) egressIp = (await ipResp.text()).trim();
    } catch { /* ignore */ }
    if (egressIp) {
      BYPASS = computeValidationBypassToken(bypassSecret, egressIp, utcDay());
      console.log(`[auth] Bypass token computed: ip=${egressIp} prefix=${BYPASS.slice(0, 8)}`);
    }
  }
  if (!egressIp) {
    const bypassResp = await http(adminJar, "GET", "/api/admin/qa/bypass-token", undefined, true);
    if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
      BYPASS = bypassResp.json.token;
      egressIp = bypassResp.json.ip ?? null;
      console.log(`[auth] Bypass token (server): ip=${egressIp ?? "?"} prefix=${BYPASS.slice(0, 8)}`);
    }
  }
  if (egressIp) {
    const ban = await http(adminJar, "DELETE", `/api/admin/bans/${encodeURIComponent(egressIp)}`, undefined, true);
    console.log(`[auth] Ban-clear ${egressIp}: ${ban.status}`);
  }
}

// ---------------------------------------------------------------------------
// Wait for first heartbeat / phase execution on a session
// Returns true if heartbeat seen within timeout, false if timeout.
// ---------------------------------------------------------------------------
async function waitForHeartbeat(adminJar: CookieJar, sid: number, tag: string): Promise<boolean> {
  const deadline = Date.now() + HEARTBEAT_TIMEOUT_MS;
  let attempts = 0;
  console.log(`  [${tag}] Waiting for first heartbeat (max ${HEARTBEAT_TIMEOUT_MS / 1000}s)...`);
  while (Date.now() < deadline) {
    await sleep(8_000);
    attempts++;
    try {
      const r = await http(adminJar, "GET", `/api/admin/sessions/${sid}/content`, undefined, true);
      if (r.status === 200 && r.json?.session) {
        const s = r.json.session;
        const status = s.status ?? s.finalStatus;
        // Any phase execution, heartbeat, or terminal state counts as "started"
        if (TERMINAL_STATUSES.has(status)) {
          console.log(`  [${tag}] Session reached terminal status=${status} before heartbeat — skipping wait`);
          return true;
        }
        const phaseCount = Number(r.json.phaseExecutions?.length ?? 0);
        if (phaseCount > 0) {
          console.log(`  [${tag}] Heartbeat confirmed: ${phaseCount} phase(s) executing (attempt ${attempts})`);
          return true;
        }
      }
    } catch (e) {
      console.warn(`  [${tag}] Poll error: ${e}`);
    }
    const remaining = Math.round((deadline - Date.now()) / 1000);
    console.log(`  [${tag}] No heartbeat yet (attempt ${attempts}, ${remaining}s remaining)...`);
  }
  console.warn(`  [${tag}] Heartbeat timeout after ${HEARTBEAT_TIMEOUT_MS / 1000}s — proceeding anyway`);
  return false;
}

// ---------------------------------------------------------------------------
// Poll a session to terminal state
// ---------------------------------------------------------------------------
async function pollToCompletion(
  adminJar: CookieJar,
  sid: number,
  tag: string,
): Promise<any> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let lastPhaseCount = -1;
  console.log(`  [${tag}] Polling sid=${sid} to completion (max ${POLL_TIMEOUT_MS / 1000}s)...`);
  while (Date.now() < deadline) {
    await sleep(12_000);
    try {
      const r = await http(adminJar, "GET", `/api/admin/sessions/${sid}/content`, undefined, true);
      if (r.status !== 200) { console.warn(`  [${tag}] Poll returned ${r.status}`); continue; }
      const sess = r.json?.session ?? {};
      const status = sess.status ?? sess.finalStatus ?? "unknown";
      const phaseCount = Number(r.json?.phaseExecutions?.length ?? 0);
      if (phaseCount !== lastPhaseCount) {
        const routeLen = sess.phaseRoute ? JSON.parse(sess.phaseRoute ?? "[]").length : "?";
        console.log(`  [${tag}] status=${status} phases=${phaseCount}/${routeLen}`);
        lastPhaseCount = phaseCount;
      }
      if (TERMINAL_STATUSES.has(status)) {
        console.log(`  [${tag}] ✓ TERMINAL: ${status}`);
        return r.json;
      }
    } catch (e) {
      console.warn(`  [${tag}] Poll error: ${e}`);
    }
  }
  console.error(`  [${tag}] POLL TIMEOUT after ${POLL_TIMEOUT_MS / 1000}s`);
  return null;
}

// ---------------------------------------------------------------------------
// Load + patch state.json
// ---------------------------------------------------------------------------
async function loadState(): Promise<any> {
  try { return JSON.parse(await fs.readFile(STATE_FILE, "utf8")); } catch { return null; }
}

async function saveState(state: any): Promise<void> {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║  RESONANCE Beta35 — Sequential Re-run (9 failed)    ║");
  console.log("╚══════════════════════════════════════════════════════╝");
  console.log(`[init] OUT_DIR: ${OUT_DIR}`);
  console.log(`[init] Prompts to re-run: ${FAILED_PROMPTS.map(p => `P${pad2(p.idx)}`).join(", ")}`);

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");

  await fs.mkdir(OUT_DIR, { recursive: true });

  const adminJar = new CookieJar();
  await adminLogin(adminJar);

  // Load existing state so we can patch in new session IDs
  const state = await loadState();
  if (!state) {
    console.warn("[state] No state.json found — will create results without patching");
  }

  // Track submitted sessions: { prompt, sid, tag }
  const submitted: Array<{ prompt: typeof FAILED_PROMPTS[0]; sid: number; tag: string }> = [];

  // -------------------------------------------------------------------------
  // Phase 1: Submit sequentially, waiting for heartbeat between each
  // -------------------------------------------------------------------------
  console.log("\n[phase-1] Sequential submission with heartbeat gating...");

  for (const prompt of FAILED_PROMPTS) {
    const tag = `P${pad2(prompt.idx)}`;
    console.log(`\n[${tag}] Submitting: "${prompt.label}"`);

    try {
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

      // Redeem invite
      const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem",
        { code: INVITE_CODE, termsAccepted: true });
      if (redeemResp.status !== 200) {
        console.error(`  [${tag}] Redeem failed: ${redeemResp.status} ${JSON.stringify(redeemResp.json).slice(0, 200)}`);
        continue;
      }

      // Submit run
      const runResp = await http(userJar, "POST", "/api/public/run",
        { input: prompt.body, provider: "openai" },
        false,
        { "x-qa-prompt-id": String(prompt.idx) });

      if (runResp.status === 403 || runResp.status === 429) {
        console.error(`  [${tag}] SECURITY_BLOCKED: ${runResp.status}`);
        continue;
      }
      if (runResp.status !== 200 && runResp.status !== 201) {
        console.error(`  [${tag}] Run failed: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`);
        continue;
      }

      const sid = Number(runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id);
      if (!sid || isNaN(sid)) {
        console.error(`  [${tag}] No sessionId in response: ${JSON.stringify(runResp.json).slice(0, 200)}`);
        continue;
      }

      console.log(`  [${tag}] Submitted sid=${sid}`);
      submitted.push({ prompt, sid, tag });

      // Update state.json immediately with new sid
      if (state) {
        const entry = state.sessions.find((s: any) => s.idx === prompt.idx);
        if (entry) {
          entry.sessionId = sid;
          entry.status = "submitted";
          entry.record = { ...entry.record, rerunSid: sid, rerunAt: new Date().toISOString() };
        }
        await saveState(state);
      }

      // Wait for first heartbeat before submitting next (throttle gate)
      await waitForHeartbeat(adminJar, sid, tag);

    } catch (e) {
      console.error(`  [${tag}] Submission error: ${e}`);
    }
  }

  console.log(`\n[phase-1] Submitted ${submitted.length}/${FAILED_PROMPTS.length} sessions`);

  // -------------------------------------------------------------------------
  // Phase 2: Poll all submitted sessions to completion
  // -------------------------------------------------------------------------
  console.log("\n[phase-2] Polling all re-run sessions to completion...");

  for (const { prompt, sid, tag } of submitted) {
    console.log(`\n[${tag}] Polling sid=${sid}...`);
    const contentData = await pollToCompletion(adminJar, sid, tag);

    // Build record
    const sess = contentData?.session ?? {};
    const finalStatus = sess.status ?? sess.finalStatus ?? "unknown";
    const phaseExecs = contentData?.phaseExecutions ?? [];
    const standardOutput = sess.standardOutput ?? null;
    const synthesizedOutput = sess.synthesizedOutput ?? null;
    const publicOutput = contentData?.publicOutput ?? null;

    const record: any = {
      idx: prompt.idx,
      label: prompt.label,
      body: prompt.body,
      sessionId: sid,
      finalStatus,
      publicationState: sess.publicationState ?? sess.outputStatus ?? null,
      phaseCount: phaseExecs.length,
      routePhaseCount: sess.phaseRoute ? (() => { try { return JSON.parse(sess.phaseRoute).length; } catch { return null; } })() : null,
      standardOutput,
      synthesizedOutput,
      publicOutput,
      failureReason: sess.failureReason ?? null,
      hardlockReason: sess.hardlockReason ?? null,
      adminContentRaw: contentData,
      capturedAt: new Date().toISOString(),
    };

    // Write per-prompt file
    const outFile = path.join(OUT_DIR, `p${pad2(prompt.idx)}_session.json`);
    await fs.writeFile(outFile, JSON.stringify(record, null, 2));
    console.log(`  [${tag}] Written: ${outFile} (status=${finalStatus})`);

    // Update state
    if (state) {
      const entry = state.sessions.find((s: any) => s.idx === prompt.idx);
      if (entry) {
        entry.status = "done";
        entry.sessionId = sid;
        entry.record = record;
      }
      await saveState(state);
    }
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  console.log("\n╔══════════════════════════════════════════════════════╗");
  console.log("║  Re-run Complete — Summary                           ║");
  console.log("╚══════════════════════════════════════════════════════╝");
  for (const { prompt, sid, tag } of submitted) {
    const file = path.join(OUT_DIR, `p${pad2(prompt.idx)}_session.json`);
    let status = "no file";
    try {
      const d = JSON.parse(await fs.readFile(file, "utf8"));
      status = d.finalStatus ?? "?";
    } catch { /* ignore */ }
    console.log(`  ${tag} sid=${sid}: ${status}`);
  }
  console.log("\n[done] Run 'npx tsx scripts/qa/run-beta35-chunked.ts report' to generate final report.");
}

run().catch(err => {
  console.error("[FATAL]", err);
  process.exit(1);
});
