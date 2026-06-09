import { useState, useEffect, useMemo, type CSSProperties } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Loader2, Star, Activity, Play, Heart, KeyRound, History, LogOut, Terminal,
} from "lucide-react";
import { PatentNoticeFooter, PatentNoticeSidebar } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";

interface ReviewRecord {
  id: number;
  sessionId: number | null;
  rating: number;
  comment: string | null;
  createdAt: string;
}

import { RATING_CATEGORIES, NAV_ITEMS_DATA } from "@shared/constants";

const ICON_MAP: Record<string, typeof Activity> = {
  runtime: Activity,
  execution: Play,
  reviews: Star,
};

const NAV_ITEMS = NAV_ITEMS_DATA.filter(item => item.key !== "benchmarks").map(item => ({
  ...item,
  icon: ICON_MAP[item.key] || Activity,
}));

function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid" />
      <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      <div className="absolute top-[50%] left-[60%] w-[400px] h-[300px] ambient-glow-warm" />
    </div>
  );
}

function ReviewsSidebar() {
  const [, setLocation] = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    fetch("/api/public/token-info", { credentials: "include" })
      .then(res => { if (res.ok) setIsAuthenticated(true); })
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" });
    } catch (err) {
      console.warn("[reviews] Logout request failed:", err);
    }
    try { localStorage.removeItem("resonance_original_code"); } catch {}
    setIsAuthenticated(false);
    setLocation("/");
  };

  return (
    <Sidebar style={{ background: "#060910", borderRight: "1px solid rgba(0,229,255,0.10)" }}>
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(0,229,255,0.92)",
        padding: 0,
        background: "linear-gradient(180deg, #0c1219 0%, #080e16 100%)",
        boxShadow: "inset 0 1px 0 rgba(0,229,255,0.07), 0 2px 12px rgba(0,0,0,0.5)"
      }}>
        <button
          onClick={() => setLocation("/")}
          className="w-full flex flex-col gap-1.5 transition-opacity hover:opacity-80"
          style={{ padding: "10px 14px" }}
          data-testid="button-cog-home"
          title="Return to home"
        >
          <div className="flex items-center gap-2 w-full">
            <svg width="14" height="14" viewBox="0 0 22 22" fill="none" className="shrink-0">
              <g className="ring-cw-idle">
                <circle cx="11" cy="11" r="6" fill="rgba(7,10,16,0.90)" stroke="#00e5ff" strokeOpacity="0.32" strokeWidth="0.8" />
                {Array.from({ length: 8 }, (_, i) => {
                  const ba = (i / 8) * 2 * Math.PI;
                  const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                  const rR = 6; const tR = 9.5;
                  const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                  const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                  const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                  const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                  return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="#00e5ff" fillOpacity="0.65" />;
                })}
                <circle cx="11" cy="11" r="2.5" fill="rgba(7,10,16,0.95)" stroke="#00e5ff" strokeOpacity="0.45" strokeWidth="0.7" />
              </g>
            </svg>
            <div style={{ borderTop: "1px solid rgba(0,229,255,0.26)", borderBottom: "1px solid rgba(0,229,255,0.26)", padding: "3px 8px" }}>
              <span data-testid="text-sidebar-branding" className="font-orbitron text-sm font-bold tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.95)" }}>
                RESONANCE
              </span>
              <div className="text-sm tracking-wide mt-0.5" style={{ color: "rgba(0,229,255,0.95)" }}>AI Content Analysis</div>
            </div>
          </div>
          <div data-testid="status-sidebar-online" className="flex items-center gap-1.5 pl-[22px]">
            <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: "#e8a832", boxShadow: "0 0 6px rgba(232,168,50,0.9)" }} />
            <span className="font-mono text-[12px] font-bold uppercase tracking-widest" style={{ color: "rgba(232,168,50,0.85)" }}>ONLINE</span>
          </div>
        </button>
      </SidebarHeader>

      <SidebarContent style={{ paddingTop: "6px" }}>
        <div className="mx-4 mb-3" style={{ borderTop: "1px solid rgba(0,229,255,0.14)" }}>
          <span className="block text-sm font-semibold tracking-wider uppercase pt-2 px-0.5" style={{ color: "rgba(0,229,255,0.90)" }}>
            NAVIGATION
          </span>
        </div>

        <SidebarGroup style={{ padding: "0 6px" }}>
          <SidebarGroupContent>
            <SidebarMenu>
              <TooltipProvider delayDuration={400}>
                {NAV_ITEMS.map((item) => {
                  const isActive = item.key === "reviews";
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => { setLocation(item.path); if (item.hash) window.location.hash = item.hash; }}
                            data-testid={`nav-${item.key}`}
                            className="font-mono text-[12px] tracking-wider transition-all duration-200 rounded-none"
                            style={isActive ? {
                              borderLeft: "2px solid #00e5ff",
                              background: "linear-gradient(90deg, rgba(0,229,255,0.14) 0%, rgba(0,229,255,0.04) 100%)",
                              color: "#00e5ff",
                              boxShadow: "inset 0 0 24px rgba(0,229,255,0.06)",
                              paddingLeft: "10px",
                            } : {
                              borderLeft: "2px solid rgba(0,229,255,0.18)",
                              color: "rgba(229,233,240,0.72)",
                              paddingLeft: "10px",
                            }}
                          >
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={isActive ? { color: "#00e5ff" } : { color: "rgba(0,229,255,0.92)" }} />
                            <span className="uppercase tracking-wider text-sm font-semibold">{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-mono text-[12px] border-amber-500/20 bg-[#0b1018] text-amber-200/70">
                          {item.tip}
                        </TooltipContent>
                      </Tooltip>
                    </SidebarMenuItem>
                  );
                })}
              </TooltipProvider>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter style={{ borderTop: "1px solid rgba(0,229,255,0.20)", padding: "10px 16px 12px" }}>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.88)" }}>Status</span>
            <div className="flex items-center gap-1">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00e5ff", boxShadow: "0 0 6px rgba(0,229,255,0.9)" }} />
              <span className="text-sm font-bold" style={{ color: "rgba(0,229,255,0.95)" }}>Ready</span>
            </div>
          </div>
          <div className="h-px" style={{ background: "rgba(0,229,255,0.06)", margin: "4px 0" }} />
          <button
            data-testid="button-request-api-access"
            onClick={() => setLocation("/")}
            className="w-full flex items-center gap-1.5 text-[12px] font-mono tracking-widest uppercase transition-colors"
            style={{ color: "rgba(0,229,255,0.92)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.95)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.92)")}
          >
            <Terminal className="w-2.5 h-2.5" />
            <span>Request API Access</span>
          </button>
          <button
            data-testid="link-admin-access"
            onClick={() => setLocation("/admin")}
            className="w-full flex items-center gap-1.5 text-[12px] font-mono tracking-widest uppercase transition-colors"
            style={{ color: "rgba(0,229,255,0.92)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.95)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.92)")}
          >
            <KeyRound className="w-2.5 h-2.5" />
            <span>Admin Access</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px" style={{ background: "rgba(0,229,255,0.06)", margin: "4px 0" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                className="w-full flex items-center gap-1.5 text-[12px] font-mono tracking-widest uppercase transition-colors"
                style={{ color: "rgba(0,229,255,0.92)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.95)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.92)")}
              >
                <History className="w-2.5 h-2.5" />
                <span>My Profile</span>
              </button>
              <button
                data-testid="button-logout"
                onClick={handleLogout}
                className="w-full flex items-center gap-1.5 text-[12px] font-mono tracking-widest uppercase transition-colors"
                style={{ color: "rgba(220,80,80,0.65)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(220,80,80,0.95)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(220,80,80,0.65)")}
              >
                <LogOut className="w-2.5 h-2.5" />
                <span>Logout</span>
              </button>
            </>
          )}
          <PatentNoticeSidebar />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

