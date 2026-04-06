import { useState, useEffect } from "react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Terminal, Shield } from "lucide-react";

import Sessions from "@/pages/sessions";
import AuditLogs from "@/pages/audit-logs";

const TABS = [
  { value: "runs", label: "All Runs", icon: Terminal },
  { value: "activity", label: "Activity Log", icon: Shield },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  runs: "runs",
  activity: "activity",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "runs";
}

export default function SessionsHub() {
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
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-sessions-hub">
      <WolfPageHeader
        title="Sessions"
        subtitle="All analysis runs and activity"
        icon={Terminal}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(207,164,92,0.12)",
            }}
          >
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                data-testid={`tab-${value}`}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(207,164,92,0.12)] data-[state=active]:text-[rgba(207,164,92,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(207,164,92,0.08)]"
              >
                <Icon className="w-4 h-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="runs" className="mt-6">
          <Sessions embedded />
        </TabsContent>
        <TabsContent value="activity" className="mt-6">
          <AuditLogs embedded />
        </TabsContent>
      </Tabs>
    </div>
  );
}
