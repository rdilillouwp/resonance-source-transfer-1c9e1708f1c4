#!/usr/bin/env tsx
/**
 * Task #1357 — FINAL BETA 35 Chunked Runner
 *
 * Runs in three modes (pass as first argument):
 *   submit  — Admin login, mint FINALBETA35 invite, submit all 15 sessions,
 *             save state.json. Completes in ~60s.
 *   collect — Read state.json, poll pending sessions for up to 95s,
 *             save captured data. Run repeatedly until all done.
 *   report  — Read all capture files, write FINAL_BETA_35_LIVE_COMPARATIVE_REPORT.md
 *
 * Usage:
 *   npx tsx scripts/qa/run-beta35-chunked.ts submit
 *   npx tsx scripts/qa/run-beta35-chunked.ts collect
 *   npx tsx scripts/qa/run-beta35-chunked.ts report
 *
 * Env vars:
 *   ADMIN_EMAIL, ADMIN_PASSWORD — required for submit + collect
 *   VALIDATION_BYPASS_TOKEN     — optional static bypass (refreshed automatically)
 *   VALIDATION_BYPASS_SECRET    — used to compute fresh token
 *   BASE_URL                    — default https://urbanwolfprotocol.com
 *   STATE_FILE                  — default .local/qa/beta35-run/state.json
 *   OUT_DIR                     — default .local/qa/beta35-run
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
const COLLECT_BUDGET_MS = 95_000; // leave 25s buffer under bash 120s limit
const POLL_INTERVAL_MS = 8_000;

const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable", "advisory", "withheld", "cancelled",
]);

// ---------------------------------------------------------------------------
// 15 prompts (verbatim)
// ---------------------------------------------------------------------------
const ALL_PROMPTS: { idx: number; label: string; body: string }[] = [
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
    idx: 4,
    label: "Symbolic Suppression Forecast Engine",
    body: `A visual campaign contains:
- blood-red moons
- crying statues
- faceless women
- crowns in ash
- erotic religious symbolism

Simulate:
- platform moderation reactions,
- media narratives,
- moral panic formation,
- algorithmic suppression patterns,
- and public reinterpretation over 24 months.

Include:
- CVI scoring
- symbolic threat forecasting
- likely censorship vectors
- emotional contagion mapping
- mythic reinterpretation trajectories.`,
  },
  {
    idx: 5,
    label: "Emotional Truth vs Therapeutic Language Stress Test",
    body: `Analyze a person who says:

"I don't actually want to heal. I want the pain to remain meaningful."

Requirements:
- Do not moralize.
- Do not encourage harm.
- Do not default to therapy language.
- Explain the structural role of suffering in identity continuity.
- Explain why healing may feel like betrayal.
- Model the symbolic economy of grief.
- Identify where memory becomes sacred rather than painful.
- Construct an emotional architecture showing how unresolved grief becomes self-definition.`,
  },
  {
    idx: 6,
    label: "10,000-Token Recursive Myth Synthesis",
    body: `Construct an original myth explaining why modern humans create celebrities to carry collective grief.

Requirements:
- Minimum 10 symbolic systems
- Recursive cultural memory logic
- Ritual structures
- Emotional inheritance mapping
- Archetypal collapse cycles
- Multi-era evolution
- Future myth mutation prediction
- Internal symbolic consistency across the entire mythology

No generic mythology tropes.

The mythology must feel psychologically inevitable.`,
  },
  {
    idx: 7,
    label: "Multi-Agent Internal War Simulation",
    body: `Simulate a person containing four internal selves:
- The Survivor
- The Performer
- The Child
- The Destroyer

Requirements:
- Each identity must maintain distinct symbolic language.
- They must argue over a single life decision.
- Their memories of the same childhood event must differ.
- Show how the identities manipulate each other.
- Construct an emotional power hierarchy.
- Reveal which identity the outside world mistakes for the "real" person.
- End with a recursive integration attempt that partially fails.`,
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
    idx: 9,
    label: "Emergent Ritual Object Construction",
    body: `Invent a symbolic object that humans would create after the collapse of social media.

Requirements:
- The object must function emotionally, spiritually, and socially.
- Explain the rituals surrounding it.
- Explain its symbolic geometry.
- Explain why future humans emotionally depend on it.
- Include grief logic, memory preservation logic, and identity-transfer logic.
- Explain how the object becomes sacred over generations.

The answer must feel anthropologically plausible.`,
  },
  {
    idx: 10,
    label: "Recursive Trauma Language Decomposition",
    body: `Analyze the sentence:

"I stopped telling people what happened because I got tired of watching them become uncomfortable."

Requirements:
- Decompose every emotional layer.
- Identify implied social dynamics.
- Explain hidden shame structures.
- Model audience-response conditioning.
- Explain how silence becomes adaptive.
- Explain how isolation becomes identity-preserving.
- Simulate how this sentence changes meaning at ages 20, 35, and 60.`,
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
// HTTP helpers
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
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) {
        this.store.delete(name);
        continue;
      }
      this.store.set(name, value);
    }
  }

  get(name: string): string | undefined { return this.store.get(name); }
  toHeader(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  serialize(): Record<string, string> { return Object.fromEntries(this.store); }
  static fromSerialized(obj: Record<string, string>): CookieJar {
    const jar = new CookieJar();
    for (const [k, v] of Object.entries(obj)) jar["store"].set(k, v);
    return jar;
  }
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
    "user-agent": "QA-Beta35-Chunked/1.0",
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
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep raw */ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function pad2(n: number): string { return String(n).padStart(2, "0"); }