function ReviewsContent() {
  const { data: reviews = [], isLoading } = useQuery<ReviewRecord[]>({
    queryKey: ["/api/public/reviews"],
  });

  const parsed = useMemo(() => reviews.map(r => {
    try {
      const answers = r.comment ? JSON.parse(r.comment) : null;
      return { ...r, answers };
    } catch {
      return { ...r, answers: null };
    }
  }), [reviews]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-7 h-7 rounded-md flex items-center justify-center"
          style={{ border: "1px solid rgba(0,229,255,0.92)", background: "rgba(0,229,255,0.08)" }}>
          <Star className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.70)" }} />
        </div>
        <div>
          <div className="text-sm font-mono font-bold text-white/70">Early-Access Reviews</div>
          <div className="text-[12px] font-mono text-white/40">Real feedback from early-access users testing RESONANCE</div>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-xs font-mono text-white/40">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading reviews...
        </div>
      )}

      {!isLoading && parsed.length === 0 && (
        <div className="glass-panel rounded-xl p-6 text-center space-y-2">
          <Star className="w-6 h-6 text-white/30 mx-auto" />
          <div className="text-xs font-mono text-white/40">No reviews yet — be the first! After running an analysis, come back here to share what you thought. We welcome feedback on quality, speed, or anything else.</div>
        </div>
      )}

      <div className="space-y-3">
        {parsed.map((r) => (
          <div key={r.id} className="glass-panel rounded-xl p-4 space-y-3 border-white/5" data-testid={`card-review-${r.id}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map(n => (
                  <Star key={n} className={`w-3 h-3 ${n <= r.rating ? "text-amber-400 fill-amber-400" : "text-white/25"}`} />
                ))}
                <span className="text-[12px] font-mono text-white/40 ml-1">{r.rating}/5</span>
              </div>
              <span className="text-[12px] font-mono text-white/35 shrink-0">
                {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              </span>
            </div>

            {r.answers ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {r.answers.useCase && (
                    <span className="text-[12px] font-mono px-2 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(0,229,255,0.70)" }}>
                      {r.answers.useCase}
                    </span>
                  )}
                  {r.answers.recommend && (
                    <span className={`text-[12px] font-mono px-2 py-0.5 rounded border ${
                      r.answers.recommend === "Absolutely" || r.answers.recommend === "Yes" ? "bg-[#00e5ff]/10 border-[#00e5ff]/25 text-[#00e5ff]/70"
                      : r.answers.recommend === "No" || r.answers.recommend === "Probably not" ? "bg-red-950/30 border-red-500/25 text-red-400/70"
                      : "bg-white/[0.03] border-white/10 text-white/55"
                    }`}>
                      Would recommend: {r.answers.recommend}
                    </span>
                  )}
                </div>
                {r.answers.ratings && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-mono" data-testid={`ratings-breakdown-${r.id}`}>
                    {RATING_CATEGORIES.map(cat => {
                      const val = r.answers.ratings[cat.key];
                      if (val == null) return null;
                      return (
                        <div key={cat.key} className="flex items-center gap-1.5">
                          <span className="text-white/45">{cat.label}:</span>
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map(n => (
                              <div
                                key={n}
                                className="w-2.5 h-2.5 rounded-sm"
                                style={{
                                  background: n <= val ? "rgba(0,229,255,0.70)" : "rgba(255,255,255,0.08)",
                                  border: n <= val ? "1px solid rgba(0,229,255,0.50)" : "1px solid rgba(255,255,255,0.06)",
                                }}
                              />
                            ))}
                          </div>
                          <span className="text-white/55">{val}/5</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {r.answers.finding && (
                  <div className="text-xs text-white/70 leading-relaxed pl-3 italic" style={{ borderLeft: "2px solid rgba(0,229,255,0.20)" }}>
                    "{r.answers.finding}"
                  </div>
                )}
                {r.answers.comparison && (
                  <div className="text-[12px] font-mono text-white/45">
                    vs. standard AI: <span className="text-white/65">{r.answers.comparison}</span>
                  </div>
                )}
                {r.answers.bugReport && (
                  <div className="text-[12px] text-white/55 leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(239,68,68,0.25)" }}>
                    <span className="text-[10px] font-mono text-red-400/60 uppercase tracking-wider">Bug Report:</span>
                    <div className="mt-0.5 text-white/65">{r.answers.bugReport}</div>
                  </div>
                )}
                {r.answers.contentFeedback && (
                  <div className="text-[12px] text-white/55 leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(56,189,248,0.25)" }}>
                    <span className="text-[10px] font-mono text-blue-400/60 uppercase tracking-wider">Content/System Feedback:</span>
                    <div className="mt-0.5 text-white/65">{r.answers.contentFeedback}</div>
                  </div>
                )}
                {r.answers.featureRequest && (
                  <div className="text-[12px] text-white/55 leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(34,197,94,0.25)" }}>
                    <span className="text-[10px] font-mono text-green-400/60 uppercase tracking-wider">Feature Request:</span>
                    <div className="mt-0.5 text-white/65">{r.answers.featureRequest}</div>
                  </div>
                )}
              </div>
            ) : (
              r.comment && <div className="text-xs text-white/55 leading-relaxed">{r.comment}</div>
            )}
          </div>
        ))}
      </div>

      <div className="pt-2" data-testid="section-support-divider">
        <div className="h-px mb-4" style={{ background: "rgba(0,229,255,0.10)" }} />
        <div className="text-[10px] font-mono uppercase tracking-[0.2em] mb-4" style={{ color: "rgba(0,229,255,0.40)" }}>
          Support Development
        </div>
      </div>

      <div className="glass-panel rounded-xl p-5 text-center space-y-3" data-testid="panel-support">
        <Heart className="w-5 h-5 mx-auto" style={{ color: "rgba(0,229,255,0.88)" }} />
        <div className="text-xs font-mono text-white/55 leading-relaxed">
          If this analysis revealed something valuable, consider supporting its development.
        </div>
        <a
          href="https://www.paypal.com/donate/?hosted_button_id=6E2S22X7S7QZY"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-support"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-orbitron text-[12px] tracking-widest font-bold transition-all duration-200 hover:scale-[1.02]"
          style={{
            background: "linear-gradient(135deg, rgba(0,229,255,0.18) 0%, rgba(225,29,72,0.12) 100%)",
            border: "1px solid rgba(0,229,255,0.88)",
            color: "rgba(0,229,255,0.90)",
            boxShadow: "0 0 20px rgba(0,229,255,0.10), inset 0 1px 0 rgba(0,229,255,0.12)",
          }}
        >
          <Heart className="w-3 h-3" />
          SHOW YOUR SUPPORT
        </a>
        <div className="text-[12px] font-mono text-white/40 leading-relaxed pt-1" style={{ maxWidth: "320px", margin: "0 auto" }} data-testid="text-environmental-message">
          A portion of all contributions and proceeds is directed toward water preservation, renewable energy initiatives, and environmental causes related to AI's resource footprint.
        </div>
      </div>
    </div>
  );
}

export default function ReviewsPage() {
  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen min-h-screen h-screen-safe w-full relative">
        <AnimatedBackground />
        <ReviewsSidebar />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          <header className="flex items-center justify-between px-4 pr-[6.5rem] sm:pr-4 py-2.5 shrink-0 backdrop-blur-sm"
            style={{ background: "rgba(8,11,16,0.90)", borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
            <div className="flex items-center gap-3">
              <SidebarTrigger style={{ color: "rgba(0,229,255,0.3)" }} className="hover:text-[#00e5ff]/60 transition-colors" data-testid="button-sidebar-toggle" />
              <div className="h-4 w-px" style={{ background: "rgba(0,229,255,0.12)" }} />
              <div className="font-orbitron text-[12px] uppercase tracking-[0.2em] hidden sm:block" style={{ color: "rgba(0,229,255,0.95)" }}>
                Reviews
              </div>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-4 py-6 space-y-6 relative z-10 scrollbar-thin" data-testid="main-reviews">
            <ReviewsContent />
            <LegalFooterLinks />
            <PatentNoticeFooter />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
