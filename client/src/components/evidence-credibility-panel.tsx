import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Shield, AlertTriangle, CheckCircle, XCircle, RefreshCw } from "lucide-react";

interface EvidenceItem {
  id: number;
  sessionId: number;
  sourceType: string;
  evidenceType: string;
  rawContent: string;
  baseCredibilityScore: string;
  evidentiaryStrength: string;
  reasoningWeight: string;
  decisionClass: number;
  decisionLabel: string;
  memoryStatus: string;
  eliminationEligible: boolean;
  promptInjectionDetected: boolean;
  sourceClassPrior: string;
}

interface EvidenceClaim {
  id: number;
  evidenceItemId: number;
  claimText: string;
  claimType: string;
  confidence: string;
  broadTermsDetected: string[] | null;
}

interface CredibilityDimension {
  id: number;
  evidenceItemId: number;
  dimensionName: string;
  score: string;
  weight: string;
  rationale: string;
}

interface EvidenceConflict {
  id: number;
  sessionId: number;
  itemAId: number;
  itemBId: number;
  conflictType: string;
  resolution: string;
  resolvedBy: string;
}

interface CredibilityReport {
  sessionId: number;
  summary: {
    totalItems: number;
    totalClaims: number;
    totalConflicts: number;
    avgCredibility: number;
    avgStrength: number;
    avgWeight: number;
    memoryEligibleCount: number;
    memoryIneligibleCount: number;
    eliminationEligibleCount: number;
    decisionClassDistribution: Record<string, number>;
  };
  items: EvidenceItem[];
  claims: EvidenceClaim[];
  dimensions: CredibilityDimension[];
  conflicts: EvidenceConflict[];
}

function getMemoryBadge(status: string) {
  switch (status) {
    case "eligible":
      return <Badge variant="default" className="bg-green-600/20 text-green-400 border-green-600/30" data-testid="badge-memory-eligible"><CheckCircle className="w-3 h-3 mr-1" />Eligible</Badge>;
    case "provisional":
      return <Badge variant="default" className="bg-yellow-600/20 text-yellow-400 border-yellow-600/30" data-testid="badge-memory-provisional"><AlertTriangle className="w-3 h-3 mr-1" />Provisional</Badge>;
    case "ineligible":
      return <Badge variant="default" className="bg-red-600/20 text-red-400 border-red-600/30" data-testid="badge-memory-ineligible"><XCircle className="w-3 h-3 mr-1" />Ineligible</Badge>;
    default:
      return <Badge variant="outline" data-testid="badge-memory-unknown">{status}</Badge>;
  }
}

function getDecisionBadge(dc: number, label: string) {
  const colors: Record<number, string> = {
    1: "bg-green-600/20 text-green-400 border-green-600/30",
    2: "bg-blue-600/20 text-blue-400 border-blue-600/30",
    3: "bg-yellow-600/20 text-yellow-400 border-yellow-600/30",
    4: "bg-orange-600/20 text-orange-400 border-orange-600/30",
    5: "bg-red-600/20 text-red-400 border-red-600/30",
  };
  return <Badge variant="default" className={colors[dc] || "bg-muted"} data-testid={`badge-decision-class-${dc}`}>Class {dc}: {label}</Badge>;
}

