import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreditCard, Building2, KeyRound, BarChart3, Tags, Package } from "lucide-react";

import BillingOrgs from "@/pages/admin/billing-orgs";
import BillingKeys from "@/pages/admin/billing-keys";
import BillingUsage from "@/pages/admin/billing-usage";
import BillingPricing from "@/pages/admin/billing-pricing";
import BillingPlans from "@/pages/admin/billing-plans";
import BillingRunPacks from "@/pages/admin/billing-run-packs";

const TABS = [
  { value: "orgs", label: "Organizations", icon: Building2, description: "Companies and teams that have access to the API" },
  { value: "keys", label: "API Keys", icon: KeyRound, description: "Active API keys and their usage status" },
  { value: "usage", label: "Usage & Billing", icon: BarChart3, description: "Token consumption and cost tracking by organization" },
  { value: "run-packs", label: "Run Packs", icon: Package, description: "Manage run packs available for purchase — each pack adds run credits to user account balances" },
  { value: "pricing", label: "Pricing & Credits", icon: Tags, description: "Credit packs, run-mode pricing, and token cost configuration" },
  { value: "plans", label: "Legacy Plans", icon: Package, description: "Legacy subscription plan configuration (deprecated — credit packs replace this)" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  orgs: "orgs",
  keys: "keys",
  usage: "usage",
  "run-packs": "run-packs",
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
        subtitle="Manage organizations, issue API keys, set pricing tiers, and track usage-based billing"
        icon={CreditCard}
      />
      <SectionHelper text="Manage organizations, API keys, view usage reports, and configure pricing plans." />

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
                data-testid={`tab-billing-${value}`}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
              >
                <Icon className="w-4 h-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {(() => {
          const activeTabInfo = TABS.find(t => t.value === activeTab);
          return activeTabInfo ? (
            <p className="text-sm font-mono mt-3 ml-1" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="text-billing-tab-description">
              {activeTabInfo.description}
            </p>
          ) : null;
        })()}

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
          <TabsContent value="run-packs" className="mt-4">
            <BillingRunPacks />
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
