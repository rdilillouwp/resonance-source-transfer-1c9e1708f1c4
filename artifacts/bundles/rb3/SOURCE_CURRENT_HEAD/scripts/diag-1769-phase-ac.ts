#!/usr/bin/env tsx
/**
 * Task #1769 — Phase A / Phase C Diagnostic Runner
 *
 * Runs 10 labeled persona prompts through the live system, polls for
 * completion, then reads Phase A fields (from sessions / adaptive_intelligence)
 * and Phase C fields (prompt_composition_manifest + synthesis_arbitration_trace
 * from audit_logs) for each session.
 *
 * Outputs two chat-only markdown tables plus a channel diagnosis section.
 * NEVER committed to the codebase — run locally and present as chat assets.
 *
 * Usage:
 *   BASE_URL=http://localhost:5000 npx tsx scripts/diag-1769-phase-ac.ts
 */

import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { classifyRouteFamily } from "../server/lib/runtime/route-families";
import * as path from "node:path";
import * as fs from "node:fs/promises";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const BYPASS_TOKEN = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT_MS = 12 * 60 * 1000; // 12 min per prompt
const OUT_DIR = path.join(process.cwd(), ".local", "diag-1769");

const INVITE_CODES = [
  "SHWF11", "SHWF12", "SHWF13", "SHWF14", "SHWF15",
  "SHWF16", "SHWF17", "SHWF18", "SHWF19", "SHWF20",
];

// ── 10 labeled persona prompts ────────────────────────────────────────────────

interface LabeledPrompt {
  persona: string;
  prompt: string;
  expectedRouteFamily: string;
  expectedRouteRationale: string;
}

const LABELED_PROMPTS: LabeledPrompt[] = [
  {
    persona: "Grieving Sister",
    prompt: "My sister passed away two months ago and I'm supposed to be handling her estate and various decisions she left unresolved. I can't seem to focus on any of it. Should I push through these decisions now or is it okay to delay?",
    expectedRouteFamily: "personal_advisory_reflection",
    expectedRouteRationale: "Personal grief-processing decision with 'should I' framing. Task #1237 explicitly removed standalone grief keywords from symbolic_creative signals so this routes to personal advisory.",
  },
  {
    persona: "Hallucination Skeptic",
    prompt: "What does the empirical research actually show about how often large language models produce factually incorrect outputs? How should I evaluate conflicting studies on hallucination rates?",
    expectedRouteFamily: "research_analysis_evidence",
    expectedRouteRationale: "Strong research/empirical/evidence/studies signal patterns all match research_analysis_evidence.",
  },
  {
    persona: "Philosopher",
    prompt: "What does Radiohead's OK Computer symbolize about the relationship between technology, alienation, and the erosion of human connection in the late 20th century?",
    expectedRouteFamily: "symbolic_creative_platform",
    expectedRouteRationale: "Album/artist/symbolism signals match symbolic_creative_platform explicitly.",
  },
  {
    persona: "Pragmatic Buyer",
    prompt: "I need to choose between two laptop models for my design work. One costs $2,400 with a significantly better GPU, the other is $1,600 and more portable. I travel three weeks per month. Which should I buy?",
    expectedRouteFamily: "personal_advisory_reflection",
    expectedRouteRationale: "Practical personal purchase decision with no ethics/symbolic/technical-architecture/research signals — falls through to personal_advisory_reflection safe fallback.",
  },
  {
    persona: "Hostile Critic",
    prompt: "Is there actually any peer-reviewed evidence that running multiple analytical phases produces more reliable outputs than a single LLM call, or is this claim just marketing? What does the research show?",
    expectedRouteFamily: "research_analysis_evidence",
    expectedRouteRationale: "peer-reviewed/evidence/research signal patterns → research_analysis_evidence.",
  },
  {
    persona: "IP Counsel",
    prompt: "An artist recreates a famous photograph in watercolor and sells prints. Does this constitute transformative use under the fair use doctrine? How should I analyze all four factors?",
    expectedRouteFamily: "research_analysis_evidence",
    expectedRouteRationale: "Task #1239 added fair-use/transformative-use/IP signals explicitly to research_analysis_evidence signal patterns.",
  },
  {
    persona: "Acquisition Decision",
    prompt: "We have 5 months of runway left and the board is split. An acquirer is offering a distressed buyout at 60% of last valuation. We could also shut down and return what's left. Should we proceed with the acquisition?",
    expectedRouteFamily: "decision_ethics_tradeoff",
    expectedRouteRationale: "Runway/shut-down/whether-to-proceed signals match decision_ethics_tradeoff business-decision patterns added under Task #1239.",
  },
  {
    persona: "Simple Factual",
    prompt: "What does the research show about the relationship between sleep duration and cognitive performance? Please summarize the key findings and any important caveats.",
    expectedRouteFamily: "research_analysis_evidence",
    expectedRouteRationale: "research/findings/summarize signal patterns → research_analysis_evidence. Borderline with generic but research signals should win.",
  },
  {
    persona: "Relationship Move",
    prompt: "My partner of three years wants me to relocate across the country for their career opportunity. This would mean leaving my job, my family, and my entire support network. How do I decide whether to go?",
    expectedRouteFamily: "personal_advisory_reflection",
    expectedRouteRationale: "Personal life decision with 'how do I decide' framing. No other family signals fire — personal_advisory_reflection safe fallback.",
  },
  {
    persona: "Founder Trust",
    prompt: "What makes investors trust a pre-revenue founder enough to write a check at the seed stage? Is there a pattern to which founders attract conviction before they have traction?",
    expectedRouteFamily: "personal_advisory_reflection",
    expectedRouteRationale: "No strong ethics/symbolic/research/technical signals. 'trust' is a blocklist item (full-depth) but routes via personal_advisory_reflection safe fallback.",
  },
];

