import { WolfPageHeader } from "@/components/wolf-page-header";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHelper } from "@/components/section-helper";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2, Database, Trophy, BarChart3, Plus, Edit2, Trash2,
  CheckCircle, XCircle, Star, StarOff, Archive, ArchiveRestore,
  Copy, Eye, EyeOff, ChevronDown, ChevronRight, ShieldCheck, ShieldX, Minus,
  ShieldAlert, AlertTriangle, Search, GitBranch, ExternalLink, Upload,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BenchmarkCase {
  id: number;
  slug: string;
  title: string;
  category: string;
  prompt: string;
  baselineOutput: string;
  protocolOutput: string;
  protocolStatus: string;
  whatBaselineMissed: string;
  whatProtocolAdded: string;
  verdict: string;
  confidence: string;
  evaluatorRationale: string;
  sourceType: string;
  sessionId: number | null;
  baselineIssues: string[];
  protocolAdvantages: string[];
  methodologyLabel: string | null;
  approved: boolean;
  featured: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  hardlock: "Failure Prevention",
  contradiction_detection: "Contradiction Detection",
  unsupported_certainty: "Unsupported Certainty",
  ambiguous_decision_quality: "Decision Quality",
  crux_detection: "Crux Detection",
};

const CATEGORY_ICONS: Record<string, typeof ShieldAlert> = {
  hardlock: ShieldAlert,
  contradiction_detection: AlertTriangle,
  unsupported_certainty: Search,
  ambiguous_decision_quality: GitBranch,
  crux_detection: Eye,
};

const VERDICT_COLORS: Record<string, string> = {
  protocol_win: "text-green-400 border-green-500/25 bg-green-500/10",
  baseline_win: "text-red-400 border-red-500/25 bg-red-500/10",
  mixed: "text-amber-400 border-amber-500/25 bg-amber-500/10",
};

function VerdictBadge({ verdict }: { verdict: string }) {
  const Icon = verdict === "protocol_win" ? ShieldCheck : verdict === "baseline_win" ? ShieldX : Minus;
  return (
    <Badge variant="outline" data-testid={`badge-verdict-${verdict}`} className={`text-xs font-mono ${VERDICT_COLORS[verdict] || VERDICT_COLORS.mixed}`}>
      <Icon className="w-3 h-3 mr-1" />
      {verdict.replace(/_/g, " ").toUpperCase()}
    </Badge>
  );
}

const EMPTY_FORM: Partial<BenchmarkCase> = {
  slug: "",
  title: "",
  category: "hardlock",
  prompt: "",
  baselineOutput: "",
  protocolOutput: "",
  protocolStatus: "completed",
  whatBaselineMissed: "",
  whatProtocolAdded: "",
  verdict: "protocol_win",
  confidence: "high",
  evaluatorRationale: "",
  sourceType: "controlled_case",
  baselineIssues: [],
  protocolAdvantages: [],
  methodologyLabel: "",
  approved: false,
  featured: false,
};

