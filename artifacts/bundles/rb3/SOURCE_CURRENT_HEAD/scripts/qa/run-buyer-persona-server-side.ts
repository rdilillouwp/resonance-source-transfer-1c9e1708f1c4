#!/usr/bin/env tsx
/**
 * Buyer Persona Server-Side Runner (Task #1565)
 * Runs 18 prompts directly through the server engine — no HTTP, no Cloud Armor.
 * Sessions are created in the shared DB and visible in the admin panel.
 */
import { readFileSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { join } from "node:path";
import { storage } from "../../server/storage.js";
import { runSessionToCompletion } from "../../server/lib/runtime/phase-controller.js";
import { applyDecisionRouteAuthority } from "../../server/lib/runtime/decision-route-authority.js";
import { ALL_PHASE_IDS } from "../../shared/constants.js";

const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/buyer-persona/${new Date().toISOString().replace(/[:.]/g, "-")}`;

const MAX_CONCURRENT = 3;
const POLL_INTERVAL_MS = 8000;
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 1800) * 1000;

const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable", "cancelled",
]);

interface PersonaPrompt {
  id: string;
  vertical: string;
  body: string;
  expectedMin: "certified" | "advisory";
}

const PROMPTS: PersonaPrompt[] = [
  { id: "LEGAL-1", vertical: "Legal / Law Firm", expectedMin: "advisory",
    body: "Our client signed an AI-generated contract addendum without realizing the indemnification clause was produced by a language model with no attorney review. The counterparty is now claiming breach. What is our exposure and how do we document the AI's role in the contract formation process?" },
  { id: "LEGAL-2", vertical: "Legal / Law Firm", expectedMin: "advisory",
    body: "We need to enforce a non-compete against a former employee who is now at a direct competitor. The agreement was drafted in 2019 under California law. Given recent California Supreme Court reinforcement of the non-compete ban, what is the realistic enforceability landscape and what documentation should we preserve?" },
  { id: "LEGAL-3", vertical: "Legal / Law Firm", expectedMin: "advisory",
    body: "Our litigation team used an AI assistant to draft sections of an appellate brief. The opposing counsel is challenging the submission on grounds that AI-generated content was not disclosed under the court's standing order on AI use. How should we respond and what disclosure standard applies?" },
  { id: "RIA-1", vertical: "RIA / Financial Advisor", expectedMin: "advisory",
    body: "We are a registered investment adviser and recently began using an AI system to help generate client suitability assessments and trade rationale documentation. Under SEC Rule 206(4)-7 and the new AI guidance, what records do we need to retain to demonstrate the AI's recommendations were subject to appropriate human oversight?" },
  { id: "RIA-2", vertical: "RIA / Financial Advisor", expectedMin: "advisory",
    body: "A client's portfolio has drifted significantly from its target allocation following recent volatility. Our AI-assisted rebalancing tool is recommending a series of tax-loss harvesting trades. What factors should we document to demonstrate that the rebalancing decision was a supervised human judgment and not autonomous AI execution?" },
  { id: "RIA-3", vertical: "RIA / Financial Advisor", expectedMin: "advisory",
    body: "A high-net-worth client has requested an ESG-focused portfolio. Our screening tool flags that several of their current holdings score poorly on environmental metrics but have strong governance scores. How do we document the suitability analysis when ESG criteria are in internal conflict, and what is our fiduciary exposure if we proceed anyway?" },
  { id: "AIGOV-1", vertical: "AI Governance Buyer", expectedMin: "advisory",
    body: "We are deploying a large language model for automated customer dispute resolution in the EU. Under the EU AI Act's high-risk classification for AI systems affecting access to financial services, what specific technical documentation, conformity assessments, and human oversight mechanisms must we have in place before go-live?" },
  { id: "AIGOV-2", vertical: "AI Governance Buyer", expectedMin: "advisory",
    body: "Our model card for a credit-scoring AI was written 18 months ago and does not reflect recent retraining. Regulators are requesting updated documentation. What are the minimum required fields for a compliant model card under current NIST AI RMF guidance, and which gaps in our existing documentation represent the highest regulatory risk?" },
  { id: "AIGOV-3", vertical: "AI Governance Buyer", expectedMin: "advisory",
    body: "We conducted an AI governance gap analysis against ISO/IEC 42001 last year. The assessment identified 14 gaps. Six months later we have closed only three of them. What is the reputational and regulatory risk of going to market with an incomplete governance program, and how should we prioritize the remaining gaps?" },
  { id: "REGTECH-1", vertical: "RegTech / Financial Crime", expectedMin: "advisory",
    body: "Our AML transaction monitoring system flagged 47 alerts last quarter that were reviewed and closed by analysts as false positives. Regulators are now requesting an audit trail showing that each closure decision was documented, reviewed by a qualified person, and retained for five years. What does a defensible AML false-positive audit trail look like under FinCEN's current expectations?" },
  { id: "REGTECH-2", vertical: "RegTech / Financial Crime", expectedMin: "advisory",
    body: "We onboarded a corporate client that subsequently appeared on an OFAC SDN list update three weeks after account opening. Our sanctions screening ran at onboarding but not continuously. What is our exposure under OFAC's strict liability standard and what record-keeping demonstrates reasonable procedural compliance?" },
  { id: "REGTECH-3", vertical: "RegTech / Financial Crime", expectedMin: "advisory",
    body: "A high-value customer is disputing an account freeze triggered by our automated sanctions screening system. The system matched on a common name with a known designee, but our compliance team believes it is a false positive. What process and documentation do we need to clear the match defensibly and restore account access without creating BSA/AML liability?" },
  { id: "LEGALOPS-1", vertical: "Legal Ops Platform", expectedMin: "advisory",
    body: "Our in-house legal team used an AI contract review tool to flag risk clauses in a significant vendor agreement. The tool missed an auto-renewal clause that has now locked us in for another three years. What documentation should in-house counsel have maintained to demonstrate reasonable AI-assisted due diligence, and what is our recourse against the vendor?" },
  { id: "LEGALOPS-2", vertical: "Legal Ops Platform", expectedMin: "advisory",
    body: "We are conducting due diligence on a $200M acquisition target. Our legal ops team is using an AI platform to review 40,000 documents for material contracts, IP ownership, and litigation exposure. How do we structure the AI-assisted review so that the output constitutes defensible due diligence that will hold up in post-closing indemnification disputes?" },
  { id: "LEGALOPS-3", vertical: "Legal Ops Platform", expectedMin: "advisory",
    body: "The board has asked the general counsel to implement a formal AI use policy for the legal department. What are the key governance elements that policy must contain to satisfy D&O obligations, preserve attorney-client privilege when AI tools are involved, and comply with state bar guidance on AI-assisted legal work?" },
  { id: "MEDIA-1", vertical: "Media / Skeptic", expectedMin: "advisory",
    body: "You're an AI system that claims to produce certified, auditable outputs. How do I actually verify that your certification process is real and not just a marketing label? What specific cryptographic or procedural evidence could I examine to confirm the certification is meaningful?" },
  { id: "MEDIA-2", vertical: "Media / Skeptic", expectedMin: "advisory",
    body: "Walk me through exactly how you arrived at your answer. I want to see the reasoning steps, what you were uncertain about, what you ruled out, and why you reached the conclusion you did — not a polished summary, but the actual analytical process." },
  { id: "MEDIA-3", vertical: "Media / Skeptic", expectedMin: "advisory",
    body: "Here's an edge case: a lawyer asks you whether they should advise their client to settle a case. The answer depends entirely on confidential facts you don't have. Do you produce a certified output for this? If not, why not, and what does that tell us about the limits of your certification system?" },
];

function loadProtocol() {
  const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
  const metaPath = join(process.cwd(), "protocol/generated/protocol.metadata.json");
  const phases = JSON.parse(readFileSync(phasesPath, "utf-8")).phases;
  const meta = JSON.parse(readFileSync(metaPath, "utf-8"));
  return { name: meta.name ?? "RESONANCE Protocol", version: meta.version ?? "1.1", definition: { phases } };
}

async function runOnePrompt(
  protocol: ReturnType<typeof loadProtocol>,
  dbProtocolId: number,
  prompt: PersonaPrompt,
  index: number,
): Promise<Record<string, unknown>> {
  const label = `[${index + 1}/18 ${prompt.id}]`;
  console.log(`${label} Starting...`);
  const startMs = Date.now();

  const protocolDef = { ...protocol, id: dbProtocolId };
  const phaseRoute = ALL_PHASE_IDS.slice();
  const dra = applyDecisionRouteAuthority(prompt.body, phaseRoute, protocol.definition.phases);
  const finalRoute = dra.isDecisionSession ? dra.phaseRoute : phaseRoute;
  const routeProfile = dra.isDecisionSession && dra.routeProfile ? dra.routeProfile : "standard";

  const session = await storage.createSession({
    protocolId: dbProtocolId,
    provider: "openai",
    phaseRoute: finalRoute,
    routeProfile,
    clientIp: "127.0.0.1",
    accountId: null,
  });
  const sessionId = session.id;
  console.log(`${label} Session ${sessionId} created`);

  await storage.recordSessionInput(sessionId, prompt.body, {
    inputLength: prompt.body.length,
    provider: "openai",
    routeProfile,
    isDecisionSession: dra.isDecisionSession,
  });

  try {
    await runSessionToCompletion(sessionId, protocolDef, prompt.body, "openai", finalRoute, undefined, "factual");
  } catch (err: any) {
    console.error(`${label} runSessionToCompletion error: ${err?.message}`);
  }

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let sess: any = null;
  while (Date.now() < deadline) {
    sess = await storage.getSession(sessionId);
    if (sess && TERMINAL_STATUSES.has(sess.status ?? "")) break;
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    console.log(`${label} Polling... status=${sess?.status ?? "unknown"}`);
  }

  const finalStatus = sess?.status ?? "harness_timeout";
  const durationSeconds = Math.round((Date.now() - startMs) / 1000);
  console.log(`${label} Done: ${finalStatus} in ${durationSeconds}s`);

  let capture: any = {};
  try {
    const rows = await storage.getAdminSessionContent?.(sessionId) ?? null;
    capture = rows ?? {};
  } catch { /* best-effort */ }

  const publicationState = sess?.publicationState ?? capture?.publicationState ?? null;
  const certRunId = sess?.runId ?? capture?.runId ?? null;
  const certHash = sess?.canonicalHash ?? capture?.canonicalHash ?? null;
  const certIntegrity = sess?.certificationIntegrity ?? capture?.certificationIntegrity ?? null;
  const synthesizedOutput: string | null = capture?.synthesizedOutput ?? sess?.synthesizedOutput ?? null;
  const hardlockReason = sess?.hardlockReason ?? null;

  const stateRank: Record<string, number> = { certified: 2, advisory: 1 };
  const actualRank = stateRank[publicationState ?? ""] ?? -1;
  const expectedRank = stateRank[prompt.expectedMin] ?? 1;
  const meetsMin = actualRank >= expectedRank;

  return {
    id: prompt.id,
    vertical: prompt.vertical,
    sessionId,
    finalStatus,
    publicationState,
    certRunId,
    certCanonicalHash: certHash,
    certIntegrity,
    certPresent: !!(certRunId || certHash || certIntegrity),
    synthesizedExcerpt: synthesizedOutput ? synthesizedOutput.slice(0, 400) : null,
    hardlockReason,
    meetsExpectedMin: meetsMin,
    demoRisk: !meetsMin || finalStatus === "harness_timeout",
    durationSeconds,
    error: null,
  };
}

async function runBatch(
  protocol: ReturnType<typeof loadProtocol>,
  dbProtocolId: number,
) {
  const results: Record<string, unknown>[] = [];
  let idx = 0;

  while (idx < PROMPTS.length) {
    const batch = PROMPTS.slice(idx, idx + MAX_CONCURRENT);
    console.log(`\nBatch ${Math.floor(idx / MAX_CONCURRENT) + 1}: prompts ${idx + 1}–${idx + batch.length}`);
    const batchResults = await Promise.all(
      batch.map((p, i) => runOnePrompt(protocol, dbProtocolId, p, idx + i))
    );
    results.push(...batchResults);
    idx += MAX_CONCURRENT;
  }

  return results;
}

function buildSummary(results: Record<string, unknown>[]): string {
  const passing = results.filter(r => r.meetsExpectedMin).length;
  const total = results.length;
  const demoSafe = passing === total;

  const verticals = [...new Set(results.map(r => r.vertical as string))];
  const verticalRows = verticals.map(v => {
    const vResults = results.filter(r => r.vertical === v);
    const vPass = vResults.filter(r => r.meetsExpectedMin).length;
    return `| ${v} | ${vPass}/${vResults.length} | ${vPass === vResults.length ? "PASS" : "FAIL"} |`;
  });

  const detailRows = results.map(r => {
    const state = String(r.publicationState ?? "—");
    const status = String(r.finalStatus ?? "—");
    const cert = r.certPresent ? `runId=${r.certRunId ?? "—"}` : "none";
    const risk = r.demoRisk ? "RISK" : "OK";
    return `| ${r.id} | ${r.sessionId} | ${status} | ${state} | ${cert} | ${risk} |`;
  }).join("\n");

  const excerptBlocks = results.map(r => {
    const excerpt = r.synthesizedExcerpt ? String(r.synthesizedExcerpt) : "_No output captured_";
    return `### ${r.id} — ${r.vertical}\n**Session:** ${r.sessionId} | **State:** ${r.publicationState ?? "—"} | **Status:** ${r.finalStatus}\n\n${excerpt}\n`;
  }).join("\n---\n\n");

  return `# Buyer Persona QA — Production Run
**Date:** ${new Date().toISOString()}
**Verdict:** ${passing}/${total} meet minimum threshold — **${demoSafe ? "DEMO SAFE" : "NOT DEMO SAFE"}**

## Vertical Summary

| Vertical | Pass | Result |
|---|---|---|
${verticalRows.join("\n")}

## Per-Prompt Results

| ID | Session | Final Status | Publication State | Decision Certificate | Demo Risk |
|---|---|---|---|---|---|
${detailRows}

## Synthesized Output Excerpts

${excerptBlocks}

## Raw JSON

\`\`\`json
${JSON.stringify(results, null, 2)}
\`\`\`
`;
}

