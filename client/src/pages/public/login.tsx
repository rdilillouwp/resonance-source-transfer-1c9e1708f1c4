import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Lock, Mail, Loader2, Eye, EyeOff } from "lucide-react";
import { SiGoogle, SiGithub } from "react-icons/si";
import { CodexGyroCone } from "@/components/resonance/CodexGyroCone";
import { CodexPanel, CodexInput, CodexButton } from "@/components/codex/CodexUI";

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

        {/* ── Cone Header ── */}
        <div className="text-center mb-6">
          <div className="flex justify-center mb-4">
            <CodexGyroCone size={120} runState="idle" />
          </div>
          <div className="font-orbitron text-[10px] tracking-[0.30em] uppercase mb-1" style={{ color: `${GOLD}0.45)` }}>
            URBAN WOLF PROTOCOL
          </div>
          <h1
            className="font-orbitron text-xl font-bold tracking-[0.14em] uppercase"
            style={{ color: "rgba(229,233,240,0.92)", textShadow: `0 0 24px ${GOLD}0.10)` }}
            data-testid="text-login-title"
          >
            SIGN IN
          </h1>
          <p className="font-mono text-[10px] mt-1" style={{ color: `${GOLD}0.35)` }}>
            CODEX DECISION ENGINE
          </p>
        </div>

        <CodexPanel className="p-6 space-y-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            {!needs2FA ? (
              <>
                <CodexInput
                  label="Email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  icon={<Mail className="w-3.5 h-3.5" />}
                  autoFocus
                  required
                  data-testid="input-login-email"
                />
                <div className="space-y-1">
                  <label className="block font-mono text-[9px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.50)` }}>Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: `${GOLD}0.45)` }} />
                    <input
                      data-testid="input-login-password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Your password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                      className="w-full font-mono text-sm transition-all duration-200"
                      style={{
                        background: "rgba(4,6,9,0.80)",
                        border: `1px solid ${GOLD}0.22)`,
                        borderRadius: "2px",
                        color: "rgba(229,233,240,0.88)",
                        padding: "8px 36px 8px 36px",
                        outline: "none",
                      }}
                      onFocus={e => {
                        e.currentTarget.style.borderColor = `${GOLD}0.45)`;
                        e.currentTarget.style.boxShadow = `0 0 0 1px ${GOLD}0.15)`;
                      }}
                      onBlur={e => {
                        e.currentTarget.style.borderColor = `${GOLD}0.22)`;
                        e.currentTarget.style.boxShadow = "none";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2"
                      data-testid="button-toggle-password"
                    >
                      {showPassword
                        ? <EyeOff className="w-3.5 h-3.5" style={{ color: `${GOLD}0.40)` }} />
                        : <Eye className="w-3.5 h-3.5" style={{ color: `${GOLD}0.40)` }} />
                      }
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <CodexInput
                label="Two-Factor Code"
                type="text"
                placeholder="Enter 6-digit code or recovery code"
                value={totpCode}
                onChange={e => setTotpCode(e.target.value)}
                autoFocus
                required
                maxLength={20}
                data-testid="input-login-totp"
              />
            )}

            {error && (
              <p className="text-[11px] font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-login-error">
                {error}
              </p>
            )}

            <CodexButton
              variant="primary"
              size="md"
              type="submit"
              disabled={loading}
              className="w-full"
              data-testid="button-login-submit"
            >
              {loading ? (
                <><Loader2 className="w-4 h-4 animate-spin" />Signing in...</>
              ) : needs2FA ? "VERIFY" : "SIGN IN"}
            </CodexButton>

            <div className="flex items-center justify-between text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setLocation("/forgot-password")}
                className="transition-colors hover:opacity-80"
                style={{ color: `${GOLD}0.55)` }}
                data-testid="link-forgot-password"
              >
                Forgot password?
              </button>
              <button
                type="button"
                onClick={() => setLocation("/register")}
                className="transition-colors hover:opacity-80"
                style={{ color: `${GOLD}0.55)` }}
                data-testid="link-register"
              >
                Create account
              </button>
            </div>
          </form>

          {(oauthProviders?.google || oauthProviders?.github) && (
            <div className="space-y-3">
              <div className="relative flex items-center">
                <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
                <span className="px-3 text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.28)" }}>or</span>
                <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
              </div>
              <div className="space-y-2">
                {oauthProviders?.google && (
                  <button
                    type="button"
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                    style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${GOLD}0.16)`, color: "rgba(229,233,240,0.65)" }}
                    onClick={() => { window.location.href = "/api/auth/oauth/google"; }}
                    data-testid="button-oauth-google"
                  >
                    <SiGoogle className="w-3.5 h-3.5" /> Sign in with Google
                  </button>
                )}
                {oauthProviders?.github && (
                  <button
                    type="button"
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                    style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${GOLD}0.16)`, color: "rgba(229,233,240,0.65)" }}
                    onClick={() => { window.location.href = "/api/auth/oauth/github"; }}
                    data-testid="button-oauth-github"
                  >
                    <SiGithub className="w-3.5 h-3.5" /> Sign in with GitHub
                  </button>
                )}
              </div>
            </div>
          )}
        </CodexPanel>

        <div className="text-center mt-5">
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="text-[11px] font-mono transition-colors hover:opacity-70"
            style={{ color: "rgba(229,233,240,0.30)" }}
            data-testid="link-back-home"
          >
            ← Back to home
          </button>
        </div>

        {/* Footer tagline */}
        <div className="text-center mt-4">
          <p className="font-mono text-[9px] italic" style={{ color: "rgba(229,233,240,0.18)" }}>
            "Intelligence has architecture. This is its shape."
          </p>
        </div>
      </div>
    </div>
  );
}
