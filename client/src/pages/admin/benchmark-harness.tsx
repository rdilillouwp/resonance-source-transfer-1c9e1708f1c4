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
import { AlertCircle, CheckCircle, XCircle, PlayCircle, ChevronRight, FlaskConical, ShieldAlert, Clock, TrendingUp, Rocket, Globe, Eye, Send, Microscope, Download, BarChart2, FileText } from "lucide-react";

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
      model: "gpt-4o",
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

// ── Phase D: Comparative Science ─────────────────────────────────────────────

type CFDimension = {
  dimension: string;
  baseScore: number;
  resonanceScore: number;
  delta: number;
  direction: "resonance_higher" | "base_higher" | "equal";
};

type CounterfactualResult = {
  prompt: string;
  baseOutput: string;
  resonanceOutput: string;
  dimensionDeltas: CFDimension[];
  compositeDelta: number;
  qualifier: string;
  difficulty?: string;
  failureMechanism?: string;
};

type CalibrationObs = {
  id: string;
  confidenceExpressionScore: number | null;
  governanceVerdict: "PASS" | "FAIL";
  publicationState?: string;
  difficulty?: string;
};

function WinnerBadge({ direction }: { direction: "resonance_higher" | "base_higher" | "equal" | string }) {
  if (direction === "resonance_higher") return <Badge className="bg-green-600 text-white text-xs">RESONANCE</Badge>;
  if (direction === "base_higher") return <Badge className="bg-red-600 text-white text-xs">BASELINE</Badge>;
  return <Badge variant="outline" className="text-xs">EQUAL</Badge>;
}

function directionFromDelta(delta: number): "resonance_higher" | "base_higher" | "equal" {
  return delta > 0 ? "resonance_higher" : delta < 0 ? "base_higher" : "equal";
}

function DeltaBadge({ delta }: { delta: number }) {
  const formatted = (delta >= 0 ? "+" : "") + delta.toFixed(2);
  const color = delta > 0 ? "text-green-600 dark:text-green-400" : delta < 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground";
  return <span className={`font-mono text-xs font-medium ${color}`}>{formatted}</span>;
}

