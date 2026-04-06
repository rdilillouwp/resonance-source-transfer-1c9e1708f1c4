import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Download, FileText, FileSearch, Zap, Package, ExternalLink, Loader2 } from "lucide-react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";

interface SessionSummary {
  id: number;
  status: string;
  provider: string;
  routeProfile: string;
  createdAt: string;
  integrityScore: number;
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function SessionDownloadRow({ session }: { session: SessionSummary }) {
  const { toast } = useToast();
  const [downloadingTxt, setDownloadingTxt] = useState(false);
  const [downloadingJson, setDownloadingJson] = useState(false);
  const isCompleted = session.status === "completed";

  const handleDownloadTxt = async () => {
    setDownloadingTxt(true);
    try {
      const res = await fetch(`/api/admin/sessions/${session.id}/full-export`, { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${session.id}-full-report.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Download failed", description: "Could not generate the text report.", variant: "destructive" });
    } finally {
      setDownloadingTxt(false);
    }
  };

  const handleDownloadJson = async () => {
    setDownloadingJson(true);
    try {
      const res = await fetch(`/api/admin/sessions/${session.id}/full-export?format=json`, { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${session.id}-structured-report.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Download failed", description: "Could not generate the JSON report.", variant: "destructive" });
    } finally {
      setDownloadingJson(false);
    }
  };

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors"
      data-testid={`download-row-session-${session.id}`}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-mono font-bold text-white/75">Session #{session.id}</span>
          <Badge
            className={`h-4 px-1.5 text-xs ${isCompleted ? "bg-green-500/20 text-green-400 border-green-500/30" : "bg-amber-500/20 text-amber-400 border-amber-500/30"}`}
            data-testid={`badge-status-${session.id}`}
          >
            {session.status}
          </Badge>
          <span className="text-xs font-mono text-white/40">{session.provider}</span>
        </div>
        <div className="text-xs font-mono text-white/40 mt-0.5">
          {formatDate(session.createdAt)} · Integrity: {session.integrityScore}%
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {isCompleted && (
          <>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs border-white/10"
              onClick={handleDownloadTxt}
              disabled={downloadingTxt}
              data-testid={`button-download-txt-${session.id}`}
            >
              {downloadingTxt ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
              Text Report
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs border-white/10"
              onClick={handleDownloadJson}
              disabled={downloadingJson}
              data-testid={`button-download-json-${session.id}`}
            >
              {downloadingJson ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
              JSON Report
            </Button>
          </>
        )}
        <Link href={`/sessions/${session.id}/bundle`}>
          <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs border-white/10" data-testid={`button-view-bundle-${session.id}`}>
            <Package className="w-3 h-3" />
            Output Bundle
          </Button>
        </Link>
        <Link href={`/sessions/${session.id}`}>
          <Button size="sm" variant="ghost" className="gap-1.5 h-7 text-xs" data-testid={`button-view-session-${session.id}`}>
            <ExternalLink className="w-3 h-3" />
            View
          </Button>
        </Link>
      </div>
    </div>
  );
}

export default function DownloadsHub() {
  const { data: sessions, isLoading } = useQuery<SessionSummary[]>({
    queryKey: ["/api/admin/sessions"],
    select: (data: any) => {
      const list = Array.isArray(data) ? data : data?.sessions ?? [];
      return list
        .filter((s: any) => s.status === "completed" && s.outputStatus === "delivered")
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },
  });

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-downloads-hub">
      <WolfPageHeader
        title="Downloads & Reports"
        subtitle="Export session reports, structured data, and output bundles"
        icon={Download}
      />
      <SectionHelper text="Download full HTML reports, structured JSON data, and output bundles for completed sessions. Each row shows a session with its available export options." />

      <Tabs defaultValue="reports" className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(207,164,92,0.12)",
            }}
          >
            <TabsTrigger
              value="reports"
              data-testid="tab-downloads-reports"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(207,164,92,0.12)] data-[state=active]:text-[rgba(207,164,92,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(207,164,92,0.08)]"
            >
              <FileText className="w-4 h-4" />
              Reports
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="reports" className="mt-6">
      <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(207,164,92,0.10)" }}>
        <div className="px-4 py-3 border-b border-white/5 flex items-center gap-2">
          <FileSearch className="w-4 h-4" style={{ color: "rgba(207,164,92,0.55)" }} />
          <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-wider">Available Reports</span>
          {sessions && (
            <Badge className="h-4 px-1.5 text-xs bg-[rgba(207,164,92,0.08)] text-[rgba(207,164,92,0.85)] border-[rgba(207,164,92,0.25)] ml-auto">
              {sessions.length} sessions
            </Badge>
          )}
        </div>

        <div className="px-4 py-2.5 border-b border-white/5 bg-white/[0.01]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono text-white/40 uppercase tracking-wider">
            <div className="flex items-center gap-1.5">
              <FileText className="w-3 h-3" />
              <span>HTML Report: Full formatted session report with all phases, symbols, and audit trail</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Download className="w-3 h-3" />
              <span>JSON Report: Machine-readable structured data for analysis</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Package className="w-3 h-3" />
              <span>Output Bundle: Compiled output data (observations, symbols, copy, tags)</span>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3].map(i => (
              <Skeleton key={i} className="h-16 rounded-lg" />
            ))}
          </div>
        ) : !sessions?.length ? (
          <div className="p-8 text-center">
            <Download className="w-6 h-6 mx-auto text-white/30 mb-2" />
            <p className="text-sm font-mono text-white/40">No completed sessions available for download.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {sessions.map(session => (
              <SessionDownloadRow key={session.id} session={session} />
            ))}
          </div>
        )}
      </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
