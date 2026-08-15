import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Shield,
  FileText,
  FileBadge,
  FileSearch,
  Download,
  Plus,
  CheckCircle,
  Clock,
  AlertTriangle,
  Trash2,
  Eye,
  Loader2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Cpu,
  Layers,
  Zap,
  Lock,
  RefreshCw,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const IMPACT_LEVELS = ["none", "low", "moderate", "high", "critical"] as const;
type ImpactLevel = typeof IMPACT_LEVELS[number];

const SYSTEM_COMPONENTS = [
  { id: "runtime-engine",   label: "Runtime Engine",     icon: Cpu },
  { id: "phase-routing",    label: "Phase Routing",       icon: Layers },
  { id: "synthesis",        label: "Synthesis",           icon: Zap },
  { id: "validation",       label: "Validation",          icon: CheckCircle },
  { id: "proof-chain",      label: "Proof Chain",         icon: Lock },
  { id: "certification",    label: "Certification",       icon: FileBadge },
  { id: "constraint-engine",label: "Constraint Engine",   icon: Shield },
  { id: "decision-state",   label: "Decision State",      icon: BookOpen },
  { id: "evidence-layer",   label: "Evidence Layer",      icon: FileSearch },
  { id: "cognitive-modeling",label: "Cognitive Modeling", icon: RefreshCw },
  { id: "api",              label: "API",                 icon: FileText },
  { id: "other",            label: "Other",               icon: FileText },
];

const IMPACT_CONFIG: Record<ImpactLevel, { label: string; color: string; bg: string; border: string }> = {
  none:     { label: "No Impact",   color: "text-muted-foreground/60",    bg: "bg-card/50",       border: "border" },
  low:      { label: "Low",         color: "text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/25" },
  moderate: { label: "Moderate",    color: "text-amber-400",   bg: "bg-amber-500/10",  border: "border-amber-500/25" },
  high:     { label: "High",        color: "text-orange-400",  bg: "bg-orange-500/10", border: "border-orange-500/25" },
  critical: { label: "Critical",    color: "text-red-400",     bg: "bg-red-500/10",    border: "border-red-500/30" },
};

