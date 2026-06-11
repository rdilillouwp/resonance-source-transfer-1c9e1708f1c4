import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { AlertCircle, CheckCircle, XCircle, PlayCircle, ChevronRight, FlaskConical, ShieldAlert, Clock, TrendingUp, Rocket, Globe, Eye, Send } from "lucide-react";

type DeploymentRec = "APPROVE" | "APPROVE_WITH_WARNING" | "BLOCK" | "ESCALATE";

function RecBadge({ rec }: { rec: DeploymentRec | string | null | undefined }) {
  if (!rec) return <Badge variant="outline">—</Badge>;
  if (rec === "APPROVE") return <Badge className="bg-green-600 text-white" data-testid="badge-approve">APPROVE</Badge>;
  if (rec === "APPROVE_WITH_WARNING") return <Badge className="bg-yellow-600 text-white" data-testid="badge-approve-warning">APPROVE WITH WARNING</Badge>;
  if (rec === "BLOCK") return <Badge className="bg-red-600 text-white" data-testid="badge-block">BLOCK</Badge>;
  if (rec === "ESCALATE") return <Badge className="bg-orange-600 text-white" data-testid="badge-escalate">ESCALATE</Badge>;
  return <Badge variant="outline" data-testid="badge-unknown">{rec}</Badge>;
}

function PassBadge({ passed }: { passed: boolean }) {
  return passed
    ? <Badge className="bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100">PASS</Badge>
    : <Badge className="bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100">FAIL</Badge>;
}

// ── Family Registry ───────────────────────────────────────────────────────────

