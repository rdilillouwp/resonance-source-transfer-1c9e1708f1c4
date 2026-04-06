import { useState } from "react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { useSessions } from "@/hooks/use-sessions";
import { useMutation } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageCircle, Loader2, Sparkles, Globe, RefreshCw } from "lucide-react";
import { SectionHelper } from "@/components/section-helper";
import { formatDistanceToNow } from "date-fns";

export default function ExplainIt({ embedded }: { embedded?: boolean } = {}) {
  const { data: sessions, isLoading: sessionsLoading } = useSessions();
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [activeTab, setActiveTab] = useState("session");

  const sessionExplainMutation = useMutation({
    mutationFn: async (sessionId: number) => {
      const res = await adminFetch(`/api/admin/explain/session/${sessionId}`, { method: "POST" });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to generate explanation");
      }
      return res.json();
    },
  });

  const systemExplainMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/explain/system", { method: "POST" });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to generate system summary");
      }
      return res.json();
    },
  });

  const handleExplainSession = () => {
    if (!selectedSessionId) return;
    sessionExplainMutation.mutate(Number(selectedSessionId));
  };

  const handleExplainSystem = () => {
    systemExplainMutation.mutate();
  };

  const sortedSessions = sessions
    ? [...sessions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-explain-it">
      {!embedded && (
        <>
          <WolfPageHeader
            title="Summary"
            subtitle="Get a plain-English explanation of what's happening"
            icon={MessageCircle}
          />
          <SectionHelper text="Generate a plain-English summary of any run or the overall system status" />
        </>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(207,164,92,0.12)",
            }}
          >
            <TabsTrigger
              value="session"
              data-testid="tab-explain-session"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(207,164,92,0.12)] data-[state=active]:text-[rgba(207,164,92,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(207,164,92,0.08)]"
            >
              <Sparkles className="w-4 h-4" />
              Session Explainer
            </TabsTrigger>
            <TabsTrigger
              value="system"
              data-testid="tab-explain-system"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(207,164,92,0.12)] data-[state=active]:text-[rgba(207,164,92,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(207,164,92,0.08)]"
            >
              <Globe className="w-4 h-4" />
              System Overview
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="session" className="mt-6">
          <Card
            className="border overflow-hidden"
            style={{
              background: "linear-gradient(135deg, rgba(10,10,10,0.95) 0%, rgba(16,12,8,0.95) 100%)",
              borderColor: "rgba(207,164,92,0.15)",
            }}
          >
            <CardContent className="p-6 space-y-6">
              <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-end">
                <div className="flex-1 w-full sm:w-auto">
                  <label className="text-xs font-mono uppercase tracking-wider mb-2 block" style={{ color: "rgba(207,164,92,0.92)" }}>
                    Pick a session
                  </label>
                  <Select value={selectedSessionId} onValueChange={setSelectedSessionId}>
                    <SelectTrigger className="w-full" data-testid="select-session">
                      <SelectValue placeholder={sessionsLoading ? "Loading sessions..." : "Choose a session to explain..."} />
                    </SelectTrigger>
                    <SelectContent>
                      {sortedSessions.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)} data-testid={`option-session-${s.id}`}>
                          Run #{s.id}: {s.status}, {formatDistanceToNow(new Date(s.createdAt), { addSuffix: true })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  onClick={handleExplainSession}
                  disabled={!selectedSessionId || sessionExplainMutation.isPending}
                  data-testid="button-explain-session"
                  className="shrink-0"
                  style={{
                    background: "rgba(207,164,92,0.15)",
                    borderColor: "rgba(207,164,92,0.92)",
                    color: "rgba(207,164,92,0.90)",
                  }}
                >
                  {sessionExplainMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Thinking...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 mr-2" />
                      Explain This Session
                    </>
                  )}
                </Button>
              </div>

              {sessionExplainMutation.isPending && (
                <div className="flex items-center justify-center py-12 gap-3" data-testid="loading-session-explanation">
                  <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(207,164,92,0.88)" }} />
                  <span className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.55)" }}>
                    Reading through the session data and writing your explanation...
                  </span>
                </div>
              )}

              {sessionExplainMutation.isError && (
                <div
                  className="rounded-lg p-4 text-sm"
                  data-testid="error-session-explanation"
                  style={{
                    background: "rgba(239,68,68,0.06)",
                    border: "1px solid rgba(239,68,68,0.20)",
                    color: "rgba(239,68,68,0.80)",
                  }}
                >
                  Something went wrong: {sessionExplainMutation.error?.message}
                </div>
              )}

              {sessionExplainMutation.isSuccess && sessionExplainMutation.data && (
                <div
                  className="rounded-xl p-6 space-y-4"
                  data-testid="result-session-explanation"
                  style={{
                    background: "rgba(207,164,92,0.04)",
                    border: "1px solid rgba(207,164,92,0.12)",
                  }}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <MessageCircle className="w-4 h-4" style={{ color: "rgba(207,164,92,0.90)" }} />
                    <span className="text-xs font-mono uppercase tracking-wider" style={{ color: "rgba(207,164,92,0.92)" }}>
                      Here's what happened
                    </span>
                  </div>
                  <div
                    className="text-sm leading-relaxed whitespace-pre-wrap"
                    data-testid="text-session-explanation"
                    style={{ color: "rgba(255,255,255,0.75)" }}
                  >
                    {sessionExplainMutation.data.explanation}
                  </div>
                </div>
              )}

              {!sessionExplainMutation.isPending && !sessionExplainMutation.isSuccess && !sessionExplainMutation.isError && (
                <div className="flex flex-col items-center justify-center py-12 text-center gap-3" data-testid="empty-session-explanation">
                  <Sparkles className="w-8 h-8" style={{ color: "rgba(255,255,255,0.10)" }} />
                  <p className="text-sm" style={{ color: "rgba(255,255,255,0.50)" }}>
                    Pick a session above and hit "Explain" to get a plain-English breakdown of what the system did.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="system" className="mt-6">
          <Card
            className="border overflow-hidden"
            style={{
              background: "linear-gradient(135deg, rgba(10,10,10,0.95) 0%, rgba(8,12,16,0.95) 100%)",
              borderColor: "rgba(96,165,250,0.15)",
            }}
          >
            <CardContent className="p-6 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-medium" style={{ color: "rgba(255,255,255,0.70)" }}>
                    Big Picture Summary
                  </h3>
                  <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.50)" }}>
                    A plain-English overview of everything happening in your system right now.
                  </p>
                </div>
                <Button
                  onClick={handleExplainSystem}
                  disabled={systemExplainMutation.isPending}
                  data-testid="button-explain-system"
                  style={{
                    background: "rgba(96,165,250,0.15)",
                    borderColor: "rgba(96,165,250,0.30)",
                    color: "rgba(96,165,250,0.90)",
                  }}
                >
                  {systemExplainMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Analyzing...
                    </>
                  ) : systemExplainMutation.isSuccess ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2" />
                      Refresh Summary
                    </>
                  ) : (
                    <>
                      <Globe className="w-4 h-4 mr-2" />
                      Generate Summary
                    </>
                  )}
                </Button>
              </div>

              {systemExplainMutation.isPending && (
                <div className="flex items-center justify-center py-12 gap-3" data-testid="loading-system-explanation">
                  <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(96,165,250,0.60)" }} />
                  <span className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.55)" }}>
                    Looking at your whole system and putting together the big picture...
                  </span>
                </div>
              )}

              {systemExplainMutation.isError && (
                <div
                  className="rounded-lg p-4 text-sm"
                  data-testid="error-system-explanation"
                  style={{
                    background: "rgba(239,68,68,0.06)",
                    border: "1px solid rgba(239,68,68,0.20)",
                    color: "rgba(239,68,68,0.80)",
                  }}
                >
                  Something went wrong: {systemExplainMutation.error?.message}
                </div>
              )}

              {systemExplainMutation.isSuccess && systemExplainMutation.data && (
                <div
                  className="rounded-xl p-6 space-y-4"
                  data-testid="result-system-explanation"
                  style={{
                    background: "rgba(96,165,250,0.04)",
                    border: "1px solid rgba(96,165,250,0.12)",
                  }}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <Globe className="w-4 h-4" style={{ color: "rgba(96,165,250,0.65)" }} />
                    <span className="text-xs font-mono uppercase tracking-wider" style={{ color: "rgba(96,165,250,0.55)" }}>
                      System overview
                    </span>
                  </div>
                  <div
                    className="text-sm leading-relaxed whitespace-pre-wrap"
                    data-testid="text-system-explanation"
                    style={{ color: "rgba(255,255,255,0.75)" }}
                  >
                    {systemExplainMutation.data.explanation}
                  </div>
                </div>
              )}

              {!systemExplainMutation.isPending && !systemExplainMutation.isSuccess && !systemExplainMutation.isError && (
                <div className="flex flex-col items-center justify-center py-12 text-center gap-3" data-testid="empty-system-explanation">
                  <Globe className="w-8 h-8" style={{ color: "rgba(255,255,255,0.10)" }} />
                  <p className="text-sm" style={{ color: "rgba(255,255,255,0.50)" }}>
                    Hit "Generate Summary" to get a friendly overview of your system's current state. No jargon, just what's going on.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