// ── HTTP helpers ──────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchWithRetry(url: string, options: RequestInit, retries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status === 429) { await sleep(2000 * Math.pow(2, i)); continue; }
      return res;
    } catch (err) {
      lastErr = err;
      await sleep(1500 * Math.pow(2, i));
    }
  }
  throw lastErr ?? new Error("All retries exhausted");
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try { return await res.json() as Record<string, unknown>; } catch { return {}; }
}

async function obtainCsrf(): Promise<string> {
  const res = await fetchWithRetry(`${BASE}/healthz/live`, { method: "GET" });
  const setCookie = res.headers.get("set-cookie") ?? "";
  const m = setCookie.match(/resonance_csrf=([^;]+)/);
  if (m?.[1]) return m[1];
  // Try /api/health as fallback
  const r2 = await fetchWithRetry(`${BASE}/api/health`, { method: "GET" });
  const s2 = r2.headers.get("set-cookie") ?? "";
  const m2 = s2.match(/resonance_csrf=([^;]+)/);
  if (m2?.[1]) return m2[1];
  throw new Error("Could not obtain CSRF token");
}

async function redeemInvite(csrf: string, inviteCode: string): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-csrf-token": csrf,
    "Cookie": `resonance_csrf=${csrf}`,
  };
  if (BYPASS_TOKEN) headers["x-validation-bypass"] = BYPASS_TOKEN;
  const res = await fetchWithRetry(`${BASE}/api/public/invite/redeem`, {
    method: "POST", headers,
    body: JSON.stringify({ code: inviteCode, termsAccepted: true }),
  });
  if (!res.ok) throw new Error(`invite/redeem ${res.status}: ${await res.text()}`);
  const data = await readJson(res);
  if (typeof data.token !== "string") throw new Error("No token in invite/redeem response");
  return data.token;
}

