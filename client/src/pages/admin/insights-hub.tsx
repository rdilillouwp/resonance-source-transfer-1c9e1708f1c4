import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TrendingUp, Search, MessageCircle, Brain, Users } from "lucide-react";

import AdminAnalytics from "@/pages/admin/analytics";
import ForensicAudit from "@/pages/admin/forensic-audit";
import ExplainIt from "@/pages/admin/explain-it";
import MemoryDashboard from "@/pages/admin/memory-dashboard";
import AdminEvaluations from "@/pages/admin/evaluations";

const TABS = [
  { value: "analytics", label: "Analytics", icon: TrendingUp },
  { value: "compare", label: "Compare", icon: Search },
  { value: "summary", label: "Summary", icon: MessageCircle },
  { value: "memory", label: "Memory", icon: Brain },
  { value: "evaluations", label: "Evaluations", icon: Users },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  analytics: "analytics",
  compare: "compare",
  summary: "summary",
  memory: "memory",
  evaluations: "evaluations",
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
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
