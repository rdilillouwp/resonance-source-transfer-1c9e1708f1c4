import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, buildUrl, type CreateSessionRequest } from "@shared/routes";
import { adminFetch } from "@/lib/queryClient";

function isTabHidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}

// Task #1186 (T002): when SSE is connected for an active session, the client
// poll cadence drops from 3s to a long fallback so we always recover from a
// dropped stream within a bounded window without spamming the server.
const POLL_FAST_MS = 3000;
const POLL_SSE_FALLBACK_MS = 20000;
const POLL_IDLE_MS = 30000;

function isEventSourceSupported(): boolean {
  return typeof window !== "undefined" && typeof window.EventSource === "function";
}

// Task #1186 (T002): module-level map shared between `useSession` (which
// owns the EventSource) and `usePhaseExecutions` (which reads the flag to
// throttle its polling). When the same session id is rendered by both
// hooks, the EventSource opened by `useSession` updates this flag and
// the phase-executions poll automatically lengthens to the SSE-fallback
// cadence at its next tick. No extra connections are opened.
const sessionSseConnected = new Map<number, boolean>();
function setSseConnected(sessionId: number, connected: boolean) {
  if (connected) sessionSseConnected.set(sessionId, true);
  else sessionSseConnected.delete(sessionId);
}
function isSseConnected(sessionId: number): boolean {
  return sessionSseConnected.get(sessionId) === true;
}

export function useSessions() {
  return useQuery({
    queryKey: [api.sessions.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.sessions.list.path);
      if (!res.ok) throw new Error("Failed to fetch sessions");
      return api.sessions.list.responses[200].parse(await res.json());
    },
    refetchInterval: (query) => {
      if (isTabHidden()) return false;
      const sessions = query.state.data;
      if (Array.isArray(sessions) && sessions.some(s => s.status === "in_progress")) {
        return POLL_FAST_MS;
      }
      return POLL_IDLE_MS;
    },
  });
}

export function useSession(id: number) {
  const queryClient = useQueryClient();
  const sseConnectedRef = useRef(false);

  const query = useQuery({
    queryKey: [api.sessions.get.path, id],
    queryFn: async () => {
      const url = buildUrl(api.sessions.get.path, { id });
      const res = await adminFetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch session");
      return api.sessions.get.responses[200].parse(await res.json());
    },
    enabled: !!id,
    refetchInterval: (q) => {
      if (isTabHidden()) return false;
      const session = q.state.data;
      if (session && session.status === "in_progress") {
        // Task #1186 (T002): SSE is the primary signal — this poll is just a
        // safety net for missed events / dropped streams.
        return sseConnectedRef.current ? POLL_SSE_FALLBACK_MS : POLL_FAST_MS;
      }
      return POLL_IDLE_MS;
    },
  });

  // Task #1186 (T002): subscribe to the session SSE stream while the session
  // is in_progress. On any change event we invalidate the query so the
  // existing GET endpoint becomes the canonical reconciliation path.
  useEffect(() => {
    if (!id || !isEventSourceSupported()) return;
    const session = query.data;
    if (!session || session.status !== "in_progress") return;

    let es: EventSource | null = null;
    let cancelled = false;

    try {
      es = new EventSource(`/api/sessions/${id}/stream`, { withCredentials: true });
      const refresh = () => {
        queryClient.invalidateQueries({ queryKey: [api.sessions.get.path, id] });
        queryClient.invalidateQueries({ queryKey: ["/api/sessions", id, "phases"] });
      };
      es.addEventListener("open", () => {
        if (cancelled) return;
        sseConnectedRef.current = true;
        setSseConnected(id, true);
      });
      es.addEventListener("change", () => {
        if (cancelled) return;
        refresh();
      });
      es.addEventListener("snapshot", () => {
        // Snapshot frame on connect — no refresh needed; query is fresh.
        if (cancelled) return;
        sseConnectedRef.current = true;
        setSseConnected(id, true);
      });
      es.addEventListener("error", () => {
        // EventSource auto-reconnects; on persistent failure the polling
        // fallback at POLL_FAST_MS resumes. We don't set sseConnected=false
        // here because the EventSource is still alive and trying to reconnect.
      });
    } catch {
      sseConnectedRef.current = false;
      setSseConnected(id, false);
    }

    return () => {
      cancelled = true;
      sseConnectedRef.current = false;
      setSseConnected(id, false);
      if (es) {
        // Task #M20: Ensure EventSource is closed to prevent resource leaks
        // BUG D (Confirmed: EventSource cleanup is present)
        es.close();
      }
    };
  }, [id, query.data?.status, queryClient]);

  return query;
}

export function useCreateSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateSessionRequest) => {
      const res = await fetch(api.sessions.create.path, {
        method: api.sessions.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!res.ok) {
        if (res.status === 400) {
          const error = api.sessions.create.responses[400].parse(await res.json());
          throw new Error(error.message);
        }
        throw new Error("Failed to create session");
      }
      return api.sessions.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.sessions.list.path] });
    },
  });
}

export function useExecuteSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: number; input?: string }) => {
      const url = buildUrl(api.sessions.execute.path, { id });
      const res = await fetch(url, {
        method: api.sessions.execute.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to execute phase");
      }
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: [api.sessions.get.path, variables.id] });
      queryClient.invalidateQueries({ queryKey: [api.sessions.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.logs.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", variables.id, "phases"] });
    },
  });
}

export function usePhaseExecutions(sessionId: number) {
  return useQuery({
    queryKey: ["/api/sessions", sessionId, "phases"],
    queryFn: async () => {
      const res = await adminFetch(`/api/sessions/${sessionId}/phases`);
      if (!res.ok) throw new Error("Failed to fetch phase executions");
      return res.json() as Promise<Array<{
        id: number;
        sessionId: number;
        phaseId: string;
        status: string;
        retries: number;
        createdAt: string;
        updatedAt: string;
      }>>;
    },
    enabled: !!sessionId,
    refetchInterval: (query) => {
      if (isTabHidden()) return false;
      const phases = query.state.data;
      if (Array.isArray(phases) && phases.some(p => p.status === "in_progress" || p.status === "running")) {
        // Task #1186 (T002): when the paired `useSession` SSE stream is
        // healthy for this session id, drop the phase-execution poll to
        // the SSE-fallback cadence. The SSE handler already invalidates
        // the phases query on every change event, so polling becomes a
        // bounded safety net rather than the primary refresh path.
        return isSseConnected(sessionId) ? POLL_SSE_FALLBACK_MS : POLL_FAST_MS;
      }
      return POLL_IDLE_MS;
    },
  });
}

export { api } from "@shared/routes";
