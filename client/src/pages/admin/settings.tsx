import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { KeyRound, Eye, EyeOff, CheckCircle2, DollarSign } from "lucide-react";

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

  const { data: pricingData } = useQuery<{ inputPer1m: number; outputPer1m: number }>({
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
    onError: (err: any) => {
      toast({ title: "Failed to update password", description: err.message, variant: "destructive" });
    },
  });

  const savePricing = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/settings/pricing", {
        inputPer1m: parseFloat(inputRate || String(pricingData?.inputPer1m ?? 2.5)),
        outputPer1m: parseFloat(outputRate || String(pricingData?.outputPer1m ?? 10.0)),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/settings/pricing"] });
      toast({ title: "Pricing saved", description: "API pricing rates have been updated." });
    },
    onError: (err: any) => {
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Manage admin account configuration.</p>
      </div>

      <Card className="max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            <CardTitle className="text-base">Change Admin Password</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Update the password used to access the admin panel. The new password will also work as an invite code.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="current-password" className="text-xs">Current Password</Label>
              <div className="relative">
                <Input
                  id="current-password"
                  data-testid="input-current-password"
                  type={showCurrent ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  required
                  className="pr-9 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  data-testid="button-toggle-current-pw"
                >
                  {showCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-password" className="text-xs">New Password</Label>
              <div className="relative">
                <Input
                  id="new-password"
                  data-testid="input-new-password"
                  type={showNew ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  required
                  className="pr-9 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  data-testid="button-toggle-new-pw"
                >
                  {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-password" className="text-xs">Confirm New Password</Label>
              <div className="relative">
                <Input
                  id="confirm-password"
                  data-testid="input-confirm-password"
                  type={showConfirm ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  required
                  className="pr-9 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  data-testid="button-toggle-confirm-pw"
                >
                  {showConfirm ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {confirmPassword && newPassword && confirmPassword === newPassword && (
              <div className="flex items-center gap-1.5 text-xs text-green-500">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Passwords match
              </div>
            )}

            <Button
              type="submit"
              data-testid="button-change-password"
              disabled={changePw.isPending || !currentPassword || !newPassword || !confirmPassword}
              className="w-full mt-2"
            >
              {changePw.isPending ? "Updating..." : "Update Password"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" />
            <CardTitle className="text-base">API Pricing Rates</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Token pricing used to calculate estimated cost on the Usage page. Rates are per 1 million tokens.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="input-rate" className="text-xs">Input tokens $/1M</Label>
                <Input
                  id="input-rate"
                  data-testid="input-pricing-input-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  value={inputRate !== "" ? inputRate : (pricingData?.inputPer1m ?? "")}
                  onChange={e => setInputRate(e.target.value)}
                  placeholder="2.50"
                  className="text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="output-rate" className="text-xs">Output tokens $/1M</Label>
                <Input
                  id="output-rate"
                  data-testid="input-pricing-output-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  value={outputRate !== "" ? outputRate : (pricingData?.outputPer1m ?? "")}
                  onChange={e => setOutputRate(e.target.value)}
                  placeholder="10.00"
                  className="text-sm"
                />
              </div>
            </div>
            <Button
              data-testid="button-save-pricing"
              disabled={savePricing.isPending}
              onClick={() => savePricing.mutate()}
              className="w-full"
            >
              {savePricing.isPending ? "Saving..." : "Save Rates"}
            </Button>
            <p className="text-[11px] text-muted-foreground/50">
              Defaults: $2.50 input / $10.00 output per 1M tokens. Actual billed amounts may differ.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
