import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Skeleton } from "@/components/ui/skeleton";

interface SuiteListItem {
  suite_id: string;
  version: string;
  description: string;
  promptCount: number;
}

interface CampaignSummary {
  campaign_id: string;
  suite_id: string;
  suite_version: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  total_prompts: number;
  completed_prompts: number;
  counts: Record<string, number>;
  patent_readiness_status: string;
  patent_readiness_reason: string;
  real_execution_attestation?: string;
  patent_readiness_criteria?: Array<{
    id: string;
    description: string;
    passed: boolean;
    detail: string;
  }>;
  cross_prompt_patterns?: Array<{
    failure_category: string;
    classification: "isolated" | "systemic";
    prompt_ids: string[];
    note: string;
  }>;
  prompt_summaries: Array<{
    prompt_id: string;
    classification: string;
    failure_category: string;
    cause_taxonomy?: string | null;
    session_id: number | null;
  }>;
}

function readinessBadgeColor(s: string): string {
  if (s === "READY") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  if (s === "NOT READY") return "bg-rose-500/15 text-rose-300 border-rose-500/40";
  return "bg-amber-500/15 text-amber-300 border-amber-500/40";
}

function classificationBadge(c: string): string {
  if (c === "PASS") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  if (c === "HELD-VALID") return "bg-sky-500/15 text-sky-300 border-sky-500/40";
  if (c === "DEGRADED") return "bg-amber-500/15 text-amber-300 border-amber-500/40";
  if (c === "FAIL") return "bg-rose-500/15 text-rose-300 border-rose-500/40";
  return "bg-slate-500/15 text-slate-300 border-slate-500/40";
}

