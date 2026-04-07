import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Lock, Loader2, CheckCircle2, Eye, EyeOff } from "lucide-react";

export default function ResetPasswordPage() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Reset failed.");
      } else {
        setSuccess(true);
      }
    } catch {
      setError("Connection error. Please try again.");
    }
    setLoading(false);
  };

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060910" }}>
        <div className="text-center space-y-4">
          <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.6)" }} data-testid="text-no-token">Invalid or missing reset token.</p>
          <Button variant="outline" className="font-mono text-xs" onClick={() => setLocation("/forgot-password")} data-testid="button-request-new">
            Request a new reset link
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "#060910" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
      </div>

      <div className="relative z-10 w-full max-w-sm space-y-6 px-4 animate-in fade-in duration-300">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center mx-auto shadow-[0_0_20px_rgba(0,229,255,0.2)]">
            <Lock className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-reset-title">
              Set New Password
            </h1>
          </div>
        </div>

        {success ? (
          <div className="rounded-xl p-6 text-center space-y-4" style={{ background: "rgba(6,9,16,0.85)", border: "1px solid rgba(34,197,94,0.2)" }}>
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "rgba(34,197,94,0.7)" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-reset-success">
              Your password has been reset successfully.
            </p>
            <Button
              className="w-full"
              onClick={() => setLocation("/login")}
              data-testid="button-go-login"
            >
              Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl p-6" style={{ background: "rgba(6,9,16,0.85)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase text-muted-foreground">New Password</label>
              <div className="relative">
                <Input
                  data-testid="input-reset-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Min. 8 characters"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="pr-10 bg-black/50 font-mono"
                  autoFocus
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  {showPassword ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase text-muted-foreground">Confirm Password</label>
              <Input
                data-testid="input-reset-confirm"
                type={showPassword ? "text" : "password"}
                placeholder="Confirm password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                className="bg-black/50 font-mono"
                required
                minLength={8}
              />
            </div>

            {error && (
              <p className="text-xs text-destructive font-mono" data-testid="text-reset-error">{error}</p>
            )}

            <Button
              data-testid="button-reset-submit"
              type="submit"
              disabled={loading}
              className="w-full hover-elevate shadow-lg shadow-primary/20"
            >
              {loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Resetting...</> : "Reset Password"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