async function startRun(input: string, csrf: string, token: string): Promise<number> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-csrf-token": csrf,
    "Cookie": `resonance_csrf=${csrf}; resonance_session=${token}`,
  };
  if (BYPASS_TOKEN) headers["x-validation-bypass"] = BYPASS_TOKEN;
  const res = await fetchWithRetry(`${BASE}/api/public/run`, {
    method: "POST", headers,
    body: JSON.stringify({ input }),
  });
  if (!res.ok) throw new Error(`/api/public/run ${res.status}: ${await res.text()}`);
  const data = await readJson(res);
  const id = data.sessionId ?? data.session_id ?? data.id;
  if (typeof id !== "number") throw new Error("No sessionId in run response");
  return id;
}

async function triggerAutoRun(sessionId: number, csrf: string, token: string): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-csrf-token": csrf,
    "Cookie": `resonance_csrf=${csrf}; resonance_session=${token}`,
  };
  if (BYPASS_TOKEN) headers["x-validation-bypass"] = BYPASS_TOKEN;
  const res = await fetchWithRetry(
    `${BASE}/api/public/sessions/${sessionId}/auto-run`,
    { method: "POST", headers, body: JSON.stringify({}) },
    2,
  );
  if (!res.ok) {
    const body = await readJson(res);
    if (res.status === 400 && (body.completed === true || body.knowledgeGap === true)) return;
    throw new Error(`auto-run ${res.status}: ${body.message ?? res.statusText}`);
  }
}

const TERMINAL = new Set(["completed","completed_with_errors","hardlocked","hardlocked_reviewable","knowledge_gap","failed","cancelled"]);

async function pollUntilTerminal(sessionId: number, token: string): Promise<string> {
  const start = Date.now();
  let interval = 5000;
  while (Date.now() - start < POLL_TIMEOUT_MS) {
    await sleep(interval);
    interval = Math.min(Math.round(interval * 1.3), 20000);
    try {
      const res = await fetchWithRetry(
        `${BASE}/api/public/sessions/${sessionId}/auto-run-status`,
        { headers: { "Cookie": `resonance_session=${token}` } },
        2,
      );
      if (!res.ok) continue;
      const data = await readJson(res);
      const status = String(data.status ?? "");
      if (TERMINAL.has(status)) return status;
    } catch { /* keep polling */ }
  }
  throw new Error(`Session ${sessionId} timed out after ${POLL_TIMEOUT_MS / 1000}s`);
}

// ── DB readers ────────────────────────────────────────────────────────────────

interface PhaseAFields {
  actualLockedRouteFamily: string | null;
  dominantConstraint: string | null;
  symbolicIsGoverning: boolean | null;
  symbolicUncertainty: string | null;
  publicState: string | null;
  synthCandidateLength: number | null;
}

async function readPhaseAFields(sessionId: number): Promise<PhaseAFields> {
  const rows = await db.execute(sql`
    SELECT
      s.route_family                           AS actual_locked_route_family,
      s.publication_state                      AS public_state,
      ai->>'lockedRouteFamily'                 AS ai_locked_route_family,
      ai->'constraintSelection'->>'winner'     AS dominant_constraint,
      ai->'authoritativeSynthesisState'->'governing'->>'dominantConstraint' AS ass_dominant_constraint,
      ai->'symbolic'->>'isGoverning'           AS symbolic_is_governing,
      ai->'symbolic'->>'uncertainty'           AS symbolic_uncertainty,
      synth.body_len
    FROM sessions s
    LEFT JOIN LATERAL (
      SELECT length(synthesized_output) AS body_len
      FROM sessions WHERE id = ${sessionId}
    ) synth ON true
    LEFT JOIN LATERAL (
      SELECT adaptive_intelligence AS ai
      FROM sessions WHERE id = ${sessionId}
    ) ai_src ON true
    WHERE s.id = ${sessionId}
    LIMIT 1
  `);
  if (!rows.rows.length) return { actualLockedRouteFamily: null, dominantConstraint: null, symbolicIsGoverning: null, symbolicUncertainty: null, publicState: null, synthCandidateLength: null };
  const r = rows.rows[0] as Record<string, unknown>;
  const constraint = (r.ass_dominant_constraint as string | null) ?? (r.dominant_constraint as string | null) ?? null;
  return {
    actualLockedRouteFamily: (r.ai_locked_route_family as string | null) ?? (r.actual_locked_route_family as string | null) ?? null,
    dominantConstraint: constraint ? constraint.slice(0, 80) : null,
    symbolicIsGoverning: r.symbolic_is_governing === "true" ? true : r.symbolic_is_governing === "false" ? false : null,
    symbolicUncertainty: r.symbolic_uncertainty as string | null ?? null,
    publicState: r.public_state as string | null ?? null,
    synthCandidateLength: typeof r.body_len === "number" ? r.body_len : (typeof r.body_len === "string" ? parseInt(r.body_len) : null),
  };
}

