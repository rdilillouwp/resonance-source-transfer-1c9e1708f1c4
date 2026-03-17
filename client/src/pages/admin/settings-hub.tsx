import { useState, useEffect } from "react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Settings, BookOpen, ShieldCheck } from "lucide-react";

import AdminSettings from "@/pages/admin/settings";
import Protocols from "@/pages/protocols";
import ProtocolShield from "@/pages/admin/protocol-shield";

const TABS = [
  { value: "general", label: "General", icon: Settings },
  { value: "rules", label: "Run Rules", icon: BookOpen },
  { value: "protection", label: "IP Protection", icon: ShieldCheck },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  general: "general",
  rules: "rules",
  protection: "protection",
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
      </Tabs>
    </div>
  );
}