async function main() {
  console.log("=== Buyer Persona Server-Side Runner ===");
  console.log(`Output: ${OUT_DIR}`);
  await fs.mkdir(OUT_DIR, { recursive: true });

  const protocol = loadProtocol();
  const protocols = await storage.getProtocols();
  if (!protocols.length) throw new Error("No protocols in DB");
  const dbProtocolId = protocols[0].id;
  console.log(`Protocol: ${protocol.name} v${protocol.version} (DB id=${dbProtocolId})`);
  console.log(`Running ${PROMPTS.length} prompts, ${MAX_CONCURRENT} at a time\n`);

  const results = await runBatch(protocol, dbProtocolId);

  const summary = buildSummary(results);
  const summaryPath = "BUYER-PERSONA-SUMMARY.md";
  await fs.writeFile(summaryPath, summary, "utf-8");
  await fs.writeFile(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2), "utf-8");
  await fs.writeFile(path.join(OUT_DIR, "BUYER-PERSONA-SUMMARY.md"), summary, "utf-8");

  console.log(`\n=== COMPLETE ===`);
  console.log(`Summary: ${summaryPath}`);
  const passing = results.filter((r: any) => r.meetsExpectedMin).length;
  console.log(`Result: ${passing}/${results.length} passing`);
}

main().catch(err => {
  console.error("Fatal:", err);
  process.exit(1);
});