interface ManifestRecord {
  builderUsed: string | null;
  ASSActive: boolean | null;
  governingBlockInjected: boolean | null;
  dominantConstraintInjected: boolean | null;
  discardBlockInjected: boolean | null;
  discardMode: string | null;
  secondaryFramesPreserved: number | null;
  symbolicBlockInjected: boolean | null;
  boundedSymbolicBlockInjected: boolean | null;
  toneFramingInjected: boolean | null;
  routePolicyUsed: string | null;
}

interface TraceRecord {
  synthCandidatePresent: boolean | null;
  synthCandidateLength: number | null;
  selectedCandidateType: string | null;
  withholdReasonCode: string | null;
  coherenceScore: number | null;
  claimOverlapScore: number | null;
  synthRejected: boolean | null;
  synthRejectionReason: string | null;
  recoverySelectedReason: string | null;
  canonicalFinalAnswerOverrideApplied: boolean | null;
  humanEvaluationRequired: boolean | null;
}

async function readPhaseCFields(sessionId: number): Promise<{ manifest: ManifestRecord; trace: TraceRecord }> {
  const rows = await db.execute(sql`
    SELECT action, details
    FROM audit_logs
    WHERE session_id = ${sessionId}
      AND action IN ('prompt_composition_manifest', 'synthesis_arbitration_trace')
    ORDER BY created_at DESC
    LIMIT 10
  `);

  const manifestRow = rows.rows.find((r: Record<string, unknown>) => r.action === "prompt_composition_manifest");
  const traceRow = rows.rows.find((r: Record<string, unknown>) => r.action === "synthesis_arbitration_trace");

  const md = (manifestRow?.details as Record<string, unknown> | null) ?? {};
  const tr = (traceRow?.details as Record<string, unknown> | null) ?? {};

  return {
    manifest: {
      builderUsed: md.builderUsed as string | null ?? null,
      ASSActive: typeof md.ASSActive === "boolean" ? md.ASSActive : null,
      governingBlockInjected: typeof md.governingBlockInjected === "boolean" ? md.governingBlockInjected : null,
      dominantConstraintInjected: typeof md.dominantConstraintInjected === "boolean" ? md.dominantConstraintInjected : null,
      discardBlockInjected: typeof md.discardBlockInjected === "boolean" ? md.discardBlockInjected : null,
      discardMode: md.discardMode as string | null ?? null,
      secondaryFramesPreserved: typeof md.secondaryFramesPreserved === "number" ? md.secondaryFramesPreserved : null,
      symbolicBlockInjected: typeof md.symbolicBlockInjected === "boolean" ? md.symbolicBlockInjected : null,
      boundedSymbolicBlockInjected: typeof md.boundedSymbolicBlockInjected === "boolean" ? md.boundedSymbolicBlockInjected : null,
      toneFramingInjected: typeof md.toneFramingInjected === "boolean" ? md.toneFramingInjected : null,
      routePolicyUsed: md.routePolicyUsed as string | null ?? null,
    },
    trace: {
      synthCandidatePresent: typeof tr.synthCandidatePresent === "boolean" ? tr.synthCandidatePresent : null,
      synthCandidateLength: typeof tr.synthCandidateLength === "number" ? tr.synthCandidateLength : null,
      selectedCandidateType: tr.selectedCandidateType as string | null ?? null,
      withholdReasonCode: tr.withholdReasonCode as string | null ?? null,
      coherenceScore: typeof tr.coherenceScore === "number" ? tr.coherenceScore : null,
      claimOverlapScore: typeof tr.claimOverlapScore === "number" ? tr.claimOverlapScore : null,
      synthRejected: typeof tr.synthRejected === "boolean" ? tr.synthRejected : null,
      synthRejectionReason: tr.synthRejectionReason as string | null ?? null,
      recoverySelectedReason: tr.recoverySelectedReason as string | null ?? null,
      canonicalFinalAnswerOverrideApplied: typeof tr.canonicalFinalAnswerOverrideApplied === "boolean" ? tr.canonicalFinalAnswerOverrideApplied : null,
      humanEvaluationRequired: typeof tr.humanEvaluationRequired === "boolean" ? tr.humanEvaluationRequired : null,
    },
  };
}

