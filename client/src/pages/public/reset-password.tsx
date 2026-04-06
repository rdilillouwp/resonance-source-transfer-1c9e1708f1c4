import { useState } from "react";
import { useLocation } from "wouter";
import { Input } from "@/components/ui/input";
import { Lock, Loader2, CheckCircle2, Eye, EyeOff } from "lucide-react";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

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
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
        <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />
        <div className="relative z-10 text-center space-y-4 px-4">
          <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.55)" }} data-testid="text-no-token">Invalid or missing reset token.</p>
          <button
            className="px-6 py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all hover:opacity-80"
            style={{ background: `${GOLD}0.10)`, border: `1px solid ${GOLD}0.35)`, color: `${GOLD}0.80)` }}
            onClick={() => setLocation("/forgot-password")}
            data-testid="button-request-new"
          >
            Request a new reset link
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
      <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />

      <div className="relative z-10 w-full max-w-sm px-4 animate-in fade-in duration-300">
        <div className="text-center space-y-3 mb-6">
          <div
            className="w-12 h-12 rounded-sm flex items-center justify-center mx-auto"
            style={{
              background: `${GOLD}0.06)`,
              border: `1.5px solid ${GOLD}0.40)`,
              boxShadow: `0 0 20px ${GOLD}0.12)`,
            }}
          >
            <Lock className="w-5 h-5" style={{ color: `${GOLD}0.80)` }} />
          </div>
          <div>
            <div className="font-orbitron text-[11px] tracking-[0.25em] uppercase mb-1" style={{ color: `${GOLD}0.55)` }}>
              URBAN WOLF PROTOCOL
            </div>
            <h1 className="font-orbitron text-lg tracking-wider" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-reset-title">
              SET NEW PASSWORD
            </h1>
          </div>
        </div>

        {success ? (
          <div
            className="rounded-sm p-6 text-center space-y-4"
            style={{ background: PANEL_BG, border: `1px solid rgba(34,197,94,0.25)`, boxShadow: "0 0 30px rgba(34,197,94,0.06)" }}
          >
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "rgba(34,197,94,0.75)" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-reset-success">
              Your password has been reset successfully.
            </p>
            <button
              className="w-full py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all hover:opacity-80"
              style={{
                background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                border: `1px solid ${GOLD}0.45)`,
                color: `${GOLD}0.92)`,
              }}
              onClick={() => setLocation("/login")}
              data-testid="button-go-login"
            >
              SIGN IN
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div
              className="rounded-sm p-6 space-y-4"
              style={{ background: PANEL_BG, border: `1px solid ${GOLD}0.18)`, boxShadow: `0 0 40px ${GOLD}0.06), inset 0 1px 0 ${GOLD}0.08)` }}
            >
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>New Password</label>
                <div className="relative">
                  <Input
                    data-testid="input-reset-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Min. 8 characters"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="pr-10 font-mono text-sm"
                    style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                    autoFocus
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                  >
                    {showPassword
                      ? <EyeOff className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                      : <Eye className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                    }
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>Confirm Password</label>
                <Input
                  data-testid="input-reset-confirm"
                  type={showPassword ? "text" : "password"}
                  placeholder="Confirm password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  className="font-mono text-sm"
                  style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                  required
                  minLength={8}
                />
              </div>

              {error && (
                <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-reset-error">{error}</p>
              )}

              <button
                data-testid="button-reset-submit"
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all disabled:opacity-50"
                style={{
                  background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                  border: `1px solid ${GOLD}0.45)`,
                  color: `${GOLD}0.92)`,
                  boxShadow: `0 0 16px ${GOLD}0.10)`,
                }}
              >
                {loading
                  ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Resetting...</span>
                  : "RESET PASSWORD"
                }
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
