import { useState, useEffect } from "react";
import { WolfPageHeader, EmbeddedProvider } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Brain, Cpu, Layers, GitMerge, Radar, Activity, Scale, FileSearch, List } from "lucide-react";

import EmergenceControl from "@/pages/admin/emergence";
import SymbolIntelligence from "@/pages/admin/symbol-intelligence";
import CrossRunRegistry from "@/pages/admin/cross-run-registry";
import BehavioralResonance from "@/pages/admin/behavioral-resonance";
import ResonancePatterns from "@/pages/admin/resonance-patterns";
import EvidenceCredibility from "@/pages/admin/evidence-credibility";
import EvidenceConflicts from "@/pages/admin/evidence-conflicts";
import Protocols from "@/pages/protocols";

const TABS = [
  { value: "emergence", label: "Emergence", icon: Cpu },
  { value: "symbols", label: "Symbols", icon: Layers },
  { value: "cross-run", label: "Cross-Run", icon: GitMerge },
  { value: "behavioral", label: "Behavioral", icon: Radar },
  { value: "patterns", label: "Patterns", icon: Activity },
  { value: "credibility", label: "Credibility", icon: FileSearch },
  { value: "conflicts", label: "Conflicts", icon: Scale },
  { value: "protocols", label: "Protocols", icon: List },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  emergence: "emergence",
  symbols: "symbols",
  "cross-run": "cross-run",
  behavioral: "behavioral",
  patterns: "patterns",
  credibility: "credibility",
  conflicts: "conflicts",
  protocols: "protocols",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "emergence";
}

export default function IntelligenceHub() {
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
    <div className="space-y-6 animate-in fade-in duration-500" data-testid="page-intelligence-hub">
      <WolfPageHeader
        title="Intelligence"
        subtitle="Emergence detection, symbol analysis, behavioral patterns, and evidence review"
        icon={Brain}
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
                data-testid={`tab-intel-${value}`}
                className="px-3 py-2 rounded-lg text-[11px] font-mono tracking-wide uppercase transition-all data-[state=active]:shadow-none whitespace-nowrap flex items-center gap-1.5"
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
        </div>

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
          <TabsContent value="credibility" className="mt-4">
            <EvidenceCredibility />
          </TabsContent>
          <TabsContent value="conflicts" className="mt-4">
            <EvidenceConflicts />
          </TabsContent>
          <TabsContent value="protocols" className="mt-4">
            <Protocols />
          </TabsContent>
        </EmbeddedProvider>
      </Tabs>
    </div>
  );
}
