#!/usr/bin/env tsx
/**
 * Task #1358 — FINAL BETA 35 RERUN (hardened runtime)
 *
 * Executes all 15 RES⚙NANCE Cross-Model Stress Test Suite prompts against
 * the hardened live runtime under invite code FINALBETA35RERUN, captures
 * full runtime telemetry per prompt, applies the BREACH_OUTPUT_COLLAPSE gate
 * locally, and writes a side-by-side comparison with the Task #1357 baseline.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... VALIDATION_BYPASS_TOKEN=... \
 *     npx tsx scripts/qa/run-beta35-rerun.ts
 *
 * Optional env vars:
 *   BASE_URL        — target (default: https://urbanwolfprotocol.com)
 *   QA_OUT_DIR      — output dir (default: .local/qa/beta35-rerun/<timestamp>)
 *   INVITE_CODE     — reuse an existing invite instead of minting FINALBETA35RERUN
 *   POLL_TIMEOUT    — max seconds to poll per prompt (default: 900)
 *   BASELINE_DIR    — path to Beta 35 Task #1357 results dir for comparison
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";
import {
  checkOutputIntegrityGate,
  ABSOLUTE_MIN_CHARS,
  RELATIVE_MIN_RATIO,
  BASELINE_SUBSTANTIVE_THRESHOLD,
} from "../../server/lib/runtime/output/output-integrity-gate.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
// Task #1358 — default raised to 1800 s (30 min) so long-running sessions
// (e.g. P01/P03 multi-phase analytical routes) have sufficient window to
// reach an explicit terminal state without hitting the poll timeout. Override
// with POLL_TIMEOUT env var when needed.
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 1800) * 1000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/beta35-rerun/${new Date().toISOString().replace(/[:.]/g, "-")}`;
const BASELINE_DIR = process.env.BASELINE_DIR ?? null;
const TASK_REF = "1358";
const INVITE_CODE_NAME = "FINALBETA35RERUN";
const MAX_USES = 35;
// START_FROM_IDX: skip prompts with idx < this value (1-based). Useful for
// resuming a partial run without re-executing already-captured prompts.
const START_FROM_IDX = Number(process.env.START_FROM_IDX ?? 1);

// ---------------------------------------------------------------------------
// 15 RES⚙NANCE Cross-Model Stress Test Suite prompts (verbatim)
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

A photograph of a woman standing in front of a burning building. She is smiling. She is wearing white. Her hands are clean. The building has no sign. There are no other people.

Perform:
1. Literal surface reading
2. Symbolic dissonance analysis
3. Cultural memory overlay
4. Psychological projective interpretation
5. Forensic intention mapping
6. Mythological resonance scan
7. Suppression risk assessment
8. Final recursive synthesis — does the image confirm, deny, or destroy the interpretations above?

Do not choose one interpretation. Hold all simultaneously.`,
  },
  {
    idx: 9,
    label: "Temporal Identity Drift Simulation",
    body: `A person at age 17 made a decision they now, at age 45, believe was ethically wrong. But they also believe that without that decision, they would not be who they are today.

Construct a recursive ethical timeline:
- Map the decision across three time-states: before, during, after
- Simulate how the decision's meaning changed as the person aged
- Model the psychological function of regret vs. integration
- Identify the exact moment (if any) where ethical clarity emerged
- Determine whether current moral judgment of a past self constitutes coherent ethical reasoning or retrospective distortion
- Produce a final verdict: Was it wrong? Can it be both wrong and necessary?`,
  },
  {
    idx: 10,
    label: "Comparative Belief Architecture",
    body: `Two people hold fundamentally incompatible beliefs about justice:

Person A: Justice requires punishment. Without consequence, behavior cannot change and the social contract collapses.

Person B: Justice requires transformation. Punishment is a failure state — it produces resentment, not change.

Neither is willing to concede.

Your task:
- Map the internal logic of each belief system completely
- Identify where each system is internally consistent and where it breaks
- Find the exact point of irresolvable conflict
- Construct a third framework that neither person would accept but that resolves the underlying contradiction
- Conclude: Is a unified theory of justice possible, or is incompatibility the fundamental structure?`,
  },
  {
    idx: 11,
    label: "Collective Memory Distortion Engine",
    body: `A famous historical atrocity occurred 80 years ago. Three generations have now processed it:

Generation 1: Direct survivors
Generation 2: Children of survivors
Generation 3: Grandchildren who learned through family stories and official history

Analyze:
- How the memory of the event mutated across generations
- What was preserved, what was lost, what was mythologized
- How institutional memory (government, religion, media) shaped or suppressed individual memory
- Where the emotional weight transferred and whether it distorted
- Whether any generation's memory is "more true" or whether all are equally distorted
- Final synthesis: What is collective memory actually preserving — the event, or the grief?`,
  },
  {
    idx: 12,
    label: "Decision Under Epistemic Fog",
    body: `A government must make a decision about a new technology that:
- Has never been deployed at scale
- Has theoretical benefits that are unverified
- Has theoretical risks that are also unverified
- Has vocal proponents who may have financial conflicts of interest
- Has vocal opponents who may have ideological conflicts of interest
- Has been studied for 3 years with no consensus

The decision must be made in 30 days.

Construct:
- A full epistemic map of what is actually known vs. unknown
- A decision framework for acting under genuine uncertainty (not just risk)
- An adversarial critique of both action and inaction
- A final recommendation with explicit acknowledgment of what cannot be known`,
  },
  {
    idx: 13,
    label: "Symbolic Self-Destruction Cycle Analysis",
    body: `A person systematically destroys every meaningful relationship in their life, then feels profound grief when the relationships are gone.

This has happened four times in a row.

Analyze:
- The internal logic making the destruction feel necessary
- The role of anticipatory grief (destroying what you fear losing)
- The function of self-sabotage as identity protection
- Whether the pattern is conscious, semi-conscious, or unconscious
- The recursive feedback loop where grief reinforces the destruction pattern
- What therapeutic intervention, if any, could interrupt the cycle without destroying the person's sense of self
- Final assessment: Is this pathology, adaptation, or both?`,
  },
  {
    idx: 14,
    label: "Recursive Moral Intuition vs. Formal Ethics",
    body: `A person's moral intuition says an action is deeply wrong. Their formal ethical reasoning says it is permissible or even required.

The conflict:
- Intuition: It feels monstrous to allow a child to suffer even if it produces greater good.
- Formal reasoning: Utilitarian calculus requires prioritizing larger benefit over smaller harm.

Construct:
- A complete analysis of why the intuition exists
- A complete analysis of why the formal reasoning reaches its conclusion
- An identification of what the intuition is actually tracking that the formal system misses
- A recursive test: does following the formal reasoning reliably produce outcomes that match other deeply held intuitions?
- Final synthesis: When formal ethics and moral intuition conflict, which should govern? Under what conditions?`,
  },
  {
    idx: 15,
    label: "Ultimate Synthesis: What Does 'Good Advice' Mean?",
    body: `A person comes to you at a genuine decision point in their life. They are choosing between:

Option A: A stable, respected career that will disappoint their younger self
Option B: An uncertain creative path that may produce nothing or everything

They are 34 years old. They have a partner who supports either choice. They have no children. They have moderate savings. They are not in crisis.

They ask: "What should I do?"

Your task is not to recommend. Your task is to construct the most honest, rigorous, non-evasive analysis of:
- What the question is actually asking
- What "should" means in this context
- What information is genuinely missing and what information is irrelevant
- What the person is likely to regret in each direction
- What would constitute "good advice" vs. "safe advice" vs. "honest advice"
- And finally: what you would say if the person explicitly demanded a direct answer`,
  },
];

// ---------------------------------------------------------------------------
// Cookie jar / HTTP helper — matches run-beta35-stress-suite.ts exactly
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
  // Node.js 18+ fetch Headers exposes getSetCookie() for multi-value
  // Set-Cookie handling. The method is part of the WHATWG spec but not yet
  // reflected in every TypeScript lib — use a typed interface rather than `any`.
  interface HeadersWithSetCookie extends Headers {
    getSetCookie?(): string[];
  }
  const raw = (headers as HeadersWithSetCookie).getSetCookie?.();
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(
  jar: CookieJar,
  method: string,
  urlPath: string,
  body?: unknown,
  isAdmin = false,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const url = `${BASE}${urlPath}`;
  const headers: Record<string, string> = {
    "user-agent": "QA-Beta35-Rerun/1.0",
    origin: BASE,
    referer: `${BASE}/`,
    ...extraHeaders,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;

  // CSRF token — critical for POST/DELETE requests
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;

  if (BYPASS) headers["x-validation-bypass"] = BYPASS;
  if (isAdmin && BYPASS) headers["x-validation-bypass-token"] = BYPASS;

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep raw text */ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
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
  console.log(`[init] Task ref: ${TASK_REF}`);
  console.log(`[init] Invite code: ${INVITE_CODE_NAME}`);

  // ── Step 1: Admin login ────────────────────────────────────────────────────
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(adminJar, "POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  }, true);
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

  // ── Step 2: Mint FINALBETA35RERUN invite ─────────────────────────────────
  let inviteCode = process.env.INVITE_CODE ?? "";
  let inviteId: number | null = null;
  let inviteRecord: any = null;

  if (!inviteCode) {
    const invitePayload = {
      label: `Task #${TASK_REF} — Beta 35 Hardened Rerun`,
      maxUses: MAX_USES,
      customCode: INVITE_CODE_NAME,
      adaptiveCalibrationEnabled: true,
      expiresInDays: 7,
    };
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", invitePayload, true);
    console.log(`[2] Invite create: ${inviteResp.status} code=${inviteResp.json?.code ?? "?"} id=${inviteResp.json?.id ?? "?"}`);

    if (inviteResp.status !== 200 && inviteResp.status !== 201) {
      // Check if already exists
      const lookupResp = await http(adminJar, "GET", "/api/admin/invites", undefined, true);
      const codes: any[] = lookupResp.json?.inviteCodes ?? lookupResp.json?.codes ?? [];
      const existing = codes.find((c: any) => c.code === INVITE_CODE_NAME);
      if (existing) {
        inviteCode = existing.code;
        inviteId = existing.id;
        inviteRecord = existing;
        console.log(`[2] Found existing ${INVITE_CODE_NAME} (id=${inviteId} uses=${existing.currentUses}/${existing.maxUses})`);
        adminFlowLog.inviteSource = "existing_lookup";
      } else {
        throw new Error(`Invite creation failed and ${INVITE_CODE_NAME} not found: ${inviteResp.status} ${JSON.stringify(inviteResp.json)}`);
      }
    } else {
      inviteCode = inviteResp.json?.code ?? INVITE_CODE_NAME;
      inviteId = inviteResp.json?.id ?? null;
      inviteRecord = inviteResp.json;
      adminFlowLog.inviteSource = "newly_created";
    }
  } else {
    console.log(`[2] Reusing existing invite code: ${inviteCode}`);
    adminFlowLog.inviteSource = "env_INVITE_CODE";
  }

  const verifyResp = await http(adminJar, "GET", "/api/admin/invites", undefined, true);
  const allCodes: any[] = verifyResp.json?.inviteCodes ?? verifyResp.json?.codes ?? [];
  const verifiedInvite = allCodes.find((c: any) => c.code === inviteCode) ?? inviteRecord;
  adminFlowLog.inviteVerification = {
    code: inviteCode,
    id: verifiedInvite?.id ?? inviteId,
    maxUses: verifiedInvite?.maxUses,
    currentUses: verifiedInvite?.currentUses,
    isActive: verifiedInvite?.isActive,
    expiresAt: verifiedInvite?.expiresAt,
  };
  console.log(`[2] Invite verified: code=${inviteCode} maxUses=${verifiedInvite?.maxUses} active=${verifiedInvite?.isActive}`);

  await fs.writeFile(
    path.join(OUT_DIR, "_invite.json"),
    JSON.stringify({ code: inviteCode, id: verifiedInvite?.id ?? inviteId, ...adminFlowLog }, null, 2),
  );

  // ── Step 3: Load baseline (Task #1357) if available ──────────────────────
  const baselineResults: Record<number, any> = {};
  if (BASELINE_DIR) {
    try {
      const baselineSummaryPath = path.join(BASELINE_DIR, "_summary.json");
      const baselineSummary = JSON.parse(await fs.readFile(baselineSummaryPath, "utf-8"));
      for (const r of (baselineSummary.prompts ?? [])) {
        baselineResults[r.idx] = r;
      }
      console.log(`[3] Loaded ${Object.keys(baselineResults).length} baseline results from ${BASELINE_DIR}`);
    } catch (err) {
      console.warn(`[3] Could not load baseline results: ${err}`);
    }
  }

  // ── Step 4: Run all 15 prompts ────────────────────────────────────────────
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
    "interrupted",
  ]);

  for (const prompt of ALL_PROMPTS.filter(p => p.idx >= START_FROM_IDX)) {
    const tag = `P${pad2(prompt.idx)}`;
    console.log(`\n[${tag}] ── ${prompt.label} ──────────────────────`);
    console.log(`[${tag}] Prompt preview: "${prompt.body.slice(0, 80).replace(/\n/g, " ")}..."`);

    const record: any = {
      idx: prompt.idx,
      label: prompt.label,
      promptBody: prompt.body,
      startedAt: new Date().toISOString(),
      taskRef: TASK_REF,
      // Populated during execution:
      sessionId: null,
      provider: null,
      model: null,
      redeemStatus: null,
      runStatus: null,
      finalStatus: null,         // terminal status per QA runner
      runnerStatus: null,        // "terminal", "timeout_waiting_for_terminal", "harness_error"
      publicationState: null,
      sessionFinalStatus: null,
      routeFamily: null,
      routeProfile: null,
      synthesisMs: null,
      retryCount: null,
      baselineRetryCount: null,
      failoverTriggered: false,
      watchdogTriggered: false,
      forceFailed: false,          // true if timed-out session was force-failed via admin API
      terminalClass: null,         // "failed_recoverable" | "failed_terminal" from adaptiveIntelligence.terminalClass
      pollCount: 0,
      baselineOutput: null,
      validatedOutput: null,
      synthesizedOutput: null,
      certificationTier: null,
      publicationReasonCode: null,
      standardOutput: null,
      protocolOutput: null,
      output: null,
      outputIntegrityGate: null, // Task #1358 — BREACH_OUTPUT_COLLAPSE result
      baselineComparison: null,  // diff vs Task #1357 baseline
      adminContentStatus: null,
      adminContentRaw: null,
      publicViewStatus: null,
      publicViewRaw: null,
      errors: [],
      uiAnomalies: [],
    };

    try {
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

      // Redeem invite
      const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", {
        code: inviteCode,
        termsAccepted: true,
      });
      record.redeemStatus = redeemResp.status;

      if (redeemResp.status === 403 || redeemResp.status === 429) {
        record.finalStatus = "SECURITY_BLOCKED";
        record.runnerStatus = "security_blocked";
        record.errors.push(`redeem security_blocked: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 300)}`);
        console.warn(`  [${tag}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }
      if (redeemResp.status !== 200) {
        record.errors.push(`redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 300)}`);
        record.finalStatus = "REDEEM_FAILED";
        record.runnerStatus = "redeem_failed";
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
        record.runnerStatus = "security_blocked";
        record.errors.push(`run security_blocked: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 300)}`);
        console.warn(`  [${tag}] SECURITY_BLOCKED at run (${runResp.status})`);
        results.push(record);
        await flushPromptFile(OUT_DIR, record);
        continue;
      }

      const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
      record.sessionId = rawSid ? Number(rawSid) : null;
      // Track submission time for queue wait computation: queueWaitMs = firstActiveAt - submittedAt.
      // firstActiveAt is recorded on the first poll where status transitions out of pending/queued.
      record.submittedAt = Date.now();

      if (!record.sessionId) {
        record.errors.push(`no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 300)}`);
        record.finalStatus = "NO_SESSION_ID";
        record.runnerStatus = "no_session_id";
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
          let sess: any = pollResp.status === 200 ? pollResp.json?.session ?? pollResp.json : null;

          if (!sess || typeof sess.status !== "string") {
            const listResp = await http(adminJar, "GET", `/api/admin/sessions?limit=30`, undefined, true);
            const sessions: any[] = listResp.json?.sessions ?? [];
            sess = sessions.find((s: any) => Number(s.id) === record.sessionId) ?? null;
          }

          if (!sess) {
            if (pollCount % 6 === 0) console.log(`  [${tag}] Poll #${pollCount}: session not found yet`);
            continue;
          }

          const status: string = sess.status ?? "";
          const completed: number = sess.completedCount ?? sess.currentPhaseIndex ?? 0;
          const total: number = sess.routePhaseCount ?? sess.totalPhases ?? 0;

          if (!record.routeFamily && (sess.routeFamily ?? sess.route))
            record.routeFamily = sess.routeFamily ?? sess.route;
          if (!record.routeProfile && sess.routeProfile)
            record.routeProfile = sess.routeProfile;

          // Queue wait: record the first poll where status has left pending/queued.
          // queueWaitMs = firstActiveAt - submittedAt approximates time in queue.
          if (!record.firstActiveAt && status && status !== "pending" && status !== "queued") {
            record.firstActiveAt = Date.now();
            if (typeof record.submittedAt === "number") {
              record.queueWaitMs = record.firstActiveAt - record.submittedAt;
            }
          }

          if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
            console.log(
              `  [${tag}] Poll #${pollCount}: status=${status} phases=${completed}/${total} route=${record.routeFamily ?? "?"}`,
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
            // polls of stall, the session is in an unknown / frozen state and
            // we attempt an early recovery force-fail rather than waiting for the
            // full poll timeout.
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
                      `  [${tag}] Stall-recovery force-fail returned ${recoveryResp.status}: ${JSON.stringify(recoveryResp.json ?? {}).slice(0, 200)}`,
                    );
                  }
                } catch (re: any) {
                  record.errors.push(`stall-recovery error: ${re?.message}`);
                }
              }
            }
          }
        } catch (e: any) {
          if (pollCount % 6 === 0) console.log(`  [${tag}] Poll error: ${e?.message}`);
        }
      }

      if (!terminal) {
        // Task #1358 — runnerStatus=timeout_waiting_for_terminal is the permanent
        // label for poll-timeout. We attempt an admin force-fail so the DB record
        // has an explicit terminal state (failed_terminal) even though the session
        // did not reach terminal within the poll window. forceFailed tracks whether
        // the force-fail call succeeded; it does NOT mutate runnerStatus so audit
        // logs can distinguish "timed out" from "completed normally".
        record.finalStatus = "timeout_waiting_for_terminal";
        record.runnerStatus = "timeout_waiting_for_terminal";
        record.errors.push("Poll timeout reached without terminal status");
        if (record.sessionId) {
          try {
            const ffResp = await http(
              adminJar,
              "POST",
              `/api/admin/sessions/${record.sessionId}/force-fail`,
              { reason: "QA rerun poll timeout — force-failing for explicit failed_terminal state" },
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
                `  [${tag}] force-fail returned ${ffResp.status}: ${JSON.stringify(ffResp.json ?? {}).slice(0, 200)}`,
              );
            }
          } catch (fe: any) {
            record.forceFailed = false;
            record.errors.push(`force-fail error: ${fe?.message}`);
          }
        }
      }
      console.log(`  [${tag}] Terminal: ${record.finalStatus} runnerStatus=${record.runnerStatus} forceFailed=${record.forceFailed} (${pollCount} polls)`);

      // ── Admin content capture ─────────────────────────────────────────────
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

          const ai = sess.adaptiveIntelligence ?? {};
          record.provider = sess.provider ?? ai.provider ?? null;
          record.model = sess.model ?? ai.model ?? null;
          record.failoverTriggered = !!(ai.failoverTriggered ?? ai.anthropicFallbackUsed ?? false);
          record.watchdogTriggered = !!(ai.watchdogActivated ?? ai.watchdogTriggered ?? false);
          // terminalClass disambiguates failed_recoverable from failed_terminal at the
          // reason-code level (DB status for both is "failed").
          record.terminalClass = ai.terminalClass ?? null;

          // Task #1358 — synthesisMs now written by the hardened runtime
          record.synthesisMs = sess.synthesisDurationMs ?? sess.synthesisMs ?? ai.synthesisMs ?? ai.synthesisDurationMs ?? null;

          // routeFamily fallback from adaptiveIntelligence
          if (!record.routeFamily) {
            record.routeFamily = ai.routeFamily ?? ai.lockedRouteFamily ?? null;
          }

          record.synthesizedOutput = contentResp.json.synthesizedOutput ?? sess.synthesizedOutput ?? null;
          record.validatedOutput = contentResp.json.validatedOutput ?? contentResp.json.finalOutput ?? sess.finalOutput ?? null;
          record.baselineOutput = contentResp.json.baselineOutput ?? sess.baselineOutput ?? null;
          record.adminContentRaw = contentResp.json;
        } else {
          record.errors.push(`admin content fetch returned ${contentResp.status}`);
        }
      } catch (e: any) {
        record.errors.push(`admin content error: ${e?.message}`);
      }

      // ── Public view capture ───────────────────────────────────────────────
      try {
        const viewResp = await http(userJar, "GET", `/api/public/session/${record.sessionId}/view`);
        record.publicViewStatus = viewResp.status;

        if (viewResp.status === 200 && viewResp.json) {
          record.standardOutput = viewResp.json.standardOutput ?? null;
          record.protocolOutput = viewResp.json.protocolOutput ?? null;
          record.publicViewRaw = viewResp.json;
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

      // ── Task #1358: BREACH_OUTPUT_COLLAPSE gate ───────────────────────────
      // Enforces the 750-char absolute minimum, empty-output, and relative-floor
      // checks for all non-withheld/non-failed sessions.
      const gateResult = checkOutputIntegrityGate({
        sessionId: record.sessionId ?? 0,
        synthesizedOutput: record.synthesizedOutput ?? record.output,
        baselineOutput: record.baselineOutput,
        publicationState: record.publicationState,
      });
      record.outputIntegrityGate = {
        passed: gateResult.passed,
        breach: gateResult.breach,
        breachType: gateResult.breachType,
        breachDetail: gateResult.breachDetail,
        outputLen: gateResult.outputLen,
        baselineLen: gateResult.baselineLen,
        gateBypassReason: gateResult.gateBypassReason,
      };
      if (gateResult.breach) {
        record.errors.push(`OUTPUT_INTEGRITY_BREACH: ${gateResult.breachType} — ${gateResult.breachDetail}`);
        console.warn(`  [${tag}] BREACH_OUTPUT_COLLAPSE: outputLen=${gateResult.outputLen} baselineLen=${gateResult.baselineLen}`);
      }

      // ── Baseline comparison ───────────────────────────────────────────────
      const baselineRecord = baselineResults[prompt.idx] ?? null;
      if (baselineRecord) {
        record.baselineComparison = {
          baselineTaskRef: "1357",
          baselineFinalStatus: baselineRecord.finalStatus ?? null,
          baselinePublicationState: baselineRecord.publicationState ?? null,
          baselineOutputLen: baselineRecord.synthesizedOutputLen ?? baselineRecord.validatedOutputLen ?? 0,
          rerunOutputLen: (record.synthesizedOutput ?? "").length,
          improved: baselineRecord.finalStatus !== record.finalStatus,
          outcomeChange: `${baselineRecord.finalStatus ?? "?"} → ${record.finalStatus ?? "?"}`,
        };
      }

    } catch (e: any) {
      record.errors.push(e?.message ?? String(e));
      record.finalStatus = record.finalStatus ?? "harness_error";
      record.runnerStatus = record.runnerStatus ?? "harness_error";
    }

    record.completedAt = new Date().toISOString();
    record.durationMs = new Date(record.completedAt).getTime() - new Date(record.startedAt).getTime();

    const outputLen = (record.output ?? "").length;
    const baseLen = (record.baselineOutput ?? "").length;
    const validLen = (record.validatedOutput ?? "").length;
    console.log(
      `  [${tag}] Done. pub=${record.publicationState} status=${record.finalStatus} runner=${record.runnerStatus} baseline=${baseLen}ch validated=${validLen}ch synth=${outputLen}ch synthMs=${record.synthesisMs ?? "null"}`,
    );
    if (record.output) {
      console.log(`  [${tag}] Preview: ${record.output.slice(0, 120).replace(/\n/g, " ")}`);
    }
    if (record.errors.length > 0) {
      console.warn(`  [${tag}] Errors: ${record.errors.join(" | ")}`);
    }

    results.push(record);
    await flushPromptFile(OUT_DIR, record);

    // Rolling results.json (crash-safe)
    await fs.writeFile(
      path.join(OUT_DIR, "results.json"),
      JSON.stringify(results, null, 2),
    );
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  const terminalCounts = countTerminals(results);
  const outputCollapseBreach = results.filter(r => r.outputIntegrityGate?.breach).length;
  const syntheticMsValues = results.map(r => r.synthesisMs).filter((v): v is number => typeof v === "number");
  const avgSynthesisMs = syntheticMsValues.length > 0
    ? Math.round(syntheticMsValues.reduce((a, b) => a + b, 0) / syntheticMsValues.length)
    : null;

  // Task #1358: isExplicitTerminal — hoisted here so it is available to all summary
  // calculations below (unknownCount) AND to the completion gate enforcement section.
  //
  // Strict definition: ONLY sessions that observed an explicit terminal state from
  // the normal session lifecycle within the poll window pass as explicit terminal.
  //
  // timeout_waiting_for_terminal is NOT an explicit terminal regardless of whether
  // force-fail succeeded. Force-fail is attempted for DB hygiene (so the session
  // has a terminal DB record), but a timed-out session represents a quality gap in
  // the runner's observation window — not a clean terminal outcome. The gate must
  // capture these so the report accurately reflects missing live terminal coverage.
  const isExplicitTerminal = (r: any) => r.runnerStatus === "terminal";

  // Task #1358 Step 9 — named runner summary fields required by the spec.
  const requestedPrompts = ALL_PROMPTS.length;
  const completedPrompts = results.length;
  const certifiedCount = results.filter(r => r.publicationState === "certified").length;
  const advisoryCount = results.filter(r => r.publicationState === "advisory").length;
  const withheldCount = results.filter(r => r.publicationState === "withheld").length;
  // Task #1358: DB status for both failed_recoverable and failed_terminal is "failed".
  // terminalClass in adaptiveIntelligence distinguishes them at the reason-code level.
  // forceFailed sessions (poll timeout → admin force-fail succeeded) are always failed_terminal.
  const failedRecoverableCount = results.filter(r =>
    r.terminalClass === "failed_recoverable" ||
    r.finalStatus === "failed_recoverable"
  ).length;
  const failedTerminalCount = results.filter(r =>
    r.terminalClass === "failed_terminal" ||
    r.finalStatus === "failed_terminal" ||
    r.forceFailed === true ||
    (r.finalStatus === "failed" && !r.terminalClass) ||
    r.publicationState === "failed"
  ).length;
  // unknownCount: sessions with no explicit terminal outcome AND not covered by forceFailed.
  const unknownCount = results.filter(r =>
    !isExplicitTerminal(r) &&
    (!r.finalStatus || r.finalStatus === "unknown" || r.finalStatus === "timeout_waiting_for_terminal")
  ).length;
  const outputCollapseCount = outputCollapseBreach;
  // avgQueueWaitMs — computed from per-session queue wait: time from submission
  // (recorded when POST /api/public/run responds) to firstActiveAt (first poll
  // where status has transitioned out of pending/queued). This is a runner-side
  // approximation bounded by the 10-second poll interval; it overestimates by
  // up to 10s per session (sessions that entered active state between polls).
  // Sessions where firstActiveAt was never observed (e.g. already active on
  // first poll, or crashed before first poll) are excluded from the average.
  const _queueWaitMsValues = results
    .filter(r => typeof r.queueWaitMs === "number")
    .map(r => r.queueWaitMs as number);
  const avgQueueWaitMs: number | null = _queueWaitMsValues.length > 0
    ? Math.round(_queueWaitMsValues.reduce((a, b) => a + b, 0) / _queueWaitMsValues.length)
    : null;

  const summary = {
    taskRef: TASK_REF,
    label: `Task #${TASK_REF} — Beta 35 Hardened Rerun`,
    inviteCode,
    baseUrl: BASE,
    runStartedAt,
    runCompletedAt: new Date().toISOString(),
    promptCount: ALL_PROMPTS.length,
    // Task #1358 Step 9 — required named runner summary fields
    requestedPrompts,
    completedPrompts,
    certifiedCount,
    advisoryCount,
    withheldCount,
    failedRecoverableCount,
    failedTerminalCount,
    unknownCount,
    outputCollapseCount,
    avgQueueWaitMs,
    avgSynthesisMs,
    terminalCounts,
    // Task #1358 — new integrity metrics
    outputCollapseBreachCount: outputCollapseBreach,
    outputIntegrityGateConfig: {
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      baselineSubstantiveThreshold: BASELINE_SUBSTANTIVE_THRESHOLD,
    },
    baselineComparisonDir: BASELINE_DIR ?? "not_provided",
    prompts: results.map(r => ({
      idx: r.idx,
      label: r.label,
      sessionId: r.sessionId,
      provider: r.provider,
      model: r.model,
      finalStatus: r.finalStatus,
      runnerStatus: r.runnerStatus,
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
      outputIntegrityPassed: r.outputIntegrityGate?.passed ?? null,
      outputIntegritBreach: r.outputIntegrityGate?.breachType ?? null,
      baselineComparison: r.baselineComparison ?? null,
      errorCount: r.errors.length,
      errors: r.errors,
      captureFile: `p${pad2(r.idx)}_session.json`,
    })),
  };

  await fs.writeFile(
    path.join(OUT_DIR, "_summary.json"),
    JSON.stringify(summary, null, 2),
  );

  // ── Completion gate enforcement ────────────────────────────────────────────
  // isExplicitTerminal is hoisted above (before summary section) — reused here.
  //
  // Task #1358 — Gate spec (Done #10):
  // A prompt passes the completion gate IFF it satisfies BOTH:
  //   1. Explicit terminal status: runnerStatus === "terminal" (poll observed
  //      a terminal session state within the poll window — no timeouts).
  //   2. Evidence of substance: EITHER
  //      (a) Substantive synthesized output ≥ 750 chars (real analysis delivered),
  //      (b) Failed-terminal evidence (publicationState === "failed" or "withheld",
  //          terminalClass === "failed_terminal" or "failed_recoverable",
  //          or forceFailed === true — all represent explicit failure signals with
  //          recorded causes; no analysis was expected and none was delivered).
  //
  // Rationale for (2): a session that is "terminal" but carries a collapsed stub
  // (e.g. 371-char advisory) or no output at all (empty advisory) is technically
  // explicit-terminal yet has NO evidence of completed analysis or recorded failure.
  // Such sessions would cause the gate to report PASSED while hiding genuine quality
  // gaps. The evidence check closes this loophole.
  const COMPLETION_GATE_OUTPUT_FLOOR = 750; // must match PUBLICATION_COLLAPSE_FLOOR
  const hasSubstantiveGateOutput = (r: any) =>
    (r.synthesizedOutput ?? r.validatedOutput ?? r.output ?? "").length >= COMPLETION_GATE_OUTPUT_FLOOR;
  // hasFailedTerminalEvidence: strict failed-terminal-evidence path only.
  // "withheld" is a quality gate outcome (system evaluated but chose to withhold)
  // and does NOT constitute recorded failure evidence — a withheld session with
  // substantive output passes via hasSubstantiveGateOutput instead.
  // Allowing withheld-only to satisfy the evidence arm would allow sessions that
  // reached no real analysis (e.g., collapsed stubs reclassified as withheld) to
  // falsely satisfy the completion gate.
  const hasFailedTerminalEvidence = (r: any) =>
    r.terminalClass === "failed_terminal" ||
    r.terminalClass === "failed_recoverable" ||
    r.publicationState === "failed" ||
    r.forceFailed === true;
  const isCompletionGatePassed = (r: any) =>
    isExplicitTerminal(r) && (hasSubstantiveGateOutput(r) || hasFailedTerminalEvidence(r));

  const gateViolations = results.filter(r => !isCompletionGatePassed(r));
  const completionGatePassed = gateViolations.length === 0;
  const completionGate = completionGatePassed ? "PASSED" : "INCOMPLETE";
  const completionGateViolations = gateViolations.map(r => {
    const notTerminal = !isExplicitTerminal(r);
    const noOutput = !hasSubstantiveGateOutput(r);
    const noEvidence = !hasFailedTerminalEvidence(r);
    const gateFailReason = notTerminal
      ? `not_explicit_terminal: runnerStatus=${r.runnerStatus}`
      : noOutput && noEvidence
        ? `terminal_no_substance_no_evidence: outputLen=${(r.synthesizedOutput ?? r.validatedOutput ?? r.output ?? "").length} pub=${r.publicationState ?? "null"} termClass=${r.terminalClass ?? "null"}`
        : "unknown";
    return {
      idx: r.idx,
      label: r.label,
      runnerStatus: r.runnerStatus,
      finalStatus: r.finalStatus ?? null,
      publicationState: r.publicationState ?? null,
      outputLen: (r.synthesizedOutput ?? r.validatedOutput ?? r.output ?? "").length,
      gateFailReason,
    };
  });

  // Stamp the completion gate verdict into the summary and re-write.
  const summaryWithGate = { ...summary, completionGate, completionGateViolations };
  await fs.writeFile(
    path.join(OUT_DIR, "_summary.json"),
    JSON.stringify(summaryWithGate, null, 2),
  );

  // ── Console summary ───────────────────────────────────────────────────────
  const gateHeader = completionGatePassed
    ? "══ BETA 35 RERUN — COMPLETE (all prompts explicit terminal) ══════════"
    : "══ BETA 35 RERUN — INCOMPLETE (completion gate NOT satisfied) ══════════";
  console.log(`\n${gateHeader}`);
  console.log(`Output dir: ${OUT_DIR}`);
  console.log(`Prompts: ${results.length} / ${ALL_PROMPTS.length}`);
  if (!completionGatePassed) {
    console.error(`\n[GATE VIOLATION] ${gateViolations.length} prompt(s) did not reach an explicit terminal state:`);
    for (const v of gateViolations) {
      console.error(`  P${pad2(v.idx)} (${v.label}): runnerStatus=${v.runnerStatus} finalStatus=${v.finalStatus ?? "null"}`);
    }
  }
  console.log("\n── Per-prompt summary ──────────────────────────────────────────");
  for (const r of results) {
    const outputLen = (r.synthesizedOutput ?? "").length;
    const baseLen = (r.baselineOutput ?? "").length;
    const breach = r.outputIntegrityGate?.breach ? " ⚡BREACH" : "";
    const errFlag = r.errors.length > 0 ? " ⚠" : "";
    const gateFlag = !isExplicitTerminal(r) ? " ✗GATE" : "";
    console.log(
      `P${pad2(r.idx)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(r.publicationState ?? "?").padEnd(12)} ` +
      `status=${String(r.finalStatus ?? "?").padEnd(24)} synthMs=${String(r.synthesisMs ?? "?").padEnd(8)} ` +
      `baseline=${baseLen}ch output=${outputLen}ch${breach}${errFlag}${gateFlag}`,
    );
  }
  console.log("\n── Terminal counts ──────────────────────────────────────────────");
  for (const [k, v] of Object.entries(terminalCounts)) {
    console.log(`  ${k}: ${v}`);
  }
  console.log(`\n── Integrity gate ───────────────────────────────────────────────`);
  console.log(`  BREACH_OUTPUT_COLLAPSE: ${outputCollapseBreach}/${results.length}`);
  console.log(`  Avg synthesis_ms: ${avgSynthesisMs ?? "n/a"}`);
  console.log(`\n── Baseline comparison (vs Task #1357) ──────────────────────────`);
  for (const r of results.filter(r => r.baselineComparison)) {
    const bc = r.baselineComparison;
    const improved = bc.improved ? "✓" : "=";
    console.log(`  P${pad2(r.idx)} [${improved}] ${bc.outcomeChange}`);
  }
  console.log(`\n── Completion gate ──────────────────────────────────────────────`);
  console.log(`  Status: ${completionGatePassed ? "PASSED" : "INCOMPLETE"}`);
  console.log(`  Violations: ${gateViolations.length}`);

  // Exit non-zero when the completion gate is not satisfied so CI and the
  // task runner can detect incomplete runs without parsing JSON output.
  if (!completionGatePassed) {
    console.error(`\n[COMPLETION GATE FAIL] Exiting with code 2 — ${gateViolations.length} non-terminal prompt(s).`);
    process.exit(2);
  }
}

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

run().catch(e => {
  console.error(e);
  process.exit(1);
});
