import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Inbox, FileText, Shield, Key } from "lucide-react";

import ApiRequests from "@/pages/admin/api-requests";
import AccessRequests from "@/pages/admin/access-requests";
import AdminInvites from "@/pages/admin/invites";

const TABS = [
  { value: "invites", label: "Invites", icon: Key, description: "Create and manage invite codes" },
  { value: "api", label: "API Requests", icon: FileText, description: "Organizations requesting API access" },
  { value: "access", label: "Access Requests", icon: Shield, description: "People requesting platform access" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = { api: "api", access: "access", invites: "invites" };

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "invites";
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

  const activeTabInfo = TABS.find(t => t.value === activeTab);

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-requests-hub">
      <WolfPageHeader
        title="People & Access"
        subtitle="Manage who can use the platform — review requests, approve access, and create invite codes"
        icon={Inbox}
      />
      <SectionHelper text="Review and approve API key requests and user access requests. Switch tabs to see each category." />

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
              data-testid={`tab-requests-${value}`}
              className="px-3 py-2 rounded-lg text-xs font-mono tracking-wide uppercase transition-all data-[state=active]:shadow-none flex items-center gap-1.5 min-w-0 shrink-0"
              style={{
                color: activeTab === value ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.50)",
                background: activeTab === value ? "rgba(0,229,255,0.12)" : "transparent",
                borderColor: activeTab === value ? "rgba(0,229,255,0.20)" : "transparent",
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        </div>

        {activeTabInfo && (
          <p className="text-sm font-mono mt-3 ml-1" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="text-tab-description">
            {activeTabInfo.description}
          </p>
        )}

        <EmbeddedProvider>
          <TabsContent value="api" className="mt-4">
            <ApiRequests />
          </TabsContent>
          <TabsContent value="access" className="mt-4">
            <AccessRequests />
          </TabsContent>
          <TabsContent value="invites" className="mt-4">
            <AdminInvites />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
