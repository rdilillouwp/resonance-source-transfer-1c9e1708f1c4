#!/usr/bin/env tsx
/**
 * One post-deploy observation of the sealed fac-dev-03 witness. This command
 * is deliberately confirmation-only: it validates an existing receipt and its
 * target-side evidence but never creates, alters, or extends approval state.
 */
import fs from "node:fs";
import path from "node:path";
import { assessOfficialBenchmarkReceipt, sha256OfficialEvidence, type OfficialBenchmarkReceipt } from "../benchmarks/competitive/official-live-evidence";
import { getGitProvenance, repoRoot } from "./common";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
const cookieFrom = (value: string | null, name: string): string | null =>
  value?.match(new RegExp(`(?:^|,\\s*)(${name}=[^;]+)`))?.[1] ?? null;
const cookieValue = (cookie: string, name: string): string | null =>
  cookie.match(new RegExp(`${name}=([^;]+)`))?.[1] ?? null;
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

export async function observeDeployedRelease(input: {
  receipt: OfficialBenchmarkReceipt;
  baseUrl: string;
  adminEmail: string;
  adminPassword: string;
  fetcher?: FetchLike;
}): Promise<{ sessionId: number; publicationId: string; confirmation: "CONFIRMED_NOT_APPROVAL" }> {
  const fetcher = input.fetcher ?? fetch;
  const baseUrl = input.baseUrl.replace(/\/$/, "");
  const witness = input.receipt.canary.release_evidence_witness;
  if (witness.fixture_id !== "fac-dev-03") throw new Error("Receipt witness must be fac-dev-03");
  const health = await fetcher(`${baseUrl}/api/health`);
  if (!health.ok) throw new Error(`Deployment health observation failed: HTTP ${health.status}`);
  const healthBody = asRecord(await health.json());
  if (healthBody?.status !== "ready" || healthBody.deployedCommit !== input.receipt.source_runtime_provenance.deployed_commit) {
    throw new Error(`Deployment commit mismatch: expected=${input.receipt.source_runtime_provenance.deployed_commit} actual=${String(healthBody?.deployedCommit ?? "missing")}`);
  }
  const csrfCookie = cookieFrom(health.headers.get("set-cookie"), "resonance_csrf");
  const csrf = csrfCookie ? cookieValue(csrfCookie, "resonance_csrf") : null;
  if (!csrfCookie || !csrf) throw new Error("Deployment health did not establish CSRF authentication");
  const login = await fetcher(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json", cookie: csrfCookie, "x-csrf-token": csrf },
    body: JSON.stringify({ email: input.adminEmail, password: input.adminPassword }),
  });
  if (!login.ok) throw new Error(`Deployment witness administrator authentication failed: HTTP ${login.status}`);
  const loginBody = asRecord(await login.json());
  if (loginBody?.role !== "admin" || loginBody.requires2FA === true) throw new Error("Deployment witness observer requires a usable administrator session");
  const adminCookie = cookieFrom(login.headers.get("set-cookie"), "resonance_auth");
  if (!adminCookie) throw new Error("Deployment witness administrator authentication returned no resonance_auth cookie");
  const authenticatedCookie = `${csrfCookie}; ${adminCookie}`;
  const response = await fetcher(`${baseUrl}/api/sessions/${witness.session_id}/public-response`, { headers: { cookie: authenticatedCookie } });
  if (!response.ok) throw new Error(`Deployment witness public response failed: HTTP ${response.status}`);
  const publicBody = asRecord(await response.json());
  const publicResponse = asRecord(publicBody?.publicResponse);
  const answer = typeof publicResponse?.answer === "string" ? publicResponse.answer
    : typeof publicBody?.publicResponse === "string" ? publicBody.publicResponse
    : typeof publicBody?.answer === "string" ? publicBody.answer : null;
  if (!answer || sha256OfficialEvidence(answer) !== witness.public_answer_sha256 || answer.length !== witness.public_answer_length) {
    throw new Error("Deployment witness public answer no longer matches sealed receipt bytes");
  }
  if (!["advisory", "certified"].includes(String(publicBody?.publicationState)) || String(publicBody?.publicationState) !== witness.publication_state) {
    throw new Error("Deployment witness publication state does not match sealed receipt");
  }
  const publication = asRecord(publicResponse?.publication) ?? asRecord(publicBody?.publication);
  const publicationId = publication?.publicationId == null ? null : String(publication.publicationId);
  if (!publicationId || publicationId !== witness.publication_id) throw new Error("Deployment witness publication ID does not match sealed receipt");
  const provenance = await fetcher(`${baseUrl}/api/admin/sessions/${witness.session_id}/output-provenance`, { headers: { cookie: authenticatedCookie } });
  if (!provenance.ok) throw new Error(`Deployment witness provenance failed: HTTP ${provenance.status}`);
  const provenanceBody = asRecord(await provenance.json());
  const ledger = asRecord(provenanceBody?.output_finalization_ledger);
  if (!ledger || ledger.publication_id !== witness.finalization_ledger.publication_id ||
      ledger.final_public_body_sha256 !== witness.finalization_ledger.final_public_body_sha256 ||
      ledger.final_public_body_len !== witness.finalization_ledger.final_public_body_len ||
      ledger.publication_state !== witness.finalization_ledger.publication_state) {
    throw new Error("Deployment witness finalization ledger does not match sealed receipt");
  }
  return { sessionId: witness.session_id, publicationId, confirmation: "CONFIRMED_NOT_APPROVAL" };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const arg = (name: string): string | null => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1] ?? null; };
  const receiptPath = arg("--official-benchmark-receipt");
  const baseUrl = (arg("--base-url") ?? process.env.RESONANCE_BASE_URL ?? "").replace(/\/$/, "");
  if (!receiptPath || !baseUrl || !process.env.RESONANCE_ADMIN_EMAIL || !process.env.RESONANCE_ADMIN_PASSWORD) {
    throw new Error("Requires --official-benchmark-receipt, --base-url, RESONANCE_ADMIN_EMAIL, and RESONANCE_ADMIN_PASSWORD");
  }
  const receipt = JSON.parse(fs.readFileSync(path.resolve(receiptPath), "utf8")) as OfficialBenchmarkReceipt;
  const source = getGitProvenance(repoRoot());
  const assessment = assessOfficialBenchmarkReceipt({ receipt, expectedSource: {
    git_head: source.head, git_tree: source.tree, source_fingerprint: source.sourceFingerprint, working_tree_dirty: false,
    base_url: baseUrl, deployed_commit: source.head,
  }, nowMs: Date.now(), maxAgeMs: Number(process.env.RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS ?? 6 * 60 * 60_000) });
  if (!assessment.valid) throw new Error(`Deployment confirmation rejected official receipt: ${assessment.errors.join("; ")}`);
  const observed = await observeDeployedRelease({ receipt, baseUrl, adminEmail: process.env.RESONANCE_ADMIN_EMAIL, adminPassword: process.env.RESONANCE_ADMIN_PASSWORD });
  console.log(JSON.stringify({ kind: "deployment_confirmation", decision: observed.confirmation, session_id: observed.sessionId, publication_id: observed.publicationId }, null, 2));
}
if (import.meta.url === `file://${process.argv[1]}`) void main();