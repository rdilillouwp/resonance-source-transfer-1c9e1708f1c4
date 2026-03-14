import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Inbox, FileText, Shield } from "lucide-react";

import ApiRequests from "@/pages/admin/api-requests";
import AccessRequests from "@/pages/admin/access-requests";

const TABS = [
  { value: "api", label: "API Requests", icon: FileText },
  { value: "access", label: "Access Requests", icon: Shield },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = { api: "api", access: "access" };

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "api";
}

export default function RequestsHub() {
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
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-requests-hub">
      <WolfPageHeader
        title="Requests"
        subtitle="Manage incoming API key requests and access requests"
        icon={Inbox}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList
          className="inline-flex h-auto p-1 gap-0.5 rounded-xl"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(207,164,92,0.12)",
          }}
        >
          {TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              data-testid={`tab-requests-${value}`}
              className="px-4 py-2 rounded-lg text-[11px] font-mono tracking-wide uppercase transition-all data-[state=active]:shadow-none whitespace-nowrap flex items-center gap-1.5"
              style={{
                color: activeTab === value ? "rgba(207,164,92,0.92)" : "rgba(255,255,255,0.35)",
                background: activeTab === value ? "rgba(207,164,92,0.12)" : "transparent",
                borderColor: activeTab === value ? "rgba(207,164,92,0.20)" : "transparent",
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <EmbeddedProvider>
          <TabsContent value="api" className="mt-4">
            <ApiRequests />
          </TabsContent>
          <TabsContent value="access" className="mt-4">
            <AccessRequests />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
