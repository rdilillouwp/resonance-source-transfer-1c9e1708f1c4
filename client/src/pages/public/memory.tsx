import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  Brain, ArrowLeft, Trash2, ToggleLeft, ToggleRight, AlertCircle,
  Loader2, Shield, Zap, Eye, Activity,
} from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { CodexPageHeader } from "@/components/codex/CodexSessionHeader";

const GOLD = "rgba(207,164,92,";

interface MemoryEntryData {
  id: number;
  category: string;
  content: any;
  sourceSessionId: number | null;
  impactScore: number;
  active: boolean;
  createdAt: string;
}

interface MemoryProfileData {
  patternsDetected: any[];
  recurringErrors: any[];
  reasoningPreferences: any[];
  pastCorrections: any[];
  projectContinuityMarkers: any[];
  updatedAt: string;
}

interface MemoryData {
  isMember: boolean;
  memoryEnabled: boolean;
  entries: MemoryEntryData[];
  profile: MemoryProfileData | null;
}

const categoryConfig: Record<string, { label: string; color: string; icon: typeof Brain }> = {
  pattern_detected: { label: "Pattern", color: "rgba(147,51,234,0.7)", icon: Zap },
  symbol_extraction: { label: "Symbol", color: `${GOLD}0.75)`, icon: Eye },
  error_correction: { label: "Error Fix", color: "rgba(255,191,0,0.7)", icon: AlertCircle },
  reasoning_preference: { label: "Signal", color: "rgba(34,197,94,0.7)", icon: Activity },
  continuity_marker: { label: "Continuity", color: "rgba(99,102,241,0.7)", icon: Shield },
};

