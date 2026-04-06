/**
 * CodexLogin — v2 access terminal authentication screen.
 * DO NOT mutate original login.tsx.
 */
import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Lock, Mail, Loader2, Eye, EyeOff, AlertCircle } from "lucide-react";
import { SiGoogle, SiGithub } from "react-icons/si";
import { CodexButton, CodexInput, WolfGearMark } from "../design-system";

const GOLD = "rgba(207,164,92,";

export default function CodexLogin() {
  const [, setLocation] = useLocation();
  const { login, isAuthenticated } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4"
      style={{ background: "#040609" }}
      data-testid="page-login"
    >
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 0, background: "radial-gradient(ellipse at 50% 30%, rgba(207,164,92,0.04) 0%, transparent 60%)" }} />

      {/* Wordmark */}
      <div className="flex flex-col items-center mb-8 relative z-10">
        <WolfGearMark size={52} />
        <div className="mt-3 text-center">
          <div className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.45)` }}>
            URBAN WOLF PROTOCOL
          </div>
          <div className="font-orbitron text-xl font-bold tracking-[0.22em] mt-0.5" style={{ color: `${GOLD}0.95)`, textShadow: `0 0 28px ${GOLD}0.20)` }}>
            RESONANCE
          </div>
          <div className="font-mono text-[8px] tracking-[0.18em] uppercase mt-1 italic" style={{ color: `${GOLD}0.22)` }}>
            VERITAS OMNIA VINCIT
          </div>
        </div>
      </div>

      {/* Auth panel */}
      <div className="relative z-10 w-full max-w-md">
        <div
          className="relative"
          style={{
            background: "linear-gradient(160deg, #0d1018 0%, #07090e 100%)",
            border: `1px solid ${GOLD}0.20)`,
            boxShadow: `inset 0 1px 0 ${GOLD}0.08), 0 0 40px rgba(207,164,92,0.06), 0 24px 64px rgba(0,0,0,0.90)`,
          }}
        >
          {/* Corner brackets */}
          <span style={{ position: "absolute", top: 0, left: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.45)`, borderLeft: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", top: 0, right: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.45)`, borderRight: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", bottom: 0, left: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.45)`, borderLeft: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", bottom: 0, right: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.45)`, borderRight: `2px solid ${GOLD}0.45)` }} />

          {/* Header strip */}
          <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: `${GOLD}0.03)` }}>
            <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-mono text-[9px] uppercase tracking-[0.24em]" style={{ color: `${GOLD}0.50)` }}>
              ACCESS TERMINAL
            </span>
            <div className="ml-auto flex items-center gap-1">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: `${GOLD}0.60)` }} />
              <span className="font-mono text-[8px] tracking-widest uppercase" style={{ color: `${GOLD}0.40)` }}>SECURE</span>
            </div>
          </div>

          {/* Form */}
          <div className="px-6 py-6 space-y-5">
            <form onSubmit={handleSubmit} className="space-y-4" data-testid="form-login">
              {!needs2FA ? (
                <>
                  <CodexInput
                    label="Email Address"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="operative@domain.com"
                    autoComplete="email"
                    icon={<Mail className="w-3.5 h-3.5" />}
                    data-testid="input-login-email"
                    autoFocus
                    required
                  />
                  <div className="space-y-1">
                    <label className="block font-mono text-[9px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.50)` }}>
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: `${GOLD}0.45)` }} />
                      <input
                        data-testid="input-login-password"
                        type={showPassword ? "text" : "password"}
                        placeholder="••••••••"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        required
                        autoComplete="current-password"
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
                <div
                  className="flex items-start gap-2 rounded-sm p-3"
                  style={{ background: "rgba(220,38,38,0.08)", border: "1px solid rgba(220,38,38,0.25)" }}
                  data-testid="alert-login-error"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="font-mono text-[11px] text-red-300/80">{error}</span>
                </div>
              )}

              <CodexButton
                type="submit"
                variant="primary"
                size="md"
                disabled={loading}
                className="w-full justify-center mt-2"
                data-testid="button-login-submit"
              >
                {loading ? (
                  <><Loader2 className="w-3.5 h-3.5 animate-spin" />AUTHENTICATING…</>
                ) : needs2FA ? "VERIFY" : "AUTHENTICATE"}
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
                  Create account →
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
          </div>

          {/* Footer strip */}
          <div className="px-5 py-2 flex items-center justify-between" style={{ borderTop: `1px solid ${GOLD}0.07)`, background: `${GOLD}0.02)` }}>
            <span className="font-mono text-[8px] uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.15)" }}>
              URBAN WOLF PROTOCOL: RESONANCE
            </span>
            <span className="font-mono text-[8px] uppercase tracking-widest italic" style={{ color: "rgba(255,255,255,0.12)" }}>
              VERITAS OMNIA VINCIT
            </span>
          </div>
        </div>
      </div>

      <div className="text-center mt-5 relative z-10">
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

      <div className="text-center mt-4 relative z-10">
        <p className="font-mono text-[9px] italic" style={{ color: "rgba(229,233,240,0.18)" }}>
          "Intelligence has architecture. This is its shape."
        </p>
      </div>
    </div>
  );
}