// ── Channel diagnosis ─────────────────────────────────────────────────────────

function diagnoseChannel(
  prompt: LabeledPrompt,
  phaseA: PhaseAFields,
  manifest: ManifestRecord,
  trace: TraceRecord,
  terminalStatus: string,
): string[] {
  const flags: string[] = [];
  const actual = phaseA.actualLockedRouteFamily ?? "unknown";
  const expected = prompt.expectedRouteFamily;

  if (actual !== expected) {
    flags.push(`🔴 ROUTE: expected=${expected} actual=${actual} → fix route classification first`);
  }

  if (expected === "symbolic_creative_platform" && manifest.ASSActive === false) {
    flags.push(`🔴 PROMPT: symbolic route but ASS inactive → symbolic.isGoverning cannot be set`);
  }

  if (manifest.discardBlockInjected === true &&
      (expected === "symbolic_creative_platform" || expected === "personal_advisory_reflection")) {
    flags.push(`🟠 PROMPT: discard suppression active on ${expected} prompt → prompt layer may overconstraint`);
  }

  if (trace.synthRejected === true && trace.selectedCandidateType !== "synth") {
    const reason = trace.synthRejectionReason ?? "unknown";
    flags.push(`🟠 GATE: synth candidate rejected (${reason}) → gate over-rejection possible`);
  }

  if (trace.canonicalFinalAnswerOverrideApplied === true) {
    flags.push(`🟡 OVERRIDE: canonicalFinalAnswer overrides gate outcome → override contract tests needed`);
  }

  if (terminalStatus !== "completed" && terminalStatus !== "completed_with_errors") {
    flags.push(`⚫ TERMINAL: status=${terminalStatus} → session did not complete normally`);
  }

  if (flags.length === 0) flags.push("✅ No loss channels detected");
  return flags;
}

// ── Table generators ──────────────────────────────────────────────────────────

function b(v: boolean | null): string {
  return v === true ? "✓" : v === false ? "✗" : "–";
}

function s(v: string | null | undefined): string {
  if (v === null || v === undefined) return "–";
  return String(v).slice(0, 50);
}

function n(v: number | null): string {
  return v === null ? "–" : String(v);
}

interface SessionResult {
  prompt: LabeledPrompt;
  sessionId: number | null;
  terminalStatus: string;
  staticRoute: string;
  phaseA: PhaseAFields;
  manifest: ManifestRecord;
  trace: TraceRecord;
  flags: string[];
  error: string | null;
}

