import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { KeyRound, DollarSign, Server, Database, Globe, Shield, ShieldCheck, Droplets, GitCommit, ChevronDown, ChevronUp } from "lucide-react";

interface VersionInfo {
  gitSha: string;
  buildTimestamp: string;
  migrationVersion: string;
  terminalOutcomeMode: string;
  synthesisFlags: Record<string, string>;
  fetchedAt?: string;
}

export default function AdminSettings({ embedded }: { embedded?: boolean } = {}) {
  const { toast } = useToast();

  const [inputRate, setInputRate] = useState("");
  const [outputRate, setOutputRate] = useState("");
  const [waterRate, setWaterRate] = useState("");
  const [showVersionDetail, setShowVersionDetail] = useState(false);

  const { data: versionData, isLoading: versionLoading } = useQuery<VersionInfo>({
    queryKey: ["/api/diagnostics/version"],
    staleTime: 120_000,
  });

  const { data: pricingData } = useQuery<{ inputPer1m: number; outputPer1m: number; waterLitersPer1m: number }>({
    queryKey: ["/api/admin/settings/pricing"],
    staleTime: 60_000,
  });

  const savePricing = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/settings/pricing", {
        inputPer1m: parseFloat(inputRate || String(pricingData?.inputPer1m ?? 2.5)),
        outputPer1m: parseFloat(outputRate || String(pricingData?.outputPer1m ?? 10.0)),
        waterLitersPer1m: parseFloat(waterRate || String(pricingData?.waterLitersPer1m ?? 0.5)),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/settings/pricing"] });
      toast({ title: "Pricing saved", description: "API pricing rates have been updated." });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to save pricing", description: err.message, variant: "destructive" });
    },
  });

  const currentInput = Number(pricingData?.inputPer1m ?? 2.5);
  const currentOutput = Number(pricingData?.outputPer1m ?? 10.0);
  const currentWater = Number(pricingData?.waterLitersPer1m ?? 0.5);

  const inputCls = "bg-white/[0.04] border rounded-md px-3 py-2.5 text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-amber-500/30 transition-colors w-full";

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-2xl">
      {!embedded && <WolfPageHeader title="Settings" subtitle="Configure API pricing rates and system settings" icon={KeyRound} />}
      <SectionHelper text="Adjust pricing rates and configure system-wide settings. Manage your account password and 2FA from the Profile page." />

      <div className="bg-card rounded-xl overflow-hidden" data-testid="panel-account-security">
        <div className="px-5 py-3.5 border-b flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-violet-500/10 border border-violet-500/20">
            <Shield className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Account Security</h3>
            <p className="text-xs text-muted-foreground">Password management and 2FA are available on the Profile page</p>
          </div>
        </div>
        <div className="p-5">
          <a href="/profile" className="text-sm font-mono text-cyan-400 hover:underline" data-testid="link-profile-security">
            Go to Profile to manage password and two-factor authentication &rarr;
          </a>
        </div>
      </div>

      <div className="bg-card rounded-xl overflow-hidden" data-testid="panel-pricing">
        <div className="px-5 py-3.5 border-b flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-green-500/10 border border-green-500/20">
            <DollarSign className="w-3.5 h-3.5 text-green-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">API Pricing Rates</h3>
            <p className="text-xs text-muted-foreground">Token pricing used to calculate estimated cost on Usage page</p>
          </div>
        </div>
        <div className="p-5 space-y-4">
          <div className="bg-background rounded-lg border p-3" data-testid="panel-current-rates">
            <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-2">Current Rates</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <span className="text-xs font-mono text-muted-foreground">Input tokens</span>
                <p className="text-lg font-mono font-bold text-green-400/80">${currentInput.toFixed(2)} <span className="text-xs text-muted-foreground font-normal">/1M</span></p>
              </div>
              <div>
                <span className="text-xs font-mono text-muted-foreground">Output tokens</span>
                <p className="text-lg font-mono font-bold text-green-400/80">${currentOutput.toFixed(2)} <span className="text-xs text-muted-foreground font-normal">/1M</span></p>
              </div>
              <div>
                <div className="flex items-center gap-1">
                  <Droplets className="w-3 h-3 text-cyan-400/60" />
                  <span className="text-xs font-mono text-muted-foreground">Water usage</span>
                </div>
                <p className="text-lg font-mono font-bold text-cyan-400/80">{currentWater.toFixed(2)} <span className="text-xs text-muted-foreground font-normal">L/1M tokens</span></p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="input-rate" className="text-xs font-mono text-muted-foreground uppercase tracking-wider">New Input $/1M</label>
              <input
                id="input-rate"
                data-testid="input-pricing-input-rate"
                type="number"
                step="0.01"
                min="0"
                value={inputRate !== "" ? inputRate : ""}
                onChange={e => setInputRate(e.target.value)}
                placeholder={currentInput.toFixed(2)}
                className={inputCls}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="output-rate" className="text-xs font-mono text-muted-foreground uppercase tracking-wider">New Output $/1M</label>
              <input
                id="output-rate"
                data-testid="input-pricing-output-rate"
                type="number"
                step="0.01"
                min="0"
                value={outputRate !== "" ? outputRate : ""}
                onChange={e => setOutputRate(e.target.value)}
                placeholder={currentOutput.toFixed(2)}
                className={inputCls}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="water-rate" className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Water L/1M Tokens</label>
              <input
                id="water-rate"
                data-testid="input-pricing-water-rate"
                type="number"
                step="0.01"
                min="0"
                value={waterRate !== "" ? waterRate : ""}
                onChange={e => setWaterRate(e.target.value)}
                placeholder={currentWater.toFixed(2)}
                className={inputCls}
              />
            </div>
          </div>
          <Button
            data-testid="button-save-pricing"
            disabled={savePricing.isPending}
            onClick={() => savePricing.mutate()}
            className="w-full font-mono"
          >
            {savePricing.isPending ? "Saving..." : "Save Rates"}
          </Button>
          <p className="text-xs font-mono text-muted-foreground">
            Defaults: $2.50 input / $10.00 output per 1M tokens / 0.50 L water per 1M tokens. Actual billed amounts may differ.
          </p>
        </div>
      </div>

      <div className="bg-card rounded-xl overflow-hidden" data-testid="panel-protocol-shield">
        <div className="px-5 py-3.5 border-b flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-amber-500/10 border border-amber-500/20">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Protocol Shield</h3>
            <p className="text-xs text-muted-foreground">IP protection: send generic prompts to AI, apply proprietary framework server-side</p>
          </div>
        </div>
        <div className="p-5">
          <a href="/admin/settings#protection" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-mono hover:bg-amber-500/15 transition-colors" data-testid="link-protocol-shield">
            <ShieldCheck className="w-3.5 h-3.5" />
            Open Protocol Shield
          </a>
          <p className="text-xs font-mono text-muted-foreground mt-2">Configure shielded mode and run A/B comparisons between standard and shielded execution modes.</p>
        </div>
      </div>

      <div className="bg-card rounded-xl overflow-hidden" data-testid="panel-system-info">
        <div className="px-5 py-3.5 border-b flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-blue-500/10 border border-blue-500/20">
            <Server className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">System Information</h3>
            <p className="text-xs text-muted-foreground">Runtime environment and deploy identity</p>
          </div>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-background rounded-lg border p-3" data-testid="info-version">
              <div className="flex items-center gap-2 mb-1.5">
                <Shield className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">App Version</span>
              </div>
              <p className="text-sm font-mono font-bold text-foreground">v1.1.0</p>
              <p className="text-xs font-mono text-muted-foreground mt-0.5">RESONANCE Protocol</p>
            </div>
            <div className="bg-background rounded-lg border p-3" data-testid="info-environment">
              <div className="flex items-center gap-2 mb-1.5">
                <Globe className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Environment</span>
              </div>
              <p className="text-sm font-mono font-bold text-foreground">Production</p>
              <p className="text-xs font-mono text-muted-foreground mt-0.5">Node.js + Express</p>
            </div>
            <div className="bg-background rounded-lg border p-3" data-testid="info-database">
              <div className="flex items-center gap-2 mb-1.5">
                <Database className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Database</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-green-400/60 animate-pulse" />
                <p className="text-sm font-mono font-bold text-green-400/70">Connected</p>
              </div>
              <p className="text-xs font-mono text-muted-foreground mt-0.5">PostgreSQL</p>
            </div>
          </div>

          {/* Task #1670 — Deploy identity badge */}
          <div className="bg-background rounded-lg border p-3" data-testid="panel-deploy-identity">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <GitCommit className="w-3.5 h-3.5 text-cyan-400/70" />
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Deploy Identity</span>
              </div>
              <button
                data-testid="button-toggle-version-detail"
                onClick={() => setShowVersionDetail(v => !v)}
                className="text-xs font-mono text-cyan-400/60 hover:text-cyan-400/90 flex items-center gap-1 transition-colors"
                title={showVersionDetail ? "Collapse" : "Show full details"}
              >
                {showVersionDetail ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {showVersionDetail ? "Collapse" : "Details"}
              </button>
            </div>

            {versionLoading ? (
              <div className="text-xs font-mono text-muted-foreground/60 animate-pulse" data-testid="version-loading">Loading…</div>
            ) : versionData ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-x-6 gap-y-1.5">
                  <div data-testid="info-git-sha">
                    <span className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider">SHA </span>
                    <span className="text-xs font-mono text-cyan-300/80 select-all" title={versionData.gitSha}>
                      {versionData.gitSha === "unknown" ? "unknown" : versionData.gitSha.slice(0, 8)}
                    </span>
                  </div>
                  <div data-testid="info-migration-version">
                    <span className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider">Migration </span>
                    <span className="text-xs font-mono text-cyan-300/80">
                      {versionData.migrationVersion}
                    </span>
                  </div>
                  <div data-testid="info-terminal-outcome-mode">
                    <span className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider">Dispatch </span>
                    <span className="text-xs font-mono text-cyan-300/80">{versionData.terminalOutcomeMode}</span>
                  </div>
                </div>

                {showVersionDetail && (
                  <div className="mt-2 pt-2 border-t space-y-1.5" data-testid="panel-version-detail">
                    <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-1">Build Details</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <div>
                        <span className="text-xs font-mono text-muted-foreground/60">Full SHA: </span>
                        <span className="text-xs font-mono text-muted-foreground select-all break-all" data-testid="text-full-git-sha">{versionData.gitSha}</span>
                      </div>
                      <div>
                        <span className="text-xs font-mono text-muted-foreground/60">Built at: </span>
                        <span className="text-xs font-mono text-muted-foreground" data-testid="text-build-timestamp">
                          {new Date(versionData.buildTimestamp).toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-1">Synthesis Flags</div>
                      <div className="flex flex-wrap gap-1.5" data-testid="list-synthesis-flags">
                        {Object.entries(versionData.synthesisFlags).map(([key, val]) => {
                          const active = ["1", "true", "on", "yes"].includes(String(val).trim().toLowerCase());
                          return (
                            <span
                              key={key}
                              data-testid={`flag-${key.toLowerCase()}`}
                              className={`text-xs font-mono px-2 py-0.5 rounded border ${active ? "bg-emerald-500/10 text-emerald-400/80 border-emerald-500/20" : "bg-card/50 text-muted-foreground/60 border"}`}
                            >
                              {key.replace(/_/g, " ")}
                              {active ? " ✓" : ""}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs font-mono text-muted-foreground/60" data-testid="version-unavailable">Unable to fetch deploy identity.</div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-card rounded-xl overflow-hidden" data-testid="panel-developer-tools">
        <div className="px-5 py-3.5 border-b flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-blue-500/10 border border-blue-500/20">
            <Server className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Developer Tools</h3>
            <p className="text-xs text-muted-foreground">Testing and diagnostic utilities</p>
          </div>
        </div>
        <div className="p-5">
          <a href="/admin/test-run" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-mono hover:bg-blue-500/15 transition-colors" data-testid="link-runtime-test">
            <Server className="w-3.5 h-3.5" />
            Runtime Test
          </a>
          <p className="text-xs font-mono text-muted-foreground mt-2">Execute a diagnostic runtime test to verify system configuration and connectivity.</p>
        </div>
      </div>
    </div>
  );
}
