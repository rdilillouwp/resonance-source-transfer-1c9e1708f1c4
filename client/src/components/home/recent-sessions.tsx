import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, ChevronDown, CheckCircle2, Lock, Loader2, ExternalLink, AlertTriangle, History } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useLocation } from "wouter";

interface RecentSession {
  id: number;
  topic: string;
  prompt: string;
  date: string;
  status?: string;
  outputStatus?: string | null;
}

function SessionStatusIcon({ status, outputStatus }: { status?: string; outputStatus?: string | null }) {
  if (status === "completed" && (outputStatus === "withheld" || outputStatus === "missing" || outputStatus === "partial")) {
    return <AlertTriangle className="w-3 h-3" style={{ color: "rgba(251,191,36,0.7)" }} />;
  }
  if (status === "completed") return <CheckCircle2 className="w-3 h-3" style={{ color: "rgba(0,229,255,0.7)" }} />;
  if (status === "hardlocked") return <Lock className="w-3 h-3" style={{ color: "rgba(239,68,68,0.7)" }} />;
  if (status === "in_progress") return <Loader2 className="w-3 h-3 animate-spin" style={{ color: "rgba(251,191,36,0.7)" }} />;
  return <CheckCircle2 className="w-3 h-3" style={{ color: "rgba(0,229,255,0.5)" }} />;
}

function formatTimeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = now - then;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

interface RecentSessionsPopoverProps {
  accessToken: string | null;
  maxUses: number | null;
}

export function RecentSessionsPopover({ accessToken, maxUses }: RecentSessionsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const { isAuthenticated: isAccountAuth } = useAuth();
  const isMultiUseInvite = maxUses !== null && maxUses > 1;
  const showRecent = isAccountAuth || (accessToken && isMultiUseInvite);

  const { data: sessions, isLoading: isSessionsLoading, error: sessionsError } = useQuery<{ sessions: RecentSession[] }>({
    queryKey: ["/api/public/session-history"],
    enabled: !!showRecent && (!!accessToken || isAccountAuth),
    staleTime: 30000,
  });

  if (!showRecent) return null;

  const recentSessions = sessions?.sessions?.slice(0, 8) ?? [];
  const hasResolved = !isSessionsLoading && sessions !== undefined;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        data-testid="button-recent-sessions"
        className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
        style={{ color: "rgba(0,229,255,0.55)" }}
        onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
        onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
      >
        <Clock className="w-3 h-3" />
        <span>Recent Sessions</span>
        <ChevronDown
          className="w-3 h-3 ml-auto transition-transform"
          style={{ transform: open ? "rotate(180deg)" : "none" }}
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[55]" onClick={() => setOpen(false)} />
          <div
            className="absolute left-0 right-0 bottom-full mb-1 z-[56] rounded-lg overflow-hidden"
            style={{
              background: "rgba(10,12,20,0.97)",
              border: "1px solid rgba(0,229,255,0.18)",
              boxShadow: "0 -8px 32px rgba(0,0,0,0.5)",
              maxHeight: "320px",
            }}
            data-testid="popover-recent-sessions"
          >
            <div
              className="px-3 py-2 flex items-center gap-2"
              style={{
                borderBottom: "1px solid rgba(0,229,255,0.10)",
                background: "rgba(0,229,255,0.03)",
              }}
            >
              <Clock className="w-3 h-3" style={{ color: "rgba(0,229,255,0.6)" }} />
              <span
                className="text-[10px] font-mono uppercase tracking-wider font-bold"
                style={{ color: "rgba(0,229,255,0.6)" }}
              >
                Recent Sessions
              </span>
              <span
                className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded"
                style={{
                  background: "rgba(0,229,255,0.08)",
                  color: "rgba(0,229,255,0.5)",
                }}
              >
                {recentSessions.length}
              </span>
            </div>
            <div className="overflow-y-auto" style={{ maxHeight: "270px" }}>
              {sessionsError && (
                <div
                  className="flex flex-col items-center justify-center py-8 px-4 text-center"
                  data-testid="text-sessions-load-error"
                >
                  <AlertTriangle className="w-5 h-5 mb-2" style={{ color: "rgba(239,68,68,0.5)" }} />
                  <p className="text-[11px] font-mono" style={{ color: "rgba(239,68,68,0.6)" }}>
                    Failed to load sessions
                  </p>
                </div>
              )}
              {!sessionsError && hasResolved && recentSessions.length === 0 && (
                <div
                  className="flex flex-col items-center justify-center py-8 px-4 text-center"
                  data-testid="text-no-recent-sessions"
                >
                  <Clock className="w-5 h-5 mb-2" style={{ color: "rgba(0,229,255,0.25)" }} />
                  <p className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
                    No recent sessions
                  </p>
                </div>
              )}
              {recentSessions.map(session => (
                <button
                  key={session.id}
                  onClick={() => { setOpen(false); setLocation(`/session/${session.id}/view`); }}
                  className="flex items-start gap-3 w-full px-3 py-2.5 text-left transition-all hover:bg-white/[0.04] border-b cursor-pointer"
                  style={{ borderColor: "rgba(255,255,255,0.04)" }}
                  data-testid={`recent-session-${session.id}`}
                >
                  <div className="mt-1 shrink-0">
                    <SessionStatusIcon status={session.status} outputStatus={session.outputStatus} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      className="text-[12px] font-mono line-clamp-1"
                      style={{ color: "rgba(255,255,255,0.75)" }}
                    >
                      {session.prompt || session.topic || `Session #${session.id}`}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: "rgba(255,255,255,0.35)" }}
                      >
                        {formatTimeAgo(session.date)}
                      </span>
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: "rgba(0,229,255,0.4)" }}
                      >
                        #{session.id}
                      </span>
                    </div>
                  </div>
                  <ExternalLink
                    className="w-3 h-3 shrink-0 mt-1"
                    style={{ color: "rgba(0,229,255,0.3)" }}
                  />
                </button>
              ))}
            </div>
            <button
              onClick={() => { setOpen(false); setLocation("/history"); }}
              data-testid="link-view-full-history"
              className="w-full px-3 py-2.5 text-left transition-all hover:bg-white/[0.04]"
              style={{
                borderTop: "1px solid rgba(0,229,255,0.10)",
                background: "rgba(0,229,255,0.02)",
              }}
            >
              <span
                className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.12em]"
                style={{ color: "rgba(0,229,255,0.6)" }}
              >
                <History className="w-3 h-3" />
                View Full History
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