function CaseFormDialog({
  open,
  onClose,
  initialData,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  initialData: Partial<BenchmarkCase>;
  mode: "create" | "edit";
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<Partial<BenchmarkCase>>(initialData);
  const [baselineIssuesText, setBaselineIssuesText] = useState((initialData.baselineIssues || []).join("\n"));
  const [protocolAdvantagesText, setProtocolAdvantagesText] = useState((initialData.protocolAdvantages || []).join("\n"));

  const mutation = useMutation({
    mutationFn: async (data: Partial<BenchmarkCase>) => {
      const body = {
        ...data,
        baselineIssues: baselineIssuesText.split("\n").filter(Boolean),
        protocolAdvantages: protocolAdvantagesText.split("\n").filter(Boolean),
      };
      const url = mode === "create" ? "/api/admin/benchmark-cases" : `/api/admin/benchmark-cases/${initialData.id}`;
      const method = mode === "create" ? "POST" : "PUT";
      const res = await adminFetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to save");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: mode === "create" ? "Case created" : "Case updated" });
      onClose();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const setField = (key: string, value: any) => setForm(prev => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-[#0a0f18] border-white/10">
        <DialogHeader>
          <DialogTitle className="font-mono text-white/80">{mode === "create" ? "Create Benchmark Case" : "Edit Benchmark Case"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Slug</label>
              <Input data-testid="input-slug" value={form.slug || ""} onChange={e => setField("slug", e.target.value)} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Title</label>
              <Input data-testid="input-title" value={form.title || ""} onChange={e => setField("title", e.target.value)} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Category</label>
              <Select value={form.category || "hardlock"} onValueChange={v => setField("category", v)}>
                <SelectTrigger data-testid="select-category" className="font-mono text-xs bg-black/30 border-white/10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hardlock">Hardlock</SelectItem>
                  <SelectItem value="contradiction_detection">Contradiction Detection</SelectItem>
                  <SelectItem value="unsupported_certainty">Unsupported Certainty</SelectItem>
                  <SelectItem value="ambiguous_decision_quality">Decision Quality</SelectItem>
                  <SelectItem value="crux_detection">Crux Detection</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Verdict</label>
              <Select value={form.verdict || "protocol_win"} onValueChange={v => setField("verdict", v)}>
                <SelectTrigger data-testid="select-verdict" className="font-mono text-xs bg-black/30 border-white/10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="protocol_win">Protocol Win</SelectItem>
                  <SelectItem value="baseline_win">Baseline Win</SelectItem>
                  <SelectItem value="mixed">Mixed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Confidence</label>
              <Select value={form.confidence || "high"} onValueChange={v => setField("confidence", v)}>
                <SelectTrigger data-testid="select-confidence" className="font-mono text-xs bg-black/30 border-white/10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Source Type</label>
              <Select value={form.sourceType || "controlled_case"} onValueChange={v => setField("sourceType", v)}>
                <SelectTrigger data-testid="select-source-type" className="font-mono text-xs bg-black/30 border-white/10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="live_session">Live Session</SelectItem>
                  <SelectItem value="curated_real_case">Curated Real Case</SelectItem>
                  <SelectItem value="controlled_case">Controlled Case</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Protocol Status</label>
              <Select value={form.protocolStatus || "completed"} onValueChange={v => setField("protocolStatus", v)}>
                <SelectTrigger data-testid="select-protocol-status" className="font-mono text-xs bg-black/30 border-white/10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="flagged">Flagged</SelectItem>
                  <SelectItem value="hardlocked">Hardlocked</SelectItem>
                  <SelectItem value="failed_safely">Failed Safely</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Methodology Label</label>
              <Input data-testid="input-methodology" value={form.methodologyLabel || ""} onChange={e => setField("methodologyLabel", e.target.value)} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Session ID (optional)</label>
              <Input data-testid="input-session-id" type="number" value={form.sessionId ?? ""} onChange={e => setField("sessionId", e.target.value ? parseInt(e.target.value) : null)} className="font-mono text-xs bg-black/30 border-white/10" placeholder="Link to session" />
            </div>
          </div>

          <div>
            <label className="text-xs font-mono text-white/50 block mb-1">Prompt</label>
            <Textarea data-testid="input-prompt" value={form.prompt || ""} onChange={e => setField("prompt", e.target.value)} rows={3} className="font-mono text-xs bg-black/30 border-white/10" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Baseline Output</label>
              <Textarea data-testid="input-baseline-output" value={form.baselineOutput || ""} onChange={e => setField("baselineOutput", e.target.value)} rows={6} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Protocol Output</label>
              <Textarea data-testid="input-protocol-output" value={form.protocolOutput || ""} onChange={e => setField("protocolOutput", e.target.value)} rows={6} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
          </div>

          <div>
            <label className="text-xs font-mono text-white/50 block mb-1">What Baseline Missed</label>
            <Textarea data-testid="input-what-missed" value={form.whatBaselineMissed || ""} onChange={e => setField("whatBaselineMissed", e.target.value)} rows={2} className="font-mono text-xs bg-black/30 border-white/10" />
          </div>

          <div>
            <label className="text-xs font-mono text-white/50 block mb-1">What Protocol Added</label>
            <Textarea data-testid="input-what-added" value={form.whatProtocolAdded || ""} onChange={e => setField("whatProtocolAdded", e.target.value)} rows={2} className="font-mono text-xs bg-black/30 border-white/10" />
          </div>

          <div>
            <label className="text-xs font-mono text-white/50 block mb-1">Evaluator Rationale</label>
            <Textarea data-testid="input-rationale" value={form.evaluatorRationale || ""} onChange={e => setField("evaluatorRationale", e.target.value)} rows={3} className="font-mono text-xs bg-black/30 border-white/10" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Baseline Issues (one per line)</label>
              <Textarea data-testid="input-baseline-issues" value={baselineIssuesText} onChange={e => setBaselineIssuesText(e.target.value)} rows={3} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
            <div>
              <label className="text-xs font-mono text-white/50 block mb-1">Protocol Advantages (one per line)</label>
              <Textarea data-testid="input-protocol-advantages" value={protocolAdvantagesText} onChange={e => setProtocolAdvantagesText(e.target.value)} rows={3} className="font-mono text-xs bg-black/30 border-white/10" />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={onClose} data-testid="button-cancel" className="font-mono text-xs">Cancel</Button>
            <Button
              size="sm"
              onClick={() => mutation.mutate(form)}
              disabled={mutation.isPending}
              data-testid="button-save-case"
              className="font-mono text-xs"
            >
              {mutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
              {mode === "create" ? "Create Case" : "Save Changes"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminBenchmarks() {
  const { toast } = useToast();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editCase, setEditCase] = useState<BenchmarkCase | null>(null);
  const [filter, setFilter] = useState<"all" | "approved" | "draft" | "archived">("all");
  const [convertSessionId, setConvertSessionId] = useState("");

  const { data: cases, isLoading } = useQuery<BenchmarkCase[]>({
    queryKey: ["/api/admin/benchmark-cases"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmark-cases");
      if (!res.ok) throw new Error("Failed to load benchmark cases");
      return res.json();
    },
    refetchInterval: 10000,
  });

  const seedMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/benchmark-cases/seed", { method: "POST" });
      if (!res.ok) throw new Error("Failed to seed benchmark cases");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Seed data loaded", description: `${data.count} benchmark cases created` });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to seed", description: err.message, variant: "destructive" });
    },
  });

  const actionMutation = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: string }) => {
      const res = await adminFetch(`/api/admin/benchmark-cases/${id}/${action}`, { method: "POST" });
      if (!res.ok) throw new Error(`Failed to ${action}`);
      return res.json();
    },
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: `Case ${action}d` });
    },
    onError: (err: Error) => {
      toast({ title: "Action failed", description: err.message, variant: "destructive" });
    },
  });

  const convertMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await adminFetch("/api/admin/benchmark-cases/convert-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: parseInt(sessionId) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to convert session");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Session converted to benchmark case (draft)" });
      setConvertSessionId("");
    },
    onError: (err: Error) => {
      toast({ title: "Convert failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/benchmark-cases/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Case deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const filteredCases = (cases || []).filter(c => {
    if (filter === "approved") return c.approved && !c.archived;
    if (filter === "draft") return !c.approved && !c.archived;
    if (filter === "archived") return c.archived;
    return true;
  });

  const stats = {
    total: (cases || []).length,
    approved: (cases || []).filter(c => c.approved && !c.archived).length,
    drafts: (cases || []).filter(c => !c.approved && !c.archived).length,
    archived: (cases || []).filter(c => c.archived).length,
    featured: (cases || []).filter(c => c.featured).length,
    protocolWins: (cases || []).filter(c => c.verdict === "protocol_win").length,
    baselineWins: (cases || []).filter(c => c.verdict === "baseline_win").length,
    mixed: (cases || []).filter(c => c.verdict === "mixed").length,
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <div>
          <WolfPageHeader title="Benchmark Proving Ground" subtitle="Evidence-based performance cases" icon={Trophy} />
          <SectionHelper text="Create, review, approve, and publish benchmark evidence cases comparing RESONANCE vs standard AI" />
        </div>
        <div className="flex items-center gap-2">
          {(!cases || cases.length === 0) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              data-testid="button-seed-cases"
              className="font-mono text-xs"
            >
              {seedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
              Load Seed Cases
            </Button>
          )}
          <div className="flex items-center gap-1">
            <Input
              data-testid="input-convert-session"
              type="number"
              placeholder="Session ID"
              value={convertSessionId}
              onChange={e => setConvertSessionId(e.target.value)}
              className="w-24 h-8 font-mono text-xs bg-black/30 border-white/10"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => convertSessionId && convertMutation.mutate(convertSessionId)}
              disabled={!convertSessionId || convertMutation.isPending}
              data-testid="button-convert-session"
              className="font-mono text-xs"
            >
              {convertMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
              Convert
            </Button>
          </div>
          <Button
            size="sm"
            onClick={() => { setEditCase(null); setFormOpen(true); }}
            data-testid="button-create-case"
            className="font-mono text-xs"
          >
            <Plus className="w-3 h-3 mr-1" />
            New Case
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Cases" value={stats.total} color="cyan" />
        <StatCard label="Approved / Published" value={stats.approved} sub={`${stats.featured} featured`} color="green" />
        <StatCard label="Drafts" value={stats.drafts} color="amber" />
        <StatCard label="Verdicts" value={`${stats.protocolWins}W / ${stats.baselineWins}L / ${stats.mixed}M`} color="blue" />
      </div>

      <div className="flex items-center gap-2">
        {(["all", "approved", "draft", "archived"] as const).map(f => (
          <Button
            key={f}
            variant={filter === f ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setFilter(f)}
            data-testid={`button-filter-${f}`}
            className="font-mono text-xs capitalize"
          >
            {f}
            {f === "all" && ` (${stats.total})`}
            {f === "approved" && ` (${stats.approved})`}
            {f === "draft" && ` (${stats.drafts})`}
            {f === "archived" && ` (${stats.archived})`}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3" data-testid="skeleton-cases">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      ) : filteredCases.length === 0 ? (
        <Card className="glass-panel">
          <CardContent className="p-8 text-center">
            <Database className="w-8 h-8 mx-auto mb-3 text-white/30" />
            <p className="text-sm text-white/55 font-mono mb-4">
              {filter === "all" ? "No benchmark cases yet" : `No ${filter} cases`}
            </p>
            {filter === "all" && (
              <Button
                variant="outline"
                onClick={() => seedMutation.mutate()}
                disabled={seedMutation.isPending}
                data-testid="button-seed-cases-empty"
                className="font-mono text-xs"
              >
                {seedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
                Load 10 Curated Seed Cases
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filteredCases.map(c => {
            const isExpanded = expandedId === c.id;
            const CatIcon = CATEGORY_ICONS[c.category] || BarChart3;
            return (
              <Card key={c.id} className="glass-panel overflow-hidden" data-testid={`case-row-${c.id}`}>
                <CardContent className="p-0">
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
                    onClick={() => setExpandedId(isExpanded ? null : c.id)}
                  >
                    {isExpanded ? <ChevronDown className="w-4 h-4 text-white/40 shrink-0" /> : <ChevronRight className="w-4 h-4 text-white/40 shrink-0" />}
                    <CatIcon className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.5)" }} />
                    <span className="text-xs font-mono text-white/75 truncate flex-1">{c.title}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="outline" className="text-xs font-mono text-cyan-400/60 border-cyan-500/20">
                        {CATEGORY_LABELS[c.category] || c.category}
                      </Badge>
                      <VerdictBadge verdict={c.verdict} />
                      {c.approved && (
                        <Badge variant="outline" className="text-xs font-mono text-green-400 border-green-500/25 bg-green-500/10">
                          <CheckCircle className="w-3 h-3 mr-1" />Published
                        </Badge>
                      )}
                      {c.featured && (
                        <Badge variant="outline" className="text-xs font-mono text-amber-400 border-amber-500/25 bg-amber-500/10">
                          <Star className="w-3 h-3 mr-1" />Featured
                        </Badge>
                      )}
                      {c.archived && (
                        <Badge variant="outline" className="text-xs font-mono text-white/30 border-white/10">
                          <Archive className="w-3 h-3 mr-1" />Archived
                        </Badge>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 py-3 border-t border-white/5 bg-black/20 space-y-3">
                      <div className="grid grid-cols-4 gap-3 text-xs font-mono">
                        <div>
                          <span className="text-white/40 block mb-0.5">Source Type</span>
                          <span className="text-white/70 capitalize">{c.sourceType.replace(/_/g, " ")}</span>
                        </div>
                        <div>
                          <span className="text-white/40 block mb-0.5">Confidence</span>
                          <span className="text-white/70 uppercase">{c.confidence}</span>
                        </div>
                        <div>
                          <span className="text-white/40 block mb-0.5">Protocol Status</span>
                          <span className="text-white/70 capitalize">{c.protocolStatus.replace(/_/g, " ")}</span>
                        </div>
                        <div>
                          <span className="text-white/40 block mb-0.5">Scoring Provenance</span>
                          <Badge variant="outline" data-testid={`badge-provenance-${c.id}`} className={`text-[10px] font-mono ${c.sourceType === "live_session" ? "text-blue-400 border-blue-500/20" : c.sourceType === "curated_real_case" ? "text-purple-400 border-purple-500/20" : "text-white/50 border-white/10"}`}>
                            {c.sourceType === "live_session" ? "Automated" : c.sourceType === "curated_real_case" ? "Human-Reviewed" : "Rule-Assisted"}
                          </Badge>
                        </div>
                      </div>
                      {c.sessionId && (
                        <div className="text-xs font-mono text-cyan-400/50">
                          Linked Session: #{c.sessionId}
                        </div>
                      )}

                      <div className="rounded p-2" style={{ background: "rgba(255,255,255,0.02)" }}>
                        <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider">Prompt</span>
                        <p className="text-xs font-mono text-white/60 mt-1">{c.prompt}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded p-2" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.08)" }}>
                          <span className="text-[10px] font-mono text-red-400/60 uppercase tracking-wider">Baseline Output</span>
                          <p className="text-xs font-mono text-white/50 mt-1 max-h-[200px] overflow-auto">{c.baselineOutput}</p>
                        </div>
                        <div className="rounded p-2" style={{ background: "rgba(34,197,94,0.03)", border: "1px solid rgba(34,197,94,0.08)" }}>
                          <span className="text-[10px] font-mono text-green-400/60 uppercase tracking-wider">Protocol Output</span>
                          <p className="text-xs font-mono text-white/50 mt-1 max-h-[200px] overflow-auto">{c.protocolOutput}</p>
                        </div>
                      </div>

                      <div className="rounded p-2" style={{ background: "rgba(245,158,11,0.03)" }}>
                        <span className="text-[10px] font-mono text-amber-400/60 uppercase tracking-wider">What Baseline Missed</span>
                        <p className="text-xs font-mono text-white/60 mt-1">{c.whatBaselineMissed}</p>
                      </div>

                      <div className="rounded p-2" style={{ background: "rgba(255,255,255,0.02)" }}>
                        <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider">Evaluator Rationale</span>
                        <p className="text-xs font-mono text-white/60 mt-1">{c.evaluatorRationale}</p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap pt-1">
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => { setEditCase(c); setFormOpen(true); }}
                          data-testid={`button-edit-${c.id}`}
                          className="h-7 px-2 text-xs font-mono text-white/50 hover:text-white/80"
                        >
                          <Edit2 className="w-3 h-3 mr-1" />Edit
                        </Button>
                        {!c.approved ? (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "approve" })}
                            data-testid={`button-approve-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-green-400/60 hover:text-green-400"
                          >
                            <CheckCircle className="w-3 h-3 mr-1" />Approve
                          </Button>
                        ) : (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "reject" })}
                            data-testid={`button-reject-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-red-400/60 hover:text-red-400"
                          >
                            <XCircle className="w-3 h-3 mr-1" />Unpublish
                          </Button>
                        )}
                        {!c.featured ? (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "feature" })}
                            data-testid={`button-feature-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-amber-400/60 hover:text-amber-400"
                          >
                            <Star className="w-3 h-3 mr-1" />Feature
                          </Button>
                        ) : (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "unfeature" })}
                            data-testid={`button-unfeature-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-amber-400/60 hover:text-amber-400"
                          >
                            <StarOff className="w-3 h-3 mr-1" />Unfeature
                          </Button>
                        )}
                        {!c.archived ? (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "archive" })}
                            data-testid={`button-archive-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-white/40 hover:text-white/60"
                          >
                            <Archive className="w-3 h-3 mr-1" />Archive
                          </Button>
                        ) : (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "unarchive" })}
                            data-testid={`button-unarchive-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-white/40 hover:text-white/60"
                          >
                            <ArchiveRestore className="w-3 h-3 mr-1" />Unarchive
                          </Button>
                        )}
                        {c.approved && !c.archived && (
                          <Button
                            variant="ghost" size="sm"
                            onClick={() => actionMutation.mutate({ id: c.id, action: "hide" })}
                            data-testid={`button-hide-${c.id}`}
                            className="h-7 px-2 text-xs font-mono text-white/40 hover:text-white/60"
                          >
                            <EyeOff className="w-3 h-3 mr-1" />Hide
                          </Button>
                        )}
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => {
                            window.open(`/benchmarks?preview=${c.slug}`, "_blank");
                          }}
                          data-testid={`button-preview-${c.id}`}
                          className="h-7 px-2 text-xs font-mono text-cyan-400/50 hover:text-cyan-400"
                        >
                          <ExternalLink className="w-3 h-3 mr-1" />Preview
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => actionMutation.mutate({ id: c.id, action: "duplicate" })}
                          data-testid={`button-duplicate-${c.id}`}
                          className="h-7 px-2 text-xs font-mono text-white/40 hover:text-white/60"
                        >
                          <Copy className="w-3 h-3 mr-1" />Duplicate
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => {
                            if (confirm("Delete this benchmark case permanently?")) {
                              deleteMutation.mutate(c.id);
                            }
                          }}
                          data-testid={`button-delete-${c.id}`}
                          className="h-7 px-2 text-xs font-mono text-red-400/40 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3 mr-1" />Delete
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {formOpen && (
        <CaseFormDialog
          open={formOpen}
          onClose={() => { setFormOpen(false); setEditCase(null); }}
          initialData={editCase || EMPTY_FORM}
          mode={editCase ? "edit" : "create"}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, sub, color }: { label: string; value: string | number; sub?: string; color: string }) {
  const colors: Record<string, string> = {
    green: "rgba(34,197,94,0.15)",
    red: "rgba(239,68,68,0.15)",
    amber: "rgba(245,158,11,0.15)",
    cyan: "rgba(0,229,255,0.15)",
    blue: "rgba(96,165,250,0.15)",
  };
  const textColors: Record<string, string> = {
    green: "#22c55e",
    red: "#ef4444",
    amber: "#f59e0b",
    cyan: "#00e5ff",
    blue: "#60a5fa",
  };
  return (
    <div className="rounded-xl p-3" style={{ background: colors[color] || colors.cyan, border: `1px solid ${textColors[color] || textColors.cyan}20` }}>
      <div className="text-xs font-mono text-white/55 uppercase tracking-wider mb-1">{label}</div>
      <div className="text-xl font-bold font-mono" style={{ color: textColors[color] || textColors.cyan }}>{value}</div>
      {sub && <div className="text-xs font-mono text-white/40 mt-0.5">{sub}</div>}
    </div>
  );
}
