import { promises as fs } from "fs";
import path from "path";
import { storage } from "../../storage";
import { campaignDir, VALIDATION_RUNS_ROOT } from "./report-writer";
import type { CampaignSummary, PromptArtifact } from "./types";

const liveCampaigns = new Map<string, CampaignSummary>();

export function setLiveCampaign(summary: CampaignSummary): void {
  liveCampaigns.set(summary.campaign_id, summary);
}

export function getLiveCampaign(campaignId: string): CampaignSummary | undefined {
  return liveCampaigns.get(campaignId);
}

// Mirror campaign summary into the database. Disk JSON remains as an
// export mirror; the DB is the source of truth for the UI.
export async function persistCampaignSummary(
  summary: CampaignSummary,
  suiteHash: string | null,
): Promise<void> {
  await storage
    .upsertValidationCampaign({
      campaignId: summary.campaign_id,
      suiteId: summary.suite_id,
      suiteVersion: summary.suite_version,
      suiteHash,
      status: summary.status,
      patentReadinessStatus: summary.patent_readiness_status,
      totalPrompts: summary.total_prompts,
      completedPrompts: summary.completed_prompts,
      infrastructureFailure: summary.infrastructure_failure,
      summary: summary as unknown as Record<string, unknown>,
      startedAt: new Date(summary.started_at),
      finishedAt: summary.finished_at ? new Date(summary.finished_at) : null,
    })
    .catch(err => console.error("[VALIDATION] persistCampaignSummary failed:", err));
}

export async function persistPromptArtifact(campaignId: string, artifact: PromptArtifact): Promise<void> {
  await storage
    .upsertValidationArtifact({
      campaignId,
      promptId: artifact.prompt_id,
      sessionId: artifact.session_id,
      classification: artifact.classification,
      failureCategory: artifact.failure_category,
      causeTaxonomy: artifact.cause_taxonomy,
      isolationMarker: artifact.isolation_marker,
      artifact: artifact as unknown as Record<string, unknown>,
    })
    .catch(err => console.error("[VALIDATION] persistPromptArtifact failed:", err));
}

export async function readPersistedCampaign(campaignId: string): Promise<CampaignSummary | null> {
  const dbRow = await storage.getValidationCampaign(campaignId).catch(() => undefined);
  if (dbRow && dbRow.summary) return dbRow.summary as unknown as CampaignSummary;
  // Fallback to disk for legacy/forensic recovery.
  try {
    const file = path.join(campaignDir(campaignId), "campaign.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    return parsed.summary as CampaignSummary;
  } catch (err: unknown) {
    console.warn('[VALIDATION-REGISTRY] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function readPersistedArtifact(
  campaignId: string,
  promptId: string,
): Promise<PromptArtifact | null> {
  const row = await storage.getValidationArtifact(campaignId, promptId).catch(() => undefined);
  if (row && row.artifact) return row.artifact as unknown as PromptArtifact;
  return null;
}

// Returns the most recent prior campaign for the given suite_hash that
// reached `completed` status, EXCLUDING the current campaign. Used by
// the determinism criterion C11 (hard rule 3).
export async function findPriorBaselineForSuite(
  suiteHash: string,
  excludeCampaignId: string,
): Promise<{ campaignId: string; artifacts: PromptArtifact[] } | null> {
  const rows = await storage.listValidationCampaigns(50).catch(
    () => [] as Awaited<ReturnType<typeof storage.listValidationCampaigns>>,
  );
  for (const row of rows) {
    if (row.campaignId === excludeCampaignId) continue;
    if (row.suiteHash !== suiteHash) continue;
    const summary = row.summary as unknown as CampaignSummary;
    if (summary.status !== "completed") continue;
    const artRows = await storage.listValidationArtifacts(row.campaignId).catch(() => []);
    if (artRows.length === 0) continue;
    return {
      campaignId: row.campaignId,
      artifacts: artRows.map(a => a.artifact as unknown as PromptArtifact),
    };
  }
  return null;
}

export async function listAllCampaigns(): Promise<CampaignSummary[]> {
  const dbRows = await storage.listValidationCampaigns(100).catch(() => [] as Awaited<ReturnType<typeof storage.listValidationCampaigns>>);
  if (dbRows.length > 0) {
    return dbRows.map(r => r.summary as unknown as CampaignSummary);
  }
  // No DB rows — fall back to live + disk.
  let entries: string[] = [];
  try {
    entries = await fs.readdir(VALIDATION_RUNS_ROOT);
  } catch (err: unknown) {
    console.warn('[VALIDATION-REGISTRY] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return Array.from(liveCampaigns.values()).sort((a, b) => b.started_at.localeCompare(a.started_at));
  }
  const out: CampaignSummary[] = [];
  for (const id of entries) {
    const live = liveCampaigns.get(id);
    if (live) {
      out.push(live);
      continue;
    }
    const persisted = await readPersistedCampaign(id);
    if (persisted) out.push(persisted);
  }
  return out.sort((a, b) => b.started_at.localeCompare(a.started_at));
}

export async function loadSummaryFromDisk(campaignId: string): Promise<unknown | null> {
  try {
    const file = path.join(campaignDir(campaignId), "validation_summary.json");
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw);
  } catch (err: unknown) {
    console.warn('[VALIDATION-REGISTRY] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return null;
  }
}
