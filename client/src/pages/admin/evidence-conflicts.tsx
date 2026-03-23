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

const CONFLICT_TYPE_LABELS: Record<string, string> = {
  no_conflict: "No conflict",
  duplicate_evidence: "Duplicate evidence",
  scope_mismatch: "Different scope",
  temporal_mismatch: "Different time period",
  construct_mismatch: "Measuring different things",
  partial_conflict: "Partial disagreement",
  strong_conflict: "Strong disagreement",
  unresolved_conflict: "Unresolved disagreement",
};

const RESOLUTION_RULE_LABELS: Record<string, string> = {
  H_credibility_dominance: "Stronger source wins",
  H_recency_preference: "More recent wins",
  H_scope_narrowing: "More specific wins",
  H_source_independence_boost: "Independent sources boosted",
  H_unresolved_mark_contested: "Marked as contested",
  H_merge_compatible: "Combined into one",
  H_duplicate_collapse: "Duplicates merged",
};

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
      className="text-xs tracking-wider"
      style={{
        background: `${colors[type] || "rgba(107,114,128,0.5)"}20`,
        color: colors[type] || "rgba(107,114,128,0.75)",
        border: `1px solid ${colors[type] || "rgba(107,114,128,0.3)"}40`,
      }}
    >
      {CONFLICT_TYPE_LABELS[type] || type.replace(/_/g, " ")}
    </Badge>
  );
}

const ALIGNMENT_LABELS: Record<string, { label: string; tooltip: string }> = {
  Construct: { label: "Same thing?", tooltip: "Are they measuring the same thing?" },
  Population: { label: "Same group?", tooltip: "Are they about the same group of people or subjects?" },
  Temporal: { label: "Same time?", tooltip: "Are they from the same time period?" },
  Artifact: { label: "Same method?", tooltip: "Were they produced using the same tools or methods?" },
  Measurement: { label: "Same scale?", tooltip: "Are they using the same units or measurement approach?" },
};

function alignmentTier(value: number): string {
  if (value >= 0.70) return "Strong";
  if (value >= 0.40) return "Moderate";
  return "Weak";
}

function AlignmentBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  const info = ALIGNMENT_LABELS[label] || { label, tooltip: "" };
  return (
    <div className="flex items-center gap-2 text-xs" title={info.tooltip}>
      <span className="w-28 text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>{info.label}</span>
      <div className="flex-1 h-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.08)" }}>
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: value >= 0.7 ? "rgba(34,197,94,0.6)" : value >= 0.4 ? "rgba(234,179,8,0.6)" : "rgba(239,68,68,0.6)",
          }}
        />
      </div>
      <span className="w-16 text-right text-xs" style={{ color: "rgba(229,233,240,0.68)" }} title={`${pct}%`}>{alignmentTier(value)}</span>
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
      <SectionHelper text="This page shows cases where two pieces of evidence contradict each other. You can review the disagreements, see how closely the evidence actually overlaps, and decide which interpretation to keep — or let the system resolve it automatically." />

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
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(0,229,255,0.95)" }}>DISAGREEMENTS</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-total-conflicts" style={{ color: "rgba(229,233,240,0.95)" }}>{totalConflicts}</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(239,68,68,0.03)", borderColor: "rgba(239,68,68,0.10)" }}>
          <CardContent className="p-3">
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(239,68,68,0.55)" }}>SERIOUS / UNRESOLVED</div>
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
            <div className="font-mono text-xs tracking-wider" style={{ color: "rgba(147,51,234,0.55)" }}>SET ASIDE</div>
            <div className="text-2xl font-bold font-mono mt-1" data-testid="text-quarantined" style={{ color: "rgba(147,51,234,0.85)" }}>{quarantined.length}</div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="font-mono" style={{ background: "rgba(0,229,255,0.06)", borderColor: "rgba(0,229,255,0.12)" }}>
          <TabsTrigger value="matrix" data-testid="tab-matrix" className="text-xs tracking-wider">CONFLICT MATRIX</TabsTrigger>
          <TabsTrigger value="resolution" data-testid="tab-resolution" className="text-xs tracking-wider">RESOLUTION</TabsTrigger>
          <TabsTrigger value="quarantine" data-testid="tab-quarantine" className="text-xs tracking-wider">SET ASIDE</TabsTrigger>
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
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>HOW SERIOUS</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>OVERLAP</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>HOW RESOLVED</TableHead>
                        <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>MEMORY IMPACT</TableHead>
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
                How Disagreements Were Resolved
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
                Evidence Set Aside
              </CardTitle>
              <CardDescription className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
                Claims set aside — they can't be stored in memory or used to remove other claims
              </CardDescription>
            </CardHeader>
            <CardContent>
              {quarantined.length === 0 ? (
                <div className="text-center py-8 font-mono text-sm" style={{ color: "rgba(229,233,240,0.62)" }}>
                  No claims have been set aside.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow style={{ borderColor: "rgba(0,229,255,0.10)" }}>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>CLAIM</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>EVIDENCE</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>REASON</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>STATUS</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }} title="Can this claim still remove other claims?">CAN REMOVE</TableHead>
                      <TableHead className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.90)" }} title="Can this claim still be stored in memory?">CAN STORE</TableHead>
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
                            {q.quarantineStatus === "active" ? "Set aside" : q.quarantineStatus === "released" ? "Cleared" : q.quarantineStatus}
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
                Patterns that were blocked because their supporting evidence is in conflict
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
        <TableCell className="text-xs" style={{ color: "rgba(229,233,240,0.90)" }} title={`Topic: ${parseFloat(c.constructAlignment).toFixed(1)}, Group: ${parseFloat(c.populationAlignment).toFixed(1)}, Time: ${parseFloat(c.temporalAlignment).toFixed(1)}`}>
          {alignmentTier(Math.min(parseFloat(c.constructAlignment), parseFloat(c.populationAlignment), parseFloat(c.temporalAlignment)))} overlap
        </TableCell>
        <TableCell className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>
          {c.resolutionRule ? (RESOLUTION_RULE_LABELS[c.resolutionRule] || c.resolutionRule.replace(/_/g, " ")) : "—"}
        </TableCell>
        <TableCell>
          <Badge className="font-mono text-xs" style={{
            background: c.memoryEffect === "none" ? "rgba(34,197,94,0.10)" : "rgba(239,68,68,0.10)",
            color: c.memoryEffect === "none" ? "rgba(34,197,94,0.75)" : "rgba(239,68,68,0.75)",
          }}>
            {c.memoryEffect === "none" ? "No impact" : c.memoryEffect === "block_memory" ? "Blocked from memory" : c.memoryEffect === "reduce_weight" ? "Reduced influence" : c.memoryEffect.replace(/_/g, " ")}
          </Badge>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow style={{ borderColor: "rgba(0,229,255,0.06)" }}>
          <TableCell colSpan={6} className="p-3">
            <div className="space-y-2 p-3 rounded-lg" style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs mb-1" style={{ color: "rgba(0,229,255,0.90)" }}>How closely do these overlap?</div>
                  <AlignmentBar label="Construct" value={parseFloat(c.constructAlignment)} />
                  <AlignmentBar label="Population" value={parseFloat(c.populationAlignment)} />
                  <AlignmentBar label="Temporal" value={parseFloat(c.temporalAlignment)} />
                  <AlignmentBar label="Artifact" value={parseFloat(c.artifactAlignment)} />
                  <AlignmentBar label="Measurement" value={parseFloat(c.measurementAlignment)} />
                </div>
                <div className="space-y-2">
                  <div title="How much stronger one source is compared to the other">
                    <span className="text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>One source is much stronger? </span>
                    <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }} title={parseFloat(c.credibilityAsymmetry).toFixed(3)}>{parseFloat(c.credibilityAsymmetry) >= 0.5 ? "Yes" : "No"} ({parseFloat(c.credibilityAsymmetry).toFixed(2)})</span>
                  </div>
                  <div title="Whether the two sources are truly independent of each other">
                    <span className="text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>Are the sources independent? </span>
                    <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.95)" }} title={parseFloat(c.sourceIndependence).toFixed(3)}>{parseFloat(c.sourceIndependence) >= 0.5 ? "Yes" : "No"} ({parseFloat(c.sourceIndependence).toFixed(2)})</span>
                  </div>
                  {c.winningClaimId && (
                    <div>
                      <span className="text-xs" style={{ color: "rgba(34,197,94,0.55)" }}>Kept: </span>
                      <span className="font-mono text-xs" style={{ color: "rgba(34,197,94,0.75)" }}>Claim #{c.winningClaimId}</span>
                    </div>
                  )}
                  {c.losingClaimId && (
                    <div>
                      <span className="text-xs" style={{ color: "rgba(239,68,68,0.55)" }}>Dropped: </span>
                      <span className="font-mono text-xs" style={{ color: "rgba(239,68,68,0.75)" }}>Claim #{c.losingClaimId}</span>
                    </div>
                  )}
                  {c.mergedInterpretation && (
                    <div>
                      <span className="text-xs" style={{ color: "rgba(0,229,255,0.90)" }}>Combined interpretation: </span>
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
          Severity {severity.toFixed(2)}
        </span>
        {c.resolutionRule && (
          <Badge className="text-xs" style={{ background: "rgba(0,229,255,0.08)", color: "rgba(0,229,255,0.90)" }}>
            {RESOLUTION_RULE_LABELS[c.resolutionRule] || c.resolutionRule.replace(/_/g, " ")}
          </Badge>
        )}
      </div>
      {relAdj.length > 0 && (
        <div className="pl-3 space-y-1">
          <div className="text-xs" style={{ color: "rgba(0,229,255,0.92)" }}>How the system adjusted influence:</div>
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
