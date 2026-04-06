import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Lock, Mail, Loader2, Eye, EyeOff } from "lucide-react";
import { SiGoogle, SiGithub } from "react-icons/si";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const { login, isAuthenticated } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [needs2FA, setNeeds2FA] = useState(false);

  const { data: oauthProviders } = useQuery<{ google: boolean; github: boolean }>({
    queryKey: ["/api/auth/oauth-providers"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  if (isAuthenticated) {
    setLocation("/");
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const result = await login(email, password, needs2FA ? totpCode : undefined);
    if (result.requires2FA) {
      setNeeds2FA(true);
    } else if (result.error) {
      setError(result.error);
    } else {
      setLocation("/");
    }
    setLoading(false);
  };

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
            <h1 className="font-orbitron text-lg tracking-wider" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-login-title">
              SIGN IN
            </h1>
          </div>
        </div>

        <div
          className="rounded-sm p-6 space-y-4"
          style={{ background: PANEL_BG, border: `1px solid ${GOLD}0.18)`, boxShadow: `0 0 40px ${GOLD}0.06), inset 0 1px 0 ${GOLD}0.08)` }}
        >
          {!needs2FA ? (
            <>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: `${GOLD}0.45)` }} />
                  <Input
                    data-testid="input-login-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="pl-10 font-mono text-sm"
                    style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                    autoFocus
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: `${GOLD}0.45)` }} />
                  <Input
                    data-testid="input-login-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Your password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="pl-10 pr-10 font-mono text-sm"
                    style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                    data-testid="button-toggle-password"
                  >
                    {showPassword
                      ? <EyeOff className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                      : <Eye className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                    }
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>Two-Factor Code</label>
              <Input
                data-testid="input-login-totp"
                type="text"
                placeholder="Enter 6-digit code or recovery code"
                value={totpCode}
                onChange={e => setTotpCode(e.target.value)}
                className="font-mono text-center tracking-widest text-sm"
                style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                autoFocus
                required
                maxLength={20}
              />
              <p className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
                Enter the code from your authenticator app or a recovery code.
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-login-error">{error}</p>
          )}

          <button
            data-testid="button-login-submit"
            type="button"
            disabled={loading}
            onClick={handleSubmit as any}
            className="w-full py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all disabled:opacity-50"
            style={{
              background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
              border: `1px solid ${GOLD}0.45)`,
              color: `${GOLD}0.92)`,
              boxShadow: `0 0 16px ${GOLD}0.10)`,
            }}
          >
            {loading
              ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Signing in...</span>
              : needs2FA ? "VERIFY" : "SIGN IN"
            }
          </button>

          <div className="flex items-center justify-between text-[11px] font-mono pt-1">
            <button
              type="button"
              onClick={() => setLocation("/forgot-password")}
              className="transition-colors hover:opacity-80"
              style={{ color: `${GOLD}0.60)` }}
              data-testid="link-forgot-password"
            >
              Forgot password?
            </button>
            <button
              type="button"
              onClick={() => setLocation("/register")}
              className="transition-colors hover:opacity-80"
              style={{ color: `${GOLD}0.60)` }}
              data-testid="link-register"
            >
              Create account
            </button>
          </div>
        </div>

        {(oauthProviders?.google || oauthProviders?.github) && (
          <div className="space-y-3 mt-4">
            <div className="relative flex items-center">
              <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
              <span className="px-3 text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>or</span>
              <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
            </div>
            <div className="space-y-2">
              {oauthProviders?.google && (
                <button
                  type="button"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                  style={{ background: "rgba(255,255,255,0.04)", border: `1px solid ${GOLD}0.18)`, color: "rgba(229,233,240,0.70)" }}
                  onClick={() => { window.location.href = "/api/auth/oauth/google"; }}
                  data-testid="button-oauth-google"
                >
                  <SiGoogle className="w-4 h-4" /> Sign in with Google
                </button>
              )}
              {oauthProviders?.github && (
                <button
                  type="button"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                  style={{ background: "rgba(255,255,255,0.04)", border: `1px solid ${GOLD}0.18)`, color: "rgba(229,233,240,0.70)" }}
                  onClick={() => { window.location.href = "/api/auth/oauth/github"; }}
                  data-testid="button-oauth-github"
                >
                  <SiGithub className="w-4 h-4" /> Sign in with GitHub
                </button>
              )}
            </div>
          </div>
        )}

        <div className="text-center mt-5">
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="text-[11px] font-mono transition-colors hover:opacity-70"
            style={{ color: "rgba(229,233,240,0.35)" }}
            data-testid="link-back-home"
          >
            Back to home
          </button>
        </div>
      </div>
    </div>
  );
}