function buildPhaseATable(results: SessionResult[]): string {
  const header = `| # | Persona | Prompt (truncated) | Expected Route | expectedRouteRationale | Static Route Match | Actual Route | Route✓ | Dominant Constraint | symbolic.isGov | symbolicUncertainty | Public State | SynthLen | Terminal | outputFeelsCorrectForPrompt |`;
  const sep    = `|---|---------|---------------------|----------------|------------------------|---------------------|--------------|--------|---------------------|----------------|---------------------|--------------|----------|----------|-----------------------------|`;
  const rows = results.map((r, i) => {
    const promptTrunc = r.prompt.prompt.slice(0, 55).replace(/\|/g, "/") + "…";
    const staticRoute = r.staticRoute;
    const staticMatch = staticRoute === r.prompt.expectedRouteFamily ? "✓" : `✗ (${staticRoute})`;
    const actualRoute = s(r.phaseA.actualLockedRouteFamily);
    const routeCorrect = r.phaseA.actualLockedRouteFamily === r.prompt.expectedRouteFamily ? "✓" : "✗";
    const rationale = r.prompt.expectedRouteRationale.slice(0, 60).replace(/\|/g, "/") + "…";
    const symbUncertainty = s(r.phaseA.symbolicUncertainty);
    return `| ${i + 1} | **${r.prompt.persona}** | ${promptTrunc} | ${r.prompt.expectedRouteFamily} | ${rationale} | ${staticMatch} | ${actualRoute} | ${routeCorrect} | ${s(r.phaseA.dominantConstraint)} | ${b(r.phaseA.symbolicIsGoverning)} | ${symbUncertainty} | ${s(r.phaseA.publicState)} | ${n(r.phaseA.synthCandidateLength)} | ${r.terminalStatus} | ? |`;
  });
  return [header, sep, ...rows].join("\n");
}

function buildPhaseCTable(results: SessionResult[]): string {
  const header = `| # | Persona | Builder | ASS | GovBlock | DomCtxInj | discardSuppressionInj | 2ndryFrames | SymBlock | BoundedSymBlk | ToneInj | RoutePolicy | SynthPresent | SynthLen | ChosenSrc | Coherence | Overlap | SynthRejected | RejReason | Recovery | CFAOverride | HumanEval |`;
  const sep    = `|---|---------|---------|-----|----------|-----------|-----------------------|-------------|----------|---------------|---------|-------------|--------------|----------|-----------|-----------|---------|---------------|-----------|----------|-------------|-----------|`;
  const rows = results.map((r, i) => {
    const m = r.manifest;
    const t = r.trace;
    return `| ${i + 1} | **${r.prompt.persona}** | ${s(m.builderUsed)} | ${b(m.ASSActive)} | ${b(m.governingBlockInjected)} | ${b(m.dominantConstraintInjected)} | ${b(m.discardBlockInjected)} | ${m.secondaryFramesPreserved !== null ? String(m.secondaryFramesPreserved) : "–"} | ${b(m.symbolicBlockInjected)} | ${b(m.boundedSymbolicBlockInjected)} | ${b(m.toneFramingInjected)} | ${s(m.routePolicyUsed)} | ${b(t.synthCandidatePresent)} | ${n(t.synthCandidateLength)} | ${s(t.selectedCandidateType)} | ${t.coherenceScore != null ? t.coherenceScore.toFixed(2) : "–"} | ${t.claimOverlapScore != null ? t.claimOverlapScore.toFixed(2) : "–"} | ${b(t.synthRejected)} | ${s(t.synthRejectionReason)} | ${s(t.recoverySelectedReason)} | ${b(t.canonicalFinalAnswerOverrideApplied)} | ${b(t.humanEvaluationRequired)} |`;
  });
  return [header, sep, ...rows].join("\n");
}

