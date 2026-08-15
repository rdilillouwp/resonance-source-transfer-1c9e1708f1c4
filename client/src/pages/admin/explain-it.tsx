import { useState, useEffect } from "react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { useSessions } from "@/hooks/use-sessions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageCircle, Loader2, Sparkles, Globe, RefreshCw, Eye, EyeOff } from "lucide-react";
import { SectionHelper } from "@/components/section-helper";
import { formatDistanceToNow } from "date-fns";

interface ExplanationMeta {
  id: number;
  targetType: string;
  targetId: string;
  status: "ready" | "regenerating" | "failed" | "stale";
  visibility: "internal" | "public";
  sourceHash: string;
  generatedAt: string | null;
  generatedBy: string | null;
  modelFingerprint: string | null;
  reused: boolean;
  regenerated: boolean;
  errorMessage?: string | null;
}

interface ExplanationResponse {
  explanation: string | null;
  meta: ExplanationMeta;
}

// Cached lookup may return an empty payload when the row doesn't exist yet
// (HTTP 404 -> mapped to this shape). Discriminating on `meta === null`
// keeps callers strictly typed without leaking `any`.
type ExplanationLookup = ExplanationResponse | { explanation: null; meta: null };

function MetaBar({ meta, onToggleVisibility, isToggling }: {
  meta: ExplanationMeta;
  onToggleVisibility: () => void;
  isToggling: boolean;
}) {
  const isPublic = meta.visibility === "public";
  return (
    <div
      className="flex flex-wrap items-center gap-3 text-xs px-3 py-2 rounded-lg"
      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}
      data-testid="bar-explanation-meta"
    >
      <span data-testid="text-explanation-status">
        Status: <strong style={{ color: meta.status === "ready" ? "rgba(34,197,94,0.85)" : "rgba(255,191,0,0.85)" }}>{meta.status}</strong>
      </span>
      {meta.generatedAt && (
        <span data-testid="text-explanation-generated-at">
          Generated {formatDistanceToNow(new Date(meta.generatedAt), { addSuffix: true })}
        </span>
      )}
      {meta.reused && <span data-testid="badge-explanation-reused" style={{ color: "rgba(45,212,216,0.7)" }}>cached</span>}
      {meta.regenerated && <span data-testid="badge-explanation-regenerated" style={{ color: "rgba(255,191,0,0.85)" }}>regenerated</span>}
      <span className="ml-auto flex items-center gap-2">
        <span data-testid="text-explanation-visibility">Visibility: <strong>{meta.visibility}</strong></span>
        <Button
          size="sm"
          variant="ghost"
          onClick={onToggleVisibility}
          disabled={isToggling || meta.status !== "ready"}
          data-testid="button-toggle-visibility"
          className="h-7 px-2"
        >
          {isToggling ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : isPublic ? (
            <><EyeOff className="w-3 h-3 mr-1" /> Make internal</>
          ) : (
            <><Eye className="w-3 h-3 mr-1" /> Make public</>
          )}
        </Button>
      </span>
    </div>
  );
}

