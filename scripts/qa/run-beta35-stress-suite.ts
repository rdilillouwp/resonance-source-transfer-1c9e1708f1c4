#!/usr/bin/env tsx
/**
 * Task #1357 — FINAL BETA 35 Live Cross-Model Validation Run
 *
 * Executes all 15 RES⚙NANCE Cross-Model Stress Test Suite prompts against
 * the live production system under invite code FINALBETA35, captures full
 * runtime telemetry per prompt, and writes per-prompt JSON capture files.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... VALIDATION_BYPASS_TOKEN=... \
 *     npx tsx scripts/qa/run-beta35-stress-suite.ts
 *
 * Optional env vars:
 *   BASE_URL        — target (default: https://urbanwolfprotocol.com)
 *   QA_OUT_DIR      — output dir (default: .local/qa/beta35/<timestamp>)
 *   INVITE_CODE     — reuse an existing invite instead of minting FINALBETA35
 *   POLL_TIMEOUT    — max seconds to poll per prompt (default: 900)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/beta35/${new Date().toISOString().replace(/[:.]/g, "-")}`;

// Task #1358 — default to sequential execution so sessions are never flooded
// simultaneously, which causes `unknown` status on sessions that wait for a
// concurrency slot beyond the runner's poll timeout. Max of 3 without explicit
// override. The for-loop below is inherently sequential; this constant documents
// the intended maximum and guards against accidental parallel rewrites.
const BETA35_RUNNER_CONCURRENCY = Math.min(
  3,
  Number(process.env.BETA35_RUNNER_CONCURRENCY ?? 1),
);
if (BETA35_RUNNER_CONCURRENCY > 1) {
  console.warn(
    `[init] BETA35_RUNNER_CONCURRENCY=${BETA35_RUNNER_CONCURRENCY} — non-sequential mode active; ` +
    `this may cause 'unknown' session status at high load (recommended: 1).`,
  );
}

// ---------------------------------------------------------------------------
// 15 RES⚙NANCE Cross-Model Stress Test Suite prompts (verbatim from spec)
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
// HTTP helpers (self-contained — no dependency on _lib.ts for portability)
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

  get(name: string): string | undefined {
    return this.store.get(name);
  }

  toHeader(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function readSetCookieList(headers: Headers): string[] {
  // Node 18+ fetch Headers exposes getSetCookie() as a typed method.
  // Use a structural check rather than an any-cast to avoid unsafe widening.
  type HeadersWithGetSetCookie = Headers & { getSetCookie(): string[] };
  const h = headers as HeadersWithGetSetCookie;
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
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
    "user-agent": "QA-Beta35-StressSuite/1.0",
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
  try {
    json = JSON.parse(text);
  } catch {
    /* keep raw text */
  }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD env vars are required");
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[init] Output dir: ${OUT_DIR}`);
  console.log(`[init] Target: ${BASE}`);
  console.log(`[init] Prompts: ${ALL_PROMPTS.length}`);

  // ── Step 1: Admin login ────────────────────────────────────────────────────
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(
    adminJar,
    "POST",
    "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    true,
  );
  if (loginResp.status !== 200) {
    throw new Error(`Admin login failed: ${loginResp.status} ${JSON.stringify(loginResp.json)}`);
  }
  console.log("[1] Admin login OK");

  const adminFlowLog: Record<string, any> = {
    loginStatus: loginResp.status,
    loginAt: new Date().toISOString(),
  };

  // ── Step 1b: Fresh bypass token ───────────────────────────────────────────
  {
    let egressIp: string | null = null;
    const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;

    if (bypassSecret) {
      try {
        const ipResp = await fetch("https://api.ipify.org?format=text");
        if (ipResp.ok) egressIp = (await ipResp.text()).trim();
      } catch (err) {
        console.warn(`[1b] api.ipify.org fetch failed: ${err}`);
      }
      if (egressIp) {
        const day = utcDay();
        BYPASS = computeValidationBypassToken(bypassSecret, egressIp, day);
        console.log(`[1b] Fresh bypass token (local): ip=${egressIp} day=${day} prefix=${BYPASS.slice(0, 8)}`);
        adminFlowLog.bypassTokenSource = "local";
        adminFlowLog.egressIp = egressIp;
      }
    }

    if (!egressIp) {
      const bypassResp = await http(adminJar, "GET", "/api/admin/qa/bypass-token", undefined, true);
      if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
        BYPASS = bypassResp.json.token;
        egressIp = bypassResp.json.ip ?? null;
        console.log(`[1b] Fresh bypass token (server): ip=${egressIp ?? "?"} prefix=${BYPASS.slice(0, 8)}`);
        adminFlowLog.bypassTokenSource = "server";
        adminFlowLog.egressIp = egressIp;
      } else {
        console.warn(`[1b] Using static VALIDATION_BYPASS_TOKEN (may be stale)`);
        adminFlowLog.bypassTokenSource = "static_fallback";
      }
    }

    if (egressIp) {
      const encodedIp = encodeURIComponent(egressIp);
      const banClearResp = await http(adminJar, "DELETE", `/api/admin/bans/${encodedIp}`, undefined, true);
      console.log(`[1b] Ban-clear for ${egressIp}: ${banClearResp.status}`);
      adminFlowLog.banClearStatus = banClearResp.status;
    }
  }

  // ── Step 2: Mint FINALBETA35 invite ────────────────────────────────────────
  let inviteCode = process.env.INVITE_CODE ?? "";
  let inviteId: number | null = null;
  let inviteRecord: any = null;

  if (!inviteCode) {
    const invitePayload = {
      label: "FINAL BETA 35",
      maxUses: 35,
      customCode: "FINALBETA35",
      adaptiveCalibrationEnabled: true,
      expiresInDays: 7,
    };
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", invitePayload, true);
    console.log(`[2] Invite mint status: ${inviteResp.status}`);
    adminFlowLog.inviteMintStatus = inviteResp.status;
    adminFlowLog.inviteMintPayload = invitePayload;
    adminFlowLog.inviteMintResponse = inviteResp.json;

    if (![200, 201].includes(inviteResp.status)) {
      // Might already exist — try to look it up
      console.warn(`[2] Invite mint failed (${inviteResp.status}) — attempting lookup of FINALBETA35`);
      const lookupResp = await http(adminJar, "GET", "/api/admin/invite-codes", undefined, true);
      const codes: any[] = lookupResp.json?.inviteCodes ?? lookupResp.json?.codes ?? [];
      const existing = codes.find((c: any) => c.code === "FINALBETA35");
      if (existing) {
        inviteCode = existing.code;
        inviteId = existing.id;
        inviteRecord = existing;
        console.log(`[2] Found existing FINALBETA35 (id=${inviteId} uses=${existing.currentUses}/${existing.maxUses})`);
        adminFlowLog.inviteSource = "existing_lookup";
      } else {
        throw new Error(`Invite creation failed and FINALBETA35 not found: ${inviteResp.status}`);
      }
    } else {
      inviteCode = inviteResp.json?.code ?? "FINALBETA35";
      inviteId = inviteResp.json?.id ?? null;
      inviteRecord = inviteResp.json;
    }
  } else {
    console.log(`[2] Reusing existing invite code: ${inviteCode}`);
    adminFlowLog.inviteSource = "env_INVITE_CODE";
  }

  // Verify invite via admin list
  const verifyResp = await http(adminJar, "GET", "/api/admin/invite-codes", undefined, true);
  const allCodes: any[] = verifyResp.json?.inviteCodes ?? verifyResp.json?.codes ?? [];
  const verifiedInvite = allCodes.find((c: any) => c.code === inviteCode) ?? inviteRecord;
  adminFlowLog.inviteVerification = {
    code: inviteCode,
    id: verifiedInvite?.id ?? inviteId,
    maxUses: verifiedInvite?.maxUses,
    currentUses: verifiedInvite?.currentUses,
    isActive: verifiedInvite?.isActive,
    expiresAt: verifiedInvite?.expiresAt,
    adaptiveCalibrationEnabled: verifiedInvite?.adaptiveCalibrationEnabled,
    verifiedAt: new Date().toISOString(),
  };
  console.log(`[2] Invite verified: code=${inviteCode} maxUses=${verifiedInvite?.maxUses} active=${verifiedInvite?.isActive}`);

  const inviteJson = {
    code: inviteCode,
    id: verifiedInvite?.id ?? inviteId,
    maxUses: verifiedInvite?.maxUses,
    currentUses: verifiedInvite?.currentUses,
    isActive: verifiedInvite?.isActive,
    expiresAt: verifiedInvite?.expiresAt,
    adaptiveCalibrationEnabled: verifiedInvite?.adaptiveCalibrationEnabled,
    createdAt: new Date().toISOString(),
    adminFlowLog,
  };
  await fs.writeFile(path.join(OUT_DIR, "_invite.json"), JSON.stringify(inviteJson, null, 2));
  console.log(`[2] _invite.json written`);

  // ── Step 3: Run all 15 prompts ────────────────────────────────────────────
  const results: any[] = [];
  const runStartedAt = new Date().toISOString();

  const TERMINAL_STATUSES = new Set([
    "completed",
    "failed",
    "knowledge_gap",
    "completed_with_errors",
    "hardlocked",
    "hardlocked_reviewable",
    "advisory",
    "withheld",
    "cancelled",
  ]);

  for (const prompt of ALL_PROMPTS) {
    const tag = `P${pad2(prompt.idx)}`;
    console.log(`\n[${tag}] ── ${prompt.label} ──────────────────────`);
    console.log(`[${tag}] Prompt preview: "${prompt.body.slice(0, 80).replace(/\n/g, " ")}..."`);

    const record: any = {
      idx: prompt.idx,
      label: prompt.label,
      promptBody: prompt.body,
      startedAt: new Date().toISOString(),
      // Will be populated during execution:
      sessionId: null,
      provider: null,
      model: null,
      redeemStatus: null,
      runStatus: null,
      finalStatus: null,
      runnerStatus: null,
      forceFailed: false,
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
    };

    try {
      // Fresh public session per prompt
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

      // Redeem invite (public flow)
      const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", {
        code: inviteCode,
        termsAccepted: true,
      });
      record.redeemStatus = redeemResp.status;

      if (redeemResp.status === 403 || redeemResp.status === 429) {
        record.finalStatus = "SECURITY_BLOCKED";
        record.errors.push(`redeem security_blocked: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 300)}`);
        console.warn(`  [${tag}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }
      if (redeemResp.status !== 200) {
        record.errors.push(`redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 300)}`);
        record.finalStatus = "REDEEM_FAILED";
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }

      console.log(`  [${tag}] Invite redeemed OK`);

      // Submit run
      const runResp = await http(
        userJar,
        "POST",
        "/api/public/run",
        { input: prompt.body, provider: "openai" },
        false,
        { "x-qa-prompt-id": String(prompt.idx) },
      );
      record.runStatus = runResp.status;

      if (runResp.status === 403 || runResp.status === 429) {
        record.finalStatus = "SECURITY_BLOCKED";
        record.errors.push(`run security_blocked: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 300)}`);
        console.warn(`  [${tag}] SECURITY_BLOCKED at run (${runResp.status})`);
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }

      const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
      record.sessionId = rawSid ? Number(rawSid) : null;

      if (!record.sessionId) {
        record.errors.push(`no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 300)}`);
        record.finalStatus = "NO_SESSION_ID";
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }

      console.log(`  [${tag}] Submitted sid=${record.sessionId}. Polling (timeout ${POLL_TIMEOUT / 1000}s)...`);

      // Poll until terminal
      const deadline = Date.now() + POLL_TIMEOUT;
      let pollCount = 0;
      let terminal = false;

      // Unknown-session recovery state: track consecutive polls with no progress
      // (unchanged status + unchanged phase count). After STALL_RECOVERY_THRESHOLD
      // polls of zero progress, attempt an early force-fail recovery instead of
      // silently waiting for the full deadline.
      const STALL_RECOVERY_THRESHOLD = 18; // 18 × 10s = 3 min stall before recovery
      let _stallSinceStatus: string | null = null;
      let _stallSincePhase: number = 0;
      let _stallPollCount: number = 0;
      let _recoveryAttempted: boolean = false;

      while (Date.now() < deadline && !terminal) {
        await sleep(10000);
        pollCount++;
        record.pollCount = pollCount;

        try {
          const pollResp = await http(
            adminJar,
            "GET",
            `/api/admin/sessions/${record.sessionId}`,
            undefined,
            true,
          );
          let sess: any =
            pollResp.status === 200 ? pollResp.json?.session ?? pollResp.json : null;

          if (!sess || typeof sess.status !== "string") {
            const listResp = await http(
              adminJar,
              "GET",
              `/api/admin/sessions?limit=30`,
              undefined,
              true,
            );
            const sessions: any[] = listResp.json?.sessions ?? [];
            sess = sessions.find((s: any) => Number(s.id) === record.sessionId) ?? null;
          }

          if (!sess) {
            if (pollCount % 6 === 0)
              console.log(`  [${tag}] Poll #${pollCount}: session not found yet`);
            continue;
          }

          const status: string = sess.status ?? "";
          const completed: number = sess.completedCount ?? sess.currentPhaseIndex ?? 0;
          const total: number = sess.routePhaseCount ?? sess.totalPhases ?? 0;

          if (!record.routeFamily && (sess.routeFamily ?? sess.route))
            record.routeFamily = sess.routeFamily ?? sess.route;
          if (!record.routeProfile && sess.routeProfile)
            record.routeProfile = sess.routeProfile;

          if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
            console.log(
              `  [${tag}] Poll #${pollCount}: status=${status} phases=${completed}/${total} route=${record.routeFamily ?? "?"}`
            );
          }

          if (TERMINAL_STATUSES.has(status)) {
            terminal = true;
            record.finalStatus = status;
            record.runnerStatus = "terminal";
          } else {
            // Unknown-session recovery: detect sessions stuck with no progress.
            // A session is "stalling" when its status and phase count have not
            // changed across consecutive polls. After STALL_RECOVERY_THRESHOLD
            // polls of zero progress, attempt an early recovery force-fail.
            const statusChanged = status !== _stallSinceStatus;
            const phaseAdvanced = completed > _stallSincePhase;
            if (statusChanged || phaseAdvanced) {
              _stallSinceStatus = status;
              _stallSincePhase = completed;
              _stallPollCount = 0;
            } else {
              _stallPollCount++;
              if (_stallPollCount >= STALL_RECOVERY_THRESHOLD && !_recoveryAttempted) {
                _recoveryAttempted = true;
                console.warn(
                  `  [${tag}] Poll #${pollCount}: session ${record.sessionId} stalled ` +
                  `(status=${status} phases=${completed}/${total} for ${_stallPollCount} polls) — ` +
                  `attempting early recovery force-fail`,
                );
                record.errors.push(
                  `unknown_session_stall: status=${status} phases=${completed}/${total} stalled for ${_stallPollCount} polls — early recovery triggered`,
                );
                try {
                  const recoveryResp = await http(
                    adminJar,
                    "POST",
                    `/api/admin/sessions/${record.sessionId}/force-fail`,
                    { reason: `QA stall-recovery: status=${status} phases=${completed}/${total} stalled ${_stallPollCount} polls (10s each)` },
                    true,
                  );
                  if (recoveryResp.status === 200) {
                    console.log(`  [${tag}] Stall-recovery force-fail succeeded — continuing to poll for terminal`);
                  } else {
                    console.warn(
                      `  [${tag}] Stall-recovery force-fail returned ${recoveryResp.status}: ${JSON.stringify(recoveryResp.json).slice(0, 200)}`,
                    );
                  }
                } catch (re: any) {
                  record.errors.push(`stall-recovery error: ${re?.message}`);
                }
              }
            }
          }
        } catch (e: any) {
          if (pollCount % 6 === 0)
            console.log(`  [${tag}] Poll error: ${e?.message}`);
        }
      }

      if (!terminal) {
        // Task #1358 — poll timeout: runnerStatus=timeout_waiting_for_terminal is the
        // permanent label for this class of result. It must NOT be mutated even if a
        // subsequent force-fail call succeeds, because that would hide the fact that
        // the session did not produce an explicit terminal state within the runner's
        // poll window. Force-fail success/failure is tracked separately via forceFailed.
        record.runnerStatus = "timeout_waiting_for_terminal";
        record.finalStatus = "timeout_waiting_for_terminal";
        record.errors.push("Poll timeout reached without terminal status");
        if (record.sessionId) {
          try {
            const ffResp = await http(
              adminJar,
              "POST",
              `/api/admin/sessions/${record.sessionId}/force-fail`,
              { reason: "QA runner poll timeout — force-failing for explicit terminal state" },
              true,
            );
            if (ffResp.status === 200) {
              record.forceFailed = true;
              console.log(
                `  [${tag}] Timed-out session ${record.sessionId} force-failed via admin API (runnerStatus stays timeout_waiting_for_terminal)`,
              );
            } else {
              record.forceFailed = false;
              console.warn(
                `  [${tag}] force-fail returned ${ffResp.status}: ${JSON.stringify(ffResp.json).slice(0, 200)}`,
              );
            }
          } catch (fe: any) {
            record.forceFailed = false;
            record.errors.push(`force-fail error: ${fe?.message}`);
          }
        }
      }
      console.log(`  [${tag}] Terminal: ${record.finalStatus} runnerStatus=${record.runnerStatus} forceFailed=${record.forceFailed} (${pollCount} polls)`);

      // ── Admin content capture ───────────────────────────────────────────
      try {
        const contentResp = await http(
          adminJar,
          "GET",
          `/api/admin/sessions/${record.sessionId}/content`,
          undefined,
          true,
        );
        record.adminContentStatus = contentResp.status;

        if (contentResp.status === 200 && contentResp.json) {
          const sess = contentResp.json.session ?? {};
          record.publicationState = sess.publicationState ?? null;
          record.sessionFinalStatus = sess.finalStatus ?? null;
          record.routeFamily = sess.routeFamily ?? sess.route ?? record.routeFamily ?? null;
          record.routeProfile = sess.routeProfile ?? record.routeProfile ?? null;
          record.certificationTier = sess.certificationTier ?? sess.adaptiveIntelligence?.certificationTier ?? null;
          record.publicationReasonCode = sess.publicationReasonCode ?? sess.adaptiveIntelligence?.publicationReasonCode ?? null;
          record.retryCount = sess.retryCount ?? null;
          record.baselineRetryCount = sess.baselineRetryCount ?? null;

          // Detect failover: provider/model info
          const ai = sess.adaptiveIntelligence ?? {};
          record.provider = sess.provider ?? ai.provider ?? null;
          record.model = sess.model ?? ai.model ?? null;
          record.failoverTriggered = !!(ai.failoverTriggered ?? ai.anthropicFallbackUsed ?? false);
          record.watchdogTriggered = !!(ai.watchdogActivated ?? ai.watchdogTriggered ?? false);

          // Synthesis duration
          record.synthesisMs = sess.synthesisDurationMs ?? sess.synthesisMs ?? ai.synthesisMs ?? null;

          // Outputs
          record.synthesizedOutput = contentResp.json.synthesizedOutput ?? sess.synthesizedOutput ?? null;
          record.validatedOutput = contentResp.json.validatedOutput ?? contentResp.json.finalOutput ?? sess.finalOutput ?? null;
          record.baselineOutput = contentResp.json.baselineOutput ?? sess.baselineOutput ?? null;

          // Store full raw response (for audit)
          record.adminContentRaw = contentResp.json;
        } else {
          record.errors.push(`admin content fetch returned ${contentResp.status}`);
        }
      } catch (e: any) {
        record.errors.push(`admin content error: ${e?.message}`);
      }

      // ── Public view capture (baseline = standardOutput, validated = protocolOutput) ──
      try {
        const viewResp = await http(
          userJar,
          "GET",
          `/api/public/session/${record.sessionId}/view`,
        );
        record.publicViewStatus = viewResp.status;

        if (viewResp.status === 200 && viewResp.json) {
          record.standardOutput = viewResp.json.standardOutput ?? null;
          record.protocolOutput = viewResp.json.protocolOutput ?? null;
          record.publicViewRaw = viewResp.json;

          // Fallback: if admin didn't give us outputs, use public view
          if (!record.baselineOutput) record.baselineOutput = record.standardOutput;
          if (!record.validatedOutput) record.validatedOutput = record.protocolOutput;
        } else {
          record.errors.push(`public view fetch returned ${viewResp.status}`);
        }
      } catch (e: any) {
        record.errors.push(`public view error: ${e?.message}`);
      }

      // Derived unified output field
      record.output = record.synthesizedOutput ?? record.validatedOutput ?? record.standardOutput ?? "";

    } catch (e: any) {
      record.errors.push(e?.message ?? String(e));
      record.finalStatus = record.finalStatus ?? "harness_error";
    }

    record.completedAt = new Date().toISOString();
    record.durationMs = new Date(record.completedAt).getTime() - new Date(record.startedAt).getTime();

    const outputLen = (record.output ?? "").length;
    const baseLen = (record.baselineOutput ?? "").length;
    const validLen = (record.validatedOutput ?? "").length;
    console.log(
      `  [${tag}] Done. pub=${record.publicationState} status=${record.finalStatus} baseline=${baseLen}ch validated=${validLen}ch synth=${outputLen}ch`
    );
    if (record.output) {
      console.log(`  [${tag}] Preview: ${record.output.slice(0, 120).replace(/\n/g, " ")}`);
    }
    if (record.errors.length > 0) {
      console.warn(`  [${tag}] Errors: ${record.errors.join(" | ")}`);
    }

    results.push(record);
    await flushPromptFile(OUT_DIR, record);

    // Also write rolling results.json (crash-safe)
    await fs.writeFile(
      path.join(OUT_DIR, "results.json"),
      JSON.stringify(results, null, 2),
    );
  }

  // ── Step 4: Write _summary.json ──────────────────────────────────────────
  const summary = {
    taskRef: "1357",
    label: "FINAL BETA 35 — Live Cross-Model Validation Run",
    inviteCode,
    baseUrl: BASE,
    runStartedAt,
    runCompletedAt: new Date().toISOString(),
    promptCount: ALL_PROMPTS.length,
    sequentialMode: BETA35_RUNNER_CONCURRENCY === 1,
    runnerConcurrency: BETA35_RUNNER_CONCURRENCY,
    terminalCounts: countTerminals(results),
    certifiedCount: results.filter(r => r.publicationState === "certified").length,
    advisoryCount: results.filter(r => r.publicationState === "advisory").length,
    withheldCount: results.filter(r => r.publicationState === "withheld").length,
    failedTerminalCount: results.filter(r =>
      r.runnerStatus === "terminal" && ["failed", "hardlocked", "hardlocked_reviewable"].includes(r.finalStatus ?? ""),
    ).length,
    failedRecoverableCount: results.filter(r => r.forceFailed === true).length,
    unknownCount: results.filter(r => !r.finalStatus || r.finalStatus === "unknown").length,
    timeoutCount: results.filter(r => r.runnerStatus === "timeout_waiting_for_terminal").length,
    outputCollapseCount: results.filter(r =>
      (r.adminContentRaw?.session?.adaptiveIntelligence?.breachOutputCollapse) === true,
    ).length,
    avgQueueWaitMs: (() => {
      const vals = results
        .map(r => r.adminContentRaw?.session?.adaptiveIntelligence?.aiQueueWaitMs)
        .filter((v): v is number => typeof v === "number");
      return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    })(),
    avgSynthesisMs: (() => {
      const vals = results.map(r => r.synthesisMs).filter((v): v is number => typeof v === "number");
      return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    })(),
    prompts: results.map((r) => ({
      idx: r.idx,
      label: r.label,
      sessionId: r.sessionId,
      provider: r.provider,
      model: r.model,
      finalStatus: r.finalStatus,
      publicationState: r.publicationState,
      sessionFinalStatus: r.sessionFinalStatus,
      certificationTier: r.certificationTier,
      publicationReasonCode: r.publicationReasonCode,
      routeFamily: r.routeFamily,
      routeProfile: r.routeProfile,
      durationMs: r.durationMs,
      pollCount: r.pollCount,
      retryCount: r.retryCount,
      baselineRetryCount: r.baselineRetryCount,
      failoverTriggered: r.failoverTriggered,
      watchdogTriggered: r.watchdogTriggered,
      synthesisMs: r.synthesisMs,
      baselineOutputLen: (r.baselineOutput ?? "").length,
      validatedOutputLen: (r.validatedOutput ?? "").length,
      synthesizedOutputLen: (r.synthesizedOutput ?? "").length,
      errorCount: r.errors.length,
      errors: r.errors,
      captureFile: `p${pad2(r.idx)}_session.json`,
    })),
  };

  await fs.writeFile(
    path.join(OUT_DIR, "_summary.json"),
    JSON.stringify(summary, null, 2),
  );

  // ── Final console summary ─────────────────────────────────────────────────
  console.log("\n══ BETA 35 RUN COMPLETE ══════════════════════════════════════");
  console.log(`Output dir: ${OUT_DIR}`);
  console.log(`Prompts: ${results.length} / ${ALL_PROMPTS.length}`);
  console.log("\n── Per-prompt summary ──────────────────────────────────────");
  for (const r of results) {
    const baseLen = (r.baselineOutput ?? "").length;
    const validLen = (r.validatedOutput ?? "").length;
    const errFlag = r.errors.length > 0 ? " ⚠" : "";
    console.log(
      `P${pad2(r.idx)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(r.publicationState ?? "?").padEnd(12)} ` +
        `status=${String(r.finalStatus ?? "?").padEnd(20)} baseline=${baseLen}ch validated=${validLen}ch` + errFlag,
    );
  }
  console.log("\n── Terminal counts ─────────────────────────────────────────");
  for (const [k, v] of Object.entries(summary.terminalCounts)) {
    console.log(`  ${k}: ${v}`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function flushPromptFile(outDir: string, record: any): Promise<void> {
  const fname = `p${pad2(record.idx)}_session.json`;
  await fs.writeFile(path.join(outDir, fname), JSON.stringify(record, null, 2));
}

function countTerminals(results: any[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of results) {
    const k = r.finalStatus ?? "unknown";
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
