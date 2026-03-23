import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminFetch, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Layers, AlertTriangle, Award, Eye, CheckCircle2, XCircle, Sparkles, ChevronDown, ChevronRight, ArrowLeft, GitMerge } from "lucide-react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";

interface DriftWarningEntry {
  sessionA: number;
  sessionB: number;
  dimension: string;
  valueA: string;
  valueB: string;
  likelyCause: string;
}

interface PatternUpdatePayload {
  canonizationStatus?: string;
  suggestedCanonName?: string;
  notes?: string;
}

type CrossRunPattern = {
  id: number;
  patternId: string;
  patternType: string;
  canonizationStatus: string;
  firstSeenRunId: number | null;
  latestSeenRunId: number | null;
  occurrenceCount: number;
  confidenceScore: number;
  linkedPhases: string[];
  linkedSymbols: string[];
  linkedIdentityTiers: number[];
  linkedEmotionalGeometry: Record<string, string>[] | null;
  linkedToneCodes: string[];
  linkedCompositionalHash: string | null;
  linkedAudienceResonance: Record<string, number>[] | null;
  linkedMythRecursion: Record<string, boolean | number>[] | null;
  linkedClssRange: { min: number; max: number; avg: number } | null;
  linkedUseCase: string | null;
  linkedPlatformRisks: string[];
  driftWarnings: DriftWarningEntry[] | null;
  suggestedCanonName: string | null;
  layerType: string;
  matchedRunIds: number[];
  patternSignature: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

const STATUS_LABELS: Record<string, { label: string; tooltip: string; color: string }> = {
  candidate_pattern: { label: "Possible pattern", tooltip: "This pattern has been seen but isn't confirmed yet — it might become a real trend", color: "text-blue-400 border-blue-500/30 bg-blue-500/10" },
  recurring_pattern: { label: "Keeps showing up", tooltip: "This pattern has appeared in multiple runs — it's becoming a consistent trend", color: "text-amber-400 border-amber-500/30 bg-amber-500/10" },
  canon_grade_motif: { label: "Confirmed pattern", tooltip: "This pattern is verified and reliable — it consistently appears across runs", color: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10" },
  unstable_pattern: { label: "Unstable", tooltip: "This pattern keeps changing between runs — it's not reliable yet", color: "text-orange-400 border-orange-500/30 bg-orange-500/10" },
  deprecated_pattern: { label: "No longer relevant", tooltip: "This pattern has been dismissed — it's no longer tracked as meaningful", color: "text-zinc-400 border-zinc-500/30 bg-zinc-500/10" },
};

const TYPE_LABELS: Record<string, string> = {
  symbol_cluster: "Related symbols",
  drift_detection: "Change detection",
};

function PatternRow({ pattern, onUpdate }: { pattern: CrossRunPattern; onUpdate: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [techDetailsOpen, setTechDetailsOpen] = useState(false);
  const [editName, setEditName] = useState(pattern.suggestedCanonName || "");
  const { toast } = useToast();

  const updateMutation = useMutation({
    mutationFn: (updates: PatternUpdatePayload) =>
      apiRequest("PATCH", `/api/admin/cross-run-patterns/${pattern.id}`, updates),
    onSuccess: () => {
      onUpdate();
      toast({ title: "Pattern updated" });
    },
    onError: (err: Error) => toast({ title: "Update failed", description: err.message, variant: "destructive" }),
  });

  const statusInfo = STATUS_LABELS[pattern.canonizationStatus] || { label: pattern.canonizationStatus, tooltip: "", color: "text-zinc-400 border-zinc-500/30 bg-zinc-500/10" };
  const driftList = Array.isArray(pattern.driftWarnings) ? pattern.driftWarnings : [];

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className="border border-white/5 rounded-lg overflow-hidden" data-testid={`card-pattern-${pattern.id}`}>
        <CollapsibleTrigger className="w-full">
          <div className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors">
            {expanded ? <ChevronDown className="w-3.5 h-3.5 text-white/55 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-white/55 shrink-0" />}
            <div className="flex-1 flex items-center gap-3 min-w-0">
              <Badge variant="outline" className={`text-xs font-mono font-bold ${statusInfo.color} shrink-0`} data-testid={`badge-status-${pattern.id}`} title={statusInfo.tooltip}>
                {statusInfo.label}
              </Badge>
              <span className="text-xs font-mono text-white/65 shrink-0">{TYPE_LABELS[pattern.patternType] || pattern.patternType}</span>
              {pattern.suggestedCanonName && (
                <span className="text-xs font-mono text-amber-400/80 font-bold truncate" data-testid={`text-canon-name-${pattern.id}`}>
                  "{pattern.suggestedCanonName}"
                </span>
              )}
              <span className="text-xs font-mono text-white/55 ml-auto shrink-0" data-testid={`text-occurrences-${pattern.id}`}>
                {pattern.occurrenceCount} run{pattern.occurrenceCount !== 1 ? "s" : ""}
              </span>
              <span className="text-xs font-mono text-white/55 shrink-0" title="How confident the system is in this pattern">
                {pattern.confidenceScore}% confidence
              </span>
              {driftList.length > 0 && (
                <AlertTriangle className="w-3.5 h-3.5 text-orange-400/70 shrink-0" />
              )}
            </div>
          </div>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Linked Symbols</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.linkedSymbols.slice(0, 20).map((s, i) => (
                    <Badge key={i} variant="outline" className="text-xs font-mono border-white/10 text-white/65">{s}</Badge>
                  ))}
                  {pattern.linkedSymbols.length === 0 && <span className="text-xs text-white/50 italic">none</span>}
                </div>
              </div>
              <div>
                <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Matched Sessions</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.matchedRunIds.map((id) => (
                    <Link key={id} href={`/sessions/${id}`}>
                      <Badge variant="outline" className="text-xs font-mono border-white/10 text-blue-400/60 hover:text-blue-400 cursor-pointer" data-testid={`link-session-${id}`}>
                        Run #{id}
                      </Badge>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            {pattern.linkedPhases.length > 0 && (
              <div>
                <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Linked Phases</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.linkedPhases.map((p, i) => (
                    <Badge key={i} variant="outline" className="text-xs font-mono border-white/10 text-white/55">{p}</Badge>
                  ))}
                </div>
              </div>
            )}

            {(pattern.linkedToneCodes.length > 0 || pattern.linkedClssRange || pattern.linkedCompositionalHash || (pattern.linkedEmotionalGeometry && pattern.linkedEmotionalGeometry.length > 0)) && (
              <Collapsible open={techDetailsOpen} onOpenChange={setTechDetailsOpen}>
                <CollapsibleTrigger className="flex items-center gap-1.5 text-xs font-mono text-white/40 hover:text-white/55 transition-colors">
                  {techDetailsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  Technical Details
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="mt-2 space-y-2 pl-4 border-l border-white/5">
                    {pattern.linkedToneCodes.length > 0 && (
                      <div>
                        <span className="text-xs text-white/40">Style settings: </span>
                        <span className="text-xs text-white/55">{pattern.linkedToneCodes.join(", ")}</span>
                      </div>
                    )}
                    {pattern.linkedClssRange && (
                      <div>
                        <span className="text-xs text-white/40">Quality range: </span>
                        <span className="text-xs text-white/55">min {pattern.linkedClssRange.min}, max {pattern.linkedClssRange.max}, avg {pattern.linkedClssRange.avg}</span>
                      </div>
                    )}
                    {pattern.linkedCompositionalHash && (
                      <div>
                        <span className="text-xs text-white/40">Pattern fingerprint: </span>
                        <span className="text-xs text-white/55 font-mono">{pattern.linkedCompositionalHash}</span>
                      </div>
                    )}
                    {pattern.linkedEmotionalGeometry && pattern.linkedEmotionalGeometry.length > 0 && (
                      <div>
                        <span className="text-xs text-white/40">Emotional dimensions: </span>
                        <span className="text-xs text-white/55">{pattern.linkedEmotionalGeometry.length} mapping{pattern.linkedEmotionalGeometry.length !== 1 ? "s" : ""}</span>
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}

            {driftList.length > 0 && (
              <div>
                <span className="text-xs font-mono text-orange-400/60 uppercase tracking-widest flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Changes Between Sessions
                </span>
                <p className="text-xs text-white/40 mt-0.5 mb-1">This pattern changed between sessions — here's what shifted</p>
                <div className="space-y-1 mt-1">
                  {driftList.map((d: DriftWarningEntry, i: number) => (
                    <div key={i} className="text-xs font-mono text-orange-300/50 bg-orange-500/5 border border-orange-500/10 rounded px-2 py-1" data-testid={`text-drift-warning-${pattern.id}-${i}`}>
                      Session {d.sessionA} vs {d.sessionB}: {d.dimension} changed from "{d.valueA}" to "{d.valueB}"
                      {d.likelyCause && <span className="block text-white/55 mt-0.5">Likely reason: {d.likelyCause}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2 border-t border-white/5">
              <Input
                placeholder="Give this pattern a name..."
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="h-7 text-xs font-mono bg-black/30 border-white/10 max-w-[200px]"
                data-testid={`input-canon-name-${pattern.id}`}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs font-mono border-white/10 text-white/55 hover:text-white/70"
                onClick={() => updateMutation.mutate({ suggestedCanonName: editName })}
                disabled={updateMutation.isPending}
                data-testid={`button-save-name-${pattern.id}`}
              >
                Name
              </Button>
              {pattern.canonizationStatus !== "canon_grade_motif" && pattern.canonizationStatus !== "deprecated_pattern" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs font-mono border-emerald-500/20 text-emerald-400/60 hover:text-emerald-400"
                  onClick={() => updateMutation.mutate({ canonizationStatus: "canon_grade_motif" })}
                  disabled={updateMutation.isPending}
                  data-testid={`button-approve-${pattern.id}`}
                >
                  <CheckCircle2 className="w-3 h-3 mr-1" /> Approve
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs font-mono border-red-500/20 text-red-400/60 hover:text-red-400"
                onClick={() => updateMutation.mutate({ canonizationStatus: "deprecated_pattern" })}
                disabled={updateMutation.isPending || pattern.canonizationStatus === "deprecated_pattern"}
                data-testid={`button-deprecate-${pattern.id}`}
              >
                <XCircle className="w-3 h-3 mr-1" /> Deprecate
              </Button>
            </div>

            {pattern.notes && (
              <div className="text-xs font-mono text-white/55 italic">{pattern.notes}</div>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export default function CrossRunRegistry() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const queryParams = new URLSearchParams();
  if (statusFilter !== "all") queryParams.set("status", statusFilter);
  if (typeFilter !== "all") queryParams.set("type", typeFilter);
  const qs = queryParams.toString();

  const { data: patterns, isLoading } = useQuery<CrossRunPattern[]>({
    queryKey: ["/api/admin/cross-run-patterns", qs],
    queryFn: () => adminFetch(`/api/admin/cross-run-patterns${qs ? `?${qs}` : ""}`).then(r => r.json()),
  });

  const { data: summary } = useQuery<{ candidates: number; recurring: number; canonGrade: number; driftWarnings: number }>({
    queryKey: ["/api/admin/cross-run-patterns/summary"],
    queryFn: () => adminFetch("/api/admin/cross-run-patterns/summary").then(r => r.json()),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/cross-run-patterns"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/cross-run-patterns/summary"] });
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <WolfPageHeader
        title="Patterns Across Users"
        subtitle="Patterns that keep appearing across multiple runs — track which ones are stable and which are drifting"
        icon={GitMerge}
      />
      <SectionHelper text="Recurring patterns and symbols that appear across multiple runs, helping you identify common themes and track which ones are stable." />

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="view-registry-summary">
          <Card className="glass-panel border-blue-500/10">
            <CardContent className="p-4">
              <div className="text-xs font-mono text-blue-400/50 uppercase tracking-widest">Possible</div>
              <div className="text-2xl font-bold font-mono text-blue-400/80 mt-1" data-testid="text-count-candidates">{summary.candidates}</div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-amber-500/10">
            <CardContent className="p-4">
              <div className="text-xs font-mono text-amber-400/50 uppercase tracking-widest">Keeps Showing Up</div>
              <div className="text-2xl font-bold font-mono text-amber-400/80 mt-1" data-testid="text-count-recurring">{summary.recurring}</div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-emerald-500/10">
            <CardContent className="p-4">
              <div className="text-xs font-mono text-emerald-400/50 uppercase tracking-widest">Confirmed</div>
              <div className="text-2xl font-bold font-mono text-emerald-400/80 mt-1" data-testid="text-count-canon">{summary.canonGrade}</div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-orange-500/10">
            <CardContent className="p-4">
              <div className="text-xs font-mono text-orange-400/50 uppercase tracking-widest">Changed</div>
              <div className="text-2xl font-bold font-mono text-orange-400/80 mt-1" data-testid="text-count-drift">{summary.driftWarnings}</div>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="flex items-center gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[180px] h-8 text-xs font-mono bg-black/30 border-white/10" data-testid="select-status-filter">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="candidate_pattern">Possible pattern</SelectItem>
            <SelectItem value="recurring_pattern">Keeps showing up</SelectItem>
            <SelectItem value="canon_grade_motif">Confirmed pattern</SelectItem>
            <SelectItem value="unstable_pattern">Unstable</SelectItem>
            <SelectItem value="deprecated_pattern">No longer relevant</SelectItem>
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-[180px] h-8 text-xs font-mono bg-black/30 border-white/10" data-testid="select-type-filter">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="symbol_cluster">Related symbols</SelectItem>
            <SelectItem value="drift_detection">Change detection</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs font-mono text-white/50 ml-auto">
          {patterns?.length ?? 0} pattern{(patterns?.length ?? 0) !== 1 ? "s" : ""}
        </span>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-white/55" />
          <span className="text-sm font-mono text-white/55">Loading patterns...</span>
        </div>
      ) : !patterns?.length ? (
        <Card className="glass-panel border-white/5">
          <CardContent className="py-12 flex flex-col items-center gap-3 text-center">
            <Layers className="w-8 h-8 text-white/55" />
            <p className="text-sm font-mono text-white/55">No cross-run patterns detected yet.</p>
            <p className="text-xs font-mono text-white/55">Patterns emerge automatically after multiple completed runs.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {patterns.map(p => (
            <PatternRow key={p.id} pattern={p} onUpdate={invalidate} />
          ))}
        </div>
      )}
    </div>
  );
}