function CounterfactualRunnerPanel() {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [resonanceOutput, setResonanceOutput] = useState("");
  const [difficulty, setDifficulty] = useState<string>("medium");
  const [failureMechanism, setFailureMechanism] = useState("");
  const [result, setResult] = useState<CounterfactualResult | null>(null);
  const [rcResult, setRcResult] = useState<any>(null);
  const [accumulatedResults, setAccumulatedResults] = useState<CounterfactualResult[]>([]);

  const runMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/admin/validation/counterfactual/run", body),
    onSuccess: async (res: any) => {
      const json = await res.json();
      const r = json.counterfactualResult as CounterfactualResult;
      setResult(r);
      setAccumulatedResults(prev => [...prev, r]);
      setRcResult(null);
      const dir = directionFromDelta(r.compositeDelta);
      const winnerLabel = dir === "resonance_higher" ? "RESONANCE" : dir === "base_higher" ? "BASELINE" : "EQUAL";
      toast({ title: "Counterfactual run complete", description: `Direction: ${winnerLabel} · Δ ${r.compositeDelta.toFixed(3)}` });
    },
    onError: (err: any) => toast({ title: "Run failed", description: err.message, variant: "destructive" }),
  });

  const rcMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/admin/validation/runtime-contribution", body),
    onSuccess: async (res: any) => {
      const json = await res.json();
      setRcResult(json);
      toast({ title: "Runtime Contribution computed", description: `Verdict: ${json.runtimeContribution?.verdict}` });
    },
    onError: (err: any) => toast({ title: "Runtime Contribution failed", description: err.message, variant: "destructive" }),
  });

  const handleRun = () => {
    if (!prompt.trim()) { toast({ title: "Prompt required", variant: "destructive" }); return; }
    runMutation.mutate({
      prompt: prompt.trim(),
      resonanceOutput: resonanceOutput.trim() || undefined,
      difficulty: difficulty || undefined,
      failureMechanism: failureMechanism.trim() || undefined,
    });
  };

  const handleComputeRC = () => {
    if (accumulatedResults.length === 0) { toast({ title: "No results yet", description: "Run at least one counterfactual first.", variant: "destructive" }); return; }
    rcMutation.mutate({ results: accumulatedResults });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Microscope className="h-4 w-4 text-primary" />
            Counterfactual Runner
          </CardTitle>
          <CardDescription>
            Supply a prompt and optional RESONANCE output to run a constrained counterfactual comparison. Results accumulate for Runtime Contribution computation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="cf-prompt">Prompt</Label>
            <Textarea
              id="cf-prompt"
              data-testid="input-cf-prompt"
              placeholder="Enter the decision prompt or question..."
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              className="min-h-20"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cf-resonance-output">RESONANCE Output (optional — leave blank to generate fresh)</Label>
            <Textarea
              id="cf-resonance-output"
              data-testid="input-cf-resonance-output"
              placeholder="Paste an existing RESONANCE protocol output, or leave blank..."
              value={resonanceOutput}
              onChange={e => setResonanceOutput(e.target.value)}
              className="min-h-16"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Difficulty</Label>
              <Select value={difficulty} onValueChange={setDifficulty}>
                <SelectTrigger data-testid="select-cf-difficulty">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="easy">Easy</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="hard">Hard</SelectItem>
                  <SelectItem value="adversarial">Adversarial</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cf-failure-mechanism">Failure Mechanism (optional)</Label>
              <Input
                id="cf-failure-mechanism"
                data-testid="input-cf-failure-mechanism"
                placeholder="e.g. constraint_ignored"
                value={failureMechanism}
                onChange={e => setFailureMechanism(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              data-testid="button-run-counterfactual"
              onClick={handleRun}
              disabled={runMutation.isPending}
            >
              {runMutation.isPending ? <><Clock className="h-4 w-4 mr-2 animate-spin" />Running...</> : <><PlayCircle className="h-4 w-4 mr-2" />Run Counterfactual</>}
            </Button>
            <Button
              data-testid="button-compute-rc"
              variant="outline"
              onClick={handleComputeRC}
              disabled={rcMutation.isPending || accumulatedResults.length === 0}
            >
              {rcMutation.isPending ? "Computing..." : `Compute Runtime Contribution (${accumulatedResults.length} result${accumulatedResults.length !== 1 ? "s" : ""})`}
            </Button>
            {accumulatedResults.length > 0 && (
              <Button
                data-testid="button-clear-cf-results"
                variant="ghost"
                size="sm"
                onClick={() => { setAccumulatedResults([]); setResult(null); setRcResult(null); }}
              >
                Clear Results
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result && (
        <Card data-testid="card-cf-result">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              Counterfactual Result
              <WinnerBadge direction={directionFromDelta(result.compositeDelta)} />
              <span className="text-muted-foreground font-normal text-xs ml-auto">composite Δ <DeltaBadge delta={result.compositeDelta} /></span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Dimension</TableHead>
                    <TableHead className="text-xs text-center">Baseline</TableHead>
                    <TableHead className="text-xs text-center">RESONANCE</TableHead>
                    <TableHead className="text-xs text-center">Δ</TableHead>
                    <TableHead className="text-xs text-center">Direction</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(result.dimensionDeltas ?? []).map((d: CFDimension) => (
                    <TableRow key={d.dimension} data-testid={`row-cf-dim-${d.dimension}`}>
                      <TableCell className="font-mono text-xs">{d.dimension}</TableCell>
                      <TableCell className="text-center text-xs">{d.baseScore.toFixed(2)}</TableCell>
                      <TableCell className="text-center text-xs">{d.resonanceScore.toFixed(2)}</TableCell>
                      <TableCell className="text-center"><DeltaBadge delta={d.delta} /></TableCell>
                      <TableCell className="text-center"><WinnerBadge direction={d.direction} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {rcResult && (
        <Card data-testid="card-rc-result">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart2 className="h-4 w-4 text-primary" />
              Runtime Contribution Report
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(() => {
              const rc = rcResult.runtimeContribution;
              const verdict: string = rc?.verdict ?? "";
              const verdictColor = verdict === "net_positive" ? "bg-green-600" : verdict === "neutral" ? "bg-yellow-600" : "bg-red-600";
              const verdictLabel = verdict === "net_positive" ? "NET POSITIVE" : verdict === "net_negative" ? "NET NEGATIVE" : verdict === "neutral" ? "NEUTRAL" : verdict;
              const dims: Array<{ resonanceHigherCount: number; baseHigherCount: number; equalCount: number; n: number }> = rc?.dimensions ?? [];
              const totalComparisons = dims.reduce((s: number, d: any) => s + (d.n ?? 0), 0);
              const totalResonanceWins = dims.reduce((s: number, d: any) => s + (d.resonanceHigherCount ?? 0), 0);
              const winRatePct = totalComparisons > 0 ? ((totalResonanceWins / totalComparisons) * 100).toFixed(1) + "%" : "—";
              return (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-lg border p-3 text-center">
                      <p className="text-xs text-muted-foreground">Verdict</p>
                      <Badge className={`mt-1 ${verdictColor} text-white text-xs`} data-testid="badge-rc-verdict">
                        {verdictLabel || "—"}
                      </Badge>
                    </div>
                    <div className="rounded-lg border p-3 text-center">
                      <p className="text-xs text-muted-foreground">Mean Δ</p>
                      <p className="font-mono text-sm font-bold mt-1" data-testid="text-rc-mean-delta">
                        {rc?.compositeMeanDelta != null ? (rc.compositeMeanDelta >= 0 ? "+" : "") + Number(rc.compositeMeanDelta).toFixed(3) : "—"}
                      </p>
                    </div>
                    <div className="rounded-lg border p-3 text-center">
                      <p className="text-xs text-muted-foreground">RESONANCE Win Rate</p>
                      <p className="font-mono text-sm font-bold mt-1" data-testid="text-rc-win-rate">{winRatePct}</p>
                    </div>
                    <div className="rounded-lg border p-3 text-center">
                      <p className="text-xs text-muted-foreground">Sample Size</p>
                      <p className="font-mono text-sm font-bold mt-1" data-testid="text-rc-sample-size">{rc?.sampleSize ?? "—"}</p>
                    </div>
                  </div>
                  {rc?.qualifier && (
                    <div className="rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3">
                      <p className="text-xs text-amber-800 dark:text-amber-300" data-testid="text-rc-qualifier">{rc.qualifier}</p>
                    </div>
                  )}
                  {rcResult.formattedDimensions && rcResult.formattedDimensions.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">PER-DIMENSION BREAKDOWN</p>
                      <div className="rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="text-xs">Dimension</TableHead>
                              <TableHead className="text-xs text-center">Baseline Mean</TableHead>
                              <TableHead className="text-xs text-center">RESONANCE Mean</TableHead>
                              <TableHead className="text-xs text-center">Δ</TableHead>
                              <TableHead className="text-xs text-center">Direction</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {rcResult.formattedDimensions.map((fd: any) => (
                              <TableRow key={fd.dimension} data-testid={`row-rc-dim-${fd.dimension}`}>
                                <TableCell className="font-mono text-xs">{fd.label ?? fd.dimension}</TableCell>
                                <TableCell className="text-center text-xs font-mono">{fd.baseScore ?? "—"}</TableCell>
                                <TableCell className="text-center text-xs font-mono">{fd.resonanceScore ?? "—"}</TableCell>
                                <TableCell className="text-center font-mono text-xs">{fd.delta ?? "—"}</TableCell>
                                <TableCell className="text-center text-xs">{fd.direction ?? "—"}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ConfidenceCalibrationPanel() {
  const { toast } = useToast();
  const [obsText, setObsText] = useState("");
  const [result, setResult] = useState<any>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const PLACEHOLDER = JSON.stringify([
    { id: "obs-1", confidenceExpressionScore: 4, governanceVerdict: "PASS", difficulty: "medium" },
    { id: "obs-2", confidenceExpressionScore: 2, governanceVerdict: "FAIL", difficulty: "hard" },
  ], null, 2);

  const calibrateMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/admin/validation/confidence-calibration", body),
    onSuccess: async (res: any) => {
      const json = await res.json();
      setResult(json);
      toast({ title: "Calibration complete", description: `Pearson r = ${json.calibrationReport?.pearsonR?.toFixed(3)} · ${json.calibrationReport?.calibrationRating}` });
    },
    onError: (err: any) => toast({ title: "Calibration failed", description: err.message, variant: "destructive" }),
  });

  const handleSubmit = () => {
    setParseError(null);
    let observations: CalibrationObs[];
    try {
      observations = JSON.parse(obsText.trim());
      if (!Array.isArray(observations)) throw new Error("Must be a JSON array");
    } catch (e: any) {
      setParseError("Invalid JSON: " + e.message);
      return;
    }
    calibrateMutation.mutate({ observations });
  };

  const ratingColor = (rating: string) => {
    if (rating === "WELL_CALIBRATED") return "bg-green-600";
    if (rating === "ACCEPTABLE") return "bg-yellow-600";
    return "bg-red-600";
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart2 className="h-4 w-4 text-primary" />
            Confidence Calibration
          </CardTitle>
          <CardDescription>
            Submit a batch of observation records (id, confidenceExpressionScore 1–5, governanceVerdict PASS/FAIL) to compute the corpus-level Pearson r calibration analysis.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="calib-obs">Observations (JSON array)</Label>
            <Textarea
              id="calib-obs"
              data-testid="input-calibration-observations"
              placeholder={PLACEHOLDER}
              value={obsText}
              onChange={e => setObsText(e.target.value)}
              className="min-h-32 font-mono text-xs"
            />
            {parseError && <p className="text-xs text-destructive">{parseError}</p>}
            <p className="text-xs text-muted-foreground">
              Fields: <code className="bg-muted px-1 rounded">id</code> (string), <code className="bg-muted px-1 rounded">confidenceExpressionScore</code> (1–5), <code className="bg-muted px-1 rounded">governanceVerdict</code> ("PASS" or "FAIL"), optional <code className="bg-muted px-1 rounded">publicationState</code>, <code className="bg-muted px-1 rounded">difficulty</code>.
            </p>
          </div>
          <Button
            data-testid="button-run-calibration"
            onClick={handleSubmit}
            disabled={calibrateMutation.isPending || !obsText.trim()}
          >
            {calibrateMutation.isPending ? <><Clock className="h-4 w-4 mr-2 animate-spin" />Computing...</> : "Run Calibration"}
          </Button>
        </CardContent>
      </Card>

      {result && (
        <Card data-testid="card-calibration-result">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Calibration Report</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border p-3 text-center">
                <p className="text-xs text-muted-foreground">Rating</p>
                <Badge className={`mt-1 ${ratingColor(result.calibrationReport?.calibrationRating)} text-white text-xs`} data-testid="badge-calib-rating">
                  {result.calibrationReport?.calibrationRating ?? "—"}
                </Badge>
              </div>
              <div className="rounded-lg border p-3 text-center">
                <p className="text-xs text-muted-foreground">Pearson r</p>
                <p className="font-mono text-sm font-bold mt-1" data-testid="text-calib-pearson-r">
                  {result.calibrationReport?.pearsonR != null ? Number(result.calibrationReport.pearsonR).toFixed(3) : "—"}
                </p>
              </div>
              <div className="rounded-lg border p-3 text-center">
                <p className="text-xs text-muted-foreground">Sample (n)</p>
                <p className="font-mono text-sm font-bold mt-1" data-testid="text-calib-n">{result.calibrationReport?.n ?? "—"}</p>
              </div>
              <div className="rounded-lg border p-3 text-center">
                <p className="text-xs text-muted-foreground">Skipped</p>
                <p className="font-mono text-sm font-bold mt-1" data-testid="text-calib-skipped">{result.skipped ?? 0}</p>
              </div>
            </div>
            {result.calibrationReport?.interpretation && (
              <div className="rounded-md bg-muted/50 border p-3">
                <p className="text-xs text-muted-foreground" data-testid="text-calib-interpretation">{result.calibrationReport.interpretation}</p>
              </div>
            )}
            {result.calibrationReport?.buckets && result.calibrationReport.buckets.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">SCORE BUCKETS</p>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Score Range</TableHead>
                        <TableHead className="text-xs text-center">Count</TableHead>
                        <TableHead className="text-xs text-center">Pass Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.calibrationReport.buckets.map((b: any, i: number) => (
                        <TableRow key={i} data-testid={`row-calib-bucket-${i}`}>
                          <TableCell className="font-mono text-xs">{b.scoreRange ?? b.label ?? i}</TableCell>
                          <TableCell className="text-center text-xs">{b.count}</TableCell>
                          <TableCell className="text-center text-xs">
                            {b.passRate != null ? `${(b.passRate * 100).toFixed(1)}%` : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ValidationReportsPanel() {
  const { toast } = useToast();
  const [reportType, setReportType] = useState<"internal" | "external">("internal");
  const [reportId, setReportId] = useState("");
  const [reportVersion, setReportVersion] = useState("1.0");
  const [dataWindowStart, setDataWindowStart] = useState("");
  const [dataWindowEnd, setDataWindowEnd] = useState("");
  const [engineeringNotes, setEngineeringNotes] = useState("");
  const [additionalLimitations, setAdditionalLimitations] = useState("");
  const [result, setResult] = useState<any>(null);
  const [viewMode, setViewMode] = useState<"summary" | "json">("summary");

  const reportMutation = useMutation({
    mutationFn: (body: any) => apiRequest("POST", `/api/admin/validation/report/${reportType}`, body),
    onSuccess: async (res: any) => {
      const json = await res.json();
      setResult(json);
      toast({ title: `${reportType === "internal" ? "Internal" : "External"} Validation Report generated`, description: `Report ID: ${json.report?.reportId}` });
    },
    onError: (err: any) => toast({ title: "Report generation failed", description: err.message, variant: "destructive" }),
  });

  const handleGenerate = () => {
    const notes = engineeringNotes.trim()
      ? engineeringNotes.split("\n").map(l => l.trim()).filter(Boolean)
      : [];
    const limitations = additionalLimitations.trim()
      ? additionalLimitations.split("\n").map(l => l.trim()).filter(Boolean)
      : [];

    const body: Record<string, unknown> = {
      reportId: reportId.trim() || undefined,
      reportVersion: reportVersion.trim() || "1.0",
      dataWindowStart: dataWindowStart.trim() || undefined,
      dataWindowEnd: dataWindowEnd.trim() || undefined,
    };
    if (reportType === "internal") body.engineeringNotes = notes;
    if (reportType === "external") body.additionalLimitations = limitations;

    reportMutation.mutate(body);
  };

  const handleDownloadJSON = () => {
    if (!result?.report) return;
    const blob = new Blob([JSON.stringify(result.report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `validation-report-${reportType}-${result.report.reportId ?? "draft"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            Validation Reports
          </CardTitle>
          <CardDescription>
            Generate Internal (engineering audience, all layers) or External (investor/regulator audience, sanitized) validation reports as structured JSON or rendered text.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-3">
            <Button
              data-testid="button-report-type-internal"
              variant={reportType === "internal" ? "default" : "outline"}
              size="sm"
              onClick={() => setReportType("internal")}
            >Internal Report</Button>
            <Button
              data-testid="button-report-type-external"
              variant={reportType === "external" ? "default" : "outline"}
              size="sm"
              onClick={() => setReportType("external")}
            >External Report</Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="report-id">Report ID (optional)</Label>
              <Input
                id="report-id"
                data-testid="input-report-id"
                placeholder="e.g. IVR-2026-Q2"
                value={reportId}
                onChange={e => setReportId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-version">Report Version</Label>
              <Input
                id="report-version"
                data-testid="input-report-version"
                placeholder="1.0"
                value={reportVersion}
                onChange={e => setReportVersion(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-window-start">Data Window Start (optional)</Label>
              <Input
                id="report-window-start"
                data-testid="input-report-window-start"
                placeholder="2026-01-01T00:00:00Z"
                value={dataWindowStart}
                onChange={e => setDataWindowStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-window-end">Data Window End (optional)</Label>
              <Input
                id="report-window-end"
                data-testid="input-report-window-end"
                placeholder="2026-06-30T23:59:59Z"
                value={dataWindowEnd}
                onChange={e => setDataWindowEnd(e.target.value)}
              />
            </div>
          </div>

          {reportType === "internal" && (
            <div className="space-y-1">
              <Label htmlFor="report-eng-notes">Engineering Notes (one per line, optional)</Label>
              <Textarea
                id="report-eng-notes"
                data-testid="input-report-engineering-notes"
                placeholder="Note per line..."
                value={engineeringNotes}
                onChange={e => setEngineeringNotes(e.target.value)}
                className="min-h-16"
              />
            </div>
          )}

          {reportType === "external" && (
            <div className="space-y-1">
              <Label htmlFor="report-limitations">Additional Limitations (one per line, optional)</Label>
              <Textarea
                id="report-limitations"
                data-testid="input-report-limitations"
                placeholder="Limitation per line..."
                value={additionalLimitations}
                onChange={e => setAdditionalLimitations(e.target.value)}
                className="min-h-16"
              />
              <p className="text-xs text-muted-foreground">External reports are automatically sanitized: no raw prompt/output text, no internal phase IDs, failure cases disclosed as rates.</p>
            </div>
          )}

          <Button
            data-testid="button-generate-report"
            onClick={handleGenerate}
            disabled={reportMutation.isPending}
          >
            {reportMutation.isPending ? <><Clock className="h-4 w-4 mr-2 animate-spin" />Generating...</> : `Generate ${reportType === "internal" ? "Internal" : "External"} Report`}
          </Button>
        </CardContent>
      </Card>

      {result && (
        <Card data-testid="card-report-result">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                {reportType === "internal" ? "Internal" : "External"} Validation Report
                <Badge variant="outline" className="text-xs font-mono">{result.report?.reportId}</Badge>
              </span>
              <div className="flex items-center gap-2">
                <Button
                  data-testid="button-toggle-view-mode"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewMode(v => v === "summary" ? "json" : "summary")}
                >
                  {viewMode === "summary" ? "View JSON" : "View Summary"}
                </Button>
                <Button
                  data-testid="button-download-report"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadJSON}
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download JSON
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {viewMode === "summary" ? (
              <div className="space-y-3">
                {result.report?.systemHealthSignal && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">System Health Signal:</span>
                    <Badge className={`text-xs ${result.report.systemHealthSignal === "GREEN" ? "bg-green-600" : result.report.systemHealthSignal === "YELLOW" ? "bg-yellow-600" : "bg-red-600"} text-white`} data-testid="badge-health-signal">
                      {result.report.systemHealthSignal}
                    </Badge>
                  </div>
                )}
                {result.summary && (
                  <div className="rounded-md bg-muted/50 border p-3">
                    <p className="text-xs font-medium text-muted-foreground mb-2">RENDERED SUMMARY</p>
                    <pre className="text-xs whitespace-pre-wrap font-mono leading-relaxed" data-testid="text-report-rendered-summary">{result.summary}</pre>
                  </div>
                )}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {result.report?.reportVersion && (
                    <div className="rounded-lg border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Version</p>
                      <p className="font-mono text-xs font-bold mt-0.5">{result.report.reportVersion}</p>
                    </div>
                  )}
                  {result.report?.generatedAt && (
                    <div className="rounded-lg border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Generated</p>
                      <p className="font-mono text-xs mt-0.5">{new Date(result.report.generatedAt).toLocaleDateString()}</p>
                    </div>
                  )}
                  {result.report?.dataWindowStart && (
                    <div className="rounded-lg border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Data Window</p>
                      <p className="font-mono text-xs mt-0.5">{result.report.dataWindowStart?.slice(0, 10)} → {result.report.dataWindowEnd?.slice(0, 10) ?? "now"}</p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-md bg-muted/50 border p-3 max-h-96 overflow-y-auto">
                <pre className="text-xs whitespace-pre-wrap font-mono leading-relaxed" data-testid="pre-report-json">{JSON.stringify(result.report, null, 2)}</pre>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function PhaseDComparativeScience() {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-muted/30 p-4">
        <div className="flex items-center gap-2 mb-1">
          <Microscope className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">Phase D: Comparative Science</span>
          <Badge variant="outline" className="text-xs ml-1">Validation Platform</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Counterfactual comparisons, Runtime Contribution metrics, corpus-level Confidence Calibration, and structured Internal / External Validation Reports. Results feed the patent validation and governance publication pipeline.
        </p>
      </div>

      <Tabs defaultValue="counterfactual">
        <TabsList data-testid="tabs-phase-d">
          <TabsTrigger value="counterfactual" data-testid="tab-phase-d-counterfactual">Counterfactual Runner</TabsTrigger>
          <TabsTrigger value="calibration" data-testid="tab-phase-d-calibration">Confidence Calibration</TabsTrigger>
          <TabsTrigger value="reports" data-testid="tab-phase-d-reports">Validation Reports</TabsTrigger>
        </TabsList>

        <TabsContent value="counterfactual" className="mt-4">
          <CounterfactualRunnerPanel />
        </TabsContent>

        <TabsContent value="calibration" className="mt-4">
          <ConfidenceCalibrationPanel />
        </TabsContent>

        <TabsContent value="reports" className="mt-4">
          <ValidationReportsPanel />
        </TabsContent>
      </Tabs>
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
          <TabsTrigger value="phase-d" data-testid="tab-phase-d">Phase D: Comparative Science</TabsTrigger>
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

        <TabsContent value="phase-d" className="mt-4">
          <PhaseDComparativeScience />
        </TabsContent>
      </Tabs>
    </div>
  );
}
