import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { GitMerge, ChevronDown, ChevronRight, AlertTriangle, Sparkles, Award, RefreshCw, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";

interface PatternEntry {
  id: number;
  patternId: string;
  patternType: string;
  canonizationStatus: string;
  occurrenceCount: number;
  confidenceScore: number;
  linkedSymbols: string[];
  suggestedCanonName: string | null;
  driftWarnings: DriftEntry[] | null;
  matchedRunIds: number[];
}

interface DriftEntry {
  sessionA: number;
  sessionB: number;
  dimension: string;
  valueA: string;
  valueB: string;
  likelyCause: string;
}

type CrossRunNotes = {
  sessionId: number;
  matchedPatterns: PatternEntry[];
  emergingPatterns: PatternEntry[];
  recurringMotifs: PatternEntry[];
  canonizationRecommendations: PatternEntry[];
  driftWarnings: PatternEntry[];
};

const STATUS_COLORS: Record<string, string> = {
  candidate_pattern: "text-blue-400 border-blue-500/30 bg-blue-500/10",
  recurring_pattern: "text-amber-400 border-amber-500/30 bg-amber-500/10",
  canon_grade_motif: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  unstable_pattern: "text-orange-400 border-orange-500/30 bg-orange-500/10",
  deprecated_pattern: "text-zinc-400 border-zinc-500/30 bg-zinc-500/10",
};

export function CrossRunPatternNotes({ sessionId, sessionStatus }: { sessionId: number; sessionStatus: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const { toast } = useToast();

  const { data: notes, isLoading } = useQuery<CrossRunNotes>({
    queryKey: ["/api/admin/sessions", sessionId, "cross-run-notes"],
    queryFn: () => adminFetch(`/api/admin/sessions/${sessionId}/cross-run-notes`).then(r => r.json()),
    enabled: sessionStatus === "completed",
    retry: 1,
    staleTime: 60000,
  });

  const scanMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/admin/sessions/${sessionId}/run-pattern-scan`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions", sessionId, "cross-run-notes"] });
      toast({ title: "Pattern scan complete" });
    },
    onError: (err: Error) => toast({ title: "Scan failed", description: err.message, variant: "destructive" }),
  });

  if (sessionStatus !== "completed") return null;

  const hasContent = notes && (
    notes.matchedPatterns.length > 0 ||
    notes.driftWarnings.length > 0
  );

  return (
    <Collapsible open={!collapsed} onOpenChange={() => setCollapsed(prev => !prev)}>
      <Card
        className="overflow-hidden border border-violet-500/20"
        style={{ background: "linear-gradient(135deg, rgba(10,10,10,0.95) 0%, rgba(16,10,20,0.95) 100%)" }}
        data-testid="card-cross-run-notes"
      >
        <CollapsibleTrigger className="w-full">
          <div className="flex items-center justify-between px-5 py-3 border-b border-violet-500/15">
            <div className="flex items-center gap-3">
              <GitMerge className="w-4 h-4 text-violet-400/80" />
              <span className="text-xs font-mono font-bold uppercase tracking-widest text-violet-400/80">Cross-Run Pattern Notes</span>
              {notes && notes.matchedPatterns.length > 0 && (
                <Badge variant="outline" className="h-5 px-2 text-[9px] font-mono font-bold border text-violet-400 border-violet-500/30 bg-violet-500/10">
                  {notes.matchedPatterns.length} pattern{notes.matchedPatterns.length !== 1 ? "s" : ""}
                </Badge>
              )}
              {notes && notes.driftWarnings.length > 0 && (
                <Badge variant="outline" className="h-5 px-2 text-[9px] font-mono font-bold border text-orange-400 border-orange-500/30 bg-orange-500/10">
                  {notes.driftWarnings.length} drift
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[9px] font-mono text-violet-400/40 hover:text-violet-400/80"
                onClick={(e) => { e.stopPropagation(); scanMutation.mutate(); }}
                disabled={scanMutation.isPending}
                data-testid="button-run-pattern-scan"
              >
                {scanMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              </Button>
              {collapsed ? <ChevronRight className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
            </div>
          </div>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="p-5">
            {isLoading ? (
              <div className="flex items-center justify-center py-6 gap-3">
                <Loader2 className="w-4 h-4 animate-spin text-violet-400/40" />
                <span className="text-xs font-mono text-white/30">Loading cross-run analysis...</span>
              </div>
            ) : !hasContent ? (
              <div className="flex flex-col items-center py-6 gap-2">
                <GitMerge className="w-5 h-5 text-white/10" />
                <p className="text-xs font-mono text-white/25">No cross-run patterns detected for this session yet.</p>
                <p className="text-[10px] font-mono text-white/15">Patterns emerge after multiple completed runs with overlapping symbols.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {notes!.canonizationRecommendations.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Award className="w-3 h-3 text-emerald-400/60" />
                      <span className="text-[10px] font-mono text-emerald-400/60 uppercase tracking-wider">Canon-Grade Motifs</span>
                    </div>
                    {notes!.canonizationRecommendations.map((p: PatternEntry) => (
                      <div key={p.id} className="flex items-center gap-2 text-xs font-mono text-emerald-300/60 bg-emerald-500/5 border border-emerald-500/10 rounded px-3 py-2 mb-1" data-testid={`text-canon-rec-${p.id}`}>
                        <Award className="w-3 h-3 shrink-0" />
                        <span className="font-bold">{p.suggestedCanonName || "Unnamed"}</span>
                        <span className="text-white/30">·</span>
                        <span className="text-white/40">{p.occurrenceCount} runs, {p.confidenceScore}% confidence</span>
                        <Link href="/intelligence#cross-run" className="ml-auto text-[9px] text-emerald-400/40 hover:text-emerald-400/80">
                          View in registry
                        </Link>
                      </div>
                    ))}
                  </div>
                )}

                {notes!.recurringMotifs.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles className="w-3 h-3 text-amber-400/60" />
                      <span className="text-[10px] font-mono text-amber-400/60 uppercase tracking-wider">Recurring Patterns</span>
                    </div>
                    {notes!.recurringMotifs.map((p: PatternEntry) => (
                      <div key={p.id} className="text-xs font-mono text-amber-300/50 bg-amber-500/5 border border-amber-500/10 rounded px-3 py-2 mb-1" data-testid={`text-recurring-${p.id}`}>
                        {p.linkedSymbols.slice(0, 5).join(", ")} — {p.occurrenceCount} runs, {p.confidenceScore}% conf
                      </div>
                    ))}
                  </div>
                )}

                {notes!.emergingPatterns.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles className="w-3 h-3 text-blue-400/60" />
                      <span className="text-[10px] font-mono text-blue-400/60 uppercase tracking-wider">Emerging Candidates</span>
                    </div>
                    {notes!.emergingPatterns.map((p: PatternEntry) => (
                      <div key={p.id} className="text-xs font-mono text-blue-300/40 bg-blue-500/5 border border-blue-500/10 rounded px-3 py-2 mb-1" data-testid={`text-emerging-${p.id}`}>
                        {p.linkedSymbols.slice(0, 5).join(", ")} — {p.occurrenceCount} runs
                      </div>
                    ))}
                  </div>
                )}

                {notes!.driftWarnings.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="w-3 h-3 text-orange-400/60" />
                      <span className="text-[10px] font-mono text-orange-400/60 uppercase tracking-wider">Drift Warnings</span>
                    </div>
                    {notes!.driftWarnings.map((p: PatternEntry, i: number) => {
                      const drifts: DriftEntry[] = Array.isArray(p.driftWarnings) ? p.driftWarnings : [];
                      return drifts.map((d: DriftEntry, di: number) => (
                        <div key={`${i}-${di}`} className="text-[10px] font-mono text-orange-300/50 bg-orange-500/5 border border-orange-500/10 rounded px-3 py-2 mb-1" data-testid={`text-drift-${i}-${di}`}>
                          Session {d.sessionA} vs {d.sessionB}: {d.dimension} divergence — {d.likelyCause}
                        </div>
                      ));
                    })}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}