export default function ExplainIt({ embedded }: { embedded?: boolean } = {}) {
  const { data: sessions, isLoading: sessionsLoading } = useSessions();
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [activeTab, setActiveTab] = useState("session");
  const queryClient = useQueryClient();

  // Cached lookup of the latest stored explanation for the selected session.
  const sessionExplainQuery = useQuery<ExplanationLookup>({
    queryKey: ["/api/admin/explanations", "session", selectedSessionId],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/explanations/session/${selectedSessionId}`);
      if (res.status === 404) return { explanation: null, meta: null };
      if (!res.ok) throw new Error(await res.text());
      return res.json() as Promise<ExplanationResponse>;
    },
    enabled: !!selectedSessionId,
  });

  const systemExplainQuery = useQuery<ExplanationLookup>({
    queryKey: ["/api/admin/explanations", "system", "global"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/explanations/system/global`);
      if (res.status === 404) return { explanation: null, meta: null };
      if (!res.ok) throw new Error(await res.text());
      return res.json() as Promise<ExplanationResponse>;
    },
  });

  // Generation mutations write their result directly into the React Query
  // cache so the rest of the UI can treat the query result as the single
  // source of truth. Subsequent refetches (e.g. after a visibility toggle)
  // then naturally update what's displayed without competing with stale
  // mutation state.
  const sessionExplainMutation = useMutation<ExplanationResponse, Error, { sessionId: number; regenerate?: boolean }>({
    mutationFn: async ({ sessionId, regenerate }) => {
      const url = `/api/admin/explain/session/${sessionId}${regenerate ? "?regenerate=1" : ""}`;
      const res = await adminFetch(url, { method: "POST" });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to generate explanation");
      }
      return res.json();
    },
    onSuccess: (data, vars) => {
      queryClient.setQueryData(["/api/admin/explanations", "session", String(vars.sessionId)], data);
    },
  });

  const systemExplainMutation = useMutation<ExplanationResponse, Error, { regenerate?: boolean }>({
    mutationFn: async ({ regenerate }) => {
      const url = `/api/admin/explain/system${regenerate ? "?regenerate=1" : ""}`;
      const res = await adminFetch(url, { method: "POST" });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to generate system summary");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["/api/admin/explanations", "system", "global"], data);
    },
  });

  const visibilityMutation = useMutation<ExplanationResponse, Error, { id: number; visibility: "internal" | "public"; targetType: string; targetId: string }>({
    mutationFn: async ({ id, visibility }) => {
      const res = await adminFetch(`/api/admin/explanations/${id}/visibility`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility }),
      });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    onSuccess: (data, vars) => {
      // Server returns the updated explanation; write it straight into the
      // cache so the visibility label/button flips immediately, then also
      // invalidate as a defensive refresh.
      const key = ["/api/admin/explanations", vars.targetType, vars.targetId];
      if (data && data.meta) {
        queryClient.setQueryData(key, data);
      }
      queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const handleExplainSession = (regenerate = false) => {
    if (!selectedSessionId) return;
    sessionExplainMutation.mutate({ sessionId: Number(selectedSessionId), regenerate });
  };

  const handleExplainSystem = (regenerate = false) => {
    systemExplainMutation.mutate({ regenerate });
  };

  // Single source of truth: query data. Mutations write into the cache via
  // onSuccess so we never have to merge "mutation result" + "cached row"
  // here. The lookup union's meta:null branch represents "no stored row".
  const sessionDisplay: ExplanationResponse | null = sessionExplainQuery.data && sessionExplainQuery.data.meta !== null
    ? (sessionExplainQuery.data as ExplanationResponse)
    : null;
  const systemDisplay: ExplanationResponse | null = systemExplainQuery.data && systemExplainQuery.data.meta !== null
    ? (systemExplainQuery.data as ExplanationResponse)
    : null;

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
              border: "1px solid rgba(45,212,216,0.12)",
            }}
          >
            <TabsTrigger
              value="session"
              data-testid="tab-explain-session"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
            >
              <Sparkles className="w-4 h-4" />
              Session Explainer
            </TabsTrigger>
            <TabsTrigger
              value="system"
              data-testid="tab-explain-system"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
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
              borderColor: "rgba(45,212,216,0.15)",
            }}
          >
            <CardContent className="p-6 space-y-6">
              <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-end">
                <div className="flex-1 w-full sm:w-auto">
                  <label className="text-xs font-mono uppercase tracking-wider mb-2 block" style={{ color: "rgba(45,212,216,0.92)" }}>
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
                  onClick={() => handleExplainSession(false)}
                  disabled={!selectedSessionId || sessionExplainMutation.isPending}
                  data-testid="button-explain-session"
                  className="shrink-0"
                  style={{
                    background: "rgba(45,212,216,0.15)",
                    borderColor: "rgba(45,212,216,0.92)",
                    color: "rgba(45,212,216,0.90)",
                  }}
                >
                  {sessionExplainMutation.isPending ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Thinking...</>
                  ) : sessionDisplay?.explanation ? (
                    <><Sparkles className="w-4 h-4 mr-2" /> Show Explanation</>
                  ) : (
                    <><Sparkles className="w-4 h-4 mr-2" /> Explain This Session</>
                  )}
                </Button>
                {sessionDisplay?.meta && sessionDisplay.meta.status === "ready" && (
                  <Button
                    onClick={() => handleExplainSession(true)}
                    disabled={!selectedSessionId || sessionExplainMutation.isPending}
                    data-testid="button-regenerate-session"
                    variant="outline"
                    className="shrink-0"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" /> Regenerate
                  </Button>
                )}
              </div>

              {sessionExplainMutation.isPending && (
                <div className="flex items-center justify-center py-12 gap-3" data-testid="loading-session-explanation">
                  <Loader2 className="w-6 h-6 animate-spin" style={{ color: "rgba(45,212,216,0.88)" }} />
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

              {sessionDisplay?.explanation && sessionDisplay.meta && (
                <div className="space-y-3" data-testid="result-session-explanation">
                  <MetaBar
                    meta={sessionDisplay.meta}
                    isToggling={visibilityMutation.isPending}
                    onToggleVisibility={() => {
                      const next = sessionDisplay.meta.visibility === "public" ? "internal" : "public";
                      visibilityMutation.mutate({
                        id: sessionDisplay.meta.id,
                        visibility: next,
                        targetType: sessionDisplay.meta.targetType,
                        targetId: sessionDisplay.meta.targetId,
                      });
                    }}
                  />
                  <div
                    className="rounded-xl p-6 space-y-4"
                    style={{
                      background: "rgba(45,212,216,0.04)",
                      border: "1px solid rgba(45,212,216,0.12)",
                    }}
                  >
                    <div className="flex items-center gap-2 mb-3">
                      <MessageCircle className="w-4 h-4" style={{ color: "rgba(45,212,216,0.90)" }} />
                      <span className="text-xs font-mono uppercase tracking-wider" style={{ color: "rgba(45,212,216,0.92)" }}>
                        Here's what happened
                      </span>
                    </div>
                    <div
                      className="text-sm leading-relaxed whitespace-pre-wrap"
                      data-testid="text-session-explanation"
                      style={{ color: "rgba(255,255,255,0.75)" }}
                    >
                      {sessionDisplay.explanation}
                    </div>
                  </div>
                </div>
              )}

              {!sessionExplainMutation.isPending && !sessionDisplay?.explanation && !sessionExplainMutation.isError && (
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
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium" style={{ color: "rgba(255,255,255,0.70)" }}>
                    Big Picture Summary
                  </h3>
                  <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.50)" }}>
                    A plain-English overview of everything happening in your system right now.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => handleExplainSystem(false)}
                    disabled={systemExplainMutation.isPending}
                    data-testid="button-explain-system"
                    style={{
                      background: "rgba(96,165,250,0.15)",
                      borderColor: "rgba(96,165,250,0.30)",
                      color: "rgba(96,165,250,0.90)",
                    }}
                  >
                    {systemExplainMutation.isPending ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Analyzing...</>
                    ) : systemDisplay?.explanation ? (
                      <><Globe className="w-4 h-4 mr-2" /> Show Summary</>
                    ) : (
                      <><Globe className="w-4 h-4 mr-2" /> Generate Summary</>
                    )}
                  </Button>
                  {systemDisplay?.meta && systemDisplay.meta.status === "ready" && (
                    <Button
                      onClick={() => handleExplainSystem(true)}
                      disabled={systemExplainMutation.isPending}
                      data-testid="button-regenerate-system"
                      variant="outline"
                    >
                      <RefreshCw className="w-4 h-4 mr-2" /> Regenerate
                    </Button>
                  )}
                </div>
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

              {systemDisplay?.explanation && systemDisplay.meta && (
                <div className="space-y-3" data-testid="result-system-explanation">
                  <MetaBar
                    meta={systemDisplay.meta}
                    isToggling={visibilityMutation.isPending}
                    onToggleVisibility={() => {
                      const next = systemDisplay.meta.visibility === "public" ? "internal" : "public";
                      visibilityMutation.mutate({
                        id: systemDisplay.meta.id,
                        visibility: next,
                        targetType: systemDisplay.meta.targetType,
                        targetId: systemDisplay.meta.targetId,
                      });
                    }}
                  />
                  <div
                    className="rounded-xl p-6 space-y-4"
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
                      {systemDisplay.explanation}
                    </div>
                  </div>
                </div>
              )}

              {!systemExplainMutation.isPending && !systemDisplay?.explanation && !systemExplainMutation.isError && (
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