export default function MemoryPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [filter, setFilter] = useState<string>("all");

  const { data, isLoading } = useQuery<MemoryData>({
    queryKey: ["/api/public/memory"],
    queryFn: async () => {
      const res = await fetch("/api/public/memory", { credentials: "include" });
      if (!res.ok) return { isMember: false, memoryEnabled: false, entries: [], profile: null };
      return res.json();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      await apiRequest("POST", "/api/public/memory/toggle", { enabled });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/public/memory"] });
    },
    onError: () => {
      toast({ title: "Error", description: "Could not save memory entry. Please try again.", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/public/memory/entries/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/public/memory"] });
      toast({ title: "Deleted", description: "Memory entry removed" });
    },
    onError: () => {
      toast({ title: "Error", description: "Could not delete entry. Please try again.", variant: "destructive" });
    },
  });

  const wipeAllMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/public/memory/all");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/public/memory"] });
      toast({ title: "Memory wiped", description: "All memory entries deleted" });
    },
    onError: () => {
      toast({ title: "Error", description: "Could not wipe memory. Please try again.", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: `${GOLD}0.55)` }} />
      </div>
    );
  }

  if (!data?.isMember) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "#040609" }}>
        <div className="text-center max-w-md" data-testid="memory-not-member">
          <Brain className="w-12 h-12 mx-auto mb-4" style={{ color: `${GOLD}0.30)` }} />
          <h2 className="font-orbitron text-lg tracking-wider mb-2" style={{ color: "rgba(229,233,240,0.80)" }}>Memory Not Available</h2>
          <p className="text-sm font-mono mb-4" style={{ color: "rgba(229,233,240,0.40)" }}>
            Persistent memory is available for active members. Subscribe to unlock cross-run intelligence.
          </p>
          <button
            className="flex items-center justify-center gap-2 mx-auto px-6 py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all hover:opacity-80"
            style={{ background: `${GOLD}0.10)`, border: `1px solid ${GOLD}0.30)`, color: `${GOLD}0.82)` }}
            onClick={() => setLocation("/profile")}
            data-testid="button-back-profile"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Profile
          </button>
        </div>
      </div>
    );
  }

  const entries = data.entries;
  const filtered = filter === "all" ? entries : entries.filter(e => e.category === filter);
  const categories = [...new Set(entries.map(e => e.category))];
  const avgImpact = entries.length > 0 ? entries.reduce((s, e) => s + e.impactScore, 0) / entries.length : 0;

  return (
    <div className="min-h-screen px-4 py-8" style={{ color: "rgba(229,233,240,0.85)" }}>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            onClick={() => setLocation("/profile")}
            className="flex items-center gap-2 text-sm font-mono transition-colors hover:opacity-80"
            style={{ color: `${GOLD}0.60)` }}
            data-testid="link-back-profile"
          >
            <ArrowLeft className="w-4 h-4" /> Profile
          </button>
        </div>

        <CodexPageHeader
          icon={<Brain className="w-4 h-4" style={{ color: `${GOLD}0.70)` }} />}
          title="My Memory"
          subtitle="Cross-run intelligence and pattern recognition"
        />

        <div
          className="flex items-center justify-between rounded-sm px-4 py-3"
          style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}
          data-testid="memory-toggle-section"
        >
          <div>
            <span className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }}>Memory</span>
            <span className="text-xs ml-2 font-mono" style={{ color: data.memoryEnabled ? `${GOLD}0.70)` : "rgba(255,255,255,0.30)" }}>
              {data.memoryEnabled ? "Active" : "Disabled"}
            </span>
          </div>
          <button
            onClick={() => toggleMutation.mutate(!data.memoryEnabled)}
            disabled={toggleMutation.isPending}
            className="transition-colors"
            data-testid="button-toggle-memory"
          >
            {data.memoryEnabled
              ? <ToggleRight className="w-8 h-8" style={{ color: `${GOLD}0.80)` }} />
              : <ToggleLeft className="w-8 h-8" style={{ color: "rgba(255,255,255,0.25)" }} />
            }
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Total Entries", value: entries.length },
            { label: "Active", value: entries.filter(e => e.active).length },
            { label: "Avg Impact", value: `${(avgImpact * 100).toFixed(0)}%` },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="rounded-sm px-4 py-3 text-center"
              style={{ background: `${GOLD}0.03)`, border: `1px solid ${GOLD}0.10)` }}
              data-testid={`stat-${label.toLowerCase().replace(/\s/g, "-")}`}
            >
              <div className="font-orbitron text-lg font-bold" style={{ color: `${GOLD}0.85)` }}>{value}</div>
              <div className="text-[10px] font-mono uppercase tracking-wider mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>{label}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setFilter("all")}
            className="text-[11px] font-mono px-3 py-1.5 rounded-sm transition-colors"
            style={{
              background: filter === "all" ? `${GOLD}0.14)` : "rgba(255,255,255,0.03)",
              color: filter === "all" ? `${GOLD}0.90)` : "rgba(255,255,255,0.40)",
              border: `1px solid ${filter === "all" ? GOLD + "0.30)" : "rgba(255,255,255,0.06)"}`,
            }}
            data-testid="filter-all"
          >
            All ({entries.length})
          </button>
          {categories.map(cat => {
            const cfg = categoryConfig[cat] || { label: cat, color: `${GOLD}0.65)` };
            const count = entries.filter(e => e.category === cat).length;
            return (
              <button
                key={cat}
                onClick={() => setFilter(cat)}
                className="text-[11px] font-mono px-3 py-1.5 rounded-sm transition-colors"
                style={{
                  background: filter === cat ? `${GOLD}0.10)` : "rgba(255,255,255,0.03)",
                  color: filter === cat ? cfg.color : "rgba(255,255,255,0.40)",
                  border: `1px solid ${filter === cat ? GOLD + "0.22)" : "rgba(255,255,255,0.06)"}`,
                }}
                data-testid={`filter-${cat}`}
              >
                {cfg.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="space-y-2" data-testid="memory-entries-full-list">
          {filtered.length === 0 && (
            <div className="text-center py-12" data-testid="memory-empty">
              <Brain className="w-10 h-10 mx-auto mb-3" style={{ color: `${GOLD}0.18)` }} />
              <p className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                No memory entries yet. As you run analyses, RESONANCE remembers key context so future results are more relevant and personalized.
              </p>
            </div>
          )}
          {filtered.map(entry => {
            const cfg = categoryConfig[entry.category] || { label: entry.category, color: `${GOLD}0.65)`, icon: Brain };
            const Icon = cfg.icon;
            const contentPreview = typeof entry.content === "object"
              ? (entry.content.summary || entry.content.patternId || entry.content.lens || entry.content.phaseId || entry.content.signalType || JSON.stringify(entry.content).slice(0, 120))
              : String(entry.content).slice(0, 120);

            return (
              <div
                key={entry.id}
                className="flex items-start gap-3 rounded-sm px-4 py-3"
                style={{
                  background: `${GOLD}0.015)`,
                  border: `1px solid ${GOLD}0.08)`,
                  opacity: entry.active ? 1 : 0.5,
                }}
                data-testid={`memory-item-${entry.id}`}
              >
                <Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: cfg.color }} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider font-bold" style={{ color: cfg.color }}>{cfg.label}</span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.22)" }}>
                      Impact: {(entry.impactScore * 100).toFixed(0)}%
                    </span>
                    {entry.sourceSessionId && (
                      <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.22)" }}>
                        Session #{entry.sourceSessionId}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>{contentPreview}</div>
                  <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.18)" }}>
                    {new Date(entry.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <button
                  onClick={() => deleteMutation.mutate(entry.id)}
                  disabled={deleteMutation.isPending}
                  className="shrink-0 p-1.5 rounded-sm hover:bg-red-500/10 transition-colors"
                  data-testid={`button-delete-entry-${entry.id}`}
                >
                  <Trash2 className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.45)" }} />
                </button>
              </div>
            );
          })}
        </div>

        {entries.length > 0 && (
          <div className="flex justify-end pt-4" style={{ borderTop: `1px solid ${GOLD}0.08)` }}>
            <button
              className="flex items-center gap-1.5 px-4 py-2 rounded-sm font-mono text-[11px] tracking-[0.1em] uppercase transition-all hover:opacity-80"
              style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.22)", color: "rgba(239,68,68,0.80)" }}
              onClick={() => {
                if (confirm("Delete all memory entries? This cannot be undone.")) {
                  wipeAllMutation.mutate();
                }
              }}
              disabled={wipeAllMutation.isPending}
              data-testid="button-wipe-all-memory"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {wipeAllMutation.isPending ? "Wiping..." : "Wipe All Memory"}
            </button>
          </div>
        )}
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
