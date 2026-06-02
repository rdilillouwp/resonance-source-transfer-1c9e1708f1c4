import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Lock, Mail, Loader2, Eye, EyeOff } from "lucide-react";
import { SiGoogle, SiGithub } from "react-icons/si";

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
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-login-title">
              Sign In
            </h1>
            <p className="text-sm mt-1 font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
              RESONANCE Account
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl p-6" style={{ background: "rgba(6,9,16,0.85)", border: "1px solid rgba(0,229,255,0.12)" }}>
          {!needs2FA ? (
            <>
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
                  <Input
                    data-testid="input-login-email"
                    type="text"
                    inputMode="email"
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="pl-10 bg-black/50 font-mono"
                    autoFocus
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
                  <Input
                    data-testid="input-login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="pl-10 pr-10 bg-black/50 font-mono"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                    data-testid="button-toggle-password"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase text-muted-foreground">Two-Factor Code</label>
              <Input
                data-testid="input-login-totp"
                type="text"
                placeholder="Enter 6-digit code or recovery code"
                value={totpCode}
                onChange={e => setTotpCode(e.target.value)}
                className="bg-black/50 font-mono text-center tracking-widest"
                autoFocus
                required
                maxLength={20}
              />
              <p className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
                Enter the code from your authenticator app or a recovery code.
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs text-destructive font-mono" data-testid="text-login-error">{error}</p>
          )}

          <Button
            data-testid="button-login-submit"
            type="submit"
            disabled={loading}
            className="w-full hover-elevate shadow-lg shadow-primary/20"
          >
            {loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Signing in...</> : needs2FA ? "Verify" : "Sign In"}
          </Button>

          <div className="flex items-center justify-between text-xs font-mono">
            <button
              type="button"
              onClick={() => setLocation("/forgot-password")}
              className="transition-colors"
              style={{ color: "rgba(0,229,255,0.7)" }}
              data-testid="link-forgot-password"
            >
              Forgot password?
            </button>
            <button
              type="button"
              onClick={() => setLocation("/register")}
              className="transition-colors"
              style={{ color: "rgba(0,229,255,0.7)" }}
              data-testid="link-register"
            >
              Create account
            </button>
          </div>
        </form>

        {(oauthProviders?.google || oauthProviders?.github) && (
          <div className="space-y-3">
            <div className="relative flex items-center">
              <div className="flex-1 h-px" style={{ background: "rgba(0,229,255,0.12)" }} />
              <span className="px-3 text-xs font-mono" style={{ color: "rgba(229,233,240,0.4)" }}>or</span>
              <div className="flex-1 h-px" style={{ background: "rgba(0,229,255,0.12)" }} />
            </div>
            <div className="space-y-2">
              {oauthProviders?.google && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full font-mono text-xs"
                  onClick={() => { window.location.href = "/api/auth/oauth/google"; }}
                  data-testid="button-oauth-google"
                >
                  <SiGoogle className="w-4 h-4 mr-2" /> Sign in with Google
                </Button>
              )}
              {oauthProviders?.github && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full font-mono text-xs"
                  onClick={() => { window.location.href = "/api/auth/oauth/github"; }}
                  data-testid="button-oauth-github"
                >
                  <SiGithub className="w-4 h-4 mr-2" /> Sign in with GitHub
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="text-center">
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="text-xs font-mono transition-colors"
            style={{ color: "rgba(229,233,240,0.4)" }}
            data-testid="link-back-home"
          >
            Back to home
          </button>
        </div>
      </div>
    </div>
  );
}
