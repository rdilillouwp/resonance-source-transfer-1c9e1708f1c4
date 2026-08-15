import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TrendingUp, Search, MessageCircle, Brain, Users, Shield, CheckCircle2, XCircle, ExternalLink, Loader2, Copy, Activity, Layers, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

import AdminAnalytics from "@/pages/admin/analytics";
import ForensicAudit from "@/pages/admin/forensic-audit";
import ExplainIt from "@/pages/admin/explain-it";
import MemoryDashboard from "@/pages/admin/memory-dashboard";
import AdminEvaluations from "@/pages/admin/evaluations";
import LiveInputTelemetryPanel from "@/pages/admin/live-input-telemetry";
import CoalescerTelemetryPanel from "@/pages/admin/coalescer-telemetry";
import FailurePatternsPanel from "@/pages/admin/failure-patterns";

const TABS = [
  { value: "analytics", label: "Analytics", icon: TrendingUp },
  { value: "compare", label: "Compare", icon: Search },
  { value: "summary", label: "Summary", icon: MessageCircle },
  { value: "memory", label: "Memory", icon: Brain },
  { value: "evaluations", label: "Evaluations", icon: Users },
  { value: "live-input", label: "Live Input", icon: Activity },
  { value: "coalescing", label: "Coalescing", icon: Layers },
  { value: "bench-patterns", label: "Bench Failure Patterns", icon: AlertTriangle },
  { value: "certificates", label: "Certificates", icon: Shield },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  analytics: "analytics",
  compare: "compare",
  summary: "summary",
  memory: "memory",
  evaluations: "evaluations",
  "live-input": "live-input",
  coalescing: "coalescing",
  "bench-patterns": "bench-patterns",
  certificates: "certificates",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "analytics";
}

export default function InsightsHub() {
  const [, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState<TabValue>(getInitialTab);

  useEffect(() => {
    const hash = window.location.hash.replace("#", "");
    if (hash === "patterns") {
      setLocation("/intelligence", { replace: true });
      return;
    }
  }, [setLocation]);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash === "patterns") {
        setLocation("/intelligence", { replace: true });
        return;
      }
      if (TAB_HASH_MAP[hash]) setActiveTab(TAB_HASH_MAP[hash]);
    };
    window.addEventListener("hashchange", onHash);
    onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, [setLocation]);

  const handleTabChange = (value: string) => {
    setActiveTab(value as TabValue);
    window.history.replaceState(null, "", `#${value}`);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-insights-hub">
      <WolfPageHeader
        title="Analytics"
        subtitle="Usage trends, model performance, and session comparisons"
        icon={TrendingUp}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(45,212,216,0.12)",
            }}
          >
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                data-testid={`tab-${value}`}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
              >
                <Icon className="w-4 h-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <EmbeddedProvider>
          <TabsContent value="analytics" className="mt-6">
            <AdminAnalytics embedded />
          </TabsContent>
          <TabsContent value="compare" className="mt-6">
            <ForensicAudit embedded />
          </TabsContent>
          <TabsContent value="summary" className="mt-6">
            <ExplainIt embedded />
          </TabsContent>
          <TabsContent value="memory" className="mt-6">
            <MemoryDashboard />
          </TabsContent>
          <TabsContent value="evaluations" className="mt-6">
            <AdminEvaluations embedded />
          </TabsContent>
          <TabsContent value="live-input" className="mt-6">
            <LiveInputTelemetryPanel />
          </TabsContent>
          <TabsContent value="coalescing" className="mt-6">
            <CoalescerTelemetryPanel />
          </TabsContent>
          <TabsContent value="bench-patterns" className="mt-6">
            <FailurePatternsPanel />
          </TabsContent>
          <TabsContent value="certificates" className="mt-6">
            <CertificatesPanel />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}

interface CertificateListItem {
  id: number;
  sessionId: number;
  certificateHash: string;
  questionSummary: string;
  generatedAt: string;
  integrityValid: boolean;
}

function CertificatesPanel() {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");

  const queryUrl = `/api/admin/certificates?search=${encodeURIComponent(search)}&sort=${sort}`;
  const { data, isLoading } = useQuery<{ certificates: CertificateListItem[]; total: number }>({
    queryKey: [queryUrl],
  });

  const certs = data?.certificates || [];

  const copyHash = (hash: string) => {
    navigator.clipboard.writeText(hash);
    toast({ title: "Copied", description: "Certificate hash copied to clipboard." });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16" data-testid="certificates-loading">
        <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="certificates-panel">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by session ID, hash, or question..."
            className="w-full bg-[rgba(255,255,255,0.04)] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/40"
            data-testid="input-certificate-search"
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSort(s => s === "newest" ? "oldest" : "newest")}
          className="text-xs border-gray-700"
          data-testid="button-certificate-sort"
        >
          {sort === "newest" ? "Newest first" : "Oldest first"}
        </Button>
      </div>

      {certs.length === 0 ? (
        <div className="text-center py-16 text-gray-500" data-testid="certificates-empty">
          <Shield className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p>{search ? "No certificates match your search." : "No decision certificates generated yet."}</p>
          {!search && <p className="text-sm mt-1">Certificates are auto-generated when sessions complete with all validations passed.</p>}
        </div>
      ) : (
        <div className="space-y-3" data-testid="certificates-list">
          <p className="text-sm text-gray-400">{data?.total ?? certs.length} certificate{(data?.total ?? certs.length) !== 1 ? "s" : ""}</p>
          {certs.map((cert) => (
            <div
              key={cert.id}
              className="rounded-lg border border-gray-800 bg-[rgba(255,255,255,0.02)] p-4 flex items-center gap-4"
              data-testid={`certificate-row-${cert.sessionId}`}
            >
              <div className="flex-shrink-0">
                {cert.integrityValid ? (
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-500" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm text-white">Session #{cert.sessionId}</span>
                  <span className={`text-xs px-2 py-0.5 rounded ${cert.integrityValid ? "bg-green-900/30 text-green-400" : "bg-red-900/30 text-red-400"}`}>
                    {cert.integrityValid ? "VERIFIED" : "TAMPERED"}
                  </span>
                </div>
                {cert.questionSummary && (
                  <div className="text-xs text-gray-400 mt-1 truncate" data-testid={`text-question-${cert.sessionId}`}>{cert.questionSummary}</div>
                )}
                <div className="text-xs text-gray-500 mt-1 font-mono truncate">{cert.certificateHash}</div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {new Date(cert.generatedAt).toLocaleString()}
                </div>
              </div>
              <div className="flex gap-1 flex-shrink-0">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copyHash(cert.certificateHash)}
                  data-testid={`button-copy-hash-${cert.sessionId}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => window.open(`/api/certificates/${cert.sessionId}/html`, "_blank")}
                  data-testid={`button-view-cert-${cert.sessionId}`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
