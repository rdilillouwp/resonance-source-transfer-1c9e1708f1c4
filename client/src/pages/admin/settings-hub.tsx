import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Settings, BookOpen, ShieldCheck, Database, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";

import AdminSettings from "@/pages/admin/settings";
import Protocols from "@/pages/protocols";
import ProtocolShield from "@/pages/admin/protocol-shield";

interface SchemaHealthResult {
  valid: boolean;
  missingTables: string[];
  missingColumns: { table: string; column: string }[];
  checkedAt: string | null;
  message?: string;
}

function SchemaHealthPanel() {
  const [refreshing, setRefreshing] = useState(false);
  const { data, isLoading } = useQuery<SchemaHealthResult>({
    queryKey: ["/api/admin/schema-health"],
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/schema-health?refresh=true", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken") || ""}` },
      });
      if (res.ok) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/schema-health"] });
      }
    } finally {
      setRefreshing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-6" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="schema-health-panel">
        <div className="text-sm font-mono text-white/40">Loading schema health...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="glass-panel rounded-xl p-6" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="schema-health-panel">
        <div className="text-sm font-mono text-white/40">Unable to fetch schema health.</div>
      </div>
    );
  }

  return (
    <div className="glass-panel rounded-xl p-6 space-y-4" style={{ border: `1px solid ${data.valid ? "rgba(0,229,255,0.15)" : "rgba(239,68,68,0.25)"}` }} data-testid="schema-health-panel">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4" style={{ color: data.valid ? "rgba(0,229,255,0.7)" : "rgba(239,68,68,0.7)" }} />
          <span className="font-orbitron text-sm tracking-wider font-bold" style={{ color: data.valid ? "rgba(0,229,255,0.85)" : "rgba(239,68,68,0.85)" }}>
            Schema Health
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="p-1.5 rounded-md transition-colors hover:bg-white/5 disabled:opacity-40"
            data-testid="btn-refresh-schema-health"
            title="Re-check schema health"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-white/50 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <Badge
            className={data.valid
              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
              : "bg-red-500/15 text-red-400 border-red-500/30"}
            data-testid="schema-health-status"
          >
          {data.valid ? (
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Healthy</span>
          ) : (
            <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Drift Detected</span>
          )}
        </Badge>
        </div>
      </div>

      {data.checkedAt && (
        <div className="text-xs font-mono text-white/35" data-testid="schema-health-checked-at">
          Last checked: {new Date(data.checkedAt).toLocaleString()}
        </div>
      )}

      {!data.valid && (
        <div className="space-y-3">
          {data.missingTables.length > 0 && (
            <div>
              <div className="text-xs font-mono text-red-400/70 uppercase tracking-wider mb-1">Missing Tables</div>
              <div className="flex flex-wrap gap-1.5">
                {data.missingTables.map(t => (
                  <span key={t} className="text-xs font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400/80 border border-red-500/20">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
          {data.missingColumns.length > 0 && (
            <div>
              <div className="text-xs font-mono text-red-400/70 uppercase tracking-wider mb-1">Missing Columns</div>
              <div className="flex flex-wrap gap-1.5">
                {data.missingColumns.map(c => (
                  <span key={`${c.table}.${c.column}`} className="text-xs font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400/80 border border-red-500/20">
                    {c.table}.{c.column}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="text-xs font-mono text-white/40 mt-2">
            Run <code className="text-red-400/60">npx drizzle-kit push --force</code> to fix schema drift.
          </div>
        </div>
      )}

      {data.valid && (
        <div className="text-xs font-mono text-white/40">
          All required tables and columns are present. Schema is in sync with the application.
        </div>
      )}
    </div>
  );
}

const TABS = [
  { value: "general", label: "General", icon: Settings },
  { value: "rules", label: "Run Rules", icon: BookOpen },
  { value: "protection", label: "IP Protection", icon: ShieldCheck },
  { value: "schema", label: "Schema Health", icon: Database },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  general: "general",
  rules: "rules",
  protection: "protection",
  schema: "schema",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "general";
}

export default function SettingsHub() {
  const [activeTab, setActiveTab] = useState<TabValue>(getInitialTab);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (TAB_HASH_MAP[hash]) setActiveTab(TAB_HASH_MAP[hash]);
    };
    window.addEventListener("hashchange", onHash);
    onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const handleTabChange = (value: string) => {
    setActiveTab(value as TabValue);
    window.history.replaceState(null, "", `#${value}`);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-settings-hub">
      <WolfPageHeader
        title="Settings"
        subtitle="System configuration, run rules, and protection"
        icon={Settings}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(0,229,255,0.12)",
            }}
          >
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                data-testid={`tab-${value}`}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(0,229,255,0.12)] data-[state=active]:text-[rgba(0,229,255,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(0,229,255,0.08)]"
              >
                <Icon className="w-4 h-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="general" className="mt-6">
          <AdminSettings embedded />
        </TabsContent>
        <TabsContent value="rules" className="mt-6">
          <Protocols embedded />
        </TabsContent>
        <TabsContent value="protection" className="mt-6">
          <ProtocolShield embedded />
        </TabsContent>
        <TabsContent value="schema" className="mt-6">
          <SchemaHealthPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