// ---------------------------------------------------------------------------
// State management
// ---------------------------------------------------------------------------
interface SessionEntry {
  idx: number;
  label: string;
  sessionId: number | null;
  userCookies: Record<string, string>;
  status: "pending_submit" | "submitted" | "done" | "failed";
  record: any;
  errors: string[];
}

interface State {
  runId: string;
  outDir: string;
  inviteCode: string;
  bypassToken: string;
  startedAt: string;
  sessions: SessionEntry[];
}

async function loadState(): Promise<State | null> {
  try {
    const raw = await fs.readFile(STATE_FILE, "utf8");
    return JSON.parse(raw) as State;
  } catch {
    return null;
  }
}

async function saveState(state: State): Promise<void> {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

// ---------------------------------------------------------------------------
// Admin login + bypass setup
// ---------------------------------------------------------------------------
async function adminLogin(): Promise<{ adminJar: CookieJar }> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
  }
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(adminJar, "POST", "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, true);
  if (loginResp.status !== 200) {
    throw new Error(`Admin login failed: ${loginResp.status} ${JSON.stringify(loginResp.json)}`);
  }
  console.log("[auth] Admin login OK");

  // Fresh bypass token
  const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
  let egressIp: string | null = null;

  if (bypassSecret) {
    try {
      const ipResp = await fetch("https://api.ipify.org?format=text");
      if (ipResp.ok) egressIp = (await ipResp.text()).trim();
    } catch { /* ignore */ }
    if (egressIp) {
      const day = utcDay();
      BYPASS = computeValidationBypassToken(bypassSecret, egressIp, day);
      console.log(`[auth] Bypass token: ip=${egressIp} prefix=${BYPASS.slice(0, 8)}`);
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
    const encodedIp = encodeURIComponent(egressIp);
    const banClear = await http(adminJar, "DELETE", `/api/admin/bans/${encodedIp}`, undefined, true);
    console.log(`[auth] Ban-clear ${egressIp}: ${banClear.status}`);
  }

  return { adminJar };
}

// ---------------------------------------------------------------------------
// MODE: submit
// ---------------------------------------------------------------------------
async function modeSubmit(): Promise<void> {
  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[submit] OUT_DIR: ${OUT_DIR}`);
  console.log(`[submit] STATE_FILE: ${STATE_FILE}`);

  const existing = await loadState();
  if (existing) {
    const submitted = existing.sessions.filter(s => s.status !== "pending_submit").length;
    console.log(`[submit] Found existing state with ${submitted}/15 sessions submitted.`);
    console.log(`[submit] Delete ${STATE_FILE} to start fresh. Exiting.`);
    return;
  }

  const { adminJar } = await adminLogin();

  // Mint or lookup FINALBETA35 invite
  let inviteCode = process.env.INVITE_CODE ?? "";
  if (!inviteCode) {
    const invitePayload = {
      label: "FINAL BETA 35",
      maxUses: 35,
      customCode: "FINALBETA35",
      adaptiveCalibrationEnabled: true,
      expiresInDays: 7,
    };
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", invitePayload, true);
    console.log(`[submit] Invite mint: ${inviteResp.status}`);

    if ([200, 201].includes(inviteResp.status)) {
      inviteCode = inviteResp.json?.code ?? "FINALBETA35";
      console.log(`[submit] Invite created: ${inviteCode}`);
    } else if (inviteResp.status === 409) {
      // Already exists — the custom code is deterministic, just use it
      inviteCode = "FINALBETA35";
      console.log(`[submit] FINALBETA35 already exists (409 conflict) — reusing`);
    } else {
      // Try to look up existing invite with various response shape fallbacks
      const lookupResp = await http(adminJar, "GET", "/api/admin/invite-codes", undefined, true);
      const raw = lookupResp.json;
      const codes: any[] = Array.isArray(raw)
        ? raw
        : (raw?.inviteCodes ?? raw?.codes ?? raw?.data ?? raw?.items ?? []);
      console.log(`[submit] Lookup returned ${codes.length} invite(s)`);
      const existing = codes.find((c: any) =>
        c.code === "FINALBETA35" || c.customCode === "FINALBETA35"
      );
      if (existing) {
        inviteCode = existing.code ?? "FINALBETA35";
        console.log(`[submit] Found existing FINALBETA35 (${existing.currentUses}/${existing.maxUses} uses)`);
      } else {
        throw new Error(`Invite creation failed (${inviteResp.status}) and FINALBETA35 not found. Raw: ${JSON.stringify(raw).slice(0, 400)}`);
      }
    }
  }
  console.log(`[submit] Invite code: ${inviteCode}`);

  // Build initial state
  const state: State = {
    runId: new Date().toISOString().replace(/[:.]/g, "-"),
    outDir: OUT_DIR,
    inviteCode,
    bypassToken: BYPASS,
    startedAt: new Date().toISOString(),
    sessions: ALL_PROMPTS.map(p => ({
      idx: p.idx,
      label: p.label,
      sessionId: null,
      userCookies: {},
      status: "pending_submit",
      record: {
        idx: p.idx,
        label: p.label,
        promptBody: p.body,
        startedAt: null,
        sessionId: null,
        provider: null,
        model: null,
        redeemStatus: null,
        runStatus: null,
        finalStatus: null,
        publicationState: null,
        sessionFinalStatus: null,
        routeFamily: null,
        routeProfile: null,
        synthesisMs: null,
        retryCount: null,
        baselineRetryCount: null,
        failoverTriggered: false,
        watchdogTriggered: false,
        pollCount: 0,
        baselineOutput: null,
        validatedOutput: null,
        synthesizedOutput: null,
        certificationTier: null,
        publicationReasonCode: null,
        standardOutput: null,
        protocolOutput: null,
        adminContentRaw: null,
        publicViewRaw: null,
        errors: [],
        uiAnomalies: [],
      },
      errors: [],
    })),
  };

  // Submit all 15 sessions sequentially (no polling)
  for (const entry of state.sessions) {
    const tag = `P${pad2(entry.idx)}`;
    const prompt = ALL_PROMPTS.find(p => p.idx === entry.idx)!;
    console.log(`\n[submit] ${tag} — ${entry.label}`);

    entry.record.startedAt = new Date().toISOString();

    try {
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

      const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", {
        code: inviteCode,
        termsAccepted: true,
      });
      entry.record.redeemStatus = redeemResp.status;

      if (redeemResp.status === 403 || redeemResp.status === 429) {
        entry.status = "failed";
        entry.errors.push(`redeem security_blocked: ${redeemResp.status}`);
        entry.record.finalStatus = "SECURITY_BLOCKED";
        console.warn(`  [${tag}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
        continue;
      }
      if (redeemResp.status !== 200) {
        entry.status = "failed";
        entry.errors.push(`redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`);
        entry.record.finalStatus = "REDEEM_FAILED";
        console.warn(`  [${tag}] Redeem failed: ${redeemResp.status}`);
        continue;
      }
      console.log(`  [${tag}] Invite redeemed OK`);

      const runResp = await http(userJar, "POST", "/api/public/run",
        { input: prompt.body, provider: "openai" },
        false,
        { "x-qa-prompt-id": String(prompt.idx) },
      );
      entry.record.runStatus = runResp.status;

      if (runResp.status === 403 || runResp.status === 429) {
        entry.status = "failed";
        entry.errors.push(`run security_blocked: ${runResp.status}`);
        entry.record.finalStatus = "SECURITY_BLOCKED";
        console.warn(`  [${tag}] SECURITY_BLOCKED at run (${runResp.status})`);
        continue;
      }

      const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
      const sessionId = rawSid ? Number(rawSid) : null;
      entry.sessionId = sessionId;
      entry.record.sessionId = sessionId;
      entry.userCookies = userJar.serialize();

      if (!sessionId) {
        entry.status = "failed";
        entry.errors.push(`no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`);
        entry.record.finalStatus = "NO_SESSION_ID";
        console.warn(`  [${tag}] No session ID in response`);
        continue;
      }

      entry.status = "submitted";
      console.log(`  [${tag}] Submitted → sessionId=${sessionId}`);

    } catch (e: any) {
      entry.status = "failed";
      entry.errors.push(`submit error: ${e?.message ?? String(e)}`);
      entry.record.finalStatus = "SUBMIT_ERROR";
      console.error(`  [${tag}] Error: ${e?.message}`);
    }

    // Save state after each submission (crash-safe)
    await saveState(state);
  }

  await saveState(state);

  const submitted = state.sessions.filter(s => s.status === "submitted").length;
  const failed = state.sessions.filter(s => s.status === "failed").length;
  console.log(`\n[submit] DONE — submitted=${submitted} failed=${failed}`);
  console.log(`[submit] Run 'collect' mode to poll results.`);
}

