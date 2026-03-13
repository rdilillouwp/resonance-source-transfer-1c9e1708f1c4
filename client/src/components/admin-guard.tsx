import { useState, useEffect } from "react";
import { Shield, Lock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const ADMIN_AUTH_KEY = "resonance_admin_auth";
const ADMIN_TOKEN_KEY = "resonance_admin_token";

async function verifyAdminPassword(password: string): Promise<{ ok: boolean; token?: string }> {
  try {
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return { ok: !!data.ok, token: data.token };
  } catch {
    return { ok: false };
  }
}

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    async function init() {
      const params = new URLSearchParams(window.location.search);
      const keyParam = params.get("key");

      if (keyParam) {
        params.delete("key");
        const cleanUrl =
          window.location.pathname +
          (params.toString() ? `?${params.toString()}` : "") +
          window.location.hash;
        window.history.replaceState({}, "", cleanUrl);

        const result = await verifyAdminPassword(keyParam);
        if (result.ok && result.token) {
          localStorage.setItem(ADMIN_TOKEN_KEY, result.token);
          localStorage.setItem(ADMIN_AUTH_KEY, "true");
          setAuthenticated(true);
          return;
        }
      }

      const savedAuth = localStorage.getItem(ADMIN_AUTH_KEY);
      const savedToken = localStorage.getItem(ADMIN_TOKEN_KEY);
      if (savedAuth === "true" && savedToken) {
        setAuthenticated(true);
      } else {
        localStorage.removeItem(ADMIN_AUTH_KEY);
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        setAuthenticated(false);
      }
    }
    init();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsVerifying(true);
    setError(false);

    const result = await verifyAdminPassword(password);

    if (result.ok && result.token) {
      localStorage.setItem(ADMIN_TOKEN_KEY, result.token);
      localStorage.setItem(ADMIN_AUTH_KEY, "true");
      setAuthenticated(true);
    } else {
      setError(true);
      setPassword("");
    }
    setIsVerifying(false);
  };

  if (authenticated === null) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-full max-w-sm space-y-6 animate-in fade-in duration-300">
          <div className="text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center mx-auto shadow-[0_0_20px_rgba(59,130,246,0.2)]">
              <Lock className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Admin Access Required</h1>
              <p className="text-sm text-muted-foreground mt-1 font-mono">RESONANCE Control Panel</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 bg-black/40 border border-border/50 rounded-xl p-6">
            <div className="space-y-2">
              <Label className="text-xs font-mono uppercase text-muted-foreground">Admin Password</Label>
              <Input
                data-testid="input-admin-password"
                type="password"
                placeholder="Enter admin password..."
                value={password}
                onChange={e => setPassword(e.target.value)}
                className={`bg-black/50 font-mono ${error ? "border-destructive focus-visible:ring-destructive" : ""}`}
                autoFocus
              />
              {error && (
                <p className="text-xs text-destructive font-mono" data-testid="text-auth-error">
                  Invalid password. Access denied.
                </p>
              )}
            </div>

            <Button
              data-testid="button-admin-login"
              type="submit"
              disabled={isVerifying || !password}
              className="w-full hover-elevate shadow-lg shadow-primary/20"
            >
              {isVerifying ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-2" />Verifying...</>
              ) : (
                <><Shield className="w-4 h-4 mr-2" />Access Control Panel</>
              )}
            </Button>
          </form>

          <p className="text-center text-[10px] font-mono text-muted-foreground/40">
            OPERATOR INTERFACE — AUTHORIZED PERSONNEL ONLY
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
