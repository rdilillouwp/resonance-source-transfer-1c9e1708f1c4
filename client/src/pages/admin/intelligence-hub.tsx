import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Brain, Cpu, Layers, GitMerge, Radar, Activity, Scale, FileSearch } from "lucide-react";
import { SectionHelper } from "@/components/section-helper";

import EmergenceControl from "@/pages/admin/emergence";
import SymbolIntelligence from "@/pages/admin/symbol-intelligence";
import CrossRunRegistry from "@/pages/admin/cross-run-registry";
import BehavioralResonance from "@/pages/admin/behavioral-resonance";
import ResonancePatterns from "@/pages/admin/resonance-patterns";
import EvidenceCredibility from "@/pages/admin/evidence-credibility";
import EvidenceConflicts from "@/pages/admin/evidence-conflicts";

const TABS = [
  { value: "emergence", label: "New Patterns", icon: Cpu, description: "Patterns the AI started doing on its own — track and approve or contain them" },
  { value: "symbols", label: "Symbols", icon: Layers, description: "Which symbols appear most often and how users interact with them" },
  { value: "cross-run", label: "Across Users", icon: GitMerge, description: "Patterns that keep showing up across multiple sessions" },
  { value: "behavioral", label: "Behavior", icon: Radar, description: "How users engage with session results — clicks, saves, shares, and research backing" },
  { value: "patterns", label: "Trends", icon: Activity, description: "How behavioral patterns change and develop over time" },
  { value: "evidence", label: "Evidence", icon: FileSearch, description: "Score and verify the credibility of evidence used in sessions" },
  { value: "conflicts", label: "Conflicts", icon: Scale, description: "When two pieces of evidence contradict each other — review and resolve" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  emergence: "emergence",
  symbols: "symbols",
  "cross-run": "cross-run",
  behavioral: "behavioral",
  patterns: "patterns",
  evidence: "evidence",
  conflicts: "conflicts",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "emergence";
}

export default function IntelligenceHub({ embedded }: { embedded?: boolean } = {}) {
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
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-intelligence-hub">
      {!embedded && <WolfPageHeader
        title="Patterns & Trends"
        subtitle="Emerging patterns, behaviors, and analysis across all your runs"
        icon={Brain}
      />}
      <SectionHelper text="Explore emerging patterns, symbol analysis, behavior trends, and evidence quality across all runs" />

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
                data-testid={`tab-intel-${value}`}
                className="px-3 py-2 rounded-lg text-xs font-mono tracking-wide uppercase transition-all data-[state=active]:shadow-none whitespace-nowrap flex items-center gap-1.5"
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
          <p className="text-sm font-mono mt-3 ml-1" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="text-intel-tab-description">
            {activeTabInfo.description}
          </p>
        )}

        <EmbeddedProvider>
          <TabsContent value="emergence" className="mt-4">
            <EmergenceControl />
          </TabsContent>
          <TabsContent value="symbols" className="mt-4">
            <SymbolIntelligence />
          </TabsContent>
          <TabsContent value="cross-run" className="mt-4">
            <CrossRunRegistry />
          </TabsContent>
          <TabsContent value="behavioral" className="mt-4">
            <BehavioralResonance />
          </TabsContent>
          <TabsContent value="patterns" className="mt-4">
            <ResonancePatterns />
          </TabsContent>
          <TabsContent value="evidence" className="mt-4">
            <EvidenceCredibility />
          </TabsContent>
          <TabsContent value="conflicts" className="mt-4">
            <EvidenceConflicts />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