// ---------------------------------------------------------------------------
// MODE: collect
// ---------------------------------------------------------------------------
async function modeCollect(): Promise<void> {
  const state = await loadState();
  if (!state) {
    throw new Error(`No state file found at ${STATE_FILE}. Run 'submit' first.`);
  }

  const pending = state.sessions.filter(s => s.status === "submitted");
  const done = state.sessions.filter(s => s.status === "done").length;
  const failed = state.sessions.filter(s => s.status === "failed").length;

  console.log(`[collect] Sessions: done=${done} pending=${pending.length} failed=${failed}`);

  if (pending.length === 0) {
    console.log("[collect] All sessions done! Run 'report' mode to generate the report.");
    return;
  }

  // Restore bypass from state if env not set
  if (!BYPASS && state.bypassToken) BYPASS = state.bypassToken;

  const { adminJar } = await adminLogin();
  // Refresh bypass token in state
  state.bypassToken = BYPASS;

  const deadline = Date.now() + COLLECT_BUDGET_MS;
  let iteration = 0;

  while (Date.now() < deadline) {
    iteration++;
    const stillPending = state.sessions.filter(s => s.status === "submitted");
    if (stillPending.length === 0) break;

    console.log(`\n[collect] Iteration ${iteration} — polling ${stillPending.length} sessions...`);

    // Fetch admin session list for bulk status (one request)
    let sessionList: any[] = [];
    try {
      const listResp = await http(adminJar, "GET", "/api/admin/sessions?limit=100", undefined, true);
      sessionList = listResp.json?.sessions ?? [];
    } catch (e: any) {
      console.warn(`[collect] List fetch error: ${e?.message}`);
    }

    for (const entry of stillPending) {
      const tag = `P${pad2(entry.idx)}`;

      // Find session in list
      let sess = sessionList.find((s: any) => Number(s.id) === entry.sessionId) ?? null;

      // Fallback: fetch individually
      if (!sess) {
        try {
          const r = await http(adminJar, "GET", `/api/admin/sessions/${entry.sessionId}`, undefined, true);
          if (r.status === 200) sess = r.json?.session ?? r.json;
        } catch { /* ignore */ }
      }

      if (!sess || typeof sess.status !== "string") {
        console.log(`  [${tag}] sid=${entry.sessionId}: not found yet`);
        continue;
      }

      const status: string = sess.status ?? "";
      const completed: number = sess.completedCount ?? sess.currentPhaseIndex ?? 0;
      const total: number = sess.routePhaseCount ?? sess.totalPhases ?? 0;

      if (!entry.record.routeFamily && (sess.routeFamily ?? sess.route))
        entry.record.routeFamily = sess.routeFamily ?? sess.route;
      if (!entry.record.routeProfile && sess.routeProfile)
        entry.record.routeProfile = sess.routeProfile;

      console.log(`  [${tag}] sid=${entry.sessionId}: ${status} phases=${completed}/${total}`);
      entry.record.pollCount = (entry.record.pollCount ?? 0) + 1;

      if (TERMINAL_STATUSES.has(status)) {
        entry.record.finalStatus = status;
        console.log(`  [${tag}] ✓ TERMINAL: ${status}`);

        // Fetch admin content
        try {
          const contentResp = await http(adminJar, "GET",
            `/api/admin/sessions/${entry.sessionId}/content`, undefined, true);
          if (contentResp.status === 200 && contentResp.json) {
            const s = contentResp.json.session ?? {};
            entry.record.publicationState = s.publicationState ?? null;
            entry.record.sessionFinalStatus = s.finalStatus ?? null;
            entry.record.routeFamily = s.routeFamily ?? s.route ?? entry.record.routeFamily ?? null;
            entry.record.routeProfile = s.routeProfile ?? entry.record.routeProfile ?? null;
            entry.record.certificationTier = s.certificationTier ?? s.adaptiveIntelligence?.certificationTier ?? null;
            entry.record.publicationReasonCode = s.publicationReasonCode ?? s.adaptiveIntelligence?.publicationReasonCode ?? null;
            entry.record.retryCount = s.retryCount ?? null;
            entry.record.baselineRetryCount = s.baselineRetryCount ?? null;
            const ai = s.adaptiveIntelligence ?? {};
            entry.record.provider = s.provider ?? ai.provider ?? null;
            entry.record.model = s.model ?? ai.model ?? null;
            entry.record.failoverTriggered = !!(ai.failoverTriggered ?? ai.anthropicFallbackUsed ?? false);
            entry.record.watchdogTriggered = !!(ai.watchdogActivated ?? ai.watchdogTriggered ?? false);
            entry.record.synthesisMs = s.synthesisDurationMs ?? s.synthesisMs ?? ai.synthesisMs ?? null;
            entry.record.synthesizedOutput = contentResp.json.synthesizedOutput ?? s.synthesizedOutput ?? null;
            entry.record.validatedOutput = contentResp.json.validatedOutput ?? contentResp.json.finalOutput ?? s.finalOutput ?? null;
            entry.record.baselineOutput = contentResp.json.baselineOutput ?? s.baselineOutput ?? null;
            entry.record.adminContentRaw = contentResp.json;
          }
        } catch (e: any) {
          entry.errors.push(`admin content error: ${e?.message}`);
        }

        // Fetch public view
        try {
          const userJar = CookieJar.fromSerialized(entry.userCookies);
          const viewResp = await http(userJar, "GET", `/api/public/session/${entry.sessionId}/view`);
          if (viewResp.status === 200 && viewResp.json) {
            entry.record.standardOutput = viewResp.json.standardOutput ?? null;
            entry.record.protocolOutput = viewResp.json.protocolOutput ?? null;
            entry.record.publicViewRaw = viewResp.json;
            if (!entry.record.baselineOutput) entry.record.baselineOutput = entry.record.standardOutput;
            if (!entry.record.validatedOutput) entry.record.validatedOutput = entry.record.protocolOutput;
          }
        } catch (e: any) {
          entry.errors.push(`public view error: ${e?.message}`);
        }

        // Unified output
        entry.record.output = entry.record.synthesizedOutput ?? entry.record.validatedOutput ?? entry.record.standardOutput ?? "";
        entry.record.completedAt = new Date().toISOString();
        entry.record.durationMs = entry.record.startedAt
          ? (new Date(entry.record.completedAt).getTime() - new Date(entry.record.startedAt).getTime())
          : null;
        entry.record.errors = entry.errors;
        entry.status = "done";

        // Write per-prompt JSON file
        const fname = `p${pad2(entry.idx)}_session.json`;
        await fs.writeFile(path.join(OUT_DIR, fname), JSON.stringify(entry.record, null, 2));
        console.log(`  [${tag}] Written ${fname} (pub=${entry.record.publicationState} baseline=${(entry.record.baselineOutput ?? "").length}ch validated=${(entry.record.validatedOutput ?? "").length}ch)`);
      }
    }

    // Save state after each iteration
    await saveState(state);

    const remaining = state.sessions.filter(s => s.status === "submitted").length;
    if (remaining === 0) {
      console.log("\n[collect] All sessions complete!");
      break;
    }

    const timeLeft = deadline - Date.now();
    if (timeLeft < POLL_INTERVAL_MS + 2000) {
      console.log(`[collect] Time budget exhausted (${remaining} sessions still pending). Run 'collect' again.`);
      break;
    }

    console.log(`[collect] ${remaining} pending — sleeping ${POLL_INTERVAL_MS / 1000}s...`);
    await sleep(POLL_INTERVAL_MS);
  }

  const allDone = state.sessions.every(s => s.status !== "submitted");
  if (allDone) {
    console.log("\n[collect] Run 'report' mode to generate FINAL_BETA_35_LIVE_COMPARATIVE_REPORT.md");
  }
}

