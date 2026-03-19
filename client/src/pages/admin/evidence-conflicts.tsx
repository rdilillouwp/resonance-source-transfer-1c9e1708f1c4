import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  AlertTriangle, Shield, ShieldOff, Lock, Unlock, Eye,
  RefreshCw, Loader2, ChevronDown, ChevronRight, Zap,
  XCircle, CheckCircle, AlertCircle, Scale, Layers
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface ConflictRecord {
  id: number;
  sessionId: number;
  claimIdA: number;
  claimIdB: number;
  conflictType: string;
  conflictStatus: string;
  constructAlignment: string;
  populationAlignment: string;
  temporalAlignment: string;
  artifactAlignment: string;
  measurementAlignment: string;
  conflictSeverity: string;
  credibilityAsymmetry: string;
  sourceIndependence: string;
  resolutionRule: string | null;
  winningClaimId: number | null;
  losingClaimId: number | null;
  mergedInterpretation: string | null;
  memoryEffect: string;
  notes: string | null;
  createdAt: string;
}

interface WeightAdjustment {
  id: number;
  sessionId: number;
  claimId: number;
  preConflictWeight: string;
  postConflictWeight: string;
  adjustmentReason: string;
  sourceConflictId: number | null;
  createdAt: string;
}

interface QuarantineEntry {
  id: number;
  sessionId: number;
  claimId: number;
  evidenceItemId: number;
  quarantineReason: string;
  quarantineStatus: string;
  reviewNotes: string | null;
  canInfluenceElimination: boolean;
  canEnterMemory: boolean;
  createdAt: string;
}

interface PatternSafety {
  patternId: number;
  blocked: boolean;
  reason: string;
}

interface ConflictReportData {
  conflicts: ConflictRecord[];
  weightAdjustments: WeightAdjustment[];
  quarantined: QuarantineEntry[];
  patternSafety: PatternSafety[];
}

function severityColor(severity: number): string {
  if (severity >= 0.7) return "rgba(239,68,68,0.85)";
  if (severity >= 0.5) return "rgba(225,29,72,0.85)";
  if (severity >= 0.3) return "rgba(234,179,8,0.85)";
  return "rgba(34,197,94,0.85)";
}

function conflictTypeBadge(type: string) {
  const colors: Record<string, string> = {
    no_conflict: "rgba(34,197,94,0.75)",
    duplicate_evidence: "rgba(147,51,234,0.75)",
    scope_mismatch: "rgba(59,130,246,0.75)",
    temporal_mismatch: "rgba(6,182,212,0.75)",
    construct_mismatch: "rgba(107,114,128,0.75)",
    partial_conflict: "rgba(234,179,8,0.85)",
    strong_conflict: "rgba(225,29,72,0.85)",
    unresolved_conflict: "rgba(239,68,68,0.85)",
  };
  return (
    <Badge
      data-testid={`badge-conflict-type-${type}`}
      className="font-mono text-xs tracking-wider"
      style={{
        background: `${colors[type] || "rgba(107,114,128,0.5)"}20`,
        color: colors[type] || "rgba(107,114,128,0.75)",
        border: `1px solid ${colors[type] || "rgba(107,114,128,0.3)"}40`,
      }}
    >
      {type.replace(/_/g, " ").toUpperCase()}
    </Badge>
  );
}

function AlignmentBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-20 font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>{label}</span>
      <div className="flex-1 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.08)" }}>
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: value >= 0.7 ? "rgba(34,197,94,0.6)" : value >= 0.4 ? "rgba(234,179,8,0.6)" : "rgba(239,68,68,0.6)",
          }}
        />
      </div>
      <span className="w-8 text-right font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>{pct}%</span>
    </div>
  );
}

