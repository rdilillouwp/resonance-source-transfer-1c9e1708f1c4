import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreditCard, Building2, KeyRound, BarChart3, Tags, Package } from "lucide-react";

import BillingOrgs from "@/pages/admin/billing-orgs";
import BillingKeys from "@/pages/admin/billing-keys";
import BillingUsage from "@/pages/admin/billing-usage";
import BillingPricing from "@/pages/admin/billing-pricing";
import BillingPlans from "@/pages/admin/billing-plans";

const TABS = [
  { value: "orgs", label: "Organizations", icon: Building2 },
  { value: "keys", label: "API Keys", icon: KeyRound },
  { value: "usage", label: "Usage & Billing", icon: BarChart3 },
  { value: "pricing", label: "Pricing", icon: Tags },
  { value: "plans", label: "Plans", icon: Package },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  orgs: "orgs",
  keys: "keys",
  usage: "usage",
  pricing: "pricing",
  plans: "plans",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "orgs";
}

export default function BillingHub() {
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
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-billing-hub">
      <WolfPageHeader
        title="Billing"
        subtitle="Organizations, API keys, usage tracking, and pricing configuration"
        icon={CreditCard}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList
          className="inline-flex h-auto p-1 gap-0.5 rounded-xl"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(0,229,255,0.12)",
          }}
        >
          {TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              data-testid={`tab-billing-${value}`}
              className="px-4 py-2 rounded-lg text-[11px] font-mono tracking-wide uppercase transition-all data-[state=active]:shadow-none whitespace-nowrap flex items-center gap-1.5"
              style={{
                color: activeTab === value ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.35)",
                background: activeTab === value ? "rgba(0,229,255,0.12)" : "transparent",
                borderColor: activeTab === value ? "rgba(0,229,255,0.20)" : "transparent",
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <EmbeddedProvider>
          <TabsContent value="orgs" className="mt-4">
            <BillingOrgs />
          </TabsContent>
          <TabsContent value="keys" className="mt-4">
            <BillingKeys />
          </TabsContent>
          <TabsContent value="usage" className="mt-4">
            <BillingUsage />
          </TabsContent>
          <TabsContent value="pricing" className="mt-4">
            <BillingPricing />
          </TabsContent>
          <TabsContent value="plans" className="mt-4">
            <BillingPlans />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
