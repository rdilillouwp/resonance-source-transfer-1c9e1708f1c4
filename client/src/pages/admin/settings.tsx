import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { KeyRound, Eye, EyeOff, CheckCircle2, DollarSign, Server, Database, Globe, Shield, ShieldCheck, Droplets } from "lucide-react";

export default function AdminSettings() {
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [inputRate, setInputRate] = useState("");
  const [outputRate, setOutputRate] = useState("");
  const [waterRate, setWaterRate] = useState("");

  const { data: pricingData } = useQuery<{ inputPer1m: number; outputPer1m: number; waterLitersPer1m: number }>({
    queryKey: ["/api/admin/settings/pricing"],
    staleTime: 60_000,
  });

  const changePw = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/change-password", { currentPassword, newPassword }),
    onSuccess: () => {
      toast({ title: "Password updated", description: "Your admin password has been changed successfully." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update password", description: err.message, variant: "destructive" });
    },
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast({ title: "Passwords do not match", description: "New password and confirmation must match.", variant: "destructive" });
      return;
    }
    if (newPassword.length < 8) {
      toast({ title: "Password too short", description: "New password must be at least 8 characters.", variant: "destructive" });
      return;
    }
    changePw.mutate();
  }

  const currentInput = Number(pricingData?.inputPer1m ?? 2.5);
  const currentOutput = Number(pricingData?.outputPer1m ?? 10.0);
  const currentWater = Number(pricingData?.waterLitersPer1m ?? 0.5);

  const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2.5 text-sm font-mono text-white/70 placeholder:text-white/35 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-2xl">
      <WolfPageHeader title="Settings" subtitle="Change your admin password and configure API pricing rates for token usage" icon={KeyRound} />
      <SectionHelper text="Change your admin password, adjust pricing rates, and configure system-wide settings." />

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-change-password">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-violet-500/10 border border-violet-500/20">
            <KeyRound className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">Change Admin Password</h3>
            <p className="text-[10px] font-mono text-white/40">Update the password used to access the admin panel</p>
          </div>
        </div>
        <div className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="current-password" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">Current Password</label>
              <div className="relative">
                <input
                  id="current-password"
                  data-testid="input-current-password"
                  type={showCurrent ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  required
                  className={`${inputCls} pr-9`}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/65 transition-colors"
                  data-testid="button-toggle-current-pw"
                  aria-label={showCurrent ? "Hide current password" : "Show current password"}
                >
                  {showCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="new-password" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">New Password</label>
                <div className="relative">
                  <input
                    id="new-password"
                    data-testid="input-new-password"
                    type={showNew ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    required
                    className={`${inputCls} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/65 transition-colors"
                    data-testid="button-toggle-new-pw"
                    aria-label={showNew ? "Hide new password" : "Show new password"}
                  >
                    {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="confirm-password" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">Confirm New Password</label>
                <div className="relative">
                  <input
                    id="confirm-password"
                    data-testid="input-confirm-password"
                    type={showConfirm ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    required
                    className={`${inputCls} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/65 transition-colors"
                    data-testid="button-toggle-confirm-pw"
                    aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirm ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {confirmPassword && newPassword && confirmPassword === newPassword && (
              <div className="flex items-center gap-1.5 text-xs text-green-400 font-mono" data-testid="text-passwords-match">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Passwords match
              </div>
            )}

            {confirmPassword && newPassword && confirmPassword !== newPassword && (
              <div className="flex items-center gap-1.5 text-xs text-red-400/70 font-mono" data-testid="text-passwords-mismatch">
                <Shield className="w-3.5 h-3.5" />
                Passwords do not match
              </div>
            )}

            <Button
              type="submit"
              data-testid="button-change-password"
              disabled={changePw.isPending || !currentPassword || !newPassword || !confirmPassword}
              className="w-full mt-1 font-mono"
            >
              {changePw.isPending ? "Updating..." : "Update Password"}
            </Button>
          </form>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-pricing">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-green-500/10 border border-green-500/20">
            <DollarSign className="w-3.5 h-3.5 text-green-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">API Pricing Rates</h3>
            <p className="text-[10px] font-mono text-white/40">Token pricing used to calculate estimated cost on Usage page</p>
          </div>
        </div>
        <div className="p-5 space-y-4">
          <div className="bg-black/20 rounded-lg border border-white/5 p-3" data-testid="panel-current-rates">
            <div className="text-[9px] font-mono text-white/35 uppercase tracking-wider mb-2">Current Rates</div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <span className="text-[10px] font-mono text-white/45">Input tokens</span>
                <p className="text-lg font-mono font-bold text-green-400/80">${currentInput.toFixed(2)} <span className="text-[10px] text-white/35 font-normal">/1M</span></p>
              </div>
              <div>
                <span className="text-[10px] font-mono text-white/45">Output tokens</span>
                <p className="text-lg font-mono font-bold text-green-400/80">${currentOutput.toFixed(2)} <span className="text-[10px] text-white/35 font-normal">/1M</span></p>
              </div>
              <div>
                <div className="flex items-center gap-1">
                  <Droplets className="w-3 h-3 text-cyan-400/60" />
                  <span className="text-[10px] font-mono text-white/45">Water usage</span>
                </div>
                <p className="text-lg font-mono font-bold text-cyan-400/80">{currentWater.toFixed(2)} <span className="text-[10px] text-white/35 font-normal">L/1M tokens</span></p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="input-rate" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">New Input $/1M</label>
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
              <label htmlFor="output-rate" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">New Output $/1M</label>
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
              <label htmlFor="water-rate" className="text-[10px] font-mono text-white/45 uppercase tracking-wider">Water L/1M Tokens</label>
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
          <p className="text-[10px] font-mono text-white/30">
            Defaults: $2.50 input / $10.00 output per 1M tokens / 0.50 L water per 1M tokens. Actual billed amounts may differ.
          </p>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-protocol-shield">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-amber-500/10 border border-amber-500/20">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">Protocol Shield</h3>
            <p className="text-[10px] font-mono text-white/40">IP protection — send generic prompts to AI, apply proprietary framework server-side</p>
          </div>
        </div>
        <div className="p-5">
          <a href="/admin/protocol-shield" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-mono hover:bg-amber-500/15 transition-colors" data-testid="link-protocol-shield">
            <ShieldCheck className="w-3.5 h-3.5" />
            Open Protocol Shield
          </a>
          <p className="text-[10px] font-mono text-white/35 mt-2">Configure shielded mode and run A/B comparisons between standard and shielded execution modes.</p>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-system-info">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-blue-500/10 border border-blue-500/20">
            <Server className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">System Information</h3>
            <p className="text-[10px] font-mono text-white/40">Runtime environment and status</p>
          </div>
        </div>
        <div className="p-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-black/20 rounded-lg border border-white/5 p-3" data-testid="info-version">
              <div className="flex items-center gap-2 mb-1.5">
                <Shield className="w-3.5 h-3.5 text-white/30" />
                <span className="text-[9px] font-mono text-white/35 uppercase tracking-wider">App Version</span>
              </div>
              <p className="text-sm font-mono font-bold text-white/75">v1.1.0</p>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">RESONANCE Protocol</p>
            </div>
            <div className="bg-black/20 rounded-lg border border-white/5 p-3" data-testid="info-environment">
              <div className="flex items-center gap-2 mb-1.5">
                <Globe className="w-3.5 h-3.5 text-white/30" />
                <span className="text-[9px] font-mono text-white/35 uppercase tracking-wider">Environment</span>
              </div>
              <p className="text-sm font-mono font-bold text-white/75">Production</p>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">Node.js + Express</p>
            </div>
            <div className="bg-black/20 rounded-lg border border-white/5 p-3" data-testid="info-database">
              <div className="flex items-center gap-2 mb-1.5">
                <Database className="w-3.5 h-3.5 text-white/30" />
                <span className="text-[9px] font-mono text-white/35 uppercase tracking-wider">Database</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-green-400/60 animate-pulse" />
                <p className="text-sm font-mono font-bold text-green-400/70">Connected</p>
              </div>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">PostgreSQL</p>
            </div>
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-developer-tools">
        <div className="px-5 py-3.5 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-blue-500/10 border border-blue-500/20">
            <Server className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-white/70">Developer Tools</h3>
            <p className="text-[10px] font-mono text-white/40">Testing and diagnostic utilities</p>
          </div>
        </div>
        <div className="p-5">
          <a href="/test-run" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-mono hover:bg-blue-500/15 transition-colors" data-testid="link-runtime-test">
            <Server className="w-3.5 h-3.5" />
            Runtime Test
          </a>
          <p className="text-[10px] font-mono text-white/35 mt-2">Execute a diagnostic runtime test to verify system configuration and connectivity.</p>
        </div>
      </div>
    </div>
  );
}