export default function EvidenceConflicts() {
  const [sessionId, setSessionId] = useState("");
  const [activeTab, setActiveTab] = useState("matrix");
  const { toast } = useToast();

  const reportQuery = useQuery<ConflictReportData>({
    queryKey: ["/api/admin/sessions", sessionId, "conflict-report"],
    queryFn: async () => {
      if (!sessionId) return { conflicts: [], weightAdjustments: [], quarantined: [], patternSafety: [] };
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/conflict-report`);
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
    enabled: !!sessionId,
  });

  const batchResolveMutation = useMutation({
    mutationFn: async (sid: number) => {
      const res = await adminFetch("/api/admin/conflict/batch-resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sid }),
      });
      if (!res.ok) throw new Error("Failed to batch resolve");
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "Batch Resolve Complete", description: `Processed ${data.totalClaims} claims, ${data.totalConflictPairs} conflicts found.` });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions", sessionId, "conflict-report"] });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const data = reportQuery.data;
  const conflicts = data?.conflicts || [];
  const weightAdjustments = data?.weightAdjustments || [];
  const quarantined = data?.quarantined || [];
  const patternSafety = data?.patternSafety || [];

  const totalConflicts = conflicts.length;
  const strongConflicts = conflicts.filter(c => c.conflictType === "strong_conflict" || c.conflictType === "unresolved_conflict").length;
  const resolved = conflicts.filter(c => c.resolutionRule && c.resolutionRule !== "H_unresolved_mark_contested").length;

  return (
    <div className="space-y-8">
      <WolfPageHeader title="Evidence Conflicts" subtitle="When two pieces of evidence contradict each other — review, compare, and resolve the disagreements" icon={Scale} />
      <SectionHelper text="Shows cases where two pieces of evidence disagree. You can lock in the correct interpretation or let the system auto-resolve." />

      <div className="flex items-center gap-3">
        <Input
          data-testid="input-session-id"
          type="number"
          placeholder="Session ID"
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
          className="w-40 font-mono text-sm"
          style={{ background: "rgba(0,229,255,0.04)", borderColor: "rgba(0,229,255,0.15)", color: "rgba(229,233,240,0.95)" }}
        />
        <Button
          data-testid="button-load-report"
          variant="outline"
          size="sm"
          onClick={() => reportQuery.refetch()}
          disabled={!sessionId || reportQuery.isFetching}
          className="font-mono text-xs tracking-wider"
          style={{ borderColor: "rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.88)" }}
        >
          {reportQuery.isFetching ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Eye className="w-3 h-3 mr-1" />}
          LOAD
        </Button>
        <Button
          data-testid="button-batch-resolve"
          variant="outline"
          size="sm"
          onClick={() => sessionId && batchResolveMutation.mutate(parseInt(sessionId))}
          disabled={!sessionId || batchResolveMutation.isPending}
          className="font-mono text-xs tracking-wider"
          style={{ borderColor: "rgba(225,29,72,0.30)", color: "rgba(225,29,72,0.75)" }}
        >
          {batchResolveMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
          BATCH RESOLVE
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card style={{ background: "rgba(0,229,255,0.03)", borderColor: "rgba(0,229,255,0.10)" }}>
          <CardContent className="p-3">
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(0,229,255,0.95)" }}>CONFLICT PAIRS</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-total-conflicts" style={{ color: "rgba(229,233,240,0.95)" }}>{totalConflicts}</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(239,68,68,0.03)", borderColor: "rgba(239,68,68,0.10)" }}>
          <CardContent className="p-3">
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(239,68,68,0.55)" }}>STRONG/UNRESOLVED</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-strong-conflicts" style={{ color: "rgba(239,68,68,0.85)" }}>{strongConflicts}</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(34,197,94,0.03)", borderColor: "rgba(34,197,94,0.10)" }}>
          <CardContent className="p-3">
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(34,197,94,0.55)" }}>RESOLVED</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-resolved" style={{ color: "rgba(34,197,94,0.85)" }}>{resolved}</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(147,51,234,0.03)", borderColor: "rgba(147,51,234,0.10)" }}>
          <CardContent className="p-3">
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(147,51,234,0.55)" }}>QUARANTINED</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-quarantined" style={{ color: "rgba(147,51,234,0.85)" }}>{quarantined.length}</div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="font-mono" style={{ background: "rgba(0,229,255,0.06)", borderColor: "rgba(0,229,255,0.12)" }}>
          <TabsTrigger value="matrix" data-testid="tab-matrix" className="text-xs tracking-wider">CONFLICT MATRIX</TabsTrigger>
          <TabsTrigger value="resolution" data-testid="tab-resolution" className="text-xs tracking-wider">RESOLUTION</TabsTrigger>
          <TabsTrigger value="quarantine" data-testid="tab-quarantine" className="text-xs tracking-wider">QUARANTINE</TabsTrigger>
          <TabsTrigger value="patterns" data-testid="tab-patterns" className="text-xs tracking-wider">PATTERN SAFETY</TabsTrigger>
        </TabsList>

        <TabsContent value="matrix" className="mt-4">
          <Card style={{ background: "rgba(0,229,255,0.02)", borderColor: "rgba(0,229,255,0.10)" }}>
            <CardHeader className="pb-2">
              <CardTitle className="font-mono text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.95)" }}>
                <Layers className="w-4 h-4 inline mr-2" style={{ color: "rgba(0,229,255,0.92)" }} />
                Conflict Matrix
              </CardTitle>
              <CardDescription className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
                All claim-vs-claim conflict pairs for this run
              </CardDescription>
            </CardHeader>
            <CardContent>
              {reportQuery.isLoading && sessionId ? (
                <div className="flex items-center justify-center py-8 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.6)" }} />
                  <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.62)" }}>Loading conflicts...</span>
                </div>
              ) : conflicts.length === 0 ? (
                <div className="text-center py-8 font-mono text-sm" data-testid="text-no-conflicts" style={{ color: "rgba(229,233,240,0.62)" }}>
                  {sessionId ? "No conflicts detected for this session." : "Enter a session ID and load or batch resolve."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow style={{ borderColor: "rgba(0,229,255,0.10)" }}>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>CLAIMS</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>TYPE</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>SEVERITY</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>ALIGNMENT</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>RULE</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>MEMORY</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {conflicts.map((c) => (
                        <ConflictRow key={c.id} conflict={c} />
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="resolution" className="mt-4">
          <Card style={{ background: "rgba(0,229,255,0.02)", borderColor: "rgba(0,229,255,0.10)" }}>
            <CardHeader className="pb-2">
              <CardTitle className="font-mono text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.95)" }}>
                <Scale className="w-4 h-4 inline mr-2" style={{ color: "rgba(0,229,255,0.92)" }} />
                Conflict Resolution Detail
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {conflicts.length === 0 ? (
                <div className="text-center py-8 font-mono text-sm" style={{ color: "rgba(229,233,240,0.62)" }}>
                  No resolution data available.
                </div>
              ) : (
                conflicts.filter(c => c.conflictType !== "no_conflict").map(c => (
                  <ResolutionCard key={c.id} conflict={c} weightAdjustments={weightAdjustments} />
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="quarantine" className="mt-4">
          <Card style={{ background: "rgba(0,229,255,0.02)", borderColor: "rgba(0,229,255,0.10)" }}>
            <CardHeader className="pb-2">
              <CardTitle className="font-mono text-sm tracking-wider" style={{ color: "rgba(239,68,68,0.85)" }}>
                <ShieldOff className="w-4 h-4 inline mr-2" style={{ color: "rgba(239,68,68,0.55)" }} />
                Evidence Quarantine
              </CardTitle>
              <CardDescription className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
                Claims blocked from memory or elimination
              </CardDescription>
            </CardHeader>
            <CardContent>
              {quarantined.length === 0 ? (
                <div className="text-center py-8 font-mono text-sm" style={{ color: "rgba(229,233,240,0.62)" }}>
                  No quarantined claims.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow style={{ borderColor: "rgba(0,229,255,0.10)" }}>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>CLAIM</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>EVIDENCE</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>REASON</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>STATUS</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>ELIM</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>MEM</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {quarantined.map(q => (
                      <TableRow key={q.id} style={{ borderColor: "rgba(0,229,255,0.06)" }} data-testid={`row-quarantine-${q.id}`}>
                        <TableCell className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>#{q.claimId}</TableCell>
                        <TableCell className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.68)" }}>#{q.evidenceItemId}</TableCell>
                        <TableCell className="text-xs max-w-48 truncate" style={{ color: "rgba(239,68,68,0.75)" }}>{q.quarantineReason}</TableCell>
                        <TableCell>
                          <Badge className="font-mono text-xs" style={{
                            background: q.quarantineStatus === "active" ? "rgba(239,68,68,0.15)" : "rgba(34,197,94,0.15)",
                            color: q.quarantineStatus === "active" ? "rgba(239,68,68,0.85)" : "rgba(34,197,94,0.85)",
                            border: `1px solid ${q.quarantineStatus === "active" ? "rgba(239,68,68,0.25)" : "rgba(34,197,94,0.25)"}`,
                          }}>
                            {q.quarantineStatus.toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell>{q.canInfluenceElimination ? <CheckCircle className="w-3 h-3" style={{ color: "rgba(34,197,94,0.6)" }} /> : <XCircle className="w-3 h-3" style={{ color: "rgba(239,68,68,0.5)" }} />}</TableCell>
                        <TableCell>{q.canEnterMemory ? <Unlock className="w-3 h-3" style={{ color: "rgba(34,197,94,0.6)" }} /> : <Lock className="w-3 h-3" style={{ color: "rgba(239,68,68,0.5)" }} />}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="patterns" className="mt-4">
          <Card style={{ background: "rgba(0,229,255,0.02)", borderColor: "rgba(0,229,255,0.10)" }}>
            <CardHeader className="pb-2">
              <CardTitle className="font-mono text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.95)" }}>
                <Shield className="w-4 h-4 inline mr-2" style={{ color: "rgba(0,229,255,0.92)" }} />
                Pattern Safety
              </CardTitle>
              <CardDescription className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
                Patterns blocked due to conflicted support evidence
              </CardDescription>
            </CardHeader>
            <CardContent>
              {patternSafety.length === 0 ? (
                <div className="text-center py-8 font-mono text-sm" style={{ color: "rgba(229,233,240,0.62)" }}>
                  No patterns affected by conflicts.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow style={{ borderColor: "rgba(0,229,255,0.10)" }}>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>PATTERN</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>STATUS</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>REASON</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {patternSafety.map(p => (
                      <TableRow key={p.patternId} style={{ borderColor: "rgba(0,229,255,0.06)" }} data-testid={`row-pattern-safety-${p.patternId}`}>
                        <TableCell className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>#{p.patternId}</TableCell>
                        <TableCell>
                          <Badge className="font-mono text-xs" style={{
                            background: p.blocked ? "rgba(239,68,68,0.15)" : "rgba(34,197,94,0.15)",
                            color: p.blocked ? "rgba(239,68,68,0.85)" : "rgba(34,197,94,0.85)",
                          }}>
                            {p.blocked ? "BLOCKED" : "SAFE"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs" style={{ color: "rgba(229,233,240,0.68)" }}>{p.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ConflictRow({ conflict: c }: { conflict: ConflictRecord }) {
  const [open, setOpen] = useState(false);
  const severity = parseFloat(c.conflictSeverity);

  return (
    <>
      <TableRow
        style={{ borderColor: "rgba(0,229,255,0.06)", cursor: "pointer" }}
        onClick={() => setOpen(!open)}
        data-testid={`row-conflict-${c.id}`}
      >
        <TableCell className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>
          <span>#{c.claimIdA}</span>
          <span style={{ color: "rgba(0,229,255,0.92)" }}> vs </span>
          <span>#{c.claimIdB}</span>
        </TableCell>
        <TableCell>{conflictTypeBadge(c.conflictType)}</TableCell>
        <TableCell>
          <span className="font-mono text-xs font-bold" style={{ color: severityColor(severity) }}>
            {severity.toFixed(2)}
          </span>
        </TableCell>
        <TableCell className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.90)" }}>
          C:{parseFloat(c.constructAlignment).toFixed(1)} P:{parseFloat(c.populationAlignment).toFixed(1)} T:{parseFloat(c.temporalAlignment).toFixed(1)}
        </TableCell>
        <TableCell className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
          {c.resolutionRule ? c.resolutionRule.replace(/_/g, " ") : "—"}
        </TableCell>
        <TableCell>
          <Badge className="font-mono text-xs" style={{
            background: c.memoryEffect === "none" ? "rgba(34,197,94,0.10)" : "rgba(239,68,68,0.10)",
            color: c.memoryEffect === "none" ? "rgba(34,197,94,0.75)" : "rgba(239,68,68,0.75)",
          }}>
            {c.memoryEffect.toUpperCase()}
          </Badge>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow style={{ borderColor: "rgba(0,229,255,0.06)" }}>
          <TableCell colSpan={6} className="p-3">
            <div className="space-y-2 p-3 rounded-lg" style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="font-mono text-xs mb-1" style={{ color: "rgba(0,229,255,0.90)" }}>ALIGNMENT SCORES</div>
                  <AlignmentBar label="Construct" value={parseFloat(c.constructAlignment)} />
                  <AlignmentBar label="Population" value={parseFloat(c.populationAlignment)} />
                  <AlignmentBar label="Temporal" value={parseFloat(c.temporalAlignment)} />
                  <AlignmentBar label="Artifact" value={parseFloat(c.artifactAlignment)} />
                  <AlignmentBar label="Measurement" value={parseFloat(c.measurementAlignment)} />
                </div>
                <div className="space-y-2">
                  <div>
                    <span className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>CREDIBILITY ASYMMETRY: </span>
                    <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>{parseFloat(c.credibilityAsymmetry).toFixed(3)}</span>
                  </div>
                  <div>
                    <span className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>SOURCE INDEPENDENCE: </span>
                    <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>{parseFloat(c.sourceIndependence).toFixed(3)}</span>
                  </div>
                  {c.winningClaimId && (
                    <div>
                      <span className="font-mono text-xs" style={{ color: "rgba(34,197,94,0.55)" }}>WINNER: </span>
                      <span className="font-mono text-xs" style={{ color: "rgba(34,197,94,0.75)" }}>#{c.winningClaimId}</span>
                    </div>
                  )}
                  {c.losingClaimId && (
                    <div>
                      <span className="font-mono text-xs" style={{ color: "rgba(239,68,68,0.55)" }}>LOSER: </span>
                      <span className="font-mono text-xs" style={{ color: "rgba(239,68,68,0.75)" }}>#{c.losingClaimId}</span>
                    </div>
                  )}
                  {c.mergedInterpretation && (
                    <div>
                      <span className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>MERGED: </span>
                      <span className="text-xs" style={{ color: "rgba(229,233,240,0.72)" }}>{c.mergedInterpretation}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function ResolutionCard({ conflict: c, weightAdjustments }: { conflict: ConflictRecord; weightAdjustments: WeightAdjustment[] }) {
  const relAdj = weightAdjustments.filter(w => w.sourceConflictId === c.id);
  const severity = parseFloat(c.conflictSeverity);

  return (
    <div className="p-3 rounded-lg space-y-2" data-testid={`card-resolution-${c.id}`} style={{
      background: "rgba(0,229,255,0.02)",
      border: `1px solid ${severity >= 0.5 ? "rgba(225,29,72,0.15)" : "rgba(0,229,255,0.08)"}`,
    }}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }}>
          #{c.claimIdA} vs #{c.claimIdB}
        </span>
        {conflictTypeBadge(c.conflictType)}
        <span className="font-mono text-xs font-bold" style={{ color: severityColor(severity) }}>
          SEV {severity.toFixed(2)}
        </span>
        {c.resolutionRule && (
          <Badge className="font-mono text-xs" style={{ background: "rgba(0,229,255,0.08)", color: "rgba(0,229,255,0.90)" }}>
            {c.resolutionRule}
          </Badge>
        )}
      </div>
      {relAdj.length > 0 && (
        <div className="pl-3 space-y-1">
          <div className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>WEIGHT ADJUSTMENTS:</div>
          {relAdj.map(w => (
            <div key={w.id} className="flex items-center gap-2 text-xs">
              <span className="font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Claim #{w.claimId}:</span>
              <span className="font-mono" style={{ color: "rgba(234,179,8,0.65)" }}>{parseFloat(w.preConflictWeight).toFixed(3)}</span>
              <span style={{ color: "rgba(0,229,255,0.92)" }}>→</span>
              <span className="font-mono font-bold" style={{ color: parseFloat(w.postConflictWeight) < parseFloat(w.preConflictWeight) ? "rgba(239,68,68,0.75)" : "rgba(34,197,94,0.75)" }}>
                {parseFloat(w.postConflictWeight).toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