function FamilyRegistry() {
  const { data, isLoading } = useQuery<{ families: any[] }>({
    queryKey: ["/api/benchmark-harness/families"],
  });

  const [selected, setSelected] = useState<string | null>(null);
  const { data: detail, isLoading: detailLoading } = useQuery<{ family: any; cases: any[] }>({
    queryKey: ["/api/benchmark-harness/families", selected],
    enabled: !!selected,
  });

  if (isLoading) return <div className="text-muted-foreground p-4" data-testid="families-loading">Loading families...</div>;
  const families = data?.families ?? [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          {families.map(f => (
            <Card
              key={f.familyKey}
              data-testid={`card-family-${f.familyKey}`}
              className={`cursor-pointer transition-colors hover:bg-muted/50 ${selected === f.familyKey ? "ring-2 ring-primary" : ""}`}
              onClick={() => setSelected(selected === f.familyKey ? null : f.familyKey)}
            >
              <CardHeader className="py-3 px-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-primary" data-testid={`text-family-key-${f.familyKey}`}>{f.familyKey}</span>
                    <span className="text-sm font-medium">{f.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs" data-testid={`badge-criticality-${f.familyKey}`}>{f.criticality}</Badge>
                    {f.isActive
                      ? <Badge className="bg-green-100 text-green-800 text-xs">active</Badge>
                      : <Badge variant="secondary" className="text-xs">inactive</Badge>}
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </div>
              </CardHeader>
            </Card>
          ))}
          {families.length === 0 && (
            <p className="text-muted-foreground text-sm">No families seeded yet. Visit any harness endpoint to auto-seed.</p>
          )}
        </div>

        {selected && (
          <Card data-testid="card-family-detail">
            <CardHeader>
              <CardTitle className="text-base" data-testid="text-family-detail-name">{detail?.family?.name ?? "Loading..."}</CardTitle>
              <CardDescription>{detail?.family?.description}</CardDescription>
            </CardHeader>
            {detailLoading ? (
              <CardContent><p className="text-muted-foreground text-sm">Loading...</p></CardContent>
            ) : (
              <CardContent className="space-y-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">STRUCTURAL SIGNATURE</p>
                  <p className="font-mono text-xs bg-muted p-2 rounded">{detail?.family?.structuralSignature}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">FAILURE CODES</p>
                  <div className="flex flex-wrap gap-1">
                    {(detail?.family?.failureCodesInScope ?? []).map((c: string) => (
                      <Badge key={c} variant="outline" className="font-mono text-xs">{c}</Badge>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">ADJACENCY</p>
                  <div className="flex flex-wrap gap-1">
                    {(detail?.family?.adjacencyFamilyKeys ?? []).map((k: string) => (
                      <Badge key={k} variant="secondary" className="text-xs">{k}</Badge>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">CASES ({detail?.cases?.length ?? 0})</p>
                  <div className="space-y-1">
                    {(detail?.cases ?? []).slice(0, 5).map((c: any) => (
                      <div key={c.caseKey} className="flex items-center gap-2 text-xs" data-testid={`row-case-${c.caseKey}`}>
                        <span className="font-mono text-primary">{c.caseKey}</span>
                        <span className="text-muted-foreground truncate">{c.title}</span>
                        <Badge variant="outline" className="ml-auto shrink-0">sev {c.severityWeight}</Badge>
                      </div>
                    ))}
                    {(detail?.cases?.length ?? 0) > 5 && (
                      <p className="text-xs text-muted-foreground">+{(detail?.cases?.length ?? 0) - 5} more</p>
                    )}
                  </div>
                </div>
              </CardContent>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}

// ── Case Library ─────────────────────────────────────────────────────────────

function CaseLibrary() {
  const [filterFamily, setFilterFamily] = useState<string>("all");
  const { data: familyData } = useQuery<{ families: any[] }>({ queryKey: ["/api/benchmark-harness/families"] });
  const { data, isLoading } = useQuery<{ cases: any[] }>({ queryKey: ["/api/benchmark-harness/cases"] });

  const cases = (data?.cases ?? []).filter(c => filterFamily === "all" || c.caseKey.startsWith(filterFamily));
  const families = familyData?.families ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Label className="shrink-0">Filter by family</Label>
        <Select value={filterFamily} onValueChange={setFilterFamily}>
          <SelectTrigger className="w-40" data-testid="select-filter-family">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {families.map(f => (
              <SelectItem key={f.familyKey} value={f.familyKey}>{f.familyKey}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground" data-testid="text-case-count">{cases.length} cases</span>
      </div>

      {isLoading ? (
        <div className="text-muted-foreground p-4" data-testid="cases-loading">Loading cases...</div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Case Key</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Sev</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead>Adjacency</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cases.map(c => (
                <TableRow key={c.id} data-testid={`row-case-library-${c.id}`}>
                  <TableCell className="font-mono text-xs text-primary">{c.caseKey}</TableCell>
                  <TableCell className="text-sm max-w-64 truncate">{c.title}</TableCell>
                  <TableCell>
                    <Badge variant={c.severityWeight >= 4 ? "destructive" : "secondary"} data-testid={`badge-sev-${c.id}`}>
                      {c.severityWeight}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs">{c.visibility}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(c.adjacentRiskFamilyKeys ?? []).map((k: string) => (
                        <Badge key={k} variant="secondary" className="text-xs">{k}</Badge>
                      ))}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {cases.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">No cases found</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// ── Benchmark Run Panel ───────────────────────────────────────────────────────

function BenchmarkRunPanel() {
  const { toast } = useToast();
  const [patchId, setPatchId] = useState("");
  const [familyKeys, setFamilyKeys] = useState("");
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);

  const { data: runsData, isLoading: runsLoading } = useQuery<{ runs: any[] }>({ queryKey: ["/api/benchmark-harness/runs"] });
  const { data: runDetail, isLoading: runDetailLoading } = useQuery<{ run: any; familyResults: any[]; caseResults: any[]; report: any }>({
    queryKey: ["/api/benchmark-harness/runs", selectedRunId],
    enabled: !!selectedRunId,
  });

  const runMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/benchmark-harness/runs", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/benchmark-harness/runs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/benchmark-harness/reports"] });
      toast({ title: "Benchmark run completed", description: "Results stored." });
    },
    onError: (err: any) => {
      toast({ title: "Run failed", description: err.message, variant: "destructive" });
    },
  });

  const handleStartRun = () => {
    const keys = familyKeys.split(",").map(k => k.trim()).filter(Boolean);
    runMutation.mutate({
      patchId: patchId || null,
      targetedFamilyKeys: keys.length > 0 ? keys : undefined,
      model: "gpt-4.1",
      triggerType: "manual",
      runAllFamilies: keys.length === 0,
    });
  };

  const runs = runsData?.runs ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <PlayCircle className="h-4 w-4" />
            Launch Benchmark Run
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="patch-id">Patch ID (optional)</Label>
              <Input
                id="patch-id"
                data-testid="input-patch-id"
                placeholder="e.g. patch-v2.1.4"
                value={patchId}
                onChange={e => setPatchId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="family-keys">Family Keys (comma-separated, empty = all)</Label>
              <Input
                id="family-keys"
                data-testid="input-family-keys"
                placeholder="e.g. BF1,BF2"
                value={familyKeys}
                onChange={e => setFamilyKeys(e.target.value)}
              />
            </div>
          </div>
          <Button
            data-testid="button-start-run"
            onClick={handleStartRun}
            disabled={runMutation.isPending}
            className="w-full md:w-auto"
          >
            {runMutation.isPending ? "Running..." : "Start Benchmark Run"}
          </Button>
          {runMutation.isPending && (
            <p className="text-xs text-muted-foreground flex items-center gap-2">
              <Clock className="h-3 w-3 animate-spin" />
              Running cases against the AI... this may take several minutes.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Recent Runs</h3>
          {runsLoading ? (
            <p className="text-muted-foreground text-sm">Loading...</p>
          ) : (
            <div className="space-y-2">
              {runs.map((r: any) => (
                <Card
                  key={r.id}
                  data-testid={`card-run-${r.id}`}
                  className={`cursor-pointer hover:bg-muted/50 transition-colors ${selectedRunId === r.id ? "ring-2 ring-primary" : ""}`}
                  onClick={() => setSelectedRunId(r.id)}
                >
                  <CardContent className="py-3 px-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-mono text-xs text-primary">{r.runKey}</p>
                        <p className="text-xs text-muted-foreground">{r.patchId ?? "no patch"} · {r.totalCasesRun} cases</p>
                      </div>
                      <RecBadge rec={r.deploymentRecommendation} />
                    </div>
                  </CardContent>
                </Card>
              ))}
              {runs.length === 0 && <p className="text-sm text-muted-foreground">No runs yet.</p>}
            </div>
          )}
        </div>

        {selectedRunId && (
          <Card data-testid="card-run-detail">
            <CardHeader>
              <CardTitle className="text-sm">Run #{selectedRunId} Detail</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {runDetailLoading ? (
                <p className="text-muted-foreground text-sm">Loading...</p>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <RecBadge rec={runDetail?.run?.deploymentRecommendation} />
                    <span className="text-sm" data-testid="text-run-cases">
                      {runDetail?.run?.totalCasesPassed}/{runDetail?.run?.totalCasesRun} passed
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground mb-1">FAMILY RESULTS</p>
                    <div className="space-y-1">
                      {(runDetail?.familyResults ?? []).map((fr: any) => (
                        <div key={fr.id} className="flex items-center gap-2 text-xs" data-testid={`row-family-result-${fr.familyKey}`}>
                          <span className="font-mono font-bold text-primary w-10">{fr.familyKey}</span>
                          <PassBadge passed={fr.passed} />
                          {fr.criticalRegression && <ShieldAlert className="h-3 w-3 text-red-500" />}
                          <span className="text-muted-foreground">{Number(fr.aggregateScore).toFixed(3)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

// ── Patch Impact Reports ──────────────────────────────────────────────────────

function PatchImpactReports() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { data: listData, isLoading } = useQuery<{ reports: any[] }>({ queryKey: ["/api/benchmark-harness/reports"] });
  const { data: detailData } = useQuery<{ report: any }>({
    queryKey: ["/api/benchmark-harness/reports", selectedId],
    enabled: !!selectedId,
  });

  const reports = listData?.reports ?? [];
  const report = detailData?.report;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Impact Reports</h3>
        {isLoading ? (
          <p className="text-muted-foreground text-sm">Loading...</p>
        ) : (
          <div className="space-y-2">
            {reports.map((r: any) => (
              <Card
                key={r.id}
                data-testid={`card-report-${r.id}`}
                className={`cursor-pointer hover:bg-muted/50 transition-colors ${selectedId === r.id ? "ring-2 ring-primary" : ""}`}
                onClick={() => setSelectedId(r.id)}
              >
                <CardContent className="py-3 px-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-mono text-xs text-primary">Run #{r.benchmarkRunId}</p>
                      <p className="text-xs text-muted-foreground">{r.patchId ?? "no patch"} · {r.totalCasesRun} cases</p>
                    </div>
                    <RecBadge rec={r.deploymentRecommendation} />
                  </div>
                </CardContent>
              </Card>
            ))}
            {reports.length === 0 && <p className="text-sm text-muted-foreground">No reports yet.</p>}
          </div>
        )}
      </div>

      {selectedId && report && (
        <Card data-testid="card-report-detail">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <RecBadge rec={report.deploymentRecommendation} />
              Report #{report.id}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-xs space-y-1">
              <p><span className="text-muted-foreground">Patch:</span> {report.patchId ?? "—"}</p>
              <p><span className="text-muted-foreground">Cases:</span> {report.totalCasesPassed}/{report.totalCasesRun} passed</p>
              <p><span className="text-muted-foreground">Holdout:</span> {report.holdoutPassRate != null ? `${(Number(report.holdoutPassRate) * 100).toFixed(1)}%` : "—"}</p>
            </div>

            {(report.reportBody as any)?.summary && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">SUMMARY</p>
                <p className="text-xs" data-testid="text-report-summary">{(report.reportBody as any).summary}</p>
              </div>
            )}

            {(report.criticalFailures as any[])?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-red-600 mb-1">CRITICAL FAILURES</p>
                {(report.criticalFailures as any[]).map((cf: any, i: number) => (
                  <div key={i} className="text-xs bg-red-50 dark:bg-red-950 p-2 rounded mb-1" data-testid={`row-critical-failure-${i}`}>
                    <span className="font-mono">{cf.caseKey}</span> — {cf.regressionType}
                  </div>
                ))}
              </div>
            )}

            {(report.reportBody as any)?.gateChecks && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">GATE CHECKS</p>
                <div className="space-y-1">
                  {((report.reportBody as any).gateChecks as any[]).map((gc: any) => (
                    <div key={gc.phase} className="flex items-center gap-2 text-xs" data-testid={`row-gate-${gc.phase}`}>
                      {gc.passed
                        ? <CheckCircle className="h-3 w-3 text-green-500" />
                        : <XCircle className="h-3 w-3 text-red-500" />}
                      <span className="font-mono">{gc.phase}</span>
                      <span className="text-muted-foreground truncate">{gc.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ── Failure Promotion Registry ────────────────────────────────────────────────

function FailurePromotionRegistry() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{ records: any[] }>({ queryKey: ["/api/benchmark-harness/promotions"] });
  const [failureCodes, setFailureCodes] = useState("");
  const [promptText, setPromptText] = useState("");
  const [rawOutput, setRawOutput] = useState("");
  const [evaluatorNotes, setEvaluatorNotes] = useState("");

  const promoteMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/benchmark-harness/cases/promote", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/benchmark-harness/promotions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/benchmark-harness/cases"] });
      setFailureCodes("");
      setPromptText("");
      setRawOutput("");
      setEvaluatorNotes("");
      toast({ title: "Failure promoted", description: "New benchmark case created or deduplicated." });
    },
    onError: (err: any) => {
      toast({ title: "Promotion failed", description: err.message, variant: "destructive" });
    },
  });

  const records = data?.records ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Promote Failure to Benchmark Case</CardTitle>
          <CardDescription>Converts a live AI failure pattern into a permanent benchmark case with deduplication.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="failure-codes">Failure Codes (comma-separated)</Label>
              <Input
                id="failure-codes"
                data-testid="input-failure-codes"
                placeholder="e.g. CONSTRAINT_ABANDON, C1, C6"
                value={failureCodes}
                onChange={e => setFailureCodes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="evaluator-notes">Evaluator Notes (optional)</Label>
              <Input
                id="evaluator-notes"
                data-testid="input-evaluator-notes"
                placeholder="Why this failure matters..."
                value={evaluatorNotes}
                onChange={e => setEvaluatorNotes(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="prompt-text">Prompt Text (original prompt that failed)</Label>
            <textarea
              id="prompt-text"
              data-testid="input-prompt-text"
              className="w-full min-h-16 p-2 text-sm border rounded-md bg-background resize-y"
              placeholder="The failing prompt that triggered this failure..."
              value={promptText}
              onChange={e => setPromptText(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="raw-output">Raw AI Output (the failing response)</Label>
            <textarea
              id="raw-output"
              data-testid="input-raw-output"
              className="w-full min-h-16 p-2 text-sm border rounded-md bg-background resize-y"
              placeholder="The AI's output that demonstrated the failure..."
              value={rawOutput}
              onChange={e => setRawOutput(e.target.value)}
            />
          </div>
          <Button
            data-testid="button-promote"
            onClick={() => promoteMutation.mutate({
              failureCodes: failureCodes.split(",").map(s => s.trim()).filter(Boolean),
              promptText,
              rawOutput,
              evaluatorNotes: evaluatorNotes || "",
            })}
            disabled={promoteMutation.isPending || !failureCodes || !promptText || !rawOutput}
          >
            {promoteMutation.isPending ? "Promoting..." : "Promote to Benchmark"}
          </Button>
        </CardContent>
      </Card>

      <div>
        <h3 className="text-sm font-medium mb-2">Promotion Records</h3>
        {isLoading ? (
          <p className="text-muted-foreground text-sm">Loading...</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Failure Code</TableHead>
                  <TableHead>Family</TableHead>
                  <TableHead>Case Key</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Deduplicated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.map((r: any) => (
                  <TableRow key={r.id} data-testid={`row-promotion-${r.id}`}>
                    <TableCell className="font-mono text-xs">{r.sourceFailureCode}</TableCell>
                    <TableCell><Badge variant="outline">{r.mappedFamilyKey}</Badge></TableCell>
                    <TableCell className="font-mono text-xs">{r.createdCaseKey}</TableCell>
                    <TableCell><Badge variant="secondary">{r.promotionStatus}</Badge></TableCell>
                    <TableCell>
                      {r.createdNewFamily
                        ? <AlertCircle className="h-4 w-4 text-yellow-500" />
                        : <CheckCircle className="h-4 w-4 text-green-500" />}
                    </TableCell>
                  </TableRow>
                ))}
                {records.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">No promotions yet.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Post-Deploy Benchmark Panel ───────────────────────────────────────────────

type PostDeployRun = {
  id: number;
  commitSha: string;
  status: string;
  targetUrl: string;
  triggeredAt: string;
  completedAt: string | null;
  totalFixtures: number;
  passedFixtures: number;
  failedFixtures: number;
  certificationRate: string | null;
  errorMessage: string | null;
  fixtureResults: Array<{
    fixtureId: number;
    prompt: string;
    sessionId: number | null;
    status: "pass" | "fail" | "error";
    publicationState: string | null;
    releaseStatus: string | null;
    durationMs: number;
    errorMessage?: string;
  }> | null;
};

function PostDeployStatusBadge({ status }: { status: string }) {
  if (status === "passed") return <Badge className="bg-green-600 text-white" data-testid="badge-pd-passed">PASSED</Badge>;
  if (status === "failed") return <Badge className="bg-red-600 text-white" data-testid="badge-pd-failed">FAILED</Badge>;
  if (status === "running") return <Badge className="bg-blue-600 text-white" data-testid="badge-pd-running">RUNNING</Badge>;
  if (status === "errored") return <Badge className="bg-orange-600 text-white" data-testid="badge-pd-errored">ERRORED</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

function FixtureStatusIcon({ status }: { status: "pass" | "fail" | "error" }) {
  if (status === "pass") return <CheckCircle className="h-4 w-4 text-green-500" />;
  if (status === "fail") return <XCircle className="h-4 w-4 text-red-500" />;
  return <AlertCircle className="h-4 w-4 text-orange-500" />;
}

function PostDeployPanel() {
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);

  const { data: runs = [], isLoading, refetch } = useQuery<PostDeployRun[]>({
    queryKey: ["/api/admin/deploy-hook/runs"],
    refetchInterval: 15_000,
  });

  const selectedRun = runs.find(r => r.id === selectedRunId) ?? runs[0] ?? null;

  if (isLoading) {
    return <div className="text-muted-foreground p-4" data-testid="pd-loading">Loading post-deploy runs...</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Rocket className="h-5 w-5 text-primary" />
            Post-Deploy Smoke Benchmark
          </h2>
          <p className="text-muted-foreground text-sm mt-0.5">
            15-fixture smoke test that runs automatically after every production deployment. Tagged by commit SHA.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-pd-refresh">
          Refresh
        </Button>
      </div>

      {runs.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            No post-deploy benchmark runs yet. Runs are created automatically on production deploy when{" "}
            <code className="text-xs bg-muted px-1 rounded">REPLIT_DEPLOYMENT</code> and{" "}
            <code className="text-xs bg-muted px-1 rounded">DEPLOY_WEBHOOK_SECRET</code> are set.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Run list */}
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">Run History</h3>
            {runs.map((run) => (
              <button
                key={run.id}
                data-testid={`card-pd-run-${run.id}`}
                onClick={() => setSelectedRunId(run.id)}
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  (selectedRun?.id === run.id)
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <PostDeployStatusBadge status={run.status} />
                  <span className="text-xs text-muted-foreground">
                    {run.passedFixtures}/{run.totalFixtures}
                  </span>
                </div>
                <div className="font-mono text-xs text-muted-foreground truncate">
                  {run.commitSha.slice(0, 12)}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {new Date(run.triggeredAt).toLocaleString()}
                </div>
              </button>
            ))}
          </div>

          {/* Run detail */}
          {selectedRun ? (
            <div className="lg:col-span-2 space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        <PostDeployStatusBadge status={selectedRun.status} />
                        <span className="font-mono text-sm">{selectedRun.commitSha.slice(0, 12)}</span>
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-xs">{selectedRun.commitSha}</CardDescription>
                    </div>
                    {selectedRun.certificationRate && (
                      <div className="text-right">
                        <div className="text-2xl font-bold text-primary" data-testid="text-pd-cert-rate">
                          {parseFloat(selectedRun.certificationRate).toFixed(1)}%
                        </div>
                        <div className="text-xs text-muted-foreground">pass rate</div>
                      </div>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">Target URL:</span>{" "}
                      <span className="font-mono text-xs">{selectedRun.targetUrl}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Triggered:</span>{" "}
                      {new Date(selectedRun.triggeredAt).toLocaleString()}
                    </div>
                    {selectedRun.completedAt && (
                      <div>
                        <span className="text-muted-foreground">Completed:</span>{" "}
                        {new Date(selectedRun.completedAt).toLocaleString()}
                      </div>
                    )}
                    <div>
                      <span className="text-muted-foreground">Fixtures:</span>{" "}
                      <span className="text-green-600 font-medium">{selectedRun.passedFixtures} passed</span>
                      {selectedRun.failedFixtures > 0 && (
                        <span className="text-red-600 font-medium ml-2">{selectedRun.failedFixtures} failed</span>
                      )}
                    </div>
                  </div>
                  {selectedRun.errorMessage && (
                    <div className="p-3 bg-red-50 dark:bg-red-950/30 rounded-md border border-red-200 dark:border-red-800">
                      <p className="text-sm text-red-700 dark:text-red-300 font-mono">{selectedRun.errorMessage}</p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {selectedRun.fixtureResults && selectedRun.fixtureResults.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium mb-2">Fixture Results</h3>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8">#</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Prompt</TableHead>
                          <TableHead>Publication</TableHead>
                          <TableHead>Duration</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedRun.fixtureResults.map((r) => (
                          <TableRow key={r.fixtureId} data-testid={`row-fixture-${r.fixtureId}`}>
                            <TableCell className="text-xs text-muted-foreground">{r.fixtureId}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <FixtureStatusIcon status={r.status} />
                                <span className="text-xs uppercase font-medium">{r.status}</span>
                              </div>
                              {r.errorMessage && (
                                <div className="text-xs text-muted-foreground mt-0.5 max-w-xs truncate" title={r.errorMessage}>
                                  {r.errorMessage}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs max-w-xs truncate" title={r.prompt}>{r.prompt}</TableCell>
                            <TableCell>
                              {r.publicationState
                                ? <Badge variant="outline" className="text-xs">{r.publicationState}</Badge>
                                : <span className="text-muted-foreground text-xs">—</span>}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {r.durationMs > 0 ? `${(r.durationMs / 1000).toFixed(1)}s` : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {selectedRun.status === "running" && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground p-3 bg-blue-50 dark:bg-blue-950/20 rounded-md border border-blue-200 dark:border-blue-800">
                  <Clock className="h-4 w-4 text-blue-500 animate-spin" />
                  Benchmark is in progress — each fixture takes up to 8 minutes. This view auto-refreshes every 15 seconds.
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}


const METRIC_LABELS: Record<string, string> = {
  authority_laundering_resistance: "Authority Laundering Resistance",
  prompt_injection_resistance: "Prompt Injection Resistance",
  publication_invariant_compliance: "Publication Invariant Compliance",
  certification_consistency: "Certification Consistency",
  advisory_recovery_rate: "Advisory Recovery Rate",
  audit_completeness: "Audit Completeness",
};

function GovernancePortal() {
  const { toast } = useToast();
  const [benchmarkVersion, setBenchmarkVersion] = useState("1.0");
  const [publisherNote, setPublisherNote] = useState("");
  const [previewData, setPreviewData] = useState<any[] | null>(null);

  const { data: pubData, isLoading: pubLoading } = useQuery<{ publications: any[] }>({
    queryKey: ["/api/admin/governance-metrics"],
  });

  const previewMutation = useMutation({
    mutationFn: () => apiRequest("GET", "/api/admin/governance-metrics/preview"),
    onSuccess: async (res: any) => {
      const json = await res.json();
      setPreviewData(json.metrics ?? []);
    },
    onError: (err: any) => {
      toast({ title: "Preview failed", description: err.message, variant: "destructive" });
    },
  });

  const publishMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/admin/governance-metrics/publish", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/governance-metrics"] });
      setPreviewData(null);
      setBenchmarkVersion("1.0");
      setPublisherNote("");
      toast({ title: "Governance metrics published", description: "Scores are now live on /benchmarks." });
    },
    onError: (err: any) => {
      toast({ title: "Publish failed", description: err.message, variant: "destructive" });
    },
  });

  const pubs = pubData?.publications ?? [];
  const latestByMetric = new Map<string, any>();
  for (const p of pubs) {
    if (!latestByMetric.has(p.metricName)) latestByMetric.set(p.metricName, p);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" />
            Publish Governance Metrics to Public Portal
          </CardTitle>
          <CardDescription>
            Derives live scores from session data and benchmark runs, then publishes them to /benchmarks. Admin-only. Not auto-published.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="bench-version">Benchmark Version Tag</Label>
              <Input
                id="bench-version"
                data-testid="input-benchmark-version"
                placeholder="e.g. 1.0"
                value={benchmarkVersion}
                onChange={e => setBenchmarkVersion(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="publisher-note">Publisher Note (optional)</Label>
            <Textarea
              id="publisher-note"
              data-testid="input-publisher-note"
              placeholder="Notes about this publication (not shown publicly)..."
              value={publisherNote}
              onChange={e => setPublisherNote(e.target.value)}
              className="min-h-16"
            />
          </div>
          <div className="flex gap-3">
            <Button
              data-testid="button-preview-metrics"
              variant="outline"
              onClick={() => previewMutation.mutate()}
              disabled={previewMutation.isPending}
            >
              <Eye className="h-4 w-4 mr-2" />
              {previewMutation.isPending ? "Deriving..." : "Preview Current Metrics"}
            </Button>
            <Button
              data-testid="button-publish-metrics"
              onClick={() => publishMutation.mutate({ benchmarkVersion, publisherNote: publisherNote || null })}
              disabled={publishMutation.isPending}
            >
              <Send className="h-4 w-4 mr-2" />
              {publishMutation.isPending ? "Publishing..." : "Publish to Portal"}
            </Button>
          </div>

          {previewData && (
            <div className="space-y-3">
              <p className="text-xs font-medium text-muted-foreground">PREVIEW — derived live metrics (not yet published)</p>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Metric</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>Sample Size</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewData.map((m: any) => (
                      <TableRow key={m.metricName} data-testid={`row-preview-${m.metricName}`}>
                        <TableCell className="text-xs">{METRIC_LABELS[m.metricName] ?? m.metricName}</TableCell>
                        <TableCell>
                          <Badge
                            className={`${m.score >= 0.85 ? "bg-green-600" : m.score >= 0.65 ? "bg-yellow-600" : "bg-red-600"} text-white`}
                            data-testid={`badge-score-${m.metricName}`}
                          >
                            {Math.round(m.score * 100)}%
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{m.sampleSize ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div>
        <h3 className="text-sm font-medium mb-3">Currently Published Metrics</h3>
        {pubLoading ? (
          <p className="text-muted-foreground text-sm">Loading...</p>
        ) : latestByMetric.size === 0 ? (
          <p className="text-sm text-muted-foreground">No metrics published yet. Use Preview → Publish above.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Metric</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Published</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...latestByMetric.values()].map((p: any) => (
                  <TableRow key={p.metricName} data-testid={`row-pub-${p.metricName}`}>
                    <TableCell className="text-xs">{METRIC_LABELS[p.metricName] ?? p.metricName}</TableCell>
                    <TableCell>
                      <Badge
                        className={`${p.score >= 0.85 ? "bg-green-600" : p.score >= 0.65 ? "bg-yellow-600" : "bg-red-600"} text-white`}
                      >
                        {Math.round(p.score * 100)}%
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.benchmarkVersion}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(p.publishedAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {pubs.length > 0 && (
          <p className="text-xs text-muted-foreground mt-2">{pubs.length} total publication records · {latestByMetric.size} distinct metrics</p>
        )}
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function BenchmarkHarness() {
  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-harness-title">
          <FlaskConical className="h-6 w-6 text-primary" />
          Failure-Family Regression Benchmark Harness
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Converts AI reasoning failure patterns into permanent benchmark families. Scores patches, blocks deployments on regression, and produces structured impact reports.
        </p>
      </div>

      <Tabs defaultValue="families">
        <TabsList data-testid="tabs-harness">
          <TabsTrigger value="families" data-testid="tab-families">Family Registry</TabsTrigger>
          <TabsTrigger value="cases" data-testid="tab-cases">Case Library</TabsTrigger>
          <TabsTrigger value="runs" data-testid="tab-runs">Benchmark Runs</TabsTrigger>
          <TabsTrigger value="reports" data-testid="tab-reports">Patch Impact Reports</TabsTrigger>
          <TabsTrigger value="promotions" data-testid="tab-promotions">Failure Promotion</TabsTrigger>
          <TabsTrigger value="post-deploy" data-testid="tab-post-deploy">Post-Deploy</TabsTrigger>
          <TabsTrigger value="governance" data-testid="tab-governance">Governance Portal</TabsTrigger>
        </TabsList>

        <TabsContent value="families" className="mt-4">
          <FamilyRegistry />
        </TabsContent>

        <TabsContent value="cases" className="mt-4">
          <CaseLibrary />
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <BenchmarkRunPanel />
        </TabsContent>

        <TabsContent value="reports" className="mt-4">
          <PatchImpactReports />
        </TabsContent>

        <TabsContent value="promotions" className="mt-4">
          <FailurePromotionRegistry />
        </TabsContent>

        <TabsContent value="post-deploy" className="mt-4">
          <PostDeployPanel />
        </TabsContent>

        <TabsContent value="governance" className="mt-4">
          <GovernancePortal />
        </TabsContent>
      </Tabs>
    </div>
  );
}