function ScoreBar({ label, value, max = 1 }: { label: string; value: number; max?: number }) {
  const pct = Math.round((value / max) * 100);
  const color = pct >= 70 ? "bg-green-500" : pct >= 40 ? "bg-yellow-500" : "bg-red-500";
  return (
    <div className="space-y-1" data-testid={`score-bar-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{value.toFixed(3)}</span>
      </div>
      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function EvidenceCredibilityPanel({ sessionId }: { sessionId: number }) {
  const queryClient = useQueryClient();

  const { data: report, isLoading, error } = useQuery<CredibilityReport>({
    queryKey: ["/api/admin/sessions", sessionId, "evidence-credibility"],
    queryFn: () => adminFetch(`/api/admin/sessions/${sessionId}/evidence-credibility`).then(r => r.json()),
    enabled: !!sessionId,
  });

  const runMutation = useMutation({
    mutationFn: () => adminFetch(`/api/admin/sessions/${sessionId}/run-phase-9b`, { method: "POST" }).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions", sessionId, "evidence-credibility"] });
    },
  });

  if (isLoading) {
    return (
      <Card className="glass-panel">
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading evidence credibility data...</span>
        </CardContent>
      </Card>
    );
  }

  if (error || !report) {
    return (
      <Card className="glass-panel">
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Shield className="w-4 h-4" />
            Evidence Credibility
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground mb-3" data-testid="text-no-evidence">No evidence credibility data available for this session.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            data-testid="button-run-phase-9b"
          >
            {runMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RefreshCw className="w-3 h-3 mr-1" />}
            Run Phase IX-B
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { summary, items, claims, dimensions, conflicts } = report;

  return (
    <div className="space-y-4">
      <Card className="glass-panel" data-testid="card-evidence-summary">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <Shield className="w-4 h-4" />
              Evidence Credibility Summary
            </CardTitle>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runMutation.mutate()}
              disabled={runMutation.isPending}
              data-testid="button-rerun-phase-9b"
            >
              {runMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="text-center p-2 rounded bg-muted/30" data-testid="stat-total-items">
              <div className="text-lg font-bold font-mono">{summary.totalItems}</div>
              <div className="text-[10px] text-muted-foreground uppercase">Evidence Items</div>
            </div>
            <div className="text-center p-2 rounded bg-muted/30" data-testid="stat-total-claims">
              <div className="text-lg font-bold font-mono">{summary.totalClaims}</div>
              <div className="text-[10px] text-muted-foreground uppercase">Claims</div>
            </div>
            <div className="text-center p-2 rounded bg-muted/30" data-testid="stat-total-conflicts">
              <div className="text-lg font-bold font-mono">{summary.totalConflicts}</div>
              <div className="text-[10px] text-muted-foreground uppercase">Conflicts</div>
            </div>
            <div className="text-center p-2 rounded bg-muted/30" data-testid="stat-elimination-eligible">
              <div className="text-lg font-bold font-mono">{summary.eliminationEligibleCount}</div>
              <div className="text-[10px] text-muted-foreground uppercase">Elimination Ready</div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <ScoreBar label="Avg Credibility" value={summary.avgCredibility} />
            <ScoreBar label="Avg Strength" value={summary.avgStrength} />
            <ScoreBar label="Avg Weight" value={summary.avgWeight} />
          </div>
          <div className="mt-3 flex gap-2 flex-wrap" data-testid="memory-status-summary">
            <Badge variant="outline" className="text-[10px]">
              <CheckCircle className="w-3 h-3 mr-1 text-green-400" />{summary.memoryEligibleCount} Memory Eligible
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              <XCircle className="w-3 h-3 mr-1 text-red-400" />{summary.memoryIneligibleCount} Memory Ineligible
            </Badge>
          </div>
        </CardContent>
      </Card>

      {items.length > 0 && (
        <Card className="glass-panel" data-testid="card-evidence-items">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Evidence Items</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {items.map((item) => {
              const itemDimensions = dimensions.filter(d => d.evidenceItemId === item.id);
              const itemClaims = claims.filter(c => c.evidenceItemId === item.id);
              return (
                <div key={item.id} className="border border-border/50 rounded-lg p-3 space-y-2" data-testid={`evidence-item-${item.id}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <Badge variant="outline" className="text-[10px]" data-testid={`badge-source-${item.id}`}>{item.sourceType}</Badge>
                        <Badge variant="outline" className="text-[10px]" data-testid={`badge-type-${item.id}`}>{item.evidenceType}</Badge>
                        {getDecisionBadge(item.decisionClass, item.decisionLabel)}
                        {getMemoryBadge(item.memoryStatus)}
                        {item.promptInjectionDetected && (
                          <Badge variant="destructive" className="text-[10px]" data-testid={`badge-injection-${item.id}`}>
                            <AlertTriangle className="w-3 h-3 mr-1" />Injection Detected
                          </Badge>
                        )}
                        {item.eliminationEligible && (
                          <Badge variant="default" className="bg-purple-600/20 text-purple-400 border-purple-600/30 text-[10px]" data-testid={`badge-elimination-${item.id}`}>
                            Elimination Ready
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate" data-testid={`text-content-${item.id}`}>{item.rawContent.slice(0, 200)}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <ScoreBar label="Credibility" value={parseFloat(item.baseCredibilityScore)} />
                    <ScoreBar label="Strength" value={parseFloat(item.evidentiaryStrength)} />
                    <ScoreBar label="Weight" value={parseFloat(item.reasoningWeight)} />
                  </div>
                  {itemDimensions.length > 0 && (
                    <div className="mt-2">
                      <div className="text-[10px] text-muted-foreground uppercase mb-1">Credibility Dimensions</div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-1">
                        {itemDimensions.map(d => (
                          <div key={d.id} className="flex items-center justify-between text-[10px] px-1.5 py-0.5 bg-muted/20 rounded" data-testid={`dimension-${d.dimensionName}-${item.id}`}>
                            <span className="text-muted-foreground truncate mr-1">{d.dimensionName}</span>
                            <span className="font-mono">{parseFloat(d.score).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {itemClaims.length > 0 && (
                    <div className="mt-2">
                      <div className="text-[10px] text-muted-foreground uppercase mb-1">Decomposed Claims ({itemClaims.length})</div>
                      <div className="space-y-1">
                        {itemClaims.slice(0, 5).map(c => (
                          <div key={c.id} className="text-[10px] px-1.5 py-0.5 bg-muted/20 rounded flex items-center gap-1" data-testid={`claim-${c.id}`}>
                            <Badge variant="outline" className="text-[9px] px-1">{c.claimType}</Badge>
                            <span className="truncate">{c.claimText}</span>
                            {c.broadTermsDetected && c.broadTermsDetected.length > 0 && (
                              <Badge variant="outline" className="text-[9px] px-1 text-yellow-400">{c.broadTermsDetected.length} broad terms</Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {conflicts.length > 0 && (
        <Card className="glass-panel" data-testid="card-evidence-conflicts">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-yellow-400" />
              Evidence Conflicts ({conflicts.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {conflicts.map(c => (
              <div key={c.id} className="border border-border/50 rounded p-2 text-xs" data-testid={`conflict-${c.id}`}>
                <div className="flex items-center gap-2 mb-1">
                  <Badge variant="outline" className="text-[10px]">{c.conflictType}</Badge>
                  <span className="text-muted-foreground">Items #{c.itemAId} vs #{c.itemBId}</span>
                </div>
                <div className="text-muted-foreground">
                  Resolution: <span className="text-foreground">{c.resolution}</span>
                  <span className="ml-2 text-[10px]">({c.resolvedBy})</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}