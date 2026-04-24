import { promises as fs } from "fs";
import path from "path";
import type {
  CampaignSummary,
  Classification,
  CrossPromptPattern,
  FixLedgerEntry,
  PromptArtifact,
  ValidationSuite,
} from "./types";

export const VALIDATION_RUNS_ROOT = path.resolve(process.cwd(), "validation_runs");

export function campaignDir(campaignId: string): string {
  return path.join(VALIDATION_RUNS_ROOT, campaignId);
}

export function promptArtifactDir(campaignId: string, promptId: string): string {
  return path.join(campaignDir(campaignId), promptId);
}

export async function ensureCampaignDir(campaignId: string): Promise<string> {
  const dir = campaignDir(campaignId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function writePromptArtifact(campaignId: string, artifact: PromptArtifact): Promise<void> {
  await ensureCampaignDir(campaignId);
  const dir = promptArtifactDir(campaignId, artifact.prompt_id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "artifact.json"), JSON.stringify(artifact, null, 2), "utf8");
  if (artifact.final_synthesized_output) {
    await fs.writeFile(path.join(dir, "final_synthesized_output.txt"), artifact.final_synthesized_output, "utf8");
  }
  if (artifact.final_public_answer) {
    await fs.writeFile(path.join(dir, "final_public_answer.txt"), artifact.final_public_answer, "utf8");
  }
}

export async function writeCampaignManifest(
  campaignId: string,
  suite: ValidationSuite,
  summary: CampaignSummary,
): Promise<void> {
  const dir = await ensureCampaignDir(campaignId);
  await fs.writeFile(
    path.join(dir, "campaign.json"),
    JSON.stringify({ summary, suite_snapshot: suite }, null, 2),
    "utf8",
  );
}

export async function writeFinalReports(
  campaignId: string,
  suite: ValidationSuite,
  summary: CampaignSummary,
  artifacts: PromptArtifact[],
  ledger: FixLedgerEntry[],
): Promise<void> {
  const dir = await ensureCampaignDir(campaignId);

  const summaryJson = {
    ...summary,
    artifacts: artifacts.map(a => ({
      prompt_id: a.prompt_id,
      prompt_title: a.prompt_title,
      classification: a.classification,
      failure_category: a.failure_category,
      cause_taxonomy: a.cause_taxonomy,
      session_id: a.session_id,
      terminal_state: a.terminal_state,
      // terminal-write-allow: task-1058 audit-log report writer — copies V2-derived field for the audit log, no session-column write
      delivery_state: a.delivery_state,
      is_delivered: a.is_delivered,
      is_hard_withheld: a.is_hard_withheld,
      certificate_present: a.certificate_present,
      view_endpoint_status: a.view_endpoint_status,
      output_matches_synthesis: a.output_matches_synthesis,
      malformed_output_flags: a.malformed_output_flags,
      final_synthesized_output_chars: a.final_synthesized_output_chars,
      final_public_answer_chars: a.final_public_answer_chars,
      missing_fields: a.missing_fields,
      timing: a.timing,
      real_call: a.real_call,
      classification_justification: a.classification_justification,
    })),
  };
  await fs.writeFile(path.join(dir, "validation_summary.json"), JSON.stringify(summaryJson, null, 2), "utf8");

  const md: string[] = [];
  md.push(`# Patent Readiness Validation Summary`);
  md.push("");
  md.push(`- **Campaign ID:** \`${summary.campaign_id}\``);
  md.push(`- **Suite:** \`${suite.suite_id}\` v${suite.version}`);
  md.push(`- **Started:** ${summary.started_at}`);
  md.push(`- **Finished:** ${summary.finished_at ?? "(in progress)"}`);
  md.push(`- **Status:** ${summary.status} — ${summary.status_reason}`);
  md.push(`- **patent_readiness_status: ${summary.patent_readiness_status}**`);
  md.push(`- **Reason:** ${summary.patent_readiness_reason}`);
  md.push(`- **Real-execution attestation:** ${summary.real_execution_attestation}`);
  md.push("");
  md.push(`## Counts`);
  for (const k of Object.keys(summary.counts) as Classification[]) {
    md.push(`- ${k}: ${summary.counts[k]}`);
  }
  md.push("");
  md.push(`## Patent readiness criteria`);
  md.push("");
  md.push(`| ID | Criterion | Passed | Detail |`);
  md.push(`|---|---|---|---|`);
  for (const c of summary.patent_readiness_criteria) {
    md.push(`| ${c.id} | ${c.description} | ${c.passed ? "yes" : "**no**"} | ${c.detail.replace(/\|/g, "\\|")} |`);
  }
  md.push("");
  md.push(`## Per-prompt verdicts`);
  md.push("");
  md.push(`| Prompt | Title | Classification | Failure Category | Session | SynthChars | PubChars | Cert | View | Terminal |`);
  md.push(`|---|---|---|---|---|---|---|---|---|---|`);
  for (const a of artifacts) {
    md.push(
      `| ${a.prompt_id} | ${a.prompt_title.replace(/\|/g, "\\|")} | ${a.classification} | ${a.failure_category} | ${a.session_id ?? "—"} | ${a.final_synthesized_output_chars} | ${a.final_public_answer_chars} | ${a.certificate_present ? "yes" : "no"} | ${a.view_endpoint_status ?? "—"} | ${a.terminal_state ?? "—"} |`,
    );
  }
  md.push("");
  md.push(`## Cross-prompt patterns`);
  md.push("");
  if (summary.cross_prompt_patterns.length === 0) {
    md.push("No repeated failure categories across prompts.");
  } else {
    md.push(`| Failure Category | Affected Prompts | Shared Root Module | Shared Cause | Class | Note |`);
    md.push(`|---|---|---|---|---|---|`);
    for (const p of summary.cross_prompt_patterns) {
      md.push(
        `| ${p.failure_category} | ${p.prompt_ids.join(", ")} | ${p.shared_root_module ?? "—"} | ${p.shared_cause_taxonomy ?? "—"} | ${p.classification} | ${p.note.replace(/\|/g, "\\|")} |`,
      );
    }
  }
  md.push("");
  md.push(`## Justifications`);
  for (const a of artifacts) {
    md.push("");
    md.push(`### ${a.prompt_id} — ${a.prompt_title} — ${a.classification}`);
    md.push(`- Category: \`${a.category}\`  Psych profile: \`${a.psych_profile}\`  Tone: \`${a.tone_code ?? "—"}\``);
    md.push(`- Session: ${a.session_id ?? "—"}  Terminal: ${a.terminal_state ?? "—"}  Delivery: ${a.delivery_state ?? "—"}`);
    md.push(`- Real call: provider=${a.real_call.provider}, model=${a.real_call.model ?? "—"}, requests=${a.real_call.request_count}, real=${a.real_call.real_call}, token_cost_proxy=${a.real_call.token_cost_proxy ?? "—"}`);
    {
      const receipts = Array.isArray(a.real_call.provider_receipts) ? a.real_call.provider_receipts : [];
      const shown = receipts.slice(0, 6).join(", ");
      const overflow = receipts.length > 6 ? `, …+${receipts.length - 6} more` : "";
      md.push(`- Provider receipts (${receipts.length}): ${receipts.length === 0 ? "none" : shown + overflow}`);
      md.push(`- Attestation source: ${a.real_call.attestation_source}`);
    }
    md.push(`- Timing: total=${a.timing.total_runtime_ms}ms, watchdog_rescue=${a.timing.watchdog_rescue_invoked}, tail_cleanup=${a.timing.tail_cleanup_completed}, publication_after_completion=${a.timing.publication_after_completion_ms ?? "—"}ms`);
    md.push(`- Missing fields: ${a.missing_fields.length === 0 ? "none" : a.missing_fields.join(", ")}`);
    md.push(`- Justification: ${a.classification_justification}`);
    if (a.errors.length > 0) {
      md.push(`- Errors: ${a.errors.join("; ")}`);
    }
  }
  await fs.writeFile(path.join(dir, "validation_summary.md"), md.join("\n"), "utf8");

  await fs.writeFile(path.join(dir, "fix_ledger.json"), JSON.stringify(ledger, null, 2), "utf8");

  const ledMd: string[] = [];
  ledMd.push(`# Fix Ledger — ${summary.campaign_id}`);
  ledMd.push("");
  if (ledger.length === 0) {
    ledMd.push(`No remediation entries — all prompts PASS or HELD-VALID.`);
  } else {
    ledMd.push(`| Prompt | Session | Severity | Reproducibility | Failure Category | Cause | Root Module | Secondary Modules | Recommended Ticket | Explanation |`);
    ledMd.push(`|---|---|---|---|---|---|---|---|---|---|`);
    for (const e of ledger) {
      ledMd.push(
        `| ${e.prompt_id} | ${e.session_id ?? "—"} | ${e.severity} | ${e.reproducibility} | ${e.failure_category} | ${e.cause_taxonomy} | ${e.root_module} | ${e.secondary_modules.join(", ") || "—"} | ${e.recommended_ticket_title.replace(/\|/g, "\\|")} | ${e.explanation.replace(/\|/g, "\\|").replace(/\n/g, " ")} |`,
      );
    }
  }
  ledMd.push("");
  ledMd.push(`## Cross-prompt systemic patterns`);
  if (summary.cross_prompt_patterns.length === 0) {
    ledMd.push("- none");
  } else {
    for (const p of summary.cross_prompt_patterns) {
      ledMd.push(`- **${p.classification}** — ${p.failure_category}: ${p.note} (root=${p.shared_root_module ?? "—"}, cause=${p.shared_cause_taxonomy ?? "—"})`);
    }
  }
  await fs.writeFile(path.join(dir, "fix_ledger.md"), ledMd.join("\n"), "utf8");
}

export function buildCrossPatternsList(patterns: CrossPromptPattern[]): CrossPromptPattern[] {
  return patterns;
}