const CATEGORY_CONFIG: Record<string, { color: string; icon: typeof FileText }> = {
  Application:   { color: "text-emerald-400", icon: FileBadge },
  Provisional:   { color: "text-amber-400",   icon: FileText },
  Claims:        { color: "text-violet-400",  icon: FileSearch },
  Reference:     { color: "text-muted-foreground",    icon: BookOpen },
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

interface PatentFile {
  path: string;
  label: string;
  category: string;
  desc: string;
  exists: boolean;
  size: number;
  modifiedAt: string | null;
}

interface ChangeLogEntry {
  id: number;
  loggedAt: string;
  changeDescription: string;
  systemComponents: string[];
  impactLevel: ImpactLevel;
  affectedClaims: string | null;
  notes: string | null;
  loggedBy: string;
  reviewed: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
  commitRef: string | null;
}

interface AddEntryForm {
  changeDescription: string;
  systemComponents: string[];
  impactLevel: ImpactLevel;
  affectedClaims: string;
  notes: string;
  loggedBy: string;
  commitRef: string;
}

const DEFAULT_FORM: AddEntryForm = {
  changeDescription: "",
  systemComponents: [],
  impactLevel: "low",
  affectedClaims: "",
  notes: "",
  loggedBy: "admin",
  commitRef: "",
};

function ImpactBadge({ level }: { level: ImpactLevel }) {
  const cfg = IMPACT_CONFIG[level] ?? IMPACT_CONFIG.low;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold border ${cfg.color} ${cfg.bg} ${cfg.border}`}>
      {level === "critical" && <AlertTriangle className="h-3 w-3" />}
      {level === "high" && <AlertTriangle className="h-3 w-3" />}
      {cfg.label}
    </span>
  );
}

function FileCard({ file }: { file: PatentFile }) {
  const catCfg = CATEGORY_CONFIG[file.category] ?? CATEGORY_CONFIG.Reference;
  const Icon = catCfg.icon;
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch(`/api/admin/patent/files/content?path=${encodeURIComponent(file.path)}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Download failed");
      const isPdf = file.path.endsWith(".pdf");
      if (isPdf) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.label + ".pdf";
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const data = await res.json();
        const blob = new Blob([data.content], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.label.replace(/\s+/g, "-") + ".md";
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      toast({ title: "Download failed", description: "Could not download the file.", variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-white/8 bg-white/[0.03] p-4 hover:bg-white/[0.055] transition-colors"
      data-testid={`patent-file-card-${file.label.replace(/\s+/g, "-").toLowerCase()}`}
    >
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 shrink-0 ${catCfg.color}`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-white/90 truncate">{file.label}</span>
            <Badge variant="outline" className={`text-[10px] px-1.5 py-0 border ${catCfg.color}`}>
              {file.category}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground/60 mt-0.5 leading-snug">{file.desc}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 mt-1">
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground/60">
          <span>{formatBytes(file.size)}</span>
          {file.modifiedAt && <span>{formatDate(file.modifiedAt)}</span>}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs border-white/15 bg-card/50 hover:bg-amber-500/10 hover:border-amber-500/30 hover:text-amber-400 gap-1.5"
          onClick={handleDownload}
          disabled={downloading}
          data-testid={`btn-download-patent-${file.label.replace(/\s+/g, "-").toLowerCase()}`}
        >
          {downloading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
          Download
        </Button>
      </div>
    </div>
  );
}

function ChangeLogRow({
  entry,
  onMarkReviewed,
  onDelete,
}: {
  entry: ChangeLogEntry;
  onMarkReviewed: (id: number) => void;
  onDelete: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={`border border-white/8 rounded-xl overflow-hidden transition-colors ${entry.reviewed ? "opacity-70" : ""}`}
      data-testid={`patent-change-log-row-${entry.id}`}
    >
      <div
        className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-white/[0.03] transition-colors"
        onClick={() => setExpanded(v => !v)}
      >
        <div className="mt-0.5 shrink-0">
          <ImpactBadge level={entry.impactLevel} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-white/85 leading-snug line-clamp-2">{entry.changeDescription}</p>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-[11px] text-muted-foreground/60">{formatDate(entry.loggedAt)}</span>
            {entry.commitRef && (
              <span className="text-[11px] font-mono text-cyan-400/70 bg-cyan-500/10 px-1.5 py-0.5 rounded">{entry.commitRef}</span>
            )}
            {entry.systemComponents.length > 0 && (
              <div className="flex gap-1 flex-wrap">
                {entry.systemComponents.slice(0, 3).map(c => (
                  <span key={c} className="text-[10px] text-muted-foreground/60 bg-card/50 px-1.5 py-0.5 rounded border border-white/8">{c}</span>
                ))}
                {entry.systemComponents.length > 3 && (
                  <span className="text-[10px] text-muted-foreground/60 px-1">+{entry.systemComponents.length - 3}</span>
                )}
              </div>
            )}
            {entry.reviewed && (
              <span className="text-[11px] text-emerald-400/70 flex items-center gap-1">
                <CheckCircle className="h-3 w-3" /> Reviewed
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-muted-foreground/60 mt-0.5">
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </div>
      </div>

      {expanded && (
        <div className="px-4 pb-4 pt-0 border-t border bg-white/[0.015] space-y-3">
          {entry.affectedClaims && (
            <div>
              <p className="text-[11px] text-muted-foreground/60 uppercase tracking-wider mb-1">Affected Claims</p>
              <p className="text-sm text-amber-400/80">{entry.affectedClaims}</p>
            </div>
          )}
          {entry.notes && (
            <div>
              <p className="text-[11px] text-muted-foreground/60 uppercase tracking-wider mb-1">Notes</p>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">{entry.notes}</p>
            </div>
          )}
          {entry.systemComponents.length > 0 && (
            <div>
              <p className="text-[11px] text-muted-foreground/60 uppercase tracking-wider mb-1">System Components</p>
              <div className="flex gap-1.5 flex-wrap">
                {entry.systemComponents.map(c => (
                  <span key={c} className="text-xs text-muted-foreground bg-white/8 px-2 py-0.5 rounded-full border border">{c}</span>
                ))}
              </div>
            </div>
          )}
          <div className="flex items-center gap-3 pt-1">
            {!entry.reviewed && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 gap-1.5"
                onClick={() => onMarkReviewed(entry.id)}
                data-testid={`btn-mark-reviewed-${entry.id}`}
              >
                <CheckCircle className="h-3 w-3" /> Mark Reviewed
              </Button>
            )}
            {entry.reviewed && entry.reviewedAt && (
              <span className="text-[11px] text-muted-foreground/60">
                Reviewed {formatDate(entry.reviewedAt)}{entry.reviewedBy ? ` by ${entry.reviewedBy}` : ""}
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-muted-foreground/60 hover:text-red-400 hover:bg-red-500/10 ml-auto gap-1.5"
              onClick={() => onDelete(entry.id)}
              data-testid={`btn-delete-change-log-${entry.id}`}
            >
              <Trash2 className="h-3 w-3" /> Delete
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PatentPanel() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  const [form, setForm] = useState<AddEntryForm>(DEFAULT_FORM);
  const [filterImpact, setFilterImpact] = useState<string>("all");
  const [filterReviewed, setFilterReviewed] = useState<string>("all");

  const filesQuery = useQuery<{ files: PatentFile[] }>({
    queryKey: ["/api/admin/patent/files"],
  });

  const logsQuery = useQuery<{ logs: ChangeLogEntry[] }>({
    queryKey: ["/api/admin/patent/change-logs"],
  });

  const createMutation = useMutation({
    mutationFn: (data: AddEntryForm) =>
      apiRequest("POST", "/api/admin/patent/change-logs", {
        changeDescription: data.changeDescription,
        systemComponents: data.systemComponents,
        impactLevel: data.impactLevel,
        affectedClaims: data.affectedClaims || null,
        notes: data.notes || null,
        loggedBy: data.loggedBy || "admin",
        commitRef: data.commitRef || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/patent/change-logs"] });
      setAddOpen(false);
      setForm(DEFAULT_FORM);
      toast({ title: "Entry logged", description: "Patent change log entry saved." });
    },
    onError: () => {
      toast({ title: "Failed", description: "Could not save the entry.", variant: "destructive" });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest("PATCH", `/api/admin/patent/change-logs/${id}`, {
        reviewed: true,
        reviewedBy: "admin",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/patent/change-logs"] });
      toast({ title: "Marked reviewed" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest("DELETE", `/api/admin/patent/change-logs/${id}`, undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/patent/change-logs"] });
      setDeleteTarget(null);
      toast({ title: "Entry deleted" });
    },
  });

  const files = filesQuery.data?.files ?? [];
  const rawLogs = logsQuery.data?.logs ?? [];

  const logs = rawLogs.filter(l => {
    if (filterImpact !== "all" && l.impactLevel !== filterImpact) return false;
    if (filterReviewed === "pending" && l.reviewed) return false;
    if (filterReviewed === "reviewed" && !l.reviewed) return false;
    return true;
  });

  const unreviewed = rawLogs.filter(l => !l.reviewed);
  const critical = rawLogs.filter(l => l.impactLevel === "critical" || l.impactLevel === "high");

  const toggleComponent = (id: string) => {
    setForm(f => ({
      ...f,
      systemComponents: f.systemComponents.includes(id)
        ? f.systemComponents.filter(c => c !== id)
        : [...f.systemComponents, id],
    }));
  };

  const handleSubmit = () => {
    if (!form.changeDescription.trim()) {
      toast({ title: "Description required", variant: "destructive" });
      return;
    }
    createMutation.mutate(form);
  };

  const categorized = (cat: string) => files.filter(f => f.category === cat);

  return (
    <div className="space-y-6 p-6" data-testid="patent-panel-page">
      <WolfPageHeader
        icon={Shield}
        title="Patent Panel"
        subtitle="Non-provisional utility application 19/675,458 — filed May 12, 2026 — pending examination"
      />

      {/* Stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "Application #",       value: "19/675,458",              sub: "Filed May 12, 2026",     color: "text-emerald-400" },
          { label: "Status",              value: "Pending",                 sub: "Conf. #8878 — USPTO",    color: "text-cyan-400" },
          { label: "Unreviewed Changes",  value: String(unreviewed.length), sub: "Pending review",         color: unreviewed.length > 0 ? "text-orange-400" : "text-muted-foreground" },
          { label: "High/Critical Items", value: String(critical.length),   sub: "Require attention",      color: critical.length > 0 ? "text-red-400" : "text-muted-foreground" },
        ].map(stat => (
          <Card key={stat.label} className="border-white/8 bg-white/[0.03] rounded-xl">
            <CardContent className="p-4">
              <p className="text-[11px] text-muted-foreground/60 uppercase tracking-wider mb-1">{stat.label}</p>
              <p className={`text-xl font-bold font-mono ${stat.color}`}>{stat.value}</p>
              <p className="text-[11px] text-muted-foreground/60 mt-0.5">{stat.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="documents" data-testid="patent-tabs">
        <TabsList className="bg-card/50 border border">
          <TabsTrigger value="documents" data-testid="tab-patent-documents">Documents</TabsTrigger>
          <TabsTrigger value="changelog" data-testid="tab-patent-changelog">
            Change Log
            {unreviewed.length > 0 && (
              <span className="ml-1.5 bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                {unreviewed.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── DOCUMENTS TAB ── */}
        <TabsContent value="documents" className="mt-4 space-y-6" data-testid="patent-documents-content">
          {filesQuery.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-24 rounded-xl bg-card/50" />
              ))}
            </div>
          ) : (
            <>
              {(["Application", "Provisional", "Claims", "Reference"] as const).map(cat => {
                const catFiles = categorized(cat);
                if (catFiles.length === 0) return null;
                const catCfg = CATEGORY_CONFIG[cat];
                return (
                  <div key={cat}>
                    <h3 className={`text-xs font-semibold uppercase tracking-widest mb-3 ${catCfg.color}`}>{cat}</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {catFiles.map(f => <FileCard key={f.path} file={f} />)}
                    </div>
                  </div>
                );
              })}
              {files.length === 0 && (
                <div className="text-center py-12 text-muted-foreground/60">
                  <Shield className="h-8 w-8 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">No patent files found in <code className="text-xs bg-card/50 px-1 rounded">patent/</code></p>
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* ── CHANGE LOG TAB ── */}
        <TabsContent value="changelog" className="mt-4 space-y-4" data-testid="patent-changelog-content">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
            <div className="flex items-center gap-2 flex-wrap">
              <Select value={filterImpact} onValueChange={setFilterImpact}>
                <SelectTrigger className="h-8 w-36 text-xs bg-card/50 border" data-testid="filter-impact-level">
                  <SelectValue placeholder="Impact" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Impacts</SelectItem>
                  {IMPACT_LEVELS.map(l => (
                    <SelectItem key={l} value={l}>{IMPACT_CONFIG[l].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={filterReviewed} onValueChange={setFilterReviewed}>
                <SelectTrigger className="h-8 w-36 text-xs bg-card/50 border" data-testid="filter-reviewed-status">
                  <SelectValue placeholder="Review status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Entries</SelectItem>
                  <SelectItem value="pending">Pending Review</SelectItem>
                  <SelectItem value="reviewed">Reviewed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-500 text-white border-0 gap-1.5 h-8"
              onClick={() => setAddOpen(true)}
              data-testid="btn-add-patent-change"
            >
              <Plus className="h-3.5 w-3.5" /> Log Change
            </Button>
          </div>

          {logsQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl bg-card/50" />
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground/60 border border-white/8 rounded-xl bg-white/[0.02]">
              <Clock className="h-8 w-8 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium">No change log entries yet</p>
              <p className="text-xs mt-1 text-muted-foreground/40">
                {filterImpact !== "all" || filterReviewed !== "all"
                  ? "No entries match the current filters."
                  : "When you make code changes that may affect the patent, log them here."}
              </p>
              {filterImpact === "all" && filterReviewed === "all" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4 border-amber-500/30 text-amber-400 hover:bg-amber-500/10 gap-1.5"
                  onClick={() => setAddOpen(true)}
                  data-testid="btn-add-patent-change-empty"
                >
                  <Plus className="h-3.5 w-3.5" /> Log First Change
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {logs.map(entry => (
                <ChangeLogRow
                  key={entry.id}
                  entry={entry}
                  onMarkReviewed={id => reviewMutation.mutate(id)}
                  onDelete={id => setDeleteTarget(id)}
                />
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* ── ADD ENTRY DIALOG ── */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg bg-[#0e0e14] border text-white" data-testid="dialog-add-patent-change">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-400">
              <Shield className="h-4 w-4" /> Log Patent-Relevant Change
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
            <div>
              <Label className="text-xs text-muted-foreground mb-1.5 block">Description of Change <span className="text-red-400">*</span></Label>
              <Textarea
                className="bg-card/50 border-white/15 text-white placeholder:text-muted-foreground/40 resize-none"
                rows={3}
                placeholder="Describe what changed and why it may be relevant to the patent…"
                value={form.changeDescription}
                onChange={e => setForm(f => ({ ...f, changeDescription: e.target.value }))}
                data-testid="input-change-description"
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1.5 block">Patent Impact Level</Label>
              <Select value={form.impactLevel} onValueChange={v => setForm(f => ({ ...f, impactLevel: v as ImpactLevel }))}>
                <SelectTrigger className="bg-card/50 border-white/15 text-white" data-testid="select-impact-level">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IMPACT_LEVELS.map(l => (
                    <SelectItem key={l} value={l}>
                      <span className={IMPACT_CONFIG[l].color}>{IMPACT_CONFIG[l].label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground/60 mt-1">
                How significantly does this change affect the patented inventions?
              </p>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1.5 block">System Components Affected</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {SYSTEM_COMPONENTS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleComponent(id)}
                    className={`text-left px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                      form.systemComponents.includes(id)
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-card/30 border-white/8 text-muted-foreground hover:bg-white/6 hover:text-foreground/70"
                    }`}
                    data-testid={`toggle-component-${id}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1.5 block">Affected Claims (optional)</Label>
              <Input
                className="bg-card/50 border-white/15 text-white placeholder:text-muted-foreground/40"
                placeholder="e.g. Claims 1, 3, 7–9 or 'Independent claims'"
                value={form.affectedClaims}
                onChange={e => setForm(f => ({ ...f, affectedClaims: e.target.value }))}
                data-testid="input-affected-claims"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground mb-1.5 block">Commit / PR Reference</Label>
                <Input
                  className="bg-card/50 border-white/15 text-white placeholder:text-muted-foreground/40 font-mono text-xs"
                  placeholder="e.g. abc1234 or PR #42"
                  value={form.commitRef}
                  onChange={e => setForm(f => ({ ...f, commitRef: e.target.value }))}
                  data-testid="input-commit-ref"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1.5 block">Logged By</Label>
                <Input
                  className="bg-card/50 border-white/15 text-white placeholder:text-muted-foreground/40"
                  placeholder="admin"
                  value={form.loggedBy}
                  onChange={e => setForm(f => ({ ...f, loggedBy: e.target.value }))}
                  data-testid="input-logged-by"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1.5 block">Notes (optional)</Label>
              <Textarea
                className="bg-card/50 border-white/15 text-white placeholder:text-muted-foreground/40 resize-none"
                rows={2}
                placeholder="Any additional context, attorney notes, or action items…"
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                data-testid="input-notes"
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="ghost"
              onClick={() => { setAddOpen(false); setForm(DEFAULT_FORM); }}
              className="text-muted-foreground hover:text-foreground/80"
              data-testid="btn-cancel-add-patent-change"
            >
              Cancel
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-500 text-white border-0 gap-1.5"
              onClick={handleSubmit}
              disabled={createMutation.isPending}
              data-testid="btn-submit-patent-change"
            >
              {createMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Save Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── DELETE CONFIRM ── */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="bg-[#0e0e14] border text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete change log entry?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              This entry will be permanently removed from the patent change log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/15 text-muted-foreground hover:text-white hover:bg-card/50" data-testid="btn-cancel-delete-patent">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-500 text-white border-0"
              onClick={() => deleteTarget !== null && deleteMutation.mutate(deleteTarget)}
              data-testid="btn-confirm-delete-patent"
            >
              {deleteMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