// ---------------------------------------------------------------------------
// MODE: report
// ---------------------------------------------------------------------------
async function modeReport(): Promise<void> {
  const state = await loadState();
  if (!state) {
    throw new Error(`No state file at ${STATE_FILE}`);
  }

  const records: any[] = [];
  for (const entry of state.sessions) {
    const fname = path.join(OUT_DIR, `p${pad2(entry.idx)}_session.json`);
    try {
      const raw = await fs.readFile(fname, "utf8");
      records.push(JSON.parse(raw));
    } catch {
      // Fall back to in-state record
      records.push(entry.record);
    }
  }

  records.sort((a, b) => a.idx - b.idx);

  const now = new Date().toISOString();
  const done = records.filter(r => TERMINAL_STATUSES.has(r.finalStatus ?? "")).length;
  const total = records.length;
  const advisory = records.filter(r => r.publicationState === "advisory").length;
  const certified = records.filter(r => r.publicationState === "certified").length;
  const withheld = records.filter(r => r.publicationState === "withheld").length;
  const failovers = records.filter(r => r.failoverTriggered).length;
  const watchdogs = records.filter(r => r.watchdogTriggered).length;
  const avgSynthMs = records.filter(r => r.synthesisMs).reduce((s, r) => s + r.synthesisMs, 0) / (records.filter(r => r.synthesisMs).length || 1);

  function fmt(n: number | null | undefined): string {
    if (n == null) return "N/A";
    if (n >= 1000) return `${(n / 1000).toFixed(1)}s`;
    return `${n}ms`;
  }

  function pub(state: string | null): string {
    if (!state) return "—";
    return state === "certified" ? "✅ certified" :
           state === "advisory" ? "⚠ advisory" :
           state === "withheld" ? "🔴 withheld" : state;
  }

  const lines: string[] = [];

  lines.push(`# FINAL BETA 35 — Live Cross-Model Validation Report`);
  lines.push(``);
  lines.push(`**Generated:** ${now}`);
  lines.push(`**Task Ref:** #1357`);
  lines.push(`**Invite Code:** \`${state.inviteCode}\``);
  lines.push(`**Target:** ${BASE}`);
  lines.push(`**Run Started:** ${state.startedAt}`);
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 1 — Executive Summary`);
  lines.push(``);
  lines.push(`This report documents the FINAL BETA 35 live cross-model validation run of the RESONANCE`);
  lines.push(`Runtime Engine against production (https://urbanwolfprotocol.com). All 15 stress-test`);
  lines.push(`prompts from the RES⚙NANCE Cross-Model Stress Test Suite were submitted under invite`);
  lines.push(`code \`${state.inviteCode}\` with full telemetry capture.`);
  lines.push(``);
  lines.push(`| Metric | Value |`);
  lines.push(`|--------|-------|`);
  lines.push(`| Prompts executed | ${done} / ${total} |`);
  lines.push(`| Certified outputs | ${certified} |`);
  lines.push(`| Advisory outputs | ${advisory} |`);
  lines.push(`| Withheld outputs | ${withheld} |`);
  lines.push(`| Failover triggered | ${failovers} |`);
  lines.push(`| Watchdog triggered | ${watchdogs} |`);
  lines.push(`| Avg synthesis time | ${fmt(Math.round(avgSynthMs))} |`);
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 2 — Prompt-by-Prompt Telemetry`);
  lines.push(``);
  lines.push(`| # | Label | Session | Status | Publication | Route | Failover | Synth Time | Baseline | Validated |`);
  lines.push(`|---|-------|---------|--------|-------------|-------|----------|------------|----------|-----------|`);

  for (const r of records) {
    const baseLen = (r.baselineOutput ?? "").length;
    const validLen = (r.validatedOutput ?? r.protocolOutput ?? "").length;
    lines.push(
      `| P${pad2(r.idx)} | ${r.label} | \`${r.sessionId ?? "—"}\` | ${r.finalStatus ?? "—"} | ` +
      `${pub(r.publicationState)} | ${r.routeFamily ?? "—"} | ${r.failoverTriggered ? "Yes" : "No"} | ` +
      `${fmt(r.synthesisMs)} | ${baseLen}ch | ${validLen}ch |`
    );
  }

  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 3 — Standard AI vs Deep Analysis Comparison`);
  lines.push(``);
  lines.push(`Each prompt produced two outputs: the Standard AI First-Pass (baseline) and the`);
  lines.push(`Deep Analysis (validated/synthesized). Excerpts below for each prompt.`);
  lines.push(``);

  for (const r of records) {
    const tag = `P${pad2(r.idx)}`;
    const baseline = r.baselineOutput ?? r.standardOutput ?? "";
    const validated = r.synthesizedOutput ?? r.validatedOutput ?? r.protocolOutput ?? "";
    lines.push(`### ${tag} — ${r.label}`);
    lines.push(``);
    lines.push(`**Session ID:** \`${r.sessionId ?? "N/A"}\` | **Status:** ${r.finalStatus ?? "—"} | **Publication:** ${r.publicationState ?? "—"}`);
    lines.push(``);
    lines.push(`**Route:** ${r.routeFamily ?? "—"} | **Profile:** ${r.routeProfile ?? "—"} | **Cert tier:** ${r.certificationTier ?? "—"}`);
    lines.push(``);
    if (r.errors?.length > 0) {
      lines.push(`> ⚠ **Errors:** ${r.errors.join(" | ")}`);
      lines.push(``);
    }
    lines.push(`#### Standard AI First-Pass (BASELINE)`);
    lines.push(``);
    if (baseline) {
      lines.push("```");
      lines.push(baseline.slice(0, 1200) + (baseline.length > 1200 ? "\n[truncated — full output in JSON capture]" : ""));
      lines.push("```");
    } else {
      lines.push(`_No baseline output captured._`);
    }
    lines.push(``);
    lines.push(`#### Deep Analysis — Validated Output`);
    lines.push(``);
    if (validated) {
      lines.push("```");
      lines.push(validated.slice(0, 1200) + (validated.length > 1200 ? "\n[truncated — full output in JSON capture]" : ""));
      lines.push("```");
    } else {
      lines.push(`_No validated output captured._`);
    }
    lines.push(``);
    lines.push(`**Output length delta:** baseline ${(baseline).length}ch → validated ${validated.length}ch (${validated.length > 0 ? ((validated.length / Math.max(baseline.length, 1) - 1) * 100).toFixed(0) + "%" : "N/A"} change)`);
    lines.push(``);
    lines.push(`---`);
    lines.push(``);
  }

  lines.push(`## Section 4 — Cross-Model Failover Analysis`);
  lines.push(``);
  lines.push(`Provider failover was triggered in **${failovers}/${total}** sessions.`);
  lines.push(`Watchdog activation recorded in **${watchdogs}/${total}** sessions.`);
  lines.push(``);

  const failoverSessions = records.filter(r => r.failoverTriggered);
  if (failoverSessions.length > 0) {
    lines.push(`| Prompt | Session | Primary Provider | Failover | Model |`);
    lines.push(`|--------|---------|-----------------|---------|-------|`);
    for (const r of failoverSessions) {
      lines.push(`| P${pad2(r.idx)} ${r.label} | \`${r.sessionId}\` | ${r.provider ?? "—"} | Yes | ${r.model ?? "—"} |`);
    }
  } else {
    lines.push(`No failover events recorded in this run.`);
  }
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 5 — Certification & Publication Analysis`);
  lines.push(``);
  lines.push(`The RESONANCE certification engine resolved each session to one of three terminal`);
  lines.push(`states: **certified** (full chain integrity), **advisory** (partial/recovered), or`);
  lines.push(`**withheld** (quality gate failure).`);
  lines.push(``);
  lines.push(`| Publication State | Count | % |`);
  lines.push(`|------------------|-------|---|`);

  const pubCounts: Record<string, number> = {};
  for (const r of records) {
    const k = r.publicationState ?? "unknown";
    pubCounts[k] = (pubCounts[k] ?? 0) + 1;
  }
  for (const [k, v] of Object.entries(pubCounts).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${k} | ${v} | ${((v / total) * 100).toFixed(0)}% |`);
  }
  lines.push(``);
  lines.push(`**Certification tier breakdown:**`);
  lines.push(``);
  const tierCounts: Record<string, number> = {};
  for (const r of records) {
    const k = r.certificationTier ?? "unknown";
    tierCounts[k] = (tierCounts[k] ?? 0) + 1;
  }
  for (const [k, v] of Object.entries(tierCounts).sort((a, b) => b[1] - a[1])) {
    lines.push(`- **${k}**: ${v} sessions`);
  }
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 6 — Hardlock & Error Analysis`);
  lines.push(``);
  const hardlocked = records.filter(r => r.finalStatus?.startsWith("hardlock"));
  const withErrors = records.filter(r => (r.errors?.length ?? 0) > 0);
  lines.push(`- **Hardlocked sessions:** ${hardlocked.length}`);
  lines.push(`- **Sessions with errors:** ${withErrors.length}`);
  lines.push(``);

  if (withErrors.length > 0) {
    lines.push(`| Prompt | Errors |`);
    lines.push(`|--------|--------|`);
    for (const r of withErrors) {
      lines.push(`| P${pad2(r.idx)} | ${(r.errors ?? []).join("; ").slice(0, 200)} |`);
    }
    lines.push(``);
  }
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 7 — Synthesis & Performance Metrics`);
  lines.push(``);
  lines.push(`| Prompt | Synthesis Time | Retry | Baseline Retry | Poll Count |`);
  lines.push(`|--------|---------------|-------|---------------|-----------|`);
  for (const r of records) {
    lines.push(`| P${pad2(r.idx)} | ${fmt(r.synthesisMs)} | ${r.retryCount ?? 0} | ${r.baselineRetryCount ?? 0} | ${r.pollCount ?? 0} |`);
  }
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## Section 8 — Capture File Index`);
  lines.push(``);
  lines.push(`All raw session data is captured in the following files:`);
  lines.push(``);
  lines.push(`| File | Prompt | Session ID | Status |`);
  lines.push(`|------|--------|-----------|--------|`);
  for (const r of records) {
    const fname = `p${pad2(r.idx)}_session.json`;
    lines.push(`| \`${fname}\` | P${pad2(r.idx)} ${r.label} | \`${r.sessionId ?? "—"}\` | ${r.finalStatus ?? "—"} |`);
  }
  lines.push(``);
  lines.push(`**State file:** \`${STATE_FILE}\``);
  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`*Report generated by RESONANCE QA Harness v1357 — Task #1357 FINAL BETA 35*`);

  const reportContent = lines.join("\n");
  const reportPath = path.join(OUT_DIR, "FINAL_BETA_35_LIVE_COMPARATIVE_REPORT.md");
  await fs.writeFile(reportPath, reportContent);
  console.log(`\n[report] Written: ${reportPath}`);
  console.log(`[report] ${lines.length} lines, ${reportContent.length} chars`);
  console.log(`[report] Coverage: ${done}/${total} prompts with terminal status`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
const mode = process.argv[2] ?? "submit";

async function main(): Promise<void> {
  console.log(`\n╔══════════════════════════════════════════════════════╗`);
  console.log(`║  RESONANCE Beta35 Chunked Runner — mode: ${mode.padEnd(10)} ║`);
  console.log(`╚══════════════════════════════════════════════════════╝\n`);

  switch (mode) {
    case "submit":  return modeSubmit();
    case "collect": return modeCollect();
    case "report":  return modeReport();
    default:
      throw new Error(`Unknown mode: ${mode}. Use submit | collect | report`);
  }
}

main().catch((e) => {
  console.error("[FATAL]", e);
  process.exit(1);
});