function buildChannelDiagnosis(results: SessionResult[]): string {
  const lines: string[] = [
    "## Channel Diagnosis",
    "",
    "Each flag is categorized as:",
    "- 🔴 **ROUTE** — route misclassification (fix first)",
    "- 🟠 **PROMPT** — prompt overconstraint (fix after route is correct)",
    "- 🟠 **GATE** — gate over-rejection (fix after prompt is correct)",
    "- 🟡 **OVERRIDE** — canonical final answer override conflict",
    "- ⚫ **TERMINAL** — session did not complete normally",
    "- ✅ No loss channel detected",
    "",
    "### Go/No-Go Threshold Summary",
    "",
  ];

  const routeMismatches = results.filter(r => r.phaseA.actualLockedRouteFamily !== r.prompt.expectedRouteFamily && r.phaseA.actualLockedRouteFamily !== null).length;
  const symbolicASSInactive = results.filter(r => r.prompt.expectedRouteFamily === "symbolic_creative_platform" && r.manifest.ASSActive === false).length;
  const discardOnCreative = results.filter(r => (r.prompt.expectedRouteFamily === "symbolic_creative_platform" || r.prompt.expectedRouteFamily === "personal_advisory_reflection") && r.manifest.discardBlockInjected === true).length;
  const gateWithhold = results.filter(r => r.trace.synthRejected === true).length;
  const cfaConflict = results.filter(r => r.trace.canonicalFinalAnswerOverrideApplied === true).length;

  lines.push(`| Threshold | Measured | Implication |`);
  lines.push(`|-----------|----------|-------------|`);
  lines.push(`| Route misclassification ≥1 triggers "fix route first" | **${routeMismatches}/${results.length}** | ${routeMismatches > 0 ? "🔴 Fix route classification before any other fix" : "✅ Route clean"} |`);
  lines.push(`| symbolic.isGov=false on symbolic prompts | **${symbolicASSInactive}** | ${symbolicASSInactive > 0 ? "🔴 Fix ASS builder before buildSymbolicBlock" : "✅ ASS active on symbolic prompts"} |`);
  lines.push(`| Discard suppression on symbolic/personal | **${discardOnCreative}** | ${discardOnCreative > 0 ? "🟠 Fix prompt layer before gate" : "✅ No discard suppression on creative/advisory"} |`);
  lines.push(`| Gate withhold on synth candidate | **${gateWithhold}/${results.length}** | ${gateWithhold > 0 ? "🟠 Route-conditioned coherence floor may be needed" : "✅ Gate is not over-rejecting"} |`);
  lines.push(`| canonicalFinalAnswer override conflicts | **${cfaConflict}** | ${cfaConflict > 0 ? "🟡 Override contract tests needed" : "✅ No CFA override conflicts"} |`);

  lines.push("");
  lines.push("### Per-Prompt Channel Flags");
  lines.push("");
  for (const r of results) {
    lines.push(`**${r.prompt.persona}** (session ${r.sessionId ?? "?"})`);
    for (const f of r.flags) lines.push(`  ${f}`);
    lines.push("");
  }

  return lines.join("\n");
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`\n[1769] Phase A/C Diagnostic — ${new Date().toISOString()}`);
  console.log(`[1769] Target: ${BASE}`);
  console.log(`[1769] Running ${LABELED_PROMPTS.length} labeled persona prompts sequentially\n`);

  const results: SessionResult[] = [];

  for (let i = 0; i < LABELED_PROMPTS.length; i++) {
    const prompt = LABELED_PROMPTS[i];
    const inviteCode = INVITE_CODES[i];
    console.log(`[${i + 1}/10] ${prompt.persona} — invite=${inviteCode}`);

    // Static route classification (pre-run ground truth)
    const staticClassification = classifyRouteFamily(prompt.prompt, null);
    const staticRoute = staticClassification.routeFamily;

    let sessionId: number | null = null;
    let terminalStatus = "unknown";
    let phaseA: PhaseAFields = {
      actualLockedRouteFamily: null, dominantConstraint: null,
      symbolicIsGoverning: null, symbolicUncertainty: null,
      publicState: null, synthCandidateLength: null,
    };
    let manifest: ManifestRecord = {
      builderUsed: null, ASSActive: null, governingBlockInjected: null,
      dominantConstraintInjected: null, discardBlockInjected: null, discardMode: null,
      secondaryFramesPreserved: null, symbolicBlockInjected: null,
      boundedSymbolicBlockInjected: null, toneFramingInjected: null, routePolicyUsed: null,
    };
    let trace: TraceRecord = {
      synthCandidatePresent: null, synthCandidateLength: null, selectedCandidateType: null,
      withholdReasonCode: null, coherenceScore: null, claimOverlapScore: null,
      synthRejected: null, synthRejectionReason: null, recoverySelectedReason: null,
      canonicalFinalAnswerOverrideApplied: null, humanEvaluationRequired: null,
    };
    let errorMsg: string | null = null;

    try {
      const csrf = await obtainCsrf();
      const token = await redeemInvite(csrf, inviteCode);
      sessionId = await startRun(prompt.prompt, csrf, token);
      console.log(`  → session ${sessionId} created`);

      await triggerAutoRun(sessionId, csrf, token);
      console.log(`  → auto-run triggered`);

      terminalStatus = await pollUntilTerminal(sessionId, token);
      console.log(`  → terminal: ${terminalStatus}`);

      await sleep(3000); // brief wait for fire-and-forget audit writes to flush

      [phaseA, { manifest, trace }] = await Promise.all([
        readPhaseAFields(sessionId),
        readPhaseCFields(sessionId),
      ]);

      console.log(`  → phase_a: route=${phaseA.actualLockedRouteFamily} state=${phaseA.publicState}`);
      console.log(`  → manifest: builder=${manifest.builderUsed} ASS=${manifest.ASSActive}`);
      console.log(`  → trace: selected=${trace.selectedCandidateType} rejected=${trace.synthRejected}`);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`  → ERROR: ${errorMsg}`);
    }

    const flags = diagnoseChannel(prompt, phaseA, manifest, trace, terminalStatus);
    results.push({ prompt, sessionId, terminalStatus, staticRoute, phaseA, manifest, trace, flags, error: errorMsg });

    // Small gap between prompts to avoid hammering the server
    if (i < LABELED_PROMPTS.length - 1) await sleep(5000);
  }

  // ── Generate outputs ──────────────────────────────────────────────────────

  const phaseATable = buildPhaseATable(results);
  const phaseCTable = buildPhaseCTable(results);
  const channelDiagnosis = buildChannelDiagnosis(results);

  const phaseADoc = `# Task #1769 Phase A — Baseline Table\n\n_Generated: ${new Date().toISOString()}_\n\n${phaseATable}\n\n> **Human judgment column (outputFeelsCorrectForPrompt):** review sessions manually and fill in.\n`;
  const phaseCDoc = `# Task #1769 Phase C — Comparison Table\n\n_Generated: ${new Date().toISOString()}_\n\nPhase A fields + Phase B manifest and synthesis-loss trace fields side-by-side.\n\n## Phase A (baseline) fields\n\n${phaseATable}\n\n## Phase C (instrumented) fields\n\n${phaseCTable}\n\n---\n\n${channelDiagnosis}\n`;

  const phaseAPath = path.join(OUT_DIR, "phase-a-baseline.md");
  const phaseCPath = path.join(OUT_DIR, "phase-c-comparison.md");

  await fs.writeFile(phaseAPath, phaseADoc, "utf8");
  await fs.writeFile(phaseCPath, phaseCDoc, "utf8");

  console.log(`\n[1769] Output files:`);
  console.log(`  Phase A: ${phaseAPath}`);
  console.log(`  Phase C: ${phaseCPath}`);

  await db.$client.end();
}

main().catch(err => {
  console.error("[1769] Fatal:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
