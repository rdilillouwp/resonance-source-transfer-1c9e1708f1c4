import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Brain, Trash2, ShieldCheck, AlertTriangle, TrendingUp, RotateCcw, Zap } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface MemoryEntry {
  id: number;
  userSessionId: number;
  patternType: string;
  description: string;
  triggeringConditions: string | null;
  resolution: string | null;
  confidenceScore: number;
  recurrenceCount: number;
  impactWeight: number;
  decayScore: number;
  sourceSessionId: number | null;
  createdAt: string;
  updatedAt: string;
}

interface MemoryStatus {
  isMember: boolean;
  memoryEnabled: boolean;
  entryCount: number;
}

const PATTERN_TYPE_CONFIG: Record<string, { label: string; color: string; icon: typeof Brain }> = {
  correction: { label: "Correction", color: "bg-blue-500/20 text-blue-400 border-blue-500/30", icon: RotateCcw },
  error: { label: "Error", color: "bg-red-500/20 text-red-400 border-red-500/30", icon: AlertTriangle },
  stable_path: { label: "Stable Path", color: "bg-green-500/20 text-green-400 border-green-500/30", icon: ShieldCheck },
  behavioral_signal: { label: "Behavioral", color: "bg-purple-500/20 text-purple-400 border-purple-500/30", icon: Zap },
  recurring_structure: { label: "Recurring", color: "bg-amber-500/20 text-amber-400 border-amber-500/30", icon: TrendingUp },
  near_failure: { label: "Near Failure", color: "bg-orange-500/20 text-orange-400 border-orange-500/30", icon: AlertTriangle },
};

export function AdaptiveMemoryPanel() {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);

  const statusQuery = useQuery<MemoryStatus>({
    queryKey: ["/api/memory/status"],
  });

  const entriesQuery = useQuery<MemoryEntry[]>({
    queryKey: ["/api/memory/entries"],
    enabled: expanded && statusQuery.data?.isMember === true,
  });

  const deleteMutation = useMutation({
    mutationFn: async (entryId: number) => {
      await apiRequest("DELETE", `/api/memory/entries/${entryId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/memory/entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/memory/status"] });
      toast({ title: "Memory entry deleted" });
    },
    onError: () => {
      toast({ title: "Failed to delete entry", variant: "destructive" });
    },
  });

  if (statusQuery.isLoading) {
    return <Skeleton className="h-16 w-full" />;
  }

  const status = statusQuery.data;
  if (!status?.isMember) return null;

  return (
    <Card className="border-[rgba(207,164,92,0.15)] bg-[rgba(0,10,20,0.5)]" data-testid="adaptive-memory-panel">
      <CardHeader
        className="cursor-pointer py-3 px-4"
        onClick={() => setExpanded(!expanded)}
        data-testid="memory-panel-toggle"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-[rgba(207,164,92,0.8)]" />
            <CardTitle className="text-sm font-medium text-[rgba(207,164,92,0.9)]">
              Adaptive Memory
            </CardTitle>
            <Badge variant="outline" className="text-xs border-[rgba(207,164,92,0.2)] text-[rgba(207,164,92,0.7)]" data-testid="memory-entry-count">
              {status.entryCount} entries
            </Badge>
          </div>
          <span className="text-xs text-gray-500">{expanded ? "▲" : "▼"}</span>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="pt-0 px-4 pb-4 space-y-2">
          {entriesQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : entriesQuery.data && entriesQuery.data.length > 0 ? (
            entriesQuery.data.map((entry) => {
              const config = PATTERN_TYPE_CONFIG[entry.patternType] || PATTERN_TYPE_CONFIG.correction;
              const Icon = config.icon;
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-3 p-3 rounded-lg bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]"
                  data-testid={`memory-entry-${entry.id}`}
                >
                  <Icon className="w-4 h-4 mt-0.5 flex-shrink-0 opacity-60" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${config.color}`}>
                        {config.label}
                      </Badge>
                      <span className="text-[10px] text-gray-500">
                        conf: {(entry.confidenceScore * 100).toFixed(0)}% · recur: {entry.recurrenceCount} · impact: {(entry.impactWeight * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="text-xs text-gray-300 leading-relaxed line-clamp-2">{entry.description}</p>
                    {entry.triggeringConditions && (
                      <p className="text-[10px] text-gray-500 mt-1">Trigger: {entry.triggeringConditions}</p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 text-gray-500 hover:text-red-400"
                    onClick={() => deleteMutation.mutate(entry.id)}
                    disabled={deleteMutation.isPending}
                    data-testid={`delete-memory-${entry.id}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              );
            })
          ) : (
            <p className="text-xs text-gray-500 text-center py-4">
              No memory entries yet. Entries are created after validated runs.
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