export default function PatentValidationPage() {
  const { toast } = useToast();
  const [inviteCode, setInviteCode] = useState("PATENT_FULL_VALIDATION");
  const [redeemed, setRedeemed] = useState(false);
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);

  // Server-authorized capability probe. The orchestrator surface is
  // visible only when the server confirms the current session holds the
  // PATENT_FULL_VALIDATION capability. The redemption form itself is
  // publicly visible (acts as a login surface) — entering the code is
  // the only path to unlock the orchestrator, and the server validates
  // the code against the capability registry.
  const probeQuery = useQuery<{ ok: boolean }>({
    queryKey: ["/api/validation/capability-probe"],
    queryFn: async () => {
      const res = await fetch("/api/validation/suites", { credentials: "include" });
      if (res.status === 200) { setRedeemed(true); return { ok: true }; }
      return { ok: false };
    },
    staleTime: 0,
    gcTime: 0,
  });

  const redeemMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/public/invite/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code: inviteCode, termsAccepted: true }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `Redeem failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      setRedeemed(true);
      toast({ title: "Capability granted", description: "Patent validation invite code redeemed." });
      queryClient.invalidateQueries({ queryKey: ["/api/validation/suites"] });
      queryClient.invalidateQueries({ queryKey: ["/api/validation/campaigns"] });
    },
    onError: (e: Error) => {
      toast({ title: "Redeem failed", description: e.message, variant: "destructive" });
    },
  });

  const suitesQuery = useQuery<{ suites: SuiteListItem[] }>({
    queryKey: ["/api/validation/suites"],
    enabled: redeemed,
  });

  const campaignsQuery = useQuery<{ campaigns: CampaignSummary[] }>({
    queryKey: ["/api/validation/campaigns"],
    enabled: redeemed,
    refetchInterval: 5000,
  });

  const startMutation = useMutation({
    mutationFn: async (suiteId: string) => {
      const res = await apiRequest("POST", "/api/validation/campaigns", { suiteId });
      return res.json();
    },
    onSuccess: (data: { campaignId: string }) => {
      setActiveCampaignId(data.campaignId);
      toast({ title: "Campaign started", description: data.campaignId });
      queryClient.invalidateQueries({ queryKey: ["/api/validation/campaigns"] });
    },
    onError: (e: Error) => {
      toast({ title: "Start failed", description: e.message, variant: "destructive" });
    },
  });

  const activeCampaignQuery = useQuery<{ summary: CampaignSummary }>({
    queryKey: ["/api/validation/campaigns", activeCampaignId],
    enabled: redeemed && !!activeCampaignId,
    refetchInterval: 4000,
  });

  useEffect(() => {
    document.title = "Patent Readiness Validation";
  }, []);

  // While the capability probe is in flight, render a placeholder.
  if (probeQuery.isLoading) {
    return <div className="container mx-auto max-w-5xl p-6"><Skeleton className="h-32 w-full" /></div>;
  }

  return (
    <div className="container mx-auto max-w-5xl p-6 space-y-6" data-testid="page-patent-validation">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold" data-testid="text-patent-validation-title">Patent Readiness Validation</h1>
        <p className="text-muted-foreground text-sm">
          Run a real end-to-end validation suite through the production user pipeline. Each prompt is sent through
          /api/public/run, polled to terminal state, and judged against the documented patent claim surfaces.
          A <code>patent_readiness_status</code> verdict (READY / NOT READY) is emitted with persisted artifacts.
        </p>
      </div>

      {!redeemed && (
        <Card data-testid="card-redeem">
          <CardHeader>
            <CardTitle>Step 1 — Redeem capability code</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Enter the <code>PATENT_FULL_VALIDATION</code> capability code to gain orchestrator access.
              This code does not bypass any enforcement gate inside individual sessions.
            </p>
            <div className="flex gap-2">
              <Input
                value={inviteCode}
                onChange={e => setInviteCode(e.target.value)}
                data-testid="input-invite-code"
                placeholder="PATENT_FULL_VALIDATION"
              />
              <Button
                onClick={() => redeemMutation.mutate()}
                disabled={redeemMutation.isPending}
                data-testid="button-redeem-invite"
              >
                {redeemMutation.isPending ? "Redeeming..." : "Redeem"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {redeemed && (
        <Card data-testid="card-suites">
          <CardHeader>
            <CardTitle>Step 2 — Choose suite & launch campaign</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Alert variant="destructive" data-testid="alert-launch-warning">
              <AlertTitle>Real spend, long runtime</AlertTitle>
              <AlertDescription>
                Launching a campaign runs every prompt sequentially through
                the live production user pipeline. This will incur real
                upstream model spend and may take 30+ minutes per suite.
                Each launch is auditable, real-call attested, and cannot be
                aborted mid-prompt without losing per-prompt evidence.
                Confirm before launching.
              </AlertDescription>
            </Alert>
            {suitesQuery.isLoading && <Skeleton className="h-16 w-full" />}
            {suitesQuery.data?.suites.map(s => (
              <div key={s.suite_id} className="flex items-center justify-between border rounded p-3" data-testid={`row-suite-${s.suite_id}`}>
                <div>
                  <div className="font-medium" data-testid={`text-suite-id-${s.suite_id}`}>{s.suite_id} <span className="text-muted-foreground text-xs">v{s.version}</span></div>
                  <div className="text-sm text-muted-foreground">{s.description}</div>
                  <div className="text-xs text-muted-foreground">{s.promptCount} prompts</div>
                </div>
                <Button
                  onClick={() => {
                    const ok = window.confirm(
                      `Launch campaign for ${s.suite_id} v${s.version}?\n\n` +
                      `This runs ${s.promptCount} prompts sequentially through the live ` +
                      `production user pipeline with real upstream model spend. ` +
                      `Estimated runtime: 30+ minutes. Continue?`,
                    );
                    if (ok) startMutation.mutate(s.suite_id);
                  }}
                  disabled={startMutation.isPending}
                  data-testid={`button-launch-${s.suite_id}`}
                  variant="destructive"
                >
                  {startMutation.isPending ? "Launching..." : "Launch (real spend)"}
                </Button>
              </div>
            ))}
            {suitesQuery.data?.suites.length === 0 && (
              <Alert><AlertTitle>No suites</AlertTitle><AlertDescription>No validation suites are registered on disk.</AlertDescription></Alert>
            )}
          </CardContent>
        </Card>
      )}

      {redeemed && activeCampaignId && activeCampaignQuery.data?.summary && (
        <Card data-testid="card-active-campaign">
          <CardHeader>
            <CardTitle className="flex items-center gap-3">
              Active campaign
              <Badge className={readinessBadgeColor(activeCampaignQuery.data.summary.patent_readiness_status)} data-testid="badge-active-readiness">
                patent_readiness_status: {activeCampaignQuery.data.summary.patent_readiness_status}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-sm">
              <div data-testid="text-active-campaign-id"><b>ID:</b> <code>{activeCampaignQuery.data.summary.campaign_id}</code></div>
              <div data-testid="text-active-progress">
                <b>Progress:</b> {activeCampaignQuery.data.summary.completed_prompts} / {activeCampaignQuery.data.summary.total_prompts} prompts
              </div>
              <div><b>Status:</b> {activeCampaignQuery.data.summary.status}</div>
              <div><b>Reason:</b> {activeCampaignQuery.data.summary.patent_readiness_reason}</div>
              {activeCampaignQuery.data.summary.real_execution_attestation && (
                <div data-testid="text-real-execution-attestation">
                  <b>Real-call attestation:</b>{" "}
                  <span className="text-xs">{activeCampaignQuery.data.summary.real_execution_attestation}</span>
                </div>
              )}
            </div>
            {activeCampaignQuery.data.summary.patent_readiness_criteria && (
              <div className="border rounded p-3 space-y-1" data-testid="panel-readiness-criteria">
                <div className="text-sm font-semibold">Patent readiness criteria ({(activeCampaignQuery.data?.summary.patent_readiness_criteria ?? []).length} required for READY)</div>
                {activeCampaignQuery.data.summary.patent_readiness_criteria.map(c => (
                  <div
                    key={c.id}
                    className="flex items-center gap-2 text-xs"
                    data-testid={`row-criterion-${c.id}`}
                  >
                    <Badge className={c.passed ? readinessBadgeColor("READY") : readinessBadgeColor("NOT READY")}>
                      {c.id} {c.passed ? "PASS" : "FAIL"}
                    </Badge>
                    <span className="font-medium">{c.description}</span>
                    <span className="text-muted-foreground truncate">{c.detail}</span>
                  </div>
                ))}
              </div>
            )}
            {activeCampaignQuery.data.summary.cross_prompt_patterns &&
              activeCampaignQuery.data.summary.cross_prompt_patterns.length > 0 && (
                <div className="border rounded p-3 space-y-1" data-testid="panel-cross-prompt-patterns">
                  <div className="text-sm font-semibold">Cross-prompt failure patterns</div>
                  {activeCampaignQuery.data.summary.cross_prompt_patterns.map(p => (
                    <div
                      key={p.failure_category}
                      className="text-xs"
                      data-testid={`row-pattern-${p.failure_category.replace(/\s+/g, "-")}`}
                    >
                      <Badge
                        className={
                          p.classification === "systemic"
                            ? readinessBadgeColor("NOT READY")
                            : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                        }
                      >
                        {p.classification}
                      </Badge>{" "}
                      <code>{p.failure_category}</code> — {p.prompt_ids.join(", ")} — {p.note}
                    </div>
                  ))}
                </div>
              )}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {Object.entries(activeCampaignQuery.data.summary.counts).map(([k, v]) => (
                <div key={k} className={`border rounded p-2 text-center ${classificationBadge(k)}`} data-testid={`tile-count-${k}`}>
                  <div className="text-xs">{k}</div>
                  <div className="text-lg font-semibold">{v}</div>
                </div>
              ))}
            </div>
            <div className="space-y-1">
              {activeCampaignQuery.data.summary.prompt_summaries.map(p => (
                <div key={p.prompt_id} className="flex items-center gap-2 text-sm" data-testid={`row-prompt-${p.prompt_id}`}>
                  <Badge className={classificationBadge(p.classification)}>{p.classification}</Badge>
                  <code>{p.prompt_id}</code>
                  {p.session_id && <span className="text-xs text-muted-foreground">session #{p.session_id}</span>}
                  {p.failure_category !== "none" && p.failure_category !== "NONE" && (
                    <span className="text-xs text-rose-300" data-testid={`text-failure-${p.prompt_id}`}>
                      {p.failure_category}
                      {p.cause_taxonomy ? ` (${p.cause_taxonomy})` : ""}
                    </span>
                  )}
                  <a
                    className="ml-auto text-xs underline"
                    href={`/api/validation/campaigns/${activeCampaignQuery.data!.summary.campaign_id}/artifacts/${p.prompt_id}`}
                    target="_blank"
                    rel="noreferrer"
                    data-testid={`link-artifact-${p.prompt_id}`}
                  >
                    artifact.json
                  </a>
                </div>
              ))}
            </div>
            {activeCampaignQuery.data.summary.status === "completed" && (
              <div className="flex gap-2 pt-2">
                <a className="underline text-sm" href={`/api/validation/campaigns/${activeCampaignId}/download/validation_summary.md`} target="_blank" rel="noreferrer" data-testid="link-download-summary-md">validation_summary.md</a>
                <a className="underline text-sm" href={`/api/validation/campaigns/${activeCampaignId}/download/validation_summary.json`} target="_blank" rel="noreferrer" data-testid="link-download-summary-json">validation_summary.json</a>
                <a className="underline text-sm" href={`/api/validation/campaigns/${activeCampaignId}/download/fix_ledger.md`} target="_blank" rel="noreferrer" data-testid="link-download-ledger-md">fix_ledger.md</a>
                <a className="underline text-sm" href={`/api/validation/campaigns/${activeCampaignId}/download/fix_ledger.json`} target="_blank" rel="noreferrer" data-testid="link-download-ledger-json">fix_ledger.json</a>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {redeemed && (
        <Card data-testid="card-history">
          <CardHeader>
            <CardTitle>Campaign history</CardTitle>
          </CardHeader>
          <CardContent>
            {campaignsQuery.isLoading && <Skeleton className="h-16 w-full" />}
            <div className="space-y-2">
              {campaignsQuery.data?.campaigns.map(c => (
                <div key={c.campaign_id} className="flex items-center justify-between border rounded p-2" data-testid={`row-history-${c.campaign_id}`}>
                  <div>
                    <div className="text-sm"><code>{c.campaign_id}</code></div>
                    <div className="text-xs text-muted-foreground">{c.suite_id} v{c.suite_version} • {c.started_at}</div>
                  </div>
                  <Badge className={readinessBadgeColor(c.patent_readiness_status)} data-testid={`badge-history-readiness-${c.campaign_id}`}>{c.patent_readiness_status}</Badge>
                </div>
              ))}
              {campaignsQuery.data?.campaigns.length === 0 && (
                <div className="text-sm text-muted-foreground" data-testid="text-no-history">No previous campaigns yet.</div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
